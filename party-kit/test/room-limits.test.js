// What keeps the kit's own room (room.js) cheap and its PIN alive, on the real room class with
// fake sockets, storage, alarm and clock: messages per socket, the four-hour life, what counts as
// activity, the meter between rounds and across a sleep, and the PIN kept alive while in use.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dropFakeRuntime, fakeCtx, fakeEnv, settle, useFakeRuntime } from "../../lobby/test/fake-room.js";
import { sqlStorage } from "./sql-storage.js";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(ctx, env) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

const { createPartyRoom } = await import("../src/worker/room.js");
const { PinDirectory, PIN_TTL_MS } = await import("../src/worker/pin-directory.js");
const { MAX_ROOM_LIFE_MS, RoomCore, STALE_ROOM_MS } = await import("../src/core/room-core.js");
const { SOCKET_RATE } = await import("../src/worker/limit-logic.js");
const { EVENT_FLOOR_MS, MESSAGES_PER_REQUEST } = await import("../src/worker/budget-logic.js");
const { CLOSE_BAD_TOKEN } = await import("../src/worker/hello-logic.js");

const MINUTE = 60_000;
const ROUND_MS = 10_000;

/** A ticking game whose round lasts ten seconds at 30 ticks a second. */
function roundGame() {
  return {
    id: "rounds",
    minSeats: 1,
    maxSeats: 2,
    tickHz: 30,
    create: () => ({ ticks: 0 }),
    input: () => {},
    tick(state) {
      state.ticks += 1;
      return [];
    },
    snapshot: (state) => ({ ticks: state.ticks }),
    isOver: (state) => state.ticks >= (ROUND_MS / 1000) * 30,
    result: () => [],
  };
}

/**
 * A room made by Ann. `budget` collects the room's reports to the budget; `pins` is a PIN
 * directory to use in place of the fake one.
 */
async function openRoom({ budget = null, pins = null } = {}) {
  const Room = createPartyRoom(roundGame());
  const ctx = fakeCtx();
  const env = fakeEnv({ budget });
  if (pins) env.PARTY_PINS = { getByName: () => pins };
  ctx.room = new Room(ctx, env);
  await settle();
  const open = async () => {
    const res = await ctx.room.fetch(new Request("https://room/ws", { headers: { Upgrade: "websocket" } }));
    expect(res.status).toBe(101);
    return ctx.sockets.at(-1);
  };
  const say = (ws, msg) => ctx.room.webSocketMessage(ws, typeof msg === "string" ? msg : JSON.stringify(msg));
  const connect = async (token) => {
    const ws = await open();
    say(ws, { t: "hello", token });
    return ws;
  };
  /** The instance is evicted and a new one wakes over the same storage and sockets: its memory is gone. */
  const sleepAndWake = async () => {
    clearInterval(ctx.room.timer);
    ctx.room = new Room(ctx, env);
    await settle();
  };
  const ann = await ctx.room.create({ code: "BCDFGH", nickname: "Ann", as: "player" });
  return { ctx, env, open, say, connect, sleepAndWake, ann };
}

/** Lets `ms` pass, with `every` ms between the pings an open page sends (the client: every 10 s outside a round). */
async function pass(r, ws, ms, { every = 10_000, also = [] } = {}) {
  for (let t = 0; t < ms; t += every) {
    await vi.advanceTimersByTimeAsync(Math.min(every, ms - t));
    if (ws.closed) return;
    r.say(ws, { t: "ping", c: Date.now() });
    for (const msg of also) r.say(ws, msg);
  }
}

const total = (reports) => reports.reduce((sum, r) => ({ ms: sum.ms + r.ms, requests: sum.requests + r.requests }), { ms: 0, requests: 0 });

beforeEach(useFakeRuntime);
afterEach(dropFakeRuntime);

