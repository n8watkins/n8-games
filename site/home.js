// The front page: the props that live around the games, the page coming in, the clips, the
// ground's color by section, and joining a party. (front.js, beside it, says what happened to a
// party just left and which build this is.)
//
// - Coming in, calmly and in reading order. The hero comes in first, part by part from top to
//   bottom (title, line, Join, or, Start, the room: site.css, .enter), and nothing below it starts
//   until it has finished. Then each [data-reveal] part comes in once it is in view, one at a
//   time in page order (a section's heading, its line, then its cards left to right and top to
//   bottom), a short even beat apart, and a longer beat before the next section. Under reduced
//   motion the same entrances are plain fades (site.css).
// - The props. Some drift in the wide margins of a big screen, behind the page. Others perch on
//   the page itself: each game's own prop on the corner of its picture, the pawn beside the
//   title, the slime on the code field (or on Start). They come out once the hero is in and their
//   part of the page has landed. They bob, sway when the page is scrolled, lean toward a mouse
//   that comes near, hop when tapped near, and now and then one hops and a neighbor answers. A
//   prop is placed only where it covers no words, field, button or the room's loop, cards first
//   (a decoration never takes a card's spot), and every move is transform or opacity.
// - The real room's loop in the hero and every game's clip play by themselves, muted and looping,
//   only while in view (no Pause), reduced motion or not: the owner's call.
// - Nothing here depends on the window's own scroll to happen: entrances and clips go by
//   IntersectionObserver.
// - Joining with a code. A party has one four-digit code whether it is on the Floor or at the
//   Table (lobby/shared/mode.js), so one field joins either: the code is looked up, said wrong
//   here if it matches no party (join.js has the words), and the party room's way in takes the
//   player to wherever the party is (it hops to the Table by itself).
import { passLookup } from "/lobby/door-handoff.js";
import { codeProblem, digitsOf, joinPath, lookupAnswer } from "./join.js";

// The pictures are beside this module, in its release's folder: never named by site path
// (site/site-path.js says why).
const ART = (name) => new URL(`./art/${name}`, import.meta.url).href;
const media = (q) => {
  try {
    return matchMedia(q).matches;
  } catch {
    return false;
  }
};
const reduced = media("(prefers-reduced-motion: reduce)");
const finePointer = media("(hover: hover) and (pointer: fine)");
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const root = document.documentElement;
/** Whether parts of the page wait to come in (the page's head sets .io where IntersectionObserver is). */
const revealOn = root.classList.contains("io");

/** The beat between two parts coming in, in ms: within a section, and before the next section. */
const BEAT_MS = 110;
const SECTION_BEAT_MS = 260;
/** How long the hero may take before the rest comes in anyway: a stalled animation never holds the page. */
const HERO_CAP_MS = 2600;
/** When a part that started coming in counts as landed if its transition never says so. */
const LANDED_MS = 1100;

// ---------------------------------------------------------------- the hero first

/** Resolves once the hero's entrance has played (the parts that come in, not the endless wobble and shine). */
const heroIn = (() => {
  const parts = [...($("hero")?.querySelectorAll(".plate, .enter, .or span") ?? [])];
  const finite = parts.flatMap((el) => el.getAnimations?.() ?? []).filter((a) => a.effect?.getComputedTiming?.().iterations !== Infinity);
  const played = Promise.all(finite.map((a) => a.finished.catch(() => null)));
  return Promise.race([played, new Promise((r) => setTimeout(r, HERO_CAP_MS))]);
})();
let heroDone = false;

// ---------------------------------------------------------------- the props

const DRIFTERS = [
  { img: "fl-ghost.webp", left: true, y: 0.1, w: 60, dx: 18, dy: 26, depth: 0.1, r: 5 },
  { img: "fl-trophy.webp", left: false, y: 0.16, w: 48, dx: -16, dy: 22, depth: 0.06, r: -5 },
  { img: "fl-car-red.webp", left: true, y: 0.44, w: 80, dx: 20, dy: 12, depth: 0.08, r: 3 },
  { img: "fl-mask-jester.webp", left: false, y: 0.5, w: 58, dx: -20, dy: 24, depth: 0.12, r: -7 },
  { img: "fl-robot.webp", left: true, y: 0.78, w: 58, dx: 18, dy: -22, depth: 0.07, r: 4 },
];
/** The narrowest margin a drifter is shown in, in CSS pixels. */
const MIN_GUTTER = 120;

