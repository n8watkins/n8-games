// The site-wide cap on wrong PINs (pin-logic.js, PIN_MISSES) on the real PinDirectory class, run
// on a real SQLite database (node:sqlite) in place of the Durable Object's, and through the door.
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";

vi.mock("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(ctx, env) {
      this.ctx = ctx;
      this.env = env;
    }
  },
}));

const { PinDirectory, PIN_MISSES, PIN_MISSES_MESSAGE, missesLeft } = await import("../src/worker/pin-directory.js");
const { handlePartyApi } = await import("../src/worker/index.js");
const { PROTOCOL, PROTOCOL_HEADER } = await import("../src/worker/http.js");

/** A Durable Object's storage with its SQL API over an in-memory SQLite database. */
function sqlStorage() {
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec(query, ...params) {
      if (params.length === 0 && query.split(";").filter((s) => s.trim()).length > 1) {
        db.exec(query);
        return { toArray: () => [], one: () => undefined, rowsWritten: 0 };
      }
      const statement = db.prepare(query);
      if (/^\s*select/i.test(query)) {
        const rows = statement.all(...params).map((row) => ({ ...row }));
        return { toArray: () => rows, one: () => rows[0], rowsWritten: 0 };
      }
      const { changes } = statement.run(...params);
      return { toArray: () => [], one: () => undefined, rowsWritten: Number(changes) };
    },
  };
  return { sql, setAlarm: async () => {}, deleteAlarm: async () => {} };
}

function directory(storage = sqlStorage()) {
  return { pins: new PinDirectory({ storage }, {}), storage };
}

const MINUTE = 60_000;
/** A PIN that is not `taken`. */
const wrongPin = (taken, i) => String((Number(taken) + 1 + i) % 10_000).padStart(4, "0");

describe("the misses left, as pure arithmetic", () => {
  it("starts full, refills at its rate, and never past full", () => {
    expect(missesLeft(null, 0)).toBe(PIN_MISSES.burst);
    expect(missesLeft({ tokens: 0, at: 0 }, MINUTE)).toBe(PIN_MISSES.perMinute);
    expect(missesLeft({ tokens: 0, at: 0 }, MINUTE / PIN_MISSES.perMinute)).toBeCloseTo(1);
    expect(missesLeft({ tokens: 5, at: 0 }, 24 * 60 * MINUTE)).toBe(PIN_MISSES.burst);
    // A clock that goes backwards gives nothing back.
    expect(missesLeft({ tokens: 2, at: 1000 }, 0)).toBe(2);
  });
});

