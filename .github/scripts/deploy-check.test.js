// The deploy's question to GitHub (deploy-check.mjs): skip the local gate only on a green gate run
// on the exact commit, from a push or "Run workflow"; anything else falls back to the local gate.
import { describe, expect, it } from "vitest";
import { GATE_WORKFLOW, askGitHub, gateDecision } from "./deploy-check.mjs";

const SHA = "2fa2f1a0c3b4d5e6f708192a3b4c5d6e7f809123";
const OTHER = "9f790f829f20bcde9718c5cf0af8f0935f33bcb5";
const run = (over = {}) => ({
  databaseId: 1,
  headSha: SHA,
  event: "push",
  status: "completed",
  conclusion: "success",
  url: "https://github.com/n8watkins/n8-games/actions/runs/1",
  createdAt: "2026-12-07T10:00:00Z",
  ...over,
});

describe("the deploy's gate decision", () => {
  it("skips the local browser steps after a green push run on the exact commit, and names it", () => {
    const d = gateDecision({ ok: true, runs: [run()] }, SHA);
    expect(d.skipLocal).toBe(true);
    expect(d.line).toContain("passed on 2fa2f1a0c3b4");
    expect(d.line).toContain("actions/runs/1");
  });

  it("takes a green run started by hand (Run workflow) as well", () => {
    expect(gateDecision({ ok: true, runs: [run({ event: "workflow_dispatch" })] }, SHA).skipLocal).toBe(true);
  });

  it("takes a green run even when a later run on the same commit failed", () => {
    const runs = [run({ databaseId: 2, conclusion: "failure", createdAt: "2026-12-07T11:00:00Z" }), run()];
    expect(gateDecision({ ok: true, runs }, SHA).skipLocal).toBe(true);
  });

  it("falls back when the only green run is on another commit", () => {
    const d = gateDecision({ ok: true, runs: [run({ headSha: OTHER })] }, SHA);
    expect(d.skipLocal).toBe(false);
    expect(d.line).toBe(`GitHub gate: no ${GATE_WORKFLOW} run on 2fa2f1a0c3b4 (from a push to main or "Run workflow"); running the full gate here.`);
  });

  it("falls back when the only green run came from a pull request (it tested a merge, not this commit)", () => {
    const d = gateDecision({ ok: true, runs: [run({ event: "pull_request" })] }, SHA);
    expect(d.skipLocal).toBe(false);
    expect(d.line).toContain("no predeploy-gate.yml run");
  });

  it("falls back, saying so, while the run is still going", () => {
    const d = gateDecision({ ok: true, runs: [run({ status: "in_progress", conclusion: "" })] }, SHA);
    expect(d).toEqual({ skipLocal: false, line: "GitHub gate: the run on 2fa2f1a0c3b4 is still in progress (https://github.com/n8watkins/n8-games/actions/runs/1); running the full gate here." });
  });

  it("falls back, saying so, while the run is queued", () => {
    expect(gateDecision({ ok: true, runs: [run({ status: "queued", conclusion: "" })] }, SHA).line).toContain("is still queued");
  });

  it("falls back, naming the latest run's result, when it failed or was cancelled", () => {
    const failed = gateDecision({ ok: true, runs: [run({ conclusion: "failure" })] }, SHA);
    expect(failed.skipLocal).toBe(false);
    expect(failed.line).toContain("ended failure");
    const runs = [run({ databaseId: 1, conclusion: "failure", createdAt: "2026-12-07T10:00:00Z" }), run({ databaseId: 2, conclusion: "cancelled", url: "u2", createdAt: "2026-12-07T11:00:00Z" })];
    expect(gateDecision({ ok: true, runs }, SHA).line).toContain("ended cancelled (u2)");
  });

  it("falls back when there are no runs at all", () => {
    expect(gateDecision({ ok: true, runs: [] }, SHA).skipLocal).toBe(false);
  });

  it("falls back, with gh's reason, when GitHub could not be asked", () => {
    const d = gateDecision({ ok: false, reason: "gh is not logged in" }, SHA);
    expect(d).toEqual({ skipLocal: false, line: "GitHub gate: could not ask GitHub (gh is not logged in); running the full gate here." });
  });

  it("falls back with no commit to look up", () => {
    expect(gateDecision({ ok: true, runs: [run()] }, "").skipLocal).toBe(false);
  });
});

describe("asking GitHub", () => {
  const fake = (answers) => {
    const calls = [];
    const fn = (cmd, args) => {
      calls.push([cmd, ...args].join(" "));
      const a = answers[args[0] + " " + args[1]];
      if (a instanceof Error) throw a;
      return a ?? "";
    };
    return { fn, calls };
  };
  const err = (props) => Object.assign(new Error("failed"), props);

  it("says gh is missing when it is not installed", () => {
    const { fn } = fake({ "auth status": err({ code: "ENOENT" }) });
    expect(askGitHub(SHA, { run: fn })).toEqual({ ok: false, reason: "gh is not installed" });
  });

  it("says gh is not logged in when auth status fails", () => {
    const { fn } = fake({ "auth status": err({ status: 1 }) });
    expect(askGitHub(SHA, { run: fn })).toEqual({ ok: false, reason: "gh is not logged in" });
  });

  it("lists the gate workflow's runs on the exact commit", () => {
    const { fn, calls } = fake({ "run list": JSON.stringify([run()]) });
    expect(askGitHub(SHA, { run: fn })).toEqual({ ok: true, runs: [run()] });
    expect(calls[1]).toContain(`run list --workflow ${GATE_WORKFLOW} --commit ${SHA}`);
  });

  it("passes on gh's first line of complaint when the list fails", () => {
    const { fn } = fake({ "run list": err({ stderr: "HTTP 404: Not Found\nmore" }) });
    expect(askGitHub(SHA, { run: fn })).toEqual({ ok: false, reason: "gh run list failed: HTTP 404: Not Found" });
  });
});