/** A card's prop: on the top right corner of its picture, or failing that the top left. */
const corners = [(r, s) => ({ x: r.right - s * 0.46, y: r.top + s * 0.14 }), (r, s) => ({ x: r.left + s * 0.46, y: r.top + s * 0.14 })];

/**
 * Perched on the page: where each sits. Each `at` spot gives the prop's center from its anchor's
 * box (page coordinates) and the prop's size, or null; the first free one is taken.
 */
const PERCHES = [
  // First come, first placed, and the games come first: a prop that would touch one already
  // placed tries its next spot, and is left out only when none is free.
  ...[...document.querySelectorAll("[data-perch]")].map((card, i) => ({
    img: card.dataset.perch,
    anchor: card.querySelector(".demo, .thumb"),
    hover: card,
    size: (vw) => (vw < 400 ? 42 : 48),
    at: corners,
    r: i % 2 ? 8 : -8,
  })),
  { img: "fl-pawn.webp", anchor: $("title"), size: (vw) => (vw < 400 ? 50 : 60), at: [heroSpot], r: -4 },
  // The slime: on the code field's card, or failing that on Start's.
  { img: "fl-slime.webp", anchor: $("join"), size: (vw) => (vw < 400 ? 46 : 54), at: [(r, s) => ({ x: r.right - s * 0.46, y: r.top + s * 0.02 }), slimeOnStart], r: 6 },
];

/** The slime's second spot: the top right corner of the Start card. */
function slimeOnStart(_, s) {
  const b = $("start").getBoundingClientRect();
  return { x: b.right + scrollX - s * 0.46, y: b.top + scrollY + s * 0.02 };
}

/** The pawn: in the free room to the right of the title, inside the name's column. */
function heroSpot(plate, s) {
  const col = document.querySelector(".hero-name").getBoundingClientRect();
  const room = col.right + scrollX - plate.right;
  if (room < s + 28) return null;
  return { x: plate.right + Math.min(room / 2, s * 1.1), y: plate.top + (plate.bottom - plate.top) / 2 };
}

/** One prop: the nested boxes the stylesheet moves (placed, drift, react, act, bob, picture). */
function makeProp(img, { drift = false, r = 0, delay = 0 } = {}) {
  const el = document.createElement("div");
  el.className = "prop";
  const inner = drift ? document.createElement("div") : null;
  if (inner) inner.className = "p-drift";
  const react = document.createElement("div");
  react.className = "p-react";
  const act = document.createElement("div");
  act.className = "p-act";
  const bob = document.createElement("div");
  bob.className = "p-bob";
  bob.style.setProperty("--r", `${r}deg`);
  el.style.setProperty("--delay", `${delay}s`);
  el.style.setProperty("--bob", `${rand(3.6, 5.2).toFixed(2)}s`);
  const pic = document.createElement("img");
  pic.src = ART(img);
  pic.alt = "";
  pic.decoding = "async";
  bob.append(pic);
  act.append(bob);
  react.append(act);
  (inner ?? el).append(react);
  if (inner) el.append(inner);
  return { el, inner, react, act, x: 0, y: 0, s: 0, shown: false, seen: false };
}

const drifters = DRIFTERS.map((d, i) => {
  const p = makeProp(d.img, { drift: true, r: d.r, delay: -(i * 2.3) });
  p.def = d;
  p.el.style.setProperty("--drift", `${rand(22, 30).toFixed(1)}s`);
  $("floaters").append(p.el);
  return p;
});
const perches = PERCHES.filter((p) => p.anchor).map((d, i) => {
  const p = makeProp(d.img, { r: d.r, delay: -(i * 1.3) });
  p.def = d;
  $("perches").append(p.el);
  return p;
});

/** Everything a prop must never cover: words, fields, buttons, links, and the room's loop. */
function blockers() {
  const boxes = [];
  const range = document.createRange();
  for (const el of document.querySelectorAll(".wrap :is(h1, h2, h3, p, label, .chip, .meta)")) {
    range.selectNodeContents(el);
    for (const r of range.getClientRects()) if (r.width && r.height) boxes.push(r);
  }
  for (const el of document.querySelectorAll(".wrap :is(a, button, input, .room-view)")) boxes.push(el.getBoundingClientRect());
  return boxes.map((r) => ({ l: r.left + scrollX, t: r.top + scrollY, r: r.right + scrollX, b: r.bottom + scrollY }));
}
const hits = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/** A perched prop's reach: the box it fills, plus its lean (6px), its sway and its hop (up to 16px up). */
const reachOf = (x, y, s) => ({ l: x - s / 2 - 6, r: x + s / 2 + 6, t: y - s / 2 - 20, b: y + s / 2 + 6 });

