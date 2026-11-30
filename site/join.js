// Joining a party with its code, from the front page: what is said for each answer. Plain rules
// and words, no page, so site/test/home.test.js checks every state.
//
// A party has one four-digit code whether it is on the Floor or at the Table
// (lobby/shared/mode.js), so one field joins either. The code is looked up once
// (GET /api/lobby/join/CODE); a wrong one is said in place, and a good one goes to the party
// room's way in, which takes the player to wherever the party is.

/** A whole code: four digits, as the host's screen shows it. */
export const CODE = /^\d{4}$/;

/** Where each mode of a party is, in the words of the line that says it was found. */
export const WHERE = { "party-games": "on the Floor", "turn-based": "at the Table" };

/** What the field keeps of what was typed or pasted: its digits, four at most. */
export const digitsOf = (typed) => String(typed ?? "").replace(/\D/g, "").slice(0, 4);

/** What is wrong with a code before it is looked up, or null when it is a whole code. */
export function codeProblem(code) {
  if (CODE.test(code ?? "")) return null;
  return code ? "A code is four digits. Check the host's screen." : "Type the four digits from the host's screen.";
}

/**
 * What the look-up's answer means: {wrong: words} to say in place and stay, {found: words,
 * preview} to say and go on (the preview goes along to the way in), or {} to go on and let the
 * way in ask again (no answer, or one this page does not know).
 */
export function lookupAnswer({ status = 0, data = null } = {}) {
  if (data?.error === "not_found" || status === 404) return { wrong: "No party has that code right now. Check the four digits." };
  if (data?.error === "rate_limited") return { wrong: typeof data.message === "string" ? data.message : "Too many tries. Wait a few minutes and try again." };
  if (data?.preview?.full) return { wrong: "That party is full: every seat is taken. Start one of your own, or ask the host." };
  if (data?.preview) return { found: `Found it: the party is ${WHERE[data.preview.mode] ?? WHERE["party-games"]}. Taking you there…`, preview: data.preview };
  return {};
}

/** Where a code is joined: the party room's way in, which moves the player to the Table if the party is there. */
export const joinPath = (code) => `/lobby/?join=${encodeURIComponent(code)}`;
