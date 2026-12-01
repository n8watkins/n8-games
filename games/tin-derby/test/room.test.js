// The game as a party room runs it: inputs with their steps, what the room tells everyone, a page that gives its
// car to the house, a test run's short race, and whole races through the kit's own room with no browser.
// The other whole races are in files of their own, so vitest runs them side by side: a dropped seat handed to the
// house and back (room-drops.test.js), a phone that stalls (room-stalls.test.js), late and silent pages
// (room-silent.test.js), what a phone shows and the end (room-end.test.js).
import { describe, expect, it } from "vitest";
import { RoomCore } from "n8-party-games/kit/core";
import { game, manifest, testGame } from "../party.js";
import { BTN, DT, rules } from "../shared/rules.js";
import { makeReplica } from "../shared/replica.js";
import { START, runNet } from "../tools/net.mjs";
import { ALIVE, LONG, NET, T, clockAt, fresh, handOvers, msg, tick } from "./room-setup.js";

describe("the contract", () => {
  it("has every part a party room calls, and a manifest that matches", () => {
    for (const k of ["create", "input", "bot", "tick", "snapshot", "isOver", "result", "standings"]) expect(typeof game[k], k).toBe("function");
    expect(game).toMatchObject({ id: "tin-derby", minSeats: 1, maxSeats: 4, tickHz: 30, snapshotEvery: 30 });
    expect(manifest).toMatchObject({ id: game.id, name: "Tin Derby", path: "/tin-derby/", players: { min: 2, max: 4, solo: true } });
    expect(game.tickHz * rules.SUB * DT).toBeCloseTo(1, 12); // a tick is four steps
  });

  it("the room runs the race a fixed delay behind its clock, in whole steps, and catches up after a stall", () => {
    const st = fresh();
    game.tick(st, START + 1000);
    expect(st.n).toBe(Math.floor((1 - NET.DELAY) * 120));
    game.tick(st, START + 1000);
    expect(st.n).toBe(Math.floor((1 - NET.DELAY) * 120)); // the same clock: nothing more to run
    game.tick(st, START + 60_000); // the room stalled for a minute: at most CATCH_UP steps a tick
    expect(st.n).toBe(Math.floor((1 - NET.DELAY) * 120) + NET.CATCH_UP);
  });
});

