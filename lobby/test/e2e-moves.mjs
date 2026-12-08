// The robot's and the slime's moves, end to end: real pages and real sockets in one room, against
// a running local server, in the flat look and in 3D. The browser is headless and MUTED, and is
// closed at the end whatever happens. With TEST_GPU=1 it draws on the graphics card
// (lobby/test/browser.mjs).
//
//   node lobby/test/e2e-moves.mjs [--base=http://localhost:8791] [--looks=flat,3d]
//
// Three phones (Rob a robot, Sam a slime, Pat a pawn) and a bare socket (Ada, a second robot), in
// each look. What it goes through, by the keys a player presses and as every phone draws it:
//   the buttons     Rob's move button says Hook and his jump button Legs; Sam's says Harden
//   hook            Rob throws his hook at Pat: Pat is dragged across the floor to him, upright,
//                   and every phone draws the chain and the pull
//   jumped          Pat jumps as the hook arrives: it passes under him
//   kicked away     Pat kicks toward Rob as the hook arrives: it is batted away
//   hook train      Rob drags Pat in and Ada hooks Rob mid-pull: all three end in a line
//   bonk            Rob and Ada hook each other: both are yanked together and bonk heads
//   stilt legs      Rob's legs go up and Pat's kick swings under him; every phone draws the legs
//   harden          Sam taps Harden and Pat's kick bounces off; every phone draws the gem
//   absorb          Sam holds Harden (goes soft) and Rob's hook sticks: Rob is dragged to Sam
//   shove           Sam walks into Pat and shoves him along
//   a quick turn    Pat walks left and taps right in one burst of keys: his kick goes right
//   a reload        a phone reloaded while Rob's legs are up, and Sam's own phone reloaded while
//                   it is soft, draw them so; and every standing piece facing the way the room
//                   has it (Pat turned left first: his own phone's piece, and Sam's phone's Pat)
import { LOOK_COOLDOWN_MS } from "../shared/characters.js";
import { HOOK_AIM_MS, HOOK_COOLDOWN_MS, HOOK_FLIGHT_MS, HOOK_GRAB, HOOK_HAND, HOOK_LATE_MS, HOOK_SPEED, HOOK_WAIT_MS, PULL_MS, STILT_COOLDOWN_MS, STILT_DROP_MS, STILT_MS, STILT_SQUAT_MS, TRAIN_MS, pullEase } from "../shared/robot.js";
import { ABSORB_MS, ABSORB_TURN_MS, HARDEN_MS, HOLD_MS, MELT_MS, SLIME_COOLDOWN_MS, SNAP_MS } from "../shared/slime.js";
import { CHARGE_HOLD_MS, CHARGE_MIN_MS } from "../shared/bump.js";
import { MOVED, slideLanding } from "../shared/moves.js";
import { wallFor } from "../shared/rooms.js";
import { JUMP_MS, clampX } from "../shared/world.js";
import { launchBrowser } from "./browser.mjs";
import { partyApi, sleep } from "./client.mjs";
import { checks, opt, roomClock, roomViews, section } from "./e2e-checks.mjs";

const base = opt("base", "http://localhost:8791");
const looks = opt("looks", "flat,3d").split(",").filter(Boolean);
const { api, call, connect } = partyApi(base);
/**
 * The run fails if more than a quarter of its drawn checks went unseen, or one check went unseen
 * every time it ran, once it ran at least twice (once in each look). A single starved attempt is
 * allowed on purpose: one look's page drawing no frame inside a move that lasts a few hundred
 * milliseconds, on a machine running the gate's other steps beside it, says nothing about the
 * drawing; the same check starved in both looks does.
 */
const { problems, check, seen, finish } = checks({ unseenShare: 0.25, neverSeenAfter: 2 });
/** How long walkTo's turning tap is held, on the page's own clock: past its send gap (60 ms), so the turn reaches the room. */
const TAP_MS = 75;
/**
 * How long the run waits for a word the room always sends (a move's verdict, a relayed kick). Not
 * a judgement of the room's speed: on a busy machine a message can take seconds to get through.
 */
const ROOM_WAIT_MS = 10_000;
/** How many times a move whose verdict depends on when the room had each message is set up again when the pings could not prove its timing. */
const TRIES = 3;

/** Read in each page: what a seat's piece is doing with its moves, in either look, and the most of it seen over a while. */
function pageHelpers() {
  const send = WebSocket.prototype.send;
  WebSocket.prototype.send = function (data) {
    // When this page heard the room's word on each hook (its own clock): {t, s, to, at}.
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
          // (And whether the page's view was standing in for the next one as it heard it: view-api.js.)
          // `at`: when this listener ran, after the page's own (party-client.js, onmessage), so after
          // the page has handled the word; `ev`: the message event's own time, before the page did.
          if (m && (["hook", "hk", "stilts", "slime", "shove", "hook-no", "stilts-no", "slime-no", "kc"].includes(m.t) || (m.t === "m" && m.j))) window.__heard.push({ t: m.t, s: m.s, to: m.to, o: m.o, k: m.k, why: m.why, wait: m.wait, at: performance.now(), ev: e.timeStamp, paused: globalThis.__partyRoom?.view?.paused === true });
          // Told to (__jumpOnHookOf: a robot's seat), this page jumps the moment it hears that robot
          // throw, as a player who sees it coming does: the jump is timed by the page, not the test.
          if (m?.t === "hook" && m.s === window.__jumpOnHookOf) {
            window.__jumpOnHookOf = null;
            window.__jumpedAt = performance.now();
            for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key: "ArrowUp", code: "ArrowUp", bubbles: true }));
          }
          // Likewise (__kickOnHook: {of, after}), this page kicks `after` ms after it hears that robot throw.
          if (m?.t === "hook" && m.s === window.__kickOnHook?.of) {
            const { after } = window.__kickOnHook;
            window.__kickOnHook = null;
            setTimeout(() => {
              for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key: "x", code: "KeyX", bubbles: true }));
            }, after);
          }
          // And (__kickOnHarden: a slime's seat), this page kicks the moment it hears that slime harden.
          if (m?.t === "slime" && m.k === "harden" && m.s === window.__kickOnHarden) {
            window.__kickOnHarden = null;
            for (const type of ["keydown", "keyup"]) document.body.dispatchEvent(new KeyboardEvent(type, { key: "x", code: "KeyX", bubbles: true }));
          }
          // Every whole room this page heard (its own clock), and each seat's move state in it: its
          // harden cooldown, how long its legs have been up and how long it stays soft
          // (shared/robot.js, slime.js). A page that is loading takes in the last one before it
          // draws (main.js, roomHeardAt): the readers judge it by that one (roomAt).
          const members = m?.room?.members ?? m?.members;
          if (Array.isArray(members)) {
            const room = { at: performance.now(), slimeCool: members.map((x) => x?.slimeCool ?? 0), stilts: members.map((x) => x?.stilts ?? null), soft: members.map((x) => x?.soft ?? null) };
            window.__firstRoom ??= room;
            (window.__rooms ??= []).push(room);
          }
        }
      });
    }
    window.__ws = this;
    // What this page sent, and when (its own clock): {k, at} for a slime's moves.
    if (typeof data === "string" && data.includes('"t":"slime"')) (window.__sent ??= []).push({ k: /"k":"(\w+)"/.exec(data)?.[1], at: performance.now() });
    // A message the test holds back on its way to the room (a slow network): {test, ms}, sent ms
    // after it was due; or, with `after` (a test of what this page heard), ms after this page heard
    // the room say that. The room said it before this page heard it, so the held message reaches
    // the room at least ms after the room did that, however late a busy page or room was.
    const late = window.__late;
    if (late && typeof data === "string" && late.test.test(data)) {
      const go = () => send.call(this, data);
      if (!late.after) return void setTimeout(go, late.ms);
      const wait = () => {
        const heard = (window.__heard ?? []).find(late.after);
        if (heard) setTimeout(go, Math.max(0, heard.at + late.ms - performance.now()));
        else setTimeout(wait, 5);
      };
      return void wait();
    }
    return send.call(this, data);
  };
  // Frames held back (a page that stalls drawing) until performance.now() reaches window.__stallUntil.
  const raf = window.requestAnimationFrame.bind(window);
  // When each frame ran (the page's own clock), and when it was asked for: the last few hundred.
  window.__frameTimes = [];
  window.__framesAsked = [];
  const timed = (cb, asked) => (t) => {
    const ran = performance.now();
    window.__frameTimes.push(ran);
    window.__framesAsked.push([asked, ran]);
    if (window.__frameTimes.length > 600) window.__frameTimes.splice(0, 300);
    if (window.__framesAsked.length > 600) window.__framesAsked.splice(0, 300);
    return cb(t);
  };
  window.requestAnimationFrame = (cb) => {
    const asked = performance.now();
    const wait = (window.__stallUntil ?? 0) - asked;
    return wait > 0 ? setTimeout(() => raf(timed(cb, asked)), wait) : raf(timed(cb, asked));
  };
  window.__send = (m) => window.__ws.send(JSON.stringify(m));
  const view = () => globalThis.__partyRoom?.view;
  // `now`: the moment it is read for (a frame's own clock when read right after it was drawn: a
  // 3D frame on a busy machine can take a few hundred milliseconds to draw, and the goo's state
  // must be the one that frame drew, not the one it has once the drawing is done).
  window.movesOn = (seat, now = performance.now()) => {
    const v = view();
    const p = v?.pieces?.get(seat);
    if (!p) return null;
    const flat = !window.__room3d;
    const g = flat ? document.querySelector(`svg.scene g[data-seat="${seat}"]`) : null;
    const chainEl = flat ? document.querySelector(`.robot-hook[data-seat="${seat}"]`) : null;
    // The chain itself as drawn: in the flat look its dashed steel path (not the dark outline under
    // it) with a line to draw, shown; in 3D its links, shown, in a hook shown.
    const visible = (el) => !!el && el.getAttribute("display") !== "none" && el.getAttribute("visibility") !== "hidden" && getComputedStyle(el).display !== "none" && getComputedStyle(el).visibility !== "hidden";
    const steel = chainEl?.querySelector("path[stroke-dasharray]");
    const hook3d = v.hooks?.hooks.get(seat);
    const chain = flat ? visible(chainEl) && visible(steel) && !!steel.getAttribute("d") : !!hook3d && hook3d.group.visible !== false && hook3d.chain.visible !== false && hook3d.chain.count > 0;
    const legs = flat ? (g?.querySelector(".robot-stilts")?.getAttribute("display") === "none" ? 0 : p.legs ?? 0) : p.body.legsG?.visible ? p.body.legs : 0;
    const gem = flat ? !!g?.querySelector(".slime-gem") && g.querySelector(".slime-gem").getAttribute("display") !== "none" : !!p.body.gem?.visible;
    // Soft as drawn now: from its turn until its soft time and melt are over (move-state.js gooNow
    // clears p.goo only when a frame draws it, so a goo whose time is up can still be there).
    const soft = !!p.goo && p.goo.turnAt !== null && now - p.goo.at - p.goo.turnAt < p.goo.softFor + window.__MELT_MS;
    // A pawn charging its kick, as drawn: the flat look's glow, the 3D pawn's own.
    const charge = flat ? Number(g?.getAttribute("data-charge") ?? 0) : (p.body?.charge ?? 0);
    // How far off the floor it is drawn: world units in the flat look, metres in 3D.
    const rise = flat ? (p.rise ?? 0) : (p.body?.group?.position.y ?? 0);
    // frightAt: when the page began drawing the piece's fright (its own clock), and from where.
    // goo, stilt: what the page holds of a slime's harden or absorb and a robot's legs (move-state.js), for a failure's message.
    return { x: p.rx, hook: p.hook ? (p.hook.verdict?.o ?? "out") : null, chain, legs, gem, soft, fright: p.fright?.kind ?? null, frightAt: p.fright?.at ?? null, frightFrom: p.fright?.from ?? null, knock: !!p.knock, character: p.kind?.id, goo: p.goo ? { at: Math.round(p.goo.at), turnAt: p.goo.turnAt, softFor: p.goo.softFor, hardFor: p.goo.hardFor } : null, stilt: p.stilt ? { at: Math.round(p.stilt.at) } : null, charging: !!p.attack?.charging && charge > 0, rise };
  };
  window.__moves = {};
  // When this page heard the move key go down (its own clock).
  // With __stallOnKey set, the page draws nothing for that long from the press (once).
  addEventListener(
    "keydown",
    (e) => {
      // A robot's own page begins its legs at the press of the jump key (main.js, jump): when.
      if (e.code === "ArrowUp" && !e.repeat) window.__upKeyAt = performance.now();
      if (e.code !== "KeyX" || e.repeat) return;
      window.__keyAt = performance.now();
      if (window.__stallOnKey) [window.__stallUntil, window.__stallOnKey] = [window.__keyAt + window.__stallOnKey, 0];
    },
    true,
  );
  // Calls each of window.__afterDraw (now) right after the page's view has drawn a frame, inside
  // the same call: what is read then is exactly what that frame drew, on the frame's own clock (a
  // read in a later task could see a message the page took in after the frame, with the frame's
  // pose from before it).
  /**
   * The moves each of `seats` has under way in the page's view the moment a new view takes over
   * from the stand-in (view-api.js: what it was handed, before it draws anything), on the page's
   * clock: window.__swap = {at, seats: {seat: {stiltAt, fright, frightAt, charging, attackAt, jumpAt}}}.
   * Called while the stand-in is up; read inside the hand-over itself, as the stand-in finishes
   * telling the new view what it heard (main.js, held.replay), so nothing the page hears can come
   * in between. (Read on a timer after it, a busy page read it hundreds of milliseconds late,
   * after the new view had heard more of Ada's jumps itself.)
   */
  window.watchSwap = (seats) => {
    window.__swap = null;
    const held = globalThis.__partyRoom?.view;
    if (held?.paused !== true || typeof held.replay !== "function") return false;
    const replay = held.replay;
    held.replay = (next, ...rest) => {
      const out = replay(next, ...rest);
      window.__swap = { at: performance.now(), seats: Object.fromEntries(seats.map((s) => {
        const p = next.pieces?.get(s);
        return [s, p ? { stiltAt: p.stilt?.at ?? null, fright: p.fright?.kind ?? null, frightAt: p.fright?.at ?? null, charging: !!p.attack?.charging, attackAt: p.attack?.at ?? null, jumpAt: Number.isFinite(p.jumpAt) ? p.jumpAt : null } : null];
      })) };
      return out;
    };
    return true;
  };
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
  window.watchMoves = (seat, ms) => {
    // path: every frame drawn, [its clock, x, legs, soft, chain, gem, fright, knocked, the move button's class].
    const until = performance.now() + ms;
    // (`until`: when the watch ends, on the page's clock, for the run's wait for its frames: drawnPast.)
    const most = (window.__moves[seat] = { legs: 0, chain: false, gem: false, soft: false, frights: [], knocked: false, hooks: [], minX: Infinity, maxX: -Infinity, frames: 0, from: performance.now(), until, path: [] });
    const sample = (frameAt) => {
      if (frameAt > until) return void window.__afterDraw.delete(sample);
      const m = window.movesOn(seat, frameAt);
      if (m) {
        most.frames++;
        most.legs = Math.max(most.legs, m.legs);
        most.chain ||= m.chain;
        most.gem ||= m.gem;
        most.soft ||= m.soft;
        most.knocked ||= m.knock;
        if (m.fright && !most.frights.includes(m.fright)) most.frights.push(m.fright);
        if (m.hook && !most.hooks.includes(m.hook)) most.hooks.push(m.hook);
        most.minX = Math.min(most.minX, m.x);
        most.maxX = Math.max(most.maxX, m.x);
        most.path.push([frameAt, m.x, m.legs, m.soft, m.chain, m.gem, m.fright, m.knock, document.querySelector(".ctl-bump")?.className ?? null, m.frightAt, m.frightFrom, m.goo, m.stilt, m.charging, m.rise]);
      }
      // The first frame this page's own move button showed ready.
      if (window.__readyAt == null && document.querySelector(".ctl-bump")?.classList.contains("ready")) window.__readyAt = frameAt;
    };
    window.__afterDraw.add(sample);
  };
  // A page about to be reloaded can be told to watch a seat from the first frame it draws after
  // (sessionStorage outlives the reload): window.__moves[seat] then holds every frame from the first.
  const onLoad = JSON.parse(sessionStorage.getItem("watchOnLoad") ?? "null");
  if (onLoad) {
    sessionStorage.removeItem("watchOnLoad");
    const wait = () => (window.movesOn(onLoad.seat) ? window.watchMoves(onLoad.seat, onLoad.ms) : requestAnimationFrame(wait));
    requestAnimationFrame(wait);
  }
}

