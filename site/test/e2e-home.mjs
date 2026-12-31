// End to end, in real pages (headless and muted): the front page, starting a party, and every way
// out of it.
//
//   node site/test/e2e-home.mjs [--base=http://localhost:8791] [--out=/tmp/claude-front-page/shots]
//
// Ann, on an upright phone, sees the hero first (the name, then one row to join a party with its
// code or start one) and the first game to try now under it, all on the first screen; then the
// games to play solo, the games that need friends with the real room, the credits, open source and the
// n8builds footer. The hero comes in first, in reading order, and nothing below it starts before
// it has finished; then the rest comes in one part at a time, in page order. She starts a party:
// she sees its real code, picks the Floor and lands in the room with that code. Back on the front
// page she starts a party again and gets the same one (never a second), picks the Table and lands
// there with the same code. Bo, on a laptop, types nothing, then too little, then a code no party
// has: each is said in place and the page stays; then he joins Ann's party with its code and is
// seated at the Table. Cy starts a party from "With friends" and reloads while it is on its way to
// the Table: it still lands there, the same party. Seven friends join Cy's party from the front
// page, all from one address (as on one Wi-Fi), each costing one look-up and one join; an eighth
// is told at the code that the party is full. The party room's own way in is as it always was.
// Fay comes from Tin Derby's "Play with friends" (the Floor is marked), and her switch to the
// Table does not go through: the page says so, and the Floor still works. The old /table/ address
// lands on the start page with the Table marked. Eve plays the three games solo, each on its own
// page in the same tab, and the back button comes home. The clips play while seen, under reduced
// motion too (the owner's call), where the entrances are plain fades; with scripts blocked every
// link and the code field still work. Along the way: nothing scrolls sideways, every tap target
// is at least 44 pixels (words in a sentence aside), no prop sits on words or buttons, a card's
// prop stays on it while Bo points at the card, the outside
// links open a new tab, and no page logs an error.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { launchBrowser } from "../../lobby/test/browser.mjs";
import { still as takeStill } from "../../party-kit/test/stills.mjs";
import { RATE_LIMITS } from "../../party-kit/src/worker/limit-logic.js";

