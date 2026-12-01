// Tin Derby's solo demo (/tin-derby/) played end to end in a real browser (headless, muted): land, Start race, race
// three house cars to the finish, the result card with its two actions, and Race again. The race runs on the page
// itself (solo/room.js): the run checks that no party, room or code was asked of the server, at any point.
// The player's hands are the house's driver (the race page's own auto switch, set on the page here, through the same
// path as a thumb), so the race finishes on its own.
//
//   node games/tin-derby/test/e2e-solo.mjs [--base=http://localhost:8791] [--sizes=390x844,667x375] [--out=DIR]
//
// Stills of the start card, the count-in, the race and the result card at each size go to --out.
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchBrowser } from "@n8games/lobby/testing/browser";
import { sleep } from "@n8games/lobby/testing/client";

const args = process.argv.slice(2);
const opt = (k, d) => (args.find((a) => a.startsWith("--" + k + "=")) ?? "--" + k + "=" + d).split("=").slice(1).join("=");
const base = opt("base", "http://localhost:8791");
const sizes = opt("sizes", "390x844,667x375").split(",").map((s) => s.split("x").map(Number));
// Outside every folder the local build watches (lobby/test/predeploy-writes.test.js).
const out = resolve(opt("out", "/tmp/claude-tin-derby-solo/stills"));
mkdirSync(out, { recursive: true });
const problems = [];
const check = (ok, what) => {
  console.log((ok ? "ok   " : "FAIL ") + what);
  if (!ok) problems.push(what);
};

/** The race page's frame, once its race is up (window.__derby). */
async function raceFrame(page, timeout = 60000) {
  const handle = await page.waitForSelector("#race iframe", { timeout });
  const frame = await handle.contentFrame();
  await frame.waitForFunction(() => window.__derby?.app && window.__derby.race, null, { timeout });
  return frame;
}

