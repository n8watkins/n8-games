// The game as a party room runs it, over races with a page that loads late or never says a word (split from
// room.test.js so these races run beside the others).
import { describe, expect, it } from "vitest";
import { game } from "../party.js";
import { DT, rules } from "../shared/rules.js";
import { runNet } from "../tools/net.mjs";
import { LONG, NET, T } from "./room-setup.js";

describe("a page that cannot drive, stalls, or is late", () => {
  it("a page that loads late: the house drives its car from GO until its first word, then hands it back", () => {
    const net = runNet(rules, { seed: 2, phones: [{ style: "plain", up: 40, down: 40 }, { style: "plain", up: 40, down: 40, silent: 6 }], until: 15 });
    const a = net.stats.relay.filter((e) => e.k === "a");
    expect(a.map((e) => [e.c, e.on])).toEqual([[1, 1], [1, 0]]);
    expect(Math.abs(a[0].n * DT - T.COUNT_IN)).toBeLessThan(0.05); // from the start of the race, not a step of it parked
    expect(a[1].n * DT - T.COUNT_IN).toBeGreaterThan(6 - NET.DELAY - 0.05);
    expect(a[1].n * DT - T.COUNT_IN).toBeLessThan(6.3);
    // It raced on meanwhile, as far as the house drives in six seconds.
    const car = net.state.cars[1];
    expect(car.s).toBeGreaterThan(40);
  }, LONG);

  it("a page that never says a word at all is the house's for the whole race, and the race ends with its car home", () => {
    const net = runNet(rules, { seed: 2, phones: [{ style: "plain" }, { style: "plain", silent: true }] });
    expect(net.stats.relay.filter((e) => e.k === "a").map((e) => [e.c, e.on])).toEqual([[1, 1]]);
    expect(net.state.over).toBe(true);
    expect(game.result(net.state).every((r) => r.time > 40)).toBe(true);
  }, LONG);
});