/** Whether a card is lifted and tilted by a mouse pointing at it (site.css, "Hover, on a mouse"). */
const isLifted = (card) => !reduced && finePointer && !!card?.matches(":hover");

/** The page's width at the last layout. */
let laidWidth = 0;

/** Puts every prop in its place for the page as it is laid out now. Reads first, then writes. */
function layout() {
  const vw = root.clientWidth;
  // A new width moves every card, the pointed-at one too: then nothing keeps its old spot.
  const sameWidth = vw === laidWidth;
  laidWidth = vw;
  const pageH = root.scrollHeight;
  const wrap = document.querySelector(".wrap");
  const wr = wrap.getBoundingClientRect();
  const gutter = wr.left + (parseFloat(getComputedStyle(wrap).paddingLeft) || 16);
  const blocks = blockers();

  // In the margins: only where there is room for a prop and its whole drift beside the page,
  // and not before the hero is in.
  const wide = heroDone && gutter >= MIN_GUTTER;
  const driftPlan = drifters.map((p) => {
    if (!wide) return null;
    const d = p.def;
    const s = Math.min(d.w, gutter - 44);
    const room = Math.max(0, (gutter - s) / 2 - 10);
    return { s, x: d.left ? gutter / 2 : vw - gutter / 2, y: clamp(d.y * pageH, 60, pageH - 140), dx: clamp(d.dx, -room, room) };
  });

  // On the page: only where the prop, with its bob, hop and lean, covers nothing, other props included.
  const taken = [];
  const perchPlan = perches.map((p) => {
    // Not before the hero is in, nor before its card has landed (it is still moving before that).
    if (!heroDone) return null;
    if (revealOn && p.def.anchor.closest("[data-reveal]:not(.settled)")) return null;
    // A card being pointed at is lifted and tilted (site.css), so its words are not where they
    // rest, and measured now they would seem to cover its prop: it would vanish while the card is
    // pointed at and pop back after (the owner saw it on Cork & Bell and Who Am I?, 2026-12-13,
    // whenever another card landing or the page loading re-placed the props mid-hover). Its prop
    // keeps the spot it has; once the card has settled back, the props are placed again.
    if (sameWidth && p.shown && isLifted(p.def.hover)) {
      taken.push(reachOf(p.x, p.y, p.s));
      return { s: p.s, x: p.x, y: p.y };
    }
    const r0 = p.def.anchor.getBoundingClientRect();
    if (!r0.width) return null;
    const r = { left: r0.left + scrollX, right: r0.right + scrollX, top: r0.top + scrollY, bottom: r0.bottom + scrollY };
    const s = p.def.size(vw);
    for (const spot of p.def.at) {
      const at = spot(r, s);
      if (!at) continue;
      const reach = reachOf(at.x, at.y, s);
      // Never cut off by the sides or the top of the page (a hop may peek past it).
      if (reach.l < 2 || reach.r > vw - 2 || at.y - s / 2 < 4) continue;
      if (blocks.some((b) => hits(reach, b)) || taken.some((b) => hits(reach, b))) continue;
      taken.push(reach);
      return { s, x: at.x, y: at.y };
    }
    return null;
  });

  drifters.forEach((p, i) => place(p, driftPlan[i]));
  perches.forEach((p, i) => place(p, perchPlan[i]));
  driftersParallax();
}

