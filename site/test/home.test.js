// The front page never offers what the site does not serve, and says what is true of each game.
// It is plain HTML (site/index.html), so this reads the page itself: each game it lists on the
// Floor is one the room plays (the production wall, lobby/wall.js), each at the Table one the
// Table can start, the three that play alone link their own demo, and every way out is a page
// the site serves (same tab) or an outside page (a new tab). Joining with a code is join.js,
// whose every answer is checked here; the browser suite (site/test/e2e-home.mjs) joins for real.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SERVED, SOURCES } from "../../scripts/build-public.mjs";
import { WALL } from "../../lobby/wall.js";
import { MAX_PLAYERS, SOLO_PLAYERS } from "hot-potato/game";
import { CODE, WHERE, codeProblem, digitsOf, joinPath, lookupAnswer } from "../join.js";

const SITE = resolve(import.meta.dirname, "..");
const read = (name) => readFileSync(join(SITE, name), "utf8");
const html = read("index.html");
const homeJs = read("home.js");
const css = read("site.css");

/** The site page a path names, as a file the build copies: "/one-device/hot-potato/" -> its index.html. */
function servedPage(path) {
  const want = new URL(path, "https://x.invalid").pathname.replace(/^\/|\/$/g, "");
  if (want === "") return existsSync(join(SITE, "index.html"));
  return SERVED.some((to, i) => {
    // A page copied as a file of its own (Cork & Bell's, from its package).
    if (to === `${want}/index.html`) return existsSync(SOURCES[i] ?? "");
    if (want !== to && !want.startsWith(to + "/")) return false;
    const rest = want.slice(to.length).replace(/^\//, "");
    const file = join(SOURCES[i] ?? "", rest);
    return existsSync(file.endsWith(".html") ? file : join(file, "index.html"));
  });
}

/** Every link on the page: {href, text, target, rel, cls}. */
function linksIn(part) {
  return [...part.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => ({
    href: attrs.match(/\bhref="([^"]*)"/)?.[1] ?? null,
    target: attrs.match(/\btarget="([^"]*)"/)?.[1] ?? null,
    rel: attrs.match(/\brel="([^"]*)"/)?.[1] ?? null,
    cls: attrs.match(/\bclass="([^"]*)"/)?.[1] ?? "",
    text: inner.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
  }));
}

/** A part of the page: from the tag that opens it (found by `start`) to its closing tag. */
function part(start, tag = "section") {
  const from = html.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  // Count nested tags of the same name until the one that opened it closes.
  const re = new RegExp(`<(/?)${tag}\\b`, "g");
  re.lastIndex = from + 1;
  let depth = 1;
  for (let m; (m = re.exec(html)); ) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.slice(from, m.index);
  }
  throw new Error(`no end to ${start}`);
}

/** Each game listed in a part: {id, text, links, players}. */
function gamesIn(chunk) {
  return [...chunk.matchAll(/<li class="game" data-game="([^"]+)"[\s\S]*?<\/li>/g)].map(([whole, id]) => ({
    id,
    text: whole,
    links: linksIn(whole),
    players: whole.match(/<span class="meta">([^<]*)<\/span>/)?.[1] ?? "",
  }));
}

const floor = part('<section class="place" aria-labelledby="floorTitle"');
const table = part('<section class="place" aria-labelledby="tableTitle"');
const onePhone = part('<section class="one-phone"');
const start = part('<div class="start"', "div");
const credits = part('<section class="credits"');
const footer = part('<footer class="site-foot"', "footer");
const box = (id) => WALL.boxes.find((b) => b.id === id && !b.test);
const entry = (id) => WALL.table.find((e) => e.id === id && !e.test);
const playersText = (min, max) => (min === max ? `${min} players` : `${min} to ${max} players`);

