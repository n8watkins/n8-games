// Starting a party (/start/), as plain rules, so site/test/start.test.js checks each one. The page
// is start.js.
//
// ONE party a device: the party this tab started here is kept by its code (STARTED_KEY, in
// sessionStorage, beside the session the kit's client keeps for the party room). Coming back to
// /start/ (the back button from the Floor or the Table, or Start a party again) picks that same
// party up instead of making another, as long as its seat is still this tab's. Only a party this
// tab started is picked up: a party it joined with someone else's code is not its to move.

import { MODE_PAGE, isMode, modeOf } from "/lobby/shared/mode.js";

/** The code of the party this tab started at /start/ (sessionStorage). */
export const STARTED_KEY = "n8games:started";
/** Where the host asked to take that party, until it is there: a reload on the way goes on there (sessionStorage). */
export const GOING_KEY = "n8games:start-going";
/** How long the room has to answer a switch before the page says so. */
export const SWITCH_WAIT_MS = 6000;

/**
 * Whether to pick this tab's party up again instead of making one: the kit's saved session for
 * the party room (`saved`, {code, token, ...} or null) is for the party this tab started here
 * (`started`, a code or null).
 */
export function reusable(saved, started) {
  return !!(saved && typeof saved.token === "string" && saved.token && typeof saved.code === "string" && saved.code && saved.code === started);
}

/**
 * What to do next for a party on its way to `want` (a mode), given the room as last heard
 * (`room`, or null before the room has answered) and whether the switch was already asked for:
 * {go: path} to go there now, {ask: mode} to ask the room to switch, or {wait: true}.
 */
export function nextStep(room, want, asked = false) {
  if (!isMode(want) || !room) return { wait: true };
  if (modeOf(room) === want) return { go: MODE_PAGE[want] };
  return asked ? { wait: true } : { ask: want };
}

/** The four digits of a party's code, for the page (the room's pin): "4827" -> ["4","8","2","7"]. */
export function digitsOfPin(pin) {
  return /^\d{4}$/.test(String(pin ?? "")) ? String(pin).split("") : [];
}

/** What a start link asks for: ?game=<id> (a game's "Play with friends"), ?at=table (the old /table/), ?as=screen. */
export function startAsks(search) {
  let params;
  try {
    params = new URLSearchParams(search);
  } catch {
    params = new URLSearchParams();
  }
  const game = params.get("game");
  const at = params.get("at");
  return {
    game: game && /^[a-z0-9-]{1,40}$/.test(game) ? game : null,
    at: at === "table" ? "turn-based" : at === "floor" ? "party-games" : null,
    as: params.get("as") === "screen" ? "screen" : "player",
  };
}
