// End to end, in real pages (headless and muted): Who Am I? at the Table.
//
//   node games/who-am-i/test/e2e-who-am-i.mjs [--base=http://localhost:8791] [--out=<folder for stills>] [--only=1,2,4,3]
//
// One party plays three whole matches through real browsers:
//   1. Ann and Bo alone, first to 3, trade turns: typed questions (one of them markup), every
//      answer, hints, a wrong guess, a pass, Bo reloads mid-turn and comes back to the same screen,
//      and the self-confirm path: Bo's phone drops while Ann's guess waits, Ann confirms it herself
//      30 s later, Bo's phone comes back. At the last reveal the Table's own End the game is hidden;
//      Back to the Table ends it with the card.
//   2. Ann and Bo again, five rounds, keep going, with the big screen on, and Cy and Di arriving
//      mid-match: they watch. Questions counted out loud, a give-up, and every phase at 320x568,
//      390x844, 844x390, 1280x720 and 1920x1080 (the big screen at the last two).
//   4. (run before 3) The away timer, with the big screen: the player waiting hides their page
//      (no time shown, nothing lost); the guesser's phone refuses its screen wake lock (low-power
//      mode) and hides on its own turn (named, no time), then its connection drops (now the clock
//      runs, with a dropped phone's full grace) and it comes back; the guesser hides on their own
//      turn for the stills (the countdown at 320x568, 844x390, 390x844, 1280x720 and 1920x1080, and
//      the "You're back" note), then, timed with nothing slow in it, hides again, everyone counts
//      down from the whole grace, the guesser comes back at 60% and is told what is left, then
//      hides for good and forfeits when the rest runs out, on time: "Bo did not come back, so Ann
//      wins." The grace is the server's (`testAwayGraceMs` in its config: 20 s on the local test
//      server, so about two minutes in all; two minutes elsewhere). The pages' screen wake lock is
//      a stand-in, granted unless the test refuses it.
//   3. Cy and Di leave; Ann and Bo play Clues, and Bo leaves the party mid-round: he forfeits and
//      Ann is first.
//   At the end of match 1: How to play (with the sound switch and the names played), the result
//   card (saved as a file on Ann's phone, handed to a stand-in share sheet on Bo's, nothing
//   uploaded), the report links under the pictures, then the rematch vote: the match is scored,
//   Ann picks Who Am I? again and it begins at once, the same choices, the loser first, new
//   names; Ann ends it from the Table.
// Every tap is a real click. Every message any page receives, and after every step each page's
// whole document and its storage, is checked: no player ever has their own name (the name, an
// alias as a whole word, its picture's address or its file page) before the round's reveal, and
// no watcher or big screen has either; typed text is rendered as text only. Storage: before a
// round's reveal nothing of it is stored on any phone; after it, a player's phone holds only its
// own revealed names (its play history), never the other player's name, a hint or a question; a
// watcher's and the big screen's storage hold no name at all. A player's screen in the same role in two rounds (two different own
// names) is compared element for element and box for box, outside the other player's card.
// Pictures are served by the test in place of upload.wikimedia.org, which the page must load with
// no referrer and the site's CSP must allow. Captioned stills of every phase go to --out.
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { BACK_NOTE_MS, clockText } from "@n8games/lobby/connection";
import { launchBrowser } from "@n8games/lobby/testing/browser";
import { still as takeStill } from "@n8games/lobby/testing/stills";
import { IDENTITIES } from "../deck.js";

const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith("--" + k + "=")) ?? "--" + k + "=" + d).split("=").slice(1).join("=");
const base = opt("base", "http://localhost:8791");
const out = resolve(opt("out", "/tmp/claude-who-am-i-table/stills"));
const only = new Set(opt("only", "1,2,4,3").split(",").map(Number));
mkdirSync(out, { recursive: true });
// This suite's own stills from an earlier run (numbered, so a shorter run would leave old ones beside the new).
for (const f of readdirSync(out)) if (/^\d\d-.*\.png$/.test(f)) rmSync(resolve(out, f));

const problems = [];
const check = (ok, what) => {
  if (!ok || process.env.VERBOSE) console.log((ok ? "ok   " : "FAIL ") + what);
  if (!ok) problems.push(what);
  return ok;
};
let passes = 0;
const pass = (ok, what) => (ok ? (passes += 1) : check(false, what));
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const GAME = "who-am-i";

// What the server keeps and a page must never be sent.
const SECRET_KEYS = new Set(["secret", "draws", "assign", "usedIds", "sends", "here", "goneSince", "idSeq", "tracks", "starter", "deck", "id", "seen", "firstUp"]);
const BY_NAME = new Map(IDENTITIES.map((i) => [i.name, i]));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The ways a name could show on a page or in a message: its name, its aliases (whole words), its picture's addresses. */
function giveaways(name) {
  const i = BY_NAME.get(name);
  const words = [name, ...(i?.aliases ?? [])].filter((w) => w.length >= 3);
  const urls = i?.picture ? [i.picture.imageUrl, i.picture.filePage, decodeURIComponent(i.picture.imageUrl)] : [];
  return { words, urls };
}
function holds(text, name) {
  const { words, urls } = giveaways(name);
  if (urls.some((u) => text.includes(u))) return `its picture address`;
  for (const w of words) if (new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(w)}($|[^\\p{L}\\p{N}])`, "iu").test(text)) return `"${w}"`;
  return null;
}

// The check finds a name as text, inside a sentence, as an alias and as a picture address.
{
  const zelda = IDENTITIES.find((i) => i.aliases.length && i.picture);
  check(!!holds(`Hello ${zelda.name}!`, zelda.name) && !!holds(`so: ${zelda.aliases[0]}.`, zelda.name) && !!holds(`<img src="${zelda.picture.imageUrl}">`, zelda.name) && !holds("Nothing here", zelda.name), `the secrecy check finds a name in its every form (${zelda.name})`);
}

// A plain portrait served in place of every Wikimedia picture.
const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="500" viewBox="0 0 400 500"><rect width="400" height="500" fill="#c9bff5"/><circle cx="200" cy="190" r="90" fill="#4c35b5"/><rect x="80" y="320" width="240" height="180" rx="90" fill="#4c35b5"/></svg>`;
const pictureRequests = [];

const browser = await launchBrowser();
const errors = [];
const stills = [];
/** Every page in the party: {name, page, context, seat, views, view, screen, gone}. */
const people = [];
let tv = null;
let matchNo = 0;
/** Each round's names, as the phones learn them: `${match}:${round}` -> {seat: name}. */
const dealt = new Map();
/** Every hint and question text seen this run (none may be stored on a phone). */
const typed = new Set();

// ------------------------------------------------------------------ pages and the wire

function learn(s) {
  if (s.phase === "playing" && s.opponent) {
    const k = `${matchNo}:${s.round}`;
    const round = dealt.get(k) ?? {};
    round[s.opponent.seat] = s.opponent.name;
    dealt.set(k, round);
  }
  if (s.phase === "playing") for (const e of s.turn.log) typed.add(e.text);
}

function watchWire(p) {
  p.page.on("websocket", (ws) => {
    ws.on("framereceived", ({ payload }) => {
      if (typeof payload !== "string" || payload[0] !== "{") return;
      let msg;
      try {
        msg = JSON.parse(payload);
      } catch {
        return;
      }
      if ((msg.t === "snap" || msg.t === "start") && msg.s?.game === GAME) {
        p.views.push({ s: msg.s, raw: JSON.stringify(msg.s), match: matchNo, checked: false });
        p.view = msg.s;
        learn(msg.s);
        // A round's reveal on a player's phone: from now on its own name there may be in its history.
        if (msg.s.phase === "reveal" && msg.s.you?.role === "player") {
          const mine = msg.s.reveal.entries.find((e) => e.seat === msg.s.you.seat);
          if (mine && mine.result !== "unfinished") p.ownRevealed.add(mine.name);
        }
      }
    });
  });
}

async function open(name, { width = 390, height = 844, screen = false } = {}) {
  const context = await browser.newContext(screen ? { viewport: { width, height } } : { viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: ANDROID });
  await context.route("https://upload.wikimedia.org/**", (route) => {
    pictureRequests.push({ who: name, url: route.request().url(), referer: route.request().headers().referer ?? null });
    route.fulfill({ status: 200, contentType: "image/svg+xml", body: PICTURE });
  });
  // A stand-in screen wake lock, let go when the page is hidden as a browser does. A headless
  // browser may refuse the real one, and a page that cannot hold one is (rightly) never charged
  // for being hidden, which match 4 must choose, not fall into: `refuseWake(p, true)` makes it
  // refuse, as a phone in low-power mode does.
  await context.addInitScript(() => {
    window.__wake = { refuse: false, locks: [] };
    const lock = () => {
      const handlers = [];
      const l = {
        released: false,
        addEventListener: (_, fn) => handlers.push(fn),
        release: async () => {
          if (l.released) return;
          l.released = true;
          handlers.forEach((fn) => fn());
        },
      };
      document.addEventListener("visibilitychange", () => document.hidden && void l.release());
      window.__wake.locks.push(l);
      return l;
    };
    const request = async () => {
      if (window.__wake.refuse) throw new DOMException("Low power", "NotAllowedError");
      return lock();
    };
    Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
  });
  // The cues the page played (who-am-i/sound.js says each one).
  await context.addInitScript(() => {
    window.__cues = [];
    addEventListener("who-am-i:cue", (e) => window.__cues.push(e.detail));
  });
  const page = await context.newPage();
  const p = { name, page, context, seat: null, views: [], view: null, screen, gone: false, ownRevealed: new Set(), requests: [] };
  page.on("request", (r) => p.requests.push(r.url()));
  page.on("pageerror", (e) => errors.push(`${name}: ${e.message} (${(e.stack ?? "").split("\n").slice(1, 3).join(" ").trim()})`));
  page.on("console", (m) => m.type() === "error" && !/WebSocket|net::ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(m.text()) && errors.push(`${name}: ${m.text()}`));
  watchWire(p);
  return p;
}

async function atTable(p) {
  await p.page.waitForURL((url) => new URL(url).pathname === "/party/", { timeout: 30000 });
  await p.page.waitForSelector("#app .top", { timeout: 30000 });
}

async function startParty(name) {
  const p = await open(name);
  await p.page.goto(`${base}/lobby/?start&look=flat`);
  await p.page.fill("input[name=nickname]", name);
  await p.page.click("button[type=submit]");
  await p.page.waitForSelector(".bar", { timeout: 30000 });
  const pin = await p.page.evaluate(() => JSON.parse(sessionStorage.getItem("party-kit:session:/api/lobby")).pin);
  people.push(p);
  return { p, pin };
}

async function joinParty(name, pin) {
  const p = await open(name);
  await p.page.goto(`${base}/lobby/?join=${pin}&look=flat`);
  await p.page.fill("input[name=nickname]", name);
  await p.page.click("button[type=submit]");
  await atTable(p);
  people.push(p);
  return p;
}

async function openScreen(pin) {
  const p = await open("Screen", { width: 1280, height: 720, screen: true });
  await p.page.goto(`${base}/lobby/?join=${pin}&as=screen&look=flat`);
  await p.page.getByText("Show the room here").click();
  await atTable(p);
  return p;
}

async function leaveParty(p) {
  await p.page.click(".top .leave");
  await p.page.locator(".confirm .button", { hasText: "Leave" }).click();
  p.gone = true;
  await p.page.waitForURL((url) => new URL(url).pathname !== "/party/", { timeout: 15000 });
}

const live = () => people.filter((p) => !p.gone);
const all = () => [...live(), tv].filter(Boolean);
const byName = (name) => people.find((p) => p.name === name);
/** The two pages playing the match now. */
const inMatch = () => live().filter((p) => p.view?.you?.role === "player" && p.view.phase !== "setup");
const roleOf = (p) => (p.view?.you?.role === "player" ? "player" : p.screen ? "screen" : "watcher");

// ------------------------------------------------------------------ the secrecy checks

/** The names a page may not hold in view `s`: its own while a round is on; both for anyone not playing. */
function forbidden(p, s, match) {
  if (s.phase !== "playing") return []; // no name is dealt before the match; after a round, its reveal shows both
  const round = dealt.get(`${match}:${s.round}`);
  if (!round) return null; // not known yet: checked later
  const mine = s.you?.role === "player" ? s.you.seat : null;
  const entries = Object.entries(round);
  if (s.phase === "playing" && entries.length < 2) return null;
  return entries.filter(([seat]) => mine === null || Number(seat) === mine).map(([seat, name]) => [Number(seat), name]);
}

function walk(value, visit, path = []) {
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, visit, [...path, i]));
  else if (value && typeof value === "object") {
    visit(value, path);
    for (const [k, v] of Object.entries(value)) walk(v, visit, [...path, k]);
  }
}