const browser = await launchBrowser();
try {
  for (const [width, height] of sizes) {
    const tag = `${width}x${height}`;
    const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const page = await context.newPage();
    const errors = [];
    const asked = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("request", (r) => {
      const path = new URL(r.url()).pathname;
      if (path.startsWith("/api/")) asked.push(path);
    });

    await page.goto(`${base}/tin-derby/`);
    await page.waitForFunction(() => window.__solo?.phase === "start");
    check(await page.locator("#start").isVisible(), `${tag}: the start card is up`);
    check(await page.locator("#how li[data-touch]").first().isVisible(), `${tag}: a phone is told how to steer with its thumbs`);
    check(!(await page.locator("#how li[data-keys]").first().isVisible()), `${tag}: and not the keys`);
    const fits = await page.evaluate(() => document.scrollingElement.scrollHeight <= innerHeight + 1 && document.scrollingElement.scrollWidth <= innerWidth);
    check(fits, `${tag}: the start card fits the screen without scrolling`);
    await page.screenshot({ path: join(out, `${tag}-1-start.png`) });

    const t0 = Date.now();
    await page.locator("#go").click();
    const frame = await raceFrame(page);
    // The room's clock waits for the page's first picture, so the whole count-in shows (3, 2, 1, GO).
    const started = await page.waitForFunction(() => window.__solo.startedAt, null, { timeout: 30000 }).then((h) => h.jsonValue());
    check(Math.abs(started + 3) < 0.05, `${tag}: the race's clock starts at the top of its count-in once the page has drawn (t = ${started.toFixed(2)} s, ${Date.now() - t0} ms after the tap)`);
    await page.screenshot({ path: join(out, `${tag}-2-count.png`) });
    const me = await frame.evaluate(() => {
      const { app } = window.__derby;
      app.autoDrive = true; // the house's driver holds this phone's hands, through the same path as a thumb
      const race = app.replica.auth;
      return { car: app.me, mode: app.mode, touch: app.touch, cars: race.cars.map((c) => ({ name: c.name, house: c.house })) };
    });
    check(me.car >= 0 && me.mode === "phone" && me.touch, `${tag}: the player drives a car on a phone's view, with thumbs (car ${me.car}, ${me.mode})`);
    check(me.cars.filter((c) => c.house).length === 3 && me.cars.some((c) => !c.house && c.name === "You"), `${tag}: against three house cars (${me.cars.map((c) => c.name).join(", ")})`);
    await frame.waitForFunction(() => window.__derby.race?.t > 6, null, { timeout: 30000 });
    await page.screenshot({ path: join(out, `${tag}-3-race.png`) });

    await page.waitForFunction(() => window.__solo.phase === "done", null, { timeout: 150000 });
    const result = await page.evaluate(() => ({
      title: document.getElementById("doneTitle").textContent,
      rows: [...document.querySelectorAll("#rows li")].map((li) => ({ text: li.innerText.replace(/\s+/g, " ").trim(), you: li.classList.contains("you") })),
      again: document.getElementById("again").textContent,
      party: [...document.querySelectorAll("#done a")].map((a) => ({ text: a.textContent, href: a.getAttribute("href") })),
      frames: document.querySelectorAll("#race iframe").length,
      over: window.__solo.room?.over,
      fits: document.scrollingElement.scrollHeight <= innerHeight + 1 && document.scrollingElement.scrollWidth <= innerWidth,
    }));
    console.log(`      ${result.title}: ${result.rows.map((r) => r.text).join(" | ")} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    check(result.over === true, `${tag}: the race ran to its end`);
    check(/^(You won!|You came (2nd|3rd|4th)|Out of time)$/.test(result.title), `${tag}: the card says how the player did ("${result.title}")`);
    check(result.rows.length === 4 && result.rows.filter((r) => r.you).length === 1, `${tag}: it lists all four cars, the player's marked`);
    check(result.again === "Race again", `${tag}: it offers Race again`);
    check(result.party.some((a) => a.text === "Play with friends: start a party" && a.href === "/lobby/?start"), `${tag}: and Play with friends: start a party, to /lobby/?start`);
    check(result.frames === 0, `${tag}: the race page is gone (its WebGL context and sound with it)`);
    check(result.fits, `${tag}: the result card fits the screen without scrolling`);
    await page.screenshot({ path: join(out, `${tag}-4-result.png`) });

    // A new race's start is unknown (null) until its clock starts.
    await page.locator("#again").click();
    await raceFrame(page);
    const next = await page.waitForFunction(() => window.__solo.startedAt, null, { timeout: 30000 }).then((h) => h.jsonValue());
    const phaseNow = await page.evaluate(() => window.__solo.phase);
    check(Math.abs(next + 3) < 0.05 && phaseNow === "race", `${tag}: Race again starts a new race at the top of its count-in (t = ${next.toFixed(2)} s, ${phaseNow})`);

    check(asked.length === 0, `${tag}: nothing asked the server for a party or a room (${asked.join(", ") || "no /api/ requests"})`);
    check(errors.length === 0, `${tag}: no page errors${errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""}`);
    await context.close();
    await sleep(100);
  }

} finally {
  await browser.close();
}

/** Lands, taps Start race, and reads the card the demo ends on. */
async function failedCard(browser, name, setup = async () => {}) {
  const [width, height] = sizes[0];
  const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  // What the page threw (a failed request is the browser's own console line, and is the point of the setups).
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && !/Failed to load resource|WebGL/i.test(m.text()) && errors.push(m.text()));
  await setup(page);
  await page.goto(`${base}/tin-derby/`);
  await page.locator("#go").click();
  await page.waitForFunction(() => window.__solo.phase === "done", null, { timeout: 60000 });
  const card = await page.evaluate(() => ({ title: document.getElementById("doneTitle").textContent, again: document.getElementById("again").textContent, rows: document.querySelectorAll("#rows li").length, frames: document.querySelectorAll("#race iframe").length, party: !!document.querySelector('#done a[href="/lobby/?start"]') }));
  await page.screenshot({ path: join(out, `${width}x${height}-${name}.png`) });
  await context.close();
  card.errors = errors;
  return card;
}

// A device that cannot draw the race (no WebGL): the race page asks the house to drive, as in a party, and the demo
// ends at once with a plain card instead of the house racing for nobody.
{
  const noGl = await launchBrowser({ software: true, args: ["--disable-webgl", "--disable-webgl2"] });
  try {
    const card = await failedCard(noGl, "5-no-3d");
    check(card.title === "This device can't draw the race" && card.again === "Try again" && card.party && card.rows === 0 && card.frames === 0, `no WebGL: the card says this device can't draw the race, with Try again and a party (${JSON.stringify(card)})`);
  } finally {
    await noGl.close();
  }
}
// The race page's 3D library fails to load (blocked, offline, a 404): the page takes the same way out as with no
// WebGL, at once, and throws nothing (the page errors are checked by failedCard's caller below).
{
  const plain = await launchBrowser();
  try {
    const t0 = Date.now();
    const card = await failedCard(plain, "6-no-load", (page) => page.route(/\/vendor\/three\.min\.js$/, (route) => route.abort()));
    check(card.title === "This device can't draw the race" && card.again === "Try again" && card.party && card.rows === 0 && card.frames === 0, `the 3D library does not load: the same card as with no WebGL, with Try again and a party (${JSON.stringify(card)})`);
    check(Date.now() - t0 < 20000, `and it comes at once, not after the load wait (${Date.now() - t0} ms)`);
    check(card.errors.length === 0, `and no page error is thrown (${JSON.stringify(card.errors)})`);
  } finally {
    await plain.close();
  }
}
console.log(problems.length ? `\n${problems.length} problem(s)` : "\nall good");
console.log(`stills in ${out}`);
process.exit(problems.length ? 1 : 0);
