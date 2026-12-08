// The characters' counters, end to end: what happens when their moves overlap (the owner's
// round three), on real pages and real sockets in one room, against a running local server, in
// the flat look and in 3D. The browser is headless and MUTED, and is closed at the end whatever
// happens. With TEST_GPU=1 it draws on the graphics card (lobby/test/browser.mjs).
//
//   node lobby/test/e2e-counters.mjs [--base=http://localhost:8791] [--looks=flat,3d] [--shots=DIR (none: --shots=)]
//
// One phone (Pat, a pawn, played by its keys) and a big screen (1280 x 720) watch, and bare
// sockets (Ada, Bo, Cy) play the other pieces, saying exactly what a phone says. In each look one
// of the two watching pages asks for less motion, so every outcome is checked with it too. Every
// drawn check is judged on the frames each page drew, on that page's own clock, against the
// room's own messages; what the room did is checked from its messages.
//
//   the charged kick   Pat holds his kick: every page draws him wound up and glowing; let go, he
//                      dashes and kicks Bo further than a kick throws
//   into a hard slime  Pat's charged kick bounces off Cy's harden: thrown back further, down longer
//   into a faded ghost Pat's charged kick goes through Ada's fade: frozen longer than a scare
//   speeds             a pawn, a slime and a ghost walk side by side, each at its own speed, and
//                      the ghost floats on when it stops; the pawn jumps highest
//   the hook's counters (Ada a robot): ride the hook (Bo kicks as he is pulled, and Pat from his
//                      own page, by its key), cut the line
//                      (Pat kicks the chain Bo is on), the cannonball (Cy, a slime, hardens in the
//                      air), steal and tug of war (Cy, now a robot, hooks Bo too: later, then at
//                      once), plant (Cy up on his legs as the hook lands), the empty hook (Bo, now a
//                      ghost, fades in the air)
import { mkdirSync } from "node:fs";
import { BUMP_COOLDOWN_MS, CHARGE_HOLD_MS, GETUP_MS, IMMUNE_MS, IMPACT_MS, KICK_CONTACT, STUN_MS, WINDUP_MS, chargeBounce, chargeDash, chargeThrow, knockLanding, landingGround } from "../shared/bump.js";
import { LOOK_COOLDOWN_MS } from "../shared/characters.js";
import { BIG_SCARE_FREEZE_MS, BIG_SCARE_MS, FADE_MS, SCARE_FREEZE_MS, SCARE_MS, SCARE_START_MS, SPOOK_REACH } from "../shared/ghost.js";
import { ABSORB_MS, ABSORB_TURN_MS, HARDEN_MS } from "../shared/slime.js";
import { MOVED, slideLanding } from "../shared/moves.js";
import { CURL_MS } from "../shared/counters.js";
import { COUNTER_LAG_MS, HOOK_HOLD, HOOK_LATE_MS, PULL_MS, STILT_MS, TUG_HOLD_MS, TUG_MS, firstCatch, hookEndsAt, pullAt } from "../shared/robot.js";
import { wallFor } from "../shared/rooms.js";
import { FLOAT_MS, JUMP_HEIGHT, JUMP_MS, LOW_JUMP_HEIGHT, walkSpeed } from "../shared/world.js";
import { launchBrowser } from "./browser.mjs";
import { partyApi, sleep } from "./client.mjs";
import { checks, opt, roomClock, roomViews, section } from "./e2e-checks.mjs";

const base = opt("base", "http://localhost:8791");
const looks = opt("looks", "flat,3d").split(",").filter(Boolean);
// Stills of each counter, in each look, for the owner (outside every folder the local server watches).
const shots = opt("shots", "/tmp/claude-counters/stills");
if (shots) mkdirSync(shots, { recursive: true });
const { api, call, connect } = partyApi(base);
// The run fails if more than a quarter of its drawn checks went unseen, or one went unseen every time it ran.
const { problems, check, seen, finish } = checks({ unseenShare: 0.25, neverSeenAfter: 1 });
/**
 * How long the run waits for a word the room always sends (a move's verdict, a relayed kick). Not
 * a judgement of the room's speed: on a busy machine a message can take seconds to get through.
 */
const ROOM_WAIT_MS = 10_000;
/** How many times a counter whose verdict depends on when the room had each message is set up again when the pings could not prove its timing. */
const TRIES = 3;
/** The latest after the room began a pull that a counter to it is surely in time (LobbyCore.cut and counterable: PULL_MS + COUNTER_LATE_MS + COUNTER_LAG_MS, less the late allowance). */
const COUNTER_IN_TIME_MS = PULL_MS + COUNTER_LAG_MS;

/** In each page: every frame its view draws, read in the same call as the frame (what it drew, on its own clock). */
function pageHelpers() {
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    if (window.__ws !== this) {
      window.__heard = [];
      this.addEventListener("message", (e) => {
        let msg = null;
        try {
          msg = JSON.parse(e.data);
        } catch {
          return;
        }
        for (const m of Array.isArray(msg) ? msg : [msg]) {
          if (!m?.t || m.t === "pong") continue;
          // For a kick: when the kicker's drawn kick began on this page, as the page has it once it
          // has handled the room's word (this listener runs after the page's own). Its own kick
          // keeps its start from the key only while that kick is still drawn; heard after it was
          // over, the page draws it, and all it set going, from the word (scene.js and room3d.js, onBump).
          const kickAt = m.t === "b" ? (globalThis.__partyRoom?.view?.pieces?.get(m.s)?.attack?.at ?? null) : undefined;
          window.__heard.push({ ...m, at: performance.now(), ...(kickAt !== undefined && { kickAt }) });
          reactTo(m);
        }
      });
    }
    window.__ws = this;
    return send.call(this, data);
  };
  const raf = window.requestAnimationFrame.bind(window);
  const shown = (el) => !!el && el.getAttribute("display") !== "none" && getComputedStyle(el).display !== "none";
  /** What a seat's piece looks like as drawn now, in either look. */
  window.drawnOf = (seat) => {
    const v = globalThis.__partyRoom?.view;
    const p = v?.pieces?.get(seat);
    if (!p) return null;
    const flat = v.look === "flat";
    const g = flat ? document.querySelector(`svg.scene g[data-seat="${seat}"]`) : null;
    return {
      x: p.rx,
      // The charge's glow: the flat look's attribute it styles by, the 3D pawn's own glow.
      charge: flat ? Number(g?.getAttribute("data-charge") ?? 0) : (p.body?.charge ?? 0),
      // Eyes wide with a fright, and squeezed shut while knocked down.
      scared: flat ? Number(g?.getAttribute("data-scared") ?? 0) : (p.body?.scaredK ?? 0),
      dizzy: flat ? shown(g?.querySelector(".pawn-shut")) : !!p.body?.shut?.visible,
      // How far off the floor its body is drawn: world units in the flat look, metres in 3D.
      rise: flat ? (p.rise ?? 0) : (p.body?.group?.position.y ?? 0),
      // When the page began the piece's last jump, on its own clock (both looks keep it on the piece).
      jumpAt: Number.isFinite(p.jumpAt) ? p.jumpAt : null,
      fright: p.fright?.kind ?? null,
      knock: !!p.knock,
      charging: !!p.attack?.charging,
      // How far the body is tipped (degrees) and stretched (wide over tall), as drawn.
      tilt: flat ? Number(/rotate\((-?[\d.]+)/.exec(g?.getAttribute("transform") ?? "")?.[1] ?? 0) : ((p.body?.tilt?.rotation.z ?? 0) * 180) / Math.PI,
      stretch: flat ? (([a, b]) => a / b)((/scale\(([\d.]+), ([\d.]+)\)/.exec(g?.getAttribute("transform") ?? "")?.slice(1) ?? [1, 1]).map(Number)) : (p.body?.tilt ? p.body.tilt.scale.x / p.body.tilt.scale.y : 1),
      // A robot's legs, as drawn: how far out (0: down).
      legs: flat ? (g?.querySelector(".robot-stilts")?.getAttribute("display") === "none" ? 0 : (p.legs ?? 0)) : p.body?.legsG?.visible ? (p.body.legs ?? 0) : 0,
    };
  };
  // This page presses its move key the moment it hears a message like `react.on` ({t, o, to, s}: each given must match), `react.after` ms later, once.
  window.__react = null;
  const press = () => {
    for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key: "x", code: "KeyX", bubbles: true }));
  };
  const reactTo = (m) => {
    const r = window.__react;
    if (!r || !Object.entries(r.on).every(([k, v]) => m[k] === v)) return;
    window.__react = null;
    setTimeout(press, r.after);
  };
  window.__paths = {};
  // When this page heard its move key come up (its own clock): a charge let go (its own dash starts then).
  addEventListener("keyup", (e) => e.code === "KeyX" && (window.__keyUpAt = performance.now()), true);
  // And down: a plain kick of its own is drawn from then (scene.js, onBump), not from the room's answer.
  addEventListener("keydown", (e) => e.code === "KeyX" && !e.repeat && (window.__keyDownAt = performance.now()), true);
  window.__afterDraw = new Set();
  const patch = () => {
    const view = globalThis.__partyRoom?.view;
    if (view && typeof view.frame === "function" && !view.__watched) {
      const draw = view.frame.bind(view);
      view.frame = (now, ...rest) => {
        const out = draw(now, ...rest);
        for (const cb of window.__afterDraw) cb(now);
        return out;
      };
      view.__watched = true;
    }
    raf(patch);
  };
  raf(patch);
  /** Every frame drawn for `ms` from now: [clock, ...drawnOf(seat)] for each seat in `seats`. */
  // When each seat's watch ends (the page's clock), for the run's wait for its frames (drawnPast).
  window.__watchUntil = {};
  window.watch = (seats, ms) => {
    const until = performance.now() + ms;
    for (const s of seats) [window.__paths[s], window.__watchUntil[s]] = [[], until];
    const sample = (t) => {
      if (t > until) return void window.__afterDraw.delete(sample);
      for (const s of seats) {
        const d = window.drawnOf(s);
        if (d) window.__paths[s].push({ t, ...d });
      }
    };
    window.__afterDraw.add(sample);
  };
}

