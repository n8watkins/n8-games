// A party room's rules (LobbyCore) with players in it, without the Durable Object around it:
// what the unit tests of the Floor's moves and counters share (charge-speeds, hook-counters,
// touch-counters, robot-slime-moves, ghost-moves, facing). The room class driven with fake
// sockets is fake-room.js.
import { game as coinFlip, manifest as coinFlipManifest } from "../games/coin-flip.js";
import { LobbyCore } from "../server/lobby-core.js";
import { LOOK_COOLDOWN_MS } from "../shared/characters.js";
import { boxFromManifest } from "../shared/vote.js";
import { POSITION_SLACK } from "../shared/world.js";

/** A wall with one box, Coin Flip's (test games included). */
export const coinWall = () => ({ boxes: [boxFromManifest(coinFlipManifest, { test: true })], games: new Map([["coin-flip", coinFlip]]) });

/** A room of seated, connected players at 1000 ms, on `wall` (one box by default). */
export function party(names, wall = coinWall()) {
  const core = new LobbyCore({ ...wall, seed: 7, code: "BCDFGH", now: 1000 });
  for (const name of names) core.connect(core.join(name, 1000).token, 1000);
  return core;
}

/** Walks a seat's piece to x in steps the room believes, each within its slack; it may still be moving. */
export function walkNear(core, seat, x, now) {
  const m = core.members[seat];
  while (Math.abs(x - m.x) > 1) core.move(seat, { x: Math.abs(x - m.x) > POSITION_SLACK ? m.x + Math.sign(x - m.x) * (POSITION_SLACK - 10) : x, d: 0, r: m.rev }, now);
}

/** Puts a seat's piece at x, standing, facing `face`, in steps the room believes. */
export function place(core, seat, x, now, face = 1) {
  walkNear(core, seat, x, now);
  const m = core.members[seat];
  core.move(seat, { x, d: face, r: m.rev }, now);
  core.move(seat, { x, d: 0, r: m.rev }, now);
}

/** place, then the room looks at where everyone stands (the lights, the boxes) at once. */
export function placeEvaluated(core, seat, x, now, face = 1) {
  place(core, seat, x, now, face);
  core.evaluate(now);
}

/** Makes a seat `character`, its look's cooldown long over at `now`. */
export function be(core, seat, character, now = 1000) {
  core.members[seat].character = character;
  core.members[seat].lookAt = now - LOOK_COOLDOWN_MS * 10;
}
