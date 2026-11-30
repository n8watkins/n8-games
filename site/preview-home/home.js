// The front page preview: the games, the props that live around them, the page coming into
// view as it scrolls, and joining a party.
//
// - Each game starts as its poster; where a clip of the game is known (by the game's id), the
//   poster gives way to the clip, which plays only while it is on screen.
// - The props. Some drift in the wide margins of a big screen, behind the page. Others perch on
//   the page itself: the pawn beside the title, a prop on each game's picture, the slime on the
//   code field. They bob, sway when the page is scrolled, lean toward a mouse that comes near,
//   hop when tapped near, pop up when their place comes into view, and now and then one hops and
//   a neighbor answers. A prop is placed only where it covers no words, field or button (and
//   only once its part of the page is in), and every move is transform or opacity.
// - Coming into view: each [data-reveal] part rises (or slides, or stamps, for the stickers) in
//   the first time it is seen, a few at a time in turn. Never under reduced motion.
// - Joining with a code. A party has one four-digit code whether it is on the Floor or at the
//   Table (lobby/shared/mode.js), so one field joins either: the code is looked up, said wrong
//   here if it matches no party, and the party room's way in takes the player to wherever the
//   party is (it hops to the Table by itself).
//
// The hosted copy of this preview (a page off this site) sets window.N8_HOSTED before this runs:
// {art: folder of the pictures, clips: {id: {src, poster}}}. There the room cannot be asked
// about a code (another site), so a whole code goes straight to the party room's way in, which
// says it if no party has it.
import { passLookup } from "/lobby/door-handoff.js";

const HOSTED = window.N8_HOSTED ?? null;
// The pictures are in this release's folder, beside the site's root: never named by site path
// (site/site-path.js says why).
const ART = (name) => (HOSTED?.art ? `${HOSTED.art}${name}` : new URL(`../../art/${name}`, import.meta.url).href);
const CLIPS = HOSTED?.clips ?? window.N8_CLIPS ?? {};
const reduced = (() => {
  try {
    return matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
})();
const finePointer = (() => {
  try {
    return matchMedia("(hover: hover) and (pointer: fine)").matches;
  } catch {
    return false;
  }
})();
const $ = (id) => document.getElementById(id);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const rand = (lo, hi) => lo + Math.random() * (hi - lo);

// ---------------------------------------------------------------- the props

/** Drifting in the margins of a wide screen, behind the page: side, height down the page, size. */
const DRIFTERS = [
  { img: "fl-ghost.webp", left: true, y: 0.08, w: 60, dx: 18, dy: 26, depth: 0.1, r: 5 },
  { img: "fl-trophy.webp", left: false, y: 0.14, w: 48, dx: -16, dy: 22, depth: 0.06, r: -5 },
  { img: "fl-car-red.webp", left: true, y: 0.44, w: 80, dx: 20, dy: 12, depth: 0.08, r: 3 },
  { img: "fl-mask-jester.webp", left: false, y: 0.5, w: 58, dx: -20, dy: 24, depth: 0.12, r: -7 },
  { img: "fl-robot.webp", left: true, y: 0.78, w: 58, dx: 18, dy: -22, depth: 0.07, r: 4 },
];
/** The narrowest margin a drifter is shown in, in CSS pixels. */
const MIN_GUTTER = 120;

/**
 * Perched on the page: where each sits. `at(r, s)` gives the prop's center from its anchor's box
 * (page coordinates) and the prop's size. A card's prop sits on the top corner of its picture,
 * where no words are; the title's pawn stands in the room to its right.
 */
const PERCHES = [
  // First come, first placed: one that would touch a prop already placed is left out.
  { img: "fl-pawn.webp", anchor: $("title"), size: (vw) => (vw < 400 ? 50 : 60), at: heroSpot, r: -4 },
  { img: "fl-slime.webp", anchor: $("join"), size: (vw) => (vw < 400 ? 46 : 54), at: (r, s) => ({ x: r.right - s * 0.46, y: r.top + s * 0.02 }), r: 6 },
  ...[...document.querySelectorAll(".game[data-perch]")].map((card, i) => ({
    img: card.dataset.perch,
    anchor: card.querySelector(".demo"),
    hover: card,
    size: (vw) => (vw < 400 ? 42 : 48),
    at: (r, s) => ({ x: r.right - s * 0.46, y: r.top + s * 0.14 }),
    r: i % 2 ? 8 : -8,
  })),
];

/** The pawn beside the title: in the free room to the right of the title (and of the line, when they share a row). */
function heroSpot(plate, s) {
  const text = $("hero").querySelector(".hero-line").getBoundingClientRect();
  const wrap = document.querySelector(".wrap");
  const pad = parseFloat(getComputedStyle(wrap).paddingRight) || 16;
  const right = wrap.getBoundingClientRect().right - pad + scrollX;
  const besideText = text.left + scrollX > plate.right;
  const from = besideText ? text.right + scrollX : plate.right;
  const room = right - from;
  if (room < s + 28) return null;
  return { x: from + Math.min(room / 2, s * 1.2), y: plate.top + (plate.bottom - plate.top) / 2 };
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
  return { el, inner, react, act, x: 0, y: 0, s: 0, shown: false };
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
  p.popped = false;
  $("perches").append(p.el);
  return p;
});

