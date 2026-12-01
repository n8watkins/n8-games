// The game as a party room runs it, when a phone drops: its car handed to the house and back, and a whole race
// through a drop, a return and a reload (split from room.test.js so its whole race runs beside the others).
import { describe, expect, it } from "vitest";
import { game } from "../party.js";
import { BTN, rules } from "../shared/rules.js";
import { runNet, shownError } from "../tools/net.mjs";
import { LONG, T, clockAt, fresh, msg, tick } from "./room-setup.js";

describe("a phone that drops", () => {
  it("the house takes the car from the next step, drives it as it drives its own, and hands it back", () => {
    const st = fresh();
    tick(st, clockAt(480));
    game.input(st, 0, msg(null, -1, 0, 1), clockAt(480)); // Ann is braking hard left when her phone drops
    let ev = tick(st, clockAt(484));
    expect(st.cars[0].inB).toBe(BTN.BRAKE);
    // The room asks the stand-in each tick the phone is away (it returns no inputs: the rules drive the car).
    expect(game.bot(st, 0, clockAt(488))).toEqual([]);
    ev = tick(st, clockAt(488));
    expect(ev.filter((e) => e.k === "a")).toEqual([{ k: "a", n: 485, c: 0, j: 2, on: 1 }]);
    expect(st.cars[0].auto).toBe(true);
    expect(st.cars[0].inB & BTN.GO).toBe(BTN.GO);
    const s0 = st.cars[0].s;
    for (let n = 492; n <= 1200; n += 4) { game.bot(st, 0, clockAt(n)); game.input(st, 0, msg(null, 1, 0, 1), clockAt(n)); expect(tick(st, clockAt(n)).filter((e) => e.k === "a")).toHaveLength(0); }
    expect(st.cars[0].s - s0).toBeGreaterThan(30); // it raced on, whatever a stale page went on sending
    expect(st.cars[0].auto).toBe(true);
    // The phone is back: the room stops asking, and the car is the player's again from the next step.
    ev = tick(st, clockAt(1204));
    expect(ev.filter((e) => e.k === "a")).toEqual([{ k: "a", n: 1201, c: 0, j: expect.any(Number), on: 0 }]);
    expect(st.cars[0].auto).toBe(false);
    expect([st.cars[0].inSt, st.cars[0].inB]).toEqual([0, BTN.GO]); // rolling straight on until its player says otherwise
    game.input(st, 0, msg(null, 0.5, 1), clockAt(1204));
    tick(st, clockAt(1208));
    expect(st.cars[0].inSt).toBe(0.5);
  });

  it("a car the house is driving for a player paces itself like a house car but is not what the house cars pace themselves by", () => {
    const st = fresh();
    for (let n = 4; n <= 600; n += 4) { game.bot(st, 0, clockAt(n)); tick(st, clockAt(n)); }
    expect(st.cars[0].auto).toBe(true);
    expect(st.cars[0].cap).toBeCloseTo(T.TOP_SPEED * T.HABITS.ace.pace, 6);
    expect(st.cars[0].house).toBe(false); // it keeps its seat and its place in the result
    expect(game.result(st).map((r) => r.seat).sort()).toEqual([0, 2]);
  });

  it("over a whole race with delays: every page's copy is the room's at every step, through a drop, a return and a reload", () => {
    const net = runNet(rules, {
      seed: 3,
      phones: [{ style: "plain", up: 40, down: 40, dropAt: 10, backAt: 20 }, { style: "plain", up: 60, down: 60, jitter: 50, dropAt: 15, backAt: 30, reload: true }, { style: "sloppy", up: 90, down: 90 }],
      screens: [{ down: 50, joinAt: 12 }, { down: 20 }],
    });
    const s = net.stats;
    expect(net.state.over).toBe(true);
    expect(s.mismatches).toEqual([]);
    expect(s.checked).toBeGreaterThan(1000);
    const autos = s.relay.filter((e) => e.k === "a").map((e) => [e.c, e.on]);
    expect(autos).toEqual([[0, 1], [1, 1], [0, 0], [1, 0]]);
    // The dropped cars kept racing and every seat has a place and a time.
    const result = game.result(net.state);
    expect(result.map((r) => r.place)).toEqual([1, 2, 3]);
    for (const r of result) expect(r.time).toBeGreaterThan(40);
    // The late screen and the reloaded phone ended with the room's race.
    for (const v of net.viewers) expect(rules.fingerprint(v.replica.auth)).toBe(rules.fingerprint(net.state));
    // And the race can be made again from nothing but its seed, its seats and what the room relayed.
    expect(shownError(rules, net).truth).toBe(rules.fingerprint(net.state));
  }, LONG);
});
