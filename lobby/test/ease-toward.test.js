// Another player's walking piece is drawn at its own speed on a page that draws few frames, and
// when that page's pace changes in the middle of the walk (move-state.js: easeToward, used by both
// looks). The pre-deploy gate on GitHub's runners, where the 3D look is drawn in software, once
// measured all three characters 20% fast alike: the frame step is capped at 0.1 s, so a piece
// trailed a third of a frame behind while frames were half a second apart and caught up when they
// came quicker.
import { describe, expect, it } from "vitest";
import { easeToward } from "../public/move-state.js";
import { posAt, walkSpeed } from "../shared/world.js";

/** A pawn walking right from 300 at 0 ms, drawn at each of `gaps` (ms between frames): [{t, x}]. */
function drawn(gaps) {
  const net = { x: 300, d: 1, t: 0 };
  const p = { rx: 300 };
  const path = [];
  let t = 0;
  easeToward(p, posAt(net, t, "pawn"), t);
  for (const gap of gaps) {
    t += gap;
    easeToward(p, posAt(net, t, "pawn"), t);
    path.push({ t, x: p.rx });
  }
  return path;
}

/** The speed drawn from 700 ms into the walk to its end, as a share of the pawn's own (as test:counters measures it). */
function share(path) {
  const seen = path.filter((f) => f.t > 700);
  return (((seen.at(-1).x - seen[0].x) / (seen.at(-1).t - seen[0].t)) * 1000) / walkSpeed("pawn");
}

describe("another player's walk is drawn at its own speed whatever the page's pace", () => {
  it("sixty frames a second", () => {
    expect(share(drawn(Array(100).fill(1000 / 60)))).toBeCloseTo(1, 2);
  });

  it("two frames a second: no further behind than a quick page's piece", () => {
    const path = drawn(Array(4).fill(500));
    expect(share(path)).toBeCloseTo(1, 2);
    const behind = posAt({ x: 300, d: 1, t: 0 }, path.at(-1).t, "pawn") - path.at(-1).x;
    expect(behind).toBeLessThan(walkSpeed("pawn") * 0.07);
  });

  it("frames half a second apart, then a tenth: not drawn fast as it catches up", () => {
    expect(Math.abs(share(drawn([500, 500, ...Array(8).fill(100)])) - 1)).toBeLessThan(0.06);
  });

  it("frames a tenth of a second apart, then four tenths: not drawn slow", () => {
    expect(Math.abs(share(drawn([...Array(9).fill(100), 400, 400])) - 1)).toBeLessThan(0.06);
  });

  it("a clock that steps back moves nothing", () => {
    const p = { rx: 300 };
    easeToward(p, 400, 1000);
    easeToward(p, 400, 1100);
    const x = p.rx;
    easeToward(p, 400, 900);
    expect(p.rx).toBe(x);
  });
});
