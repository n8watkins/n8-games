// What the tests of the game as a party room runs it share (room.test.js and the whole races split
// out of it, room-*.test.js, so that vitest runs those races side by side, each file in a worker of its own).
import { game } from "../party.js";
import { DT, rules } from "../shared/rules.js";
import { START } from "../tools/net.mjs";

export const T = rules.T;
export const NET = T.NET;
/** The time limit of a test that runs a whole race. */
export const LONG = 180_000;
export const SEATS = [{ seat: 0, name: "Ann", kind: "human", colour: "#c8382c" }, { seat: 2, name: "Bo", kind: "human", colour: "#d9a02a" }];
export const fresh = () => game.create({ seed: 77, seats: SEATS, now: START, round: 1 });
/** The room's clock when the race is at step n (the room runs NET.DELAY behind it). */
export const clockAt = (n) => START + n * DT * 1000 + NET.DELAY * 1000 + 0.5;
export const msg = (at, steer = 0, go = 1, brake = 0, drift = 0, use = 0, q) => ({ c: [at, steer, go, brake, drift, use], ...(q ? { q } : {}) });
export const ALIVE = { h: 1 };
/** A room tick with both players' pages up: each says it is there first, as a racing page does every NET.ALIVE_EVERY. */
export const tick = (st, now) => {
  for (const seat of [0, 2]) game.input(st, seat, ALIVE, now);
  return game.tick(st, now);
};
/** The hand-overs among a tick's events: [car, on]. */
export const handOvers = (ev) => ev.filter((e) => e.k === "a").map((e) => [e.c, e.on]);