describe("inputs", () => {
  it("an input takes effect at the step of its stamp when it arrives in time, and everyone is told which", () => {
    const st = fresh();
    tick(st, clockAt(400));
    expect(st.n).toBe(400);
    const at = START + 410.5 * DT * 1000; // the page was in step 410 when it applied it: it holds from step 411
    game.input(st, 0, msg(at, 0.5, 1, 0, 0, 0, 1), clockAt(400) + 20);
    const ev = tick(st, clockAt(404));
    expect(ev).toEqual([{ k: "i", n: 411, c: 0, j: 1, s: 0.5, b: BTN.GO, q: 1 }, { k: "n", n: 404 }]);
    expect(st.cars[0].inSt).toBe(0);
    tick(st, clockAt(410));
    expect(st.cars[0].inSt).toBe(0);
    tick(st, clockAt(411));
    expect(st.cars[0].inSt).toBe(0.5);
    expect(st.cars[0].inB).toBe(BTN.GO);
    expect(st.queue).toHaveLength(0);
  });

  it("a late input takes effect at the next step, never in the past; one stamped far ahead is brought back", () => {
    const st = fresh();
    tick(st, clockAt(400));
    game.input(st, 0, msg(START + 100 * DT * 1000, -1), clockAt(400));
    game.input(st, 2, msg(START + 99_999_999, 1), clockAt(400));
    game.input(st, 2, msg("soon", 0.25), clockAt(400)); // no stamp worth the name: the next step
    const ev = tick(st, clockAt(404)).filter((e) => e.k === "i");
    expect(ev[0]).toMatchObject({ c: 0, n: 401 });
    const latest = rules.stepOf(st, clockAt(400)) + 1 + Math.round(NET.AHEAD / DT);
    expect(ev[1]).toMatchObject({ c: 1, n: latest });
    expect(ev[2]).toMatchObject({ c: 1, n: latest }); // never before the same car's earlier input
  });

  it("steering is rounded to steps, so the same hands send nothing twice", () => {
    const st = fresh();
    tick(st, clockAt(400));
    game.input(st, 0, msg(null, 0.52), clockAt(400));
    game.input(st, 0, msg(null, 0.5), clockAt(400));
    game.input(st, 0, msg(null, 0.49), clockAt(400));
    game.input(st, 0, msg(null, 7), clockAt(400));
    const ev = tick(st, clockAt(404)).filter((e) => e.k === "i");
    expect(ev.map((e) => e.s)).toEqual([0.5, 1]);
    expect(ev.map((e) => e.j)).toEqual([1, 2]);
  });

  it("a tap of Use is never lost, however short: down and up in the same step still uses the power", () => {
    const st = fresh();
    tick(st, clockAt(400));
    st.cars[0].item = "overwind"; st.cars[0].itemT = 0;
    game.input(st, 0, msg(null, 0, 1), clockAt(400));
    game.input(st, 0, msg(null, 0, 1, 0, 0, 1), clockAt(400));
    game.input(st, 0, msg(null, 0, 1, 0, 0, 0), clockAt(400));
    tick(st, clockAt(404));
    expect(st.ev.filter((e) => e.k === "use")).toEqual([expect.objectContaining({ car: 0, item: "overwind" })]);
    expect(st.cars[0].item).toBe(null);
    expect(st.cars[0].inB).toBe(BTN.GO);
  });

  it("says the highest input number it has read from each page, taken or not", () => {
    const st = fresh();
    tick(st, clockAt(400));
    game.input(st, 2, msg(null, 0.5, 1, 0, 0, 0, 7), clockAt(400));
    game.input(st, 2, msg(null, 0.5, 1, 0, 0, 0, 8), clockAt(400)); // nothing new in it: read, not relayed
    expect(game.snapshot(st).room.q).toEqual([0, 8, 0, 0]);
    expect(tick(st, clockAt(404)).filter((e) => e.k === "i")).toHaveLength(1);
  });

  it("refuses rubbish without a word: wrong shapes, unknown seats, a house car's seat, a finished race", () => {
    const st = fresh();
    for (const data of [null, undefined, 7, "left", [], {}, { c: "x" }, { c: [] }, { c: [NaN, NaN, NaN] }, { c: [{}, [], null, "1", true, Infinity] }, { c: [1, 2, 3, 4, 5, 6], q: "9" }, { c: [0, 0, 0, 0, 0, 0], q: -4 }]) {
      expect(() => game.input(st, 0, data, START + 500)).not.toThrow();
    }
    for (const seat of [1, 3, -1, 99, "0", null]) game.input(st, seat, msg(null, 1), START + 500);
    game.tick(st, START + 600);
    for (const c of st.cars) expect(Number.isFinite(c.inSt) && Number.isFinite(c.x)).toBe(true);
    expect(st.cars[1].inSt).toBe(0);
    expect(st.cars[2].inSt === 0 || st.cars[2].house).toBe(true);
    st.over = true;
    game.input(st, 0, msg(null, -1), START + 700);
    expect(st.queue.filter((e) => e[3] === -1)).toHaveLength(0);
  });

  it("a flood from one page fills only that car's queue, and the rest is refused", () => {
    const st = fresh();
    tick(st, clockAt(400));
    for (let k = 0; k < 500; k++) game.input(st, 0, msg(START + 99_999_999, (k % 16) / 16), clockAt(400));
    expect(st.queue).toHaveLength(NET.QUEUE);
    game.input(st, 2, msg(null, 1), clockAt(400));
    expect(st.queue).toHaveLength(NET.QUEUE + 1);
  });
});

