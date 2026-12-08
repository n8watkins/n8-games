// The end-to-end steps of the pre-deploy gate (.github/scripts/predeploy.mjs), in the order they
// run one after another: [what it is, the npm script, options?]. Each script takes --base=<local Worker>.
// Options: `env`, the wrangler environment of a fresh Worker of the step's own ("" is production's
// settings; without it the step shares the gate's "local" Worker when the steps run one after another).
// `own`: the step starts (and restarts) a Worker of its own from builds of its own, never in
// dist/public: the gate starts none for it and gives it a free port instead (--port=<port>).
// `local`: the step is left out of the GitHub workflow (`predeploy.mjs --list`) and runs only in a
// full gate run on a machine (`npm run gate`, by hand, or a deploy with no green GitHub run). A
// deploy that trusts a green GitHub run does not run it: the machine deploying may have no card.
// Cork & Bell's battle is one: three pages of a 3D game drawn in software on a hosted runner
// manage about 0.1 frames a second, so the test's questions outlast the 90-second round
// (docs/test-timing-audit.md).
// Kept in a module of its own so a unit test can check the gate covers what it must
// (lobby/test/predeploy-steps.test.js).
// Longest first (their times in the card gates of 2026-11-29 and 30): side by side, the steps start
// in this order and wait their turn for the card's tokens, so a long step started last would hold
// the whole gate up after the others were done. No step needs another to have run before it.
export const STEPS = [
  ["the characters' counters (the charged kick, the speeds, the hooks and touches on each other), a phone and a big screen in both looks, headless browser (test:counters)", "test:counters"],
  ["the robot's and the slime's moves on the Floor, in both looks, every phone checked frame by frame, headless browser (test:moves)", "test:moves"],
  ["a new build reaching the pages already open: deploys, a rollback, both protocols, on a Worker of its own, headless browser (test:release)", "test:release", { own: true }],
  ["Who Am I? at the Table, four matches with every secret checked and the away timer run out, headless browser (test:who-am-i)", "test:who-am-i"],
  ["Paper Masks at the Table, three whole matches side by side, each in a party of its own, with every secret checked, headless browser (test:paper-masks)", "test:paper-masks"],
  ["Cork & Bell in the party room, the battle and the round alone side by side, headless browser (test:cork)", "test:cork", { local: true }],
  ["Hot Potato, its cases four at a time in one browser, headless (test:hot-potato)", "test:hot-potato"],
  ["the front page: joining with a code, starting a party, the three demos and every way out, headless browser (test:home)", "test:home"],
  ["Tin Derby in the party room, one short race with every trouble at once, headless browser (test:tin-derby)", "test:tin-derby"],
  ["party room, over sockets, a round of Cork & Bell played until the corks run out (test:lobby)", "test:lobby"],
  ["Hot Potato's hearing test, headless browser (test:hearing)", "test:hearing"],
  ["the Floor and the Table side by side, headless browser (test:two-rooms)", "test:two-rooms"],
  ["Cork & Bell's test switches and high score board with the production settings, headless browser (test:cork:switches)", "test:cork:switches", { env: "" }],
  ["a game at the Table, headless browser (test:table)", "test:table"],
  ["the switch between the Floor and the Table, over sockets (test:mode)", "test:mode"],
  ["room, over sockets (test:room)", "test:room"],
  ["how the room feels: the way in, the buttons, the cooldown, the bump and the safe time after it as drawn, the board, and that a bump sets no timer, headless browser in software (test:feel)", "test:feel"],
  ["the production settings over sockets, no browser: no test switch, ?lag= refused, the room rate limit, other sites turned away, the QR endpoint and the security headers (test:production)", "test:production", { env: "" }],
];

/**
 * The port of step `i` when the steps run side by side, each against a Worker of its own:
 * PREDEPLOY_PORT, then +2, +3 and on (+1 is left free, as it always was).
 */
/** The npm scripts of the steps GitHub's workflow leaves out (`local`): only a full gate run on a machine runs them. */
export const localOnly = () => STEPS.filter(([, , options]) => options?.local).map(([, script]) => script);

export const stepPort = (base, i) => base + (i === 0 ? 0 : i + 1);

/**
 * Whether the gate's local Workers and the pages they serve name one build, or a plain message
 * saying how they do not. The Workers share dist/public, and each rebuilt it as it started: every
 * Worker's own record (`releases`: [{base, release}], from each one's /api/version) must name the
 * build in the shared dist/public/release.js (`fileId`), or its pages would believe a new
 * version is out and reload themselves in the middle of the suites (as after #88, when a local
 * and a production-settings build of one tree had different ids).
 */
export function releaseMismatch(releases, fileId) {
  if (!fileId) return "dist/public/release.js names no release id: the build did not write it.";
  const off = releases.filter((w) => w.release !== fileId);
  if (!off.length) return null;
  return [
    `The local Workers do not all name the build their pages load (dist/public/release.js: ${fileId}):`,
    ...off.map((w) => `  ${w.base} says ${w.release ?? "nothing (no /api/version answer)"}`),
    "Two builds of one tree must make one release id (scripts/release.mjs, releaseId); otherwise every page would take itself for an old one and reload.",
  ].join("\n");
}

/** The release id in a release.js module's text, or null. */
export const releaseIdIn = (text) => /"id":"([0-9a-f]{12})"/.exec(text ?? "")?.[1] ?? null;

/**
 * The share of the CPU above which the gate starts no more of its steps (side by side), unless
 * none of them is running. Its timed steps (a tug of war is two hooks within 120 ms) give way when
 * the machine has no time to spare for them: all sixteen started at once on a machine other work
 * already kept busy, and each run failed on a different one (2026-11-29, load 38 to 44 on 14
 * threads). Started while the CPU has room, they wait instead, and the gate only takes longer.
 */
export const GATE_BUSY_SHARE = 0.7;

/**
 * The CPU's time so far from the first line of /proc/stat ("cpu  user nice system idle iowait
 * irq softirq steal ..."): {idle, total}, waiting on the disk counted as idle. Null for text
 * that is not such a line (no /proc/stat: the gate then never holds a step back).
 */
export function cpuTimes(text) {
  const fields = /^cpu\s+(.*)$/m.exec(text ?? "")?.[1]?.trim().split(/\s+/).map(Number);
  if (!fields || fields.length < 4 || fields.some((n) => !Number.isFinite(n))) return null;
  const total = fields.slice(0, 8).reduce((a, b) => a + b, 0);
  return { idle: fields[3] + (fields[4] ?? 0), total };
}

/** The share of the CPU that was busy between two readings of cpuTimes, 0 to 1 (null if unknown). */
export function busyShare(before, after) {
  if (!before || !after) return null;
  const total = after.total - before.total;
  if (!(total > 0)) return null;
  return Math.min(1, Math.max(0, 1 - (after.idle - before.idle) / total));
}

/** Whether the gate may start its next step now: always when none of its steps runs, else while the CPU has room. */
export const mayStartStep = (running, busy) => running === 0 || busy === null || busy < GATE_BUSY_SHARE;