/** The boxes of everything a prop must never cover: words, fields, buttons, links. */
function blockers() {
  const boxes = [];
  const range = document.createRange();
  for (const el of document.querySelectorAll(".wrap :is(h1, h2, h3, p, label, .chip, .meta)")) {
    range.selectNodeContents(el);
    for (const r of range.getClientRects()) if (r.width && r.height) boxes.push(r);
  }
  for (const el of document.querySelectorAll(".wrap :is(a, button, input)")) boxes.push(el.getBoundingClientRect());
  return boxes.map((r) => ({ l: r.left + scrollX, t: r.top + scrollY, r: r.right + scrollX, b: r.bottom + scrollY }));
}
const hits = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

/** Puts every prop in its place for the page as it is laid out now. Reads first, then writes. */
function layout() {
  const vw = document.documentElement.clientWidth;
  const pageH = document.documentElement.scrollHeight;
  const wrap = document.querySelector(".wrap");
  const wr = wrap.getBoundingClientRect();
  const gutter = wr.left + (parseFloat(getComputedStyle(wrap).paddingLeft) || 16);
  const blocks = blockers();

  // In the margins: only where there is room for a prop and its whole drift beside the page.
  const wide = gutter >= MIN_GUTTER;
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
    // Not before its part of the page has come in (it is still moving into place).
    if (revealOn && p.def.anchor.closest("[data-reveal]:not(.is-in)")) return null;
    const r0 = p.def.anchor.getBoundingClientRect();
    if (!r0.width) return null;
    const r = { left: r0.left + scrollX, right: r0.right + scrollX, top: r0.top + scrollY, bottom: r0.bottom + scrollY };
    const s = p.def.size(vw);
    const at = p.def.at(r, s);
    if (!at) return null;
    // Its reach: the box it fills, plus its lean (6px), its sway and its hop (up to 16px up).
    const reach = { l: at.x - s / 2 - 6, r: at.x + s / 2 + 6, t: at.y - s / 2 - 20, b: at.y + s / 2 + 6 };
    if (reach.l < 2 || reach.r > vw - 2) return null;
    if (blocks.some((b) => hits(reach, b)) || taken.some((b) => hits(reach, b))) return null;
    taken.push(reach);
    return { s, x: at.x, y: at.y };
  });

  drifters.forEach((p, i) => place(p, driftPlan[i]));
  perches.forEach((p, i) => place(p, perchPlan[i]));
  driftersParallax();
}

function place(p, plan) {
  // A percher that appears pops up as it does.
  if (plan && !p.shown && !p.inner && p.placedOnce !== undefined) setTimeout(() => act(p, "pop"), 60);
  p.placedOnce = true;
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
}

// ---- reacting: scroll, pointer, taps, and now and then to each other

const inView = (p, margin = 0) => p.shown && p.y - p.s > scrollY - margin && p.y + p.s < scrollY + innerHeight + margin;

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
  ambient = setTimeout(chatter, rand(5500, 9500));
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
    document.documentElement.addEventListener("pointerleave", () => {
      pointer = null;
      ask();
    });
    // A card's prop wiggles when the card is pointed at.
    for (const p of perches) (p.def.hover ?? p.def.anchor).addEventListener("pointerenter", () => act(p, "wiggle"));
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
  ambient = setTimeout(chatter, 4000);
  document.addEventListener("visibilitychange", () => {
    clearTimeout(ambient);
    if (!document.hidden) ambient = setTimeout(chatter, 3000);
  });
}

let laid = 0;
const relayout = () => laid || (laid = requestAnimationFrame(() => ((laid = 0), layout())));
new ResizeObserver(relayout).observe(document.body);
document.fonts?.ready.then(relayout);
addEventListener("load", relayout);

// ---------------------------------------------------------------- coming into view

