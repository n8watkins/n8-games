// The page's play history (public/who-am-i/history.js) and its cues (public/who-am-i/cues.js), on
// real views of real matches: the history's one rule is that nothing is written before a round's
// reveal, and then only the player's own revealed name; a watcher and the big screen write nothing.
import { describe, expect, it } from "vitest";
import { SYSTEM, view } from "../rules.js";
import { getIdentity } from "../deck.js";
import { HISTORY_KEY, HISTORY_MAX, clearHistory, namesPlayed, readHistory, recordReveal, seenMove } from "../public/who-am-i/history.js";
import { cuesFor } from "../public/who-am-i/cues.js";
import { Table } from "./table.js";
import { randomMatch } from "./random-match.js";

/** A Storage stand-in that keeps everything written to it. */
function memory() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

/** Storage that refuses everything, as private browsing or a full disk can. */
const broken = {
  getItem() {
    throw new Error("no storage");
  },
  setItem() {
    throw new Error("no storage");
  },
  removeItem() {
    throw new Error("no storage");
  },
};

const nameOf = (id) => getIdentity(id).name;

describe("the play history on the phone", () => {
  it("writes nothing before a reveal, and at each reveal only the player's own name, for 60 random matches", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const t = randomMatch(seed);
      const stores = new Map();
      const persisted = [];
      // What each seat was dealt in rounds revealed (as a reveal, not an unfinished end) so far.
      const revealedOwn = new Map();
      // Every viewer gets every state's view, as the room would send it: each player, each watcher, the screen.
      const viewers = [...new Set([...t.history.flatMap((s) => [...s.pool, ...s.players.map((p) => p.seat), ...s.watchers]), -1])];
      for (const s of t.history) {
        if (s.phase === "reveal" && s.summary) {
          for (const e of s.summary.entries) if (s.players.some((p) => p.seat === e.seat)) (revealedOwn.get(e.seat) ?? revealedOwn.set(e.seat, new Set()).get(e.seat)).add(nameOf(e.id));
        }
        // The names of a round still being played.
        const secret = new Set(s.round ? Object.values(s.round.assign).map(nameOf) : []);
        for (const seat of viewers) {
          if (!stores.has(seat)) stores.set(seat, memory());
          const store = stores.get(seat);
          recordReveal(view(s, seat), "ABCD:1", { storage: store, now: 1, persist: () => persisted.push(seat) });
          const own = revealedOwn.get(seat) ?? new Set();
          for (const name of readHistory(store).rounds.map((r) => r.name)) {
            expect(own.has(name), `seed ${seed}: seat ${seat} keeps ${name}, which was not its own revealed name`).toBe(true);
            expect(secret.has(name) && !own.has(name), `seed ${seed}: seat ${seat} keeps a name of a round still on`).toBe(false);
          }
          // Only the one key, and nothing else in it but names, packs, results, times and match keys.
          for (const [k, v] of store.data) {
            expect(k).toBe(HISTORY_KEY);
            for (const r of JSON.parse(v).rounds) expect(Object.keys(r).sort()).toEqual(["at", "k", "name", "pack", "result"]);
          }
        }
      }
      // A watcher and the big screen never write anything.
      for (const seat of viewers) {
        if (t.state.players.some((p) => p.seat === seat)) continue;
        expect(stores.get(seat).data.size, `seed ${seed}: watcher ${seat} wrote`).toBe(0);
      }
      // navigator.storage.persist() is asked for at most once per phone.
      for (const seat of viewers) expect(persisted.filter((s) => s === seat).length).toBeLessThanOrEqual(1);
    }
  }, 120_000);

  it("keeps a round once, however many times its reveal is drawn, and never one that ended unfinished", () => {
    const t = new Table([0, 1], { host: 0 });
    t.begin();
    t.rightGuess();
    const store = memory();
    for (let i = 0; i < 3; i++) recordReveal(t.view(0), "ABCD:1", { storage: store });
    expect(readHistory(store).rounds).toHaveLength(1);
    expect(readHistory(store).rounds[0].name).toBe(t.view(0).reveal.entries.find((e) => e.seat === 0).name);
    // The same round of another match (another game of the night) is another record.
    recordReveal(t.view(0), "ABCD:2", { storage: store });
    expect(readHistory(store).rounds).toHaveLength(2);
    // A forfeit mid-round: the names are shown, but nothing is kept of that unfinished round.
    const f = new Table([0, 1], { host: 0 });
    f.begin();
    f.do(SYSTEM, { t: "leave", seat: 1 });
    const kept = memory();
    recordReveal(f.view(0), "X:1", { storage: kept });
    expect(kept.data.size).toBe(0);
  });

  it("is capped, lists each name once newest first, sends at most 60 to the rules, and can be cleared", () => {
    const store = memory();
    const t = new Table([0, 1], { host: 0 });
    t.begin();
    t.rightGuess();
    const v = t.view(0);
    for (let i = 0; i < HISTORY_MAX + 30; i++) recordReveal(v, `M:${i}`, { storage: store, now: i });
    const h = readHistory(store);
    expect(h.rounds).toHaveLength(HISTORY_MAX);
    expect(h.rounds[0].k).toBe(`M:${HISTORY_MAX + 29}:1`);
    expect(namesPlayed(h)).toHaveLength(1);
    expect(namesPlayed(h)[0].times).toBe(HISTORY_MAX);
    expect(seenMove(h)).toEqual({ t: "seen", names: [{ name: namesPlayed(h)[0].name, pack: namesPlayed(h)[0].pack }] });
    expect(clearHistory(store)).toBe(true);
    expect(readHistory(store).rounds).toEqual([]);
    expect(readHistory(store).asked).toBe(true);
  });

  it("never throws when storage cannot be used", () => {
    const t = new Table([0, 1], { host: 0 });
    t.begin();
    t.rightGuess();
    expect(recordReveal(t.view(0), "A:1", { storage: broken })).toBe(false);
    expect(readHistory(broken)).toEqual({ rounds: [], asked: false });
    expect(clearHistory(broken)).toBe(false);
    expect(recordReveal(t.view(0), "A:1", { storage: null })).toBe(false);
    const odd = memory();
    odd.setItem(HISTORY_KEY, "{not json");
    expect(readHistory(odd).rounds).toEqual([]);
  });
});

