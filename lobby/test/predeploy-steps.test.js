// The pre-deploy gate (.github/scripts/predeploy.mjs) runs every end-to-end suite a deploy must
// pass, the Table's among them, each against a Worker of its own when they run side by side.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GATE_BUSY_SHARE, STEPS, localOnly, busyShare, cpuTimes, mayStartStep, releaseIdIn, releaseMismatch, stepPort } from "../../.github/scripts/predeploy-steps.mjs";

const ROOT = resolve(import.meta.dirname, "..", "..");
const scripts = JSON.parse(readFileSync(resolve(ROOT, "package.json"), "utf8")).scripts;

describe("the pre-deploy gate's steps", () => {
  it("include the room, the party room, Cork & Bell, Hot Potato, the Table's suites, Paper Masks, the front page's, Tin Derby's, the robot's and slime's moves, the characters' counters, Who Am I?'s, Cork & Bell's switches, a new build's, the room's feel and the production settings", () => {
    expect(STEPS.map(([, script]) => script)).toEqual(["test:counters", "test:moves", "test:release", "test:who-am-i", "test:paper-masks", "test:cork", "test:hot-potato", "test:home", "test:tin-derby", "test:lobby", "test:hearing", "test:two-rooms", "test:cork:switches", "test:table", "test:mode", "test:room", "test:feel", "test:production"]);
  });

  it("leave only Cork & Bell's battle to a gate run by hand: every other step runs on GitHub too", () => {
    expect(localOnly()).toEqual(["test:cork"]);
  });

  it("run Cork & Bell's test switches and the production check against Workers of their own with the production settings, and every other step on the local ones", () => {
    const own = STEPS.filter(([, , options]) => options?.env !== undefined).map(([, script, { env }]) => [script, env]);
    expect(own).toEqual([["test:cork:switches", ""], ["test:production", ""]]);
  });

  it("give the production check its Worker the way the gate gives every step one: --base=<url>", () => {
    const source = readFileSync(resolve(ROOT, "party-kit/test/e2e-production.mjs"), "utf8");
    expect(source).toContain('startsWith("--base=")');
  });

  it("let only test:release run a Worker of its own, which it restarts for each deploy, on a port the gate gives it", () => {
    expect(STEPS.filter(([, , options]) => options?.own).map(([, script]) => script)).toEqual(["test:release"]);
    const source = readFileSync(resolve(ROOT, "lobby/test/e2e-release.mjs"), "utf8");
    expect(source).toMatch(/opt\("port",/);
    // Its builds go to a folder of its own, never dist/public, which the gate's other Workers serve.
    expect(source).toMatch(/--out=\$\{dir\}/);
    const code = source
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*\*)/.test(line))
      .join("\n");
    expect(code).not.toMatch(/dist[/\\]public|landing[/\\]public/);
  });

  it("are each an npm script that exists, named in its own label", () => {
    for (const [name, script] of STEPS) {
      expect(scripts[script], script).toBeDefined();
      expect(name).toContain(`(${script})`);
    }
  });

  it("each get a port of their own side by side, with test:cork alone on its server", () => {
    const ports = STEPS.map((_, i) => stepPort(8853, i));
    expect(new Set(ports).size).toBe(STEPS.length);
    expect(ports).toEqual([8853, 8855, 8856, 8857, 8858, 8859, 8860, 8861, 8862, 8863, 8864, 8865, 8866, 8867, 8868, 8869, 8870, 8871]);
  });
});

describe("the gate's check that its local Workers and their pages name one build", () => {
  const A = "4af2ff5586e4";
  const B = "e0453eb6247d";

  it("passes when every Worker names the build in the shared release.js", () => {
    expect(releaseMismatch([{ base: "http://localhost:8853", release: A }, { base: "http://localhost:8867", release: A }], A)).toBeNull();
  });

  it("fails, naming each Worker that does not, as after #88 (a local and a production-settings build of one tree)", () => {
    const problem = releaseMismatch([{ base: "http://localhost:8853", release: B }, { base: "http://localhost:8867", release: A }], A);
    expect(problem).toMatch(/do not all name the build their pages load \(dist\/public\/release\.js: 4af2ff5586e4\)/);
    expect(problem).toContain("http://localhost:8853 says e0453eb6247d");
    expect(problem).not.toContain("8867");
  });

  it("fails when a Worker gives no answer, or the shared release.js names no build", () => {
    expect(releaseMismatch([{ base: "http://localhost:8853", release: null }], A)).toContain("says nothing");
    expect(releaseMismatch([{ base: "http://localhost:8853", release: A }], null)).toMatch(/names no release id/);
  });

  it("reads the id from a release.js module as the build writes it", () => {
    expect(releaseIdIn(`export const RELEASE = Object.freeze({"id":"${A}","site":"0.1.0"});`)).toBe(A);
    expect(releaseIdIn("export const RELEASE = {};")).toBeNull();
    expect(releaseIdIn(null)).toBeNull();
  });
});

describe("the gate starts its steps while the CPU has room", () => {
  it("reads the CPU's time from /proc/stat, waiting on the disk counted as idle", () => {
    const stat = "cpu  100 5 50 800 40 3 2 0 0 0\ncpu0 50 2 25 400 20 1 1 0 0 0\nintr 12345\n";
    expect(cpuTimes(stat)).toEqual({ idle: 840, total: 1000 });
    expect(cpuTimes("no such line")).toBeNull();
    expect(cpuTimes(null)).toBeNull();
  });

  it("works out the busy share between two readings", () => {
    expect(busyShare({ idle: 800, total: 1000 }, { idle: 1100, total: 2000 })).toBeCloseTo(0.7);
    expect(busyShare({ idle: 800, total: 1000 }, { idle: 1800, total: 2000 })).toBe(0);
    // Unknown: no reading, or no time passed.
    expect(busyShare(null, { idle: 1, total: 2 })).toBeNull();
    expect(busyShare({ idle: 1, total: 2 }, { idle: 1, total: 2 })).toBeNull();
  });

  it("starts the next step under the line, holds it back over it, and always starts one when none runs", () => {
    expect(GATE_BUSY_SHARE).toBe(0.7);
    expect(mayStartStep(3, 0.5)).toBe(true);
    expect(mayStartStep(3, 0.7)).toBe(false);
    expect(mayStartStep(3, 0.95)).toBe(false);
    expect(mayStartStep(0, 1)).toBe(true);
    // No reading of the CPU (no /proc/stat): never held back.
    expect(mayStartStep(3, null)).toBe(true);
  });
});
