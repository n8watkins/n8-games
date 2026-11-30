// Tin Derby's solo demo (/tin-derby/): one tap from landing to racing three house cars, alone.
//
// The race page is the party room's own (page/index.html), mounted by the party room's own view
// (page/party-view.js) in a frame; only the room is different: it runs here, on this device (room.js),
// instead of in a Durable Object. So the demo spends no room time, has no code to show or join, and races
// exactly as the party's Tin Derby does. At the end: the places, "Race again", and the way to a party.
import { mount, preload } from "../page/party-view.js";
import { game, rules } from "../shared/rules.js";
import { makeSoloRoom, resultRows, timeText, SEAT } from "./room.js";

const $ = (id) => document.getElementById(id);
const root = $("solo");
const ORD = ["1st", "2nd", "3rd", "4th"];
/** The four racers: each race the player gets one at random (its trait shows on the race page). */
const RACERS = ["pawn", "ghost", "slime", "robot"];
/** The player's colour (the race page's red); the house cars take colours clear of it. */
const COLOUR = "#d9301f";
/** How long the finished race stays up before the result card comes over it. */
const RESULT_AFTER_MS = 1600;
/** How long the race page may take to come up (the 3D library is the big file) before the demo says it did not load. */
const LOAD_WAIT_MS = 25000;
/**
 * The room's clock: ms, never going back. It is held still while the race page sets itself up (building the
 * table and its first picture can take a second or two on a phone), so the count-in's 3, 2, 1 all show: in a
 * party the room's clock runs for everyone and a slow page joins late; here the room waits for its one player.
 */
let held = null;
let offset = 0;
const now = () => held ?? performance.timeOrigin + performance.now() - offset;
const holdClock = () => {
  held ??= now();
};
const runClock = () => {
  if (held === null) return;
  offset = performance.timeOrigin + performance.now() - held;
  held = null;
};
const touchFirst = (() => {
  try {
    return !matchMedia("(hover: hover) and (pointer: fine)").matches;
  } catch {
    return true;
  }
})();
root.dataset.input = touchFirst ? "touch" : "keys";

/** The race on screen now, if any; and the last one made (for the tests, after its page has gone). */
let race = null;
let last = null;

function phase(name) {
  root.dataset.phase = name;
  $("start").hidden = name !== "start";
  $("done").hidden = name !== "done";
}

/** A new race: the race page in a frame, and a room for it made the moment the page asks for the race. */
function startRace() {
  stopRace();
  phase("race");
  let room = null;
  let timer = 0;
  let finishT = 0;
  const run = { room: null, view: null, failed: "" };
  const send = (data) => {
    if (!room) return;
    // The page says it cannot show the race (no 3D here, or the picture was lost): the house would drive the
    // whole race for nobody. End the demo and say so instead.
    if (data?.house === 1 && !room.over) return void cannotDraw();
    room.input(data, now());
  };
  const tick = () => {
    const out = room.tick(now());
    if (!out) return;
    if (out.events.length) run.view.events(out.events);
    if (out.snapshot) run.view.snapshot(out.snapshot, now(), false);
    if (out.over) {
      clearInterval(timer);
      finishT = setTimeout(() => showResult(run), RESULT_AFTER_MS);
    }
  };
  const begin = () => {
    holdClock();
    room = run.room = makeSoloRoom(game, {
      now: now(),
      seed: (Math.random() * 2 ** 32) >>> 0,
      player: { name: "You", character: RACERS[Math.floor(Math.random() * RACERS.length)], colour: COLOUR },
    });
    timer = setInterval(tick, 1000 / room.tickHz);
  };
  /** No race after all: "draw" (this device cannot show it) or "load" (the race page never came up). */
  const fail = (why) => {
    clearInterval(timer);
    clearTimeout(finishT);
    run.failed = why;
    showResult(run);
  };
  const cannotDraw = () => fail("draw");
  // The race page did not come up at all (a file that failed to load, or a script that stopped): it never asks for
  // the race, so nothing would happen. Say so after a fair wait instead of leaving a blank screen.
  const loadT = setTimeout(() => fail("load"), LOAD_WAIT_MS);
  run.view = mount($("race"), {
    room: { screens: 0 },
    you: { role: "player", seat: SEAT },
    snapshot: null,
    send,
    now,
    inset: { top: 0, right: 0 },
    params: new URLSearchParams(),
  });
  // The race is made when the page has loaded and asks for it, so its count-in starts on screen, not while the
  // 3D library is still on its way (in a party the room starts it for everyone, and a slow page joins late).
  Object.defineProperty(run.view.frame.partyHost, "snapshot", {
    configurable: true,
    get() {
      if (!room) begin();
      return room.snapshot();
    },
  });
  // The page is set up (ready): the clock runs again once it has drawn its first picture, which is when the first
  // frame after this one comes round (the first one also builds the picture's shaders, the slow part).
  const host = run.view.frame.partyHost;
  const ready = host.ready;
  host.ready = () => {
    clearTimeout(loadT);
    ready();
    const win = run.view.frame.contentWindow;
    const after = (fn) => (win?.requestAnimationFrame ? win.requestAnimationFrame(fn) : setTimeout(fn, 16));
    after(() =>
      after(() => {
        if (race !== run) return;
        runClock();
        // Where the race was when its clock started: the top of the count-in (for the tests).
        if (room) run.startedAt = rules.stepOf(room.state, now()) * rules.DT - rules.T.COUNT_IN;
      }),
    );
  };
  run.stop = () => {
    clearInterval(timer);
    clearTimeout(finishT);
    clearTimeout(loadT);
    run.view.unmount();
    runClock(); // never left held for the next race
  };
  race = last = run;
}

