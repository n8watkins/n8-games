// The deploy's question to GitHub (`npm run deploy` runs predeploy.mjs --deploy): has the gate
// workflow (.github/workflows/predeploy-gate.yml) already passed on this exact commit? If it has,
// the deploy skips the local browser steps and goes on to the upload; if not, it says why in one
// line and runs the whole gate here, as before.
//
// `gateDecision` is pure (its unit tests are deploy-check.test.js beside it): it gets what `gh`
// said and returns the decision. `askGitHub` runs `gh` and never throws.
import { execFileSync } from "node:child_process";

/** The gate's workflow file, as `gh run list --workflow` names it. */
export const GATE_WORKFLOW = "predeploy-gate.yml";

/**
 * The events whose run tested exactly the commit it names. A pull_request run tests GitHub's
 * merge of the branch into main (refs/pull/N/merge), not its head commit, so it never counts.
 */
export const TRUSTED_EVENTS = ["push", "workflow_dispatch"];

/**
 * Whether the deploy may skip the local gate, from what GitHub said about the gate's runs.
 *
 * `gh` is one of:
 * - { ok: false, reason }    `gh` is missing, not logged in, or its call failed (reason says which);
 * - { ok: true, runs }       the gate workflow's runs on `sha`, as `gh run list --json
 *                            databaseId,headSha,event,status,conclusion,url,createdAt` gives them.
 *
 * Returns { skipLocal, line }: `line` is the one line the deploy prints either way.
 * A green run on the commit is enough even when a later one failed: the local gate it replaces
 * also passes once. Runs on another commit or from a pull request are ignored.
 */
export function gateDecision(gh, sha) {
  const short = String(sha ?? "").slice(0, 12);
  const fallback = (why) => ({ skipLocal: false, line: `GitHub gate: ${why}; running the full gate here.` });
  if (!sha) return fallback("no commit to look up");
  if (!gh?.ok) return fallback(`could not ask GitHub (${gh?.reason ?? "no answer"})`);
  const runs = (Array.isArray(gh.runs) ? gh.runs : []).filter((r) => r?.headSha === sha && TRUSTED_EVENTS.includes(r.event));
  if (!runs.length) return fallback(`no ${GATE_WORKFLOW} run on ${short} (from a push to main or "Run workflow")`);
  const green = runs.find((r) => r.status === "completed" && r.conclusion === "success");
  if (green) return { skipLocal: true, line: `GitHub gate: passed on ${short} (${green.url}); running here only the steps it leaves out.` };
  const latest = [...runs].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  if (latest.status !== "completed") return fallback(`the run on ${short} is still ${latest.status.replace(/_/g, " ")} (${latest.url})`);
  return fallback(`the run on ${short} ended ${latest.conclusion || "without a result"} (${latest.url})`);
}

/** What `gh` says about the gate's runs on `sha`, in the shape gateDecision takes. Never throws. */
export function askGitHub(sha, { cwd, run = execFileSync } = {}) {
  const gh = (args) => run("gh", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000, env: { ...process.env, GH_PROMPT_DISABLED: "1" } });
  try {
    gh(["auth", "status"]);
  } catch (err) {
    return { ok: false, reason: err.code === "ENOENT" ? "gh is not installed" : err.signal ? "gh auth status timed out" : "gh is not logged in" };
  }
  try {
    const out = gh(["run", "list", "--workflow", GATE_WORKFLOW, "--commit", sha, "--limit", "20", "--json", "databaseId,headSha,event,status,conclusion,url,createdAt"]);
    return { ok: true, runs: JSON.parse(out) };
  } catch (err) {
    const said = String(err.stderr ?? err.message ?? "").trim().split("\n")[0];
    return { ok: false, reason: `gh run list failed${said ? `: ${said}` : ""}` };
  }
}
