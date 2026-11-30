// Hot Potato, playing alone: the score of a run and the best one kept on this device.
//
// The score is the words the potato was kept alive for: the length of the chain when it burst
// (an appeal that turns a refusal into a word adds one, one that overturns a word takes one off).
// Nothing is sent anywhere. The best lives in this browser's storage, one number per category,
// and where storage is missing or refused (a private window, blocked site data) there is simply
// no saved best: the run still scores and the page never throws.
//
// Pure apart from the storage it is handed, so tests can pass a fake one.

export const BEST_KEY = "n8games.hot-potato.best";

/** The score of a round: the words in its chain. */
export const soloScore = (g) => (g?.chain ? g.chain.length : 0);

const whole = (n) => Number.isInteger(n) && n > 0;

/** The browser's storage, or null when it cannot even be reached. */
export function deviceStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Every saved best, { categoryId: words }. Anything unreadable is left out; never throws. */
export function loadBests(storage = deviceStorage()) {
  try {
    const saved = JSON.parse(storage?.getItem(BEST_KEY) || "{}");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter(([, v]) => whole(v)));
  } catch {
    return {};
  }
}

/** The best for one category, 0 when there is none. */
export const bestFor = (category, storage = deviceStorage()) => loadBests(storage)[category] ?? 0;

/**
 * Records a finished run. Returns { score, best, isNew, saved }: `best` is the best after this run,
 * `isNew` is true only when this run beat an earlier best that was not 0 (a first run with words is
 * a first best, flagged as `first`), `saved` says whether it could be kept.
 */
export function recordRun(category, score, storage = deviceStorage()) {
  const before = bestFor(category, storage);
  const n = whole(score) ? score : 0;
  if (n <= before) return { score: n, best: before, isNew: false, first: false, saved: true };
  const next = { ...loadBests(storage), [category]: n };
  let saved = true;
  try {
    if (!storage) throw new Error("no storage");
    storage.setItem(BEST_KEY, JSON.stringify(next));
  } catch {
    saved = false;
  }
  return { score: n, best: n, isNew: before > 0, first: before === 0, saved };
}