describe("what the room tells everyone", () => {
  it("only what a page cannot work out: inputs, hand-overs, and how far it has got", () => {
    const net = runNet(rules, { seed: 4, phones: [{ style: "plain", up: 30, down: 30 }, { style: "sloppy", up: 60, down: 60 }], until: 20, check: false });
    const kinds = new Set(net.stats.relay.map((e) => e.k));
    expect([...kinds].sort()).toEqual(["i", "n"]);
    // It says how far it has got at least five times a second, and every step it names is one it has reached.
    const beats = net.stats.relay.filter((e) => e.k === "n");
    expect(beats.length).toBeGreaterThanOrEqual(Math.floor(net.stats.seconds * 4.9));
    for (let k = 1; k < beats.length; k++) expect(beats[k].n).toBeGreaterThanOrEqual(beats[k - 1].n);
    // Nothing is ever given a step the room had already run when it said so.
    let reached = 0;
    for (const e of net.stats.relay) { if (e.k === "n") reached = e.n; else expect(e.n).toBeGreaterThan(reached); }
  }, LONG);

  it("a snapshot is the whole race as plain JSON, the same for every viewer, small enough to send every second", () => {
    const st = fresh();
    for (let k = 1; k <= 300; k++) { game.input(st, 0, msg(null, (k % 9) / 9, 1, 0, k % 2), START + k * 33); game.tick(st, START + k * 33); }
    const s = game.snapshot(st, START + 9900, { role: "player", seat: 0 });
    expect(game.snapshot(st, START + 9900, { role: "screen" })).toEqual(s);
    const text = JSON.stringify(s);
    expect(JSON.parse(text)).toEqual(s);
    expect(text.length).toBeLessThan(4500);
    expect(s).toMatchObject({ v: rules.VERSION, seed: 77, startAt: START, n: st.n, over: false });
    expect(s.cars).toHaveLength(4);
    expect(s.cars[0]).toHaveLength(rules.CAR_KEYS.length);
    // A page that loads it has the room's race, and running both on gives the same race.
    const copy = rules.load(JSON.parse(text));
    expect(rules.fingerprint(copy)).toBe(rules.fingerprint(st));
    expect(copy.cars[1]).toMatchObject({ seat: 2, name: "Bo", colour: "#d9a02a", house: false });
    rules.advance(copy, st.n + 600); rules.advance(st, st.n + 600);
    expect(rules.fingerprint(copy)).toBe(rules.fingerprint(st));
  });

  it("a snapshot asked for between two ticks holds what has arrived since, and the event that follows is not taken twice", () => {
    const st = fresh();
    tick(st, clockAt(400));
    game.input(st, 0, msg(null, 0.5), clockAt(400) + 5);
    const page = makeReplica(rules, JSON.parse(JSON.stringify(game.snapshot(st, clockAt(400) + 6, { role: "screen" }))));
    expect(page.auth.queue).toHaveLength(1);
    page.events(JSON.parse(JSON.stringify(tick(st, clockAt(404)))));
    expect(page.auth.n).toBe(404);
    expect(rules.fingerprint(page.auth)).toBe(rules.fingerprint(st));
  });
});

describe("a page that cannot drive", () => {
  it("{house: 1} gives the sender's own car to the house at once; a beat does not take it back, hands do", () => {
    const st = fresh();
    tick(st, clockAt(400));
    game.input(st, 0, { house: 1 }, clockAt(400) + 3);
    let ev = tick(st, clockAt(404));
    expect(ev.filter((e) => e.k === "a")).toEqual([{ k: "a", n: 401, c: 0, j: 1, on: 1 }]);
    expect(st.cars[0].auto).toBe(true);
    expect(st.cars[1].auto).toBe(false); // Bo's car is his own
    // The page goes on saying it is there (the tick helper beats for both seats): the car stays the house's.
    for (let n = 408; n <= 600; n += 4) expect(handOvers(tick(st, clockAt(n)))).toEqual([]);
    expect(st.cars[0].auto).toBe(true);
    // Hands from that page (a reload that can draw): the car is the player's again, handed back before its input.
    game.input(st, 0, msg(null, 0.5, 1), clockAt(600) + 2);
    ev = tick(st, clockAt(604));
    expect(ev.filter((e) => e.k !== "n").map((e) => e.k + e.c + (e.k === "a" ? e.on : ""))).toEqual(["a00", "i0"]);
    expect(st.cars[0].auto).toBe(false);
    expect(st.cars[0].inSt).toBe(0.5);
  });

  it("{house: 1} is refused from anyone but a player in the race, for a house car, once the race is over, or in any other shape; said twice it is one hand-over", () => {
    const st = fresh();
    tick(st, clockAt(400));
    for (const seat of [1, 3, -1, -2, 99, "0", null, undefined]) game.input(st, seat, { house: 1 }, clockAt(400));
    for (const data of [{ house: true }, { house: "1" }, { house: 2 }, { h: true }, { h: "1" }, { House: 1 }, "house", [1]]) game.input(st, 0, data, clockAt(400));
    expect(handOvers(tick(st, clockAt(404)))).toEqual([]);
    for (const c of st.cars) expect(c.auto).toBe(false);
    game.input(st, 2, { house: 1 }, clockAt(404));
    game.input(st, 2, { house: 1 }, clockAt(404));
    game.input(st, 2, { house: 1, h: 1 }, clockAt(405));
    expect(handOvers(tick(st, clockAt(408)))).toEqual([[1, 1]]);
    // A page that keeps flipping between "house" and hands makes at most one hand-over a message, all for its own car.
    let flips = 0;
    for (let k = 0; k < 40; k++) game.input(st, 2, k % 2 ? { house: 1 } : msg(null, (k % 8) / 8), clockAt(408) + k);
    for (const [c] of handOvers(tick(st, clockAt(412)))) { expect(c).toBe(1); flips++; }
    expect(flips).toBeLessThanOrEqual(40);
    expect(st.cars[0].auto).toBe(false);
    st.over = true;
    game.input(st, 0, { house: 1 }, clockAt(412));
    expect(st.net.filter((e) => e.k === "a")).toEqual([]);
  });
});