describe("messages per socket", () => {
  it("a page sending at the rate a page may never loses its socket", async () => {
    const r = await openRoom();
    const ann = await r.connect(r.ann.token);
    // Twenty a second for half a minute: the rate SOCKET_RATE refills at.
    for (let i = 0; i < 30 * SOCKET_RATE.perSecond; i++) {
      r.say(ann, { t: "ping", c: Date.now() });
      await vi.advanceTimersByTimeAsync(1000 / SOCKET_RATE.perSecond);
    }
    expect(ann.closed).toBeNull();
    expect(r.ctx.room.core.seats[0]).toMatchObject({ name: "Ann", connected: true });
  });

  it("a socket that floods is closed (4008 too_fast) and its seat given up; its other sockets are closed as a seat that is gone", async () => {
    const r = await openRoom();
    const bo = await r.ctx.room.join({ nickname: "Bo", as: "player" });
    const ann = await r.connect(r.ann.token);
    const tab = await r.connect(r.ann.token);
    const boWs = await r.connect(bo.token);
    const heard = ann.frames.length;
    // The bucket's burst goes through; every message after it, at the same moment, is a strike.
    for (let i = 0; i < SOCKET_RATE.burst + SOCKET_RATE.strikes; i++) r.say(ann, { t: "name", v: `Ann ${i % 10}` });
    await settle();
    expect(ann.closed).toEqual({ code: 4008, reason: "too_fast" });
    // Only the burst was taken: the rest never reached the room.
    expect(ann.frames.length - heard).toBeLessThanOrEqual(SOCKET_RATE.burst);
    expect(tab.closed).toEqual({ code: CLOSE_BAD_TOKEN, reason: "too_fast" });
    expect(r.ctx.room.core.seats[0]).toBeNull();
    expect(boWs.closed).toBeNull();
    expect(boWs.messages().at(-1).room.seats[0]).toBeNull();
    // The page comes back with its token: the seat is gone.
    const back = await r.connect(r.ann.token);
    expect(back.closed).toEqual({ code: CLOSE_BAD_TOKEN, reason: "bad_token" });
  });

  it("messages the room cannot read at all count for five strikes each", async () => {
    const r = await openRoom();
    const ann = await r.connect(r.ann.token);
    const tooLong = JSON.stringify({ t: "name", v: "x".repeat(3000) });
    for (let i = 0; i < SOCKET_RATE.strikes / 5 - 1; i++) r.say(ann, tooLong);
    expect(ann.closed).toBeNull();
    r.say(ann, "not json at all");
    await settle();
    expect(ann.closed).toEqual({ code: 4008, reason: "too_fast" });
  });

  it("keeps a flooding socket's bucket through nothing: a room that wakes gives it a full one, which still only lasts a burst", async () => {
    const r = await openRoom();
    const ann = await r.connect(r.ann.token);
    for (let i = 0; i < SOCKET_RATE.burst; i++) r.say(ann, { t: "ping", c: 1 });
    await r.sleepAndWake();
    for (let i = 0; i < SOCKET_RATE.burst + SOCKET_RATE.strikes; i++) r.say(ann, { t: "ping", c: 1 });
    await settle();
    expect(ann.closed).toEqual({ code: 4008, reason: "too_fast" });
  });
});