/** Whether parts of the page wait to come in (never under reduced motion, or without observers). */
const revealOn = !reduced && "IntersectionObserver" in window;
function wakeReveals() {
  if (!revealOn) return;
  document.documentElement.classList.add("reveal-on");
  const io = new IntersectionObserver(
    (entries) => {
      // The ones that come in together go in turn, a beat apart.
      entries
        .filter((e) => e.isIntersecting)
        .forEach((e, i) => {
          e.target.style.setProperty("--i", String(i));
          e.target.classList.add("is-in");
          io.unobserve(e.target);
        });
    },
    { rootMargin: "0px 0px -8% 0px", threshold: 0.12 },
  );
  for (const el of document.querySelectorAll("[data-reveal]")) io.observe(el);
  // Once a part has settled, the props are placed again: one may now sit on it.
  document.addEventListener("transitionend", (e) => {
    if (e.propertyName === "transform" && e.target.matches?.("[data-reveal].is-in")) relayout();
  });
}
wakeReveals();

// ---------------------------------------------------------------- the games' clips

/** Swaps each card's poster for its clip, if one is known, and plays it only while it is seen. */
function wakeDemos() {
  const videos = [];
  for (const card of document.querySelectorAll(".game[data-game]")) {
    const clip = CLIPS[card.dataset.game];
    const demo = card.querySelector(".demo");
    const poster = demo?.querySelector("img");
    if (!clip || !demo || !poster) continue;
    const v = document.createElement("video");
    v.muted = true;
    v.defaultMuted = true;
    v.loop = true;
    v.playsInline = true;
    v.setAttribute("playsinline", "");
    v.setAttribute("muted", "");
    v.preload = "metadata";
    v.poster = clip.poster ?? poster.src;
    v.src = clip.src;
    v.setAttribute("aria-label", poster.alt);
    poster.replaceWith(v);
    videos.push(v);
  }
  if (!videos.length || reduced) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) e.target.play().catch(() => {});
        else e.target.pause();
      }
    },
    { threshold: 0.35 },
  );
  for (const v of videos) io.observe(v);
}

// ---------------------------------------------------------------- joining with a code

const form = $("join");
const field = $("joinCode");
const say = $("joinSay");
const go = $("joinGo");
const CODE = /^\d{4}$/;
/** Where a code is joined: the party room's way in, which moves the player to the Table if the party is there. */
const joinPath = (code) => `/lobby/?join=${encodeURIComponent(code)}`;
const WHERE = { "party-games": "on the Floor", "turn-based": "at the Table" };

function tell(text, state = "") {
  form.classList.toggle("is-wrong", state === "wrong");
  form.classList.toggle("is-found", state === "found");
  say.textContent = text;
}
field.addEventListener("input", () => {
  const digits = field.value.replace(/\D/g, "").slice(0, 4);
  if (digits !== field.value) field.value = digits;
  tell("");
});
form.addEventListener("submit", async (e) => {
  const code = field.value.trim();
  const wrong = (text) => {
    e.preventDefault();
    tell(text, "wrong");
    field.focus();
  };
  if (!CODE.test(code)) return wrong(code ? "A code is four digits. Check the host's screen." : "Type the four digits from the host's screen.");
  // Off this site, the form goes on to the party room's way in by itself (it opens there).
  if (HOSTED) {
    tell(`Opening party ${code}…`, "found");
    setTimeout(() => tell(""), 4000);
    return;
  }
  e.preventDefault();
  // Asked once, so a mistyped code or a full party is said here, not after a name is typed. The
  // answer goes along to the way in, which then does not ask again (lobby/public/door-handoff.js):
  // every look-up counts against the limit on guessing codes.
  go.disabled = true;
  tell("Looking for that party…");
  let res = null;
  let data = null;
  try {
    res = await fetch(`/api/lobby/join/${code}`);
    data = await res.json().catch(() => null);
  } catch {
    // No answer: the way in asks itself.
  }
  go.disabled = false;
  if (data?.error === "not_found" || res?.status === 404) return wrong("No party has that code right now. Check the four digits.");
  if (data?.error === "rate_limited") return wrong(typeof data.message === "string" ? data.message : "Too many tries. Wait a few minutes and try again.");
  if (data?.preview?.full) return wrong("That party is full: every seat is taken. Start one of your own, or ask the host.");
  if (data?.preview) {
    tell(`Found it: the party is ${WHERE[data.preview.mode] ?? "on the Floor"}. Taking you there…`, "found");
    try {
      passLookup(sessionStorage, code, data.preview);
    } catch {
      // No sessionStorage: the way in looks the code up again.
    }
  }
  location.assign(joinPath(code));
});
wakeDemos();
wake();
relayout();
