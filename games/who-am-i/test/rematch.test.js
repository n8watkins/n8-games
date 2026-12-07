// The rematch (both players tap Rematch, or one taps Change settings, on the reveal that decided
// the match) and a phone's play history (`seen`), in the rules: what a match leaves for the next
// one of the same two (`carry`), how the next one reads it, and how a history narrows a deal no
// more than SEEN_SHARE of the pool. The same through the real party room is in at-table.test.js.
import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, REMATCH_MS, SEEN_MAX, SEEN_SHARE, SYSTEM, TIMERS, carry, create, decided, done, nextDeadline, standings, view } from "../rules.js";
import { DIFFICULTY_POOLS, IDENTITIES, getIdentity, packIdentities, poolSize } from "../deck.js";
import { T0, Table, must, testSecret } from "./table.js";

/** Plays a match of `options` to its deciding reveal, letting `winner` (a seat) take every round it can. */
function toDecided(options = { match: "first-to-3" }, seed = 3, seats = [0, 1]) {
  const t = new Table(seats, { host: seats[0], ...options }, seed);
  t.begin();
  for (let i = 0; i < 30 && !decided(t.state); i++) {
    if (t.phase === "reveal") t.do(seats[0], { t: "next" }, 500);
    else t.rightGuess();
  }
  expect(decided(t.state)).toBe(true);
  return t;
}

/** Every name dealt in a match, from its history of states. */
function namesOf(t) {
  const ids = new Set();
  for (const s of t.history) for (const id of Object.values(s.round?.assign ?? {})) ids.add(id);
  return ids;
}

/** The names a page shows for a history: { name, pack }. */
const shown = (ids) => ids.map((id) => ({ name: getIdentity(id).name, pack: getIdentity(id).pack }));