describe("the Floor's games", () => {
  const games = gamesIn(floor);

  it("are Cork & Bell and Tin Derby, both played in the room today", () => {
    expect(games.map((g) => g.id)).toEqual(["cork-and-bell", "tin-derby"]);
    for (const { id } of games) {
      expect(box(id) && !box(id).soon && !!box(id).view && WALL.games.has(id), `${id}: the room plays it`).toBe(true);
    }
  });

  it("say the room's player counts", () => {
    for (const g of games) expect(g.players, g.id).toBe(playersText(box(g.id).min, box(g.id).max));
  });

  it("each has its demo, a page the site serves, in the same tab", () => {
    expect(games.map((g) => g.links.map((l) => [l.text, l.href]))).toEqual([[["Play the demo", "/cork-and-bell/"]], [["Play the demo", "/tin-derby/"]]]);
    for (const g of games) for (const l of g.links) expect(servedPage(l.href) && l.target === null, l.href).toBe(true);
  });

  it("are played with friends by starting on the Floor", () => {
    const foot = linksIn(floor.slice(floor.indexOf('class="place-foot"')));
    expect(foot.map((l) => [l.text, l.href])).toEqual([["Start on the Floor", "/lobby/?start"]]);
    expect(floor).toContain("Play these with friends:");
  });
});

describe("the Table's games", () => {
  const games = gamesIn(table);

  it("are Who Am I? and Paper Masks, both started at the Table today", () => {
    expect(games.map((g) => g.id)).toEqual(["who-am-i", "paper-masks"]);
    for (const { id } of games) expect(entry(id) && !entry(id).soon && WALL.games.has(id), `${id}: the Table starts it`).toBe(true);
  });

  it("say the Table's player counts, a phone each", () => {
    for (const g of games) expect(g.players, g.id).toBe(`${playersText(entry(g.id).min, entry(g.id).max)}, a phone each`);
  });

  it("have no demo: each says it needs friends, and the panel starts a party at the Table", () => {
    for (const g of games) {
      expect(g.links, g.id).toEqual([]);
      expect(g.text, g.id).toContain('<span class="needs">Needs friends</span>');
    }
    expect(table).not.toContain("Play the demo");
    expect(linksIn(table).map((l) => [l.text, l.href])).toEqual([["Start at the Table", "/table/"]]);
  });
});

describe("Hot Potato, one phone", () => {
  const [potato] = gamesIn(onePhone);

  it("plays alone for a best score or passed round, with its own rules' player counts", () => {
    expect(potato.id).toBe("hot-potato");
    expect(potato.players).toBe(playersText(SOLO_PLAYERS, MAX_PLAYERS));
    expect(potato.text).toContain("Alone, you play for your best score.");
  });

  it("links its demo, a page the site serves, in the same tab, and never a party", () => {
    // Ready to play alone: one player (the game reads ?players=1 and ignores what it does not know).
    expect(potato.links.map((l) => [l.text, l.href, l.target])).toEqual([["Play the demo", "/one-device/hot-potato/?players=1", null]]);
    expect(servedPage("/one-device/hot-potato/")).toBe(true);
  });
});

describe("the demos and the parties", () => {
  it("has exactly three demos, one label for all", () => {
    const demos = linksIn(html).filter((l) => l.text === "Play the demo");
    expect(demos.map((l) => l.href)).toEqual(["/cork-and-bell/", "/tin-derby/", "/one-device/hot-potato/?players=1"]);
  });

  it("starts a party on the Floor or at the Table from the top of the page", () => {
    expect(linksIn(start).map((l) => [l.text, l.href])).toEqual([
      ["Start on the Floor", "/lobby/?start"],
      ["Start at the Table", "/table/"],
    ]);
    expect(html.indexOf('class="start"')).toBeLessThan(html.indexOf('class="places"'));
  });
});