const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith("--" + k + "=")) ?? "--" + k + "=" + d).split("=").slice(1).join("=");
const base = opt("base", "http://localhost:8791");
// Outside the repository: site/ is in the local build's watch list (wrangler.jsonc), so a still
// saved under it would rebuild dist/public under every Worker of the pre-deploy gate mid-run.
const out = resolve(opt("out", "/tmp/claude-front-page/shots"));
mkdirSync(out, { recursive: true });
const problems = [];
const check = (ok, what) => {
  console.log((ok ? "ok   " : "FAIL ") + what);
  if (!ok) problems.push(what);
};
const ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: ANDROID };
const SIDEWAYS = { viewport: { width: 667, height: 375 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: ANDROID };
const SMALL = { viewport: { width: 320, height: 568 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: ANDROID };
const LAPTOP = { viewport: { width: 1280, height: 900 } };
const SESSION = "party-kit:session:/api/lobby";
const JOIN_API = /\/api\/lobby\/join\/[^/?]+$/;
const CREATE_API = /\/api\/lobby\/rooms$/;
/** The Table's seats (lobby/server/lobby-core.js, TABLE_MAX_PLAYERS). */
const TABLE_SEATS = 8;
/** A room's socket, which a test may stand between a page and its room. */
const ROOM_SOCKET = /\/api\/lobby\/rooms\/[^/]+\/ws/;
/** The three games that play solo, each on its own page. */
const SOLO = [
  ["cork-and-bell", "/cork-and-bell/"],
  ["tin-derby", "/tin-derby/"],
  // Ready to play alone (one player).
  ["hot-potato", "/one-device/hot-potato/?players=1"],
];

/**
 * Put in every page before it loads: a timeline of the entrances. The hero's parts, as their
 * animations start and end, and each [data-reveal] part as it starts coming in (.is-in), in ms
 * from the start of the page.
 */
function recordEntrances() {
  const t0 = performance.now();
  const at = () => performance.now() - t0;
  window.__entrances = { hero: [], heroEnd: 0, reveals: [] };
  const isHero = (el) => el.closest?.("#hero") && el.matches?.(".plate, .enter");
  // Whether the animation `name` on `el` plays a set number of times (an entrance), not endlessly
  // (a shine), by the element's own style. (Not by its live animations: a page that draws no frame
  // for longer than an entrance dispatches its start and end together, and a finished entrance
  // filled `backwards` is no longer among them, so a starved page once counted 0 parts.)
  const finite = (el, name) => {
    const s = getComputedStyle(el);
    const names = s.animationName.split(",").map((n) => n.trim());
    const counts = s.animationIterationCount.split(",").map((n) => n.trim());
    const i = names.indexOf(name);
    return i !== -1 && counts[i % counts.length] !== "infinite";
  };
  document.addEventListener(
    "animationstart",
    (e) => {
      if (isHero(e.target) && finite(e.target, e.animationName)) window.__entrances.hero.push(e.target.className || e.target.tagName);
    },
    true,
  );
  document.addEventListener(
    "animationend",
    (e) => {
      if (isHero(e.target)) window.__entrances.heroEnd = Math.max(window.__entrances.heroEnd, at());
    },
    true,
  );
  new MutationObserver((records) => {
    for (const r of records) {
      const el = r.target;
      if (el.matches?.("[data-reveal].is-in") && !/\bis-in\b/.test(r.oldValue ?? "")) {
        const all = [...document.querySelectorAll("[data-reveal]")];
        window.__entrances.reveals.push({ t: at(), i: all.indexOf(el) });
      }
    }
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ["class"], attributeOldValue: true });
}

// Headless and muted; on the graphics card with TEST_GPU=1 (lobby/test/browser.mjs).
const browser = await launchBrowser();
const errors = [];
/** Every look-up or join of a code this run makes: they all come from one address, as on one Wi-Fi. */
const pinHits = [];
try {
  async function open(name, device, extra = {}) {
    const context = await browser.newContext({ ...device, ...extra });
    const page = await context.newPage();
    await page.addInitScript(recordEntrances);
    page.on("pageerror", (e) => errors.push(`${name}: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      // A code no party has is looked up on purpose and answered 404: the browser logs that answer itself.
      if (/\/api\/lobby\/join\/\d{4}$/.test(m.location()?.url ?? "") && /404/.test(m.text())) return;
      errors.push(`${name}: ${m.text()}`);
    });
    context.on("request", (r) => JOIN_API.test(r.url()) && pinHits.push({ who: name, method: r.method(), page: new URL(r.frame().url()).pathname }));
    return page;
  }
  /** Counts the parties a page makes. */
  const countCreates = (page) => {
    const n = { made: 0 };
    page.context().on("request", (r) => r.method() === "POST" && CREATE_API.test(r.url()) && n.made++);
    return n;
  };
  /** Until the page's entrances (parts coming in, a prop's hop: not the endless drift and bob) have played, `ms` at most. */
  const entered = (page, ms = 2500) => page.evaluate((cap) => Promise.race([Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => null))), new Promise((r) => setTimeout(r, cap))]), ms).catch(() => null);
  /** A still, once the page's entrances have played. */
  const shot = async (page, name, opts = {}) => {
    await entered(page);
    await takeStill(page, { path: `${out}/${name}.png`, ...opts });
  };
  const home = async (page) => {
    await page.goto(base + "/");
    await page.waitForSelector("body[data-ready]");
  };
  /** Scrolls through the page as a reader would, so every part has come in and every prop is placed. */
  const readThrough = async (page) => {
    for (let i = 0; i < 40; i++) {
      const done = await page.evaluate(() => {
        scrollBy(0, innerHeight * 0.6);
        return innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
      });
      await page.waitForTimeout(250);
      if (done) break;
    }
    // Every part has come in, one at a time, and landed (on a busy machine a fixed wait found
    // some still rising), and the props have been placed again on them.
    await page.waitForFunction(() => !document.querySelector("[data-reveal]:not(.settled)"), null, { timeout: 20000 }).catch(() => null);
    await entered(page, 10000);
    await page.waitForTimeout(300);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(400);
  };
  const pinOf = (page) => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key) ?? "null")?.pin ?? null, SESSION);
  const hitsOf = (who) => pinHits.filter((h) => h.who === who);
  const said = (page) => page.locator("#joinSay").textContent();
  /** The code the start page shows. */
  const shownCode = async (page) => {
    await page.waitForFunction(() => /^\d{4}$/.test(document.getElementById("madeDigits")?.textContent ?? ""), null, { timeout: 20000 });
    return page.locator("#madeDigits").textContent();
  };
  /** Starts a party on the start page: a name, then Start. */
  const startParty = async (page, name) => {
    await page.waitForSelector("#nameStep:not([hidden])");
    await page.fill("#nameInput", name);
    await page.click("#nameGo");
    return shownCode(page);
  };
  async function looksRight(page, label) {
    // Measured once the view has come in: mid-entrance a 44-pixel button moved by a fraction
    // measured 43.99 high.
    await entered(page, 10000);
    const m = await page.evaluate(() => {
      const small = [];
      for (const el of document.querySelectorAll("button, a, input")) {
        if (el.closest("[hidden], [inert]")) continue;
        // A link in a sentence is as tall as its line: the words around it are the target.
        if (el.matches("a") && el.closest("p, li")) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.height && (r.height < 44 || r.width < 44)) {
          // Its size to the hundredth, its own box, and anything drawn moved or scaled around it (an
          // entrance still playing), so a target a hair short says why.
          const moved = [];
          for (let a = el; a && a !== document.documentElement; a = a.parentElement) {
            const s = getComputedStyle(a);
            const how = [s.transform !== "none" && s.transform, s.scale !== "none" && `scale ${s.scale}`, s.translate !== "none" && `translate ${s.translate}`, a.getAnimations().length && `${a.getAnimations().length} animating`].filter(Boolean);
            if (how.length) moved.push(`${a.tagName.toLowerCase()}${a.id ? "#" + a.id : a.className ? "." + String(a.className).split(" ")[0] : ""} ${how.join(", ")}`);
          }
          small.push(`${el.className || el.tagName} "${el.textContent.trim().slice(0, 20)}": ${r.width.toFixed(2)}x${r.height.toFixed(2)} (box ${el.offsetWidth}x${el.offsetHeight}${moved.length ? `; ${moved.join("; ")}` : ""})`);
        }
      }
      // No prop on the page sits on words, a field or a button.
      const range = document.createRange();
      const blocks = [];
      for (const el of document.querySelectorAll(".wrap :is(h1, h2, h3, p, label, .chip, .meta)")) {
        range.selectNodeContents(el);
        blocks.push(...[...range.getClientRects()].filter((r) => r.width).map((r) => [el.textContent.trim().slice(0, 24), r]));
      }
      for (const el of document.querySelectorAll(".wrap :is(a, button, input)")) blocks.push([el.textContent.trim().slice(0, 24) || el.id, el.getBoundingClientRect()]);
      const covers = [];
      for (const img of document.querySelectorAll(".perches .prop:not([hidden]) img")) {
        const p = img.getBoundingClientRect();
        for (const [name, b] of blocks) if (p.left < b.right && p.right > b.left && p.top < b.bottom && p.bottom > b.top) covers.push(`${img.src.split("/").pop()} on "${name}"`);
      }
      return { wide: document.documentElement.scrollWidth > innerWidth, small, covers };
    });
    check(!m.wide, `${label}: nothing scrolls sideways`);
    check(!m.small.length, `${label}: every tap target is at least 44 pixels${m.small.length ? ` (${m.small.join(", ")})` : ""}`);
    check(!m.covers.length, `${label}: no prop sits on words or buttons${m.covers.length ? ` (${m.covers.join(", ")})` : ""}`);
  }
  /** The entrances so far: the hero first and whole, then the rest one at a time in page order. */
  async function calmEntrance(page, label) {
    const e = await page.evaluate(() => window.__entrances);
    // The name, its line and the party row.
    check(e.hero.length >= 3 && e.heroEnd > 0, `${label}: the hero comes in part by part (${e.hero.length} parts, done at ${Math.round(e.heroEnd)} ms)`);
    const first = e.reveals[0]?.t ?? Infinity;
    // Within a frame: the page goes on when the hero's animations report finished, which is in the
    // same frame as, but just before, the animationend events this timeline takes its end from (a
    // reduced-motion run once logged the first part 2 ms before the hero's end).
    check(e.reveals.length > 0 && first >= e.heroEnd - 17, `${label}: nothing below the hero starts before the hero has finished (hero done at ${Math.round(e.heroEnd)} ms, the first part below at ${Math.round(first)} ms)`);
    const gaps = e.reveals.slice(1).map((r, i) => r.t - e.reveals[i].t);
    check(
      gaps.every((g) => g >= 80),
      `${label}: the parts below come in one at a time (${e.reveals.length} parts, the closest two ${Math.round(Math.min(...gaps))} ms apart)`,
    );
    // In page order wherever a reader scrolls them into view together.
    const order = e.reveals.map((r) => r.i);
    const backwards = order.filter((i, k) => k && i < order[k - 1] && e.reveals[k].t - e.reveals[k - 1].t < 400);
    check(backwards.length === 0, `${label}: and in page order: ${order.join(",")}`);
  }

  // ---------------------------------------------------------------- the page, and a party on the Floor, then the Table
  const ann = await open("Ann", PHONE);
  const annMade = countCreates(ann);
  await home(ann);
  const order = await ann.evaluate(() => {
    const top = (sel) => document.querySelector(sel)?.getBoundingClientRect().top ?? -1;
    return { name: top("#title"), party: top("#party"), tryOut: top(".try-out"), solo: top(".solo"), friends: top(".friends-only"), room: top(".room-view"), list: top(".friend-list"), credits: top(".credits"), open: top(".open"), foot: top(".n8-foot") };
  });
  const tops = Object.values(order);
  check(tops[0] > 0 && tops.every((y, i) => !i || y > tops[i - 1]), `the hero comes first (the name, the party row), then the games to try now, more to play solo, with friends (the real room, then its games), the credits, open source and the footer: ${JSON.stringify(order)}`);
  // Where a part ends once it has come in: its layout box, so an entrance still playing does not count.
  const ends = (page, sels) =>
    page.evaluate((list) => {
      const end = (el) => {
        let y = el.offsetHeight;
        for (let a = el; a; a = a.offsetParent) y += a.offsetTop;
        return y;
      };
      return { screen: innerHeight, ends: list.map((s) => end(document.querySelector(s))) };
    }, sels);
  const NEWEST = '.game[data-game="werwulf"]';
  const first = await ends(ann, ["#joinGo", "#start a", `${NEWEST} .btn-play`]);
  check(first.ends.every((y) => y <= first.screen), `the first screen of an upright phone holds the code field, Start one and the whole of Werwulf's card down to its Play button (${first.ends.join(", ")} of ${first.screen})`);
  const lists = await ann.evaluate(() => ({
    tries: [...document.querySelectorAll(".try-out .game")].map((g) => [g.querySelector("h3").textContent, ...[...g.querySelectorAll(".game-btns a")].map((a) => a.textContent)]),
    solo: [...document.querySelectorAll(".solo .game")].map((g) => [g.querySelector("h3").textContent, ...[...g.querySelectorAll(".game-btns a")].map((a) => a.textContent)]),
    friends: [...document.querySelectorAll(".friend-game h3")].map((h) => h.textContent),
  }));
  check(
    JSON.stringify(lists) === JSON.stringify({ tries: [["Werwulf", "Play Werwulf"], ["Coldsmoke", "Play Coldsmoke"], ["Lighthouse Keeper", "Play Lighthouse Keeper"]], solo: [["Cork & Bell", "Play solo", "Play with friends"], ["Tin Derby", "Play solo", "Play with friends"], ["Hot Potato", "Play solo"]], friends: ["Who Am I?", "Paper Masks"] }),
    `the three games to try now, the games to play solo, each with Play solo (and the Floor's with Play with friends), and the two that need friends: ${JSON.stringify(lists)}`,
  );
  const old = await ann.evaluate(() => document.body.textContent);
  check(!/Start on the Floor|Start at the Table|How do you want to play|Coin Flip|Count to ten/.test(old) && (await ann.locator(".door, #doors, a[href='/table/'], a[href='/lobby/?start']").count()) === 0, "no old way in, no doors and no test game anywhere on the page");
  await readThrough(ann);
  await calmEntrance(ann, "an upright phone");
  await looksRight(ann, "the front page on an upright phone");
  await shot(ann, "01-front-390x844", { fullPage: true });

  await ann.tap("#start a");
  await ann.waitForURL((url) => url.pathname === "/start/");
  const annCode = await startParty(ann, "Ann");
  const annPin = await pinOf(ann);
  check(/^\d{4}$/.test(annCode) && annCode === annPin && annMade.made === 1, `Start a party makes one party and shows its real code (${annCode}, session ${annPin}, ${annMade.made} made)`);
  await shot(ann, "02-start-ready-390x844", { fullPage: true });
  await ann.tap('[data-where="party-games"]');
  await ann.waitForURL((url) => url.pathname === "/lobby/", { timeout: 15000 });
  await ann.waitForSelector(".bar", { timeout: 30000 });
  check((await pinOf(ann)) === annCode, `the Floor: Ann lands in the room with that code (${annCode})`);
  await ann.goBack();
  await ann.waitForURL((url) => url.pathname === "/", { timeout: 10000 });
  check(true, "the back button from the Floor comes to the front page, not the start page");
  await ann.waitForSelector("body[data-ready]");
  await ann.tap("#start a");
  await ann.waitForURL((url) => url.pathname === "/start/");
  const again = await shownCode(ann);
  check(again === annCode && annMade.made === 1 && (await ann.locator("#nameStep[hidden]").count()) === 1, `Start a party again picks up the same party, never a second (${annCode} -> ${again}, ${annMade.made} made, no name asked)`);
  await ann.tap('[data-where="turn-based"]');
  await ann.waitForURL((url) => url.pathname === "/party/", { timeout: 15000 });
  await ann.waitForSelector(".digits", { timeout: 30000 });
  check((await pinOf(ann)) === annCode && annMade.made === 1, `the Table: the same party moves there, the same code (${await pinOf(ann)})`);

  // ---------------------------------------------------------------- joining with a code
  const bo = await open("Bo", LAPTOP);
  await home(bo);
  const wide = await ends(bo, ["#joinGo", NEWEST]);
  check(wide.ends.every((y) => y <= wide.screen), `the first screen of a laptop shows the whole of Werwulf's card under the party row (${wide.ends.join(", ")} of ${wide.screen})`);
  await readThrough(bo);
  await calmEntrance(bo, "a laptop");
  await looksRight(bo, "the front page on a laptop");
  await shot(bo, "03-front-1280x900", { fullPage: true });
  // A card's prop stays on it while the card is pointed at (lifted and tilted), even when the props
  // are placed again meanwhile, as they are whenever another card lands or the page finishes
  // loading. (The owner saw Cork & Bell's and Who Am I?'s vanish and pop back, 2026-12-13.)
  const gone = [];
  for (const game of ["werwulf", "cork-and-bell", "tin-derby", "hot-potato", "coldsmoke", "lighthouse-keeper", "who-am-i", "paper-masks"]) {
    const card = bo.locator(`[data-game="${game}"]`);
    await card.scrollIntoViewIfNeeded();
    const box = await card.boundingBox();
    for (const [fx, fy] of [
      [0.1, 0.1],
      [0.9, 0.1],
      [0.5, 0.5],
      [0.1, 0.9],
      [0.9, 0.9],
    ]) {
      await bo.mouse.move(box.x + box.width * fx, box.y + box.height * fy, { steps: 4 });
      // The lift and the tilt land, then the props are placed again, as the page's own load does.
      await bo.waitForTimeout(500);
      await bo.evaluate(() => dispatchEvent(new Event("load")));
      await bo.waitForTimeout(200);
      const shown = await bo.evaluate((g) => {
        const perch = document.querySelector(`[data-game="${g}"]`).dataset.perch;
        const prop = [...document.querySelectorAll(".perches .prop")].find((p) => p.querySelector("img").src.endsWith(perch));
        return !!prop && !prop.hidden;
      }, game);
      if (!shown) gone.push(`${game} pointed at ${fx},${fy}`);
    }
    await bo.mouse.move(2, 2);
    await bo.waitForTimeout(500);
  }
  check(!gone.length, `a card's prop stays on it while the card is pointed at and the props are placed again${gone.length ? ` (gone: ${gone.join("; ")})` : ""}`);
  await bo.evaluate(() => scrollTo(0, 0));
  await bo.click("#joinGo");
  check((await said(bo)) === "Type the four digits from the host's screen." && new URL(bo.url()).pathname === "/", `Join with nothing typed says so in place: "${await said(bo)}"`);
  await bo.fill("#joinCode", "12x");
  check((await bo.inputValue("#joinCode")) === "12", "the field keeps only digits");
  await bo.click("#joinGo");
  check((await said(bo)) === "A code is four digits. Check the host's screen." && (await bo.evaluate(() => document.activeElement?.id)) === "joinCode", `too short a code is said in place, the cursor back in the field: "${await said(bo)}"`);
  const wrong = String((Number(annPin) + 5000) % 10000).padStart(4, "0");
  await bo.fill("#joinCode", wrong);
  await bo.click("#joinGo");
  await bo.waitForFunction(() => /No party/.test(document.getElementById("joinSay").textContent), null, { timeout: 5000 });
  check(/No party has that code right now/.test(await said(bo)) && new URL(bo.url()).pathname === "/" && (await bo.locator("#join.is-wrong").count()) === 1, "a code no party has is said in place, and the page stays");
  await shot(bo, "04-join-wrong-1280x900");
  const boBefore = hitsOf("Bo").length;
  await bo.fill("#joinCode", annPin);
  await bo.press("#joinCode", "Enter");
  await bo.waitForURL((url) => url.pathname === "/lobby/" && url.searchParams.get("join") === annPin);
  await bo.waitForFunction(() => /In the room: Ann/.test(document.querySelector(".door-who")?.textContent ?? ""), null, { timeout: 5000 });
  await bo.fill("input[name=nickname]", "Bo");
  await bo.click("button[type=submit]");
  await bo.waitForURL((url) => url.pathname === "/party/", { timeout: 20000 });
  await bo.waitForSelector(".digits", { timeout: 30000 });
  check((await pinOf(bo)) === annPin, `Bo joined Ann's party with its code from another browser and is seated at the Table (${annPin})`);
  const boJoin = hitsOf("Bo").slice(boBefore).map((h) => `${h.method} from ${h.page}`);
  check(boJoin.join() === "GET from /,POST from /lobby/", `a join from the front page looks the code up once, and the party room's way in uses that answer: ${boJoin.join(", ")}`);
  await bo.context().close();

  // ---------------------------------------------------------------- a reload on the way to the Table
  const cy = await open("Cy", PHONE);
  const cyMade = countCreates(cy);
  await home(cy);
  // The switch to the Table is held back once, so the page can be reloaded while the party is on its way.
  let holdSwitch = true;
  let switchHeld = false;
  await cy.routeWebSocket(ROOM_SOCKET, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => {
      if (holdSwitch && /"t":"mode"/.test(String(m))) return void (switchHeld = true);
      server.send(m);
    });
  });
  await cy.locator(".friends-start").scrollIntoViewIfNeeded();
  await cy.waitForFunction(() => document.querySelector(".friends-start")?.classList.contains("settled"), null, { timeout: 15000 });
  await cy.tap(".friends-start");
  await cy.waitForURL((url) => url.pathname === "/start/");
  const firstCode = await startParty(cy, "Cy");
  await cy.tap('[data-where="turn-based"]');
  for (let i = 0; i < 100 && !switchHeld; i++) await cy.waitForTimeout(100);
  holdSwitch = false;
  await cy.reload();
  await cy.waitForURL((url) => url.pathname === "/party/", { timeout: 20000 });
  await cy.waitForSelector(".digits", { timeout: 30000 });
  const cyPin = await pinOf(cy);
  check(switchHeld && cyPin === firstCode && cyMade.made === 1, `a reload while the party is on its way picks the same party up and lands at the Table (${firstCode} -> ${cyPin}, ${cyMade.made} made)`);

  // ---------------------------------------------------------------- seven friends on one Wi-Fi join from the front page
  const friends = [];
  for (let i = 1; i < TABLE_SEATS; i++) {
    const name = i === 1 ? "Dee" : `Pal${i}`;
    const page = await open(name, PHONE);
    await home(page);
    await page.fill("#joinCode", cyPin);
    await page.tap("#joinGo");
    await page.waitForURL((url) => url.pathname === "/lobby/", { timeout: 10000 });
    await page.fill("input[name=nickname]", name);
    await page.click("button[type=submit]");
    const landed = await page.waitForURL((url) => url.pathname === "/party/", { timeout: 20000 }).then(
      () => true,
      () => false,
    );
    const cost = hitsOf(name).map((h) => `${h.method} from ${h.page}`);
    check(landed && (await pinOf(page)) === cyPin, `${name} joined Cy's party from the front page and landed at the Table`);
    check(cost.join() === "GET from /,POST from /lobby/", `${name}'s join cost one look-up and one join: ${cost.join(", ")}`);
    friends.push(page);
  }
  const ninth = await open("Ned", PHONE);
  await home(ninth);
  await ninth.fill("#joinCode", cyPin);
  await ninth.tap("#joinGo");
  await ninth.waitForFunction(() => /full/.test(document.getElementById("joinSay").textContent), null, { timeout: 5000 });
  const fullWords = await said(ninth);
  check(/That party is full/.test(fullWords) && new URL(ninth.url()).pathname === "/" && (await ninth.locator("input[name=nickname]").count()) === 0, `an eighth friend is told at the code, before any name: "${fullWords}"`);
  await shot(ninth, "05-party-full-390x844");
  check(pinHits.length <= RATE_LIMITS.pin_short.limit, `every look-up and join this run made from one address fits the limit on guessing codes: ${pinHits.length} of ${RATE_LIMITS.pin_short.limit}`);
  await cy.goBack();
  await cy.waitForURL((url) => url.pathname === "/");
  check(new URL(cy.url()).pathname === "/", "the back button from the Table comes back to the front page, not to the start page");
  for (const page of [...friends, ninth, cy, ann]) await page.context().close();

  // ---------------------------------------------------------------- the party room's own way in, unchanged
  {
    const page = await open("Floor phone", PHONE);
    await page.goto(base + "/lobby/?start");
    await page.waitForSelector(".door-title");
    const floor = await page.evaluate(() => ({ room: document.querySelector(".door").dataset.room ?? null, brand: document.querySelector(".brand").textContent, title: document.querySelector(".door-title").textContent }));
    check(floor.room === null && floor.brand === "n8 Party" && floor.title === "Start a party", `the party room's own way in reads as it always has: ${JSON.stringify(floor)}`);
    await page.context().close();
  }

  // ---------------------------------------------------------------- from a game's Play with friends, and a switch that does not go through
  const fay = await open("Fay", LAPTOP);
  await home(fay);
  await fay.routeWebSocket(ROOM_SOCKET, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => !/"t":"mode"/.test(String(m)) && server.send(m));
  });
  const fromGame = fay.locator('.game[data-game="tin-derby"] a[href="/start/?game=tin-derby"]');
  await fromGame.scrollIntoViewIfNeeded();
  await fay.waitForFunction(() => document.querySelector('.game[data-game="tin-derby"]')?.classList.contains("settled"), null, { timeout: 15000 });
  await fromGame.click();
  await fay.waitForURL((url) => url.pathname === "/start/");
  await startParty(fay, "Fay");
  const marked = await fay.evaluate(() => ({ card: document.querySelector(".where-card.is-suggested")?.dataset.where ?? null, tile: document.querySelector(".wt.is-it")?.dataset.game ?? null, line: document.getElementById("forGame").textContent }));
  check(marked.card === "party-games" && marked.tile === "tin-derby" && marked.line === "Tin Derby plays on the Floor.", `from Tin Derby's Play with friends the Floor is marked: ${JSON.stringify(marked)}`);
  await shot(fay, "06-start-ready-1280x900");
  await fay.click('[data-where="turn-based"]');
  await fay.waitForFunction(() => /did not answer/.test(document.getElementById("whereNote").textContent), null, { timeout: 15000 });
  const stuckNote = await fay.locator("#whereNote").textContent();
  check(stuckNote === "The room did not answer in time. Your party is still on the Floor." && (await fay.locator(".where-card:disabled").count()) === 0, `a switch that does not go through is said, and both rooms can be picked again: "${stuckNote}"`);
  await fay.click('[data-where="party-games"]');
  await fay.waitForURL((url) => url.pathname === "/lobby/", { timeout: 10000 });
  await fay.goBack();
  await fay.waitForURL((url) => url.pathname === "/", { timeout: 10000 });
  check(new URL(fay.url()).pathname === "/", "the Floor replaces the start page, so the back button skips it");
  await fay.context().close();

  // ---------------------------------------------------------------- the old /table/ address
  {
    const page = await open("Bookmark", PHONE);
    await page.goto(base + "/table/");
    await page.waitForURL((url) => url.pathname === "/start/" && url.searchParams.get("at") === "table", { timeout: 10000 });
    await page.waitForSelector("#nameStep:not([hidden])");
    const table = await page.evaluate(() => document.querySelector(".where-card.is-suggested")?.dataset.where ?? null);
    check(table === "turn-based", `a saved /table/ lands on the start page, the Table marked (${table})`);
    await looksRight(page, "the start page on an upright phone");
    await shot(page, "07-start-name-390x844");
    await page.context().close();
  }

  // ---------------------------------------------------------------- the three games solo, the clips, the outside links
  const eve = await open("Eve", PHONE);
  await home(eve);
  for (const [id, path] of SOLO) {
    const link = eve.locator(`.game[data-game="${id}"] .game-btns a.btn-play`);
    check((await link.textContent()) === "Play solo" && (await link.getAttribute("href")) === path && !(await link.getAttribute("target")), `${id}'s Play solo opens ${path} in the same tab`);
    await link.scrollIntoViewIfNeeded();
    const [res] = await Promise.all([eve.waitForNavigation({ url: (url) => url.pathname + url.search === path }), link.tap()]);
    check(res?.ok() === true, `${id}'s own page opens (${res?.status()})`);
    if (id === "hot-potato") {
      // The game reads ?players=1 (games/hot-potato/public/game.js): it opens ready to play alone.
      await eve.waitForSelector("#s-start");
      const players = (await eve.locator("#s-players").textContent()).trim();
      check(players === "Players (just you)", `and Hot Potato opens ready to play alone: "${players}"`);
    }
    await eve.goBack();
    await eve.waitForSelector("body[data-ready]");
    check(new URL(eve.url()).pathname === "/", `and the back button comes home from ${id}`);
  }
  const clipPlays = (page, sel) =>
    page
      .waitForFunction(
        (s) => {
          const v = document.querySelector(s);
          return v && !v.paused && v.currentTime > 0;
        },
        sel,
        { timeout: 10000 },
      )
      .then(
        () => true,
        () => false,
      );
  await eve.evaluate(() => scrollTo(0, 0));
  check(await clipPlays(eve, '.game[data-game="werwulf"] video'), "Werwulf's clip plays, muted, on the first screen");
  for (const id of ["coldsmoke", "lighthouse-keeper"]) {
    await eve.locator(`.game[data-game="${id}"] video`).scrollIntoViewIfNeeded();
    check(await clipPlays(eve, `.game[data-game="${id}"] video`), `${id}'s clip plays, muted, while it is seen`);
  }
  await eve.locator(".room-view video").scrollIntoViewIfNeeded();
  check(await clipPlays(eve, ".room-view video"), "the real room loops in With friends, muted");
  await eve.locator('.game[data-game="cork-and-bell"] video').scrollIntoViewIfNeeded();
  check(await clipPlays(eve, '.game[data-game="cork-and-bell"] video'), "a game's clip plays, muted, while it is seen");
  const outside = await eve.evaluate(() => [...document.querySelectorAll("a[href^='http']")].filter((a) => a.target !== "_blank" || !/noopener/.test(a.rel)).map((a) => a.href));
  check(outside.length === 0, `every outside link opens a new tab${outside.length ? `: not ${outside.join(", ")}` : ""}`);
  await eve.context().close();

  // ---------------------------------------------------------------- the smallest phone, and one held sideways
  for (const [label, device, name] of [
    ["a 320 by 568 phone", SMALL, "08-front-320x568"],
    ["a phone held sideways", SIDEWAYS, "09-front-667x375"],
  ]) {
    const page = await open(label, device);
    await home(page);
    await readThrough(page);
    await looksRight(page, `the front page on ${label}`);
    await shot(page, name, { fullPage: true });
    await page.context().close();
  }

  // ---------------------------------------------------------------- reduced motion
  const calm = await open("still", PHONE, { reducedMotion: "reduce" });
  await home(calm);
  await readThrough(calm);
  await calmEntrance(calm, "reduced motion");
  const still = await calm.evaluate(() => ({
    // The ground's tint still fades with the section in view (a slow color change, not a movement).
    moving: document
      .getAnimations()
      .filter((a) => a.playState === "running" && !a.effect?.target?.matches?.(".tint"))
      .map((a) => `${a.effect?.target?.className}: ${a.animationName ?? a.transitionProperty}`),
    hidden: [...document.querySelectorAll("[data-reveal]")].filter((el) => getComputedStyle(el).opacity !== "1").length,
    moved: [...document.querySelectorAll("[data-reveal], .enter")].filter((el) => getComputedStyle(el).transform !== "none").length,
  }));
  await calm.locator(".room-view video").scrollIntoViewIfNeeded();
  still.room = await clipPlays(calm, ".room-view video");
  check(still.moving.length === 0 && still.hidden === 0 && still.moved === 0 && still.room, `with reduced motion the parts fade in (nothing moves, everything is in view in the end) and the clips still play: ${JSON.stringify(still)}`);
  await calm.context().close();

  // ---------------------------------------------------------------- Save-Data
  // A visitor who asked the browser to save data sees each clip's poster and no video plays.
  const saver = await open("save-data", PHONE);
  await saver.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true }, configurable: true }));
  await home(saver);
  await saver.locator('.game[data-game="cork-and-bell"] video').scrollIntoViewIfNeeded();
  await saver.waitForTimeout(1200);
  const saved = await saver.evaluate(() => [...document.querySelectorAll(".room-view video, .demo video")].map((v) => ({ paused: v.paused, poster: !!v.poster, loaded: v.readyState > 0 })));
  check(saved.length === 7 && saved.every((v) => v.paused && v.poster && !v.loaded), `with Save-Data on, no clip plays or loads and each shows its poster: ${JSON.stringify(saved)}`);
  await saver.context().close();

  // ---------------------------------------------------------------- with the scripts blocked
  const noScript = await open("no scripts", PHONE, { javaScriptEnabled: false });
  await noScript.goto(base + "/");
  const plain = await noScript.evaluate(() => ({
    links: [...document.querySelectorAll(".wrap a:not(.how):not(.gh)")].filter((a) => a.getAttribute("href").startsWith("/") && a.getBoundingClientRect().height > 0).map((a) => a.getAttribute("href")),
    hidden: [...document.querySelectorAll("[data-reveal], .enter")].filter((el) => getComputedStyle(el).opacity !== "1").length,
  }));
  check(plain.links.join() === "/start/,/cork-and-bell/,/start/?game=cork-and-bell,/tin-derby/,/start/?game=tin-derby,/one-device/hot-potato/?players=1,/start/" && plain.hidden === 0, `with scripts blocked every way in is a plain link, all in view: ${plain.links.join(", ")}`);
  await noScript.fill("#joinCode", "1234");
  await noScript.press("#joinCode", "Enter");
  await noScript.waitForURL((url) => url.pathname === "/lobby/" && url.searchParams.get("join") === "1234", { timeout: 10000 });
  check(true, "and the code field still goes to the party room's way in");
  await noScript.goto(base + "/start/");
  check(/needs JavaScript/.test(await noScript.locator("noscript, main").first().textContent()), "and the start page says it needs JavaScript");
  await noScript.context().close();

  check(errors.length === 0, `no page logged an error${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (err) {
  problems.push(String(err?.stack ?? err));
  console.error(err);
} finally {
  await browser.close();
}
console.log(problems.length ? `\n${problems.length} FAILED` : "\nall passed");
process.exit(problems.length ? 1 : 0);