describe("a test run's short race", () => {
  const SEATS1 = [{ seat: 0, name: "Ann", kind: "human", colour: "#c8382c" }];

  it("production's game ignores {short: 1}: two laps and the full last call, whatever a page sends", () => {
    const st = game.create({ seed: 5, seats: SEATS1, now: START });
    game.input(st, 0, { short: 1 }, START + 100);
    expect(game.tick(st, START + 200).filter((e) => e.k === "len")).toEqual([]);
    expect([rules.lapsOf(st), st.call]).toEqual([T.LAPS, undefined]);
    expect(game.snapshot(st)).not.toHaveProperty("laps");
  });

  it("the test wall's game takes it in the count-in only, once: one lap and a short last call, told to everyone and in the snapshot", () => {
    const st = testGame.create({ seed: 5, seats: SEATS1, now: START });
    const page = makeReplica(rules, JSON.parse(JSON.stringify(testGame.snapshot(st))), { seat: 0 });
    testGame.input(st, 0, { short: 1 }, START + 100);
    testGame.input(st, 0, { short: 1 }, START + 110);
    const ev = testGame.tick(st, START + 200);
    expect(ev.filter((e) => e.k === "len")).toEqual([{ k: "len", laps: 1, call: 5 }]);
    page.events(JSON.parse(JSON.stringify(ev)));
    expect(rules.lapsOf(page.auth)).toBe(1);
    expect(testGame.snapshot(st)).toMatchObject({ laps: 1, call: 5 });
    // A whole race: the house drives Ann's car (her page never says another word), one lap, and it is over.
    let now = START + 200;
    while (!st.over && now < START + 120_000) { now += 33; testGame.tick(st, now); }
    expect(st.over).toBe(true);
    expect((now - START) / 1000).toBeLessThan(T.COUNT_IN + 50);
    expect(testGame.result(st)[0].time).toBeGreaterThan(15);
    // Too late: once the race is under way nothing changes its length.
    const late = testGame.create({ seed: 5, seats: SEATS1, now: START });
    testGame.tick(late, START + (T.COUNT_IN + 1) * 1000);
    testGame.input(late, 0, { short: 1 }, START + (T.COUNT_IN + 1) * 1000);
    expect(rules.lapsOf(late)).toBe(T.LAPS);
  });

  it("the test wall's game says, on a hand-over for silence, how long it had heard nothing and when it last looked; production's says neither", () => {
    // Ann's page says it is there until the race is 2 s old, then stalls with its socket open. The room looks every
    // 33 ms, then a busy machine makes one look 700 ms late: the car still goes at the first look past NET.SILENT.
    const run = (g, lateBy) => {
      const st = g.create({ seed: 5, seats: SEATS1, now: START });
      const stall = START + (T.COUNT_IN + 2) * 1000, a = [];
      let now = START;
      while (!a.length && now < stall + 5000) {
        now += now >= stall + 900 && now < stall + 933 ? lateBy : 33;
        if (now <= stall) g.input(st, 0, ALIVE, now);
        a.push(...g.tick(st, now).filter((e) => e.k === "a"));
      }
      return a;
    };
    for (const lateBy of [33, 700]) {
      const [e] = run(testGame, lateBy);
      expect(e).toMatchObject({ k: "a", c: 0, on: 1 });
      expect(e.quiet).toBeGreaterThan(NET.SILENT * 1000);
      expect(e.quiet - e.gap).toBeLessThanOrEqual(NET.SILENT * 1000);
      expect(e.gap).toBe(lateBy);
    }
    const [e] = run(game, 33);
    expect(e).toMatchObject({ k: "a", c: 0, on: 1 });
    expect(e).not.toHaveProperty("quiet");
    expect(e).not.toHaveProperty("gap");
    // A closed socket is not silence: the hand-over for it says neither, even on the test wall.
    const st = testGame.create({ seed: 5, seats: SEATS1, now: START });
    const at = START + (T.COUNT_IN + 2) * 1000;
    testGame.input(st, 0, ALIVE, at);
    testGame.tick(st, at);
    testGame.bot(st, 0);
    const [d] = testGame.tick(st, at + 33).filter((x) => x.k === "a");
    expect(d).toMatchObject({ k: "a", c: 0, on: 1 });
    expect(d).not.toHaveProperty("quiet");
  });
});

