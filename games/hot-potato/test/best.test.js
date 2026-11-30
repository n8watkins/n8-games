// Hot Potato playing alone: the score of a run and the best kept on this device.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BEST_KEY, bestFor, loadBests, recordRun, soloScore } from "../public/best.js";
import { hear, lightFuse, newRound, startTurn, tick, timeUp } from "../public/game.js";
import { CATEGORIES } from "../shared/categories.js";
import { buildIndex } from "../shared/logic.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../shared/${name}`, import.meta.url), "utf8"));
const cities = buildIndex(load("cities.json"), load("words.json"), CATEGORIES.cities);

/** A stand-in for localStorage. */
const fakeStorage = (start = {}) => {
  const data = { ...start };
  return { getItem: (k) => (k in data ? data[k] : null), setItem: (k, v) => void (data[k] = String(v)), data };
};
/** Storage that throws on every use, as a blocked or private browser does. */
const blocked = {
  getItem() {
    throw new Error("SecurityError");
  },
  setItem() {
    throw new Error("QuotaExceededError");
  },
};

const turn = (g) => {
  tick(g, 700);
  startTurn(g);
  lightFuse(g);
};
const say = (g, word) => hear(g, [{ transcript: word, confidence: 1 }]);

describe("playing alone: the round", () => {
  it("is one player who holds it every turn", () => {
    const g = newRound({ index: cities, players: 4, solo: true });
    expect(g.players).toBe(1);
    expect(g.solo).toBe(true);
    turn(g);
    expect(say(g, "Paris").ok).toBe(true);
    expect(g.holder).toBe(0);
    expect(g.phase).toBe("ready");
  });

  it("leaves the group game as it was", () => {
    const g = newRound({ index: cities, players: 3 });
    expect(g.solo).toBe(false);
    expect(g.players).toBe(3);
    expect(newRound({ index: cities, players: 1 }).players).toBe(2);
  });

  it("scores the words kept alive, and the score is final when it bursts", () => {
    const g = newRound({ index: cities, players: 1, solo: true });
    expect(soloScore(g)).toBe(0);
    turn(g);
    say(g, "Paris");
    expect(soloScore(g)).toBe(1);
    turn(g);
    say(g, "Sydney");
    turn(g);
    say(g, "Yokohama");
    expect(soloScore(g)).toBe(3);
    // Five misses end it; the misses do not take words off the score.
    for (let i = 0; i < 5; i++) {
      turn(g);
      timeUp(g);
    }
    expect(g.phase).toBe("doom");
    tick(g, 3000);
    tick(g, 3000);
    expect(g.phase).toBe("over");
    expect(soloScore(g)).toBe(3);
  });

  it("does not count a refused word", () => {
    const g = newRound({ index: cities, players: 1, solo: true });
    turn(g);
    say(g, "Salmon");
    expect(soloScore(g)).toBe(0);
  });

  it("scores zero for nothing", () => {
    expect(soloScore(null)).toBe(0);
    expect(soloScore({})).toBe(0);
  });
});

describe("the best on this device", () => {
  it("has no best at first", () => {
    expect(bestFor("cities", fakeStorage())).toBe(0);
  });

  it("keeps a first best and flags it as the first", () => {
    const store = fakeStorage();
    expect(recordRun("cities", 4, store)).toEqual({ score: 4, best: 4, isNew: false, first: true, saved: true });
    expect(bestFor("cities", store)).toBe(4);
  });

  it("flags a beaten best as new, and keeps it across a reload (a new reader of the same storage)", () => {
    const store = fakeStorage();
    recordRun("cities", 4, store);
    const run = recordRun("cities", 6, store);
    expect(run).toMatchObject({ best: 6, isNew: true, first: false });
    expect(JSON.parse(store.data[BEST_KEY])).toEqual({ cities: 6 });
    expect(loadBests(store)).toEqual({ cities: 6 });
  });

  it("does not lower the best, and a tie is not new", () => {
    const store = fakeStorage();
    recordRun("cities", 6, store);
    expect(recordRun("cities", 3, store)).toMatchObject({ best: 6, isNew: false, first: false });
    expect(recordRun("cities", 6, store)).toMatchObject({ best: 6, isNew: false });
    expect(bestFor("cities", store)).toBe(6);
  });

  it("keeps one best per category", () => {
    const store = fakeStorage();
    recordRun("cities", 6, store);
    recordRun("animals", 2, store);
    expect(loadBests(store)).toEqual({ cities: 6, animals: 2 });
  });

  it("never saves a run of no words", () => {
    const store = fakeStorage();
    expect(recordRun("cities", 0, store)).toMatchObject({ best: 0, isNew: false, first: false });
    expect(store.data[BEST_KEY]).toBeUndefined();
  });

  it("ignores a damaged saved value", () => {
    for (const bad of ["not json", "[1,2]", "null", '{"cities":"x","animals":-3,"food":2.5}', '"cities"']) {
      expect(loadBests(fakeStorage({ [BEST_KEY]: bad }))).toEqual({});
    }
    expect(loadBests(fakeStorage({ [BEST_KEY]: '{"cities":5,"animals":"x"}' }))).toEqual({ cities: 5 });
  });

  it("works with storage that refuses everything: no saved best, no error", () => {
    expect(loadBests(blocked)).toEqual({});
    expect(bestFor("cities", blocked)).toBe(0);
    expect(() => recordRun("cities", 5, blocked)).not.toThrow();
    expect(recordRun("cities", 5, blocked)).toMatchObject({ score: 5, best: 5, saved: false });
  });

  it("works with no storage at all", () => {
    expect(loadBests(null)).toEqual({});
    expect(recordRun("cities", 2, null)).toMatchObject({ score: 2, saved: false });
  });
});
