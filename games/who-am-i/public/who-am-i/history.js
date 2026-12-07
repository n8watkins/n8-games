// A player's history of Who Am I?, kept on their own phone (localStorage): the names they were
// dealt, newest first. It is shown as "Names you've played", and sent to the rules at the start of
// each match (the `seen` move) so a deal can give this phone a name it has not had.
//
// The secrecy rule (README, "At the Table: the page"): nothing is stored before a round's reveal.
// A record is written only from a player's view of a round's reveal (phase "reveal"), when both
// names are public, and it holds only this player's own revealed name, its pack, how the round went
// and when. Never the other player's name, a hint, a question or anything of a round still on.
// A match that ends with no reveal (a forfeit, an idle table) records nothing for its unfinished
// round, and a watcher or the big screen records nothing at all.
//
// Every read and write is wrapped: private browsing, a full disk or storage turned off simply
// means no history, never an error.

export const HISTORY_KEY = "who-am-i:history";
/** Rounds kept; the oldest go first. */
export const HISTORY_MAX = 200;
/** Names sent to the rules at most (rules.js SEEN_MAX). */
export const SEEN_SENT = 60;

function store() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The history as kept: { rounds: [{ k, at, name, pack, result }], asked }. Empty when there is none or it cannot be read. */
export function readHistory(storage = store()) {
  try {
    const raw = JSON.parse(storage?.getItem(HISTORY_KEY) ?? "null");
    if (raw && raw.v === 1 && Array.isArray(raw.rounds)) {
      const rounds = raw.rounds.filter((r) => r && typeof r.name === "string" && typeof r.pack === "string" && typeof r.k === "string");
      return { rounds, asked: raw.asked === true };
    }
  } catch {
    // Unreadable: start again.
  }
  return { rounds: [], asked: false };
}

function write(storage, history) {
  if (!storage) return false;
  try {
    storage.setItem(HISTORY_KEY, JSON.stringify({ v: 1, rounds: history.rounds.slice(0, HISTORY_MAX), asked: history.asked }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Keeps this player's own name from a round's reveal. `view` is the rules' view for this phone;
 * `match` names the match (the party's code and the room's game count), so a reload or a second
 * snapshot of the same reveal writes nothing more. Returns true when something was written.
 * Anything but a player's view of a reveal writes nothing.
 */
export function recordReveal(view, match, { storage = store(), now = Date.now(), persist = askPersist } = {}) {
  if (view?.phase !== "reveal" || view.you?.role !== "player" || !view.reveal) return false;
  const mine = view.reveal.entries.find((e) => e.seat === view.you.seat);
  if (!mine || mine.result === "unfinished" || typeof mine.name !== "string") return false;
  const k = `${match}:${view.reveal.round}`;
  const history = readHistory(storage);
  if (history.rounds.some((r) => r.k === k)) return false;
  history.rounds.unshift({ k, at: now, name: mine.name, pack: mine.pack, result: mine.result });
  const first = !history.asked;
  history.asked = true;
  const ok = write(storage, history);
  // Asked once ever: keep this site's storage through the browser's clean-ups where it allows.
  if (ok && first) persist();
  return ok;
}

/** Asks the browser to keep this site's storage (once; the answer does not matter). */
function askPersist() {
  try {
    void globalThis.navigator?.storage?.persist?.().catch(() => {});
  } catch {
    // Not offered here.
  }
}

/** The names this phone has played, newest first, each once: [{ name, pack, times, last }]. */
export function namesPlayed(history = readHistory()) {
  const out = new Map();
  for (const r of history.rounds) {
    const key = `${r.pack}|${r.name}`;
    const seen = out.get(key);
    if (seen) seen.times += 1;
    else out.set(key, { name: r.name, pack: r.pack, times: 1, last: r.at, result: r.result });
  }
  return [...out.values()];
}

/** What the rules are sent: the names, newest first, at most SEEN_SENT. */
export function seenMove(history = readHistory()) {
  return { t: "seen", names: namesPlayed(history).slice(0, SEEN_SENT).map(({ name, pack }) => ({ name, pack })) };
}

/** Forgets every name on this phone (it still remembers that it asked to keep its storage). */
export function clearHistory(storage = store()) {
  const { asked } = readHistory(storage);
  if (!asked) {
    try {
      storage?.removeItem(HISTORY_KEY);
      return true;
    } catch {
      return false;
    }
  }
  return write(storage, { rounds: [], asked });
}