const browser = await launchBrowser({ args: ["--autoplay-policy=user-gesture-required", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const sockets = [];
try {
  for (const look of looks) {
    const errors = [];
    const pages = [];
    async function open(name) {
      const context = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true });
      await context.addInitScript({ content: `window.__MELT_MS = ${MELT_MS};` });
      await context.addInitScript(pageHelpers);
      const page = await context.newPage();
      page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
      page.on("console", (m) => m.type() === "error" && errors.push(`${name}: ${m.text()}`));
      pages.push(context);
      return page;
    }
    const lookQuery = look === "flat" ? "look=flat" : "look=3d&gl=any";
    const drawn = (page) => (look === "flat" ? page.waitForSelector("svg.scene g[data-seat]", { timeout: 20000 }) : page.waitForFunction(() => window.__room3d?.pieces?.size > 0, null, { timeout: 40000 }));
    async function join(name, pin) {
      const page = await open(name);
      await page.goto(`${base}/lobby/?join=${pin}&${lookQuery}`);
      await page.waitForSelector(".door-title");
      await page.fill("input[name=nickname]", name);
      await page.click("text=Join the party");
      await drawn(page);
      return page;
    }

    section(`${look}: a party of four: Ada (a bare socket), Rob, Sam and Pat (phones)`);
    const host = await call("POST", "/rooms", { nickname: "Ada" });
    const ada = connect(host);
    sockets.push(ada);
    ada.ws.addEventListener("message", (ev) => {
      if (typeof ev.data !== "string" || ev.data === "pong") return;
      const m = JSON.parse(ev.data);
      // The room moves Ada's piece itself by a hook (shared/robot.js): she follows.
      if (m.t === "hk" && m.s === ada.seat && Number.isFinite(m.x)) [ada.x, ada.rev] = [m.x, m.rev];
      if (m.t === "hk" && m.to === ada.seat && Number.isFinite(m.x) && m.o === "pull") [ada.x, ada.rev] = [m.x, m.rev];
      if (m.t === "hk" && m.o === "bonk" && m.to === ada.seat) [ada.x, ada.rev] = [m.ox, m.orev];
    });
    await ada.opened;
    const rob = await join("Rob", host.pin);
    const sam = await join("Sam", host.pin);
    const pat = await join("Pat", host.pin);
    await ada.wait((m) => m.room?.members.filter((x) => x?.connected).length === 4, 10000, 0);
    const seat = (name) => ada.room.members.find((m) => m?.name === name).seat;
    const [A, R, S, P] = ["Ada", "Rob", "Sam", "Pat"].map(seat);
    const { roomView, where } = roomViews(api, host.code);
    /** Where the room drags a piece from `from` toward `to` to rest (shared/moves.js: never in another's light). */
    const landing = async (from, to) => {
      const v = await roomView();
      const lit = v.boxes.map((b, i) => (v.vote.lights[b.id] === null ? i : -1)).filter((i) => i >= 0);
      return slideLanding(from, clampX(to), wallFor(v.room, v.boxes), lit);
    };
    // Each phone becomes its character (the picker itself is test:characters' business).
    async function become(page, s, c) {
      const from = ada.seen.length;
      await page.evaluate((c) => window.__send({ t: "look", c }), c);
      const ok = await ada.wait((m) => m.room?.members[s]?.character === c, 4000, from).catch(() => null);
      await sleep(LOOK_COOLDOWN_MS);
      return !!ok;
    }
    check(await become(rob, R, "robot"), "Rob picks the robot");
    check(await become(sam, S, "slime"), "Sam picks the slime");
    ada.send({ t: "look", c: "robot" });
    await ada.wait((m) => m.room?.members[A]?.character === "robot", 4000, 0);
    await sleep(LOOK_COOLDOWN_MS);
    check((await rob.locator(".ctl-bump .ctl-word").textContent()) === "Hook" && (await rob.locator(".ctl-jump .ctl-word").textContent()) === "Legs", "Rob's move button says Hook, and his jump button Legs");
    check((await sam.locator(".ctl-bump .ctl-word").textContent()) === "Harden", "Sam's move button says Harden");
    check((await pat.locator(".ctl-bump .ctl-word").textContent()) === "Bump", "Pat's (a pawn) still says Bump");

    /** Walks a phone's piece (by its keys) to x, as the room has it, then faces `face`. */
    const walkTo = async (page, s, x, face = 0, near = 14) => {
      // Sixteen walks that moved it, as before. A walk that moved nothing is not counted (a page still
      // loading its view on a busy machine takes no keys yet): it is tried again, for 45 s at most, and a
      // piece that never got there fails here, by name, instead of in whatever the section checks next.
      const giveUp = Date.now() + 45_000;
      // Turned toward `face` at the end: walked first to short of x by the step the turning tap takes
      // (about 30 units; on a retry, the step the last tap really took), so the tap ends it at x. Walked
      // again when the tap carried it off: on a busy page the tap's key-up can come late, and a pawn
      // (the fastest piece) once walked on 100 units, past the slime it was set to kick ("Pat's kick
      // bounces off ... Pat 1019, Sam 989"). It ends within `near` of x either way.
      // The tap is held for exactly TAP_MS by the page's own clock (see below), so it takes the same
      // step every time; it is still tried again from the step it really took, within the same 45 s.
      let tapStep = face ? 30 : 0;
      let gap = 0;
      for (let turns = 0; turns < 6 && Date.now() < giveUp; turns++) {
        const aim = x - face * tapStep;
        gap = aim - (await where())[s].x;
        for (let walks = 0; walks < 16 && Math.abs(gap) >= near && Date.now() < giveUp; ) {
          const key = gap > 0 ? "ArrowRight" : "ArrowLeft";
          await page.keyboard.down(key);
          await sleep(Math.max(25, Math.min(900, ((Math.abs(gap) - near / 3) / 430) * 1000)));
          await page.keyboard.up(key);
          await sleep(260);
          const left = aim - (await where())[s].x;
          if (left !== gap) walks++;
          gap = left;
        }
        if (!face || Math.abs(gap) >= near) break;
        // A tap the other way first would walk it off: a tap toward `face` turns it there, a step at most.
        // Held past the page's send gap (60 ms), so the turn reaches the room. Pressed and let go
        // inside one task of the page, TAP_MS apart on its clock: the piece walks by the page's
        // clock between the two, and two key events sent from here could be read a long render
        // apart on a starved 3D page, a step of any length (on GitHub's runner a pawn's taps ran
        // on into the slime it stood before: "walked to 920 and turned (it is -59 short)").
        const before = (await where())[s].x;
        await page.evaluate(
          ([k, ms]) => {
            const key = (type) => document.body.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, bubbles: true }));
            key("keydown");
            const until = performance.now() + ms;
            while (performance.now() < until);
            key("keyup");
          },
          [face > 0 ? "ArrowRight" : "ArrowLeft", TAP_MS],
        );
        await sleep(250);
        const turned = (await where())[s].x;
        gap = x - turned;
        if (Math.abs(gap) < near) break;
        tapStep = Math.max(0, Math.min(60, Math.abs(turned - before)));
      }
      if (Math.abs(gap) >= near) check(false, `setup: seat ${s}'s piece was walked to ${x} by its keys${face ? " and turned" : ""} (it is ${Math.round(gap)} short)`);
    };
    // (At least ROOM_WAIT_MS, whatever a call asks for: every word waited for here is one the room
    // sends, and a short wait would fail a busy machine for being slow, not the room for being wrong.)
    const after = (test, ms = ROOM_WAIT_MS, from = ada.seen.length) => ada.wait(test, Math.max(ms, ROOM_WAIT_MS), from).catch(() => null);
    /** A tap left on a phone's keys: its piece takes a step left and stands facing left (held past the page's send gap, as walkTo's turn is). */
    const turnLeft = async (page, s) => {
      await page.keyboard.down("ArrowLeft");
      await sleep(75);
      await page.keyboard.up("ArrowLeft");
      await sleep(260);
      await settled(s);
      const m = (await where())[s];
      if (m.f !== -1) check(false, `setup: seat ${s}'s piece was turned left by its keys (the room has it ${JSON.stringify({ x: m.x, d: m.d, f: m.f ?? 1 })})`);
    };
    /**
     * Which way a phone draws every standing piece, against the room's word on it (`f: -1` in the
     * whole room for one facing left, nothing for one facing right): {ok, room: seat -> facing, story}.
     * A page that arrived in the middle (a reload) has heard no move, kick or hook: it has only that word.
     */
    const facesOn = async (page) => {
      // The whole party seated first: a reloaded phone takes its seat again when its socket has
      // said hello, which on a slow machine can come after it first draws. Judged without it, the
      // reloaded player's own piece would be left out of "every standing piece".
      let members = await where();
      for (let i = 0; i < 100 && members.filter((m) => m?.connected).length < 4; i++) {
        await sleep(200);
        members = await where();
      }
      const away = members.filter((m) => m && !m.connected).map((m) => m.name);
      const standing = members.filter((m) => m?.connected && m.d === 0);
      const drawnFaces = await page.evaluate((seats) => seats.map((s) => globalThis.__partyRoom?.view?.pieces?.get(s)?.face ?? null), standing.map((m) => m.seat));
      const room = Object.fromEntries(standing.map((m) => [m.seat, m.f === -1 ? -1 : 1]));
      const story = standing.map((m, i) => `${m.name}: drawn ${drawnFaces[i]}, the room ${room[m.seat]}`).join("; ") + (away.length ? `; not seated after 20 s: ${away.join(", ")}` : "");
      return { ok: !away.length && standing.length > 0 && standing.every((m, i) => drawnFaces[i] === room[m.seat]), room, story };
    };
    /**
     * Waits until a seat's move is ready again and it is up and safe no more, by the room's word,
     * and its own phone's move button says ready too. A reloaded phone takes the room's cooldown
     * from the first message it gets, so it can come ready a moment after the room does: a press in
     * that moment is dropped on the phone and the room never hears it.
     */
    const pageOf = { [R]: rob, [S]: sam, [P]: pat };
    /**
     * Waits until the room has the seats standing still: not walking, and at the same place over
     * two looks 200 ms apart. On a busy machine a walk's key-up can reach a page late, so a piece
     * walkTo left close to its mark can still be drifting a few units when the next move begins.
     */
    const settled = async (...seats) => {
      let last = await where();
      for (let i = 0; i < 40; i++) {
        await sleep(200);
        const now = await where();
        if (seats.every((s) => now[s].d === 0 && now[s].x === last[s].x)) return now;
        last = now;
      }
      return last;
    };
    const rested = async (...seats) => {
      for (let i = 0; i < 80; i++) {
        const at = await where();
        const roomSays = seats.every((s) => !(at[s].safe > 0) && !(at[s].hookCool > 0) && !(at[s].slimeCool > 0) && !(at[s].cool > 0) && !(at[s].stiltCool > 0));
        // The move button shows the robot's hook, not its legs: the page's own word on its legs
        // (stiltIn) is read as well, or a press of the jump key in that moment is dropped on the
        // phone (seen twice in four card runs: "Rob's legs go up again (undefined ms)").
        const pageReady = () => (document.querySelector(".ctl-bump")?.classList.contains("ready") ?? true) && !((globalThis.__partyRoom?.moves?.stiltIn ?? 0) > 0);
        const pagesSay = roomSays && (await Promise.all(seats.map((s) => pageOf[s]?.evaluate(pageReady) ?? true))).every(Boolean);
        if (pagesSay) return;
        await sleep(200);
      }
    };
    // On every phone at once, and for longer than the move takes: on a busy machine each call into a
    // page can take a while, and a watch that began late would miss the start of the move.
    const watchAll = (s, ms) => Promise.all([rob, sam, pat].map((page) => page.evaluate(([s, ms]) => window.watchMoves(s, ms), [s, ms + 1500])));
    const seenOn = (page, s) => page.evaluate((s) => window.__moves[s] ?? {}, s);
    /** The last whole room `page` heard at or before `t` (its own clock), or the first if none was yet. */
    async function roomAt(page, t) {
      const rooms = await page.evaluate(() => window.__rooms ?? []);
      return rooms.filter((r) => r.at <= t).at(-1) ?? rooms[0] ?? null;
    }
    /**
     * What a phone reloaded in the middle of a move ("legs" or "soft") drew of seat `s`, judged
     * frame by frame on the phone's own clock (it watched from its first frame: watchOnLoad)
     * against the room's word on that move in the room it drew from (roomAt).
     */
    async function reloadedDraws(page, s, kind) {
      const TAIL = 400;
      const path = (await seenOn(page, s)).path ?? [];
      // The room the page drew from: the last whole room it heard before its first frame.
      const first = await roomAt(page, path[0]?.[0] ?? Infinity);
      if (!first) return { ok: false, story: "the phone heard no room after the reload" };
      if (!path.length) return { ok: null, story: "the phone drew no frame in the time it was watched after the reload" };
      // How long the move had left when the room's word reached the phone (null: it was over by then).
      const heardLeft = kind === "legs" ? (first.stilts[s] === null ? null : STILT_MS - first.stilts[s]) : first.soft[s];
      const shows = ([, , legs, soft]) => (kind === "legs" ? legs > 30 : soft);
      const leftAt = (t) => (heardLeft ?? -1e9) - (t - first.at);
      const drawnShowing = path.filter(shows).length;
      // What the page held of the move in its first frames, its times from when it heard the room.
      const held = path.slice(0, 3).map((f) => {
        const g = f[11];
        const s = f[12];
        return kind === "legs" ? `${Math.round(f[0] - first.at)}ms: legs ${Math.round(f[2])}, stilt ${s ? `from ${s.at - Math.round(first.at)}` : "none"}` : `${Math.round(f[0] - first.at)}ms: soft ${f[3]}, goo ${g ? `from ${g.at - Math.round(first.at)} turn ${g.turnAt} soft ${Math.round(g.softFor)}` : "none"}`;
      });
      const at = `it first drew ${Math.round(path[0][0] - first.at)} ms after it heard the room, with ${heardLeft === null ? "the move over" : `${Math.round(heardLeft)} ms of it left`}; ${drawnShowing} of ${path.length} frames show it (${held.join("; ")})`;
      // Each frame by itself: drawn while the move still had more than SHOWN ms to run (its legs
      // fold, its goo melts only at the very end), it must show it; drawn more than TAIL ms after
      // it ended, it must not; frames between are either. Not seen when no frame was either.
      // The legs also take a moment to come out (the squat, then the rise: shared/robot.js,
      // stiltPose), and a phone can be back that soon: a reload from the browser's own cache
      // takes a tenth of a second. A frame drawn before they are out is either, too.
      const SHOWN = kind === "legs" ? 200 : 60;
      const RISEN = kind === "legs" ? STILT_SQUAT_MS + 150 + 20 : 0;
      const sinceStart = (t) => (kind === "legs" ? STILT_MS - leftAt(t) : Infinity);
      const running = path.filter((f) => heardLeft !== null && leftAt(f[0]) > SHOWN && sinceStart(f[0]) >= RISEN);
      const over = path.filter((f) => leftAt(f[0]) < -TAIL);
      const wrong = [...running.filter((f) => !shows(f)), ...over.filter(shows)].map((f) => `${Math.round(f[0] - first.at)}ms`);
      const zones = `${running.length} frames while it ran, ${over.length} after it ended${wrong.length ? `; wrong at ${wrong.join(", ")}` : ""}`;
      if (!running.length && !over.length) return { ok: null, story: `no frame while it plainly ran or after it plainly ended: ${at}` };
      return { ok: wrong.length === 0, story: `${zones}: ${at}` };
    }
    /**
     * What a phone drew of seat `s` over a stretch after it heard a message (`heard` picks which:
     * the last one so far), judged on its own clock: every frame from `fromMs` to `toMs` after it
     * heard it must pass `shows` (a frame: [t, x, legs, soft, chain, gem, fright, knock]), and no
     * frame it drew may have the piece knocked over. ok null: no frame fell in that stretch.
     */
    async function drewDuring(page, s, heard, fromMs, toMs, shows, { ownLegs = false } = {}) {
      const path = (await seenOn(page, s)).path ?? [];
      const heardAt = (await page.evaluate(() => window.__heard ?? [])).filter(heard).at(-1)?.at ?? null;
      if (heardAt === null) return { ok: false, story: "the phone never heard it" };
      // `ownLegs`: the robot's own phone, which began its legs at the press and keeps that start
      // when the room's word comes within 400 ms of it (move-state.js, heardStilts): timed from the
      // press there, or its legs fold the round trip sooner than from the word, and a busy machine's
      // round trip put the end of the stretch after they had begun to fold.
      const pressed = ownLegs ? await page.evaluate(() => window.__upKeyAt ?? null) : null;
      const at = pressed !== null && heardAt - pressed >= 0 && heardAt - pressed < 400 ? pressed : heardAt;
      const frames = path.filter(([t]) => t >= at + fromMs && t <= at + toMs);
      const knocked = path.some((f) => f[7]);
      const span = path.length ? `; ${path.length} frames watched, from ${Math.round(path[0][0] - at)} to ${Math.round(path.at(-1)[0] - at)} ms` : "; no frame watched";
      const missing = frames.filter((f) => !shows(f)).map(([t]) => `${Math.round(t - at)}ms`);
      const from = at === heardAt ? "it heard it" : `its own press (${Math.round(heardAt - at)} ms before it heard the room)`;
      return { ok: knocked ? false : frames.length === 0 ? null : frames.every(shows), story: `${frames.filter(shows).length} of ${frames.length} frames from ${fromMs} to ${toMs} ms after ${from} show it${missing.length ? ` (not at ${missing.join(", ")})` : ""}${knocked ? "; a frame drew it knocked over" : ""}${frames.length ? "" : span}` };
    }
    /**
     * Waits until `page` has heard the message `heard` picks (its last one) and has drawn seat `s`
     * at least `toMs` after it, or its watch of `s` is over (30 s at most): a drawn check then has
     * every frame it judges, however late the page heard the message or drew. (A fixed sleep before
     * the check judged a page that heard late on frames it had not drawn yet.)
     */
    async function drawnPast(page, s, heard, toMs) {
      for (const until = Date.now() + 30_000; Date.now() < until; await sleep(100)) {
        const { list, last, over } = await page.evaluate((s) => {
          const w = window.__moves[s];
          return { list: window.__heard ?? [], last: w?.path.at(-1)?.[0] ?? null, over: !w || performance.now() > w.until };
        }, s);
        const at = list.filter(heard).at(-1)?.at;
        if (over || (at !== undefined && last !== null && last >= at + toMs)) return;
      }
    }
    /** Waits until a page watching seat `s` since its first frame (watchOnLoad) has drawn `ms` of it on its own clock, or its watch is over (30 s at most). */
    async function watchedFor(page, s, ms) {
      for (const until = Date.now() + 30_000; Date.now() < until; await sleep(100)) {
        const done = await page.evaluate(([s, ms]) => {
          const w = window.__moves?.[s];
          if (!w) return false;
          return performance.now() > w.until || (w.path.length > 0 && w.path.at(-1)[0] - w.path[0][0] >= ms);
        }, [s, ms]);
        if (done) return;
      }
    }
    ada.goto(1700);

    // ================================================================ the hook
    section(`${look}: Rob throws his hook at Pat: Pat is dragged to him, upright, on every phone`);
    await walkTo(pat, P, 900);
    await walkTo(rob, R, 700, 1);
    await sleep(300);
    let at = await where();
    await watchAll(P, 1600);
    await watchAll(R, 1600);
    let mark = ada.seen.length;
    await rob.keyboard.press("KeyX");
    const thrown = await after((m) => m.t === "hook" && m.s === R, 2000, mark);
    const pulled = await after((m) => m.t === "hk" && m.s === R, 3000, mark);
    check(thrown?.f === 1, `the room tells everybody Rob threw his hook, to the right (${JSON.stringify(thrown && { f: thrown.f, x: thrown.x })})`);
    check(pulled?.o === "pull" && pulled.to === P && Math.abs(pulled.x - at[R].x - 64) <= 2, `it caught Pat and dragged him from ${at[P].x} to ${pulled?.x} (Rob at ${at[R].x})`);
    // Each phone has heard the verdict and drawn the whole slide and a little after.
    const verdictOfRob = (h) => h.t === "hk" && h.s === R;
    await Promise.all([drawnPast(sam, P, verdictOfRob, PULL_MS + 200), drawnPast(pat, P, verdictOfRob, PULL_MS + 200), drawnPast(sam, R, verdictOfRob, PULL_MS)]);
    for (const [name, page] of [["Sam", sam], ["Pat", pat]]) {
      const { path, from, ...pawn } = await seenOn(page, P);
      // Each frame the page drew, by its own clock, against where the room's pull has Pat then:
      // standing before the page heard the verdict, sliding (eased, PULL_MS) after, then landed.
      const verdict = (await page.evaluate(() => window.__heard ?? [])).find((h) => h.t === "hk" && h.s === R) ?? null;
      const heardAt = verdict?.at ?? null;
      // The page starts the slide as it handles the verdict, on its own clock (the pull's fright
      // `at`), which comes before this watch's listener stamps it: by as long as the page's own
      // handling took (85 ms once, in 3D in a gate run). It is taken from the page when it lies
      // between the message's arrival (`ev`) and that stamp, the only moments it can be; a busy page
      // only widens that bracket. Outside it, the slide is timed from the stamp, and fails.
      const begun = path.find((f) => f[6] === "pull" && f[9] != null)?.[9] ?? null;
      const slideAt = heardAt !== null && begun !== null && begun >= (verdict.ev ?? heardAt) - 1 && begun <= heardAt + 1 ? begun : heardAt;
      const start = at[P].x;
      const end = pulled?.x ?? 0;
      const due = (t) => {
        const u = (t - slideAt) / PULL_MS;
        return u <= 0 ? start : u >= 1 ? end : start + (end - start) * pullEase(u);
      };
      // On the path within a frame either way: the page starts the slide as it handles the verdict
      // and draws at its own moment in the frame, a little before or after what this watch times.
      const FRAME_LAG = 40;
      const onPath = (t, x) => {
        const [a, b] = [due(t - FRAME_LAG), due(t + FRAME_LAG)];
        return x >= Math.min(a, b) - 6 && x <= Math.max(a, b) + 6;
      };
      const wrong = heardAt === null ? [] : path.filter(([t, x]) => !onPath(t, x));
      const inSlide = heardAt === null ? [] : path.filter(([t]) => t > slideAt && t < slideAt + PULL_MS);
      const began = heardAt === null || begun === null ? "" : `the page began the slide ${Math.round(heardAt - begun)} ms before this watch heard the verdict, which reached the page ${Math.round(heardAt - (verdict.ev ?? heardAt))} ms before; timed from ${slideAt === begun ? "the page's start" : "this watch's stamp"}; `;
      const story = `${began}${path.length} frames from ${heardAt === null ? "?" : Math.round(from - heardAt)} ms, ${inSlide.length} in the slide (${inSlide.map(([t, x]) => `${Math.round(t - heardAt)}ms:${Math.round(x)}`).join(", ")}); ${wrong.length ? `off the room's path: ${wrong.map((f) => `${Math.round(f[0] - heardAt)}ms:${Math.round(f[1])} (due ${Math.round(due(f[0]))}; fright ${f[6] ?? "none"}${f[9] != null ? ` begun ${Math.round(f[9] - heardAt)} ms after it heard the verdict, from ${Math.round(f[10])}` : ""})`).join(", ")}` : "every frame on the room's path"}; ${JSON.stringify({ frights: pawn.frights, knocked: pawn.knocked })}`;
      const ok = heardAt === null || wrong.length || pawn.knocked ? false : inSlide.length === 0 ? null : pawn.frights.includes("pull");
      seen(ok, `${name}'s phone draws Pat pulled across the floor from ${start} to ${end}, upright, never knocked (${story})`);
    }
    // The chain out: every frame Sam's phone drew while Rob's hook flew (after its aim, until the
    // phone heard the verdict) shows it. But a phone waits for the room's word only so long
    // (HOOK_WAIT_MS after the tip's whole flight, from when it heard the throw: shared/robot.js,
    // hookDrawn) and then winds the chain back itself; a verdict heard after that finds no chain
    // out to end. (In 3D at load 55 to 70, a miss reached Sam's phone 2.2 s after the throw, and
    // the 60 frames after the phone's own 1.2 s wait were judged as a chain missing.)
    const chainEnd = (heardThrow, heardVerdict, more) => (heardVerdict <= heardThrow + HOOK_AIM_MS + HOOK_FLIGHT_MS + HOOK_WAIT_MS ? heardVerdict + more : heardThrow + HOOK_AIM_MS + HOOK_FLIGHT_MS + HOOK_WAIT_MS - 20);
    const chainPath = (await seenOn(sam, R)).path ?? [];
    const samHeard = await sam.evaluate(() => window.__heard ?? []);
    const flewAt = samHeard.find((h) => h.t === "hook" && h.s === R)?.at ?? null;
    const landedAt = samHeard.find((h) => h.t === "hk" && h.s === R)?.at ?? null;
    // From a frame's lag after the aim (the tip clears the hand at once) until the pull that
    // follows the verdict is nearly over (the chain drags Pat in: shared/robot.js, its "pull"); or,
    // when the verdict came later than the phone waits for one, until it wound the chain back by itself.
    const flying = flewAt === null || landedAt === null ? [] : chainPath.filter(([t]) => t > flewAt + HOOK_AIM_MS + 100 && t < chainEnd(flewAt, landedAt, PULL_MS - 60));
    seen(flewAt === null || landedAt === null ? false : flying.length === 0 ? null : flying.every((f) => f[4]), `Sam's phone draws Rob's chain out while the hook flies (${flying.length} frames in the flight, ${flying.filter((f) => f[4]).length} with the chain: ${flying.map((f) => `${Math.round(f[0] - flewAt)}ms:${f[4] ? "out" : "-"}`).join(", ")}; the verdict ${landedAt === null || flewAt === null ? "?" : Math.round(landedAt - flewAt)} ms after the throw)`);

    /** How long after the room took a hook its tip reaches a piece `dx` from the robot, standing still (shared/robot.js, hookTipAt). */
    const strikeIn = (dx) => HOOK_AIM_MS + (Math.max(0, dx - HOOK_HAND - HOOK_GRAB) / HOOK_SPEED) * 1000;

    section(`${look}: a jump clears the hook; a kick toward the robot bats it away`);
    // Pat's phone jumps as it hears Rob throw (a key press from here could reach it too late on a
    // busy machine). The room takes a jump against the hook until HOOK_LATE_MS after the tip
    // reached Pat (shared/robot.js, jumpedOver): about 330 ms after it took the throw, for the
    // room's word of the throw to reach Pat's page, the page to jump and the jump to reach the
    // room. On a busy machine that round trip can take longer (the gate at load 25, in 3D: Pat
    // pulled), and the room is right to pull him. So it is judged on the room's clock (see
    // roomClock): a ping before Rob's key is the earliest the room can have taken the throw, and a
    // ping sent once Ada's socket hears the room relay Pat's jump the latest it can have had the
    // jump. Judged only when those prove the jump reached the room in time; otherwise set up again
    // (TRIES times), after which it is not seen, which fails the run.
    let jumped = null;
    let jumpInTime = false;
    let jumpSaid = "";
    for (let attempt = 1; attempt <= TRIES && !(jumped?.o === "jumped" || jumpInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the jump again: ${jumpSaid})`);
        await sleep(1200);
      }
      await rested(R, P);
      await walkTo(pat, P, 900);
      await walkTo(rob, R, 700, 1);
      await sleep(300);
      await sam.evaluate((s) => window.watchMoves(s, 2500), R);
      mark = ada.seen.length;
      const placed = await where();
      const throwFrom = await roomClock(ada);
      await pat.evaluate((s) => (window.__jumpOnHookOf = s), R);
      await rob.keyboard.press("KeyX");
      // The ping goes the moment Ada's socket hears the jump relayed.
      const isHop = (m) => m.t === "m" && m.s === P && m.j;
      const hopped = ada
        .wait(isHop, ROOM_WAIT_MS, mark)
        .then(() => roomClock(ada))
        .catch(() => null);
      jumped = await after((m) => m.t === "hk" && m.s === R, ROOM_WAIT_MS, mark);
      // One socket hears the room's words in its order: a jump relayed after the verdict reached
      // the room after it judged the hook, too late for it (or the room took none: Pat pulled).
      const heard = ada.seen.slice(mark);
      const hop = jumped && heard.findIndex(isHop) >= 0 && heard.findIndex(isHop) < heard.indexOf(jumped);
      const jumpBy = hop ? await hopped : null;
      // When the tip reached Pat after the room took the throw: no sooner than this (the rule's own
      // reach, from where the room had them as Rob threw; Pat jumps where he stands).
      const strikes = Math.floor(strikeIn(Math.abs(placed[P].x - placed[R].x)));
      const clocked = throwFrom !== null && jumpBy !== null;
      jumpInTime = clocked && jumpBy <= throwFrom + strikes + HOOK_LATE_MS;
      jumpSaid = `Pat jumps as it arrives: the hook passes under him (${JSON.stringify(jumped && { o: jumped.o, to: jumped.to })}; ${clocked ? `the room had the jump at most ${jumpBy - throwFrom} ms after the earliest it can have taken Rob's throw, whose tip reached Pat ${strikes} ms after it, and takes a jump until ${HOOK_LATE_MS} ms after that` : `not clocked${hop ? "" : ": the room relayed no jump from Pat before its verdict"}`}; try ${attempt})`;
    }
    if (jumped?.o === "jumped" || jumpInTime) check(jumped?.o === "jumped" && jumped.to === P, jumpSaid);
    else seen(null, jumpSaid, "the room may have had Pat's jump after the hook reached him and its allowance for the network");
    // The hook flies on past a jump to the end of its reach (none to judge when Pat was rightly pulled).
    const miss = jumped?.o === "jumped" ? await after((m) => m.t === "hk" && m.s === R && m.o !== "jumped", ROOM_WAIT_MS, mark) : null;
    if (jumped?.o === "jumped") check(miss?.o === "miss", `and flies on to the end of its reach and winds back (${miss?.o})`);
    if (miss) await drawnPast(sam, R, (h) => h.t === "hk" && h.s === R && h.o === "miss", 0);
    // Every frame Sam's phone drew while this hook flew on to the end of its reach (after its aim,
    // until the phone heard the miss) shows the chain out.
    const pathNow = (await seenOn(sam, R)).path ?? [];
    const heardNow = await sam.evaluate(() => window.__heard ?? []);
    const threw = heardNow.filter((h) => h.t === "hook" && h.s === R).at(-1)?.at ?? null;
    const missed = threw === null ? null : (heardNow.find((h) => h.t === "hk" && h.s === R && h.at > threw && h.o === "miss")?.at ?? null);
    const outFrames = threw === null || missed === null ? [] : pathNow.filter(([t]) => t > threw + HOOK_AIM_MS + 100 && t < chainEnd(threw, missed, 0));
    seen(!miss ? null : threw === null || missed === null ? false : outFrames.length === 0 ? null : outFrames.every((f) => f[4]), `Sam's phone draws the chain out while the hook flies on past Pat (${outFrames.length} frames in the flight, ${outFrames.filter((f) => f[4]).length} with the chain)`);
    // Pat's phone kicks 100 ms after it hears Rob throw, timed by the page: the hook reaches Pat
    // about 290 ms after the throw, and a kick from 260 ms before to 100 ms after bats it away.
    // A starved page (3D on GitHub's runner) can hear the throw or run its timer so late that the
    // room has its verdict before any kick from Pat: that kick was never made in time, and the
    // setup is tried again (three times at most). A kick the room heard in time must bat it away.
    const kickTries = [];
    let parried = null;
    let kicked = null;
    let before = 0;
    for (let tries = 0; tries < 3; tries++) {
      await rested(R, P);
      // Pat out of a kick's reach of Rob (130), well within his hook's.
      await walkTo(pat, P, 960, -1);
      await walkTo(rob, R, 700, 1);
      await sleep(300);
      before = (await where())[P].x;
      mark = ada.seen.length;
      await pat.evaluate((s) => (window.__kickOnHook = { of: s, after: 100 }), R);
      await rob.keyboard.press("KeyX");
      parried = await after((m) => m.t === "hk" && m.s === R, 3000, mark);
      const heard = ada.seen.slice(mark);
      const verdictAt = heard.indexOf(parried);
      const kickAt = heard.findIndex((m) => m.t === "b" && m.s === P);
      kicked = kickAt >= 0 ? heard[kickAt] : null;
      const inTime = !!parried && kickAt >= 0 && kickAt < verdictAt;
      kickTries.push(`${parried?.o ?? "no verdict"}${inTime ? "" : ", with no kick from Pat before it"}`);
      if (inTime || !parried) break;
      // Late: let the kick that may still come land, so the next try starts from rest.
      await sleep(1500);
    }
    check(parried?.o === "parry" && parried.to === P, `Pat kicks toward Rob as it arrives: batted away (${JSON.stringify(parried && { o: parried.o, to: parried.to })}; Pat's kick ${JSON.stringify(kicked && { to: kicked.to, f: kicked.f })}; tries: ${kickTries.join("; ")})`);
    check(Math.abs((await where())[P].x - before) < 2, "and Pat stays where he was");

    section(`${look}: the hook train, and the hook back (a bonk)`);
    // Ada throws as Rob's hook reaches Pat: hers must reach Rob after the room has caught Pat on
    // Rob's (or Rob is pulled alone), and within TRAIN_MS of it. Judged on the room's clock: a
    // ping is answered with the room's time (party-kit/src/worker/room.js), so pings on each side
    // of a throw bracket when the room took it. Ada throws only once the room has Rob's throw
    // (so hers can never come first), a moment later. A train that does not come is a failure
    // only when the brackets prove the room had both catches in order and within TRAIN_MS; if
    // they cannot (a busy machine: Rob's key reached the room late, or the room judged late), the
    // setup is tried again, three times at most. (Timed on the test's own clock, Ada's hook once
    // reached Rob before he had caught Pat: {"o":"pull","to":1}, no train.)
    const [adaX, robX, patX] = [560, 820, 980];
    let robs = null;
    let adas = null;
    let trainJudged = false;
    let trainSaid = "";
    for (let attempt = 1; attempt <= 3 && !(adas?.tr || trainJudged); attempt++) {
      if (attempt > 1) {
        console.log(`     (the hook train again: ${trainSaid})`);
        await sleep(1200);
      }
      await rested(R, P, A);
      // Ada (a robot) on the left facing right, Rob in the middle facing right, Pat on the right.
      await walkTo(pat, P, patX);
      await walkTo(rob, R, robX, 1);
      ada.goto(adaX);
      ada.send({ t: "m", x: adaX, d: 1, r: ada.rev });
      ada.send({ t: "m", x: adaX, d: 0, r: ada.rev });
      await sleep(400);
      await watchAll(P, 2000);
      mark = ada.seen.length;
      const placed = await where();
      const robEarliest = await roomClock(ada);
      await rob.keyboard.press("KeyX");
      const robThrew = await after((m) => m.t === "hook" && m.s === R, 3000, mark);
      const robLatest = robThrew ? await roomClock(ada) : null;
      await sleep(100);
      const adaThrown = roomClock(ada);
      ada.send({ t: "hook" });
      const adaThrownAfter = roomClock(ada);
      robs = await after((m) => m.t === "hk" && m.s === R, 3000, mark);
      adas = await after((m) => m.t === "hk" && m.s === A, 3000, mark);
      const adaJudgedBy = adas ? await roomClock(ada) : null;
      const [adaEarliest, adaLatest] = await Promise.all([adaThrown, adaThrownAfter]);
      // When each tip reached its catch, as the brackets allow (the pieces as placed: Rob stands
      // still to throw, and is pulled only by Ada's hook); the room judges a catch HOOK_LATE_MS on.
      const robStrikes = strikeIn(Math.abs(placed[P].x - placed[R].x));
      const adaStrikes = strikeIn(Math.abs(placed[R].x - placed[A].x));
      const order = (m) => (m ? ada.seen.indexOf(m, mark) : -1);
      const known = ![robEarliest, robLatest, adaEarliest, adaLatest, adaJudgedBy].includes(null) && !!robs && !!adas;
      // The room said Rob's verdict before Ada's (one socket keeps the room's order): it had
      // caught Pat on Rob's hook first. And it judged Ada's catch at most TRAIN_MS after: Rob's
      // was judged no sooner than his earliest throw allows, Ada's by the ping after her verdict.
      const soonest = known ? robEarliest + robStrikes + HOOK_LATE_MS : null;
      const most = known ? adaJudgedBy - soonest : null;
      trainJudged = known && order(robs) < order(adas) && most <= TRAIN_MS;
      trainSaid = `Ada's hook catches Rob mid-pull and Pat comes along behind (${JSON.stringify(adas && { o: adas.o, to: adas.to, tr: adas.tr })}; Rob's hook ${robs?.o ?? "no verdict"}; the room took Rob's throw at ${robEarliest} to ${robLatest} and Ada's at ${adaEarliest} to ${adaLatest}, ${known ? `said Rob's verdict ${order(robs) < order(adas) ? "first" : "after Ada's"} and judged Ada's catch ${Math.round(adaEarliest + adaStrikes - (robLatest + robStrikes))} to ${Math.round(most)} ms after Rob's` : "and some of it is unknown"}; a train's window is ${TRAIN_MS} ms; throw ${attempt})`;
    }
    const trained = !!adas?.tr;
    at = await where();
    check(robs?.o === "pull" && robs.to === P, `Rob's hook drags Pat in (${robs?.o})`);
    if (trained || trainJudged) {
      check(adas?.o === "pull" && adas.to === R && adas.tr?.s === P, trainSaid);
      check(at[A].x < at[R].x && at[R].x < at[P].x, `all three end in a line: Ada ${at[A].x}, Rob ${at[R].x}, Pat ${at[P].x}`);
    } else seen(null, trainSaid, "the room may have had the two catches out of order or too far apart for a train");
    if (trained) await drawnPast(sam, P, (h) => h.t === "hk" && h.s === A, MOVED.pull.ms - 20);
    const train = trained ? await drewDuring(sam, P, (h) => h.t === "hk" && h.s === A, 20, MOVED.pull.ms - 20, (f) => f[6] === "pull") : null;
    seen(train ? train.ok : null, `Sam's phone draws Pat pulled along, upright (${train?.story ?? "no train"})`);

    // The hook back: Rob throws at Ada, and Ada throws back while his hook is out. She throws once
    // her socket hears the room take Rob's throw, between pings on the room's clock (see roomClock):
    // his tip reaches her `robStrikes` ms after the room took his throw, and if her hook is out by
    // then the room has them hook each other. (Sent at once from here, Rob's key could reach the
    // room late on a busy machine: Ada's hook then pulled him first, and there was no bonk.) Judged
    // only when the pings prove her hook was out in time; otherwise thrown again (TRIES times),
    // after which it is not seen, which fails the run.
    let bonk = null;
    let bonkInTime = false;
    let bonkSaid = "";
    for (let attempt = 1; attempt <= TRIES && !(bonk?.o === "bonk" || bonkInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the hook back again: ${bonkSaid})`);
        await sleep(1200);
      }
      await rested(R, A);
      // Pat well out of the way, so each robot's hook meets the other first.
      await walkTo(pat, P, 1450);
      await walkTo(rob, R, 900, -1);
      ada.goto(680);
      ada.send({ t: "m", x: 680, d: 1, r: ada.rev });
      ada.send({ t: "m", x: 680, d: 0, r: ada.rev });
      await sleep(400);
      await watchAll(R, 1500);
      mark = ada.seen.length;
      const placed = await where();
      const robFrom = await roomClock(ada);
      const adaThrows = ada
        .wait((m) => m.t === "hook" && m.s === R, ROOM_WAIT_MS, mark)
        .then(() => {
          const before = roomClock(ada);
          ada.send({ t: "hook" });
          return Promise.all([before, roomClock(ada)]);
        })
        .catch(() => null);
      await rob.keyboard.press("KeyX");
      const adaAt = await adaThrows;
      bonk = await after((m) => m.t === "hk" && m.o !== "jumped", ROOM_WAIT_MS, mark);
      const robStrikes = Math.round(strikeIn(Math.abs(placed[R].x - placed[A].x)));
      const clocked = robFrom !== null && !!adaAt && !adaAt.includes(null);
      bonkInTime = clocked && adaAt[1] < robFrom + robStrikes;
      bonkSaid = `Rob and Ada hook each other: both yanked together, and they bonk heads (${bonk?.o ?? "no verdict"}; ${clocked ? `the room took Ada's hook ${adaAt[0] - robFrom} to ${adaAt[1] - robFrom} ms after the earliest it can have taken Rob's, whose tip reached her ${robStrikes} ms after his throw` : "not clocked"}; throw ${attempt})`;
    }
    at = await where();
    if (bonk?.o === "bonk" || bonkInTime) check(bonk?.o === "bonk", bonkSaid);
    else seen(null, bonkSaid, "the room may have had Ada's hook only after Rob's tip reached her");
    if (bonk?.o === "bonk") {
      check(Math.abs(at[R].x - at[A].x) <= 70, `they end head to head (${at[A].x} and ${at[R].x})`);
      await drawnPast(pat, R, (h) => h.t === "hk" && h.o === "bonk", MOVED.bonk.ms - 20);
    }
    const bonked = bonk?.o === "bonk" ? await drewDuring(pat, R, (h) => h.t === "hk" && h.o === "bonk", 20, MOVED.bonk.ms - 20, (f) => f[6] === "bonk") : { ok: bonkInTime ? false : null, story: "the room said no bonk" };
    seen(bonked.ok, `Pat's phone draws Rob's bonk, upright (${bonked.story})`);

    // ================================================================ the legs
    section(`${look}: Rob's legs go up, and Pat's kick swings under him; every phone draws the legs`);
    // Pat's kick, pressed a moment after the room says the legs are up, must reach the room before
    // they come down (STILT_MS from when the room had them). Judged on the room's clock (see
    // roomClock): a ping before Rob's key says the earliest the room can have had the legs, one
    // after the kick the latest it can have had the kick. When those cannot prove the kick came
    // while the legs were up (a busy machine held the key or the kick back), it is set up again
    // (TRIES times), after which it is not seen, which fails the run.
    let up = null;
    let under = null;
    let upAt = Date.now();
    let underInTime = false;
    let underSaid = "";
    let tagChecked = false;
    for (let attempt = 1; attempt <= TRIES && !(under?.to === -1 || underInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the kick under the legs again: ${underSaid})`);
        await sleep(STILT_MS);
      }
      // Ada (bonked into the middle just now) well out of the way of every kick and hook from here on.
      await rested(A);
      ada.goto(1780);
      await rested(R, P);
      await walkTo(rob, R, 900);
      await walkTo(pat, P, 820, 1);
      await sleep(300);
      await watchAll(R, 1600);
      mark = ada.seen.length;
      const legsFrom = await roomClock(ada);
      await rob.keyboard.press("ArrowUp");
      up = await after((m) => m.t === "stilts" && m.s === R, ROOM_WAIT_MS, mark);
      upAt = Date.now();
      await sleep(200);
      await pat.keyboard.press("KeyX");
      under = await after((m) => m.t === "b" && m.s === P, ROOM_WAIT_MS, mark);
      const kickBy = under ? await roomClock(ada) : null;
      const clocked = legsFrom !== null && kickBy !== null;
      underInTime = !!up && clocked && kickBy < legsFrom + STILT_MS;
      underSaid = `Pat's kick swings through the gap: it hits nobody (${JSON.stringify(under && { to: under.to })}; ${clocked ? `the room had the kick at most ${kickBy - legsFrom} ms after the earliest it can have had Rob's legs, which are up ${STILT_MS} ms` : "not clocked"}; try ${attempt})`;
      if (look === "flat" && up && !tagChecked) {
        // Up on its legs, the robot's name tag stays clear of the row of signs over the boxes:
        // measured inside the first frame Sam's phone draws with the legs fully out (a page that
        // heard the room late had not lifted them yet when a fixed 200 ms had passed).
        const overlap = await sam.evaluate(
          ([s, ms]) =>
            new Promise((done) => {
              const read = () => {
                if (!(window.movesOn(s)?.legs > 80)) return;
                window.__afterDraw.delete(read);
                clearTimeout(late);
                const v = globalThis.__partyRoom.view;
                const tag = v.pieces.get(s).tag.getBoundingClientRect();
                done(v.boxes.some((b) => {
                  const r = b.sign.getBoundingClientRect();
                  return tag.left < r.right && tag.right > r.left && tag.top < r.bottom - 1 && tag.bottom > r.top;
                }));
              };
              const late = setTimeout(() => {
                window.__afterDraw.delete(read);
                done(null);
              }, ms);
              window.__afterDraw.add(read);
            }),
          [R, STILT_MS],
        );
        if (overlap !== null) {
          tagChecked = true;
          check(!overlap, "Rob's name tag, lifted with his legs, stays clear of the signs");
        }
      }
    }
    if (look === "flat" && !tagChecked) seen(null, "Rob's name tag, lifted with his legs, stays clear of the signs", "Sam's phone drew no frame with the legs fully out");
    check(up?.for === STILT_MS, `the room tells everybody Rob's legs are up for ${up?.for} ms`);
    if (under?.to === -1 || underInTime) check(under?.to === -1, underSaid);
    else seen(null, underSaid, "the room may have had the kick after the legs came down");
    // Fully out from their rise until they start to drop (shared/robot.js, stiltPose). Judged
    // before any page reloads: a page loading the 3D view can starve the others of frames. Rob's
    // own phone from his press, as it draws them (drewDuring, ownLegs). (Only legs the kick went
    // under: a kick that knocked him took them down early.)
    const robsLegs = (h) => h.t === "stilts" && h.s === R;
    if (under?.to === -1) await Promise.all([sam, rob].map((page) => drawnPast(page, R, robsLegs, STILT_MS - STILT_DROP_MS - 50)));
    for (const [name, page] of [["Sam", sam], ["Rob", rob]]) {
      const legs = under?.to === -1 ? await drewDuring(page, R, robsLegs, STILT_SQUAT_MS + 250, STILT_MS - STILT_DROP_MS - 50, (f) => f[2] > 80, { ownLegs: page === rob }) : { ok: null, story: "the kick did not go under them" };
      seen(legs.ok, `${name}'s phone draws Rob's legs out (${legs.story})`);
    }
    // Up again, and a phone reloaded while they are up draws them up if they still are when it
    // draws again, and down if they came down before it was back (a busy machine can take seconds
    // to reload). The room's own address, as a reload of the room's page is (the join link would
    // ask for a name again).
    // Pat stands facing left first: his reloaded phone draws him so, as it does every standing
    // piece (a fresh page once drew them all facing right until each next walked or kicked).
    await turnLeft(pat, P);
    await rested(R);
    const restedAt = Date.now();
    const beforeKey = { room: (await where())[R], page: await rob.evaluate(() => globalThis.__partyRoom?.moves ?? null), sinceUp: Date.now() - upAt };
    mark = ada.seen.length;
    await rob.keyboard.press("ArrowUp");
    const upAgain = await after((m) => m.t === "stilts" && m.s === R, 2000, mark);
    // When not: what Rob's own page heard of its legs (a refusal says why), and its key's arrival.
    const upWhy = upAgain ? "" : `; Rob's page heard ${JSON.stringify((await rob.evaluate(() => window.__heard ?? [])).filter((h) => h.t.startsWith("stilts")).slice(-3))}, holds ${JSON.stringify(await rob.evaluate(() => globalThis.__partyRoom?.moves ?? null))}, the room has him ${JSON.stringify((await where())[R])}; just before the key (${Date.now() - restedAt} ms ago, ${beforeKey.sinceUp} ms after the first legs) the room had ${JSON.stringify(beforeKey.room)} and the page ${JSON.stringify(beforeKey.page)}`;
    check(upAgain?.for === STILT_MS, `Rob's legs go up again (${upAgain?.for} ms${upWhy})`);
    await pat.evaluate((s) => sessionStorage.setItem("watchOnLoad", JSON.stringify({ seat: s, ms: 2500 })), R);
    await pat.goto(`${base}/lobby/?${lookQuery}`);
    await drawn(pat);
    await watchedFor(pat, R, 1200);
    const legsJudged = await reloadedDraws(pat, R, "legs");
    seen(legsJudged.ok, `Pat's phone, reloaded mid-legs, draws Rob as the room has him when it is back (${legsJudged.story})`);
    const patFaces = await facesOn(pat);
    check(patFaces.ok && patFaces.room[P] === -1, `Pat's reloaded phone draws every standing piece facing the way the room has it, his own left (${patFaces.story})`);
    await sleep(STILT_MS);

    // ================================================================ the slime
    section(`${look}: Sam taps Harden and Pat's kick bounces off; every phone draws the gem`);
    // Pat's phone kicks the moment it hears Sam harden, timed by the page: a key press from here
    // could reach a busy page after the harden (HARDEN_MS) is over. The kick bounces only if it
    // reaches the room while Sam is still hard: judged on the room's clock (see roomClock), a ping
    // before Sam's key (the earliest the room can have had the harden) and one after the kick (the
    // latest it can have had the kick). When they cannot prove the kick came in time (a busy page
    // heard the harden or ran its kick late), it is set up again (TRIES times), after which it is
    // not seen, which fails the run.
    let hard = null;
    let bounced = null;
    let bounceInTime = false;
    let bounceSaid = "";
    for (let attempt = 1; attempt <= TRIES && !(bounced?.bo === S || bounceInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the kick into the harden again: ${bounceSaid})`);
        await sleep(1200);
      }
      await rested(S, P);
      // Rob out of the way first: the heavy slime walking over to 1000 would push him along in front
      // of it, into Pat's kick (and Pat it pushes along too, so he walks back after).
      await walkTo(rob, R, 1500);
      await walkTo(sam, S, 1000);
      await rested(P);
      await walkTo(pat, P, 920, 1);
      // Both standing still where the room has them (a late key-up can leave a piece drifting).
      at = await settled(S, P);
      await watchAll(S, 1200);
      mark = ada.seen.length;
      await pat.evaluate((s) => (window.__kickOnHarden = s), S);
      const hardFrom = await roomClock(ada);
      await sam.keyboard.press("KeyX");
      hard = await after((m) => m.t === "slime" && m.s === S, ROOM_WAIT_MS, mark);
      // (The page's own key-down and key-up: the kick goes off as it comes up.)
      bounced = await after((m) => m.t === "b" && m.s === P, ROOM_WAIT_MS, mark);
      const kickBy = bounced ? await roomClock(ada) : null;
      const clocked = hardFrom !== null && kickBy !== null;
      bounceInTime = hard?.k === "harden" && clocked && kickBy < hardFrom + HARDEN_MS;
      bounceSaid = `Pat's kick bounces off and Pat is knocked back himself (${JSON.stringify(bounced && { to: bounced.to, bo: bounced.bo, x: bounced.x })}; ${clocked ? `the room had the kick at most ${kickBy - hardFrom} ms after the earliest it can have had the harden, which lasts ${HARDEN_MS} ms` : "not clocked"})${bounced?.bo === S ? "" : `; the kick facing ${bounced?.f}, ${bounced && hard ? bounced.at - hard.at : "?"} ms after the harden was heard here; before it Pat ${JSON.stringify(at[P])}, Sam ${JSON.stringify(at[S])}; now Pat ${JSON.stringify((await where())[P])}, Sam ${JSON.stringify((await where())[S])}`}; try ${attempt}`;
    }
    check(hard?.k === "harden", `a tap: the room tells everybody Sam hardened (${hard?.k})`);
    if (bounced?.bo === S || bounceInTime) {
      check(bounced?.bo === S && bounced.to === -1, bounceSaid);
      check(bounced && bounced.x < at[P].x - 60 && Math.abs((await where())[S].x - at[S].x) < 2, "Pat lands back the way he came; Sam stays put");
    } else seen(null, bounceSaid, "the room may have had the kick after the harden was over");
    const hardened = (h) => h.t === "slime" && h.s === S && h.k === "harden";
    await Promise.all([rob, pat].map((page) => drawnPast(page, S, hardened, HARDEN_MS - 150)));
    for (const [name, page] of [["Rob", rob], ["Pat", pat]]) {
      const gem = await drewDuring(page, S, hardened, SNAP_MS + 50, HARDEN_MS - 150, (f) => f[5]);
      seen(gem.ok, `${name}'s phone draws Sam as a gem (${gem.story})`);
    }

    section(`${look}: Sam holds Harden (goes soft), Rob's hook sticks, and Rob is dragged to Sam`);
    // Rob's hook sticks only if its tip reaches Sam while he is soft. Judged on the room's clock (see
    // roomClock): how long the room keeps him soft, its own word read just after a ping (the
    // earliest the soft can end), against a ping once the room has Rob's throw (the latest it can
    // have had it) and the tip's flight. When they cannot prove the tip came in time (a busy
    // machine held Rob's key back), it is set up again (TRIES times), after which it is not seen,
    // which fails the run.
    let soft = null;
    let softWhy = "";
    let stuck = null;
    let stood = null;
    let stuckInTime = false;
    let stuckSaid = "";
    for (let attempt = 1; attempt <= TRIES && !(stuck?.o === "stuck" || stuckInTime); attempt++) {
      if (attempt > 1) {
        console.log(`     (the hook into the soft slime again: ${stuckSaid})`);
        await sleep(1200);
      }
      await rested(S, R, P);
      await walkTo(pat, P, 1500);
      await walkTo(sam, S, 1000);
      await walkTo(rob, R, 800, 1);
      // Where Sam stands as he goes soft: Rob is dragged to touch him there (a soft slime stays put).
      stood = await settled(S, R);
      await watchAll(S, 1500);
      mark = ada.seen.length;
      // Held until the room says Sam went soft (a fixed hold could reach a busy page as a tap).
      await sam.keyboard.down("KeyX");
      soft = await after((m) => m.t === "slime" && m.s === S && m.k === "absorb", ROOM_WAIT_MS, mark);
      // When it did not: what the room said about Sam's moves meanwhile, and what Sam's own page thought.
      softWhy = soft
        ? ""
        : `; the room said ${JSON.stringify(ada.seen.slice(mark).filter((m) => (m.s === S && m.t !== "m") || m.t === "vote").map((m) => m.t + (m.k ? ":" + m.k : "") + (m.t === "vote" ? (m.vote.count ? ":count" : "") : "")))}, Sam's room record ${JSON.stringify((await where())[S])}, his page ${JSON.stringify(await sam.evaluate(() => ({ phase: globalThis.__partyRoom?.view?.room?.phase, note: document.querySelector(".note")?.textContent ?? null, active: document.activeElement?.tagName })))}`;
      const viewFrom = soft ? await roomClock(ada) : null;
      const softLeft = soft ? ((await where())[S].soft ?? 0) : 0;
      await rob.keyboard.press("KeyX");
      const thrown = await after((m) => m.t === "hook" && m.s === R, ROOM_WAIT_MS, mark);
      const throwBy = thrown ? await roomClock(ada) : null;
      stuck = await after((m) => m.t === "hk" && m.s === R, ROOM_WAIT_MS, mark);
      await sam.keyboard.up("KeyX");
      const strikes = Math.round(strikeIn(Math.abs(stood[S].x - stood[R].x)));
      const clocked = viewFrom !== null && throwBy !== null;
      stuckInTime = !!soft && clocked && throwBy + strikes < viewFrom + softLeft;
      stuckSaid = `Rob's hook sticks to Sam (${stuck?.o ?? "no verdict"}; ${clocked ? `its tip reached him at most ${throwBy + strikes - viewFrom} ms after a look at the room that had him soft ${softLeft} ms more` : "not clocked"}; try ${attempt})`;
    }
    check(soft?.for === ABSORB_MS, `held: the room tells everybody Sam went soft (${soft?.k}${softWhy})`);
    at = await where();
    if (stuck?.o === "stuck" || stuckInTime) {
      check(stuck?.o === "stuck" && stuck.to === S, stuckSaid);
      // Touching Sam, unless that spot is in a light that is on (a box's pool): then just short of it.
      const dragTo = await landing(stood[R].x, stood[S].x - 64);
      check(Math.abs(at[R].x - dragTo) <= 2 && at[S].x === stood[S].x, `and Rob is dragged across to Sam (${at[R].x}, where the room's landing rule puts him: ${Math.round(dragTo)}; Sam at ${at[S].x}, where he stood as he went soft: ${stood[S].x})`);
    } else seen(null, stuckSaid, "the room may have had Rob's hook too late to find Sam soft");
    const absorbed = (h) => h.t === "slime" && h.s === S && h.k === "absorb";
    await Promise.all([rob, pat].map((page) => drawnPast(page, S, absorbed, ABSORB_MS - 100)));
    for (const [name, page] of [["Rob", rob], ["Pat", pat]]) {
      const soft = await drewDuring(page, S, absorbed, 100, ABSORB_MS - 100, (f) => f[3]);
      seen(soft.ok, `${name}'s phone draws Sam soft (${soft.story})`);
    }

    section(`${look}: Sam's own phone reloaded while it is soft draws it soft`);
    // Pat stands facing left: Sam's reloaded phone, which heard none of his moves, draws him so.
    await turnLeft(pat, P);
    await rested(S);
    mark = ada.seen.length;
    // Held until the room says Sam went soft (a fixed hold could reach a busy page as a tap).
    await sam.keyboard.down("KeyX");
    const wentSoft = await after((m) => m.t === "slime" && m.s === S && m.k === "absorb", 2000, mark);
    await sam.keyboard.up("KeyX");
    if (!wentSoft) check(false, `Sam went soft before the reload (the room said ${JSON.stringify(ada.seen.slice(mark).filter((m) => m.s === S && m.t !== "m").map((m) => m.t + (m.k ? ":" + m.k : "")))})`);
    // Soft for ABSORB_MS, then melting (SLIME's MELT_MS): drawn soft if it still is when the phone
    // draws again, and not if the absorb was over before it was back.
    // Watched long enough to see its move button come ready too (the cooldown is SLIME_COOLDOWN_MS).
    await sam.evaluate(([s, ms]) => sessionStorage.setItem("watchOnLoad", JSON.stringify({ seat: s, ms })), [S, SLIME_COOLDOWN_MS + 1000]);
    await sam.goto(`${base}/lobby/?${lookQuery}`);
    await drawn(sam);
    await watchedFor(sam, S, 1200);
    const softJudged = await reloadedDraws(sam, S, "soft");
    seen(softJudged.ok, `Sam's own phone, reloaded while soft, draws Sam as the room has him when it is back (${softJudged.story})`);
    const samFaces = await facesOn(sam);
    check(samFaces.ok && samFaces.room[P] === -1, `Sam's reloaded phone draws every standing piece facing the way the room has it, Pat left (${samFaces.story})`);
    // The reloaded phone takes its harden's cooldown from the room: its move button is ready when
    // the room's cooldown ends, not however long the view took to load later (a press in between
    // would be dropped on the phone, the room never hearing it).
    // Judged on the page's own clock: when its button came ready, against when the first room it
    // heard said the cooldown ends.
    const readyAt = await sam.evaluate(
      () =>
        new Promise((done) => {
          const t0 = performance.now();
          const tick = () => {
            // Seen ready by the watch from the phone's first frame, or now.
            if (window.__readyAt != null) return done(window.__readyAt);
            if (document.querySelector(".ctl-bump")?.classList.contains("ready")) return done(performance.now());
            if (performance.now() - t0 > 8000) return done(null);
            setTimeout(tick, 5);
          };
          tick();
        }),
    );
    // Not before the phone draws its first frame (the button is not on the screen until then), and
    // by the room it drew from: the last whole room it heard before that frame.
    const own = await seenOn(sam, S);
    const ownPath = own.path ?? [];
    const firstFrameAt = ownPath[0]?.[0] ?? null;
    const first = await roomAt(sam, firstFrameAt ?? Infinity);
    const dueAt = first && firstFrameAt !== null ? Math.max(first.at + first.slimeCool[S], firstFrameAt) : null;
    const lag = readyAt === null || dueAt === null ? null : Math.round(readyAt - dueAt);
    // Ready by the second frame the page drew from then (the button is set in the page's own frame,
    // which can run after the watch's in the same one), or within 100 ms where frames come faster.
    // Every frame the page ran counts (a page starved of frames on a busy machine shows it late,
    // but never later than its next frame or two).
    const pageFrames = await sam.evaluate(() => window.__frameTimes.slice());
    const framesFrom = dueAt === null ? [] : pageFrames.filter((t) => t >= dueAt - 1);
    const frameAfter = framesFrom[1] ?? (framesFrom[0] === undefined ? null : framesFrom[0] + 50);
    const inTime = lag !== null && (lag < 100 || (frameAfter !== null && readyAt <= frameAfter));
    const firstFrames = ownPath.slice(0, 6).map(([t, , , , , , , , cls]) => `${Math.round(t - (dueAt ?? t))}ms:${cls}`);
    // (A page that drew no frame at all for seconds from when it was due, starved by a busy
    // machine, cannot show when it would have: unseen.)
    const starved = lag !== null && !inTime && (framesFrom[0] === undefined || framesFrom[0] - dueAt > 2000);
    seen(starved ? null : inTime, `Sam's reloaded phone has its move ready when the room said it would be (${lag} ms after${frameAfter !== null ? `, the next frame ${Math.round(frameAfter - dueAt)} ms after` : ""}; the first room it heard gave ${first?.slimeCool[S]} ms, and it first drew ${first && firstFrameAt !== null ? Math.round(firstFrameAt - first.at) : "?"} ms after hearing it${inTime ? "" : `; its first frames, from when it was due: ${firstFrames.join(", ")}`})`);

    section(`${look}: a hold survives a page that stalls drawing; an absorb the room refuses is taken back on Sam's own phone`);
    await rested(S);
    // Sam's page draws no frame for 900 ms from the press: the hold still turns soft (a timer, not a frame).
    // The key stays down until the page sends its absorb (or 2 s): on a busy machine the key's
    // events can reach the page late, and a fixed hold could reach it as a tap. Judged by the
    // page's own clock: the absorb went HOLD_MS after the page heard the key, while it drew nothing.
    mark = ada.seen.length;
    await sam.evaluate(() => {
      window.__stallOnKey = 900;
      window.__sent = [];
    });
    await sam.keyboard.down("KeyX");
    await sam.waitForFunction(() => window.__sent.some((m) => m.k === "absorb"), null, { timeout: ROOM_WAIT_MS, polling: 15 }).catch(() => null);
    await sam.keyboard.up("KeyX");
    const stalled = await after((m) => m.t === "slime" && m.s === S && m.k === "absorb", ROOM_WAIT_MS, mark);
    const stallTimes = await sam.evaluate(() => ({ key: window.__keyAt, stallUntil: window.__stallUntil, absorb: window.__sent.find((m) => m.k === "absorb")?.at ?? null, frames: window.__framesAsked.slice() }));
    const sentIn = stallTimes.absorb === null ? null : Math.round(stallTimes.absorb - stallTimes.key);
    // Sent by its timer, not by a frame: no frame the page asked for after the key (each is held
    // back by the stall) ran before the absorb went. (A frame already asked for when the key went
    // down runs anyway; and on a busy machine the timer itself can run late, after the stall: what
    // matters is that no frame did it.)
    const framesBetween = stallTimes.absorb === null ? [] : stallTimes.frames.filter(([asked, ran]) => asked > stallTimes.key && ran < stallTimes.absorb).map(([, ran]) => ran);
    check(sentIn !== null && sentIn >= HOLD_MS - 20 && framesBetween.length === 0, `Sam's page sent the absorb ${sentIn} ms after it heard the key (the hold is ${HOLD_MS} ms), with no frame drawn in between (${framesBetween.length}; the stall ended ${stallTimes.absorb === null ? "-" : Math.round(stallTimes.absorb - stallTimes.stallUntil)} ms before it)`);
    // When it did not: what the room said about Sam meanwhile, and what Sam's own page had.
    const stalledWhy = stalled
      ? ""
      : `; the room said ${JSON.stringify(ada.seen.slice(mark).filter((m) => m.s === S && m.t !== "m").map((m) => m.t + (m.k ? ":" + m.k : "")))}, Sam's room record ${JSON.stringify((await where())[S])}, his page ${JSON.stringify(await sam.evaluate((s) => ({ phase: globalThis.__partyRoom?.view?.room?.phase, goo: globalThis.__partyRoom?.view?.pieces?.get(s)?.goo ?? null, active: document.activeElement?.tagName, visible: document.visibilityState, focus: document.hasFocus() }), S))}`;
    // The room takes the turn up to ABSORB_TURN_MS after the press: a page whose timer the machine
    // held back past that (it ran, but too late) is too busy to judge this by.
    seen(sentIn !== null && sentIn > ABSORB_TURN_MS - 120 ? null : stalled?.for === ABSORB_MS, `held while the page drew nothing: Sam still goes soft (${stalled?.k ?? "no absorb"}; sent ${sentIn} ms after the key${stalledWhy})`);
    await sleep(1400);
    await rested(S);
    // The absorb reaches the room after the harden it would turn: refused (slime-no), and Sam's own
    // phone takes back the soft it drew at once, not when its own absorb would have ended.
    // Held back until 100 ms past the turn's limit, counted from when Sam's page heard the room take
    // the harden: so on the room's own clock it is late, whenever the harden reached the room. (A
    // fixed 0.75 s from the page's send made it late by only 30 ms: on a busy machine the harden
    // reached the room late too, and the absorb came in time and was taken.)
    await sam.evaluate(
      ([s, ms]) => {
        const from = performance.now();
        window.__late = { test: /"k":"absorb"/, ms, after: (h) => h.t === "slime" && h.s === s && h.k === "harden" && h.at > from };
        window.__sent = [];
      },
      [S, ABSORB_TURN_MS + 100],
    );
    mark = ada.seen.length;
    // Every frame Sam's phone draws from before the press, judged on its own clock.
    await sam.evaluate((s) => window.watchMoves(s, 4000), S);
    // Held until the page sends its (held back) absorb; the press is timed from when the page heard the key.
    await sam.keyboard.down("KeyX");
    await sam.waitForFunction(() => window.__sent.some((m) => m.k === "absorb"), null, { timeout: ROOM_WAIT_MS, polling: 15 }).catch(() => null);
    await sam.keyboard.up("KeyX");
    // Until Sam's page has heard the room's refusal and drawn a while after it (or its watch is
    // over): a fixed 2.2 s judged a busy page that had not heard it yet.
    await sam
      .waitForFunction(
        (s) => {
          const no = (window.__heard ?? []).filter((h) => h.t === "slime-no" && h.at > window.__keyAt).at(-1)?.at;
          const w = window.__moves[s];
          return !w || performance.now() > w.until || (no !== undefined && (w.path.at(-1)?.[0] ?? -Infinity) >= no + 300);
        },
        S,
        { timeout: ROOM_WAIT_MS, polling: 50 },
      )
      .catch(() => null);
    await sam.evaluate(() => (window.__late = null));
    // When, after the press, Sam's phone stopped drawing him soft: by about 1.15 s with the refusal,
    // 1.44 s (its own absorb's end and melt) without it.
    // Judged on the phone's own clock against when it heard the refusal: soft before it, firm from
    // the first frame after it (a frame's grace). A refusal heard only after its own absorb would
    // have ended anyway (a busy machine) shows nothing either way: not seen.
    const lateSeen = await sam.evaluate((s) => ({ key: window.__keyAt, path: window.__moves[s]?.path ?? [], refused: (window.__heard ?? []).filter((h) => h.t === "slime-no").at(-1)?.at ?? null }), S);
    const since = (t) => t - lateSeen.key;
    const softFrames = lateSeen.path.filter(([t, , , soft]) => soft && t >= lateSeen.key);
    const refusedAt = lateSeen.refused === null ? null : since(lateSeen.refused);
    const softAfter = refusedAt === null ? [] : softFrames.filter(([t]) => since(t) > refusedAt + 40);
    const refusedRoom = !ada.seen.slice(mark).some((m) => m.t === "slime" && m.k === "absorb");
    check(refusedRoom && refusedAt !== null, `the late absorb is refused by the room, and Sam's phone hears so (${refusedAt === null ? "never" : `${Math.round(refusedAt)} ms after the press`})`);
    // Its own absorb would have ended HOLD_MS + ABSORB_MS + MELT_MS after the press.
    const ownEnd = HOLD_MS + ABSORB_MS + MELT_MS;
    seen(refusedAt === null ? false : softFrames.length === 0 || refusedAt > ownEnd - 100 ? null : softAfter.length === 0, `and Sam's phone, which drew it soft (${softFrames.length} frames from ${Math.round(softFrames.length ? since(softFrames[0][0]) : -1)} ms), draws it firm again once it hears the refusal (${softAfter.length ? `soft still at ${softAfter.map(([t]) => `${Math.round(since(t))}ms`).join(", ")}` : "none soft after"})`);

    section(`${look}: Sam walks into Pat and shoves him along`);
    await rested(S, P);
    await walkTo(pat, P, 1100);
    await walkTo(sam, S, 900, 1);
    await sleep(300);
    at = await where();
    // Watched for as long as the walk may take (up to SHOVE_WALK_MS).
    const SHOVE_WALK_MS = 15_000;
    await watchAll(P, SHOVE_WALK_MS + 500);
    mark = ada.seen.length;
    // Walked until the room has shoved Pat twice and 100 units along (or SHOVE_WALK_MS): a page that
    // draws few frames on a busy machine looks for the touch less often, so a fixed walk could end
    // first. (Five seconds by this machine's clock was such a fixed walk, for a starved page.)
    // Whether it also walked through him at some moment is said, not judged: the room holds a touch
    // on a walk the phone has not confirmed for TOUCH_GRACE_MS and then counts it as it was, a step
    // on, so a phone that draws few frames (and so confirms late) can see its slime catch up with
    // Pat and pass him; a slime that never pushes him along at all still fails.
    // Sam's own page watched too: whether it was drawing (and so looking for the touch) while it walked.
    await sam.evaluate(([s, ms]) => window.watchMoves(s, ms), [S, SHOVE_WALK_MS + 1000]);
    await sam.keyboard.down("ArrowRight");
    const walkFrom = Date.now();
    let shoves = [];
    let through = false;
    while (Date.now() - walkFrom < SHOVE_WALK_MS) {
      await sleep(100);
      shoves = ada.seen.slice(mark).filter((m) => m.t === "shove" && m.s === S && m.to === P);
      const now = await where();
      through ||= now[S].x > now[P].x;
      if (shoves.length >= 2 && now[P].x - at[P].x >= 100) break;
    }
    const walkMs = Date.now() - walkFrom;
    await sam.keyboard.up("ArrowRight");
    await sleep(400);
    const moved = (await where())[P].x - at[P].x;
    // What the room guarantees depends on Sam's page. Drawing (a frame at least every 150 ms: it
    // walks no further than its reach between two looks), it asks for each touch itself and keeps
    // Pat ahead: at least two shoves and 100 units. Starved of frames, it asks late or not at all,
    // and the room pushes on its own after the grace: at least one shove, by the rule accepted
    // for a slow phone (it may then pass him).
    const samFrames = (await sam.evaluate((s) => window.__moves[s]?.path ?? [], S)).map(([t]) => t);
    const walkFrames = samFrames.filter((t, i) => i > 0 && t - samFrames[0] < walkMs + 200);
    const gap = walkFrames.reduce((most, t, i) => (i ? Math.max(most, t - walkFrames[i - 1]) : most), 0);
    const drawing = walkFrames.length >= 3 && gap <= 150;
    const pushes = `Sam's walk shoves Pat ${shoves.length} times, ${moved} units along in ${walkMs} ms (Sam's page drew ${walkFrames.length} frames, the longest gap ${Math.round(gap)} ms)${through ? " (and at one moment walked through him)" : ""}`;
    check(drawing ? shoves.length >= 2 && moved >= 100 : shoves.length >= 1 && moved > 0, drawing ? `${pushes}: a page drawing pushes him along` : `${pushes}: a page starved of frames gets at least the room's own push`);
    const shovedPat = (h) => h.t === "shove" && h.to === P;
    await drawnPast(rob, P, shovedPat, MOVED.shove.ms - 20);
    const shoved = await drewDuring(rob, P, shovedPat, 20, MOVED.shove.ms - 20, (f) => f[6] === "shove");
    seen(shoved.ok, `Rob's phone draws Pat shoved, upright (${shoved.story})`);

    section(`${look}: Pat walks left, lets go and taps right in one burst of keys (a busy page), then kicks Sam ahead of him`);
    // The walk's key-up is sent at once; the tap right, down and up together, comes inside the
    // page's send gap (60 ms), so its own walk is never sent: the room still had Pat facing left
    // and kicked that way. Now the page's facing travels with its word and its kick.
    await rested(S, P);
    await walkTo(sam, S, 1080);
    await walkTo(pat, P, 1040);
    await settled(S, P);
    await pat.evaluate(
      () =>
        new Promise((done) => {
          const key = (type, k) => document.body.dispatchEvent(new KeyboardEvent(type, { key: k, code: k, bubbles: true }));
          key("keydown", "ArrowLeft");
          setTimeout(() => {
            key("keyup", "ArrowLeft");
            key("keydown", "ArrowRight");
            key("keyup", "ArrowRight");
            done();
          }, 100);
        }),
    );
    at = await settled(S, P);
    // Which way the page draws Pat: read right after its next frame, inside it (__afterDraw). The
    // view takes the page's own facing for its own piece only when it draws a frame, and the room's
    // echo of the walk (facing left) can land after the last one: a 3D page on a slow machine can
    // go a few hundred milliseconds without a frame, and nothing is shown in between. The bound is
    // the one for a starved page drawing again (SWAP_DRAWS_MS below: 2 frames in 15.7 s under load).
    const turned = await pat.evaluate(
      ([p, ms]) =>
        new Promise((done) => {
          const read = () => {
            window.__afterDraw.delete(read);
            clearTimeout(late);
            done(globalThis.__partyRoom?.view?.pieces?.get(p)?.face ?? null);
          };
          const late = setTimeout(() => {
            window.__afterDraw.delete(read);
            done("no frame drawn in 30 s");
          }, ms);
          window.__afterDraw.add(read);
        }),
      [P, 30_000],
    );
    const ahead = at[S].x - at[P].x;
    mark = ada.seen.length;
    await pat.keyboard.press("KeyX");
    const turnKick = await after((m) => m.t === "b" && m.s === P, 3000, mark);
    // Sam must be within a kick's reach ahead (the walk left ran on the page's own timer: a starved page walks further).
    const inReach = ahead > 0 && ahead < 120;
    // Wherever Sam ended up: the page turned right, and the room kicked right.
    check(turned === 1 && turnKick?.f === 1, `Pat's page faces right after the tap (${turned}), and the room kicks that way (${JSON.stringify(turnKick && { f: turnKick.f })})`);
    (inReach ? check : (ok, what) => seen(null, what))(
      turnKick?.to === S,
      `... and Sam, ${Math.round(ahead)} ahead, is knocked (${JSON.stringify(turnKick && { f: turnKick.f, to: turnKick.to })})`,
    );

    if (look === "3d") {
      // The host changes room, and Pat's phone takes long to load the next view: while it does,
      // its view is a stand-in (view-api.js). Rob's hook catches Pat and his legs go up meanwhile:
      // the page must not fail on any of it, and once the new view is up it draws what it heard.
      section(`${look}: Rob hooks Pat and raises his legs while the host changes room and Pat's view is slow to load`);
      // The next view's files are held back until the test lets them go (after the hook, the legs
      // and Ada's charge), however busy the machine: the view stands in for as long as that takes.
      let hold = null;
      const heldBack = [];
      await pat.route("**/lobby/**", async (route) => {
        if (hold && route.request().resourceType() !== "websocket") {
          heldBack.push(route.request().url().replace(/^.*\/lobby\//, ""));
          await hold.promise;
        }
        // (A request still held when the route is taken away is the page's no longer.)
        await route.continue().catch(() => {});
      });
      await rested(R, P);
      // Ada becomes a pawn: her charge, heard while Pat's view stands in, lasts as long as she holds it.
      ada.send({ t: "look", c: "pawn" });
      await ada.wait((m) => m.room?.members[A]?.character === "pawn", 4000).catch(() => null);
      await sleep(LOOK_COOLDOWN_MS);
      await walkTo(pat, P, 1000);
      await walkTo(rob, R, 820, 1);
      await settled(R, P);
      const failedBefore = errors.length;
      hold = {};
      hold.promise = new Promise((done) => (hold.release = done));
      mark = ada.seen.length;
      ada.send({ t: "pick", v: "ship" });
      const standing = await pat.waitForFunction(() => globalThis.__partyRoom?.view?.paused === true, null, { timeout: 8000, polling: 10 }).then(
        () => true,
        () => false,
      );
      // (What the room said to the pick, for a check that fails: the change, or why not.)
      const picked = ada.seen.slice(mark).find((m) => m.t === "pick" || m.t === "pick-no") ?? null;
      check(standing, `Pat's view stands in while the next one loads (the room said ${JSON.stringify(picked && { t: picked.t, v: picked.v, why: picked.why })}; Pat's page shows ${await pat.evaluate(() => globalThis.__partyRoom?.view?.look ?? "?")}; held back: ${heldBack.join(", ") || "nothing"})`);
      // Every frame Pat's page draws from here (none while it stands in), Rob's, Pat's and Ada's,
      // and what the new view has of their moves the moment it takes over.
      await pat.evaluate(([r, p, a]) => (window.watchMoves(r, 15000), window.watchMoves(p, 15000), window.watchMoves(a, 15000), window.watchSwap([r, p, a])), [R, P, A]);
      await rob.keyboard.press("KeyX");
      const caught = await after((m) => m.t === "hk" && m.s === R, 4000, mark);
      // The legs need only the hook back in (not its cooldown): once Rob's own page has heard its
      // verdict and lets its piece move again (a fixed 400 ms was too soon for a busy page, which
      // then dropped the press).
      await rob.waitForFunction(() => {
        const m = globalThis.__partyRoom?.moves;
        return !!m && m.rootedFor <= 0 && !m.down && m.stiltIn <= 0;
      }, null, { timeout: ROOM_WAIT_MS, polling: 20 }).catch(() => null);
      await rob.keyboard.press("ArrowUp");
      const legsUp = await after((m) => m.t === "stilts" && m.s === R, 3000, mark);
      // Until Pat's page has heard the legs too; then Ada holds her kick (and keeps holding it), and
      // once Pat's page has heard that, the files go.
      await pat.waitForFunction((r) => (window.__heard ?? []).some((h) => h.t === "stilts" && h.s === r), R, { timeout: 4000, polling: 10 }).catch(() => null);
      ada.send({ t: "kc" });
      await pat.waitForFunction(() => (window.__heard ?? []).some((h) => h.t === "kc"), null, { timeout: 4000, polling: 10 }).catch(() => null);
      const stillStanding = await pat.evaluate(() => globalThis.__partyRoom?.view?.paused === true);
      hold.release();
      hold = null;
      // However long the new view takes to build on a busy machine, something it must hand on is
      // always under way as it comes up: Ada jumps (a jump lasts JUMP_MS, and only the stand-in
      // carries it over: the page's own record of moves has no jumps) every so often until Pat's
      // page has its new view.
      for (let i = 0; i < 400; i++) {
        if (!(await pat.evaluate(() => globalThis.__partyRoom?.view?.paused === true))) break;
        ada.send({ t: "m", x: ada.x, d: 0, r: ada.rev, j: 1 });
        await sleep(110);
      }
      await pat.waitForFunction(() => globalThis.__partyRoom?.view && !globalThis.__partyRoom.view.paused && window.__room3d?.pieces?.size > 0, null, { timeout: 40000 });
      // The new view draws again, two frames within SWAP_DRAWS_MS: a frame loop that died after the
      // swap must fail here (the check of where it draws, below, says "not seen" for a page that
      // drew nothing, which a dead loop would otherwise pass as). A starved page still draws in that
      // time: in software under load 53 it drew 2 frames in 15.7 s, so the bound is wide.
      const SWAP_DRAWS_MS = 30_000;
      const drewAgain = await pat.evaluate(
        (ms) =>
          new Promise((done) => {
            const from = performance.now();
            let frames = 0;
            const end = (ok) => {
              window.__afterDraw.delete(count);
              done({ ok, frames, ms: Math.round(performance.now() - from) });
            };
            const count = () => ++frames >= 2 && end(true);
            window.__afterDraw.add(count);
            setTimeout(() => end(false), ms);
          }),
        SWAP_DRAWS_MS,
      );
      check(drewAgain.ok, `Pat's new view draws again after the swap (${drewAgain.frames} frames in ${drewAgain.ms} ms; at most ${SWAP_DRAWS_MS} ms for two)`);
      await sleep(2000);
      const said = ada.seen.slice(mark).filter((m) => ["pick", "pick-no", "hook", "hook-no", "hk", "stilts", "stilts-no", "kc"].includes(m.t)).map((m) => [m.t, m.s, m.o ?? m.v ?? m.why].filter((v) => v !== undefined).join(":")).join(" ");
      check(stillStanding && caught && legsUp, `the hook (${caught?.o}) and the legs (${!!legsUp}) came while Pat's view stood in (${stillStanding}; the room said ${said || "nothing"}; held back: ${heldBack.join(", ") || "nothing"})`);
      // The new view draws what was heard while it loaded (the stand-in hands it on: view-api.js,
      // replay): Pat pulled and still safe from it, Rob's legs up, for as long as each lasts. Judged
      // on its first frames, on the page's clock, against when the page heard each.
      {
        const heard = await pat.evaluate(() => window.__heard ?? []);
        const pulledAt = heard.filter((h) => h.t === "hk" && h.s === R && h.o === "pull").at(-1)?.at ?? null;
        const legsAt = heard.filter((h) => h.t === "stilts" && h.s === R).at(-1)?.at ?? null;
        const robPath = (await seenOn(pat, R)).path ?? [];
        const patPath = (await seenOn(pat, P)).path ?? [];
        const adaPath = (await seenOn(pat, A)).path ?? [];
        // Ada: wound up from the room's word until the room forgets a charge it hears no release of.
        const chargedAt = heard.filter((h) => h.t === "kc" && h.s === A).at(-1)?.at ?? null;
        const chargeEnds = chargedAt === null ? null : chargedAt + CHARGE_HOLD_MS - CHARGE_MIN_MS - 150;
        const chargeFrames = chargeEnds === null ? [] : adaPath.filter(([t]) => t < chargeEnds);
        // Pat: pulled, then safe from it (its fright) until PULL_MS + PULLED_SAFE_MS after the pull, less a frame's margin.
        const pullEnds = pulledAt === null ? null : pulledAt + MOVED.pull.ms + MOVED.pull.safe - 120;
        const pullFrames = pullEnds === null ? [] : patPath.filter(([t]) => t < pullEnds);
        // Rob: up from his rise until his legs begin to drop.
        const legsEnd = legsAt === null ? null : legsAt + STILT_MS - STILT_DROP_MS - 100;
        const legFrames = legsEnd === null ? [] : robPath.filter(([t]) => t >= legsAt + STILT_SQUAT_MS + 200 && t < legsEnd);
        // Ada's last jump heard while the view stood in, and the first after it was up (heard by the new view itself).
        const jumps = heard.filter((h) => h.t === "m" && h.s === A);
        const lastHeld = jumps.filter((h) => h.paused).at(-1)?.at ?? null;
        const firstLive = jumps.find((h) => !h.paused && (lastHeld === null || h.at > lastHeld))?.at ?? Infinity;
        // In the air from a moment after that jump until it is nearly down again (JUMP_MS), and only before a jump the new view heard itself.
        const jumpFrames = lastHeld === null ? [] : adaPath.filter(([t]) => t > lastHeld + 60 && t < Math.min(lastHeld + JUMP_MS - 90, firstLive));
        // (A frame's path entry: [13] charging as drawn, [14] how far off the floor: watchMoves above.)
        const up = (f) => (look === "3d" ? f[14] > 0.04 : f[14] > 15);
        const first = Math.min(patPath[0]?.[0] ?? Infinity, robPath[0]?.[0] ?? Infinity, adaPath[0]?.[0] ?? Infinity);
        const shown = pullFrames.every((f) => f[6] === "pull") && legFrames.every((f) => f[2] > 30) && chargeFrames.every((f) => f[13]) && jumpFrames.every(up);
        const story = `the new view first drew ${first === Infinity || pulledAt === null ? "?" : Math.round(first - pulledAt)} ms after the pull was heard, ${first === Infinity || legsAt === null ? "?" : Math.round(first - legsAt)} ms after the legs, ${first === Infinity || chargedAt === null ? "?" : Math.round(first - chargedAt)} ms after Ada's charge, ${first === Infinity || lastHeld === null ? "?" : Math.round(first - lastHeld)} ms after Ada's last jump while it stood in (of ${jumps.filter((h) => h.paused).length}); ${pullFrames.length} frames in the pull's time (${pullFrames.map((f) => f[6] ?? "-").join(", ")}), ${legFrames.length} in the legs' (${legFrames.map((f) => Math.round(f[2])).join(", ")}), ${chargeFrames.length} in the charge's (${chargeFrames.map((f) => (f[13] ? "wound up" : "-")).join(", ")}), ${jumpFrames.length} in the jump's (${jumpFrames.map((f) => f[14].toFixed(2)).join(", ")})`;
        // What the new view was handed the moment it took over (before it drew anything): each move
        // heard while it stood in and still under way then, on the page's clock as heard. On a busy
        // machine its first frame can come seconds later, when they are all over: what it was
        // handed is judged every time, the frames whenever one falls inside a move.
        const swap = await pat.evaluate(() => window.__swap);
        const near = (a, b) => a !== null && b !== null && Math.abs(a - b) <= 40;
        const handed = swap?.seats ?? {};
        const live = (until) => swap !== null && swap.at < until;
        const owed = [
          ["Pat's pull", pulledAt !== null && live(pullEnds), () => handed[P]?.fright === "pull" && near(handed[P].frightAt, pulledAt)],
          ["Rob's legs", legsAt !== null && live(legsAt + STILT_MS - 50), () => near(handed[R]?.stiltAt ?? null, legsAt)],
          // (A page draws a charge it hears no release of until the longest hold and a moment after: move-state.js, attackDrawn.)
          ["Ada's charge", chargedAt !== null && live(chargedAt - CHARGE_MIN_MS + CHARGE_HOLD_MS + 1400), () => handed[A]?.charging && near(handed[A].attackAt + CHARGE_MIN_MS, chargedAt)],
          ["Ada's jump", lastHeld !== null && live(lastHeld + JUMP_MS), () => near(handed[A]?.jumpAt ?? null, lastHeld)],
        ].filter(([, due]) => due);
        const missing = owed.filter(([, , ok]) => !ok()).map(([name]) => name);
        const all = pullFrames.length + legFrames.length + chargeFrames.length + jumpFrames.length;
        // (A page so busy that it took over seconds after the last of them, when nothing it heard
        // was still under way, had nothing to hand on: unseen, as a check no frame fell in.)
        seen(swap === null ? false : owed.length === 0 ? null : missing.length === 0 && (all === 0 || shown), `Pat's new view takes over the moves it heard while it loaded, and draws them (handed ${swap ? Math.round(swap.at - (lastHeld ?? swap.at)) : "?"} ms after Ada's last jump: ${owed.map(([name]) => name).join(", ") || "nothing still under way"}${missing.length ? `; missing ${missing.join(", ")}: ${JSON.stringify(handed)}` : ""}; ${story})`);
      }
      const failed = errors.slice(failedBefore);
      check(failed.length === 0, `Pat's page took them in without an error${failed.length ? ": " + [...new Set(failed)].slice(0, 3).join("; ") : ""}`);
      // Drawn where the room has them now: Pat where the hook pulled him, Rob where he stands (the
      // 3D look eases everyone else's piece to where the room says, so it is given a moment).
      const roomNow = await where();
      await pat
        .waitForFunction(
          ([r, p, rx, px]) => {
            // The page's view now (a busy page may have gone to the simpler, flat room meanwhile).
            const pieces = globalThis.__partyRoom?.view?.pieces;
            return Math.abs(pieces?.get(r)?.rx - rx) <= 3 && Math.abs(pieces?.get(p)?.rx - px) <= 3;
          },
          [R, P, roomNow[R].x, roomNow[P].x],
          // A page drawing few frames eases slowly: it is given up to 8 s to get there.
          { timeout: 8000, polling: 50 },
        )
        .catch(() => null);
      const drawnNow = await pat.evaluate(
        ([r, p]) => {
          const pieces = globalThis.__partyRoom?.view?.pieces;
          const rob = pieces?.get(r);
          return { page: globalThis.__partyRoom?.moves ?? null, look: globalThis.__partyRoom?.view?.look, r: rob?.rx, p: pieces?.get(p)?.rx, rNet: rob?.net, rRev: rob?.rev, room: globalThis.__partyRoom?.view?.room?.room, fright: rob?.fright ? { kind: rob.fright.kind, from: rob.fright.from, to: rob.fright.to, since: performance.now() - rob.fright.at } : null, knock: !!rob?.knock, stilt: !!rob?.stilt, hook: rob?.hook ? { at: performance.now() - rob.hook.at, verdict: rob.hook.verdict?.o } : null };
        },
        [R, P],
      );
      const ok = Math.abs(drawnNow.p - roomNow[P].x) <= 3 && Math.abs(drawnNow.r - roomNow[R].x) <= 3;
      // A page that has drawn no frame for a while (its browser starved of drawing on a busy
      // machine: requestAnimationFrame does not come) has drawn nothing to judge: not seen.
      const starved = !ok && (drawnNow.page?.lastFrameAgo ?? 0) > 2000;
      (starved ? (o, w) => seen(null, w) : check)(ok,`Pat's new view draws Pat at ${Math.round(drawnNow.p)} and Rob at ${Math.round(drawnNow.r)}, where the room has them (${roomNow[P].x}, ${roomNow[R].x})${ok ? "" : `; Rob on Pat's page: net ${JSON.stringify(drawnNow.rNet)} rev ${drawnNow.rRev}, room rev ${roomNow[R].rev} d ${roomNow[R].d}; room ${drawnNow.room}, look ${drawnNow.look}; ${JSON.stringify({ fright: drawnNow.fright, knock: drawnNow.knock, stilt: drawnNow.stilt, hook: drawnNow.hook, page: drawnNow.page })}`}`);
      await pat.unroute("**/lobby/**");
    }

    section(`${look}: the pages`);
    check(errors.length === 0, `no page reported an error${errors.length ? ":\n       " + [...new Set(errors)].slice(0, 8).join("\n       ") : ""}`);
    ada.ws.close();
    for (const context of pages) await context.close();
  }
} catch (err) {
  console.log("FAIL the run stopped: " + (err?.stack ?? err));
  problems.push("the run stopped");
} finally {
  for (const c of sockets) c.ws.close();
  await browser.close();
}
finish();