function stopRace() {
  race?.stop();
  race = null;
}

/** The result card once the race is over: the places, Race again, and the way to a party. */
function showResult(run) {
  if (race !== run) return;
  const title = $("doneTitle");
  const list = $("rows");
  list.textContent = "";
  // The race page goes now (its picture, sound and WebGL context with it): the card stands on its own.
  stopRace();
  if (run.failed || !run.room) {
    const draw = run.failed === "draw";
    $("doneKicker").textContent = draw ? "No race on this device" : "No race this time";
    title.textContent = draw ? "This device can't draw the race" : "The race didn't load";
    $("doneFoot").textContent = draw
      ? "Tin Derby needs 3D graphics in the browser. In a party, a big screen can show the race while your phone steers."
      : "Check your connection and try again.";
    $("again").textContent = "Try again";
    phase("done");
    $("again").focus({ preventScroll: true });
    return;
  }
  const rows = resultRows(rules, run.room.state, SEAT);
  const me = rows.find((r) => r.you);
  const laps = rules.lapsOf(run.room.state);
  $("doneKicker").textContent = "Race over";
  title.textContent = !me || me.time === null ? "Out of time" : me.place === 1 ? "You won!" : `You came ${ORD[me.place - 1]}`;
  $("doneFoot").textContent = "In a party, each friend races on their own phone. House cars fill the empty seats.";
  $("again").textContent = "Race again";
  for (const r of rows) {
    const li = document.createElement("li");
    if (r.you) li.className = "you";
    const place = document.createElement("b");
    place.textContent = ORD[r.place - 1];
    const dot = document.createElement("i");
    dot.style.setProperty("--c", r.colour);
    const name = document.createElement("span");
    name.className = "name";
    name.textContent = r.you ? "You" : r.name;
    if (r.house) {
      const tag = document.createElement("small");
      tag.textContent = "house";
      name.append(" ", tag);
    }
    const time = document.createElement("span");
    time.className = "time";
    time.textContent = r.time !== null ? timeText(r.time) : `on lap ${Math.min(laps, r.laps + 1)}`;
    li.append(place, dot, name, time);
    list.append(li);
  }
  phase("done");
  $("again").focus({ preventScroll: true });
}

$("go").addEventListener("click", startRace);
$("again").addEventListener("click", startRace);
// Fetch the race page and its largest files while the start card is read, so the race opens from the cache.
preload(document);
phase("start");

/** For the tests: the room and the race page's own handle. */
window.__solo = {
  get phase() {
    return root.dataset.phase;
  },
  get room() {
    return last?.room ?? null;
  },
  /** Whether the room's clock is held (the race page is still setting up). */
  get held() {
    return held !== null;
  },
  /** The race's time (s, negative in the count-in) when its clock started, once it has. */
  get startedAt() {
    return last?.startedAt ?? null;
  },
  get frame() {
    return race?.view?.frame ?? null;
  },
};
