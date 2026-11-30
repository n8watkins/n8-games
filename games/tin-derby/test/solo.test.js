// The solo demo's room (solo/room.js): the party's own game definition, ticked on the player's device. A whole race
// is run here as the demo page runs it, with a page's copy of the race (shared/replica.js) fed what the room says and
// a driver at its hands, on a made-up clock: the race ends, the page's copy agrees with the room at every snapshot,
// and the result card's rows are right. The page itself (index.html, solo/app.js) is played in a browser by
// test/e2e-solo.mjs.
import { describe, expect, it } from "vitest";
import { manifest } from "../party.js";
import { BTN, game, rules } from "../shared/rules.js";
import { makeReplica } from "../shared/replica.js";
import { makeSoloRoom, resultRows, SEAT, timeText } from "../solo/room.js";

const START = 1_700_000_000_000;
const TICK = 1000 / 30;
/** A whole race runs in a few seconds; more on a busy machine. */
const LONG = 60_000;

/** A whole race, a page at the player's hands: the room ticks at 30 a second, the page draws at 60. */
function race({ seed = 7, character = "robot", drive = true, until = Infinity } = {}) {
  const room = makeSoloRoom(game, { now: START, seed, player: { character, colour: "#d9301f" } });
  const replica = makeReplica(rules, room.snapshot(), { seat: SEAT });
  const out = { room, replica, ticks: 0, snapshots: 0, compared: 0, differed: 0, sent: 0, events: 0 };
  let now = START;
  let nextTick = START + TICK;
  for (let frame = 0; frame < 60 * 200 && !room.over && now - START < until; frame++) {
    now += 1000 / 60;
    if (drive) {
      const view = replica.predict(now);
      const hands = {};
      rules.house.drive(view, view.cars[replica.car], hands);
      const msg = replica.input(now, hands.st, hands.b & BTN.GO ? 1 : 0, hands.b & BTN.BRAKE ? 1 : 0, hands.b & BTN.DRIFT ? 1 : 0, hands.b & BTN.USE ? 1 : 0) ?? replica.beat(now);
      if (msg) {
        out.sent++;
        room.input(msg, now);
      }
    }
    while (now >= nextTick && !room.over) {
      const said = room.tick(nextTick);
      out.ticks++;
      out.events += said.events.length;
      replica.events(said.events);
      if (said.snapshot) {
        out.snapshots++;
        if (said.snapshot.n === replica.auth.n) {
          out.compared++;
          if (rules.fingerprint(replica.auth) !== rules.fingerprint(rules.load(said.snapshot))) out.differed++;
        }
        replica.snapshot(said.snapshot);
      }
      nextTick += TICK;
    }
  }
  return out;
}