describe("the rematch vote", () => {
  it("waits for both players: one vote shows on both phones, the second ends the match as decided", () => {
    const t = toDecided();
    const [a, b] = t.state.players.map((p) => p.seat);
    t.do(a, { t: "again", how: "same" }, 1000);
    expect(t.phase).toBe("reveal");
    for (const seat of [a, b, -1]) expect(t.view(seat).rematch.votes).toEqual([a]);
    // The reveal's own deadline still ends it by itself, with no rematch, if the other never votes.
    expect(nextDeadline(t.state)).toBe(t.state.until);
    t.do(b, { t: "again", how: "same" }, 1000);
    expect(done(t.state)).toBe(true);
    expect(t.state.ended.how).toBe("decided");
    expect(t.view(a).next).toBe("same");
    // Scored as any decided match: the room puts both on the Tonight board.
    expect(standings(t.state).map((r) => r.place).sort()).toEqual([1, 2]);
  });

  it("names the loser as the next match's first guesser; after a tie, whoever went second in round 1", () => {
    const t = toDecided({ match: "first-to-3" }, 5);
    const loser = t.state.players.reduce((x, y) => (x.score < y.score ? x : y)).seat;
    expect(t.view(loser).rematch.first).toBe(loser);
    // Five rounds, every round both right: a tie.
    const tie = new Table([0, 1], { host: 0, match: "rounds-5", turnFormat: "keep_going" }, 6);
    tie.begin();
    const starter = tie.state.starter;
    for (let i = 0; i < 40 && !decided(tie.state); i++) {
      if (tie.phase === "reveal") tie.do(0, { t: "next" }, 500);
      else tie.rightGuess();
    }
    expect(tie.state.players[0].score).toBe(tie.state.players[1].score);
    expect(tie.view(0).rematch.first).toBe(1 - starter);
  });

  it("a rematch begins at once with the same choices, the loser first, and none of the last match's names", () => {
    const options = { match: "first-to-3", pack: "mixed", difficulty: "easy", timer: 60, hints: false };
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const t = toDecided(options, seed);
      const loser = t.view(0).rematch.first;
      const before = namesOf(t);
      t.do(0, { t: "again", how: "same" }, 1000);
      t.do(1, { t: "again", how: "same" }, 1000);
      const left = carry(t.state);
      expect(left).toMatchObject({ v: 1, pair: [0, 1], again: "same", firstUp: loser, options: { ...DEFAULT_OPTIONS, ...options } });
      // The next match of the same two, a little later.
      const next = new Table([0, 1], { host: 0 }, seed + 100, { carry: left, now: t.now + 20_000 });
      expect(next.phase).toBe("playing");
      expect(next.state.options).toEqual({ ...DEFAULT_OPTIONS, ...options });
      expect(next.state.round.order[0]).toBe(loser);
      expect(next.state.notes.at(-1)).toMatchObject({ k: "began", how: "rematch" });
      next.playMatch();
      for (const id of namesOf(next)) expect(before.has(id), `${id} dealt again in the rematch (seed ${seed})`).toBe(false);
    }
  });

  it("Change settings ends the match now; the next one opens its setup with these choices", () => {
    const t = toDecided({ match: "first-to-5", pack: "actors" });
    t.do(1, { t: "again", how: "settings" }, 1000);
    expect(done(t.state)).toBe(true);
    expect(t.state.ended.how).toBe("decided");
    const next = new Table([0, 1], { host: 0 }, 9, { carry: carry(t.state), now: t.now + 5000 });
    expect(next.phase).toBe("setup");
    expect(next.state.options).toMatchObject({ match: "first-to-5", pack: "actors" });
    expect(next.view(0).options).toMatchObject({ match: "first-to-5", pack: "actors" });
  });

  it("Back to the Table, or a reveal left to run out, leaves no rematch: defaults in the setup, but still no repeated names and the loser first", () => {
    const t = toDecided({ match: "first-to-3", pack: "mixed" }, 7);
    const loser = t.view(0).rematch.first;
    t.do(0, { t: "again", how: "same" }, 1000);
    t.toDeadline();
    expect(done(t.state)).toBe(true);
    const left = carry(t.state);
    expect(left.again).toBeNull();
    const next = new Table([0, 1], { host: 0 }, 11, { carry: left, now: t.now + 1000 });
    expect(next.phase).toBe("setup");
    expect(next.state.options).toEqual(DEFAULT_OPTIONS);
    next.begin();
    expect(next.state.round.order[0]).toBe(loser);
    const before = namesOf(t);
    for (const id of Object.values(next.state.round.assign)) expect(before.has(id)).toBe(false);
  });

  it("a rematch started too late, or by other seats, is not one", () => {
    const t = toDecided();
    t.do(0, { t: "again", how: "same" });
    t.do(1, { t: "again", how: "same" });
    const left = carry(t.state);
    expect(new Table([0, 1], {}, 2, { carry: left, now: t.now + REMATCH_MS + 1 }).phase).toBe("setup");
    expect(new Table([0, 1], {}, 2, { carry: left, now: t.now + REMATCH_MS }).phase).toBe("playing");
    const other = new Table([0, 2], {}, 2, { carry: left, now: t.now + 1000 });
    expect(other.phase).toBe("setup");
    expect(other.state.usedIds).toEqual([]);
    // A carry that is not one this version wrote is ignored, not trusted.
    for (const odd of [{ ...left, v: 2 }, { ...left, options: { pack: "nope" } }, { ...left, used: ["not.a-name", 7] }, "x", 5]) {
      const s = must(create([0, 1], {}, 1, t.now + 1000, { secret: testSecret(1), carry: odd }));
      expect(s.usedIds.every((id) => getIdentity(id))).toBe(true);
    }
  });

  it("leaves nothing for a match that never began, and the carry is in no view", () => {
    const t = new Table([0, 1]);
    t.do(SYSTEM, { t: "leave", seat: 1 });
    expect(carry(t.state)).toBeNull();
    const d = toDecided();
    d.do(0, { t: "again", how: "same" });
    d.do(1, { t: "again", how: "same" });
    const next = new Table([0, 1], {}, 4, { carry: carry(d.state), now: d.now + 1 });
    for (const seat of [0, 1, -1, 7]) {
      const json = JSON.stringify(view(next.state, seat));
      expect(json).not.toContain("usedIds");
      expect(json).not.toContain("firstUp");
      expect(json).not.toContain("seen");
    }
  });
});

