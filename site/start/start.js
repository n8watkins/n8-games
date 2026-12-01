// Starting a party (/start/), from the front page's "Start a party" (the hero, "With friends",
// and each game's "Play with friends", which adds ?game=<id>).
//
// 1. This device makes ONE party, as the party room's own way in does (/lobby/?start: a name, or
//    none as the room's screen, the bot check, then the kit's client makes the room). A new party
//    starts on the Floor (lobby/shared/mode.js, DEFAULT_MODE).
// 2. Its real code is shown, and the host picks where it plays. The Floor and the Table are two
//    rooms of the same party: the Floor goes to /lobby/; the Table first asks the room to switch,
//    as the host's switch does (the same steps the old /table/ page took), then goes to /party/.
//    Either page resumes the same seat from the session this tab keeps. The page replaces itself
//    on the way, so the back button from the room comes to the front page, not here.
// 3. Coming back here (the back button, then Start a party again) picks the same party up
//    instead of making a second one (plan.js, reusable): its code is shown again, and the other
//    room is one tap away. A reload on the way to a room goes on there (GOING_KEY).
//
// From a game's "Play with friends" the room that game plays in is marked; from the old /table/
// address (?at=table), the Table.
import { PartyClient } from "/party-kit/client/party-client.js";
import { botCheck } from "/party-kit/client/bot-check.js";
import { hopNow, isMode, modeOf } from "/lobby/shared/mode.js";
import { isSmall } from "/lobby/shared/entry.js";
import { WHERE } from "/join.js";
import { GOING_KEY, STARTED_KEY, SWITCH_WAIT_MS, digitsOfPin, nextStep, reusable, startAsks } from "./plan.js";

/** The name the party room's way in remembers too (lobby/public/door.js). */
const NAME_KEY = "party-kit:name";
/** How long "Finding your party" waits before it also offers a new party. */
const FIND_WAIT_MS = 8000;

const $ = (id) => document.getElementById(id);
const asks = startAsks(location.search);
const link = new PartyClient({ api: "/api/lobby" });
const storage = (() => {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
})();
const read = (key) => {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    if (value === null) storage?.removeItem(key);
    else storage?.setItem(key, value);
  } catch {
    // Private browsing: a reload starts over.
  }
};
const savedName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
  } catch {
    return "";
  }
};
const keepName = (name) => {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Private browsing: the name is simply not remembered.
  }
};

for (const el of document.querySelectorAll(".site-host")) el.textContent = location.host;

const steps = { name: $("nameStep"), made: $("made"), where: $("where"), finding: $("finding") };
/** Which step is showing: "name", "ready" (the code and where to play) or "finding". */
let step = null;
function show(next) {
  step = next;
  steps.name.hidden = next !== "name";
  steps.made.hidden = steps.where.hidden = next !== "ready";
  steps.finding.hidden = next !== "finding";
}

// ---------------------------------------------------------------- step one: a name, then Start

const form = $("nameForm");
const nameInput = $("nameInput");
const nameLabel = $("nameLabel");
const nameError = $("nameError");
const nameGo = $("nameGo");
const swap = $("nameSwap");
const check = $("botCheck");
let as = asks.as;

function drawAs() {
  const screen = as === "screen";
  nameLabel.hidden = nameInput.hidden = screen;
  nameGo.textContent = screen ? "Show the room here" : "Start the party";
  swap.textContent = screen ? `Play on this ${isSmall(innerWidth, innerHeight) ? "phone" : "device"} instead` : `Use this ${isSmall(innerWidth, innerHeight) ? "phone" : "device"} as the room's screen instead`;
}
swap.addEventListener("click", () => {
  as = as === "screen" ? "player" : "screen";
  nameError.hidden = true;
  drawAs();
  (as === "screen" ? nameGo : nameInput).focus();
});

function fail(message) {
  nameError.textContent = message;
  nameError.hidden = false;
}

function showName(message = "") {
  show("name");
  nameInput.value ||= savedName();
  nameGo.disabled = false;
  drawAs();
  if (message) fail(message);
  else nameError.hidden = true;
  (as === "player" && !nameInput.value ? nameInput : nameGo).focus({ preventScroll: true });
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (nameGo.disabled) return;
  nameError.hidden = true;
  const nickname = as === "player" ? nameInput.value.trim() : "";
  if (as === "player" && !nickname) {
    fail("Type a name first.");
    return nameInput.focus();
  }
  // Disabled until the party is made or the making fails: two taps make one party.
  nameGo.disabled = true;
  try {
    if (as === "player") keepName(nickname);
    const siteKey = (await link.config().catch(() => null))?.turnstileSiteKey;
    const turnstile = await botCheck(check, siteKey);
    const made = await link.create({ nickname, as, turnstile });
    write(STARTED_KEY, made.code);
    showReady(made.pin);
  } catch (err) {
    nameGo.disabled = false;
    fail(err?.message ?? "Something went wrong. Try again.");
  }
});

// ---------------------------------------------------------------- step two: the code, then where to play

