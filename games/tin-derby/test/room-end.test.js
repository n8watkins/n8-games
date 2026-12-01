// The game as a party room runs it, over whole races: what a phone shows and sends, and the end (split from
// room.test.js so these races run beside the others).
import { describe, expect, it } from "vitest";
import { game } from "../party.js";
import { rules } from "../shared/rules.js";
import { START, runNet, shownError } from "../tools/net.mjs";
import { LONG, T } from "./room-setup.js";

describe("what a phone shows", () => {
  it("its own car exactly where the room will put it when its inputs arrive in time; late ones cost a fraction of a length", () => {
    const net = runNet(rules, { seed: 6, phones: [{ style: "plain", up: 40, down: 40 }, { style: "sloppy", up: 260, down: 120 }], until: 40 });
    expect(net.stats.mismatches).toEqual([]);
    const [fast, slow] = shownError(rules, net).rows;
    expect(fast.own.frames).toBeGreaterThan(2000);
    expect(fast.own.max).toBeLessThan(1e-6); // on time (40 ms against a delay of 150): no correction at all
    expect(fast.rivals.mean).toBeLessThan(0.1);
    expect(slow.own.mean).toBeLessThan(0.3); // late (260 ms): corrected, by a little
    expect(slow.own.max).toBeLessThan(3);
  }, LONG);

  it("a page sends a steer change at most 15 times a second, and nothing while the hands are still", () => {
    const net = runNet(rules, { seed: 6, phones: [{ style: "plain", up: 40, down: 40, wobble: true }, { style: "handsoff", up: 40, down: 40 }], until: 20, check: false });
    const [busy, still] = net.stats.up;
    expect(busy.n / net.stats.seconds).toBeLessThanOrEqual(15.5);
    expect(busy.n / net.stats.seconds).toBeGreaterThan(8);
    expect(still.n).toBeLessThanOrEqual(2);
  }, LONG);
});

describe("the end", () => {
  it("isOver, a last word on how far the room got, and a result the Tonight board can read", () => {
    const net = runNet(rules, { seed: 9, phones: [{ style: "plain" }, { style: "handsoff" }] });
    const st = net.state;
    expect(game.isOver(st)).toBe(true);
    expect(net.stats.relay[net.stats.relay.length - 1]).toEqual({ k: "n", n: st.n });
    expect(game.tick(st, START + 999_000)).toEqual([]); // nothing more to say
    const standings = game.standings(st), result = game.result(st);
    expect(standings).toEqual([{ seat: expect.any(Number), place: 1 }, { seat: expect.any(Number), place: 2 }]);
    expect(result.map(({ seat, place }) => ({ seat, place }))).toEqual(standings);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
    // A race is over in well under the cap: about a minute, plus the count-in.
    expect(net.stats.seconds).toBeLessThan(T.COUNT_IN + T.RACE_CAP + 1);
    expect(net.stats.seconds).toBeLessThan(95);
  }, LONG);
});