describe("every way out of the front page", () => {
  const links = linksIn(html);

  it("is a page the site serves, in the same tab", () => {
    const own = links.filter((l) => l.href.startsWith("/"));
    expect(own.length).toBeGreaterThan(6);
    for (const l of own) {
      expect(servedPage(l.href), l.href).toBe(true);
      expect(l.target, l.href).toBe(null);
    }
    expect(servedPage(joinPath("1234"))).toBe(true);
  });

  it("or an outside page, in a new tab", () => {
    const outside = links.filter((l) => !l.href.startsWith("/") && !l.href.startsWith("#"));
    for (const l of outside) {
      expect(l.href, l.text).toMatch(/^https:\/\//);
      expect([l.target, l.rel], l.href).toEqual(["_blank", "noopener"]);
    }
    expect(links.every((l) => l.href.startsWith("/") || l.href.startsWith("https://"))).toBe(true);
  });

  it("credits Nick Saraev for Cork & Bell, with his channel, the video and Maker Zero, and lists the open source", () => {
    const said = linksIn(credits).map((l) => [l.text, l.href]);
    expect(said).toEqual([
      ["Nick Saraev", "https://www.youtube.com/@nicksaraev"],
      ["I Threw $1000 at Fable 5.2 to Build The Coolest Demos Possible", "https://www.youtube.com/watch?v=wpFw66kKixU"],
      ["Maker Zero", "https://www.skool.com/maker-zero/about"],
      ["n8-party-games", "https://github.com/n8watkins/n8-party-games"],
      ["cork-and-bell", "https://github.com/n8watkins/cork-and-bell"],
      ["who-am-i", "https://github.com/n8watkins/who-am-i"],
    ]);
    expect(credits).toMatch(/<h3>Cork &amp; Bell<\/h3>\s*<p>\s*Began from a build prompt by/);
    // His name is on the page once, for Cork & Bell only: the link's words and its label.
    expect(html.match(/Nick Saraev/g)).toHaveLength(2);
    expect(credits).toContain('class="yt-icon"');
    // His round photo sits beside his name: decorative (the name is right there), sized, lazy, and shipped.
    expect(credits).toMatch(/<img class="yt-avatar" src="\/art\/nick-saraev\.webp" alt="" width="40" height="40" loading="lazy" \/>/);
    expect(existsSync(join(SITE, "art", "nick-saraev.webp"))).toBe(true);
    expect(css).toMatch(/\.yt-avatar \{[^}]*border-radius: 50%/);
    expect(credits).toContain("Every game here is open source.");
  });

  it("ends with the n8builds footer and the build line", () => {
    expect(linksIn(footer).map((l) => [l.text, l.href])).toEqual([
      ["n8builds", "https://n8builds.dev"],
      ["How n8games is made", "https://n8builds.dev/builds/n8games"],
      ["Portfolio", "https://portfolio.n8builds.dev"],
      ["GitHub", "https://github.com/n8watkins"],
    ]);
    expect(footer).toContain('id="releaseLine"');
    expect(footer).toMatch(/© \d{4} n8builds\.dev/);
  });
});

describe("no doors", () => {
  it("leaves nothing of the three doors in the page, its script or its styles", () => {
    expect(html).not.toMatch(/class="[^"]*\bdoors?\b|id="doors"|joinPop|joinOpen|view-doors|How do you want to play/);
    expect(homeJs).not.toMatch(/drawDoors|\.door\b|"door"|swing|joinPop/);
    expect(css).not.toMatch(/\.doors?\b|\.door-|\.join-pop|\.join-pill/);
  });
});

describe("each game's clip", () => {
  const games = [...gamesIn(floor), ...gamesIn(table), ...gamesIn(onePhone)];

  it("is the game's own video, muted and looped, its poster shown first, and nothing is loaded until it plays", () => {
    expect(games).toHaveLength(5);
    for (const { id, text } of games) {
      const video = text.match(/<video\b([^>]*)>/)?.[1] ?? "";
      expect(video, id).toContain(`src="/clips/${id}.mp4"`);
      expect(video, id).toContain(`poster="/clips/${id}.webp"`);
      for (const word of ["muted", "loop", "playsinline", 'preload="none"']) expect(video, `${id}: ${word}`).toContain(word);
      expect(video, id).toMatch(/aria-label="[^"]+"/);
    }
  });

  it("ships with the site, at a size a phone can afford", () => {
    let total = 0;
    for (const { id } of games) {
      for (const file of [`clips/${id}.mp4`, `clips/${id}.webp`]) {
        const size = statSync(join(SITE, file), { throwIfNoEntry: false })?.size ?? 0;
        expect(size, file).toBeGreaterThan(0);
        expect(size, file).toBeLessThan(2 * 1024 * 1024);
        total += size;
      }
    }
    expect(total).toBeLessThan(6 * 1024 * 1024);
    expect(SERVED).toContain("clips");
  });

  it("every picture the page names is in site/art", () => {
    for (const [, name] of html.matchAll(/src="\/art\/([^"]+)"/g)) expect(existsSync(join(SITE, "art", name)), name).toBe(true);
    for (const [, name] of homeJs.matchAll(/img: "([^"]+)"/g)) expect(existsSync(join(SITE, "art", name)), name).toBe(true);
    for (const [, name] of html.matchAll(/data-perch="([^"]+)"/g)) expect(existsSync(join(SITE, "art", name)), name).toBe(true);
  });
});