describe("the site-wide cap on wrong PINs", () => {
  it("turns away every look-up, right or wrong, once the site's misses are spent, from however many addresses they came", async () => {
    const { pins } = directory();
    const t0 = Date.UTC(2026, 11, 1, 20);
    const { value } = await pins.issue("BCDFGH", t0);
    expect(await pins.resolve(value, t0)).toEqual({ code: "BCDFGH" });
    for (let i = 0; i < PIN_MISSES.burst; i++) expect(await pins.resolve(wrongPin(value, i), t0)).toEqual({ code: null });
    // Spent: the next guess, and the right PIN too, are refused, so a guesser's hit gets nowhere.
    expect(await pins.resolve(wrongPin(value, 99), t0)).toEqual({ code: null, busy: true });
    expect(await pins.resolve(value, t0)).toEqual({ code: null, busy: true });
  });

  it("a right PIN costs nothing, however often it is looked up", async () => {
    const { pins } = directory();
    const t0 = Date.UTC(2026, 11, 1, 20);
    const { value } = await pins.issue("BCDFGH", t0);
    for (let i = 0; i < PIN_MISSES.burst * 3; i++) expect(await pins.resolve(value, t0 + i)).toEqual({ code: "BCDFGH" });
    for (let i = 0; i < PIN_MISSES.burst; i++) expect((await pins.resolve(wrongPin(value, i), t0 + 1000)).busy).toBeUndefined();
  });

  it("a party's typo or two never comes near it", async () => {
    const { pins, storage } = directory();
    const t0 = Date.UTC(2026, 11, 1, 20);
    /** A PIN no room holds, the `i`th after the last one handed out. */
    const unheld = (value, i) => {
      const held = new Set(storage.sql.exec("SELECT pin FROM pins").toArray().map((row) => row.pin));
      for (let k = i; ; k++) if (!held.has(wrongPin(value, k))) return wrongPin(value, k);
    };
    // Ten parties in an evening, five minutes apart, each with two wrong tries and then the right one.
    for (let party = 0; party < 10; party++) {
      const at = t0 + party * 5 * MINUTE;
      const { value } = await pins.issue(`BCDFG${"HJKLMNPQRS"[party]}`, at);
      expect(await pins.resolve(unheld(value, 0), at)).toEqual({ code: null });
      expect(await pins.resolve(unheld(value, 50), at + 1000)).toEqual({ code: null });
      expect(await pins.resolve(value, at + 2000)).toEqual({ code: `BCDFG${"HJKLMNPQRS"[party]}` });
    }
  });

  it("works again 20 seconds after a burst of guessing stops, and is full again in ten minutes", async () => {
    const { pins } = directory();
    const t0 = Date.UTC(2026, 11, 1, 20);
    const { value } = await pins.issue("BCDFGH", t0);
    for (let i = 0; i < PIN_MISSES.burst; i++) await pins.resolve(wrongPin(value, i), t0);
    expect((await pins.resolve(value, t0 + 19_000)).busy).toBe(true);
    expect(await pins.resolve(value, t0 + 20_000)).toEqual({ code: "BCDFGH" });
    // Full again: a whole burst of misses goes through before it is spent.
    const later = t0 + 10 * MINUTE;
    for (let i = 0; i < PIN_MISSES.burst; i++) expect(await pins.resolve(wrongPin(value, i), later)).toEqual({ code: null });
    expect((await pins.resolve(value, later)).busy).toBe(true);
  });

  it("lets a guesser who keeps it spent through at its rate and no faster: three a minute for everyone together", async () => {
    const { pins } = directory();
    const t0 = Date.UTC(2026, 11, 1, 20);
    const { value } = await pins.issue("BCDFGH", t0);
    for (let i = 0; i < PIN_MISSES.burst; i++) await pins.resolve(wrongPin(value, i), t0);
    let through = 0;
    // An hour of guessing every second.
    for (let s = 1; s <= 3600; s++) if (!(await pins.resolve(wrongPin(value, s), t0 + s * 1000)).busy) through += 1;
    expect(through).toBe(60 * PIN_MISSES.perMinute);
  });

  it("remembers the spent misses when the directory is put away and woken again", async () => {
    const storage = sqlStorage();
    const t0 = Date.UTC(2026, 11, 1, 20);
    const first = directory(storage).pins;
    const { value } = await first.issue("BCDFGH", t0);
    for (let i = 0; i < PIN_MISSES.burst; i++) await first.resolve(wrongPin(value, i), t0);
    const woken = directory(storage).pins;
    expect((await woken.resolve(value, t0 + 1000)).busy).toBe(true);
  });
});

describe("through the door", () => {
  /** The kit's API over a real PIN directory, with no limiter or budget, and a room that answers. */
  function site() {
    const { pins } = directory();
    const env = {
      PARTY_RATE_LIMIT: "off",
      PARTY_PINS: { getByName: () => pins },
      PARTY_ROOMS: { getByName: (code) => ({ preview: async () => ({ code, players: ["Ann"] }), join: async () => ({ ok: true, code }) }) },
    };
    return { env, pins };
  }
  const lookUp = async (env, value, method = "GET") => {
    const res = await handlePartyApi(
      new Request(`https://party.test/api/party/join/${value}`, {
        method,
        headers: { "Content-Type": "application/json", [PROTOCOL_HEADER]: PROTOCOL },
        body: method === "POST" ? JSON.stringify({ nickname: "Bo" }) : undefined,
      }),
      env,
    );
    return { status: res.status, ...(await res.json()) };
  };

  it("says a spent cap plainly, as the front page shows a refusal (429 rate_limited, with its message), and room codes still work", async () => {
    const { env, pins } = site();
    const { value } = await pins.issue("BCDFGH");
    expect(await lookUp(env, value)).toMatchObject({ status: 200, ok: true, preview: { code: "BCDFGH" } });
    for (let i = 0; i < PIN_MISSES.burst; i++) expect(await lookUp(env, wrongPin(value, i))).toMatchObject({ status: 404, error: "not_found" });
    expect(await lookUp(env, value)).toEqual({ status: 429, ok: false, error: "rate_limited", message: PIN_MISSES_MESSAGE });
    expect(await lookUp(env, value, "POST")).toMatchObject({ status: 429, error: "rate_limited" });
    // The room's own code is never counted or refused.
    expect(await lookUp(env, "BCDFGH")).toMatchObject({ status: 200, preview: { code: "BCDFGH" } });
    expect(await lookUp(env, "bcdfgh", "POST")).toMatchObject({ status: 200, ok: true });
  });
});