describe("the solo demo's room", () => {
  it("makes a race for one player, named You, against three house cars", () => {
    const room = makeSoloRoom(game, { now: START, seed: 3, player: { character: "ghost", colour: "#d9301f" } });
    const cars = rules.load(room.snapshot()).cars;
    expect(cars).toHaveLength(4);
    const you = cars.filter((c) => !c.house);
    expect(you).toHaveLength(1);
    expect(you[0]).toMatchObject({ seat: SEAT, name: "You", character: "ghost", colour: "#d9301f" });
    expect(cars.filter((c) => c.house).map((c) => c.name)).toEqual(["Pip", "Gus", "Dot"]);
    // The house cars race as the other three characters, in colours of their own.
    expect(new Set(cars.map((c) => c.character)).size).toBe(4);
    expect(cars.filter((c) => c.house).every((c) => c.colour !== "#d9301f")).toBe(true);
    // The production game: a demo's race is never a test run's short one.
    expect(room.state.tests).toBeUndefined();
    expect(rules.lapsOf(room.state)).toBe(rules.T.LAPS);
  });

  it("starts at the top of its count-in and ticks as the party's room does", () => {
    const room = makeSoloRoom(game, { now: START });
    expect(room.tickHz).toBe(game.tickHz);
    expect(rules.load(room.snapshot()).t).toBe(-rules.T.COUNT_IN);
    // A snapshot every snapshotEvery ticks, events every tick.
    const due = [];
    for (let k = 1; k <= game.snapshotEvery * 2; k++) if (room.tick(START + k * TICK).snapshot) due.push(k);
    expect(due).toEqual([game.snapshotEvery, game.snapshotEvery * 2]);
  });

  it("runs a whole race to its end with the page's copy in step with it, then says no more", () => {
    const run = race();
    expect(run.room.over).toBe(true);
    const state = run.room.state;
    const you = state.cars.find((c) => !c.house);
    expect(you.fin).toBe(true);
    expect(you.auto).toBe(false); // the player drove every step: the house never took the car
    expect(run.compared).toBeGreaterThan(30);
    expect(run.differed).toBe(0);
    expect(run.room.tick(START + 10 * 60 * 1000)).toBeNull();
    // Hands after the end change nothing.
    const print = rules.fingerprint(state);
    run.room.input({ c: [START, 1, 1, 0, 0, 0], q: 9999 }, START);
    expect(rules.fingerprint(state)).toBe(print);
  }, LONG);

  it("is the same race from the same seed and the same hands", () => {
    const a = race({ seed: 11, until: 20000 });
    const b = race({ seed: 11, until: 20000 });
    expect(rules.fingerprint(a.room.state)).toBe(rules.fingerprint(b.room.state));
  }, LONG);

  it("lets the house drive a car whose page has gone quiet, as the party's room does", () => {
    const run = race({ drive: false, until: 8000 });
    expect(run.room.state.cars.find((c) => !c.house).auto).toBe(true);
  });

  it("shares nothing with the page: what it hands over is a copy, as over a socket", () => {
    const room = makeSoloRoom(game, { now: START });
    const s = room.snapshot();
    s.cars[0][0] = "changed";
    s.n = 99;
    expect(room.snapshot().n).toBe(0);
    expect(room.snapshot().cars[0][0]).not.toBe("changed");
    const msg = { c: [START + 3100, 1, 1, 0, 0, 0], q: 1 };
    room.input(msg, START + 3000);
    msg.c[1] = -1;
    const said = room.tick(START + 3100);
    expect(said.events.find((e) => e.k === "i")?.s).toBe(1);
  });
});

describe("the result card", () => {
  it("lists every car best first, with times, and marks the player", () => {
    const { room } = race({ seed: 5 });
    const rows = resultRows(rules, room.state, SEAT);
    expect(rows.map((r) => r.place)).toEqual([1, 2, 3, 4]);
    expect(rows.filter((r) => r.you)).toHaveLength(1);
    expect(rows.find((r) => r.you).name).toBe("You");
    expect(rows.filter((r) => r.house)).toHaveLength(3);
    const done = rows.filter((r) => r.time !== null);
    expect(done.length).toBeGreaterThan(0);
    for (let k = 1; k < done.length; k++) expect(done[k].time).toBeGreaterThanOrEqual(done[k - 1].time);
    for (const r of done) expect(r.laps).toBe(rules.T.LAPS);
  }, LONG);

  it("gives a car that did not get home the laps it had done", () => {
    const room = makeSoloRoom(game, { now: START });
    const state = room.state;
    state.cars[1].s = rules.LEN * 1.5;
    const row = resultRows(rules, state, SEAT).find((r) => r.name === state.cars[1].name);
    expect(row).toMatchObject({ time: null, laps: 1 });
  });

  it("says a time as people do", () => {
    expect(timeText(58.1)).toBe("58.10 s");
    expect(timeText(61.66)).toBe("1:01.66");
    expect(timeText(69.009)).toBe("1:09.01");
    expect(timeText(-1)).toBe("0.00 s");
  });
});

describe("where the demo is served", () => {
  it("is the game's own address: its page, and the files it runs, beside the party's race page", () => {
    expect(manifest.path).toBe("/tin-derby/");
    expect(manifest.public).toEqual(expect.arrayContaining([{ from: "index.html", to: "index.html" }, { from: "solo", to: "solo" }, { from: "page", to: "page" }]));
  });
});