describe("a phone's play history", () => {
  it("deals each player a name outside their own history wherever the pool allows", () => {
    // Each player says they have had a different quarter of the easy Mixed pool.
    const pool = packIdentities("mixed").filter((c) => DIFFICULTY_POOLS.easy.includes(c.difficulty)).map((c) => c.id);
    const cap = Math.floor(poolSize("mixed", "easy") * SEEN_SHARE);
    const had = [pool.slice(0, cap), pool.slice(cap, 2 * cap)];
    for (let seed = 1; seed <= 25; seed++) {
      const t = new Table([0, 1], { host: 0, difficulty: "easy" }, seed);
      t.do(0, { t: "seen", names: shown(had[0]) });
      t.do(1, { t: "seen", names: shown(had[1]) });
      t.begin();
      for (let round = 0; round < 3 && t.phase !== "over"; round++) {
        for (const seat of [0, 1]) expect(had[seat].includes(t.state.round.assign[seat]), `seat ${seat} dealt a name from its history (seed ${seed})`).toBe(false);
        t.playRound();
        if (t.phase === "reveal") t.do(0, { t: "next" });
      }
    }
  });

  it("never lets a history keep more than its share of the pool from a deal, however long", () => {
    // A history of every name but a few, newest first: only its newest share is honoured, so the
    // player's own name is still one of most of the pool, never one of the few left out.
    const pool = packIdentities("actors").filter((c) => DIFFICULTY_POOLS.medium.includes(c.difficulty)).map((c) => c.id);
    const cap = Math.floor(poolSize("actors", "medium") * SEEN_SHARE);
    const all = [...pool].reverse();
    const dealt = new Set();
    for (let seed = 1; seed <= 60; seed++) {
      const t = new Table([0, 1], { host: 0, pack: "actors" }, seed);
      t.do(0, { t: "seen", names: shown(all.slice(0, SEEN_MAX)) });
      t.begin();
      dealt.add(t.state.round.assign[0]);
      expect(all.slice(0, cap).includes(t.state.round.assign[0])).toBe(false);
    }
    // Names past the share were dealt to the seat that "had" them.
    expect([...dealt].some((id) => all.slice(cap).includes(id))).toBe(true);
    expect(cap).toBeGreaterThan(0);
  });

  it("calls the match's generator the same number of times with or without a history", () => {
    for (const seed of [1, 2, 3]) {
      const plain = new Table([0, 1], { host: 0 }, seed);
      const kept = new Table([0, 1], { host: 0 }, seed);
      kept.do(0, { t: "seen", names: shown(IDENTITIES.slice(0, 30).map((i) => i.id)) });
      kept.do(1, { t: "seen", names: shown(IDENTITIES.slice(30, 60).map((i) => i.id)) });
      plain.begin();
      kept.begin();
      expect(kept.state.draws).toBe(plain.state.draws);
    }
  });

  it("reads only names of the deck, keeps the newest SEEN_MAX, and is in no view", () => {
    const t = new Table([0, 1], { host: 0 });
    const names = [{ name: "Nobody At All", pack: "actors" }, ...shown(IDENTITIES.slice(0, SEEN_MAX + 10).map((i) => i.id))];
    t.do(1, { t: "seen", names });
    expect(t.state.seen[1]).toHaveLength(SEEN_MAX);
    expect(t.state.seen[1][0]).toBe(IDENTITIES[0].id);
    for (const seat of [0, 1, -1]) expect(JSON.stringify(t.view(seat))).not.toContain(IDENTITIES[0].name);
    // A rematch carries each history on, cut short.
    const d = toDecided();
    d.do(0, { t: "seen", names: shown(IDENTITIES.slice(0, 40).map((i) => i.id)) });
    const left = carry(d.state);
    expect(left.seen[0].length).toBeLessThanOrEqual(20);
    expect(JSON.stringify(left).length).toBeLessThan(4096);
    expect(TIMERS.reveal).toBeGreaterThan(0);
  });
});