describe("the four-hour life", () => {
  /** Ann keeps the room in use (a new name every ten minutes) until `until` after it was made. */
  async function keptBusyUntil(r, ann, until) {
    const made = r.ctx.room.core.createdAt;
    for (let i = 0; Date.now() + 10 * MINUTE < made + until; i++) {
      await pass(r, ann, 10 * MINUTE);
      r.say(ann, { t: "name", v: i % 2 ? "Ann" : "Annie" });
    }
    await pass(r, ann, made + until - Date.now());
  }

  it("a room in use is closed four hours after it was made, between rounds, as expired", async () => {
    const r = await openRoom();
    const ann = await r.connect(r.ann.token);
    await keptBusyUntil(r, ann, MAX_ROOM_LIFE_MS - 1000);
    expect(ann.closed).toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(ann.closed).toEqual({ code: 4000, reason: "room_expired" });
    expect(r.ctx.room.core).toBeNull();
    expect(r.ctx.store.size).toBe(0);
  });

  it("a round in play at the four hours is finished first; then the room closes as expired, and no other starts", async () => {
    const r = await openRoom();
    const ann = await r.connect(r.ann.token);
    await keptBusyUntil(r, ann, MAX_ROOM_LIFE_MS - 3000);
    r.say(ann, { t: "ready", v: true });
    r.say(ann, { t: "start" });
    await settle();
    expect(r.ctx.room.core.phase).toBe("playing");
    // The four hours pass during the round: it goes on.
    await vi.advanceTimersByTimeAsync(5000);
    expect(ann.closed).toBeNull();
    expect(r.ctx.room.core.phase).toBe("playing");
    // It ends: everyone hears the result, and the room closes with it.
    await vi.advanceTimersByTimeAsync(ROUND_MS);
    expect(ann.messages().some((m) => m.t === "end")).toBe(true);
    expect(ann.closed).toEqual({ code: 4000, reason: "room_expired" });
    expect(r.ctx.room.core).toBeNull();
  });

  it("past the four hours, a round is refused, and so is anyone joining", async () => {
    const core = new RoomCore({ game: roundGame(), seed: 1, code: "BCDFGH", now: 0 });
    const ann = core.join("Ann", 0);
    core.connect(ann.token, 0);
    core.setReady(ann.seat, true);
    expect(core.nextWake(0)).toBe(STALE_ROOM_MS);
    // In use to the end: the four hours are what wake it.
    core.touch(MAX_ROOM_LIFE_MS - 60_000);
    expect(core.nextWake(MAX_ROOM_LIFE_MS - 60_000)).toBe(MAX_ROOM_LIFE_MS);
    expect(core.start(MAX_ROOM_LIFE_MS)).toMatchObject({ ok: false, error: "room_expired" });
    expect(core.tick(MAX_ROOM_LIFE_MS - 1).close).toBe(false);
    expect(core.tick(MAX_ROOM_LIFE_MS).close).toBe("expired");

    const r = await openRoom();
    r.ctx.room.core.createdAt -= MAX_ROOM_LIFE_MS;
    expect(await r.ctx.room.join({ nickname: "Bo", as: "player" })).toMatchObject({ ok: false, error: "not_found" });
    expect(r.ctx.room.core).toBeNull();
  });
});

describe("what keeps a room from being forgotten", () => {
  it("pings, messages the room ignores and ones that change nothing do not: a forgotten tab's room closes after twenty minutes, through a sleep", async () => {
    const r = await openRoom();
    const ann = await r.connect(r.ann.token);
    r.say(ann, { t: "ready", v: true });
    const idle = [{ t: "ready", v: true }, { t: "name", v: "Ann" }, { t: "away" }, { t: "wake", ok: true }, { t: "in", d: 1 }, { t: "nonsense" }, { t: "removeBot", seat: 1 }];
    await pass(r, ann, 10 * MINUTE, { also: idle });
    // The room is put away and woken again: its sockets coming back are not anyone playing.
    await r.sleepAndWake();
    await pass(r, ann, STALE_ROOM_MS - 10 * MINUTE - 10_000, { also: idle });
    expect(ann.closed).toBeNull();
    await pass(r, ann, 20_000, { also: idle });
    expect(ann.closed).toEqual({ code: 4000, reason: "room_idle" });
  });

  it("a player's input that changes something does: a new name every fifteen minutes keeps the room open", async () => {
    const r = await openRoom();
    const ann = await r.connect(r.ann.token);
    for (let i = 0; i < 4; i++) {
      await pass(r, ann, 15 * MINUTE);
      r.say(ann, { t: "name", v: i % 2 ? "Ann" : "Annie" });
    }
    expect(ann.closed).toBeNull();
    await pass(r, ann, STALE_ROOM_MS);
    expect(ann.closed).toEqual({ code: 4000, reason: "room_idle" });
  });
});

