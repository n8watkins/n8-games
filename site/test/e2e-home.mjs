// End to end, in real pages (headless and muted): the front page, games first, and every way out
// of it.
//
//   node site/test/e2e-home.mjs [--base=http://localhost:8791] [--out=/tmp/claude-front-page/shots]
//
// Ann, on an upright phone, sees joining and starting a party first, the Floor and the Table
// with their games, Hot Potato, the credits and the n8builds footer, and no doors; she starts a
// party on the Floor from the top of the page. Bo, on a laptop, types nothing, then too little,
// then a code no party has: each is said in place and the page stays; then he joins Ann's party
// with its code. Cy starts a party at the Table, on the Table's own way in, reloads while the
// party is being moved and still lands at the Table with the same party. Seven friends join Cy's
// party from the front page, all from one address (as on one Wi-Fi), each costing one look-up
// and one join; an eighth is told at the code that the party is full. The party room's own way
// in is as it always was. Fay's switch to the Table, from the Table's panel, does not go
// through, and "Go to the party" does not leave the form behind the back button. Eve plays the
// three demos: Cork & Bell, Tin Derby and Hot Potato each open their own page, in the same tab,
// and the back button comes home. The clips play while seen; with reduced motion nothing moves
// and everything is in view; with scripts blocked every link and the code field still work.
// Along the way: nothing scrolls sideways, every tap target is at least 44 pixels (words in a
// sentence aside), no prop sits on words or buttons, the outside links open a new tab, and no
// page logs an error.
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
/** The Table's seats (lobby/server/lobby-core.js, TABLE_MAX_PLAYERS). */
const TABLE_SEATS = 8;
/** A room's socket, which a test may stand between a page and its room. */
const ROOM_SOCKET = /\/api\/lobby\/rooms\/[^/]+\/ws/;
/** The three games that play alone, each with its own demo page. */
const DEMOS = [
  ["cork-and-bell", "/cork-and-bell/"],
  ["tin-derby", "/tin-derby/"],
  // Ready to play alone (one player).
  ["hot-potato", "/one-device/hot-potato/?players=1"],
];

