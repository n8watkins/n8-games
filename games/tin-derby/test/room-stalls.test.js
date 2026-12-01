// The game as a party room runs it, over whole races with a phone that stalls or never changes its hands (split
// from room.test.js so these races run beside the others).
import { describe, expect, it } from "vitest";
import { game } from "../party.js";
import { DT, rules } from "../shared/rules.js";
import { runNet } from "../tools/net.mjs";
import { LONG, NET, T } from "./room-setup.js";

describe("a page that cannot drive, stalls, or is late", () => {
  it("a phone that stalls for 5 s without closing its socket: the house drives its car within about a second, hands it back when it speaks again, and the car finishes", () => {
    const net = runNet(rules, { seed: 5, phones: [{ style: "plain", up: 40, down: 40, freezeAt: 12, freezeFor: 5 }, { style: "plain", up: 40, down: 40 }] });
    const a = net.stats.relay.filter((e) => e.k === "a");
    expect(a.map((e) => [e.c, e.on])).toEqual([[0, 1], [0, 0]]);
    const raceT = (n) => n * DT - T.COUNT_IN;
    // Its last word came at most ALIVE_EVERY before the stall; the room runs DELAY behind its clock.
    expect(raceT(a[0].n)).toBeGreaterThan(12 + NET.SILENT - NET.ALIVE_EVERY - NET.DELAY - 0.05);
    expect(raceT(a[0].n)).toBeLessThan(12 + NET.SILENT + 0.2);
    expect(raceT(a[1].n)).toBeGreaterThan(17 - NET.DELAY - 0.05);
    expect(raceT(a[1].n)).toBeLessThan(17 + 0.5);
    expect(net.state.over).toBe(true);
    expect(net.stats.mismatches).toEqual([]);
    for (const r of game.result(net.state)) expect(r.time).toBeGreaterThan(40);
  }, LONG);

  it("no hand-over on a quiet straight: hands that never change (held Up all race) still say the page is there", () => {
    const net = runNet(rules, { seed: 8, phones: [{ style: "handsoff", up: 60, down: 60, jitter: 40 }, { style: "plain", up: 40, down: 40 }] });
    expect(net.state.over).toBe(true);
    expect(net.stats.relay.filter((e) => e.k === "a")).toEqual([]);
    const [still] = net.stats.up;
    expect(still.n).toBeLessThanOrEqual(2); // its hands: Up, once
    // ...and about four beats a second, light enough: well under the room's 20 messages a second.
    expect(still.beats / net.stats.seconds).toBeGreaterThan(3);
    expect(still.beats / net.stats.seconds).toBeLessThan(4.5);
  }, LONG);
});