const digits = $("madeDigits");
const note = $("whereNote");
const cards = [...document.querySelectorAll("[data-where]")];
let shownPin = null;

function showReady(pin) {
  if (shownPin !== pin) {
    shownPin = pin;
    const each = digitsOfPin(pin);
    digits.replaceChildren(
      ...each.map((d, i) => {
        const span = document.createElement("span");
        span.textContent = d;
        span.style.setProperty("--d", String(320 + i * 90));
        return span;
      }),
    );
    digits.setAttribute("aria-label", each.join(" "));
    document.title = `Party ${pin} - n8games`;
  }
  if (step !== "ready") show("ready");
}

// What the link asked for is marked: a game's room and its tile, or the Table from /table/.
{
  const tile = asks.game ? document.querySelector(`.wt[data-game="${CSS.escape(asks.game)}"]`) : null;
  const card = tile?.closest("[data-where]") ?? (asks.at ? cards.find((c) => c.dataset.where === asks.at) : null);
  if (card) card.classList.add("is-suggested");
  if (tile) {
    tile.classList.add("is-it");
    const forGame = $("forGame");
    forGame.textContent = `${tile.querySelector(".wt-name").textContent} plays ${WHERE[card.dataset.where]}.`;
    forGame.hidden = false;
  }
}

// ---------------------------------------------------------------- taking the party there

/** The room the host picked (a mode), until the party is there. */
let want = null;
let asked = false;
let gone = false;
let timer = 0;

function busy(on) {
  for (const c of cards) {
    c.disabled = on;
    c.classList.toggle("is-picked", on && c.dataset.where === want);
    if (on) c.classList.remove("is-suggested");
  }
}

function choose(mode) {
  if (gone || want) return;
  want = mode;
  write(GOING_KEY, mode);
  busy(true);
  note.classList.remove("is-wrong");
  note.textContent = `Taking your party ${mode === "turn-based" ? "to the Table" : "to the Floor"}…`;
  proceed();
}
for (const card of cards) card.addEventListener("click", () => choose(card.dataset.where));

/** One step on the way: go when the party is there, ask the room to switch once, or wait for the room. */
function proceed() {
  if (gone || !want) return;
  const next = nextStep(link.room, want, asked);
  if (next.go) return go(next.go);
  if (next.ask) {
    asked = true;
    link.send({ t: "mode", v: next.ask });
    clearTimeout(timer);
    timer = setTimeout(() => stuck("The room did not answer in time."), SWITCH_WAIT_MS);
  }
}

function go(path) {
  if (gone) return;
  gone = true;
  clearTimeout(timer);
  write(GOING_KEY, null);
  // Replaced, not added: the back button from the room goes to the front page.
  hopNow(path, { storage, force: true });
}

/** The switch did not happen: say why, and both rooms can be picked again. */
function stuck(why) {
  if (gone || !want) return;
  clearTimeout(timer);
  want = null;
  asked = false;
  write(GOING_KEY, null);
  busy(false);
  note.classList.add("is-wrong");
  note.textContent = `${why} Your party is still ${WHERE[modeOf(link.room)]}.`;
}

link.on("room", (room) => {
  if (step === "finding" || step === "ready") showReady(room.pin);
  proceed();
});
link.on("message", (msg) => {
  if (msg?.t === "mode-no") stuck(typeof msg.why === "string" ? msg.why : "The switch did not go through.");
});
// The party has gone (it closed, or the seat was let go): nothing to pick up, so a new one.
link.on("closed", (why) => {
  if (gone) return;
  if (why === "update_required") return location.reload();
  const had = step === "ready";
  write(STARTED_KEY, null);
  write(GOING_KEY, null);
  clearTimeout(timer);
  want = null;
  asked = false;
  shownPin = null;
  busy(false);
  note.textContent = "";
  showName(had ? "That party has closed. Start a new one." : "");
});

// ---------------------------------------------------------------- begin

/** The session this tab keeps for the party room, as the kit's client saved it. */
function savedSession() {
  try {
    return JSON.parse(read(link.storeKey) ?? "null");
  } catch {
    return null;
  }
}

if (reusable(savedSession(), read(STARTED_KEY)) && link.resume()) {
  // This tab's own party: picked up again, never a second one.
  show("finding");
  const going = read(GOING_KEY);
  if (isMode(going)) {
    want = going;
    busy(true);
    note.textContent = `Taking your party ${going === "turn-based" ? "to the Table" : "to the Floor"}…`;
  }
  setTimeout(() => {
    if (step !== "finding") return;
    const fresh = document.createElement("button");
    fresh.type = "button";
    fresh.className = "btn btn-go";
    fresh.textContent = "Start a new party";
    fresh.addEventListener("click", () => {
      write(STARTED_KEY, null);
      write(GOING_KEY, null);
      want = null;
      busy(false);
      showName();
    });
    steps.finding.append(fresh);
  }, FIND_WAIT_MS);
} else {
  write(STARTED_KEY, null);
  write(GOING_KEY, null);
  showName();
}
