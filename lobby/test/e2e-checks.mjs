// What the browser suites of the Floor's moves (e2e-moves.mjs) and counters (e2e-counters.mjs)
// share: their options, their checks and the drawn checks no frame fell in, and the room's own
// clock and view, read from outside the room.

/** The value of `--k=value` among this script's arguments, or `d`. */
export const opt = (k, d, args = process.argv.slice(2)) => (args.find((a) => a.startsWith("--" + k + "=")) ?? "--" + k + "=" + d).split("=").slice(1).join("=");

export const section = (name) => console.log("\n     -- " + name);

/**
 * A run's checks. `check(ok, what)` prints it and keeps it as a problem when it failed.
 *
 * `seen(ok, what, why)` is a check of what a page drew, judged on the frames it drew: `ok` true or
 * false when a frame fell where it could show the thing, null when none did (a page starved of
 * frames on a busy machine). An unseen check does not fail by itself, but the run counts them, and
 * `finish` fails it if more than `unseenShare` of its drawn checks went unseen (a run that saw
 * nothing cannot pass as clean), or if one check went unseen every time it ran, once it ran at
 * least `neverSeenAfter` times. What the room did is checked from its messages in every run,
 * frames or not.
 */
export function checks({ unseenShare = 0.25, neverSeenAfter = 1 } = {}) {
  const problems = [];
  const drawn = { all: 0, unseen: [], byCheck: new Map() };
  const check = (ok, what) => {
    console.log((ok ? "ok   " : "FAIL ") + what);
    if (!ok) problems.push(what);
  };
  /** Which check this is, the same in each look and attempt: its words before the details, numbers left out. */
  const checkId = (what) => what.split(" (")[0].replace(/^(flat|3d|3D): /, "").replace(/-?\d+(\.\d+)?/g, "#");
  const seen = (ok, what, why = "no frame fell inside it") => {
    drawn.all++;
    const id = checkId(what);
    const tally = drawn.byCheck.get(id) ?? { seen: 0, unseen: 0 };
    drawn.byCheck.set(id, tally);
    if (ok === null) {
      tally.unseen++;
      drawn.unseen.push(what);
      console.log("seen? " + what + " (not seen: " + why + ")");
      return;
    }
    tally.seen++;
    check(ok, what);
  };
  /** Problems with what went unseen (see above). */
  const unseenProblems = () => {
    const out = [];
    if (drawn.unseen.length > unseenShare * drawn.all) out.push(`too many drawn checks went unseen: ${drawn.unseen.length} of ${drawn.all} (at most ${Math.floor(unseenShare * drawn.all)})`);
    for (const [id, { seen: n, unseen }] of drawn.byCheck) if (n === 0 && unseen >= neverSeenAfter) out.push(`never seen in the ${unseen} time(s) it ran: ${id}`);
    return out;
  };
  /** Says what went unseen and every problem, and ends the process: 1 if there was any. */
  const finish = () => {
    console.log(`\n${drawn.unseen.length} of ${drawn.all} drawn checks went unseen (a page drew no frame inside them)${drawn.unseen.length ? ":\n  " + drawn.unseen.join("\n  ") : ""}`);
    problems.push(...unseenProblems());
    console.log(problems.length ? `\n${problems.length} problem(s):\n- ` + problems.join("\n- ") : "\nAll good.");
    process.exit(problems.length ? 1 : 0);
  };
  return { problems, check, seen, finish };
}

let pings = 0;
/**
 * The room's own clock, read through a bare socket `c` (client.mjs): the room answers a ping with
 * the time it handled it (`s`), and handles one socket's words in the order they were sent. A ping
 * sent just before and just after a move therefore brackets the moment the room handled that move,
 * however long this process (or the machine) took to send or hear anything. A move whose outcome
 * depends on timing (two hooks "at once", a fade within a pull) is judged on this, not on when this
 * process saw what: a busy machine can leave a message unread for longer than a pull lasts.
 * Resolves with the room's time, or null when no answer came in 10 s.
 */
export const roomClock = (c) => {
  const n = (pings += 1);
  c.send({ t: "ping", c: n });
  return c.wait((m) => m.t === "pong" && m.c === n, 10000).then((m) => m.s, () => null);
};

/** The room `code`'s whole view from the local server's debug route (`api`: partyApi's), and its members alone. */
export function roomViews(api, code) {
  const roomView = async () => (await (await fetch(`${api}/debug/${code}`)).json()).room.view;
  const where = async () => (await roomView()).members;
  return { roomView, where };
}