describe("the meter", () => {
  it("counts the room between rounds: every message, socket and join that woke it", async () => {
    const budget = [];
    const r = await openRoom({ budget });
    const ann = await r.connect(r.ann.token);
    // Five minutes in the lobby, pinging every ten seconds.
    await pass(r, ann, 5 * MINUTE);
    await r.ctx.room.destroy("empty");
    const { ms, requests } = total(budget);
    // 30 pings and the hello are messages; the create (with its PIN) and the socket opening are requests.
    expect(requests).toBeGreaterThanOrEqual(31 / MESSAGES_PER_REQUEST + 3);
    expect(ms).toBeGreaterThanOrEqual(33 * EVENT_FLOOR_MS);
    // Reported about once a minute, not once a message.
    expect(budget.length).toBeLessThanOrEqual(8);
  });

  it("counts every second of a round", async () => {
    const budget = [];
    const r = await openRoom({ budget });
    const ann = await r.connect(r.ann.token);
    r.say(ann, { t: "ready", v: true });
    r.say(ann, { t: "start" });
    await settle();
    const before = total(budget).ms;
    await vi.advanceTimersByTimeAsync(ROUND_MS + 500);
    expect(r.ctx.room.core.phase).toBe("ended");
    // From the start to the last of its 300 ticks, a tick every 33 ms.
    expect(total(budget).ms - before).toBeGreaterThanOrEqual(300 * Math.round(1000 / 30));
  });

  it("keeps what is owed on a socket, so a sleep loses none of it", async () => {
    const budget = [];
    const r = await openRoom({ budget });
    const ann = await r.connect(r.ann.token);
    await pass(r, ann, MINUTE + 1000); // a report goes out
    const reported = budget.length;
    for (let i = 0; i < 20; i++) r.say(ann, { t: "ping", c: i });
    // Not reported yet: parked on Ann's socket.
    expect(budget.length).toBe(reported);
    expect(ann.attachment.owed.r).toBeGreaterThanOrEqual(20 / MESSAGES_PER_REQUEST);
    expect(ann.attachment.owed.ms).toBeGreaterThanOrEqual(20 * EVENT_FLOOR_MS);
    await r.sleepAndWake();
    await pass(r, ann, MINUTE);
    const after = total(budget.slice(reported));
    expect(after.requests).toBeGreaterThanOrEqual((20 + 6) / MESSAGES_PER_REQUEST);
    expect(after.ms).toBeGreaterThanOrEqual(26 * EVENT_FLOOR_MS);
  });
});

describe("the PIN", () => {
  it.skip("still finds the room when typed sixteen minutes in, while the room is in use, through a sleep", async () => {
    const pins = new PinDirectory({ storage: sqlStorage() }, {});
    const r = await openRoom({ pins });
    expect(r.ann.pin).toMatch(/^\d{4}$/);
    const ann = await r.connect(r.ann.token);
    await pass(r, ann, 7 * MINUTE, { also: [{ t: "name", v: "Annie" }] });
    await r.sleepAndWake();
    r.say(ann, { t: "name", v: "Ann" });
    await pass(r, ann, 9 * MINUTE);
    expect(Date.now() - r.ctx.room.core.createdAt).toBeGreaterThan(PIN_TTL_MS);
    expect(await pins.resolve(r.ann.pin)).toEqual({ code: "BCDFGH" });
  });

  it("is given back when the room closes", async () => {
    const pins = new PinDirectory({ storage: sqlStorage() }, {});
    const r = await openRoom({ pins });
    await r.ctx.room.destroy("empty");
    expect(await pins.resolve(r.ann.pin)).toEqual({ code: null });
  });
});