describe("in the kit's own room, with no browser", () => {
  /** A whole room: two people join, ready up and race; the room ticks on a made-up clock. */
  function party() {
    let now = START;
    const core = new RoomCore({ game, seed: 4242, code: "TINS", now });
    const ann = core.join("Ann", now), bo = core.join("Bo", now);
    core.connect(ann.token, now); core.connect(bo.token, now);
    core.setReady(ann.seat, true); core.setReady(bo.seat, true);
    expect(core.start(now)).toEqual({ ok: true });
    return { core, ann, bo, tick(ms = 33) { now += ms; return { out: core.tick(now), now }; }, now: () => now };
  }

  it("starts a race for the room's seats and fills the grid with house cars", () => {
    const { core } = party();
    expect(core.phase).toBe("playing");
    expect(core.state.cars.map((c) => [c.seat, c.house])).toEqual([[0, false], [1, false], [-1, true], [-2, true]]);
    const snap = core.snapshotFor(core.viewerOf({ role: "player", seat: 0 }), START);
    expect(snap.n).toBe(0);
  });

  it("runs a whole race: inputs in, events and snapshots out, a dropped player's car driven on and handed back, places at the end", () => {
    const p = party(), { core, ann, bo } = p;
    const page = makeReplica(rules, JSON.parse(JSON.stringify(core.snapshotFor({ role: "screen" }, START))), { seat: bo.seat });
    let ticks = 0, snaps = 0, ended = null, dropped = false, back = false;
    const autos = [];
    while (!ended && ticks < 30 * 140) {
      const { out, now } = p.tick();
      ticks++;
      // Bo's page: it hears the room, and steers by what it predicts (a little weave, flat out).
      const ev = JSON.parse(JSON.stringify(out.events));
      for (const e of ev) if (e.k === "a") autos.push([e.c, e.on]);
      page.events(ev);
      if (out.snap) { snaps++; page.snapshot(JSON.parse(JSON.stringify(core.snapshotFor({ role: "screen" }, now)))); }
      const m = page.input(now, Math.sin(ticks / 20) * 0.3, 1, 0, 0, 0);
      if (m) expect(core.input(bo.seat, m, now)).toBe(true);
      // Ann never steers, but her page is up and says so; her phone drops ten seconds in and is back ten seconds later.
      if (!dropped || back) core.input(ann.seat, { h: 1 }, now);
      if (!dropped && ticks === 300) { core.disconnect(ann.token, now); dropped = true; }
      if (dropped && !back && ticks === 600) { core.connect(ann.token, now); back = true; }
      if (out.ended) ended = { now, result: core.result };
    }
    expect(ended, "the race ended").toBeTruthy();
    expect(core.phase).toBe("ended");
    expect(autos).toEqual([[0, 1], [0, 0]]);
    expect(snaps).toBeGreaterThan(50);
    expect(rules.fingerprint(page.auth)).toBe(rules.fingerprint(core.state));
    expect(ended.result).toHaveLength(2);
    expect(ended.result.map((r) => r.place)).toEqual([1, 2]);
    expect(ended.result.map((r) => r.seat).sort()).toEqual([0, 1]);
    // What a party pays for: the room was awake for the race and no longer.
    expect((ended.now - START) / 1000).toBeLessThan(T.COUNT_IN + T.RACE_CAP + 1);
  }, LONG);
});