describe("joining with a code (join.js)", () => {
  it("keeps only the digits typed or pasted, four at most", () => {
    expect(digitsOf("12a3 4-5")).toBe("1234");
    expect(digitsOf(" 48 ")).toBe("48");
    expect(digitsOf(null)).toBe("");
    expect(CODE.test("0042")).toBe(true);
  });

  it("says what is wrong with a code before asking the room", () => {
    expect(codeProblem("")).toBe("Type the four digits from the host's screen.");
    expect(codeProblem("12")).toBe("A code is four digits. Check the host's screen.");
    expect(codeProblem("1234")).toBe(null);
  });

  it("says in place that no party has the code, or that it is full, or to wait after too many tries", () => {
    expect(lookupAnswer({ status: 404, data: null })).toEqual({ wrong: "No party has that code right now. Check the four digits." });
    expect(lookupAnswer({ status: 404, data: { ok: false, error: "not_found" } }).wrong).toMatch(/^No party has that code/);
    expect(lookupAnswer({ status: 429, data: { error: "rate_limited", message: "Slow down." } })).toEqual({ wrong: "Slow down." });
    expect(lookupAnswer({ status: 429, data: { error: "rate_limited" } }).wrong).toBe("Too many tries. Wait a few minutes and try again.");
    expect(lookupAnswer({ status: 200, data: { preview: { full: true } } }).wrong).toMatch(/^That party is full/);
  });

  it("says where the party is, on the Floor or at the Table, and passes the answer on", () => {
    const floorParty = { players: [], screen: false, full: false, mode: "party-games" };
    const tableParty = { ...floorParty, mode: "turn-based" };
    expect(lookupAnswer({ status: 200, data: { preview: floorParty } })).toEqual({ found: "Found it: the party is on the Floor. Taking you there…", preview: floorParty });
    expect(lookupAnswer({ status: 200, data: { preview: tableParty } }).found).toBe("Found it: the party is at the Table. Taking you there…");
    // A party from before modes is on the Floor.
    expect(lookupAnswer({ status: 200, data: { preview: { players: [] } } }).found).toContain(WHERE["party-games"]);
  });

  it("goes on to the party room's way in when the room does not answer", () => {
    expect(lookupAnswer({ status: 0, data: null })).toEqual({});
    expect(lookupAnswer({ status: 500, data: null })).toEqual({});
    expect(joinPath("0042")).toBe("/lobby/?join=0042");
  });

  it("is one big four-digit field with a Join button, in the first part of the page", () => {
    const form = part('<form class="join"', "form");
    expect(form).toContain('action="/lobby/"');
    expect(form).toMatch(/<input [^>]*id="joinCode"[^>]*name="join"[^>]*inputmode="numeric"[^>]*maxlength="4"/);
    expect(form).toMatch(/<label class="join-title" for="joinCode">Join a party<\/label>/);
    expect(form).toMatch(/<button [^>]*id="joinGo" type="submit">Join<\/button>/);
    expect(form).toContain("One code works for the Table and the Floor");
    expect(html.indexOf('class="join"')).toBeLessThan(html.indexOf('class="places"'));
  });
});

describe("the web app manifest", () => {
  const manifest = JSON.parse(read("manifest.webmanifest"));

  it("names n8games in the front page's words and colors, any way up", () => {
    expect([manifest.name, manifest.short_name]).toEqual(["n8games", "n8games"]);
    expect(manifest.description).toBe(html.match(/<meta name="description" content="([^"]+)"/)[1]);
    expect(manifest.orientation).toBe("any");
    expect(css).toContain(`--ground: ${manifest.theme_color};`);
    expect(manifest.background_color).toBe(manifest.theme_color);
    expect(html).toContain(`<meta name="theme-color" content="${manifest.theme_color}" />`);
  });
});

describe("the fonts", () => {
  it("ships the two fonts with their licenses", () => {
    for (const f of ["fonts/baloo-2.woff2", "fonts/nunito.woff2", "fonts/BALOO-2-OFL.txt", "fonts/NUNITO-OFL.txt"]) expect(existsSync(join(SITE, f)), f).toBe(true);
  });
});