// Headless and muted; on the graphics card with TEST_GPU=1 (lobby/test/browser.mjs).
const browser = await launchBrowser();
const errors = [];
/** Every look-up or join of a code this run makes: they all come from one address, as on one Wi-Fi. */
const pinHits = [];
try {
  async function open(name, device, extra = {}) {
    const context = await browser.newContext({ ...device, ...extra });
    const page = await context.newPage();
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
  /** Until the page's entrances (parts rising in, a prop's hop: not the props' endless drift and bob) have played, `ms` at most. */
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
      await page.waitForTimeout(200);
      if (done) break;
    }
    // Every part that came in has settled (on a busy machine a fixed wait found some still rising),
    // and the props have been placed again on them (a frame after the last one settles).
    await entered(page, 10000);
    await page.waitForTimeout(300);
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(400);
  };
  const pinOf = (page) => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)).pin, SESSION);
  const hitsOf = (who) => pinHits.filter((h) => h.who === who);
  const said = (page) => page.locator("#joinSay").textContent();
  async function looksRight(page, label) {
    // Measured once the view has come in: mid-entrance a 44-pixel button moved by a fraction
    // measured 43.99 high (on a busy machine its 0.4 s entrance was still playing when it was read).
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
      for (const el of document.querySelectorAll(".wrap :is(h1, h2, h3, p, label, .chip, .meta, .needs)")) {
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

  // ---------------------------------------------------------------- the page, and a party on the Floor
  const ann = await open("Ann", PHONE);
  await home(ann);
  const order = await ann.evaluate(() => {
    const top = (sel) => document.querySelector(sel)?.getBoundingClientRect().top ?? -1;
    return { join: top("#join"), start: top(".start"), places: top(".places"), potato: top(".one-phone"), credits: top(".credits"), foot: top(".site-foot") };
  });
  check(order.join > 0 && order.join < order.places && order.start < order.places && order.places < order.potato && order.potato < order.credits && order.credits < order.foot, `joining and starting a party come first, then the Floor and the Table, Hot Potato, the credits and the footer: ${JSON.stringify(order)}`);
  check(await ann.evaluate(() => document.getElementById("join").getBoundingClientRect().top < innerHeight), "the code field is in the first screen of an upright phone");
  const panels = await ann.evaluate(() => [...document.querySelectorAll(".place")].map((p) => ({ name: p.querySelector("h2").textContent, games: [...p.querySelectorAll(".game h3")].map((h) => h.textContent), demos: [...p.querySelectorAll(".game a")].map((a) => a.textContent) })));
  check(JSON.stringify(panels) === JSON.stringify([{ name: "The Floor", games: ["Cork & Bell", "Tin Derby"], demos: ["Play the demo", "Play the demo"] }, { name: "The Table", games: ["Who Am I?", "Paper Masks"], demos: [] }]), `the Floor holds Cork & Bell and Tin Derby with a demo each, the Table Who Am I? and Paper Masks with none: ${JSON.stringify(panels)}`);
  check((await ann.locator(".door, #doors, #joinPop, #joinOpen").count()) === 0 && !/How do you want to play/.test(await ann.locator("body").textContent()), "no doors are left on the page");
  check(!/Coin Flip|Count to ten/.test(await ann.locator("body").textContent()), "no test game is named anywhere on the page");
  await readThrough(ann);
  await looksRight(ann, "the front page on an upright phone");
  await shot(ann, "01-front-390x844", { fullPage: true });

  await ann.tap('.start a[href="/lobby/?start"]');
  await ann.waitForURL((url) => url.pathname === "/lobby/" && url.searchParams.has("start"));
  await ann.fill("input[name=nickname]", "Ann");
  await ann.click("button[type=submit]");
  await ann.waitForSelector(".bar", { timeout: 30000 });
  const annPin = await pinOf(ann);
  check(/^\d{4}$/.test(annPin), `Ann started a party on the Floor from the top of the front page (${annPin})`);

  // ---------------------------------------------------------------- joining with a code
  const bo = await open("Bo", LAPTOP);
  await home(bo);
  await readThrough(bo);
  await looksRight(bo, "the front page on a laptop");
  await shot(bo, "02-front-1280x900", { fullPage: true });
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
  await shot(bo, "03-join-wrong-1280x900");
  const boBefore = hitsOf("Bo").length;
  await bo.fill("#joinCode", annPin);
  await bo.press("#joinCode", "Enter");
  await bo.waitForURL((url) => url.pathname === "/lobby/" && url.searchParams.get("join") === annPin);
  await bo.waitForFunction(() => /In the room: Ann/.test(document.querySelector(".door-who")?.textContent ?? ""), null, { timeout: 5000 });
  await bo.fill("input[name=nickname]", "Bo");
  await bo.click("button[type=submit]");
  await bo.waitForSelector(".bar", { timeout: 30000 });
  check((await pinOf(bo)) === annPin, `Bo joined Ann's party from the front page with its code (${annPin})`);
  const boJoin = hitsOf("Bo").slice(boBefore).map((h) => `${h.method} from ${h.page}`);
  check(boJoin.join() === "GET from /,POST from /lobby/", `a join from the front page looks the code up once, and the party room's way in uses that answer: ${boJoin.join(", ")}`);

  // ---------------------------------------------------------------- a party at the Table, on the Table's own way in
  const cy = await open("Cy", PHONE);
  let creates = 0;
  cy.context().on("request", (r) => r.method() === "POST" && /\/api\/lobby\/rooms$/.test(r.url()) && creates++);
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
  await cy.tap('.start a[href="/table/"]');
  await cy.waitForURL((url) => url.pathname === "/table/");
  await cy.waitForSelector(".door-title");
  const tableForm = await cy.evaluate(() => ({ room: document.querySelector(".door").dataset.room, brand: document.querySelector(".brand").textContent, title: document.querySelector(".door-title").textContent, text: document.querySelector(".door-card").innerText }));
  check(tableForm.room === "turn-based" && tableForm.brand === "n8games" && tableForm.title === "Start a party at the Table", `Start at the Table opens the Table's own way in: "${tableForm.brand}", "${tableForm.title}"`);
  check(!/QR code|on the wall|n8 Party|your own piece/.test(tableForm.text), "and it says nothing of the party room's wall, its QR code or a piece");
  await cy.fill("input[name=nickname]", "Cy");
  await cy.click("button[type=submit]");
  await cy.waitForFunction(() => sessionStorage.getItem("n8games:table-made"), null, { timeout: 20000 });
  for (let i = 0; i < 100 && !switchHeld; i++) await cy.waitForTimeout(100);
  const firstPin = await pinOf(cy);
  holdSwitch = false;
  await cy.reload();
  await cy.waitForURL((url) => url.pathname === "/party/", { timeout: 20000 });
  await cy.waitForSelector(".digits", { timeout: 30000 });
  const cyPin = await pinOf(cy);
  check(switchHeld && cyPin === firstPin && creates === 1, `a reload while the party is on its way picks the same party up and lands at the Table (${firstPin} -> ${cyPin}, ${creates} made)`);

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
  await shot(ninth, "04-party-full-390x844");
  check(pinHits.length <= RATE_LIMITS.pin_short.limit, `every look-up and join this run made from one address fits the limit on guessing codes: ${pinHits.length} of ${RATE_LIMITS.pin_short.limit}`);
  await cy.goBack();
  await cy.waitForURL((url) => url.pathname === "/");
  check(new URL(cy.url()).pathname === "/", "the back button from the Table comes back to the front page, not to the form");
  for (const page of [...friends, ninth]) await page.context().close();

  // ---------------------------------------------------------------- the party room's own way in, unchanged
  {
    const page = await open("Floor phone", PHONE);
    await page.goto(base + "/lobby/?start");
    await page.waitForSelector(".door-title");
    const floor = await page.evaluate(() => ({ room: document.querySelector(".door").dataset.room ?? null, brand: document.querySelector(".brand").textContent, title: document.querySelector(".door-title").textContent }));
    check(floor.room === null && floor.brand === "n8 Party" && floor.title === "Start a party", `the party room's own way in reads as it always has: ${JSON.stringify(floor)}`);
    await page.context().close();
  }

  // ---------------------------------------------------------------- the Table's panel on a laptop, and a switch that does not go through
  const fay = await open("Fay", LAPTOP);
  await home(fay);
  await fay.routeWebSocket(ROOM_SOCKET, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => !/"t":"mode"/.test(String(m)) && server.send(m));
  });
  await fay.locator('.place-foot a[href="/table/"]').scrollIntoViewIfNeeded();
  await fay.click('.place-foot a[href="/table/"]');
  await fay.waitForURL((url) => url.pathname === "/table/");
  await fay.waitForSelector(".door-title");
  await fay.fill("input[name=nickname]", "Fay");
  await fay.click("button[type=submit]");
  await fay.waitForSelector("text=Your party is on the Floor", { timeout: 20000 });
  await fay.click("text=Go to the party");
  await fay.waitForURL((url) => url.pathname === "/lobby/", { timeout: 10000 });
  await fay.goBack();
  await fay.waitForURL((url) => url.pathname === "/", { timeout: 10000 });
  check(new URL(fay.url()).pathname === "/", `"Go to the party" replaces the form, so the back button skips it`);
  await fay.context().close();

  // ---------------------------------------------------------------- the three demos, the clips, the outside links
  const eve = await open("Eve", PHONE);
  await home(eve);
  for (const [id, path] of DEMOS) {
    const link = eve.locator(`.game[data-game="${id}"] a`);
    check((await link.textContent()) === "Play the demo" && (await link.getAttribute("href")) === path && !(await link.getAttribute("target")), `${id}'s button says Play the demo and opens ${path} in the same tab`);
    await link.scrollIntoViewIfNeeded();
    const [res] = await Promise.all([eve.waitForNavigation({ url: (url) => url.pathname + url.search === path }), link.tap()]);
    check(res?.ok() === true, `${id}'s demo opens (${res?.status()})`);
    if (id === "hot-potato") {
      // The game reads ?players=1 (games/hot-potato/public/game.js): the demo opens ready to play alone.
      await eve.waitForSelector("#s-start");
      const players = (await eve.locator("#s-players").textContent()).trim();
      check(players === "Players (just you)", `and Hot Potato's demo opens ready to play alone: "${players}"`);
    }
    await eve.goBack();
    await eve.waitForSelector("body[data-ready]");
    check(new URL(eve.url()).pathname === "/", `and the back button comes home from ${id}`);
  }
  await eve.locator('.game[data-game="cork-and-bell"] video').scrollIntoViewIfNeeded();
  const playing = await eve
    .waitForFunction(() => {
      const v = document.querySelector('.game[data-game="cork-and-bell"] video');
      return v && !v.paused && v.currentTime > 0;
    }, null, { timeout: 10000 })
    .then(
      () => true,
      () => false,
    );
  check(playing, "a game's clip plays, muted, while it is seen");
  const outside = await eve.evaluate(() => [...document.querySelectorAll("a[href^='http']")].filter((a) => a.target !== "_blank" || !/noopener/.test(a.rel)).map((a) => a.href));
  check(outside.length === 0, `every outside link opens a new tab${outside.length ? `: not ${outside.join(", ")}` : ""}`);
  await eve.context().close();

  // ---------------------------------------------------------------- the smallest phone, and one held sideways
  for (const [label, device, name] of [
    ["a 320 by 568 phone", SMALL, "05-front-320x568"],
    ["a phone held sideways", SIDEWAYS, "06-front-667x375"],
  ]) {
    const page = await open(label, device);
    await home(page);
    await readThrough(page);
    await looksRight(page, `the front page on ${label}`);
    await shot(page, name, { fullPage: true });
    await page.context().close();
  }

  // ---------------------------------------------------------------- reduced motion
  const still = await open("still", PHONE, { reducedMotion: "reduce" });
  await home(still);
  await still.waitForTimeout(800);
  const calm = await still.evaluate(() => ({
    moving: document.getAnimations().filter((a) => a.playState === "running").length,
    hidden: [...document.querySelectorAll("[data-reveal]")].filter((el) => getComputedStyle(el).opacity !== "1").length,
    playing: [...document.querySelectorAll("video")].filter((v) => !v.paused).length,
  }));
  check(calm.moving === 0 && calm.hidden === 0 && calm.playing === 0, `with reduced motion nothing moves, no clip plays and every part is in view from the start: ${JSON.stringify(calm)}`);
  await still.context().close();

  // ---------------------------------------------------------------- with the scripts blocked
  const noScript = await open("no scripts", PHONE, { javaScriptEnabled: false });
  await noScript.goto(base + "/");
  const plain = await noScript.evaluate(() => ({
    links: [...document.querySelectorAll(".start a, .game a, .place-foot a")].filter((a) => a.getBoundingClientRect().height > 0).map((a) => a.getAttribute("href")),
    hidden: [...document.querySelectorAll("[data-reveal]")].filter((el) => getComputedStyle(el).opacity !== "1").length,
  }));
  check(plain.links.join() === "/lobby/?start,/table/,/cork-and-bell/,/tin-derby/,/lobby/?start,/table/,/one-device/hot-potato/?players=1" && plain.hidden === 0, `with scripts blocked every way in is a plain link, all in view: ${plain.links.join(", ")}`);
  await noScript.fill("#joinCode", "1234");
  await noScript.press("#joinCode", "Enter");
  await noScript.waitForURL((url) => url.pathname === "/lobby/" && url.searchParams.get("join") === "1234", { timeout: 10000 });
  check(true, "and the code field still goes to the party room's way in");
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
