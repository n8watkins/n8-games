// The pure part of the PIN directory, so it can be tested without the Workers runtime.
export const PIN_DIRECTORY_NAME = "pins";
export const PIN_LENGTH = 4;
/** A PIN lasts this long unless it is refreshed. */
export const PIN_TTL_MS = 15 * 60_000;
/** A released PIN is not reused for this long, so a late typist never lands in another room. */
export const PIN_COOLDOWN_MS = 10 * 60_000;
export const PIN_SPACE = 10 ** PIN_LENGTH;
/** Above this many live PINs none are issued, which keeps guessing odds at 50% or lower. */
export const MAX_LIVE_PINS = PIN_SPACE / 2;

/**
 * Wrong PINs looked up across the whole site, from every address together. The door limits each
 * address (limit-logic.js, pin_short and pin_long); this stops a guesser spread over many. A bucket
 * of `burst` misses refills at `perMinute`; while it is empty every PIN look-up is refused, right
 * or wrong (refusing only the misses would still let the guesser's hits through). A room's
 * 6-letter code is never counted or refused here, and join links and their QR codes carry that
 * code (party-client.js, joinUrl), so only a typed PIN ever waits out an empty bucket.
 *
 * Why these numbers: a party with a typo or two costs a miss or two, so 30 at once is far beyond
 * the whole site's honest traffic. Spent, it gives a miss back every 20 seconds, so once a burst
 * of guessing stops, PINs work again within 20 seconds, and in full within ten minutes. A guesser
 * who keeps it empty gets 3 tries a minute for everyone put together (4,320 a day), about what
 * three addresses got on their own before; with 20 rooms open, 1 guess in 500 finds one.
 */
export const PIN_MISSES = { burst: 30, perMinute: 3 };

/** What the site's PIN look-ups say while the misses are spent. */
export const PIN_MISSES_MESSAGE = "Too many wrong codes have been tried on the site just now. Try again in a minute.";

/** How many misses are left at `now`, from the saved `{tokens, at}` (null: none spent yet). */
export function missesLeft(saved, now, rule = PIN_MISSES) {
  if (!saved) return rule.burst;
  return Math.min(rule.burst, saved.tokens + (Math.max(0, now - saved.at) / 60_000) * rule.perMinute);
}

export function isPin(value) {
  return typeof value === "string" && /^\d{4}$/.test(value);
}

export function randomIndex(size) {
  // Rejection sampling keeps every index equally likely.
  const limit = 2 ** 32 - (2 ** 32 % size);
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return buf[0] % size;
  }
}

/** Picks uniformly among the PINs not in `occupied`, or null when none are free. */
export function pickFreePin(occupied, pick = randomIndex) {
  const free = [];
  for (let n = 0; n < PIN_SPACE; n++) {
    const pin = String(n).padStart(PIN_LENGTH, "0");
    if (!occupied.has(pin)) free.push(pin);
  }
  return free.length ? free[pick(free.length)] : null;
}

