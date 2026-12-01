// The sound as this device last left it: on or off, and how loud. Kept in the browser's storage,
// which can be missing or refuse (a private window, blocked site data): then the defaults hold and
// nothing breaks.

export const SOUND_KEY = "cork-and-bell:sound";
/** A first visit: quiet until the player asks (a browser plays nothing before a touch anyway), at full volume once on. */
export const SOUND_DEFAULTS = Object.freeze({ on: false, volume: 1 });

/** The page's storage, or null where reaching it throws. */
function storageOf(storage) {
  if (storage !== undefined) return storage;
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

const clampVolume = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, Math.round(v * 100) / 100)) : SOUND_DEFAULTS.volume);

/** {on, volume} as saved on this device, or the defaults. `storage` is for the tests. */
export function loadSound(storage) {
  try {
    const saved = JSON.parse(storageOf(storage)?.getItem(SOUND_KEY) ?? "null");
    if (!saved || typeof saved !== "object") return { ...SOUND_DEFAULTS };
    return { on: saved.on === true, volume: clampVolume(Number(saved.volume)) };
  } catch {
    return { ...SOUND_DEFAULTS };
  }
}

/** Saves {on, volume}; false where the storage would not take it. */
export function saveSound(prefs, storage) {
  try {
    const store = storageOf(storage);
    if (!store) return false;
    store.setItem(SOUND_KEY, JSON.stringify({ on: prefs.on === true, volume: clampVolume(Number(prefs.volume)) }));
    return true;
  } catch {
    return false;
  }
}

/**
 * The master gain for a volume from 0 to 1. Ears hear loudness roughly by its logarithm, so the
 * slider is squared: its middle is a clear step down, not barely quieter. Full volume is the
 * level the stall was mixed at (0.9).
 */
export function gainFor(volume) {
  const v = clampVolume(Number(volume));
  return 0.9 * v * v;
}