function place(p, plan) {
  // A perched prop pops onto its spot the first time it is placed.
  if (plan && !p.shown && !p.inner) setTimeout(() => act(p, "pop"), 40);
  p.shown = !!plan;
  p.el.hidden = !plan;
  if (!plan) {
    p.el.classList.remove("is-placed");
    return;
  }
  p.x = plan.x;
  p.y = plan.y;
  p.s = plan.s;
  p.el.style.width = `${plan.s}px`;
  p.el.style.transform = `translate3d(${(plan.x - plan.s / 2).toFixed(1)}px, ${(plan.y - plan.s / 2).toFixed(1)}px, 0)`;
  if (p.inner) {
    p.el.style.setProperty("--dx", `${plan.dx.toFixed(1)}px`);
    p.el.style.setProperty("--dy", `${p.def.dy}px`);
  }
  if (!p.el.classList.contains("is-placed")) requestAnimationFrame(() => p.el.classList.add("is-placed"));
  if (!p.watched) {
    p.watched = true;
    seeProps.observe(p.el);
  }
}

// Which props are on screen, for the chatter.
const seeProps = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const p = [...perches, ...drifters].find((q) => q.el === e.target);
    if (p) p.seen = e.isIntersecting;
  }
});
const inView = (p) => p.shown && p.seen;

/** Plays one of the stylesheet's moves (hop, wiggle, spin, pop) on a prop, unless it is mid-move. */
function act(p, move) {
  if (reduced || !p?.shown || p.busy) return;
  p.busy = true;
  p.act.classList.add(move);
  p.act.addEventListener(
    "animationend",
    () => {
      p.act.classList.remove(move);
      p.busy = false;
    },
    { once: true },
  );
}

let lastY = scrollY;
let lastT = performance.now();
let sway = 0;
let swayRest = 0;
let pointer = null;
let frame = 0;

/** Drifters move at their own depth as the page scrolls (a little slower than it). */
function driftersParallax() {
  for (const p of drifters) if (p.shown) p.react.style.transform = `translate3d(0, ${(scrollY * p.def.depth).toFixed(1)}px, 0)`;
}