function checkView(p, rec, where) {
  const s = rec.s;
  walk(s, (obj, path) => {
    // ("id" is a question's or hint's plain count, or a pack's id; a name's id is "pack.slug".)
    for (const k of Object.keys(obj)) if (SECRET_KEYS.has(k) && !(k === "id" && !String(obj.id).includes("."))) check(false, `${where}: a server key "${k}" at ${path.join(".")}`);
  });
  const names = forbidden(p, s, rec.match);
  if (names === null) return false;
  for (const [seat, name] of names) {
    const found = holds(rec.raw, name);
    pass(!found, `${where}: ${p.name} was sent ${s.you?.role === "player" ? "their own name" : `seat ${seat}'s name`} (${name}, as ${found})`);
  }
  if (s.phase === "playing" && s.you?.role !== "player") pass(!("opponent" in s), `${where}: a ${s.you?.role} was sent an opponent`);
  return true;
}

/** Checks every message received since the last audit, and every page's whole document and storage now. */
async function audit(label) {
  for (const p of [...people, tv].filter(Boolean)) {
    for (const rec of p.views) {
      if (rec.checked) continue;
      rec.checked = checkView(p, rec, `${label}, message to ${p.name} (${rec.s.phase} r${rec.s.round})`);
    }
  }
  await Promise.all(
    all().map(async (p) => {
      let dom;
      try {
        dom = await p.page.evaluate(() => {
          const root = document.querySelector(".wa");
          const all = (s) => Object.keys(s).map((k) => [k, s.getItem(k) ?? ""]);
          // Everything a page shows or holds: every text and every attribute's value (the markup's own
          // tag names aside, so a <link> is not taken for a name).
          const attrs = [...document.querySelectorAll("*")].flatMap((e) => [...e.attributes].map((a) => a.value));
          return {
            html: `${document.documentElement.textContent}\n${attrs.join("\n")}`,
            phase: root?.dataset.phase ?? null,
            markup: [...document.querySelectorAll(".wa-qtext, .wa-question, .wa-hint span, .wa-name")].filter((e) => e.childElementCount > 0).length,
            store: [...all(localStorage), ...all(sessionStorage), ["cookie", document.cookie]],
          };
        });
      } catch {
        return; // navigating (a reload, or back at the Table)
      }
      // Storage: before a round's reveal nothing of it; after it, on a player's phone, only that
      // player's own revealed names (its play history). Never the other player's name, a hint, a
      // question; on a watcher's phone or the big screen, no name at all.
      // A name is looked for by its words and aliases, and one name's alias can be a word of
      // another ("Kong", King Kong's, is in Donkey Kong): so this phone's own revealed names, which
      // its history may hold, are taken out of the text first, and what is left must hold no other.
      for (const [k, value] of dom.store) {
        const text = [...p.ownRevealed].reduce((t, own) => t.split(own).join(" "), `${k} ${value}`);
        for (const round of dealt.values()) {
          for (const name of Object.values(round)) {
            if (p.ownRevealed.has(name)) continue;
            pass(!holds(text, name), `${label}: ${p.name}'s storage holds ${name}, not a name of its own revealed to it (${k})`);
          }
        }
        for (const t of typed) pass(!text.includes(t), `${label}: ${p.name}'s storage holds "${t}" (${k})`);
      }
      // And the history holds every own name this phone has seen revealed, and nothing else.
      const kept = dom.store.find(([k]) => k === "who-am-i:history");
      if (p.ownRevealed.size || kept) {
        const names = kept ? JSON.parse(kept[1]).rounds.map((r) => r.name) : [];
        pass(names.every((n) => p.ownRevealed.has(n)), `${label}: ${p.name}'s history holds a name not revealed to it as its own (${names.join(", ")})`);
        // (A reveal's frame may reach the test a moment before the page writes it.)
        if (dom.phase !== "reveal") pass([...p.ownRevealed].every((n) => names.includes(n)), `${label}: ${p.name}'s history is missing a name revealed to it (${[...p.ownRevealed].filter((n) => !names.includes(n)).join(", ")})`);
      }
      if (!dom.phase || !p.view) return;
      const s = p.view;
      if (dom.phase !== s.phase) return; // the page has not drawn its latest view yet
      const names = forbidden(p, s, matchNo);
      if (!names) return;
      const where = `${label}, ${p.name}'s page (${s.phase} r${s.round})`;
      // The page may show this phone's own revealed names ("Names you've played"): taken out first,
      // as for storage, unless one of them is a name this page must not show now.
      const shut = new Set(names.map(([, name]) => name));
      const html = [...p.ownRevealed].filter((own) => !shut.has(own)).reduce((t, own) => t.split(own).join(" "), dom.html);
      for (const [seat, name] of names) {
        const found = holds(html, name);
        pass(!found, `${where}: ${p.name}'s page holds ${roleOf(p) === "player" ? "their own name" : `seat ${seat}'s name`} (${name}, as ${found})`);
      }
      pass(dom.markup === 0, `${where}: typed text or a name was rendered as markup`);
    }),
  );
}

/** A page's game as structure and boxes, outside the other player's card (which shows a name of its own length). */
const shapeOf = (p) =>
  p.page.evaluate(() => {
    const root = document.querySelector(".wa");
    const els = [...root.querySelectorAll("*")].filter((e) => !e.closest(".wa-opp") && !e.closest(".wa-toast") && !e.closest(".wa-bar-end"));
    const attrs = (e) => [...e.attributes].filter((a) => !["data-at", "aria-label", "style", "data-words"].includes(a.name)).map((a) => `${a.name}=${a.name === "class" || a.name.startsWith("data-") || a.name === "role" || a.name === "type" ? a.value : "*"}`).join(" ");
    return {
      tags: els.map((e) => `${e.tagName} ${attrs(e)}`),
      // A box holding the other player's card is as tall as that card (their name, their picture):
      // only its x and width are compared. The suggested questions are shuffled every turn (as live),
      // so their own boxes are not compared, only that they are there.
      boxes: els.map((e) => {
        const r = e.getBoundingClientRect();
        if (e.closest(".wa-suggest")) return [0, 0, 0];
        return [Math.round(r.x), Math.round(r.width), e.querySelector(".wa-opp") ? 0 : Math.round(r.height)];
      }),
      texts: els.filter((e) => e.closest(".wa-self")).map((e) => e.textContent),
    };
  });

/** One page's screen in one role, kept per role to compare with the same role in a later round. */
const shapes = new Map();
const compared = { same: 0 };
async function sameRole(p, role, label) {
  const shape = await shapeOf(p);
  const k = `${p.name}:${role}`;
  const first = shapes.get(k);
  if (!first) return shapes.set(k, { shape, label });
  const a = first.shape;
  const b = shape;
  const sameTags = a.tags.length === b.tags.length && a.tags.every((t, i) => t === b.tags[i]);
  check(sameTags, `${p.name} as ${role}: the screen is the same, element for element, in ${first.label} and ${label} (two different own names)${sameTags ? "" : `: first difference ${a.tags.find((t, i) => t !== b.tags[i])} / ${b.tags.find((t, i) => t !== a.tags[i])}`}`);
  if (sameTags) {
    const off = a.boxes.map((box, i) => Math.max(...box.map((x, j) => Math.abs(x - b.boxes[i][j]))));
    const worst = off.indexOf(Math.max(...off));
    check(Math.max(0, ...off) <= 1, `${p.name} as ${role}: the same boxes in ${first.label} and ${label} (worst: ${a.tags[worst]} ${a.boxes[worst]} vs ${b.boxes[worst]})`);
  }
  check(a.texts.join("|") === b.texts.join("|"), `${p.name} as ${role}: the "Your name: hidden" line reads the same (${b.texts.join("|")})`);
  compared.same += 1;
}

// ------------------------------------------------------------------ looking at the pages

async function still(p, name, caption) {
  const file = `${String(stills.length + 1).padStart(2, "0")}-${name}.png`;
  // Best-effort (party-kit/test/stills.mjs): a still that cannot be taken is skipped, and said so.
  if (await takeStill(p.page, { path: `${out}/${file}` })) stills.push({ file, caption });
}

/** No sideways scroll; on the big screen no scroll at all and nothing cut off; every tap target at least 44 px. */
async function fits(p, label, { screen = p.screen } = {}) {
  const m = await p.page.evaluate(() => {
    const root = document.querySelector(".wa");
    const small = [];
    for (const e of root.querySelectorAll("button, a, input")) {
      if (!e.checkVisibility()) continue;
      const r = e.getBoundingClientRect();
      if (r.width && r.height && (r.height < 44 || r.width < 44)) small.push(`${e.className || e.tagName}: ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    const frame = root.getBoundingClientRect();
    const cut = [...root.querySelectorAll("p, li, button, h2, .wa-card, .wa-board-row, .wa-pic")]
      // (the log keeps its newest entries in view and lets older ones go up out of sight; a note
      // floats over the top of the screen for a few seconds)
      .filter((e) => e.checkVisibility() && !e.closest(".wa-logbox") && !e.closest(".wa-toast"))
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.height && (r.bottom > frame.bottom + 1 || r.top < frame.top - 1 || r.right > frame.right + 1 || r.left < frame.left - 1);
      })
      .map((e) => `${e.className || e.tagName}: ${(e.textContent ?? "").slice(0, 24)}`);
    // Anything wider than the stage, apart from the suggestions' own row, which slides sideways by design (as live).
    // The stage itself, and everything in it, inside the screen's width too. An open dialog sits
    // over the whole screen, not in the stage: it and everything in it must be inside the screen.
    const stage = root.closest(".stage") ?? root;
    const wide = [stage, ...stage.querySelectorAll("*")]
      .filter((e) => !e.closest(".wa-suggest") && e.checkVisibility())
      .filter((e) => {
        const r = e.getBoundingClientRect();
        if (e.closest(".wa-dialog")) return r.width && (r.right > innerWidth + 1 || r.left < -1);
        return r.width && (r.right > Math.min(frame.right, innerWidth) + 1 || r.left < -1);
      })
      .map((e) => e.className || e.tagName);
    // What sticks out past the stage's own box, when it scrolls sideways inside (for the message).
    const past = root.scrollWidth > root.clientWidth + 1 ? [...root.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > frame.left + root.clientWidth + 1 && !e.closest(".wa-suggest > *")).map((e) => `${e.className || e.tagName}@${Math.round(e.getBoundingClientRect().right)}`).slice(0, 5) : [];
    wide.push(...past);
    // What reaches below the screen, anywhere on the page, when the page is taller (for the message).
    const tall = document.documentElement.scrollHeight > innerHeight + 1
      ? [...document.querySelectorAll("body *")]
          // The outermost: those whose parent ends on the screen.
          .filter((e) => e.getBoundingClientRect().bottom > innerHeight + 1 && !(e.parentElement && e.parentElement.getBoundingClientRect().bottom > innerHeight + 1))
          .map((e) => { const r = e.getBoundingClientRect(); return `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${e.className && typeof e.className === "string" ? `.${e.className.trim().split(/\s+/).join(".")}` : ""} ${Math.round(r.top)}-${Math.round(r.bottom)} ${getComputedStyle(e).position}${e.checkVisibility() ? "" : " hidden"}`; })
          .slice(0, 5)
      : [];
    return { cut: cut.slice(0, 4), cutCount: cut.length, sw: document.documentElement.scrollWidth, sh: document.documentElement.scrollHeight, w: innerWidth, h: innerHeight, rootWide: root.scrollWidth - root.clientWidth, wide: wide.slice(0, 4), small, tall };
  });
  check(m.sw <= m.w && m.rootWide <= 1 && !m.wide.length, `${label}: nothing scrolls sideways (${m.sw} in ${m.w}, inner ${m.rootWide}${m.wide.length ? `, wide: ${m.wide.join(", ")}` : ""})`);
  if (screen) check(m.sh <= m.h && !m.cutCount, `${label}: the big screen does not scroll and cuts nothing off (${m.sh} in ${m.h}${m.cutCount ? `, cut: ${m.cut.join(" | ")}` : ""}${m.tall.length ? `, below the screen: ${m.tall.join(" | ")}` : ""})`);
  check(!m.small.length, `${label}: every tap target is at least 44 pixels${m.small.length ? ` (${m.small.join(", ")})` : ""}`);
}

/** A picture's credit line as the page writes it. */
const creditLine = (pic) => (pic.free ? `Picture: ${[pic.author, pic.license].filter(Boolean).join(" \u00b7 ")}` : "Image: \u00a9 its owner, via Wikipedia");
/** The deck's own extremes, so the check below does not depend on which two cards a round draws. */
const longestBy = (list, measure) => list.reduce((a, b) => (measure(b) > measure(a) ? b : a));
const WORST = (() => {
  const words = (t) => t.split(/\s+/);
  const named = IDENTITIES.filter((i) => i.name);
  const credited = IDENTITIES.filter((i) => i.picture?.filePage);
  return {
    names: [longestBy(named, (i) => Math.max(...words(i.name).map((w) => w.length))).name, longestBy(named, (i) => i.name.length).name],
    credits: [longestBy(credited, (i) => creditLine(i.picture).length), longestBy(credited, (i) => Math.max(...words(creditLine(i.picture)).map((w) => w.length)))].map((i) => creditLine(i.picture)),
  };
})();

/**
 * The reveal at the widest and narrowest phones with the deck's worst-case text in its cards (the
 * longest name, the longest credit line, the longest unbroken word in a credit), whichever two
 * cards the round drew: nothing may scroll sideways or stick out of its card. The words are put
 * in the page's own elements and the screen checked as it stands (the next screen draws afresh).
 */
async function worstReveal(phone) {
  // The reveal draws itself afresh every second (its countdown), so the words are put back
  // whenever it does, until the next reveal is reached.
  await phone.page.evaluate(({ names, credits }) => {
    const put = () => {
      document.querySelectorAll(".wa-rev").forEach((card, i) => {
        const words = card.querySelector(".wa-rev-words");
        const name = words.querySelector(".wa-name");
        if (name.textContent !== names[i % names.length]) name.textContent = names[i % names.length];
        let a = words.querySelector(".wa-credit");
        if (!a) {
          a = document.createElement("a");
          a.className = "wa-credit";
          a.href = "https://commons.wikimedia.org/wiki/File:Stand-in.jpg";
          words.append(a);
        }
        if (a.textContent !== credits[i % credits.length]) a.textContent = credits[i % credits.length];
      });
    };
    put();
    window.__worst = new MutationObserver(put);
    window.__worst.observe(document.querySelector(".wa"), { childList: true, subtree: true });
  }, WORST);
  // Every card of the deck, one by one, in both cards' places, at the narrowest phone.
  await resize(phone, 320, 568);
  const sweep = IDENTITIES.map((i) => ({ name: i.name, credit: i.picture?.filePage ? creditLine(i.picture) : null }));
  const offenders = await phone.page.evaluate((cards) => {
    const root = document.querySelector(".wa");
    const bad = [];
    for (const [n, card] of [...document.querySelectorAll(".wa-rev")].entries()) {
      const words = card.querySelector(".wa-rev-words");
      for (const c of cards) {
        words.querySelector(".wa-name").textContent = c.name;
        words.querySelector(".wa-credit")?.remove();
        if (c.credit) {
          const a = Object.assign(document.createElement("a"), { className: "wa-credit", href: "https://commons.wikimedia.org/wiki/File:Stand-in.jpg", textContent: c.credit });
          words.append(a);
        }
        const box = card.getBoundingClientRect();
        const over = [...card.querySelectorAll("*")].some((e) => e.getBoundingClientRect().right > box.right + 0.5);
        if (over || root.scrollWidth > root.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth) bad.push(`${c.name} (${n ? "second" : "first"} card)`);
      }
    }
    return bad;
  }, sweep);
  check(!offenders.length, `reveal at 320x568: no card of the deck makes it scroll sideways or stick out (${offenders.length} do: ${offenders.slice(0, 3).join(", ")})`);
  for (const [w, h] of [[320, 568], [375, 667], [414, 896]]) {
    await resize(phone, w, h);
    await fits(phone, `reveal with the longest names and credits, ${phone.name} at ${w}x${h}`, { screen: false });
    const outside = await phone.page.evaluate(() =>
      [...document.querySelectorAll(".wa-rev")].flatMap((card) => {
        const box = card.getBoundingClientRect();
        return [...card.querySelectorAll("*")].filter((e) => e.getBoundingClientRect().right > box.right + 0.5).map((e) => e.className || e.tagName);
      }),
    );
    check(!outside.length, `reveal with the longest names and credits, ${phone.name} at ${w}x${h}: nothing sticks out of its card (${outside.slice(0, 3).join(", ")})`);
    await phone.page.evaluate(() => document.querySelector(".wa-rev")?.scrollIntoView({ block: "start" }));
    await wait(100);
    await still(phone, `reveal-worst-case-${w}x${h}`, `The reveal at ${w}x${h} with the deck's longest names and credits.`);
  }
  await phone.page.evaluate(() => window.__worst?.disconnect());
}

/** One phone at every size, then the big screen at both of its sizes, for one phase. */
/**
 * Sets a page's size and waits until the page has laid itself out for it: the page reports the
 * new size, then two frames pass. The big screen sets its own height in the frame after a resize
 * (who-am-i.js, `fit`), so a fixed wait measured the old layout when frames came late (a gate at
 * load: "1077 in 720", the 1920x1080 layout measured at 1280x720).
 */
async function resize(p, width, height) {
  await p.page.setViewportSize({ width, height });
  await p.page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height], { timeout: 10000 });
  await p.page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

async function sizes(phone, phase) {
  for (const [w, h] of [[320, 568], [375, 667], [844, 390], [1280, 720], [390, 844]]) {
    await resize(phone, w, h);
    await fits(phone, `${phase}, ${phone.name} at ${w}x${h}`, { screen: false });
    if (w !== 390) await still(phone, `${phase}-${phone.name.toLowerCase()}-${w}x${h}`, `${phase}: ${phone.name}'s phone at ${w}x${h}.`);
  }
  if (!tv) return;
  for (const [w, h] of [[1920, 1080], [1280, 720]]) {
    await resize(tv, w, h);
    await fits(tv, `${phase}, big screen ${w}x${h}`);
    if (w === 1920) await still(tv, `${phase}-screen-${w}x${h}`, `${phase} on a ${w}x${h} big screen.`);
  }
}

const phaseOf = (p) => p.page.evaluate(() => document.querySelector(".wa")?.dataset.phase ?? null).catch(() => null);
async function allAt(phase, list = all(), timeout = 20000) {
  await Promise.all(list.map((p) => p.page.waitForFunction((ph) => document.querySelector(".wa")?.dataset.phase === ph, phase, { timeout })));
}

/** Clicks the game's button whose text is exactly `text` on page `p`, once it is enabled. */
async function tap(p, text) {
  const exact = typeof text === "string" ? new RegExp(`^${escapeRe(text)}$`) : text;
  const b = p.page.locator(".wa button").filter({ hasText: exact });
  await b.first().waitFor({ state: "visible", timeout: 15000 });
  await p.page.waitForFunction((src) => [...document.querySelectorAll(".wa button")].some((b) => new RegExp(src).test(b.textContent) && !b.disabled), exact.source, { timeout: 15000 });
  const before = p.views.length;
  await b.first().click();
  await p.page.waitForFunction(() => !document.querySelector(".wa-busy"), null, { timeout: 10000 }).catch(() => {});
  // Every page has heard what the tap changed.
  for (let i = 0; i < 30 && p.views.length === before; i++) await wait(50);
  await wait(250);
}

// ------------------------------------------------------------------ playing

/** The guesser's and the judge's pages in the turn now. */
function turnPages() {
  const [a, b] = inMatch();
  const t = a.view.turn;
  return t.seat === a.view.you.seat ? [a, b] : [b, a];
}

async function ask(g, text) {
  await g.page.fill("#wa-ask-input", text);
  await tap(g, "Send");
}

async function pickWhoAmI(host, choices = []) {
  await host.page.locator(".game button.game-row", { hasText: "Who Am I?" }).click();
  await allAt("setup", all(), 15000);
  matchNo += 1;
  for (const [group, value] of choices) {
    await tap(host, value);
    await host.page.waitForFunction(([g, v]) => [...document.querySelectorAll(".wa-group")].some((el) => el.querySelector(".wa-lab")?.textContent === g && el.querySelector(".wa-opt.on")?.textContent === v), [group, value], { timeout: 5000 });
  }
}

/** Plays the turn now to a right guess, confirmed: the plain way to the end of a round. */
async function rightGuess(label) {
  const [g, j] = turnPages();
  if (g.view.turn.log.some((e) => e.kind === "question" && e.answer === null)) {
    await tap(j, "Yes");
  }
  await tap(g, "I Guessed It");
  await j.page.waitForSelector(".wa-act .wa-btn.success", { timeout: 10000 });
  await audit(`${label}: a guess waits`);
  await tap(j, "Yes, correct");
  await audit(`${label}: the guess confirmed`);
}

/** The page as the browser shows it when the phone goes to another app or locks (`document.hidden`), and back. */
async function setHidden(p, hidden) {
  await p.page.evaluate((on) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => on });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (on ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await wait(300);
}
const hide = (p) => setHidden(p, true);
const show = (p) => setHidden(p, false);

async function nextRound(p) {
  const label = await p.page.locator(".wa-act .wa-btn").first().textContent();
  await tap(p, label);
  return label;
}

async function backToTable(p) {
  await tap(p, "Back to the Table");
  await Promise.all(all().map((x) => x.page.waitForSelector(".card:not([hidden]) .card-rows li, .card:not([hidden]) .card-early", { timeout: 15000 })));
}

// ------------------------------------------------------------------ the end of a match: how to play, the card, a rematch

/** The page's own words in its open dialog, or null when none is open. */
const dialogOf = (p) =>
  p.page.evaluate(() => {
    const d = document.querySelector(".wa-dialog[open]");
    if (!d) return null;
    const r = d.getBoundingClientRect();
    return { title: d.querySelector(".wa-sheet-title")?.textContent, text: d.textContent, inside: r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5 };
  });

/** How to play: the steps, the sound switch (which mutes and unmutes), the names this phone has played; Escape closes it. */
async function howToPlay(p, label) {
  await p.page.locator(".wa-bar .wa-tools").click();
  await p.page.waitForSelector(".wa-dialog[open] .wa-steps li", { timeout: 5000 });
  for (const [w, h] of [[320, 568], [390, 844]]) {
    await resize(p, w, h);
    const d = await dialogOf(p);
    check(d?.title === "How to play" && d.inside, `How to play ${label}: open, and inside a ${w}x${h} screen`);
    await fits(p, `How to play ${label}, ${p.name} at ${w}x${h}`, { screen: false });
    await still(p, `how-to-play-${p.name.toLowerCase()}-${w}x${h}`, `How to play on ${p.name}'s phone at ${w}x${h}: the sound switch, the four steps, the names this phone has played, the pictures.`);
  }
  const d = await dialogOf(p);
  check((await p.page.locator(".wa-dialog[open] .wa-steps li").count()) === 4, `How to play ${label}: four steps`);
  const played = await p.page.locator(".wa-dialog[open] .wa-played-name").allTextContents();
  check(played.length > 0 && played.every((n) => p.ownRevealed.has(n)) && [...p.ownRevealed].every((n) => played.includes(n)), `How to play ${label}: "Names you've played" lists exactly ${p.name}'s own revealed names (${played.join(", ")})`);
  check(/Report it on GitHub/.test(d.text), `How to play ${label}: says how to report a picture`);
  // The switch: off mutes this phone's sounds (the party's own setting), on again unmutes them.
  const sw = p.page.locator(".wa-dialog[open] .wa-switch");
  check((await sw.getAttribute("aria-checked")) === "true", `How to play ${label}: sound is on to begin with`);
  await sw.click();
  const off = await p.page.evaluate(() => JSON.parse(localStorage.getItem("party-kit:sound") ?? "{}").muted);
  check((await p.page.locator(".wa-dialog[open] .wa-switch").getAttribute("aria-checked")) === "false" && off === true, `How to play ${label}: the switch turns sound and vibration off, kept as the party's own mute (${off})`);
  await p.page.locator(".wa-dialog[open] .wa-switch").click();
  check((await p.page.locator(".wa-dialog[open] .wa-switch").getAttribute("aria-checked")) === "true", `How to play ${label}: and on again`);
  await p.page.keyboard.press("Escape");
  await wait(200);
  check((await dialogOf(p)) === null && (await p.page.locator(".wa-dialog *").count()) === 0, `How to play ${label}: Escape closes it, and nothing of it stays in the page`);
}

/** Http(s) requests a page made from `mark` on (an index into its list). */
const fetchedSince = (p, mark) => p.requests.slice(mark).filter((u) => /^https?:/.test(u));

/**
 * The result card: painted on the phone, 1200x630; on Ann's phone (no share sheet for files) it
 * is saved as a file, on Bo's handed to a stand-in share sheet. Nothing is uploaded.
 */
async function shareCard(a, b) {
  await a.page.evaluate(() => Object.defineProperty(navigator, "share", { configurable: true, value: undefined }));
  await b.page.evaluate(() => {
    window.__shared = null;
    Object.defineProperty(navigator, "canShare", { configurable: true, value: (d) => Array.isArray(d?.files) && d.files.every((f) => f.type === "image/png") });
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: async (d) => {
        window.__shared = { title: d.title, text: d.text, files: d.files.map((f) => ({ name: f.name, type: f.type, size: f.size })) };
      },
    });
  });
  for (const p of [a, b]) {
    const mark = p.requests.length;
    await tap(p, "Share result");
    await p.page.waitForFunction(() => document.querySelector(".wa-dialog[open] .wa-card-preview img")?.complete, null, { timeout: 15000 });
    const size = await p.page.evaluate(() => {
      const img = document.querySelector(".wa-dialog[open] .wa-card-preview img");
      return { w: img.naturalWidth, h: img.naturalHeight, src: img.src.slice(0, 5), alt: img.alt };
    });
    check(size.w === 1200 && size.h === 630 && size.src === "blob:", `${p.name}'s result card is a 1200x630 picture made on the phone (${size.w}x${size.h}, ${size.src}, "${size.alt}")`);
    const label = await p.page.locator(".wa-dialog[open] .wa-row .wa-btn").textContent();
    if (p === a) {
      check(label === "Save image", `${p.name}'s phone cannot share files, so it offers "Save image" ("${label}")`);
      await still(p, "share-card-390x844", "The result card, made on Ann's phone; her browser cannot share files, so Save image.");
      const [download] = await Promise.all([p.page.waitForEvent("download", { timeout: 10000 }), p.page.locator(".wa-dialog[open] .wa-row .wa-btn").click()]);
      const file = `${out}/who-am-i-result.png`;
      await download.saveAs(file);
      const png = readFileSync(file);
      check(download.suggestedFilename() === "who-am-i-result.png" && png.readUInt32BE(16) === 1200 && png.readUInt32BE(20) === 630, `Save image downloads who-am-i-result.png, 1200x630 (${download.suggestedFilename()}, ${png.readUInt32BE(16)}x${png.readUInt32BE(20)})`);
      // The same card with the widest nicknames a party takes (14 letters, NAME_MAX): each fits or is
      // cut short with an ellipsis inside its box, and "vs" stays clear between them.
      const long = await p.page.evaluate(async () => {
        const address = performance.getEntriesByType("resource").find((e) => e.name.endsWith("/who-am-i/card.js"))?.name;
        const { paintResultCard } = await import(address);
        const made = await paintResultCard({ players: [{ name: "WWWWWWWWWWWWWW", score: 10 }, { name: "Maximiliana Wo", score: 9 }], pack: "Anime & Cartoons", rounds: 10 });
        const bytes = new Uint8Array(await made.blob.arrayBuffer());
        URL.revokeObjectURL(made.url);
        return Array.from(bytes);
      });
      writeFileSync(`${out}/who-am-i-result-long-names.png`, Buffer.from(long));
      check(long.length > 10_000, `the card paints the longest nicknames too (${out}/who-am-i-result-long-names.png)`);
    } else {
      check(label === "Share", `${p.name}'s phone can share files, so it offers "Share" ("${label}")`);
      await p.page.locator(".wa-dialog[open] .wa-row .wa-btn").click();
      await p.page.waitForFunction(() => window.__shared !== null, null, { timeout: 5000 }).catch(() => {});
      const shared = await p.page.evaluate(() => window.__shared);
      check(shared?.files?.length === 1 && shared.files[0].type === "image/png" && shared.files[0].name === "who-am-i-result.png" && shared.files[0].size > 10_000 && !/https?:/.test(shared.text ?? ""), `Share hands the share sheet the card as a PNG file, with no link (${JSON.stringify(shared)})`);
      await still(p, "share-card-shared-390x844", "Bo shared the card through the share sheet.");
    }
    const status = await p.page.locator(".wa-dialog[open] [role=status]").textContent();
    check(/Saved|Shared/.test(status), `${p.name}'s card says what happened ("${status}")`);
    check(fetchedSince(p, mark).length === 0, `nothing was fetched or uploaded for ${p.name}'s card (${fetchedSince(p, mark).join(", ")})`);
    await p.page.keyboard.press("Escape");
    await wait(200);
  }
}

/** The cues each phone played: the moments of a match, as names. */
const cuesOf = (p) => p.page.evaluate(() => window.__cues.map((c) => c.cue));

/**
 * The rematch vote: Bo taps Rematch, Ann sees it and accepts; the match is scored and both are at
 * the Table; Ann picks Who Am I? and it begins at once with the same choices, the loser first and
 * none of match 1's names. Then Ann ends it from the Table.
 */
async function rematch(a, b) {
  const loser = a.view.rematch.first;
  const before = new Set([...dealt.entries()].filter(([k]) => k.startsWith(`${matchNo}:`)).flatMap(([, r]) => Object.values(r)));
  const options = { ...a.view.options };
  await tap(b, "Rematch");
  await a.page.waitForSelector(".wa-banner", { timeout: 10000 });
  const banner = await a.page.locator(".wa-banner").textContent();
  check(banner === `${b.name} wants a rematch.`, `${a.name} sees the vote: "${banner}"`);
  const waiting = await b.page.locator(".wa-act .wa-btn.lg").textContent();
  check(waiting === `Waiting for ${a.name}...` && (await b.page.locator(".wa-act .wa-btn.lg").isDisabled()), `${b.name} waits: "${waiting}"`);
  await still(a, "rematch-asked-390x844", `${b.name} asked for a rematch: ${a.name} can accept it.`);
  await still(b, "rematch-waiting-390x844", `${b.name} waits for ${a.name}.`);
  await audit("a rematch asked");
  await tap(a, "Accept rematch");
  await Promise.all([a, b].map((x) => x.page.waitForSelector(".card:not([hidden]) .card-rows li", { timeout: 15000 })));
  const title = await b.page.locator(".card-head h3").textContent();
  check(/^Who Am I\?: (Ann|Bo) won$/.test(title), `the rematch vote ends the match, scored: "${title}"`);
  await still(b, "back-at-table-390x844", "Both voted for a rematch: back at the Table with the card.");
  await audit("back at the Table after match 1");
  for (const x of [a, b]) await x.page.click(".card-done").catch(() => {});
  // Ann picks it again: it begins at once.
  await a.page.locator(".game button.game-row", { hasText: "Who Am I?" }).click();
  matchNo += 1;
  await allAt("playing", [a, b], 20000);
  await wait(400);
  check(a.view.round === 1 && JSON.stringify(a.view.options) === JSON.stringify(options), `the rematch begins at once with the same choices (${JSON.stringify(a.view.options)})`);
  check(a.view.turn.seat === loser, `the loser guesses first (seat ${loser})`);
  const now = Object.values(dealt.get(`${matchNo}:1`) ?? {});
  check(now.length === 2 && now.every((n) => !before.has(n)), `the rematch deals none of the last match's names (${now.join(", ")})`);
  const toast = await a.page.locator(".wa-toast").textContent();
  check(/Rematch/.test(toast), `the page says it is a rematch ("${toast}")`);
  await still(a, "rematch-begins-390x844", "The rematch begins at once: the same choices, new names, the loser guesses first.");
  await audit("the rematch begins");
  // Clear history, on Bo's phone: the first tap asks, the second forgets every name.
  await b.page.locator(".wa-bar .wa-tools").click();
  const clear = b.page.locator(".wa-dialog[open] .wa-btn", { hasText: /Clear history|Tap again/ });
  await clear.click();
  check((await clear.textContent()) === "Tap again to forget every name", "Clear history asks for a second tap");
  await clear.click();
  const left = await b.page.evaluate(() => JSON.parse(localStorage.getItem("who-am-i:history") ?? '{"rounds":[]}').rounds.length);
  const empty = await b.page.locator(".wa-dialog[open] .wa-sheet-part .wa-note").first().textContent();
  check(left === 0 && /None yet/.test(empty), `Clear history forgets every name on the phone (${left} left; "${empty}")`);
  b.ownRevealed = new Set();
  await b.page.keyboard.press("Escape");
  await audit("Bo cleared his history");
  // Ann ends it from the Table's bar: no points.
  await a.page.locator(".stop").click();
  await a.page.locator(".confirm button.button:not(.quiet)", { hasText: "End the game" }).click();
  await Promise.all([a, b].map((x) => x.page.waitForSelector(".card:not([hidden]) .card-early, .card:not([hidden]) .card-rows", { timeout: 15000 })));
  await audit("the rematch ended from the Table");
  for (const x of [a, b]) await x.page.click(".card-done").catch(() => {});
}

// ================================================================== the run

try {
  const { p: ann, pin } = await startParty("Ann");
  await ann.page.click(".rooms-btn");
  await ann.page.waitForSelector(".mode-choice:visible");
  await ann.page.click(".mode-choice");
  await atTable(ann);
  const bo = await joinParty("Bo", pin);
  check(true, `Ann and Bo are at the Table (${pin})`);
  const entry = await bo.page.locator(".game", { hasText: "Who Am I?" }).textContent();
  check(!/Coming soon/.test(entry), `Who Am I? is on the Table's list as playable: "${entry.trim()}"`);
  await still(bo, "table-list-390x844", "The Table's list on Bo's phone: Who Am I? playable for two.");

  // ---------------------------------------------------------------- match 1: two players alone
  if (only.has(1)) {
    await pickWhoAmI(ann, [["Match", "First to 3"]]);
    await still(ann, "setup-host-390x844", "Setup, the host's phone: category, level, mode, turns, questions, match, timer, hints; Start the game.");
    await still(bo, "setup-player-390x844", "Setup, the other player's phone: who plays and the host's choices as they stand.");
    await fits(ann, "setup, host");
    await fits(bo, "setup, player");
    await audit("setup");
    await tap(ann, "Start the game");
    await allAt("playing");
    await wait(400);
    await audit("round 1 begins");
    let [g, j] = turnPages();
    await sameRole(g, "guesser, a fresh turn", "round 1");
    await sameRole(j, "judge, a fresh turn", "round 1");
    await still(g, "turn-guesser-390x844", `Round 1, ${g.name} guesses: the other player's name small at the top, "Your name: hidden", suggested questions, a box, Hint, Pass and I Guessed It.`);
    await still(j, "turn-judge-390x844", `Round 1, ${j.name} answers: the headband card with the name to answer as, its picture and credit.`);
    await fits(g, "turn, guesser");
    await fits(j, "turn, judge");
    // A typed question with markup in it shows as text; the judge answers it.
    const markup = `<b>Am I</b> "real" & <img src=x onerror=alert(1)>?`;
    await ask(g, markup);
    await j.page.waitForSelector(".wa-answer", { timeout: 10000 });
    await audit("a question waits");
    const shown = await j.page.locator(".wa-question").textContent();
    check(shown === markup, `a question with markup shows as plain text on the judge's phone ("${shown}")`);
    await still(j, "answer-390x844", `${j.name} is asked: the question big, Yes, No, Sort of, Don't know.`);
    await still(g, "waiting-390x844", `${g.name} waits for the answer.`);
    await tap(j, "Sort of");
    await audit("answered sort of");
    // A hint, then a wrong guess: the move ends (trade turns).
    await tap(g, /^Hint \d$/);
    await audit("a hint");
    check((await g.page.locator(".wa-hint").count()) === 1 && (await j.page.locator(".wa-hint").count()) === 1, "the hint is in the log on both phones");
    await tap(g, "I Guessed It");
    await j.page.waitForSelector(".wa-act .wa-btn.success", { timeout: 10000 });
    await still(j, "confirm-judge-390x844", `${j.name} judges the guess: "Did they say ...?" Not quite or Yes, correct.`);
    await still(g, "confirm-guesser-390x844", `${g.name} waits for the guess to be confirmed, the timer paused.`);
    await audit("a guess waits");
    await tap(j, "Not quite");
    await audit("a wrong guess");
    [g, j] = turnPages();
    check(g !== turnPages()[1] && g.view.turn.log.length === 0, `a wrong guess ends the move: ${g.name} moves now`);
    // The other player asks with a suggested question, gets No, and passes.
    await g.page.locator(".wa-sq").first().click();
    await j.page.waitForSelector(".wa-answer", { timeout: 10000 });
    await tap(j, "No");
    await tap(g, "Pass");
    await audit("a pass");
    [g, j] = turnPages();
    // Bo reloads in the middle of a turn: he lands on the same screen, still without his own name.
    const before = await shapeOf(bo);
    await bo.page.reload();
    await bo.page.waitForSelector(".wa[data-phase=playing]", { timeout: 20000 });
    await wait(600);
    const after = await shapeOf(bo);
    check(before.tags.join("\n") === after.tags.join("\n"), `Bo reloaded mid-turn and is back on the same screen (${before.tags.length} and ${after.tags.length} elements)`);
    await audit("after Bo's reload");
    await rightGuess("round 1");
    await allAt("reveal");
    await audit("reveal r1");
    await still(bo, "reveal-390x844", "The big reveal: both names with their pictures, each result, hints and questions, the scores.");
    await fits(bo, "reveal, Bo");
    // Reduced motion: the reveal's cards and the log's newest entry do not move.
    await bo.page.emulateMedia({ reducedMotion: "reduce" });
    const moving = await bo.page.evaluate(() => [...document.querySelectorAll(".wa *")].filter((e) => parseFloat(getComputedStyle(e).animationDuration) > 0.001 || parseFloat(getComputedStyle(e).transitionDuration) > 0.001).length);
    check(moving === 0, `with reduced motion nothing in the game animates (${moving} elements do)`);
    await bo.page.emulateMedia({ reducedMotion: null });
    await nextRound(bo);
    await allAt("playing");
    await wait(400);
    [g, j] = turnPages();
    await audit("round 2 begins");
    await sameRole(g, "guesser, a fresh turn", "round 2");
    await sameRole(j, "judge, a fresh turn", "round 2");
    // The self-confirm path: the judge's phone drops while the guess waits.
    await tap(g, "I Guessed It");
    await j.page.waitForSelector(".wa-act .wa-btn.success", { timeout: 10000 });
    await j.context.setOffline(true);
    await g.page.waitForFunction(() => /confirm it yourself in/.test(document.querySelector(".wa-act")?.textContent ?? ""), null, { timeout: 30000 });
    await still(g, "self-confirm-wait-390x844", `${j.name}'s phone dropped while ${g.name}'s guess waits: the time until ${g.name} may confirm it herself.`);
    await audit("the judge's phone dropped");
    await g.page.waitForFunction(() => [...document.querySelectorAll(".wa button")].some((b) => b.textContent === "Confirm it myself"), null, { timeout: 45000 });
    await still(g, "self-confirm-390x844", `${j.name}'s phone has been away 30 s: ${g.name} confirms her own guess.`);
    await fits(g, "self-confirm");
    await tap(g, "Confirm it myself");
    await j.context.setOffline(false);
    await j.page.waitForFunction(() => !/Reconnecting/.test(document.querySelector(".status")?.textContent ?? ""), null, { timeout: 30000 });
    await allAt("reveal", inMatch(), 30000);
    check(g.view.notes.some((n) => n.k === "self_confirmed"), "the rules noted the guess as self-confirmed");
    await audit("after the self-confirmed guess and the reconnect");
    // On to the end: right guesses until the match is decided.
    for (let i = 0; i < 8 && !inMatch()[0].view.reveal?.matchOver; i++) {
      await nextRound(inMatch()[i % 2]);
      await allAt("playing", inMatch());
      await wait(300);
      await audit(`round ${inMatch()[0].view.round} begins`);
      [g, j] = turnPages();
      await sameRole(g, "guesser, a fresh turn", `round ${g.view.round}`);
      await sameRole(j, "judge, a fresh turn", `round ${g.view.round}`);
      await rightGuess(`round ${g.view.round}`);
      await allAt("reveal", inMatch());
      await audit(`reveal r${inMatch()[0].view.round}`);
    }
    check(inMatch()[0].view.reveal?.matchOver === true, "the match is decided at first to 3");
    await wait(600);
    check(await ann.page.locator(".stage-head .stop").isHidden(), "on the reveal that decided the match the Table's own End the game is hidden");
    await still(ann, "final-390x844", "The match is decided: who won, both last names, the final scores, Rematch, Change settings, Share result, Back to the Table.");
    for (const [w, h] of [[320, 568], [375, 667], [568, 320], [844, 390]]) {
      await resize(ann, w, h);
      await fits(ann, `final, Ann at ${w}x${h}`, { screen: false });
      // Change settings and Share result side by side are the same height, whatever their words take.
      const pair = await ann.page.evaluate(() => [...document.querySelectorAll(".wa-act .wa-row.two .wa-btn")].map((b) => Math.round(b.getBoundingClientRect().height)));
      check(pair.length === 2 && pair[0] === pair[1], `final, Ann at ${w}x${h}: Change settings and Share result are the same height (${pair.join(" and ")})`);
      // The two score boxes lay out alike: the same height, each label on one line.
      const boxes = await ann.page.evaluate(() =>
        [...document.querySelectorAll(".wa-board-row")].map((b) => {
          const label = b.querySelector(".wa-board-words > span");
          const line = parseFloat(getComputedStyle(label).lineHeight) || 17;
          return { h: Math.round(b.getBoundingClientRect().height), lines: Math.round(label.getBoundingClientRect().height / line), text: label.textContent };
        }),
      );
      check(boxes.length === 2 && boxes[0].h === boxes[1].h && boxes.every((b) => b.lines <= 1), `final, Ann at ${w}x${h}: the two score boxes lay out alike (${JSON.stringify(boxes)})`);
      // The reveal is never under the buttons for good: every card can be scrolled into view clear of them.
      const covered = await ann.page.evaluate(() => {
        const act = document.querySelector(".wa-act");
        // Buttons that follow the cards (not kept over the page) never cover them.
        if (getComputedStyle(act).position === "static") return 0;
        return [...document.querySelectorAll(".wa-rev")].filter((card) => {
          card.scrollIntoView({ block: "start" });
          const c = card.getBoundingClientRect();
          const a = act.getBoundingClientRect();
          // Kept over the page, the buttons leave the space above them: a card must fit there whole.
          return c.height > a.top + 1;
        }).length;
      });
      check(covered === 0, `final, Ann at ${w}x${h}: each reveal card scrolls into view with no button over it (${covered} covered)`);
      await ann.page.evaluate(() => scrollTo(0, 0));
      await wait(100);
      await still(ann, `final-${w}x${h}`, `The decided match at ${w}x${h}, from the top.`);
      await ann.page.evaluate(() => document.querySelector(".wa-act").scrollIntoView({ block: "end" }));
      await wait(100);
      await still(ann, `final-buttons-${w}x${h}`, `The decided match at ${w}x${h}, scrolled to its buttons.`);
    }
    await ann.page.evaluate(() => scrollTo(0, 0));
    await ann.page.setViewportSize({ width: 390, height: 844 });
    // Every picture on the reveal has its own report link, to a new issue naming the card.
    const reports = await ann.page.evaluate(() => [...document.querySelectorAll(".wa-rev")].map((c) => ({ pic: !!c.querySelector(".wa-pic img"), href: c.querySelector(".wa-report")?.href ?? null, name: c.querySelector(".wa-name")?.textContent })));
    check(
      reports.every((r) => (r.pic ? r.href?.startsWith("https://github.com/n8watkins/n8-games/issues/new?") && new URL(r.href).searchParams.get("title") === `Picture: ${r.name}` : r.href === null)),
      `each picture on the reveal has a report link to a new n8-games issue titled with its name (${reports.map((r) => r.href ?? "none").join(" | ")})`,
    );
    // The cues: each phone heard its turns, questions and guesses for it, the right guesses, and how the match ended for it.
    for (const p of [ann, bo]) {
      const heard = await cuesOf(p);
      const won = p.view.players.find((x) => x.seat === p.view.you.seat).score === Math.max(...p.view.players.map((x) => x.score));
      check(heard.includes("attention") && heard.includes("success") && heard.at(-1) === (won ? "victory" : "defeat"), `${p.name}'s phone marked the match's moments (${heard.join(", ")})`);
    }
    await howToPlay(bo, "at the end of match 1");
    await shareCard(ann, bo);
    await rematch(ann, bo);
  }

  // ---------------------------------------------------------------- match 2: five rounds, watchers and the big screen
  if (only.has(2)) {
    tv = await openScreen(pin);
    await pickWhoAmI(ann, [["Turns", "Keep going"], ["Match", "5 rounds"], ["Timer", "60 s"]]);
    await still(tv, "setup-screen-1280x720", "Setup on the big screen.");
    await fits(tv, "setup, big screen");
    await sizes(bo, "setup");
    await tap(ann, "Start the game");
    await allAt("playing");
    await wait(400);
    await audit("match 2 begins");
    // Cy and Di arrive mid-match: they watch, with neither name.
    const cy = await joinParty("Cy", pin);
    const di = await joinParty("Di", pin);
    await Promise.all([cy, di].map((p) => p.page.waitForSelector(".wa[data-role=watcher]", { timeout: 20000 })));
    await audit("Cy and Di joined");
    check(!(await cy.page.locator(".wa-opp").count()) && !(await cy.page.locator(".wa-self").count()), "a late joiner sees no name card and no own-name line");
    await still(cy, "watcher-390x844", "Cy joined mid-match: she watches whose turn it is, the questions and answers, the scores; no name.");
    let [g, j] = turnPages();
    await still(tv, "turn-screen-1280x720", "A turn on the big screen: whose turn, the log, the scores and the timer; no name.");
    await sizes(j, "turn");
    await sizes(g, "turn-guesser");
    // Keep going: questions typed and counted out loud, by either player.
    await ask(g, "Am I a real person?");
    await j.page.waitForSelector(".wa-answer", { timeout: 10000 });
    await tap(j, "Don't know");
    await tap(j, "+1");
    await audit("a question counted by the judge");
    check(g.view.turn.questionCount === 2, `the counter: one typed and one counted out loud (${g.view.turn.questionCount})`);
    await still(tv, "log-screen-1280x720", "The big screen with a question, its answer and a counted one.");
    // The guesser gives up this turn; the other player then guesses right.
    await tap(g, "Give up");
    await audit("a give-up");
    [g, j] = turnPages();
    await sameRole(g, "keep going, guesser after a give-up", "round 1");
    await rightGuess("match 2 round 1");
    await allAt("reveal");
    await audit("match 2 reveal r1");
    await still(tv, "reveal-screen-1280x720", "The reveal on the big screen.");
    await sizes(bo, "reveal");
    await worstReveal(bo);
    await bo.page.setViewportSize({ width: 390, height: 844 });
    await still(cy, "reveal-watcher-390x844", "The reveal on a watcher's phone: the players go on.");
    for (let round = 2; round <= 5; round++) {
      await nextRound(inMatch()[round % 2]);
      await allAt("playing", inMatch());
      await wait(300);
      await audit(`match 2 round ${round} begins`);
      // Both players have a turn each round when they keep going.
      for (let turn = 0; turn < 2 && inMatch()[0].view.phase === "playing"; turn++) {
        [g, j] = turnPages();
        if (turn === 0 && round === 3) await sameRole(g, "keep going, guesser at the start", `round ${round}`);
        if (turn === 0 && round === 5) await sameRole(g, "keep going, guesser at the start", `round ${round}`);
        if (round === 4 && turn === 0) {
          await tap(g, /^Hint \d$/);
          await tap(g, "Give up");
          await audit(`round ${round}: a hint, then a give-up`);
        } else await rightGuess(`match 2 round ${round}`);
        await wait(300);
      }
      await allAt("reveal", inMatch());
      await audit(`match 2 reveal r${round}`);
    }
    check(inMatch()[0].view.reveal?.matchOver === true, "five rounds decide the match");
    await wait(500);
    await sizes(ann, "final");
    await still(tv, "final-screen-1280x720", "The decided match on the big screen.");
    await audit("match 2 decided");
    // Only the two players get Share result and the rematch; a watcher and the big screen do not, and stay quiet.
    for (const p of [cy, di, tv]) {
      const buttons = await p.page.locator(".wa button").allTextContents();
      check(!buttons.some((t) => /Share result|Rematch|Change settings/.test(t)), `${p.name} at the end of match 2 has no Share result or Rematch (${buttons.join(", ") || "no buttons"})`);
      check((await cuesOf(p)).length === 0, `${p.name}'s page played no cue`);
    }
    for (const p of [ann, bo]) check((await p.page.locator(".wa button", { hasText: "Share result" }).count()) === 1, `${p.name} has Share result at the end of match 2`);
    await still(cy, "final-watcher-390x844", "The decided match on a watcher's phone: no Share result, no Rematch.");
    await backToTable(bo);
    await audit("back at the Table after match 2");
    for (const p of all()) await p.page.click(".card-done").catch(() => {});
    await leaveParty(cy);
    await leaveParty(di);
  }

  // ---------------------------------------------------------------- match 4: a page hidden, the away timer
  if (only.has(4)) {
    if (!tv) tv = await openScreen(pin);
    // The away clock's grace: two minutes, or a test server's shorter one (PARTY_TEST_AWAY_GRACE_MS,
    // 20 s in wrangler.jsonc's local environment), as the server says in its config.
    const AWAY_MS = (await (await fetch(`${base}/api/party/config`)).json()).testAwayGraceMs ?? 120_000;
    check(AWAY_MS >= 15_000, `the away clock's grace is long enough to look at (${AWAY_MS} ms)`);
    // No timer and keep-going turns: the guesser's own turn lasts longer than the grace.
    await pickWhoAmI(ann, [["Turns", "Keep going"], ["Timer", "No timer"]]);
    await tap(ann, "Start the game");
    await allAt("playing");
    await wait(400);
    let [g, w] = turnPages();
    const note = (p) =>
      p.page.evaluate(() => {
        const el = document.querySelector(".stage .away-note");
        if (!el || el.hidden) return null;
        const r = el.getBoundingClientRect();
        return { kind: el.classList.contains("back") ? "back" : "away", who: el.querySelector(".away-who")?.textContent ?? "", left: el.querySelector(".away-left")?.textContent ?? "", inside: r.left >= 0 && r.right <= innerWidth + 0.5 && document.documentElement.scrollWidth <= innerWidth };
      });
    const secondsIn = (text) => {
      const m = /(\d+):(\d\d)/.exec(text ?? "");
      return m ? Number(m[1]) * 60 + Number(m[2]) : null;
    };
    const waitNote = (p, test, what, timeout = 10000) =>
      p.page
        .waitForFunction(test, null, { timeout })
        .then(() => true)
        .catch(() => check(false, what));

    // The player waiting hides their page (a text message): "away", but no clock, no time, nothing lost.
    await hide(w);
    await waitNote(g, () => /is away$/.test(document.querySelector(".stage .away-note:not([hidden]) .away-who")?.textContent ?? ""), `${w.name} hidden while waiting: ${g.name}'s stage says so`);
    await wait(5000);
    for (const p of [g, tv]) {
      const n = await note(p);
      check(n?.who === `${w.name} is away` && n.left === "", `${w.name} hidden while waiting: ${p.name} reads "${n?.who}" with no time ("${n?.left}")`);
    }
    await show(w);
    const counting = () => /back within \d:\d\d or the match ends/.test(document.querySelector(".stage .away-note:not([hidden]) .away-left")?.textContent ?? "");
    const quiet = () => document.querySelector(".stage .away-note:not([hidden])") === null;
    /** Whether a page shows no away note within `ms` (an event: a busy machine can take seconds to pass the word on). */
    const quietWithin = (p, ms = 15_000) => p.page.waitForFunction(quiet, null, { timeout: ms }).then(() => true, () => false);
    // (Waited for, not looked at after a fixed 0.8 s: on a busy machine Bo's word that he is back took longer to reach Ann's page.)
    check((await quietWithin(w)) && (await note(w)) === null, `${w.name}, shown again after waiting: nothing to tell (no time was used)`);
    check(await quietWithin(g), `${w.name} is back: ${g.name}'s note is gone`);

    // The room's own word on the guesser's away clock, from its view (the local server's debug
    // door): `awayIn` while it runs (ms left before the forfeit), `awaySpare` while it winds back
    // up after (ms of the grace left). The timing below is judged on these, not on this machine's
    // clock, which only brackets when each hide and show happened.
    const code = await ann.page.evaluate(() => JSON.parse(sessionStorage.getItem("party-kit:session:/api/lobby")).code);
    const gSeat = await g.page.evaluate(() => JSON.parse(sessionStorage.getItem("party-kit:session:/api/lobby")).seat);
    const clockOf = async () => {
      const member = (await (await fetch(`${base}/api/lobby/debug/${code}`)).json()).room?.view?.members?.[gSeat];
      return { awayIn: member?.awayIn ?? null, awaySpare: member?.awaySpare ?? null };
    };
    /** Waits until the room has wound the guesser's clock all the way back up (it says nothing of it any more) and every note is gone. */
    const rested = async () => {
      for (const until = Date.now() + AWAY_MS + 30_000; Date.now() < until; await wait(200)) {
        const c = await clockOf();
        if (c.awayIn === null && c.awaySpare === null) break;
      }
      for (const p of [g, w, tv]) await waitNote(p, quiet, `${p.name}'s away note is gone once ${g.name} is back`, BACK_NOTE_MS + 15_000);
    };

    // A phone that cannot keep its screen awake (low-power mode: its wake lock is refused) is
    // never charged for its page being hidden, even on its own turn; only a dropped phone counts.
    await g.page.evaluate(() => {
      window.__wake.refuse = true;
      // The browser lets the lock go while the page shows: the page asks again, is refused, and says so.
      for (const l of window.__wake.locks) void l.release();
    });
    await wait(500);
    await hide(g);
    await waitNote(w, () => /is away$/.test(document.querySelector(".stage .away-note:not([hidden]) .away-who")?.textContent ?? ""), `${g.name}, who cannot keep awake, hidden on their turn: ${w.name}'s stage says so`);
    await wait(Math.min(5000, AWAY_MS / 3));
    for (const p of [w, tv]) {
      const n = await note(p);
      check(n?.who === `${g.name} is away` && n.left === "", `${g.name} cannot keep awake and is hidden on their turn: ${p.name} reads "${n?.who}" with no time ("${n?.left}")`);
    }
    // Its connection drops (the phone suspends it): now the clock runs, with a dropped phone's full grace.
    await g.context.setOffline(true);
    await g.page.evaluate(() => dispatchEvent(new Event("offline")));
    await waitNote(w, counting, `${g.name}'s phone dropped on their turn: ${w.name}'s stage counts down`);
    check(secondsIn((await note(w))?.left) > AWAY_MS / 1000 || AWAY_MS >= 120_000, `a dropped phone's grace is never the test server's shorter one ("${(await note(w))?.left}")`);
    // Back: the connection returns, the page is shown, and it holds its lock again.
    await g.context.setOffline(false);
    await g.page.evaluate(() => {
      window.__wake.refuse = false;
    });
    await show(g);
    await waitNote(w, quiet, `${g.name} is back after the drop: ${w.name}'s countdown is gone`, 15000);
    await rested();

    // The stills: the guesser hides on their own turn and everyone counts down. Taken a few at a
    // time, each in a hide of its own with the grace wound all the way back up between them, so
    // nothing slow sits in the timed part below and no screenshot can use up the grace. (In one
    // hide they had to be taken within 18 s by this machine's clock.)
    const awayFor = async (what, act) => {
      await hide(g);
      await waitNote(w, counting, `${g.name} hidden on their turn: ${w.name}'s stage counts down (${what})`);
      await act();
      const { awayIn } = await clockOf();
      check(awayIn > 0 && (await note(w))?.left, `${what}: taken while the room still counts the grace down (${awayIn} ms of ${AWAY_MS} left)`);
      await show(g);
    };
    await awayFor("the stills at 390x844 and 1280x720", async () => {
      await still(w, "away-countdown-390x844", `${g.name} hid the page on their own turn: ${w.name}'s phone counts down to the forfeit.`);
      await still(tv, "away-countdown-screen-1280x720", `${g.name} hid the page on their own turn: the big screen counts down too.`);
    });
    await rested();
    for (const [width, height] of [[320, 568], [844, 390]]) {
      await awayFor(`the still at ${width}x${height}`, async () => {
        await resize(w, width, height);
        const n = await note(w);
        check(!!n?.inside, `the away note fits a ${width}x${height} phone with no sideways scroll`);
        await still(w, `away-countdown-${width}x${height}`, `The away note on a ${width}x${height} phone.`);
        await w.page.setViewportSize({ width: 390, height: 844 });
      });
      await rested();
    }
    await awayFor("the still at 1920x1080", async () => {
      await resize(tv, 1920, 1080);
      check(!!(await note(tv))?.inside, "the away note fits a 1920x1080 big screen");
      await still(tv, "away-countdown-screen-1920x1080", "The away note on a 1920x1080 big screen.");
      await tv.page.setViewportSize({ width: 1280, height: 720 });
    });
    await waitNote(g, () => document.querySelector(".stage .away-note.back:not([hidden])") !== null, `${g.name}, back after the stills: the stage says how much is left`);
    await still(g, "away-back-390x844", `${g.name} came back: how much of the grace is left, and that it comes back while the page is shown.`);
    await rested();

    // Timed, with nothing slow in it: the guesser hides on their own turn, everyone counts down
    // from the whole grace, and at 60% of it they come back and are told how much is left. This
    // machine's clock only brackets when the room had each hide and show: from before the page
    // was hidden to when another page showed the countdown, and from before it was shown to when
    // it showed it was back. What the pages say is checked against those brackets and the room's
    // own word.
    const hidAt = Date.now();
    await hide(g);
    await waitNote(w, counting, `${g.name} hidden on their turn again: ${w.name}'s stage counts down`);
    const countingAt = Date.now();
    const first = await note(w);
    const graceS = Math.ceil(AWAY_MS / 1000);
    // From the whole grace, less at most the time since the page was hidden (and a second of rounding).
    const sinceHide = Math.ceil((Date.now() - hidAt) / 1000);
    check(first?.who === `${g.name} is away` && secondsIn(first.left) <= graceS && secondsIn(first.left) >= graceS - sinceHide - 1, `${w.name} reads "${first?.who}" / "${first?.left}" (from ${graceS} s, ${sinceHide} s after the hide)`);
    const firstTv = await note(tv);
    check(firstTv?.who === `${g.name} is away` && /back within/.test(firstTv.left), `the big screen reads "${firstTv?.who}" / "${firstTv?.left}"`);
    // Waited for, not looked at after a fixed 2 s.
    const ticked = await w.page
      .waitForFunction((was) => {
        const m = /(\d+):(\d\d)/.exec(document.querySelector(".stage .away-note:not([hidden]) .away-left")?.textContent ?? "");
        return !!m && Number(m[1]) * 60 + Number(m[2]) <= was - 1;
      }, secondsIn(first?.left), { timeout: 10_000 })
      .then(() => true, () => false);
    const later = await note(w);
    check(ticked, `the countdown runs on ${w.name}'s phone (${first?.left} -> ${later?.left})`);
    // Back at 60% of the grace, or at once where a busy machine got here later than that.
    await wait(Math.max(0, hidAt + AWAY_MS * 0.6 - Date.now()));
    const { awayIn: leftAtShow } = await clockOf();
    check(leftAtShow > 2000, `the timed part comes back while the room still counts the grace down (${leftAtShow} ms of ${AWAY_MS} left)`);
    const shownAt = Date.now();
    await show(g);
    await waitNote(g, () => document.querySelector(".stage .away-note.back:not([hidden])") !== null, `${g.name}, back: the stage says how close it was`);
    const backAt = Date.now();
    const back = await note(g);
    const spare = secondsIn(/with (\d+:\d\d) to spare/.exec(back?.who ?? "")?.[1]);
    // The room took (show - hide) of the grace: at least from the countdown being seen to the
    // show, at most from before the hide to the back note being seen.
    const [usedLeast, usedMost] = [shownAt - countingAt, backAt - hidAt];
    const [spareLeast, spareMost] = [(AWAY_MS - usedMost) / 1000 - 1, (AWAY_MS - usedLeast) / 1000 + 1];
    check(back?.kind === "back" && spare !== null && spare >= spareLeast && spare <= spareMost && back.left.includes(`for ${clockText(spare * 1000)} more, you forfeit`), `${g.name} reads "${back?.who}" / "${back?.left}" (${Math.ceil(spareLeast)} to ${Math.floor(spareMost)} s to spare by when it was hidden and shown)`);
    check(await quietWithin(w), `${g.name} is back: ${w.name}'s countdown is gone`);
    check(await quietWithin(g, BACK_NOTE_MS + 15_000), `${g.name}'s own note goes after a few seconds`);

    // Hidden again for good: the guesser forfeits when what is left of the grace runs out (it wound
    // back up while the page was shown), and the other player wins. What was left is the room's
    // own word as the hide reached it (`awayIn`), checked against what the brackets allow; the card
    // then comes no sooner than that runs out, and not long after (how late a page shows it is the
    // machine's doing).
    const hidAgainAt = Date.now();
    await hide(g);
    let leftAgain = null;
    let readFrom = hidAgainAt;
    let readTo = hidAgainAt;
    for (const until = Date.now() + 15_000; leftAgain === null && Date.now() < until; ) {
      readFrom = Date.now();
      leftAgain = (await clockOf()).awayIn;
      readTo = Date.now();
      if (leftAgain === null) await wait(50);
    }
    // Wound back up for as long as the page was shown: at least from the back note to this hide,
    // at most from before the show to the room's word on this hide.
    const [rewoundLeast, rewoundMost] = [hidAgainAt - backAt, readTo - shownAt];
    const [stillUsedLeast, stillUsedMost] = [Math.max(0, usedLeast - rewoundMost), Math.max(0, usedMost - rewoundLeast)];
    const [leftLeast, leftMost] = [AWAY_MS - stillUsedMost - (readTo - hidAgainAt) - 1000, AWAY_MS - stillUsedLeast + 1000];
    check(leftAgain !== null && leftAgain >= leftLeast && leftAgain <= leftMost, `hidden again, the room gives ${g.name} what was left of the grace once it wound back up (${leftAgain} ms; by when it was hidden and shown, ${Math.round(leftLeast)} to ${Math.round(leftMost)})`);
    await waitNote(w, () => document.querySelector(".card:not([hidden]) .card-early") !== null, `${g.name} hidden for the whole grace: ${w.name} gets the card`, AWAY_MS + 30000);
    const cardAt = Date.now();
    const [dueFrom, dueTo] = [readFrom + (leftAgain ?? 0), readTo + (leftAgain ?? 0)];
    check(leftAgain !== null && cardAt >= dueFrom - 1000 && cardAt <= dueTo + 15_000, `the forfeit came when the grace ran out (${((cardAt - hidAgainAt) / 1000).toFixed(1)} s after hiding again; the room had ${((leftAgain ?? 0) / 1000).toFixed(1)} s left as the hide reached it)`);
    const early = await w.page.locator(".card-early").textContent().catch(() => "");
    check(early === `${g.name} did not come back, so ${w.name} wins.`, `the card says "${early}"`);
    const title = await w.page.locator(".card-head h3").textContent().catch(() => "");
    check(title.includes(`${w.name} won`), `the card's title names ${w.name} ("${title}")`);
    await still(w, "away-forfeit-390x844", `${g.name} never came back: ${w.name} wins by forfeit.`);
    await tv.page.waitForSelector(".card:not([hidden]) .card-early", { timeout: 15000 }).catch(() => check(false, "the big screen shows the forfeit card"));
    // The guesser's page, shown again, is at the Table with the same card: its socket stayed open.
    await show(g);
    await g.page.waitForSelector(".card:not([hidden]) .card-early", { timeout: 15000 }).catch(() => check(false, `${g.name}'s page, shown again, has the card`));
    await audit("after the away forfeit");
    for (const p of all()) await p.page.click(".card-done").catch(() => {});
  }

  // ---------------------------------------------------------------- match 3: Clues, and a leave
  if (only.has(3)) {
    await pickWhoAmI(ann, [["Mode", "Clues"], ["Hints", "Off"]]);
    await tap(ann, "Start the game");
    await allAt("playing", inMatch().length ? inMatch() : [ann, bo]);
    await wait(400);
    await audit("match 3 begins");
    let [g, j] = turnPages();
    await still(g, "clues-guesser-390x844", `Clues: ${g.name} listens to the clues and says the guess out loud.`);
    await still(j, "clues-judge-390x844", `Clues: ${j.name} describes the name without saying it.`);
    await fits(g, "clues, guesser");
    await rightGuess("match 3 round 1");
    // In Clues every round has both turns: the second guesser is on.
    await wait(300);
    // Bo leaves the party mid-round: he forfeits, Ann is first.
    await leaveParty(bo);
    await ann.page.waitForSelector(".card:not([hidden]) .card-rows li", { timeout: 20000 });
    const title = await ann.page.locator(".card-head h3").textContent();
    check(/Ann/.test(title), `Bo left mid-round: the card names Ann ("${title}")`);
    await still(ann, "forfeit-card-390x844", "Bo left the party mid-round: he forfeits, and Ann is first on the card.");
    if (tv) await still(tv, "forfeit-card-screen-1280x720", "The big screen after the forfeit.");
    await audit("after the forfeit");
  }

  // Every picture asked for came from the page, with no referrer.
  check(pictureRequests.length > 0, `pictures were loaded from upload.wikimedia.org (${pictureRequests.length})`);
  check(pictureRequests.every((r) => r.referer === null), `no picture request carried a referrer${pictureRequests.some((r) => r.referer) ? `: ${pictureRequests.find((r) => r.referer).referer}` : ""}`);
  // (Matches 1 and 2 compare them; a run of other matches alone, such as --only=4, compares none.)
  if (only.has(1) || only.has(2)) check(compared.same >= 4, `a player's screen in the same role was compared across rounds with different own names (${compared.same} times)`);
} catch (err) {
  // A step that threw: what the pages said before it, and the problems so far, then the throw.
  if (errors.length) console.log(`page errors:\n  ${errors.join("\n  ")}`);
  if (problems.length) console.log(`problems so far:\n  ${problems.join("\n  ")}`);
  for (const p of all()) await p.page.screenshot({ path: `${out}/failed-${p.name.toLowerCase()}.png` }).catch(() => {});
  console.log(`each page as the step failed: ${out}/failed-*.png`);
  throw err;
} finally {
  await browser.close();
}

const index = `<!doctype html><meta charset="utf-8"><title>Who Am I? stills</title><style>body{font:15px system-ui;background:#16141f;color:#f2eefb;margin:16px}figure{display:inline-block;vertical-align:top;margin:0 16px 24px 0;max-width:420px}img{max-width:100%;max-height:520px;border:1px solid #3a3452}figcaption{margin-top:6px}</style><h1>Who Am I? at the Table</h1>${stills.map((s) => `<figure><img src="${s.file}" alt=""><figcaption><b>${s.file}</b><br>${s.caption.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</figcaption></figure>`).join("")}`;
writeFileSync(`${out}/index.html`, index);
writeFileSync(`${out}/captions.txt`, stills.map((s) => `${s.file}\t${s.caption}`).join("\n") + "\n");
check(!errors.length, `no page logged an error${errors.length ? `: ${errors.slice(0, 8).join(" | ")}` : ""}`);
console.log(`\n${passes} secrecy and layout checks passed; stills in ${out}`);
console.log(problems.length ? `${problems.length} problem(s)` : "all good");
process.exit(problems.length ? 1 : 0);