describe("the cues on a player's phone", () => {
  it("marks a turn, a question to answer, a guess to confirm, a right guess and the end; nothing on a first view", () => {
    const t = new Table([0, 1], { host: 0, match: "first-to-3" }, 4);
    const at = () => [0, 1].map((s) => t.view(s));
    let before = at();
    const heard = { 0: [], 1: [] };
    const step = (seat, move) => {
      t.do(seat, move, 500);
      const now = at();
      for (const s of [0, 1]) heard[s].push(...cuesFor(before[s], now[s]));
      before = now;
    };
    expect(cuesFor(null, t.view(0))).toEqual([]);
    step(0, { t: "begin" });
    const g = t.guesser;
    const j = 1 - g;
    expect(heard[g]).toEqual(["attention"]);
    expect(heard[j]).toEqual([]);
    step(g, { t: "ask", text: "Am I a real person?" });
    expect(heard[j]).toEqual(["attention"]);
    step(j, { t: "answer", id: t.turn.log.at(-1).id, answer: "no" });
    step(g, { t: "guess" });
    expect(heard[j]).toEqual(["attention", "attention"]);
    step(j, { t: "confirm" });
    expect(heard[g].at(-1)).toBe("success");
    expect(heard[j].at(-1)).toBe("success");
    // On to the end: each phone hears victory or defeat, once.
    for (let i = 0; i < 20 && t.phase !== "over" && !t.view(0).reveal?.matchOver; i++) {
      if (t.phase === "reveal") step(0, { t: "next" });
      else {
        step(t.guesser, { t: "guess" });
        step(1 - t.guesser, { t: "confirm" });
      }
    }
    const winner = t.state.players.reduce((a, b) => (a.score > b.score ? a : b)).seat;
    expect(heard[winner].at(-1)).toBe("victory");
    expect(heard[1 - winner].at(-1)).toBe("defeat");
    expect(heard[winner].filter((c) => c === "victory")).toHaveLength(1);
  });

  it("is quiet for a watcher and the big screen", () => {
    const t = new Table([0, 1, 2], { host: 0 });
    let before = [t.view(2), t.view(-1)];
    t.begin();
    t.rightGuess();
    const now = [t.view(2), t.view(-1)];
    expect(cuesFor(before[0], now[0])).toEqual([]);
    expect(cuesFor(before[1], now[1])).toEqual([]);
  });
});