/** Perchers lean toward a mouse close by and sway with the scroll's speed; both settle back. */
function perchReact() {
  for (const p of perches) {
    if (!p.shown) continue;
    let tx = 0;
    let ty = 0;
    let rot = sway * (p.def.r < 0 ? 1 : 0.8);
    if (pointer) {
      const dx = pointer.x - p.x;
      const dy = pointer.y - (p.y - scrollY);
      if (Math.hypot(dx, dy) < 170) {
        tx = clamp(dx * 0.05, -6, 6);
        ty = clamp(dy * 0.04, -5, 5);
        rot += clamp(dx * 0.07, -10, 10);
      }
    }
    p.react.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0) rotate(${rot.toFixed(1)}deg)`;
  }
}

function tick() {
  frame = 0;
  const now = performance.now();
  const dt = Math.max(16, now - lastT);
  const v = (scrollY - lastY) / dt;
  lastY = scrollY;
  lastT = now;
  sway = clamp(-v * 9, -12, 12);
  driftersParallax();
  perchReact();
  clearTimeout(swayRest);
  // Once the page stops, the props settle back (the stylesheet eases them).
  swayRest = setTimeout(() => {
    sway = 0;
    perchReact();
  }, 140);
}
const ask = () => frame || (frame = requestAnimationFrame(tick));

/** Now and then one prop in view hops and the nearest other answers. */
let ambient = 0;
function chatter() {
  ambient = setTimeout(chatter, rand(4500, 8000));
  if (document.hidden) return;
  const seen = [...perches, ...drifters].filter((p) => inView(p));
  if (!seen.length) return;
  const a = seen[Math.floor(Math.random() * seen.length)];
  const others = seen.filter((p) => p !== a).sort((p, q) => Math.hypot(p.x - a.x, p.y - a.y) - Math.hypot(q.x - a.x, q.y - a.y));
  if (!others.length) return act(a, Math.random() < 0.5 ? "wiggle" : "hop");
  act(a, "hop");
  setTimeout(() => act(others[0], Math.random() < 0.35 ? "spin" : "wiggle"), 520);
}

function wake() {
  if (reduced) return;
  addEventListener("scroll", ask, { passive: true });
  if (finePointer) {
    addEventListener(
      "pointermove",
      (e) => {
        pointer = { x: e.clientX + scrollX, y: e.clientY };
        ask();
      },
      { passive: true },
    );
    root.addEventListener("pointerleave", () => {
      pointer = null;
      ask();
    });
    // A card's prop wiggles when the card is pointed at.
    for (const p of perches) (p.def.hover ?? p.def.anchor).addEventListener("pointerenter", () => act(p, "wiggle"));
    // Once a card that was pointed at has settled back, the props are placed again (layout keeps
    // its prop where it was while it was lifted).
    for (const p of perches) {
      const card = p.def.hover;
      card?.addEventListener("transitionend", (e) => {
        if (e.target === card && e.propertyName === "transform" && !card.matches(":hover")) relayout();
      });
    }
  }
  // A tap or click near a prop makes it hop.
  addEventListener(
    "pointerdown",
    (e) => {
      const x = e.clientX + scrollX;
      const y = e.clientY + scrollY;
      for (const p of [...perches, ...drifters]) if (p.shown && Math.hypot(p.x - x, p.y - y) < p.s * 0.5 + 60) act(p, "hop");
    },
    { passive: true },
  );
  // The first chatter waits for the page to have come in.
  heroIn.then(() => (ambient = setTimeout(chatter, 3000)));
  document.addEventListener("visibilitychange", () => {
    clearTimeout(ambient);
    if (!document.hidden) ambient = setTimeout(chatter, 2500);
  });
}

let laid = 0;
const relayout = () => laid || (laid = requestAnimationFrame(() => ((laid = 0), layout())));
new ResizeObserver(relayout).observe(document.body);
document.fonts?.ready.then(relayout);
addEventListener("load", relayout);

// ---------------------------------------------------------------- the rest coming in, one at a time

/**
 * Each [data-reveal] part waits until the hero has finished and the part is in view, then joins
 * those waiting; they are let in one at a time in page order, BEAT_MS apart, and SECTION_BEAT_MS
 * before the first part of the next section. A part is .is-in when it starts coming in and
 * .settled once it has landed (then its prop may come out on it).
 */
function wakeReveals() {
  const all = [...document.querySelectorAll("[data-reveal]")];
  const settle = (el) => {
    if (el.classList.contains("settled")) return;
    el.classList.add("settled");
    relayout();
  };
  if (!revealOn) {
    all.forEach((el) => el.classList.add("is-in", "settled"));
    return;
  }
  const sectionOf = (el) => el.closest("section, footer");
  const waiting = new Set();
  /** The parts that have joined the waiting, now or earlier. */
  const called = new Set();
  let busy = false;
  const pump = () => {
    if (busy || !heroDone || !waiting.size) return;
    // The first in page order of those waiting: a section's heading before its cards, a card on
    // the left before the one on its right, a row before the next.
    const next = all.find((el) => waiting.has(el));
    waiting.delete(next);
    next.classList.add("is-in");
    setTimeout(() => settle(next), LANDED_MS);
    const after = all.find((el) => waiting.has(el));
    const beat = after && sectionOf(after) !== sectionOf(next) ? SECTION_BEAT_MS : BEAT_MS;
    busy = true;
    setTimeout(() => {
      busy = false;
      pump();
    }, beat);
  };
  const watch = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        // A reader who has reached a part has passed every part before it, even one a quick
        // scroll or a slow frame jumped over (it was never seen at the threshold): they all
        // join, so none stays hidden and a later part never comes in before an earlier one.
        for (const el of all.slice(0, all.indexOf(e.target) + 1)) {
          if (called.has(el)) continue;
          called.add(el);
          watch.unobserve(el);
          waiting.add(el);
        }
      }
      pump();
    },
    { threshold: 0.12 },
  );
  for (const el of all) watch.observe(el);
  // Landed: the end of its own entrance.
  document.addEventListener("transitionend", (e) => {
    if (e.target.matches?.("[data-reveal].is-in") && (e.propertyName === "transform" || e.propertyName === "opacity")) settle(e.target);
  });
  return pump;
}

// ---------------------------------------------------------------- hover: cards lean in

function wakeTilt() {
  if (reduced || !finePointer) return;
  for (const card of document.querySelectorAll(".game, .friend-game")) {
    card.addEventListener("pointermove", (e) => {
      const r = card.getBoundingClientRect();
      const nx = (e.clientX - r.left) / r.width - 0.5;
      const ny = (e.clientY - r.top) / r.height - 0.5;
      card.style.setProperty("--ry", `${(nx * 7).toFixed(2)}deg`);
      card.style.setProperty("--rx", `${(-ny * 6).toFixed(2)}deg`);
    });
    card.addEventListener("pointerleave", () => {
      card.style.removeProperty("--rx");
      card.style.removeProperty("--ry");
    });
  }
}

// ---------------------------------------------------------------- the clips

/** Every clip, the room's loop included, plays by itself, muted and looping, while it is in view, and pauses when it is not, to spare the phone. */
function wakeClips() {
  const clips = [...document.querySelectorAll(".room-view video, .demo video")];
  for (const v of clips) {
    // Muted in the markup too, so a phone lets it play by itself.
    v.muted = true;
    v.defaultMuted = true;
  }
  // A visitor who asked the browser to save data gets each clip's poster and no video: nothing
  // plays, and nothing more is fetched. (Reduced motion does not stop the clips: the owner wants
  // them to play by themselves either way.)
  if (navigator.connection?.saveData === true) {
    for (const v of clips) {
      v.removeAttribute("autoplay");
      v.preload = "none";
      v.pause();
      // Cancels what the hero already began to fetch; the poster stays.
      v.querySelectorAll("source").forEach((s) => s.remove());
      v.removeAttribute("src");
      v.load();
    }
    return;
  }
  const play = (v, on) => (on ? v.play().catch(() => {}) : v.pause());
  if (!("IntersectionObserver" in window)) {
    clips.forEach((v) => play(v, true));
    return;
  }
  const watch = new IntersectionObserver(
    (entries) => {
      for (const e of entries) play(e.target, e.isIntersecting);
    },
    { threshold: 0.2 },
  );
  for (const v of clips) {
    if (v.preload === "none") v.preload = "metadata";
    watch.observe(v);
  }
}

// ---------------------------------------------------------------- the ground's color

/** The section most in view sets the root's data-zone, and the ground's tint follows it (site.css). */
function wakeZones() {
  const zones = [...document.querySelectorAll("[data-zone]")];
  if (!zones.length || !("IntersectionObserver" in window)) return;
  const seen = new Map();
  const steps = Array.from({ length: 21 }, (_, i) => i / 20);
  const watch = new IntersectionObserver(
    (entries) => {
      for (const e of entries) seen.set(e.target, e.isIntersecting ? e.intersectionRect.height : 0);
      let best = null;
      let most = 0;
      for (const [el, h] of seen) if (h > most) (best = el), (most = h);
      if (best) root.dataset.zone = best.dataset.zone;
    },
    { threshold: steps },
  );
  for (const el of zones) watch.observe(el);
}

// ---------------------------------------------------------------- joining with a code

const form = $("join");
const field = $("joinCode");
const say = $("joinSay");
const go = $("joinGo");

function tell(text, state = "") {
  form.classList.toggle("is-wrong", state === "wrong");
  form.classList.toggle("is-found", state === "found");
  say.textContent = text;
}
field.addEventListener("input", () => {
  const digits = digitsOf(field.value);
  if (digits !== field.value) field.value = digits;
  tell("");
});
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (go.disabled) return;
  const code = field.value.trim();
  const wrong = (text) => {
    tell(text, "wrong");
    field.focus();
  };
  const problem = codeProblem(code);
  if (problem) return wrong(problem);
  // Asked once, so a mistyped code or a full party is said here, not after a name is typed. The
  // answer goes along to the way in, which then does not ask again (lobby/public/door-handoff.js):
  // every look-up counts against the limit on guessing codes.
  go.disabled = true;
  tell("Looking for that party…");
  let status = 0;
  let data = null;
  try {
    const res = await fetch(`/api/lobby/join/${code}`);
    status = res.status;
    data = await res.json().catch(() => null);
  } catch {
    // No answer: the way in asks itself.
  }
  go.disabled = false;
  const answer = lookupAnswer({ status, data });
  if (answer.wrong) return wrong(answer.wrong);
  if (answer.found) {
    tell(answer.found, "found");
    try {
      passLookup(sessionStorage, code, answer.preview);
    } catch {
      // No sessionStorage: the way in looks the code up again.
    }
  }
  location.assign(joinPath(code));
});

const pumpReveals = wakeReveals();
// The hero has finished: the rest may come in, and the props come out.
heroIn.then(() => {
  heroDone = true;
  root.dataset.heroIn = "";
  pumpReveals?.();
  relayout();
});
wakeClips();
wakeZones();
wakeTilt();
wake();
relayout();
// The page is wired: the browser tests wait for this (and the page's head stops its safety net).
document.body.dataset.ready = "";
