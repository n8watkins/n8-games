// Who Am I?'s moments that a player's phone marks with a sound and a buzz, worked out from two
// views in a row (the one before and the one now). Pure, so it is unit tested
// (test/page-cues.test.js); who-am-i/sound.js plays them. As the live game (its gameCues.ts):
//   - attention: your turn starts (each new move in trade turns), a typed question waits for your
//     answer, or the other player's guess waits for you to confirm it;
//   - success: a guess was confirmed right;
//   - victory, defeat or draw: the reveal that decided the match.
// Only a player's phone has cues: a watcher and the big screen are quiet.

/** What this player must act on now, as a key that changes with each new call to act; or null. */
function attentionKey(v) {
  if (v?.phase !== "playing" || v.you?.role !== "player") return null;
  const t = v.turn;
  const me = v.you.seat;
  if (t.seat !== me) {
    if (t.phase === "confirming") return `confirm:${v.round}:${t.seat}:${t.confirmSince}`;
    const waiting = t.log.find((e) => e.kind === "question" && e.answer === null);
    return waiting ? `answer:${waiting.id}` : null;
  }
  // A move begins with nothing asked yet and a fresh deadline (the rules set one per move).
  return t.phase === "asking" && !t.moveAsked ? `turn:${v.round}:${t.seat}:${t.deadline}` : null;
}

/** The right guesses a view shows, as `round:seat`. */
function rightGuesses(v) {
  if (!v) return [];
  if ((v.phase === "reveal" || v.phase === "over") && v.reveal) return v.reveal.entries.filter((e) => e.result === "correct").map((e) => `${v.reveal.round}:${e.seat}`);
  return Object.entries(v.results ?? {})
    .filter(([, r]) => r === "correct")
    .map(([seat]) => `${v.round}:${seat}`);
}

const isDecided = (v) => v?.phase === "reveal" && v.reveal?.matchOver === true;

/**
 * The cues for the change from `before` to `now`, for this phone. `before` is null on the first
 * view a page gets (a reload, a late mount): nothing is played for what was already there.
 */
export function cuesFor(before, now) {
  if (!before || now?.you?.role !== "player") return [];
  if (isDecided(now) && !isDecided(before)) {
    const top = Math.max(...now.players.map((p) => p.score));
    const winners = now.players.filter((p) => p.score === top);
    return [winners.length > 1 ? "draw" : winners[0].seat === now.you.seat ? "victory" : "defeat"];
  }
  const cues = [];
  const had = new Set(rightGuesses(before));
  if (rightGuesses(now).some((k) => !had.has(k))) cues.push("success");
  const call = attentionKey(now);
  if (call && call !== attentionKey(before) && !cues.includes("success")) {
    // A move given back after the other player's confirm is the same turn going on: no new call.
    const sameTurn = before.phase === "playing" && before.turn?.seat === now.turn.seat && before.round === now.round && call.startsWith("turn:") && before.turn.phase === "confirming";
    if (!sameTurn) cues.push("attention");
  }
  return cues;
}
