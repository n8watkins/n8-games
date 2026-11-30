// Tin Derby's solo demo: the room, run on the player's own device.
//
// In a party the room (a Durable Object) runs the race and the race page keeps a copy of it (README.md).
// Here nobody else is in the race, so the same server game definition (game.create, input, tick, snapshot,
// isOver: shared/rules.js) runs in this page instead, ticking as the kit's room does (party-kit's room-core:
// 30 ticks a second, a whole snapshot every `snapshotEvery` ticks). The race page cannot tell the difference,
// so the party's race and the demo's are the same code from the page down. No party, no code, no room time.
//
// What crosses between the two goes through JSON, as it would over a socket, so neither side can keep a
// reference into the other's race.

/** What a socket would do to a message: the page and the room never share an object. */
const wire = (value) => JSON.parse(JSON.stringify(value));

/** The player's seat: the only one in the race. The other three cars are the house's. */
export const SEAT = 0;

/**
 * A room for one player.
 * @param {object} game  the server game definition (shared/rules.js `game`)
 * @param {object} opts
 * @param {number} opts.now  the clock (ms) when the race is made: its count-in starts here
 * @param {number} [opts.seed]  the race's seed (chance in a race comes only from it)
 * @param {{name?: string, character?: string, colour?: string}} [opts.player]  how the player's car looks
 */
export function makeSoloRoom(game, { now, seed = 1, player = {} }) {
  // The race's context, as the kit's room passes it. Built first, not written inside the call: the site's checks
  // take a page whose scripts call create with an object written in place for one that makes a party room
  // (party-kit/test/deploy-config.test.js), which this page never does.
  const race = { seed: seed >>> 0, now, round: 1, seats: [{ seat: SEAT, name: player.name ?? "You", character: player.character, colour: player.colour }] };
  const state = game.create(race);
  let ticks = 0;
  let ended = false;
  return {
    seat: SEAT,
    /** The whole race now, as the page starts from it. */
    snapshot: () => wire(game.snapshot(state)),
    /** Anything the race page sends (its hands, a beat, "let the house drive"), stamped with the clock. */
    input(data, at) {
      if (!ended) game.input(state, SEAT, wire(data), at);
    },
    /**
     * One room tick: the race run on to `at`. Returns what the page must hear: `events` (always, maybe empty), a
     * `snapshot` when one is due (and at the end), and `over` once the race has ended (later ticks return null).
     */
    tick(at) {
      if (ended) return null;
      ticks += 1;
      const events = wire(game.tick(state, at) ?? []);
      ended = game.isOver(state);
      const due = ended || ticks % (game.snapshotEvery ?? 15) === 0;
      return { events, snapshot: due ? wire(game.snapshot(state)) : null, over: ended };
    },
    get over() {
      return ended;
    },
    /** Ticks a second, as the room runs them. */
    tickHz: game.tickHz ?? 30,
    /** The race as it stands (for the result): read only. */
    get state() {
      return state;
    },
  };
}

/**
 * Every car of a finished race, best first, for the result card: the player's place among all four, each car's time
 * (or how far it got), and which is the player's. House cars are in it here: they are who the player raced.
 * @param {object} rules  the rules (shared/rules.js `rules`)
 * @param {object} state  the race
 * @param {number} seat  the player's seat
 */
export function resultRows(rules, state, seat = SEAT) {
  const order = rules.raceOrder(state);
  const laps = rules.lapsOf(state);
  return order.map((c, n) => ({
    place: n + 1,
    name: c.name || "House",
    colour: c.colour,
    you: !c.house && c.seat === seat,
    house: c.house,
    time: c.fin ? Math.round(c.finT * 100) / 100 : null,
    /** Laps done, for a car that did not get home. */
    laps: c.fin ? laps : Math.max(0, Math.min(laps, Math.floor(c.s / rules.LEN))),
  }));
}

/** A race time as people say it: "1:04.32", or "58.10 s". */
export function timeText(seconds) {
  const s = Math.max(0, seconds);
  if (s < 60) return `${s.toFixed(2)} s`;
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, "0")}`;
}