const browser = await launchBrowser({ args: ["--autoplay-policy=user-gesture-required", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const sockets = [];
try {
  for (const look of looks) {
    const errors = [];
    const contexts = [];
    const lookQuery = look === "flat" ? "look=flat" : "look=3d&gl=any";
    // In the flat look the big screen asks for less motion, in 3D the phone does.
    const calmOn = look === "flat" ? "screen" : "phone";
    async function open(name, viewport, calm) {
      const context = await browser.newContext({ viewport, hasTouch: name === "Pat", reducedMotion: calm ? "reduce" : "no-preference" });
      await context.addInitScript(pageHelpers);
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
      page.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
      contexts.push(context);
      return page;
    }
    const ready = (page) => (look === "flat" ? page.waitForSelector("svg.scene g[data-seat]", { timeout: 30000 }) : page.waitForFunction(() => window.__room3d?.pieces?.size > 0, null, { timeout: 60000 }));

    section(`${look}: a party: Ada, Bo and Cy (bare sockets), Pat (a phone), and the big screen`);
    const host = await call("POST", "/rooms", { nickname: "Ada" });
    const ada = connect(host);
    sockets.push(ada);
    await ada.opened;
    const bo = connect(await call("POST", "/join/" + host.pin, { nickname: "Bo" }));
    const cy = connect(await call("POST", "/join/" + host.pin, { nickname: "Cy" }));
    sockets.push(bo, cy);
    await Promise.all([bo.opened, cy.opened]);
    // A bare socket follows wherever the room puts its piece, as a page does (its next word carries the new rev).
    for (const c of [ada, bo, cy]) {
      c.ws.addEventListener("message", (ev) => {
        if (typeof ev.data !== "string" || ev.data === "pong") return;
        const m = JSON.parse(ev.data);
        const mine = (s) => s === c.seat;
        if (m.t === "b" && mine(m.s) && Number.isFinite(m.kx) && m.sc === undefined && m.bo === undefined) [c.x, c.rev] = [m.kx, m.kr];
        if (m.t === "b" && mine(m.s) && (m.sc !== undefined || m.bo !== undefined)) [c.x, c.rev] = [m.x, m.rev];
        if ((m.t === "spook" || m.t === "shove") && mine(m.to)) [c.x, c.rev] = [m.x, m.rev];
        if (m.t === "hk" && Number.isFinite(m.x) && ((m.o === "pull" && mine(m.to)) || (m.o !== "pull" && mine(m.s)))) [c.x, c.rev] = [m.x, m.rev];
        if (m.t === "hk" && m.o === "bonk" && mine(m.to)) [c.x, c.rev] = [m.ox, m.orev];
        if (m.t === "hk" && m.tr && mine(m.tr.s)) [c.x, c.rev] = [m.tr.x, m.tr.rev];
      });
    }
    const pat = await open("Pat", { width: 844, height: 390 }, calmOn === "phone");
    await pat.goto(`${base}/lobby/?join=${host.pin}&${lookQuery}`);
    await pat.waitForSelector(".door-title");
    await pat.fill("input[name=nickname]", "Pat");
    await pat.click("text=Join the party");
    await ready(pat);
    const screen = await open("screen", { width: 1280, height: 720 }, calmOn === "screen");
    await screen.goto(`${base}/lobby/?join=${host.pin}&as=screen&${lookQuery}`);
    await screen.waitForSelector(".door-title");
    await screen.click("button[type=submit]");
    await ready(screen);
    await ada.wait((m) => m.room?.members.filter((x) => x?.connected).length === 4, 15000, 0);
    const seat = (name) => ada.room.members.find((m) => m?.name === name).seat;
    const [A, B, C, P] = ["Ada", "Bo", "Cy", "Pat"].map(seat);
    const { roomView, where } = roomViews(api, host.code);
    const wallNow = async () => {
      const v = await roomView();
      return { wall: wallFor(v.room, v.boxes), lit: v.boxes.map((b, i) => (v.vote.lights[b.id] === null ? i : -1)).filter((i) => i >= 0) };
    };
    const pages = [["Pat's phone", pat], ["the screen", screen]];
    const calm = (name) => (name === "the screen") === (calmOn === "screen");
    async function be(c, character) {
      const from = ada.seen.length;
      c.send({ t: "look", c: character });
      await ada.wait((m) => m.room?.members[c.seat]?.character === character, ROOM_WAIT_MS, from).catch(() => null);
    }
    // (Bo is a pawn already: everyone is until they choose.)
    await Promise.all([be(ada, "ghost"), be(cy, "slime")]);
    await sleep(LOOK_COOLDOWN_MS);
    // (At least ROOM_WAIT_MS, whatever a call asks for: every word waited for here is one the room
    // sends, and a short wait would fail a busy machine for being slow, not the room for being wrong.)
    const after = (test, ms = ROOM_WAIT_MS, from = ada.seen.length) => ada.wait(test, Math.max(ms, ROOM_WAIT_MS), from).catch(() => null);
    /** What the room said since `from` (Ada's socket hears it all), short: for a check that fails to say why. */
    const saidSince = (from) =>
      ada.seen
        .slice(from)
        .filter((m) => m.t !== "m" && m.t !== "pong")
        .map((m) => [m.t, m.s, m.o ?? m.k ?? m.why, m.to].filter((v) => v !== undefined).join(":"))
        .join(" ");
    /** Until the seats are up, safe no more and their moves ready, by the room's word. */
    const rested = async (...seats) => {
      for (let i = 0; i < 80; i++) {
        const at = await where();
        if (seats.every((s) => !(at[s].safe > 0) && !(at[s].cool > 0) && !(at[s].slimeCool > 0) && !(at[s].fadeCool > 0) && !(at[s].hookCool > 0) && !(at[s].stiltCool > 0))) return;
        await sleep(200);
      }
    };
    /** Walks Pat's phone (by its keys) to x as the room has it, then faces `face`. */
    const walkPat = async (x, face, near = 12) => {
      for (let i = 0; i < 16; i++) {
        const gap = x - (await where())[P].x;
        if (Math.abs(gap) < near) break;
        const key = gap > 0 ? "ArrowRight" : "ArrowLeft";
        await pat.keyboard.down(key);
        await sleep(Math.max(25, Math.min(900, ((Math.abs(gap) - near / 3) / walkSpeed("pawn")) * 1000)));
        await pat.keyboard.up(key);
        await sleep(260);
      }
      await pat.keyboard.down(face > 0 ? "ArrowRight" : "ArrowLeft");
      await sleep(75);
      await pat.keyboard.up(face > 0 ? "ArrowRight" : "ArrowLeft");
      await sleep(250);
      return (await where())[P].x;
    };
    const watchAll = (seats, ms) => Promise.all(pages.map(([, page]) => page.evaluate(([s, ms]) => window.watch(s, ms), [seats, ms + 1500])));
    const pathOf = (page, s) => page.evaluate((s) => window.__paths[s] ?? [], s);
    const heardOn = (page, test) => page.evaluate((src) => window.__heard.filter(new Function("m", `return (${src})(m)`)).map((m) => ({ ...m })), test.toString());
    /**
     * What a page drew of seat `s` from `fromMs` to `toMs` after it heard the message `test`
     * picks (its last one): ok when every frame in that stretch passes `shows`, null when none fell
     * in it, false when one did not (or the page never heard it). `story` says which.
     * A move the room says in two words (a tug of war: one from each robot, with the piece's same
     * `rev`) is drawn from the first of them (main.js), so it is timed from the first: on a busy
     * machine the second can reach the page a good while later.
     * `ownKick`: what Pat's kick sets going, which his own page draws from its own start of the
     * kick, not the room's answer (scene.js and room3d.js, onBump): a plain kick from when his key
     * went down, up to IMPACT_MS before the answer; a charged one from when his key came up, its
     * dash's start (move-state.js, heardChargedKick); either only while his drawn kick is still on
     * when the answer comes, and from the answer after. On his page it is timed from there.
     */
    async function drewDuring(page, s, test, fromMs, toMs, shows, describe = (f) => `${Math.round(f.x)}`, { ownKick = false } = {}) {
      const heard = await heardOn(page, test);
      const last = heard.at(-1);
      const first = last?.rev === undefined || last.to === undefined ? last : heard.find((m) => m.to === last.to && m.rev === last.rev);
      let at = first?.at ?? null;
      // On Pat's own page: what his kick set going is timed from the kick's start as his page had
      // it (kickAt, read as it handled the room's word): the press (a plain kick, at most
      // IMPACT_MS before the word) or the release (a charged kick) while his drawn kick was still
      // on, and the word itself once it was over. And no frame before the page heard the word can
      // show it. (In the gate at load 25 the answer to a charged kick reached Pat's page 400 ms
      // after his key came up, when his drawn kick, 390 ms, was over: the page drew the stone from
      // the answer, and a check timed from the key judged it 230 ms early.)
      let notBefore = -Infinity;
      let ownStart = "";
      if (ownKick && page === pat && at !== null && first.t === "b" && first.s === P && Number.isFinite(first.kickAt)) {
        notBefore = first.at;
        at = first.c === undefined ? Math.max(first.kickAt, first.at - IMPACT_MS) : first.kickAt;
        ownStart = `; his page's kick began ${Math.round(first.at - at)} ms before it heard the word`;
      }
      if (at === null) return { ok: false, story: "the page never heard it" };
      const path = await pathOf(page, s);
      const frames = path.filter((f) => f.t >= at + fromMs && f.t <= at + toMs && f.t >= notBefore);
      const bad = frames.filter((f) => !shows(f, at));
      const span = path.length ? `; ${path.length} frames watched, ${Math.round(path[0].t - at)} to ${Math.round(path.at(-1).t - at)} ms` : "; no frame watched";
      return { ok: frames.length === 0 ? null : bad.length === 0, story: `${frames.length - bad.length} of ${frames.length} frames from ${fromMs} to ${toMs} ms after it heard it show it${bad.length ? ` (not at ${bad.map((f) => `${Math.round(f.t - at)}ms:${describe(f)}`).join(", ")})` : ""}${frames.length ? "" : span}${ownStart}` };
    }
    /**
     * Waits until every watching page has heard the message `test` picks (its last one) and drawn
     * each of `seats` at least `toMs` after it, or its watch of that seat is over (30 s at most): a
     * drawn check then has every frame it judges, however late a page heard the message or drew.
     * (A fixed sleep before the check judged a page that heard late on frames it had not drawn yet.)
     */
    async function drawnPast(seats, test, toMs) {
      for (const [, page] of pages) {
        for (const until = Date.now() + 30_000; Date.now() < until; await sleep(100)) {
          const at = (await heardOn(page, test)).at(-1)?.at;
          const ends = await page.evaluate((seats) => seats.map((s) => ({ last: window.__paths[s]?.at(-1)?.t ?? null, over: !window.__paths[s] || performance.now() > (window.__watchUntil[s] ?? 0) })), seats);
          if (ends.every((e) => e.over || (at !== undefined && e.last !== null && e.last >= at + toMs))) break;
        }
      }
    }
    const still = async (name) => {
      if (!shots) return;
      await pat.screenshot({ path: `${shots}/${look}-phone-${name}.png` });
      await screen.screenshot({ path: `${shots}/${look}-screen-${name}.png` });
    };
    /** Holds Pat's kick until the room says he is charging, then for `ms` more, and lets go. */
    async function chargeKick(ms) {
      const mark = ada.seen.length;
      await pat.keyboard.down("KeyX");
      const kc = await after((m) => m.t === "kc" && m.s === P, 3000, mark);
      if (kc) await sleep(ms);
      await pat.keyboard.up("KeyX");
      const b = await after((m) => m.t === "b" && m.s === P, 3000, mark);
      return { kc, b };
    }
    const start = await wallNow();
    // Ada and Cy out of the way by the door until they are needed.
    ada.goto(120);
    cy.goto(220);

    // ================================================================ the charged kick
    section(`${look}: Pat holds his kick, every page draws him wound up and glowing; let go, he dashes and kicks Bo further than a kick`);
    // In the widest stretch of dark on this room's wall, where a full dash stays in the dark.
    const dark = (() => {
      const ground = landingGround(start.wall, start.lit);
      return ground.reduce((a, g) => (g[1] - g[0] > a[1] - a[0] ? g : a));
    })();
    const x0 = await walkPat(Math.round(dark[0] + 30), 1);
    // Bo beyond a kick's reach (130), within a charge's dash and reach.
    bo.goto(x0 + 200);
    await sleep(400);
    let at = await where();
    await watchAll([P, B], 6000);
    let { kc, b } = await chargeKick(650);
    check(!!kc && kc.x === at[P].x, `the room tells everybody Pat is charging, where he stands (${JSON.stringify(kc && { x: kc.x, f: kc.f })})`);
    const { wall, lit } = await wallNow();
    // As far as the charge carries him, never into a light he does not stand in (shared/moves.js, slideLanding).
    const dash = b?.c === undefined ? null : Math.abs(slideLanding(at[P].x, at[P].x + chargeDash(b.c), wall, lit) - at[P].x);
    const kickedTo = b?.c === undefined ? null : knockLanding(at[B].x, 1, wall, lit, chargeThrow(b.c));
    check(b?.c > 0.3 && b.to === B, `let go: a charged kick (power ${b?.c}) that reaches Bo, out of a kick's reach (${JSON.stringify(b && { to: b.to, c: b.c, kx: b.kx, x: b.x })})`);
    const dashTo = b ? Math.round(at[P].x + Math.min(dash, at[B].x - at[P].x - KICK_CONTACT)) : null;
    check(b && Math.abs(b.kx - dashTo) <= 2, `Pat dashed from ${at[P].x} to ${b?.kx}, as far as his charge carries him or up to Bo (the rule has ${dashTo}: a dash of ${Math.round(dash)}, Bo at ${at[B].x})`);
    check(b && Math.abs(b.x - kickedTo) <= 3 && b.x - at[B].x > 230, `and Bo is thrown from ${at[B].x} to ${b?.x}, further than a kick's 210 (the rule has ${kickedTo})`);
    await drawnPast([P, B], (m) => m.t === "b" && m.c !== undefined, Math.max(700, STUN_MS - GETUP_MS));
    for (const [name, page] of pages) {
      // Wound up from a moment after the room's word until the release: the glow on (it grows from a tap's length).
      const heardKc = (await heardOn(page, (m) => m.t === "kc")).at(-1)?.at ?? null;
      const heardB = (await heardOn(page, (m) => m.t === "b" && m.c !== undefined)).at(-1)?.at ?? null;
      const path = await pathOf(page, P);
      // Until the release: the room's word of it on another page; on Pat's own, his key coming up,
      // which his page acts on at once, however late the room's word reaches it on a busy machine.
      const keyUp = page === pat ? await page.evaluate(() => window.__keyUpAt ?? null) : null;
      const letGo = heardB === null ? null : Math.min(heardB, keyUp ?? Infinity);
      const holding = heardKc === null || letGo === null ? [] : path.filter((f) => f.t > heardKc + 220 && f.t < letGo - 20);
      seen(heardKc === null || heardB === null ? false : holding.length === 0 ? null : holding.every((f) => f.charge > 0 && f.charging), `${look}: ${name} draws Pat wound up and glowing while he holds (${calm(name) ? "less motion; " : ""}${holding.length} frames: ${holding.map((f) => `${Math.round(f.t - heardKc)}ms:${f.charge}`).join(", ")})`);
      // The dash: from where he stood to where the room put him, within the kick's wind-up: from
      // the room's word on another page, from the release on Pat's own (it dashes at once).
      const dashFrom = page === pat ? await page.evaluate(() => window.__keyUpAt ?? null) : heardB;
      // Judged only in the middle of the dash: it eases in and out over the wind-up (attackPose,
      // smooth(u)), so a frame 6 ms in rightly shows him 1 unit along (a gate at load, Pat's phone).
      // From 15% to 85% of the wind-up the rule has him at least 6% of the way from either end.
      const dashing = dashFrom === null ? [] : path.filter((f) => f.t > dashFrom + WINDUP_MS * 0.15 && f.t < dashFrom + WINDUP_MS * 0.85);
      const between = (f) => f.x > Math.min(at[P].x, b.kx) + 3 && f.x < Math.max(at[P].x, b.kx) - 3;
      // (A tenth of a second: a page starved of frames may draw none in it. Judged on whichever pages did.)
      seen(heardB === null || dashFrom === null || !b ? false : dashing.length === 0 ? null : dashing.some(between), `${look}: Pat is drawn dashing (${name}: from ${at[P].x} to ${b?.kx}: ${dashing.map((f) => `${Math.round(f.t - dashFrom)}ms:${Math.round(f.x)}`).join(", ")})`);
      const landed = await drewDuring(page, P, (m) => m.t === "b" && m.c !== undefined, 160, 700, (f) => Math.abs(f.x - b.kx) <= 6);
      seen(b ? landed.ok : false, `${look}: ${name} then draws him where the room put him, ${b?.kx} (${landed.story})`);
      const thrown = await drewDuring(page, B, (m) => m.t === "b" && m.c !== undefined, IMPACT_MS + 80, STUN_MS - GETUP_MS, (f) => f.knock && f.dizzy, undefined, { ownKick: true });
      seen(b ? thrown.ok : false, `${look}: ${name} draws Bo knocked flying, eyes shut (${thrown.story})`);
    }

    // ================================================================ into a hardened slime
    section(`${look}: Pat's charged kick bounces off Cy's harden: thrown back further and down longer`);
    // The release bounces off only if it reaches the room while Cy is still hard (HARDEN_MS from
    // when it had his harden). Judged on the room's clock (see roomClock): a ping on Cy's socket
    // before his harden (the earliest the room can have had it), one after the kick (the latest it
    // can have had the release). (On this machine's clock it was "under 700 ms between hearing the
    // harden and letting go", which a busy machine's late key or late word broke.) When the pings
    // cannot prove the release came in time, it is set up again (TRIES times), after which it is
    // not seen, which fails the run.
    // And it is a charged kick only if the release reaches the room within CHARGE_HOLD_MS of the
    // press: the room keeps a charge no longer (LobbyCore.charging), and a later release is a plain
    // kick. A ping on Ada's socket before the key goes down is the earliest the room can have had
    // the press. (In a run at load 40 the release of the fade below reached the room more than
    // 3.2 s after the press: a plain kick, which went through Ada as a plain scare.)
    let hard = null;
    let bounceInTime = false;
    let bounceSaid = "";
    const bouncedCharged = () => b?.bo === C && b.c !== undefined;
    for (let attempt = 1; attempt <= TRIES && !(bouncedCharged() || bounceInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the charged kick into the harden again: ${bounceSaid})`);
        await sleep(1200);
      }
      await rested(P, B, C);
      bo.goto(1500);
      const x1 = await walkPat(420, 1);
      cy.goto(x1 + 110);
      await sleep(400);
      at = await where();
      await watchAll([P, C], 7000);
      const mark = ada.seen.length;
      const pressFrom = await roomClock(ada);
      await pat.keyboard.down("KeyX");
      kc = await after((m) => m.t === "kc" && m.s === P, ROOM_WAIT_MS, mark);
      // A strong charge, so a long bounce (shared/bump.js, chargeBounce): Cy hardens late in it
      // and Pat lets go just after. The release is timed from the harden, not from the start of
      // the charge: a busy machine that stalls during the charge then cannot use up the harden.
      await sleep(Math.max(0, 620 - (Date.now() - (kc?.at ?? Date.now()))));
      const hardFrom = roomClock(cy);
      cy.send({ t: "slime", k: "harden" });
      hard = await after((m) => m.t === "slime" && m.s === C, ROOM_WAIT_MS, mark);
      await sleep(120);
      await pat.keyboard.up("KeyX");
      b = await after((m) => m.t === "b" && m.s === P, ROOM_WAIT_MS, mark);
      const [hardAt, kickBy] = await Promise.all([hardFrom, b ? roomClock(ada) : null]);
      const clocked = pressFrom !== null && hardAt !== null && kickBy !== null;
      bounceInTime = !!hard && clocked && kickBy < hardAt + HARDEN_MS && kickBy < pressFrom + CHARGE_HOLD_MS;
      bounceSaid = `the kick bounces off: Pat is knocked back himself (${JSON.stringify(b && { bo: b.bo, c: b.c, ke: b.ke, x: b.x, kx: b.kx })}; ${clocked ? `the room had the release at most ${kickBy - hardAt} ms after the earliest it can have had Cy's harden, which lasts ${HARDEN_MS}, and at most ${kickBy - pressFrom} ms after the press, a charge lasts ${CHARGE_HOLD_MS}` : "not clocked"}; the room said ${saidSince(mark)}; try ${attempt})`;
      // A picture of him thrown back, or lying where he landed (the frames are judged below, not the picture).
      await still("charge-bounced-off-a-hard-slime");
    }
    check(!!hard, "Cy hardens while Pat charges");
    const bounce = b?.c === undefined ? null : chargeBounce(b.c);
    const bounced = bounce === null ? null : knockLanding(b.kx, -1, (await wallNow()).wall, (await wallNow()).lit, bounce.reach);
    if (bouncedCharged() || bounceInTime) {
      check(b?.bo === C && b.ke > 0 && Math.abs(b.ke - bounce.down) <= 6, `${bounceSaid}; down ${b?.ke} ms longer (the rule has ${bounce?.down})`);
      check(b && Math.abs(b.x - bounced) <= 3 && b.kx - b.x > 230, `thrown back from ${b?.kx} to ${b?.x}, further than a kick's bounce (the rule has ${bounced}); Cy stays at ${at[C].x}`);
    } else seen(null, bounceSaid, "the room may have had the release after the harden or the charge was over");
    if (b?.bo === C) await drawnPast([P], (m) => m.t === "b" && m.bo !== undefined, STUN_MS + (b?.ke ?? 0) - GETUP_MS);
    for (const [name, page] of pages) {
      // Still lying down, eyes shut, after a plain knock would have had him up.
      const lying = await drewDuring(page, P, (m) => m.t === "b" && m.bo !== undefined, STUN_MS + 20, STUN_MS + (b?.ke ?? 0) - GETUP_MS - 40, (f) => f.knock && f.dizzy, (f) => `${f.knock ? "knocked" : "up"}${f.dizzy ? " shut" : ""}`, { ownKick: true });
      seen(b?.bo === C && b.ke > 0 ? lying.ok : bounceInTime ? false : null, `${look}: ${name} draws Pat still down after a kick's knock would be over (${calm(name) ? "less motion; " : ""}${lying.story})`);
    }

    // ================================================================ into a faded ghost
    section(`${look}: Pat's charged kick goes through Ada's fade: frozen longer than a scare`);
    // The release goes through Ada only if it reaches the room while she is faded (FADE_MS from when
    // it had her fade), and how long the room keeps Pat down is its own word, read between pings:
    // both judged on the room's clock (see roomClock). (On this machine's clock the time left was
    // set against how long ago this process heard the kick, which a busy machine's late hearing
    // made look short.) When the pings cannot prove the release came in time, it is set up again
    // (TRIES times), after which it is not seen, which fails the run. A charged kick only if the
    // release reached the room within CHARGE_HOLD_MS of the press, as the bounce above.
    let scareInTime = false;
    let scareSaid = "";
    let kickFrom = null;
    let kickBy = null;
    const scaredCharged = () => b?.sc === A && b.c !== undefined;
    for (let attempt = 1; attempt <= TRIES && !(scaredCharged() || scareInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the charged kick into the fade again: ${scareSaid})`);
        await sleep(1200);
      }
      await rested(P, A);
      cy.goto(1680);
      const x2 = await walkPat(420, 1);
      ada.goto(x2 + 110);
      await sleep(400);
      at = await where();
      await watchAll([P, A], 7000);
      const mark = ada.seen.length;
      const pressFrom = await roomClock(ada);
      await pat.keyboard.down("KeyX");
      kc = await after((m) => m.t === "kc" && m.s === P, ROOM_WAIT_MS, mark);
      const fadeFrom = await roomClock(ada);
      ada.send({ t: "fade" });
      await after((m) => m.t === "fade" && m.s === A, ROOM_WAIT_MS, mark);
      await sleep(300);
      kickFrom = await roomClock(ada);
      await pat.keyboard.up("KeyX");
      b = await after((m) => m.t === "b" && m.s === P, ROOM_WAIT_MS, mark);
      kickBy = b ? await roomClock(ada) : null;
      const clocked = pressFrom !== null && fadeFrom !== null && kickFrom !== null && kickBy !== null;
      scareInTime = clocked && kickBy < fadeFrom + FADE_MS && kickBy < pressFrom + CHARGE_HOLD_MS;
      scareSaid = `the kick passes through Ada and Pat is scared off (${JSON.stringify(b && { sc: b.sc, c: b.c, x: b.x })}; ${clocked ? `the room had the release at most ${kickBy - fadeFrom} ms after the earliest it can have had her fade, which lasts ${FADE_MS}, and at most ${kickBy - pressFrom} ms after the press, a charge lasts ${CHARGE_HOLD_MS}` : "not clocked"}; the room said ${saidSince(mark)}; try ${attempt})`;
    }
    if (scaredCharged() || scareInTime) check(b?.sc === A && b.c > 0, scareSaid);
    else seen(null, scareSaid, "the room may have had the release after the fade or the charge was over");
    if (scaredCharged()) {
      // How long the room keeps him down in all, from one look at the room: the time he has left
      // down, and the time since the room took his kick, which is what his kick's cooldown has
      // run (LobbyCore.bump: `bumpAt` and the scare's `stunUntil` from one moment; bumpView gives
      // `down` and `cool` from one other). Exact on the room's clock, with no ping around it. (It
      // was bracketed by pings around the release and the look; at load 40 those were more than
      // the 500 ms apart that tell a big scare from a plain one, and the check went unseen, which
      // fails the run.)
      // A look after he is up again still tells: his safe time after it (`safe`, IMMUNE_MS past
      // the scare) runs on from the same moment, while the cooldown does.
      const { down: downFor, safe, cool } = (await where())[P];
      const since = cool > 0 ? BUMP_COOLDOWN_MS - cool : null;
      const total = since === null ? null : downFor > 0 ? downFor + since : safe > 0 ? safe + since - IMMUNE_MS : null;
      const downSaid = `and the room keeps him down for a big scare's time, longer than a scare's (${downFor} ms left, safe ${safe} ms more, ${since} ms after the kick: ${total ?? "?"} ms in all on the room's clock; a big scare ${BIG_SCARE_MS}, a scare ${SCARE_MS})`;
      if (total !== null) check(Math.abs(total - BIG_SCARE_MS) <= 50, downSaid);
      else seen(null, downSaid, "the room looked at more than the kick's cooldown after it");
    }
    // A picture of him frozen with fright (a long freeze: well inside it).
    await still("charge-through-a-faded-ghost");
    if (scaredCharged()) await drawnPast([P], (m) => m.t === "b" && m.sc !== undefined, IMPACT_MS + SCARE_START_MS + SCARE_FREEZE_MS + BIG_SCARE_FREEZE_MS);
    for (const [name, page] of pages) {
      // Frozen, eyes wide, at where his dash ended, when a plain scare would already have him running.
      const from = IMPACT_MS + SCARE_START_MS + SCARE_FREEZE_MS + 60;
      const frozen = await drewDuring(page, P, (m) => m.t === "b" && m.sc !== undefined, from, from + BIG_SCARE_FREEZE_MS - 160, (f) => f.fright === "bigscare" && f.scared >= 0.95 && Math.abs(f.x - b.kx) <= 6, (f) => `${f.fright}:${f.scared}@${Math.round(f.x)}`, { ownKick: true });
      seen(scaredCharged() ? frozen.ok : scareInTime ? false : null, `${look}: ${name} draws Pat frozen with fright, where he kicked, past a scare's freeze (${calm(name) ? "less motion; " : ""}${frozen.story})`);
    }

    // ================================================================ speeds
    section(`${look}: a pawn, a slime and a ghost walk side by side at their own speeds; the ghost floats on when it stops; the pawn jumps highest`);
    await rested(P, A, B, C);
    await walkPat(150, 1);
    // In a line, the slowest in front, so nobody catches anybody up (a slime would shove what it walks into).
    const lane = { [B]: 300, [A]: 640, [C]: 980 };
    // (Each from where the room has it: the charged kick into Cy's hardened slime sent it sliding,
    // a move client.mjs does not follow.)
    at = await where();
    for (const c of [ada, bo, cy]) [c.x, c.rev] = [Math.round(at[c.seat].x), at[c.seat].rev];
    for (const c of [ada, bo, cy]) c.goto(lane[c.seat]);
    await sleep(500);
    // Long enough that a page drawing few frames has caught up with each piece's walk well before it ends.
    const WALK = 1600;
    await watchAll([A, B, C], WALK + 2600);
    let mark = ada.seen.length;
    const boMark = bo.seen.length;
    for (const c of [ada, bo, cy]) c.send({ t: "m", x: lane[c.seat], d: 1, r: c.rev });
    await sleep(WALK);
    at = await where();
    // Each stops where the room has it now; the ghost stops as a page's floaty ghost does, still going at full speed.
    for (const c of [bo, cy]) c.send({ t: "m", x: at[c.seat].x, d: 0, r: c.rev });
    ada.send({ t: "m", x: at[A].x, d: 0, r: ada.rev, v: 1 });
    // (Heard by another socket: a move is relayed to everyone but its sender.)
    const stopped = await bo.wait((m) => m.t === "m" && m.s === A && m.d === 0, ROOM_WAIT_MS, boMark).catch(() => null);
    await sleep(FLOAT_MS + 400);
    const rest = await where();
    for (const [c, name] of [[bo, "pawn"], [cy, "slime"]]) check(rest[c.seat].x === at[c.seat].x, `the ${name} stops where it is (${at[c.seat].x}, ${rest[c.seat].x})`);
    const drift = rest[A].x - at[A].x;
    check(stopped?.v === 1 && Math.abs(drift - (walkSpeed("ghost") * FLOAT_MS) / 2000) <= 4, `the ghost floats on ${drift} units as it stops (the rule: ${Math.round((walkSpeed("ghost") * FLOAT_MS) / 2000)})`);
    await drawnPast([A], (m) => m.t === "m" && m.d === 0 && m.v !== undefined, FLOAT_MS + 2200);
    for (const [name, page] of pages) {
      const heardGo = (await heardOn(page, (m) => m.t === "m" && m.d === 1)).at(-1)?.at ?? null;
      // Until a moment before the page heard the first of them stop (on its own clock): the walk
      // lasts until then on that page, however late it heard either word. (WALK after the go, by
      // this machine's clock, ended before the stop on a page that heard the go late.)
      const heardStop = heardGo === null ? null : ((await heardOn(page, (m) => m.t === "m" && m.d === 0)).find((m) => m.at > heardGo)?.at ?? heardGo + WALK);
      const speedOf = async (s) => {
        const path = (await pathOf(page, s)).filter((f) => heardGo !== null && f.t > heardGo + 700 && f.t < heardStop - 100);
        if (path.length < 2) return null;
        return ((path.at(-1).x - path[0].x) / (path.at(-1).t - path[0].t)) * 1000;
      };
      const speeds = { pawn: await speedOf(B), slime: await speedOf(C), ghost: await speedOf(A) };
      // Each against the others (the rule's shares), and each roughly at its own speed: a page short
      // of frames draws all three a little fast or slow alike as it catches up with the room.
      const right =
        Object.values(speeds).every((v) => v !== null) &&
        Object.entries(speeds).every(([c, v]) => Math.abs(v / walkSpeed(c) - 1) < 0.2 && Math.abs(v / speeds.slime / (walkSpeed(c) / walkSpeed("slime")) - 1) < 0.06);
      seen(Object.values(speeds).some((v) => v === null) ? null : right, `${look}: ${name} draws each walking at its own speed (${Object.entries(speeds).map(([c, v]) => `${c} ${v === null ? "?" : Math.round(v)} of ${Math.round(walkSpeed(c))}`).join(", ")})`);
      // The ghost drawn floating on past where it stopped, to where the room has it.
      // (From a while after: a page drawing few frames eases toward where the room has a piece.)
      const floating = await drewDuring(page, A, (m) => m.t === "m" && m.d === 0 && m.v !== undefined, FLOAT_MS + 900, FLOAT_MS + 2200, (f) => Math.abs(f.x - rest[A].x) <= 4);
      seen(floating.ok, `${look}: ${name} draws the ghost come to rest at ${rest[A].x}, past where it stopped (${floating.story})`);
    }
    // The jump: Bo (a pawn) and Cy (a slime) jump at once.
    // Each page's height of each jump is read from a frame it drew near the top (from 35% to 65% of
    // the jump, by the page's own start of it: at least 91% of the top), against the frames where it
    // stands. A page short of frames can draw the whole jump (520 ms) between two of them: once, in a
    // gate run, the big screen drew under 3 frames in 2.7 s and the phone none in the jump, and the
    // check, which took the highest frame of the whole watch, read that as no jump at all. A jump
    // with no frame near its top on some page is jumped again (TRIES), then not seen; a page that
    // drew frames after it heard the jump and never began it still fails.
    const jumped = new Map(pages.map(([name]) => [name, { ok: null, story: "" }]));
    for (let attempt = 1; attempt <= TRIES && [...jumped.values()].some((j) => j.ok === null); attempt++) {
      if (attempt > 1) await sleep(JUMP_MS + 300);
      await watchAll([B, C], 1200);
      mark = ada.seen.length;
      for (const c of [bo, cy]) c.send({ t: "m", x: rest[c.seat].x, d: 0, r: c.rev, j: 1 });
      await after((m) => m.t === "m" && m.s === C && m.j, ROOM_WAIT_MS, mark);
      await drawnPast([B, C], (m) => m.t === "m" && m.j !== undefined, JUMP_MS + 100);
      const relayed = [B, C].map((s) => ada.seen.slice(mark).some((m) => m.t === "m" && m.s === s && m.j));
      for (const [name, page] of pages) {
        if (jumped.get(name).ok !== null) continue;
        const heard = await heardOn(page, (m) => m.t === "m" && m.j !== undefined);
        const height = async (s) => {
          const path = await pathOf(page, s);
          const heardAt = heard.filter((m) => m.s === s).at(-1)?.at ?? null;
          // (The page begins it as it handles the word, before this watch's listener stamps it: by as
          // long as its handling takes, never a jump's length.)
          const start = path.filter((f) => heardAt !== null && f.jumpAt !== null && f.jumpAt > heardAt - JUMP_MS).at(-1)?.jumpAt ?? null;
          const after_ = heardAt === null ? [] : path.filter((f) => f.t > heardAt);
          if (start === null) return { top: null, never: after_.length > 0, story: `${path.length} frames, ${heardAt === null ? "never heard it" : `${after_.length} after it heard it, none in a jump`}` };
          const standing = path.filter((f) => f.t < start || f.t >= start + JUMP_MS);
          const near = path.filter((f) => f.t >= start + 0.35 * JUMP_MS && f.t <= start + 0.65 * JUMP_MS);
          const floor = standing.length ? Math.min(...standing.map((f) => f.rise)) : null;
          const top = near.length && floor !== null ? Math.max(...near.map((f) => f.rise)) - floor : null;
          return { top, never: false, story: `${path.length} frames, ${near.length} near the top, ${standing.length} standing` };
        };
        const [pawn, slime] = [await height(B), await height(C)];
        const story = `${Math.round(pawn.top ?? -1)} against the slime's ${Math.round(slime.top ?? -1)}; the rule: ${JUMP_HEIGHT} and ${LOW_JUMP_HEIGHT}; the pawn: ${pawn.story}; the slime: ${slime.story}; the room relayed the jumps: ${relayed.join(", ")}; jump ${attempt}`;
        // The pawn's goes higher by about the rule's share (a frame near the top is within 9% of it).
        const ok = pawn.never || slime.never || !relayed.every(Boolean) ? false : pawn.top === null || slime.top === null ? null : pawn.top > slime.top * 1.12;
        jumped.set(name, { ok, story });
      }
    }
    for (const [name] of pages) seen(jumped.get(name).ok, `${look}: ${name} draws the pawn jumping highest (${jumped.get(name).story})`);

    // ================================================================ the hook's counters
    /** A bare socket's piece stood at x, facing `face`. */
    const stand = (c, x, face) => {
      c.goto(x);
      c.send({ t: "m", x, d: face, r: c.rev });
      c.send({ t: "m", x, d: 0, r: c.rev });
    };
    /**
     * Bare sockets' pieces put at places, `[c, x, face]` each (face 0: just moved there), and the
     * room waited for until it has every one there: the room takes a long way in steps, so a piece
     * sent far is still on its way for a while (and would be in another's way meanwhile).
     */
    // (A bare socket keeps its piece's rev only from the few messages client.mjs reads: the room's
    // own view says where it has the piece after a counter moved it, and which rev to answer.)
    const placeAll = async (...spots) => {
      const now = await where();
      for (const [c] of spots) if (now[c.seat]?.rev !== undefined) [c.x, c.rev] = [Math.round(now[c.seat].x), now[c.seat].rev];
      for (const [c, x, face] of spots) face ? stand(c, x, face) : c.goto(x);
      for (let i = 0; i < 40; i++) {
        const at = await where();
        if (spots.every(([c, x]) => Math.abs(at[c.seat].x - x) <= 8)) return true;
        await sleep(150);
      }
      const at = await where();
      console.log(`  (not all placed: ${spots.map(([c, x]) => `${c.seat} at ${Math.round(at[c.seat].x)} rev ${at[c.seat].rev}, asked ${x} rev ${c.rev}`).join("; ")})`);
      return false;
    };
    /** Once a bare socket hears a message `test` passes, it sends `msg` `ms` later (a player answering what they see). */
    const answer = (c, test, msg, ms = 40) => {
      const from = c.seen.length;
      return c
        .wait(test, ROOM_WAIT_MS, from)
        .then(() => sleep(ms))
        .then(() => c.send(typeof msg === "function" ? msg() : msg))
        .catch(() => null);
    };
    /** Knocked over, as drawn: the knock under way and the body tipped well over. */
    const tipped = (f) => f.knock && Math.abs(f.tilt) > 25;
    const counterShot = (name) => still(`counter-${name}`);
    await be(ada, "robot");
    await sleep(LOOK_COOLDOWN_MS);
    const hx = Math.round(dark[0] + 40);

    /**
     * A counter to Ada's pull (ride, cannonball), tried until the room's clock can judge it (as the
     * cut below is): `setUp()` places the pieces and returns where the one she hooks stands,
     * `arm()` sets the answer going (a socket's or a page's, on hearing the pull) and returns
     * {done}, `test` picks the counter's word from the room, `right` says whether it is the counter.
     * The pull began no sooner than the room had Ada's hook (a ping before it) and her tip got there
     * (`strike`); the room had the counter by a ping sent once this process heard it. It is surely
     * in time within COUNTER_IN_TIME_MS of the pull; when that cannot be proven (a busy machine
     * heard the pull or sent the answer late, and the room rightly took it for a plain move), it is
     * set up again (TRIES times). Returns {word, inTime, when}.
     */
    async function counterToPull(name, setUp, arm, test, right) {
      let word = null;
      let inTime = false;
      let when = "";
      for (let attempt = 1; attempt <= TRIES; attempt++) {
        if (attempt > 1) {
          console.log(`     (${name} again: ${when})`);
          await sleep(1200);
        }
        const targetX = await setUp();
        const hook = { at: 0, x0: hx, dir: 1, past: [] };
        const strike = firstCatch(hook, [{ seat: 0, at: () => targetX }], 0, hookEndsAt(hook))?.t ?? null;
        mark = ada.seen.length;
        const { done } = await arm();
        const hookFrom = roomClock(ada);
        ada.send({ t: "hook" });
        await done;
        word = await after(test, ROOM_WAIT_MS, mark);
        const [from, by] = await Promise.all([hookFrom, word ? roomClock(ada) : null]);
        const most = from !== null && by !== null && strike !== null ? Math.round(by - (from + strike)) : null;
        inTime = most !== null && most <= COUNTER_IN_TIME_MS;
        when = `${JSON.stringify(word && { to: word.to, ride: word.ride, ct: word.ct, x: word.x })}; the room had it at most ${most ?? "(not clocked)"} ms after the pull began, and takes a counter until at least ${COUNTER_IN_TIME_MS}; the room said ${saidSince(mark)}; try ${attempt}`;
        if (right(word) || inTime) break;
      }
      return { word, inTime, when };
    }

    section(`${look}: ride the hook: Bo, pulled, kicks before he arrives and knocks Ada (a robot) over`);
    // (Bo is a bare socket. A page's own kick in the air, Pilot.flying, is in test/hook-counters.test.js.)
    const rides = (w) => w?.ride === 1 && w.to === A;
    const boRide = await counterToPull(
      "the ride",
      async () => {
        await rested(P, A, B);
        await walkPat(150, 1);
        await placeAll([cy, 150, 0], [bo, hx + 220, -1], [ada, hx, 1]);
        await sleep(400);
        await watchAll([A, B], 4000);
        return hx + 220;
      },
      // Bo kicks 60 ms after he hears the room pull him: before he arrives.
      async () => ({ done: answer(bo, (m) => m.t === "hk" && m.o === "pull" && m.to === B, { t: "b" }, 60) }),
      (m) => m.t === "b" && m.s === B,
      rides,
    );
    const rode = rides(boRide.word) ? boRide.word : null;
    await counterShot("ride");
    const rideSaid = `the room tells everybody Bo rode the hook and kicked Ada over (${boRide.when})`;
    if (rode || boRide.inTime) check(!!rode, rideSaid);
    else seen(null, rideSaid, "the room may have had Bo's kick after the pull and its allowance for a round trip");
    if (rode) await drawnPast([A], (m) => m.t === "b" && m.ride !== undefined, STUN_MS - GETUP_MS);
    for (const [name, page] of pages) {
      const down = rode ? await drewDuring(page, A, (m) => m.t === "b" && m.ride, IMPACT_MS + 150, STUN_MS - GETUP_MS, tipped, (f) => `${f.knock ? "knocked" : "up"}:${Math.round(f.tilt)}`) : { ok: boRide.inTime ? false : null, story: "the room said no ride" };
      seen(down.ok, `${look}: ${name} draws Ada knocked over by the flying kick (${calm(name) ? "less motion; " : ""}${down.story})`);
    }

    section(`${look}: ride the hook from a real page: Pat, pulled, kicks with his own key and knocks Ada over`);
    // Pat's page itself (Pilot.pulled, flying): it presses its move key 60 ms after it hears the
    // room pull him, through the page's own key handling, and the room hears the kick. (Bo
    // beyond him: Ada's hook meets Pat first.)
    let pxRide = 0;
    const patRide = await counterToPull(
      "the ride from Pat's page",
      async () => {
        await rested(P, A, B);
        pxRide = await walkPat(hx + 220, -1);
        await placeAll([bo, hx + 520, 0], [cy, 150, 0], [ada, hx, 1]);
        await sleep(400);
        return pxRide;
      },
      async () => {
        await pat.evaluate((p) => (window.__react = { on: { t: "hk", o: "pull", to: p }, after: 60 }), P);
        return { done: null };
      },
      (m) => m.t === "b" && m.s === P,
      rides,
    );
    const patRideSaid = `Pat's own page rode the hook: the room heard his kick in the air and Ada went over (Pat at ${pxRide}; ${patRide.when})`;
    if (rides(patRide.word) || patRide.inTime) check(rides(patRide.word), patRideSaid);
    else seen(null, patRideSaid, "the room may have had Pat's kick after the pull and its allowance for a round trip");
    await sleep(1500);

    section(`${look}: cut the line: Pat kicks Ada's chain while she pulls Bo, and Bo is freed where he is`);
    // The room takes Pat's kick as a cut until PULL_MS + COUNTER_LAG_MS after it judged the pull
    // (LobbyCore.cut): a phone's round trip is allowed for, and no more. His page kicks 40 ms after
    // it hears the pull; on a busy machine the page can hear it, or the room hear the kick, so late
    // that the room rightly takes it for a plain kick at nothing. So the cut is judged only when the
    // room's clock (see roomClock) proves the kick was in time: the pull began no sooner than the
    // room had Ada's hook and her tip got to Bo (`cutStrike`), and the room had the kick before it
    // answered a ping sent once this process heard the kick. Otherwise it is kicked again (up to
    // three times, as the tug of war); after that it is not seen, which fails the run.
    let cut = null;
    let cutRight = false;
    let cutInTime = false;
    let cutSaid = "";
    let px = 0;
    let pulledTo = null;
    for (let attempt = 1; attempt <= 3 && !(cutRight || cutInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the cut again: ${cutSaid})`);
        await sleep(1200);
      }
      await rested(P, A, B);
      // Bo just in front of Pat, as the room has Pat (his turn to face left moves him a little), so
      // Ada's hook reaches Bo first.
      px = await walkPat(hx + 250, -1);
      await placeAll([bo, px - 25, -1], [ada, hx, 1]);
      await sleep(400);
      await watchAll([B], 3000);
      mark = ada.seen.length;
      await pat.evaluate((s) => (window.__react = { on: { t: "hk", o: "pull", to: s }, after: 40 }), B);
      const cutHook = { at: 0, x0: hx, dir: 1, past: [] };
      const cutStrike = firstCatch(cutHook, [{ seat: B, at: () => px - 25 }], 0, hookEndsAt(cutHook))?.t ?? null;
      const hookBefore = roomClock(ada);
      ada.send({ t: "hook" });
      const hookFrom = await hookBefore;
      cut = await after((m) => m.t === "b" && m.s === P, 3000, mark);
      const kickBy = cut ? await roomClock(ada) : null;
      const pressed = await pat.evaluate(() => window.__react === null);
      // From the earliest the pull can have begun to the latest the room can have had the kick.
      const most = hookFrom !== null && kickBy !== null && cutStrike !== null ? kickBy - (hookFrom + cutStrike) : null;
      cutInTime = pressed && most !== null && most <= PULL_MS + COUNTER_LAG_MS;
      pulledTo = ada.seen.slice(mark).find((m) => m.t === "hk" && m.s === A)?.x ?? null;
      cutRight = cut?.cut === B && cut.by === A;
      cutSaid = `Pat's kick cuts the chain (${JSON.stringify(cut && { cut: cut.cut, by: cut.by, x: cut.x })}; the room said ${saidSince(mark)}; Pat's page pressed: ${pressed}; the room had the kick at most ${most ?? "(not clocked)"} ms after the pull began, and takes it as a cut until ${PULL_MS + COUNTER_LAG_MS}; throw ${attempt})`;
    }
    await counterShot("cut");
    if (cutRight || cutInTime) check(cutRight, cutSaid);
    else seen(null, cutSaid, "the room may have had Pat's kick after the pull and its allowance for a round trip");
    if (!cutRight) cut = null;
    if (cut) check(pulledTo !== null && Math.abs(cut.x - (px - 25)) < Math.abs(pulledTo - (px - 25)), `and Bo is set down at ${cut.x}, short of where the pull was taking him (${pulledTo})`);
    if (cut) await drawnPast([B], (m) => m.t === "b" && m.cut !== undefined, MOVED.freed.ms + 700);
    for (const [name, page] of pages) {
      const freed = cut ? await drewDuring(page, B, (m) => m.t === "b" && m.cut !== undefined, MOVED.freed.ms + 60, MOVED.freed.ms + 700, (f) => Math.abs(f.x - cut.x) <= 6) : { ok: false, story: "the page never heard it" };
      seen(cut ? freed.ok : cutInTime ? false : null, `${look}: ${name} draws Bo freed where the room set him down, ${cut?.x} (${calm(name) ? "less motion; " : ""}${freed.story})`);
    }

    section(`${look}: cannonball: Cy (a slime), pulled, hardens in the air and bowls Ada over`);
    const bowls = (w) => w?.ct === "cannon" && w.to === A;
    const cannonTry = await counterToPull(
      "the cannonball",
      async () => {
        await rested(A, C);
        await placeAll([bo, 150, 0]);
        await walkPat(150, 1);
        await placeAll([cy, hx + 220, -1], [ada, hx, 1]);
        await sleep(400);
        await watchAll([A, C], 3000);
        return hx + 220;
      },
      async () => ({ done: answer(cy, (m) => m.t === "hk" && m.o === "pull" && m.to === C, { t: "slime", k: "harden" }) }),
      (m) => m.t === "slime" && m.s === C,
      bowls,
    );
    const cannon = bowls(cannonTry.word) ? cannonTry.word : null;
    await counterShot("cannonball");
    const cannonSaid = `the room tells everybody Cy bowled Ada over (${cannonTry.when})`;
    if (cannon || cannonTry.inTime) check(!!cannon, cannonSaid);
    else seen(null, cannonSaid, "the room may have had Cy's harden after the pull and its allowance for a round trip");
    if (cannon) await drawnPast([A], (m) => m.t === "slime" && m.ct === "cannon", STUN_MS - IMPACT_MS - GETUP_MS);
    for (const [name, page] of pages) {
      const down = cannon ? await drewDuring(page, A, (m) => m.t === "slime" && m.ct === "cannon", 150, STUN_MS - IMPACT_MS - GETUP_MS, tipped, (f) => `${f.knock ? "knocked" : "up"}:${Math.round(f.tilt)}`) : { ok: cannonTry.inTime ? false : null, story: "the room said no cannonball" };
      seen(down.ok, `${look}: ${name} draws Ada bowled over (${calm(name) ? "less motion; " : ""}${down.story})`);
    }

    section(`${look}: steal and tug of war: Cy (now a robot) and Ada both hook Bo`);
    await be(cy, "robot");
    await sleep(LOOK_COOLDOWN_MS);
    // Cy throws a while after Ada: his tip reaches Bo in the air on Ada's chain.
    // Which throws do that is worked out by the room's own rules (shared/robot.js), from where the
    // three stand: Ada's tip reaches Bo, the room pulls him HOOK_LATE_MS later for PULL_MS, carrying
    // him away from Cy, and Cy's tip must reach him from Ada's catch until he lands, but not within
    // TUG_MS of hers (that is a tug of war). With the room on time that is a throw about 160 to 300
    // ms after Ada's (a room that judges late only widens it): one sooner makes a tug, one later
    // finds him set down. (A fixed 60 to 360 ms, worked by hand without Bo's flight away from Cy,
    // once judged a throw 300 to 321 ms after hers a steal: the room said miss. Without the tug, a
    // throw 120 to 147 ms after hers was judged one: the room said tug.)
    // Each hook is known only to lie between the pings around it (see roomClock), and on a busy
    // machine the sleep between them can run long: the steal is judged only when every moment the
    // pings allow is a steal's, and otherwise thrown again (up to three times, as the tug of war).
    const stealsAfter = (lag, [adaX, boX, cyX]) => {
      const adaHook = { at: 0, x0: adaX, dir: 1, past: [] };
      const struck = firstCatch(adaHook, [{ seat: B, at: () => boX }], 0, hookEndsAt(adaHook));
      if (!struck) return false;
      const pull = { from: boX, to: adaX + HOOK_HOLD, at: struck.t + HOOK_LATE_MS };
      const boAt = (t) => (t <= pull.at ? pull.from : t <= pull.at + PULL_MS ? pullAt(pull, t) : pull.to);
      const cyHook = { at: lag, x0: cyX, dir: -1, past: [] };
      // As the room judges Ada's catch, before it pulls Bo (LobbyCore.tugWith): a tip of Cy's that
      // reaches Bo where he stands within TUG_MS of hers makes a tug of war, not a steal.
      const meets = firstCatch(cyHook, [{ seat: B, at: () => boX }], lag, hookEndsAt(cyHook));
      if (meets && Math.abs(meets.t - struck.t) <= TUG_MS) return false;
      const caught = firstCatch(cyHook, [{ seat: B, at: boAt }], lag, pull.at + PULL_MS);
      return !!caught && caught.t >= struck.t;
    };
    /** Whether every lag from `lo` to `hi` (ms) is a steal's. */
    const allSteal = (lo, hi, spots) => {
      for (let lag = lo; lag < hi; lag += 5) if (!stealsAfter(lag, spots)) return false;
      return stealsAfter(hi, spots);
    };
    let stolen = null;
    let stealRight = false;
    let notLate = false;
    let stealSaid = "";
    for (let attempt = 1; attempt <= 3 && !(stealRight || notLate); attempt++) {
      if (attempt > 1) {
        console.log(`     (the steal again: ${stealSaid})`);
        await sleep(1200);
      }
      await rested(A, B, C);
      await placeAll([ada, hx, 1], [bo, hx + 220, -1], [cy, hx + 380, -1]);
      await sleep(400);
      await watchAll([B], 3500);
      const placed = await where();
      const spots = [A, B, C].map((s) => placed[s].x);
      mark = ada.seen.length;
      const adaThrown = roomClock(ada);
      ada.send({ t: "hook" });
      const adaThrownAfter = roomClock(ada);
      // About the middle of the window (the pings around the throws add a little).
      await sleep(215);
      const cyThrown = roomClock(cy);
      cy.send({ t: "hook" });
      const cyThrownAfter = roomClock(cy);
      const [adaAt, adaAtLatest, cyAt, cyAtLatest] = await Promise.all([adaThrown, adaThrownAfter, cyThrown, cyThrownAfter]);
      const known = ![adaAt, adaAtLatest, cyAt, cyAtLatest].includes(null);
      const lateBy = known ? `${cyAt - adaAtLatest} to ${cyAtLatest - adaAt}` : "an unknown time";
      notLate = known && allSteal(cyAt - adaAtLatest, cyAtLatest - adaAt, spots);
      stolen = await after((m) => m.t === "hk" && m.s === C && m.o !== "jumped", 3000, mark);
      stealRight = stolen?.o === "pull" && stolen.to === B && stolen.st === A;
      stealSaid = `Cy's hook takes Bo off Ada's chain: the later hook takes it (${JSON.stringify(stolen && { o: stolen.o, to: stolen.to, st: stolen.st, x: stolen.x })}; the room had Cy's hook ${lateBy} ms after Ada's; placed at ${JSON.stringify(placed.map((m) => m && Math.round(m.x)))}; thrown ${ada.seen.slice(mark).filter((m) => m.t === "hook").map((m) => `${m.s} from ${m.x} facing ${m.f}`).join(", ")}; the room said ${saidSince(mark)}; throw ${attempt})`;
    }
    await counterShot("steal");
    if (stealRight || notLate) check(stealRight, stealSaid);
    else seen(null, stealSaid, "the room may have had Cy's hook too soon or too long after Ada's for a steal");
    if (stealRight) await drawnPast([B], (m) => m.t === "hk" && m.st !== undefined, PULL_MS + 800);
    for (const [name, page] of pages) {
      // Drawn only when the room said it was a steal: a miss or a plain pull is no steal to draw.
      const taken = stealRight ? await drewDuring(page, B, (m) => m.t === "hk" && m.st !== undefined, PULL_MS + 80, PULL_MS + 800, (f) => Math.abs(f.x - stolen.x) <= 6) : { ok: false, story: "the room said no steal" };
      seen(stealRight ? taken.ok : notLate ? false : null, `${look}: ${name} draws Bo taken over to Cy, at ${stolen?.x} (${calm(name) ? "less motion; " : ""}${taken.story})`);
    }
    // Ada and Cy the same way from Bo, throwing together: their tips reach him at once.
    // Each hook is known only to lie between the pings around it on its own socket (see roomClock),
    // and on a busy machine those can be far apart. The tug is judged only when even the furthest
    // apart the pings allow is within a tug's window: hooks that may have been handled further apart
    // were perhaps not thrown at once, however they were sent, so they prove nothing either way and
    // the throw is made again (up to three times; after that it is not seen, which fails the run).
    let tug = null;
    let tugged = false;
    let atOnce = false;
    let tugSaid = "";
    for (let attempt = 1; attempt <= 3 && !(tugged || atOnce); attempt++) {
      if (attempt > 1) {
        console.log(`     (the tug of war again: ${tugSaid})`);
        await sleep(1200);
      }
      await rested(A, B, C);
      await placeAll([ada, hx, 1], [bo, hx + 220, -1], [cy, hx + 440, -1]);
      await sleep(400);
      await watchAll([B], 3000);
      mark = ada.seen.length;
      // Both pings first, then both hooks back to back, then both pings again: nothing of this
      // process between the two hooks.
      const before = [roomClock(ada), roomClock(cy)];
      ada.send({ t: "hook" });
      cy.send({ t: "hook" });
      const [adaBefore, cyBefore, adaAfter, cyAfter] = await Promise.all([...before, roomClock(ada), roomClock(cy)]);
      const clocked = ![adaBefore, adaAfter, cyBefore, cyAfter].includes(null);
      const least = clocked ? Math.max(0, cyBefore - adaAfter, adaBefore - cyAfter) : 0;
      const most = clocked ? Math.max(cyAfter - adaBefore, adaAfter - cyBefore) : 0;
      const apart = least === most ? `${least}` : `${least} to ${most}`;
      atOnce = most < TUG_MS - 30;
      tug = await after((m) => m.t === "hk" && m.o === "tug", 3000, mark);
      // (Each robot's word on it comes in the same wake-up of the room.)
      await sleep(300);
      const both = ada.seen.slice(mark).filter((m) => m.t === "hk" && m.o === "tug");
      tugged = !!tug && both.length === 2 && both.every((m) => m.to === B && m.x === tug.x) && new Set(both.map((m) => m.s)).size === 2;
      tugSaid = `Ada and Cy hook Bo at once: a tug of war, and Bo stays where he is (${JSON.stringify(both.map((m) => ({ s: m.s, to: m.to, x: m.x })))}; the room handled the hooks ${apart} ms apart, a tug's window is ${TUG_MS}; the room said ${saidSince(mark)}; at ${JSON.stringify((await where()).map((m) => m && Math.round(m.x)))}; throw ${attempt})`;
    }
    await counterShot("tug-of-war");
    if (tugged || atOnce) check(tugged, tugSaid);
    else seen(null, tugSaid, "the room may have handled the two hooks too far apart for a tug of war");
    if (tug) await drawnPast([B], (m) => m.t === "hk" && m.o === "tug", TUG_HOLD_MS - 140);
    for (const [name, page] of pages) {
      const held = tug ? await drewDuring(page, B, (m) => m.t === "hk" && m.o === "tug", 120, TUG_HOLD_MS - 140, (f) => f.fright === "tug" && f.stretch > 1.15 && Math.abs(f.x - tug.x) <= 6, (f) => `${f.fright}:${f.stretch.toFixed(2)}@${Math.round(f.x)}`) : { ok: false, story: "the page never heard it" };
      seen(tug ? held.ok : atOnce ? false : null, `${look}: ${name} draws Bo stretched between the two chains where he stood (${calm(name) ? "less motion; " : ""}${held.story})`);
    }

    section(`${look}: plant: Cy goes up on his legs as Ada's hook lands, and Ada is dragged to him`);
    // Cy's legs go up first, then Ada's hook leaves, each between pings on its own socket (see
    // roomClock): the room's clock says when it had each. Her tip reaches him `plantStrike` ms after
    // it had her hook; it plants when his legs are up then (STILT_MS from when it had them) and the
    // room had them by HOOK_LATE_MS after the tip got there. Sent back to back, the two once reached
    // the room so far apart on a busy machine that it had pulled Cy before it heard his legs (and
    // rightly refused them: "Not while you are knocked over."). So the plant is judged only when
    // every moment the pings allow is a plant's, and otherwise thrown again (up to three times, as
    // the tug of war); after that it is not seen, which fails the run.
    const plantHook = { at: 0, x0: hx, dir: 1, past: [] };
    const plantStrike = firstCatch(plantHook, [{ seat: C, at: () => hx + 220 }], 0, hookEndsAt(plantHook))?.t ?? 0;
    let plant = null;
    let planted = false;
    let inTime = false;
    let plantSaid = "";
    for (let attempt = 1; attempt <= 3 && !(planted || inTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the plant again: ${plantSaid})`);
        await sleep(1200);
      }
      await rested(A, C);
      await placeAll([bo, 150, 0], [ada, hx, 1], [cy, hx + 220, -1]);
      await sleep(400);
      await watchAll([A, C], 3000);
      mark = ada.seen.length;
      const cyFrom = cy.seen.length;
      const cyBefore = roomClock(cy);
      cy.send({ t: "stilts" });
      const cyAfter = roomClock(cy);
      const adaBefore = roomClock(ada);
      ada.send({ t: "hook" });
      const adaAfter = roomClock(ada);
      const [legsFrom, legsBy, hookFrom, hookBy] = await Promise.all([cyBefore, cyAfter, adaBefore, adaAfter]);
      const clocked = ![legsFrom, legsBy, hookFrom, hookBy].includes(null) && plantStrike > 0;
      // The tip gets to Cy at the latest before his legs come down, and at the earliest no more
      // than HOOK_LATE_MS before the room had them.
      inTime = clocked && hookBy + plantStrike < legsFrom + STILT_MS && hookFrom + plantStrike + HOOK_LATE_MS >= legsBy;
      const when = clocked ? `the room had his legs at ${legsFrom - hookFrom} to ${legsBy - hookFrom} ms and her tip reached him ${plantStrike} to ${hookBy - hookFrom + plantStrike} ms from her hook; his legs are up ${STILT_MS}` : "not clocked";
      await after((m) => m.t === "stilts" && m.s === C, 3000, mark);
      plant = await after((m) => m.t === "hk" && m.s === A && m.o !== "jumped", 3000, mark);
      planted = plant?.o === "plant" && plant.to === C && plant.x > hx + 60;
      plantSaid = `Cy holds his ground and Ada is dragged to him (${JSON.stringify(plant && { o: plant.o, to: plant.to, x: plant.x })}; ${when}; the room said ${saidSince(mark)}; to Cy: ${cy.seen.slice(cyFrom).filter((m) => /-no$|^no$|err/.test(m.t)).map((m) => `${m.t}:${m.why}`).join(" ")}; throw ${attempt})`;
    }
    await counterShot("plant");
    if (planted || inTime) check(planted, plantSaid);
    else seen(null, plantSaid, "the room may have had Ada's hook too long after Cy's legs for a plant");
    // The drawing is judged only on a plant the room said.
    if (!planted) plant = null;
    if (plant) await drawnPast([A, C], (m) => m.t === "hk" && m.o === "plant", PULL_MS + 600);
    for (const [name, page] of pages) {
      const dragged = plant ? await drewDuring(page, A, (m) => m.t === "hk" && m.o === "plant", PULL_MS + 60, PULL_MS + 600, (f) => Math.abs(f.x - plant.x) <= 6) : { ok: false, story: "the page never heard it" };
      seen(plant ? dragged.ok : inTime ? false : null, `${look}: ${name} draws Ada dragged to Cy, at ${plant?.x} (${calm(name) ? "less motion; " : ""}${dragged.story})`);
      // Legs out: world units in the flat look, a share of their reach in 3D.
      const up = plant ? await drewDuring(page, C, (m) => m.t === "hk" && m.o === "plant", 60, 500, (f) => (look === "3d" ? f.legs > 0.5 : f.legs > 30)) : { ok: false, story: "the page never heard it" };
      seen(plant ? up.ok : inTime ? false : null, `${look}: ${name} draws Cy up on his legs as he holds (${up.story})`);
    }

    section(`${look}: the empty hook: Bo (now a ghost), pulled, fades and slips the hook; Ada is spooked`);
    await be(bo, "ghost");
    await sleep(LOOK_COOLDOWN_MS);
    // Bo fades 60 ms after he hears the pull, and a ping after the fade tells the room's clock at it
    // (see roomClock); another before and after Ada's hook says when the room had the hook.
    // The room cannot have pulled Bo before its hook's tip reached him and its allowance for the
    // network (HOOK_LATE_MS) passed: the earliest a pull can have begun, on the room's clock. A fade
    // the room handled by the time that pull is over (PULL_MS, with a little slack) found Bo at the
    // end of it: he slipped nothing short of it. This process hears the pull as late as the machine
    // lets it (a pull is 260 ms), so only the room's clock can say that the fade was in time; one
    // that may have come too late proves nothing, and the hook is thrown again (up to three times).
    let empty = null;
    let emptyPull = null;
    let slipRight = false;
    let slipShort = false;
    let fadeInTime = false;
    let slipSaid = "";
    for (let attempt = 1; attempt <= 3 && (attempt === 1 || (slipRight && !slipShort && !fadeInTime)); attempt++) {
      if (attempt > 1) {
        console.log(`     (the empty hook again: ${slipSaid})`);
        await sleep(1200);
      }
      await rested(A, B);
      await placeAll([cy, 1780, 0], [ada, hx, 1], [bo, hx + 220, -1]);
      await sleep(400);
      await watchAll([A, B], 3000);
      mark = ada.seen.length;
      const boFrom = bo.seen.length;
      const fadeGo = bo
        .wait((m) => m.t === "hk" && m.o === "pull" && m.to === B, ROOM_WAIT_MS, bo.seen.length)
        .then(() => sleep(60))
        .then(() => (bo.send({ t: "fade" }), roomClock(bo)))
        .catch(() => null);
      const hookFrom = roomClock(ada);
      ada.send({ t: "hook" });
      const hookTo = roomClock(ada);
      const [fadedBy, hookedFrom] = await Promise.all([fadeGo, hookFrom]);
      await hookTo;
      empty = await after((m) => m.t === "fade" && m.s === B, 3000, mark);
      emptyPull = ada.seen.slice(mark).find((m) => m.t === "hk" && m.s === A)?.x ?? null;
      const hookHeld = { at: hookedFrom, x0: ada.x, dir: 1 };
      const tipMet = firstCatch(hookHeld, [{ seat: B, at: () => bo.x }], hookedFrom, hookEndsAt(hookHeld));
      const pullEnds = tipMet && hookedFrom !== null ? tipMet.t + HOOK_LATE_MS + PULL_MS : null;
      fadeInTime = fadedBy !== null && pullEnds !== null && fadedBy <= pullEnds - 30;
      slipShort = !!empty && Math.abs(empty.gx - (hx + 220)) < Math.abs((emptyPull ?? hx) - (hx + 220));
      slipRight = empty?.ct === "empty" && empty.to === A;
      // What the room said meanwhile, and anything it refused Ada or Bo: when nothing came of the
      // hook at all, this is what says why.
      const refused = [ada, bo].flatMap((c) => c.seen.slice(c === ada ? mark : boFrom).filter((m) => /-no$|^no$|err/.test(m.t)).map((m) => `${c === ada ? "Ada" : "Bo"} ${m.t}:${m.why}`));
      slipSaid = `Bo slips the hook at ${empty?.gx}, short of ${emptyPull}, and Ada is spooked (${JSON.stringify(empty && { ct: empty.ct, gx: empty.gx, to: empty.to, x: empty.x })}; the room handled the fade by ${fadedBy}, the pull ends by ${pullEnds} at the earliest; the room said ${saidSince(mark)}${refused.length ? `; refused: ${refused.slice(-4).join(" ")}` : ""}; throw ${attempt})`;
    }
    await counterShot("empty-hook");
    if (slipRight && !slipShort && !fadeInTime) seen(null, slipSaid, "the room handled the fade after the pull was over");
    else check(slipRight && slipShort, slipSaid);
    if (empty) await drawnPast([A, B], (m) => m.t === "fade" && m.ct === "empty", MOVED.freed.ms + 700);
    for (const [name, page] of pages) {
      const slipped = await drewDuring(page, B, (m) => m.t === "fade" && m.ct === "empty", MOVED.freed.ms + 60, MOVED.freed.ms + 700, (f) => Math.abs(f.x - empty.gx) <= 6);
      seen(empty ? slipped.ok : false, `${look}: ${name} draws Bo where he slipped the hook, ${empty?.gx} (${calm(name) ? "less motion; " : ""}${slipped.story})`);
      const spooked = await drewDuring(page, A, (m) => m.t === "fade" && m.ct === "empty", 40, 160, (f) => f.fright === "spook" && f.scared > 0.3, (f) => `${f.fright}:${f.scared}`);
      seen(empty ? spooked.ok : false, `${look}: ${name} draws Ada spooked, eyes wide (${calm(name) ? "less motion; " : ""}${spooked.story})`);
    }
    // ================================================================ the touch counters
    section(`${look}: ghosts that meet: Ada and Bo, both ghosts, faded, drift into each other and pop solid`);
    await be(ada, "ghost");
    await sleep(LOOK_COOLDOWN_MS);
    // They pop only if they meet while both are still faded (FADE_MS from when the room had each
    // fade). Judged on the room's clock (see roomClock): a ping on each socket before its fade (the
    // earliest the room can have had it), one on each after its drift (the latest the drift began),
    // and the time two ghosts take to close the gap. When those cannot prove they met in time (a
    // busy machine held a word back), it is set up again (TRIES times), after which it is not seen,
    // which fails the run.
    const meetIn = (200 / (2 * walkSpeed("ghost"))) * 1000;
    const popsAB = (m) => !!m && [m.s, m.to].sort().join() === [A, B].sort().join();
    let pop = null;
    let popInTime = false;
    let popSaid = "";
    for (let attempt = 1; attempt <= TRIES && !(popsAB(pop) || popInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the ghosts meeting again: ${popSaid})`);
        await sleep(1200);
      }
      await rested(A, B);
      await placeAll([cy, 1780, 0], [ada, hx, 1], [bo, hx + 200, -1]);
      await sleep(400);
      mark = ada.seen.length;
      const fadesFrom = [roomClock(ada), roomClock(bo)];
      ada.send({ t: "fade" });
      bo.send({ t: "fade" });
      await after((m) => m.t === "fade" && m.s === B, ROOM_WAIT_MS, mark);
      await watchAll([A, B], 3000);
      // Both drift toward each other, and their phones say nothing more: the room sees them meet.
      ada.send({ t: "m", x: hx, d: 1, r: ada.rev });
      bo.send({ t: "m", x: hx + 200, d: -1, r: bo.rev });
      const driftsBy = [roomClock(ada), roomClock(bo)];
      pop = await after((m) => m.t === "pop", ROOM_WAIT_MS, mark);
      for (const c of [ada, bo]) c.send({ t: "m", x: c.x, d: 0, r: c.rev });
      const [adaFade, boFade, adaDrift, boDrift] = await Promise.all([...fadesFrom, ...driftsBy]);
      const clocked = ![adaFade, boFade, adaDrift, boDrift].includes(null);
      const latest = clocked ? Math.max(adaDrift, boDrift) + meetIn - Math.min(adaFade, boFade) : null;
      popInTime = clocked && latest < FADE_MS;
      popSaid = `the room sees them meet and both pop solid (${JSON.stringify(pop && { s: pop.s, to: pop.to, x: pop.x, ox: pop.ox })}; ${clocked ? `they met at most ${Math.round(latest)} ms after the earliest fade, which lasts ${FADE_MS}` : "not clocked"}; the room said ${saidSince(mark)}; try ${attempt})`;
    }
    await counterShot("ghosts-meet");
    if (popsAB(pop) || popInTime) check(popsAB(pop), popSaid);
    else seen(null, popSaid, "the room may have had them meet after a fade was over");
    if (pop) {
      const solid = await where();
      check(!(solid[A].faded > 0) && !(solid[B].faded > 0), "and neither is faded any more: each has its vote back");
      await drawnPast([A, B], (m) => m.t === "pop", 200);
    }
    for (const [name, page] of pages) {
      for (const [s, who] of [[A, "Ada"], [B, "Bo"]]) {
        const popped = pop ? await drewDuring(page, s, (m) => m.t === "pop", 30, 200, (f) => f.fright === "pop" && f.scared > 0.2, (f) => `${f.fright}:${f.scared}`) : { ok: popInTime ? false : null, story: "the room said no pop" };
        seen(popped.ok, `${look}: ${name} draws ${who} popped solid with a start (${calm(name) ? "less motion; " : ""}${popped.story})`);
      }
    }

    section(`${look}: boo the stilts: Bo (a ghost, faded) drifts through Ada (a robot) up on her legs, and she topples`);
    await be(ada, "robot");
    await sleep(LOOK_COOLDOWN_MS);
    // She topples only if the boo reaches the room while her legs are up (STILT_MS) and Bo is still
    // faded (FADE_MS). Judged on the room's clock (see roomClock): a ping before each of those (the
    // earliest the room can have had it) and one after the boo on Bo's socket (the latest it can
    // have had the boo). (Bo's drift is followed by looking at the room from here, which a busy
    // machine can make slow.) When those cannot prove the boo came in time, it is set up again
    // (TRIES times), after which it is not seen, which fails the run.
    let topple = null;
    let toppleInTime = false;
    let toppleSaid = "";
    for (let attempt = 1; attempt <= TRIES && !(topple?.tp === 1 || toppleInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the boo again: ${toppleSaid})`);
        await sleep(1200);
      }
      await rested(A, B);
      await placeAll([ada, hx + 200, -1], [bo, hx, 1]);
      await sleep(400);
      await watchAll([A], 3000);
      mark = ada.seen.length;
      const fadeFrom = roomClock(bo);
      bo.send({ t: "fade" });
      await after((m) => m.t === "fade" && m.s === B, ROOM_WAIT_MS, mark);
      const legsFrom = roomClock(ada);
      ada.send({ t: "stilts" });
      await after((m) => m.t === "stilts" && m.s === A, ROOM_WAIT_MS, mark);
      // Bo drifts on through her; his phone says so as it reaches her (a boo: main.js, drift), and
      // the room judges it.
      bo.send({ t: "m", x: hx, d: 1, r: bo.rev });
      for (let i = 0; i < 40; i++) {
        const at = await where();
        if (Math.abs(at[B].x - at[A].x) <= SPOOK_REACH - 6) break;
        await sleep(30);
      }
      bo.send({ t: "boo", to: A });
      const booBy = roomClock(bo);
      topple = await after((m) => m.t === "spook" && m.to === A, ROOM_WAIT_MS, mark);
      bo.send({ t: "m", x: bo.x, d: 0, r: bo.rev });
      const [fadeAt, legsAt, booAt] = await Promise.all([fadeFrom, legsFrom, booBy]);
      const clocked = ![fadeAt, legsAt, booAt].includes(null);
      toppleInTime = clocked && booAt < legsAt + STILT_MS && booAt < fadeAt + FADE_MS;
      toppleSaid = `Ada, up on her legs, topples (${JSON.stringify(topple && { to: topple.to, tp: topple.tp, x: topple.x })}; ${clocked ? `the room had the boo at most ${booAt - legsAt} ms after the earliest it can have had her legs (up ${STILT_MS}) and ${booAt - fadeAt} after his fade (${FADE_MS})` : "not clocked"}; the room said ${saidSince(mark)}; try ${attempt})`;
    }
    await counterShot("boo-the-stilts");
    if (topple?.tp === 1 || toppleInTime) check(topple?.tp === 1, toppleSaid);
    else seen(null, toppleSaid, "the room may have had the boo after her legs came down or his fade was over");
    if (topple?.tp === 1) await drawnPast([A], (m) => m.t === "spook" && m.tp !== undefined, STUN_MS - IMPACT_MS - GETUP_MS);
    for (const [name, page] of pages) {
      const down = topple?.tp === 1 ? await drewDuring(page, A, (m) => m.t === "spook" && m.tp, 150, STUN_MS - IMPACT_MS - GETUP_MS, tipped, (f) => `${f.knock ? "knocked" : "up"}:${Math.round(f.tilt)} legs ${Math.round(f.legs)}`) : { ok: toppleInTime ? false : null, story: "the room said no topple" };
      seen(down.ok, `${look}: ${name} draws Ada toppled off her legs (${calm(name) ? "less motion; " : ""}${down.story})`);
    }

    section(`${look}: dominoes: Pat kicks Bo into Ada, and she goes over too`);
    await be(bo, "pawn");
    await sleep(LOOK_COOLDOWN_MS);
    await rested(P, A, B);
    const kx = await walkPat(hx, 1);
    await placeAll([bo, kx + 90, -1], [ada, kx + 200, -1]);
    await sleep(400);
    await watchAll([A, B], 3000);
    mark = ada.seen.length;
    await pat.keyboard.press("KeyX");
    const domino = await after((m) => m.t === "b" && m.s === P, 3000, mark);
    await counterShot("dominoes");
    check(domino?.to === B && domino.dm?.to === A && domino.dm.at > IMPACT_MS, `Pat's kick throws Bo into Ada, who goes over as he reaches her (${JSON.stringify(domino && { to: domino.to, dm: domino.dm })})`);
    if (domino?.dm) await drawnPast([A], (m) => m.t === "b" && m.dm !== undefined, domino.dm.at + STUN_MS - IMPACT_MS - GETUP_MS);
    for (const [name, page] of pages) {
      // Standing until Bo reaches her, then over.
      const before = await drewDuring(page, A, (m) => m.t === "b" && m.dm, 0, (domino?.dm?.at ?? 0) - 30, (f) => !tipped(f), (f) => `${Math.round(f.tilt)}`, { ownKick: true });
      const after_ = await drewDuring(page, A, (m) => m.t === "b" && m.dm, (domino?.dm?.at ?? 0) + 150, (domino?.dm?.at ?? 0) + STUN_MS - IMPACT_MS - GETUP_MS, tipped, (f) => `${f.knock ? "knocked" : "up"}:${Math.round(f.tilt)}`, { ownKick: true });
      seen(domino?.dm ? (before.ok === false ? false : after_.ok) : false, `${look}: ${name} draws Ada standing until Bo reaches her, then knocked over (${calm(name) ? "less motion; " : ""}before: ${before.story}; after: ${after_.story})`);
    }

    section(`${look}: the curling stone: Pat's charged kick sends Cy (a hardened slime) sliding into Bo, who votes in a light`);
    await be(cy, "slime");
    await sleep(LOOK_COOLDOWN_MS);
    // Bo in the middle of a lit pool with dark before it for Pat and Cy (and the stone's way past it).
    const lightNow = (x) => start.wall.pools.some((p) => start.lit.includes(p.i) && Math.abs(x - p.x) <= p.half);
    const pool = start.wall.pools.filter((p) => start.lit.includes(p.i)).find((p) => !lightNow(p.x - p.half - 240) && !lightNow(p.x - p.half - 150) && p.x - p.half - 240 > 130);
    // The release makes a stone only if it reaches the room while Cy is still hard (HARDEN_MS):
    // judged on the room's clock, as the bounce off a harden above. (Timed on this machine's clock,
    // 700 ms from hearing the charge, a busy machine's late key found him soft again.)
    let curl = null;
    let curlInTime = false;
    let curlSaid = "";
    for (let attempt = 1; attempt <= TRIES && !(curl?.cu?.s === C || curlInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the curling stone again: ${curlSaid})`);
        await sleep(1200);
      }
      await rested(P, A, B, C);
      await placeAll([ada, 1780, 0], [bo, Math.round(pool.x), -1]);
      const sx0 = await walkPat(Math.round(pool.x - pool.half - 240), 1);
      await placeAll([cy, sx0 + 90, -1]);
      await sleep(500);
      await watchAll([B, C], 4000);
      mark = ada.seen.length;
      await pat.keyboard.down("KeyX");
      const kc2 = await after((m) => m.t === "kc" && m.s === P, ROOM_WAIT_MS, mark);
      await sleep(300);
      const hardFrom = roomClock(cy);
      cy.send({ t: "slime", k: "harden" });
      await after((m) => m.t === "slime" && m.s === C, ROOM_WAIT_MS, mark);
      await sleep(Math.max(0, 700 - (Date.now() - (kc2?.at ?? Date.now()))));
      await pat.keyboard.up("KeyX");
      curl = await after((m) => m.t === "b" && m.s === P, ROOM_WAIT_MS, mark);
      const [hardAt, kickBy] = await Promise.all([hardFrom, curl ? roomClock(ada) : null]);
      const clocked = hardAt !== null && kickBy !== null;
      curlInTime = clocked && kickBy < hardAt + HARDEN_MS;
      curlSaid = `the stone slides and knocks Bo over (${JSON.stringify(curl && { bo: curl.bo, c: curl.c, cu: curl.cu, cv: curl.cv })}; ${clocked ? `the room had the release at most ${kickBy - hardAt} ms after the earliest it can have had Cy's harden, which lasts ${HARDEN_MS}` : "not clocked"}; the room said ${saidSince(mark)}; try ${attempt})`;
    }
    await counterShot("curling-stone");
    if (curl?.cu?.s === C || curlInTime) {
      check(curl?.cu?.s === C && curl.cv?.to === B, curlSaid);
      check(curl && !lightNow(curl.cv?.x) && !lightNow(curl.cu?.x) && curl.cu?.x > pool.x, `Bo is knocked out of the light, and the stone slides on past it into the dark (${curl?.cv?.x}, ${curl?.cu?.x}; the light ${Math.round(pool.x - pool.half)} to ${Math.round(pool.x + pool.half)})`);
    } else {
      seen(null, curlSaid, "the room may have had the release after the harden was over");
      curl = null;
    }
    if (curl?.cu) await drawnPast([B, C], (m) => m.t === "b" && m.cu !== undefined, Math.max(IMPACT_MS + CURL_MS + 900, (curl.cv?.at ?? 0) + STUN_MS - IMPACT_MS - GETUP_MS));
    for (const [name, page] of pages) {
      const sliding = await drewDuring(page, C, (m) => m.t === "b" && m.cu, IMPACT_MS + 60, IMPACT_MS + CURL_MS - 60, (f) => f.fright === "curl", (f) => `${f.fright}@${Math.round(f.x)}`, { ownKick: true });
      seen(curl ? sliding.ok : curlInTime ? false : null, `${look}: ${name} draws Cy sliding as a stone (${calm(name) ? "less motion; " : ""}${sliding.story})`);
      const rested_ = await drewDuring(page, C, (m) => m.t === "b" && m.cu, IMPACT_MS + CURL_MS + 80, IMPACT_MS + CURL_MS + 900, (f) => Math.abs(f.x - curl.cu.x) <= 6, undefined, { ownKick: true });
      seen(curl ? rested_.ok : curlInTime ? false : null, `${look}: ${name} draws the stone come to rest where the room put it, ${curl?.cu?.x} (${rested_.story})`);
      const knocked_ = await drewDuring(page, B, (m) => m.t === "b" && m.cv, (curl?.cv?.at ?? 0) + 150, (curl?.cv?.at ?? 0) + STUN_MS - IMPACT_MS - GETUP_MS, tipped, (f) => `${f.knock ? "knocked" : "up"}:${Math.round(f.tilt)}`, { ownKick: true });
      seen(curl ? knocked_.ok : curlInTime ? false : null, `${look}: ${name} draws Bo knocked over as the stone reaches him (${calm(name) ? "less motion; " : ""}${knocked_.story})`);
    }

    section(`${look}: the slimes: Bo (now a slime, hard) walks into Cy (soft) and is swallowed; both soft, they stick`);
    await be(bo, "slime");
    await sleep(LOOK_COOLDOWN_MS);
    await rested(B, C);
    await walkPat(150, 1);
    for (const kind of ["swallow", "stick"]) {
      // What they do when they meet depends on what each still is then: Cy soft for ABSORB_MS from
      // the room's absorb, taken only within ABSORB_TURN_MS of his harden; Bo hard for HARDEN_MS
      // (a swallow) or soft for ABSORB_MS too (they stick). Judged on the room's clock (see
      // roomClock): pings on each socket before and after its moves, and one after the meeting.
      // (A fixed 300 ms between the harden and the absorb, then a walk, both by this machine's
      // clock, could find a state over on a busy machine.) When those cannot prove both were still
      // what they should be, it is set up again (TRIES times), after which it is not seen, which
      // fails the run.
      const kindSaid = kind === "swallow" ? "Cy swallows Bo and spits him out the far side" : "Bo and Cy stick together, then come apart";
      let goo = null;
      let gooInTime = false;
      let gooSaid = "";
      for (let attempt = 1; attempt <= TRIES && !(goo?.k === kind || gooInTime); attempt++) {
        if (attempt > 1) {
          console.log(`     (the slimes again: ${gooSaid})`);
          await sleep(1200);
        }
        await rested(B, C);
        await placeAll([cy, hx + 60, 1], [bo, hx + 220, -1]);
        await sleep(400);
        await watchAll([B, C], 3000);
        mark = ada.seen.length;
        // Cy goes soft (a press held: the harden turned); Bo hardens, or goes soft too.
        const cyHardFrom = roomClock(cy);
        cy.send({ t: "slime", k: "harden" });
        const boHardFrom = roomClock(bo);
        bo.send({ t: "slime", k: "harden" });
        await sleep(300);
        const cyAbsorbFrom = roomClock(cy);
        cy.send({ t: "slime", k: "absorb" });
        const cyAbsorbBy = roomClock(cy);
        const boAbsorbFrom = kind === "stick" ? roomClock(bo) : null;
        if (kind === "stick") bo.send({ t: "slime", k: "absorb" });
        const boAbsorbBy = kind === "stick" ? roomClock(bo) : null;
        await after((m) => m.t === "slime" && m.s === C && m.k === "absorb", ROOM_WAIT_MS, mark);
        // Bo walks into Cy, and his phone says nothing more: the room sees them meet.
        bo.send({ t: "m", x: bo.x, d: -1, r: bo.rev });
        goo = await after((m) => m.t === "goo", ROOM_WAIT_MS, mark);
        const gooBy = goo ? roomClock(ada) : null;
        bo.send({ t: "m", x: bo.x, d: 0, r: bo.rev });
        const [cyHard, boHard, cyAbsorb, cyAbsorbed, boAbsorb, boAbsorbed, met] = await Promise.all([cyHardFrom, boHardFrom, cyAbsorbFrom, cyAbsorbBy, boAbsorbFrom, boAbsorbBy, gooBy]);
        const clocked = ![cyHard, boHard, cyAbsorb, cyAbsorbed, met].includes(null) && (kind === "swallow" || ![boAbsorb, boAbsorbed].includes(null));
        // The absorbs taken (within the turn of each harden), and both still in their state when they met.
        const turned = clocked && cyAbsorbed - cyHard < ABSORB_TURN_MS && (kind === "swallow" || boAbsorbed - boHard < ABSORB_TURN_MS);
        const kept = clocked && met < cyAbsorb + ABSORB_MS && (kind === "swallow" ? met < boHard + HARDEN_MS : met < boAbsorb + ABSORB_MS);
        gooInTime = turned && kept;
        gooSaid = `${kindSaid} (${JSON.stringify(goo && { k: goo.k, s: goo.s, to: goo.to, x: goo.x, ox: goo.ox })}; ${clocked ? `the room had Cy's absorb at most ${cyAbsorbed - cyHard} ms after his harden (taken within ${ABSORB_TURN_MS}) and saw them meet at most ${met - cyAbsorb} ms after it (soft ${ABSORB_MS}) and ${met - (kind === "swallow" ? boHard : boAbsorb)} ms after Bo's ${kind === "swallow" ? `harden (${HARDEN_MS})` : `absorb (${ABSORB_MS})`}` : "not clocked"}; the room said ${saidSince(mark)}; try ${attempt})`;
      }
      await counterShot(kind === "swallow" ? "slime-swallows-slime" : "slimes-stick");
      if (goo?.k === kind || gooInTime) check(goo?.k === kind, gooSaid);
      else seen(null, gooSaid, "the room may have seen them meet after a state was over");
      if (goo?.k !== kind) goo = null;
      if (kind === "swallow" && goo) check(goo.x < hx + 60, `Bo comes out on Cy's far side, at ${goo.x} (Cy at ${hx + 60})`);
      if (goo) await drawnPast([B], (m) => m.t === "goo", MOVED[kind === "swallow" ? "swallowed" : "stick"].ms + 700);
      const kindDrawn = kind === "swallow" ? "swallowed" : "stick";
      for (const [name, page] of pages) {
        const drawnIt = goo ? await drewDuring(page, B, (m) => m.t === "goo", 60, MOVED[kindDrawn].ms - 80, (f) => f.fright === kindDrawn, (f) => `${f.fright}`) : { ok: gooInTime ? false : null, story: "the room said no such meeting" };
        seen(drawnIt.ok, `${look}: ${name} draws Bo ${kind === "swallow" ? "swallowed and spat out" : "stuck to Cy"} (${calm(name) ? "less motion; " : ""}${drawnIt.story})`);
        const landed = goo ? await drewDuring(page, B, (m) => m.t === "goo", MOVED[kindDrawn].ms + 80, MOVED[kindDrawn].ms + 700, (f) => Math.abs(f.x - goo.x) <= 6) : { ok: gooInTime ? false : null, story: "the room said no such meeting" };
        seen(landed.ok, `${look}: ${name} then draws Bo where the room put him, ${goo?.x} (${landed.story})`);
      }
    }

    // Back as they were, for the stills.
    await be(bo, "pawn");
    await sleep(LOOK_COOLDOWN_MS);

    if (shots) {
      // Stills for the owner, taken apart from the checks (a picture takes a while on a busy machine).
      section(`${look}: stills`);
      await rested(P, B);
      const sx = await walkPat(Math.round(dark[0] + 30), 1);
      bo.goto(sx + 200);
      await sleep(500);
      const mark = ada.seen.length;
      await pat.keyboard.down("KeyX");
      if (await after((m) => m.t === "kc" && m.s === P, 3000, mark)) await sleep(700);
      await still("charge-held");
      await pat.keyboard.up("KeyX");
      await after((m) => m.t === "b" && m.s === P, 3000, mark);
      await still("charge-let-go");
    }

    section(`${look}: the pages`);
    check(errors.length === 0, `no page reported an error${errors.length ? ":\n       " + [...new Set(errors)].slice(0, 8).join("\n       ") : ""}`);
    for (const c of [ada, bo, cy]) c.ws.close();
    for (const context of contexts) await context.close();
  }
} catch (err) {
  console.log("FAIL the run stopped: " + (err?.stack ?? err));
  problems.push("the run stopped");
} finally {
  for (const c of sockets) c.ws.close();
  await browser.close();
}
finish();
