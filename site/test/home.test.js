// The front page never offers what the site does not serve, and says what is true of each game.
// It is plain HTML (site/index.html), so this reads the page itself: the hero joins a party or
// starts one; the three games to try now open their own sites; each game to play solo links its own
// page in the same tab, and the Floor's also start a party for that game; each game that needs
// friends is one the Table can start; every way out is a page the site serves (same tab) or an
// outside page (a new tab). Joining with a code is join.js, whose every answer is checked here; the
// browser suite (site/test/e2e-home.mjs) joins and starts parties for real.
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SERVED, SOURCES } from "../../scripts/build-public.mjs";
import { WALL } from "../../lobby/wall.js";
import { GAMES, TURN_GAMES } from "../../games.js";
import { MAX_PLAYERS, SOLO_PLAYERS } from "hot-potato/game";
import { CODE, WHERE, codeProblem, digitsOf, joinPath, lookupAnswer } from "../join.js";

const SITE = resolve(import.meta.dirname, "..");
const read = (name) => readFileSync(join(SITE, name), "utf8");
const html = read("index.html");
const homeJs = read("home.js");
const css = read("site.css");
const startHtml = read("start/index.html");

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

/** Every link in a part of a page: {href, text, target, rel, cls}. */
function linksIn(part) {
  return [...part.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].map(([, attrs, inner]) => ({
    href: attrs.match(/\bhref="([^"]*)"/)?.[1] ?? null,
    target: attrs.match(/\btarget="([^"]*)"/)?.[1] ?? null,
    rel: attrs.match(/\brel="([^"]*)"/)?.[1] ?? null,
    cls: attrs.match(/\bclass="([^"]*)"/)?.[1] ?? "",
    text: inner.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(),
  }));
}

/** A part of a page: from the tag that opens it (found by `start`) to its closing tag. */
function part(start, tag = "section", page = html) {
  const from = page.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  // Count nested tags of the same name until the one that opened it closes.
  const re = new RegExp(`<(/?)${tag}\\b`, "g");
  re.lastIndex = from + 1;
  let depth = 1;
  for (let m; (m = re.exec(page)); ) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return page.slice(from, m.index);
  }
  throw new Error(`no end to ${start}`);
}

/** Each game listed in a part: {id, text, links, players}. */
function gamesIn(chunk, cls = "game") {
  return [...chunk.matchAll(new RegExp(`<li class="${cls}[^"]*" data-game="([^"]+)"[\\s\\S]*?</li>`, "g"))].map(([whole, id]) => ({
    id,
    text: whole,
    links: linksIn(whole),
    players: whole.match(/<span class="meta">([^<]*)<\/span>/)?.[1] ?? "",
  }));
}

const hero = part('<section class="hero"');
const solo = part('<section class="solo"');
const tryOut = part('<section class="try-out"');
const friends = part('<section class="friends-only"');
const credits = part('<section class="credits"');
const footer = part('<footer class="n8-foot"', "footer");
const box = (id) => WALL.boxes.find((b) => b.id === id && !b.test);
const entry = (id) => WALL.table.find((e) => e.id === id && !e.test);
const playersText = (min, max) => (min === max ? `${min} players` : `${min} to ${max} players`);
/** The links to a game's build story and its code (outside, new tab). */
const isSource = (l) => /\b(how|gh)\b/.test(l.cls);

describe("the hero", () => {
  it("comes first: the name, then one row to join a party with its code or start one, then the games to try now", () => {
    const at = (s) => {
      expect(html.indexOf(s), s).toBeGreaterThanOrEqual(0);
      return html.indexOf(s);
    };
    expect(at('id="title"')).toBeLessThan(at('<form class="join'));
    expect(at('<form class="join')).toBeLessThan(at('id="start"'));
    const row = part('<div class="party', "div");
    for (const id of ["join", "joinCode", "joinGo", "start", "joinSay"]) expect(row, id).toContain(`id="${id}"`);
    const order = ["hero", "try-out", "solo", "friends-only", "credits", "open"].map((name) => at(`<section class="${name}"`));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("comes in part by part in reading order, each part a beat after the one before, and waits on no scrolling", () => {
    const delays = [...hero.matchAll(/class="[^"]*\benter\b[^"]*\bd-(\d+)\b[^"]*"/g)].map((m) => Number(m[1]));
    expect(delays).toHaveLength(2);
    expect([...delays].sort((a, b) => a - b)).toEqual(delays);
    for (const d of delays) expect(css, `d-${d}`).toContain(`.d-${d} {\n  --d: ${d};\n}`);
    expect(hero).not.toContain("data-reveal");
  });

  it("has no inline style anywhere: the site's policy refuses them (style-src 'self')", () => {
    expect(html).not.toMatch(/\sstyle="/);
    expect(startHtml).not.toMatch(/\sstyle="/);
  });

  it("starts a party at /start/, a page the site serves, in the same tab", () => {
    const start = part('<div class="start', "div");
    expect(linksIn(start).map((l) => [l.text, l.href, l.target])).toEqual([["Start one", "/start/", null]]);
    expect(start).toContain("No party yet?");
    expect(servedPage("/start/")).toBe(true);
  });

  it("holds no clip, so nothing pushes the games to try now off the first screen", () => {
    expect(hero).not.toMatch(/<video\b|<img\b/);
  });
});

describe("the games to play solo", () => {
  const games = gamesIn(solo);
  const floorGames = games.filter((g) => g.id !== "hot-potato");

  it("are Cork & Bell and Tin Derby, played in the room today, and Hot Potato", () => {
    expect(games.map((g) => g.id)).toEqual(["cork-and-bell", "tin-derby", "hot-potato"]);
    for (const { id } of floorGames) {
      expect(box(id) && !box(id).soon && !!box(id).view && WALL.games.has(id), `${id}: the room plays it`).toBe(true);
    }
  });

  it("say the room's player counts, and Hot Potato its own rules'", () => {
    for (const g of floorGames) expect(g.players, g.id).toBe(playersText(box(g.id).min, box(g.id).max));
    expect(games[2].players).toBe(playersText(SOLO_PLAYERS, MAX_PLAYERS));
  });

  it("each plays solo on its own page, in the same tab, and the Floor's two also start a party for that game", () => {
    const own = games.map((g) => g.links.filter((l) => !isSource(l)).map((l) => [l.text, l.href, l.target]));
    expect(own).toEqual([
      [
        ["Play solo", "/cork-and-bell/", null],
        ["Play with friends", "/start/?game=cork-and-bell", null],
      ],
      [
        ["Play solo", "/tin-derby/", null],
        ["Play with friends", "/start/?game=tin-derby", null],
      ],
      // Ready to play alone: one player (the game reads ?players=1 and ignores what it does not know).
      [["Play solo", "/one-device/hot-potato/?players=1", null]],
    ]);
    for (const g of games) for (const l of g.links.filter((l) => !isSource(l))) expect(servedPage(l.href), l.href).toBe(true);
  });

  it("leave the Floor to the party: no Floor chip or Floor line; Hot Potato is one device passed round, no party", () => {
    expect(solo).not.toMatch(/On the Floor|chip-floor|floor-line/);
    expect(games[2].text).toContain('<span class="chip">One device</span>');
    expect(games[2].text).toContain("With friends: pass the one device round. No party needed.");
    // One device, not one phone: the card says device throughout.
    expect(games[2].text).toContain("pass the device on");
    // (Its words, not the icons' names: "Plays on a phone" is true, it plays on one.)
    expect(games[2].text.replace(/<title>[^<]*<\/title>/g, "").replace(/<[^>]+>/g, "")).not.toMatch(/phone/i);
    expect(solo).not.toMatch(/one phone/i);
  });

  it("each links its build story and its code, outside, in a new tab", () => {
    for (const g of games) {
      expect(
        g.links.filter(isSource).map((l) => l.href),
        g.id,
      ).toEqual([`https://n8builds.dev/builds/n8games/${g.id}`, `https://github.com/n8watkins/n8-games/tree/main/games/${g.id}`]);
    }
  });
});

describe("the games with a site of their own", () => {
  const games = gamesIn(tryOut);

  it("are Werwulf, Coldsmoke and Lighthouse Keeper, the first on the page, and none is in the party", () => {
    expect(games.map((g) => g.id)).toEqual(["werwulf", "coldsmoke", "lighthouse-keeper"]);
    expect(html.match(/data-game="([^"]+)"/)?.[1]).toBe("werwulf");
    for (const { id } of games) expect(WALL.games.has(id) || !!box(id) || !!entry(id), `${id}: not a party game`).toBe(false);
  });

  it("two are for one player; Coldsmoke says that up to 50 ride together, with voice chat", () => {
    // Its rooms take 64 (its README, "Ride together"); 50 is the owner's number (2026-12-30).
    expect(games.map((g) => g.players)).toEqual(["1 player", "1 to 50 players", "1 player"]);
    expect(games[1].text).toContain("Ride together: up to 50 people, with voice chat.");
  });

  it("only the newest is marked new, has the whole row from 640 px, and says that there is blood", () => {
    expect([...tryOut.matchAll(/<li class="game([^"]*)" data-game="([^"]+)"/g)].map((m) => [m[2], m[1].trim()])).toEqual([["werwulf", "game-new"], ["coldsmoke", ""], ["lighthouse-keeper", ""]]);
    expect(games.filter((g) => g.text.includes('<span class="chip">New game</span>')).map((g) => g.id)).toEqual(["werwulf"]);
    expect(css).toMatch(/@media \(min-width: 640px\) \{\s*\.try-games \.game-new \{\s*grid-column: 1 \/ -1;/);
    expect(games[0].text).toContain("there is blood");
  });

  it("each open their own site and link their own code, in a new tab", () => {
    expect(games.map((g) => g.links.map((l) => [l.text, l.href, l.target, l.rel]))).toEqual([
      [
        ["Play Werwulf", "https://werwulf.n8builds.dev", "_blank", "noopener"],
        ["", "https://github.com/n8watkins/werwulf", "_blank", "noopener"],
      ],
      [
        ["Play Coldsmoke", "https://coldsmoke.n8builds.dev", "_blank", "noopener"],
        ["", "https://github.com/n8watkins/coldsmoke", "_blank", "noopener"],
      ],
      [
        ["Play Lighthouse Keeper", "https://lighthousekeeper.n8builds.dev", "_blank", "noopener"],
        ["", "https://github.com/n8watkins/lighthouse-keeper", "_blank", "noopener"],
      ],
    ]);
  });
});

describe("the games that need friends", () => {
  const games = gamesIn(friends, "friend-game");

  it("are Who Am I? and Paper Masks, both started at the Table today", () => {
    expect(games.map((g) => g.id)).toEqual(["who-am-i", "paper-masks"]);
    for (const { id } of games) expect(entry(id) && !entry(id).soon && WALL.games.has(id), `${id}: the Table starts it`).toBe(true);
  });

  it("say the Table's player counts", () => {
    for (const g of games) expect(g.players, g.id).toBe(playersText(entry(g.id).min, entry(g.id).max));
  });

  it("have no page of their own: the section starts a party", () => {
    for (const g of games) expect(g.links.filter((l) => !isSource(l)), g.id).toEqual([]);
    expect(linksIn(friends).filter((l) => !isSource(l)).map((l) => [l.text, l.href])).toEqual([["Start a party", "/start/"]]);
  });

  it("come after the real room, looping and muted, loaded only when it is near, at a size a phone can afford", () => {
    const room = part('<figure class="friends-room"', "figure");
    const video = room.match(/<video\b([^>]*)>/)?.[1] ?? "";
    for (const word of ["muted", "loop", "playsinline", 'preload="none"']) expect(video, word).toContain(word);
    expect(video).toMatch(/aria-label="[^"]+"/);
    for (const file of ["clips/hero-tall.webm", "clips/hero-tall.mp4", "clips/hero-tall-poster.webp"]) {
      const size = statSync(join(SITE, file), { throwIfNoEntry: false })?.size ?? 0;
      expect(size, file).toBeGreaterThan(0);
      expect(size, file).toBeLessThan(512 * 1024);
      expect(room, file).toContain(`"/${file}"`);
    }
    expect(friends.indexOf('<figure class="friends-room"')).toBeLessThan(friends.indexOf('class="friend-game"'));
    // No clip starts by itself: home.js plays each one while it is seen.
    expect(html).not.toMatch(/<video\b[^>]*\bautoplay\b/);
  });
});

describe("each game card's top row", () => {
  const cards = [...gamesIn(solo), ...gamesIn(friends, "friend-game")];
  const manifests = new Map([...GAMES, ...TURN_GAMES].map(({ manifest }) => [manifest.id, manifest]));
  // Hot Potato has no room manifest: its README says "One phone or one desktop browser is passed around".
  const devicesOf = (id) => (id === "hot-potato" ? { phone: true, desktop: true } : manifests.get(id).devices);

  it("comes first, before the name: what it plays on, then how many play", () => {
    expect(cards).toHaveLength(5);
    for (const { id, text } of cards) {
      // A paragraph, so the props keep off it (home.js keeps them off every p).
      const row = text.match(/<p class="fit">([\s\S]*?)<\/p>/)?.[1] ?? "";
      expect(row, id).not.toBe("");
      expect(text.indexOf('<p class="fit">'), id).toBeLessThan(text.indexOf("<h3>"));
      expect(row.indexOf('class="devices"'), id).toBeLessThan(row.indexOf('class="meta"'));
      expect(row, id).not.toMatch(/Table|Floor/);
    }
  });

  it("shows a phone and a computer only where the game's manifest says it plays there, each with a name", () => {
    for (const { id, text } of cards) {
      const icons = [...text.matchAll(/<svg class="dev" viewBox="0 0 24 24" role="img" aria-label="([^"]+)"><title>([^<]+)<\/title><use href="#([a-z]+)" \/><\/svg>/g)];
      expect(
        icons.map(([, label, title, use]) => [label, title, use]),
        id,
      ).toEqual([
        ...(devicesOf(id).phone ? [["Plays on a phone", "Plays on a phone", "phone"]] : []),
        ...(devicesOf(id).desktop ? [["Plays on a computer", "Plays on a computer", "computer"]] : []),
      ]);
    }
    expect(html).toMatch(/<symbol id="phone" /);
    expect(html).toMatch(/<symbol id="computer" /);
  });
});

describe("the sections", () => {
  it("each have the same heading sticker, one color down the page", () => {
    const headings = [...html.matchAll(/<h2 id="(\w+)" class="([^"]+)"/g)].map(([, id, cls]) => [id, cls]);
    expect(headings).toEqual([
      ["tryTitle", "sticker"],
      ["soloTitle", "sticker"],
      ["friendsTitle", "sticker"],
      ["creditsTitle", "sticker"],
      ["openTitle", "sticker"],
    ]);
    expect(css).not.toContain(".sticker-alt");
  });

  it("are set apart by space alone, the same before each: no lines between them", () => {
    expect(css).toMatch(/\.solo,\s*\.friends-only,\s*\.credits,\s*\.open \{\s*margin-top: var\(--section-gap\);\s*\}/);
    expect(css).toMatch(/--section-gap: clamp\(\d+px, \d+vw, \d+px\);/);
    expect(css).not.toMatch(/\.(solo|try-out|friends-only|credits|open)::before/);
    // No section sets a space of its own.
    expect(css).not.toMatch(/\n\.(solo|friends-only|credits|open) \{[^}]*margin-top: (?!var\(--section-gap\))/);
  });

  it("but the games to try now follow the hero closely: they belong to the first screen", () => {
    const most = Number(css.match(/\n\.try-out \{\s*margin-top: clamp\(\d+px, \d+vw, (\d+)px\);\s*\}/)?.[1]);
    const least = Number(css.match(/--section-gap: clamp\((\d+)px/)[1]);
    expect(most).toBeLessThan(least / 2);
  });
});

describe("the parts below the hero", () => {
  it("all come in, in page order, even those a quick scroll jumped over: reaching a part calls every part before it", () => {
    const block = homeJs.slice(homeJs.indexOf("const watch = new IntersectionObserver"));
    expect(block).toMatch(/all\.slice\(0, all\.indexOf\(e\.target\) \+ 1\)/);
  });
});

describe("how the hero and the real room are laid out", () => {
  it("the hero is one column on an upright phone: the name, then the party row; side by side from 760 px and sideways", () => {
    expect(css).toMatch(/\.hero \{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
    const two = String.raw`\{\s*\.hero \{[^}]*grid-template-columns: minmax\(0, [\d.]+fr\) minmax\(0, [\d.]+fr\);`;
    expect(css).toMatch(new RegExp(String.raw`@media \(min-width: 760px\) ` + two));
    expect(css).toMatch(new RegExp(String.raw`@media \(max-height: 500px\) and \(orientation: landscape\) ` + two));
  });

  it("the room is under the words in With friends on a phone, and beside them and the button from 640 px", () => {
    expect(css).toMatch(/\.friends-head \{[^}]*grid-template-columns: minmax\(0, 1fr\);/);
    expect(css).toMatch(/@media \(min-width: 640px\) \{\s*\.friends-head \{[^}]*grid-template-areas: "say room" "start room";/);
  });

  it("crops the room's clip from the top, never the sides or the floor: 2 by 1 on a phone, 16 by 9 wide", () => {
    expect(css).toMatch(/\.room-view \{[^}]*aspect-ratio: 2 \/ 1;/);
    expect(css).toMatch(/\.room-view video \{[^}]*object-fit: cover;\s*object-position: 50% 100%;/);
    expect(css).toMatch(/@media \(min-width: 760px\) \{\s*\.room-view \{\s*aspect-ratio: 16 \/ 9;/);
    expect(css).toMatch(/@media \(max-height: 500px\) and \(orientation: landscape\) \{\s*\.room-view \{\s*aspect-ratio: 2 \/ 1;/);
  });
});

describe("starting a party is one way in", () => {
  it("every Start a party and Play with friends goes to /start/, and nothing to the old ways", () => {
    const starts = linksIn(html).filter((l) => l.href.startsWith("/start/"));
    expect(starts.map((l) => [l.text, l.href])).toEqual([
      // The hero's, under "No party yet?".
      ["Start one", "/start/"],
      ["Play with friends", "/start/?game=cork-and-bell"],
      ["Play with friends", "/start/?game=tin-derby"],
      ["Start a party", "/start/"],
    ]);
    expect(html).not.toMatch(/Start on the Floor|Start at the Table|href="\/table\/"|href="\/lobby\/\?start"/);
  });

  it("the start page names the games each room has, as the room and the Table play them", () => {
    const tiles = (where) => [...part(`data-where="${where}"`, "button", startHtml).matchAll(/class="wt" data-game="([^"]+)"/g)].map((m) => m[1]);
    expect(tiles("party-games")).toEqual(["cork-and-bell", "tin-derby"]);
    for (const id of tiles("party-games")) expect(!!box(id) && WALL.games.has(id), id).toBe(true);
    expect(tiles("turn-based")).toEqual(["who-am-i", "paper-masks"]);
    for (const id of tiles("turn-based")) expect(!!entry(id) && WALL.games.has(id), id).toBe(true);
    for (const [, name] of startHtml.matchAll(/src="\/art\/([^"]+)"/g)) expect(existsSync(join(SITE, "art", name)), name).toBe(true);
  });

  it("the old /table/ address sends a visit on to /start/ with the Table marked", () => {
    const table = read("table/index.html");
    expect(table).toContain('location.replace("/start/?at=table"');
    expect(table).toContain('<meta http-equiv="refresh" content="0; url=/start/?at=table" />');
    expect(servedPage("/table/")).toBe(true);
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

  it("or an outside page, in a new tab (or the mail app)", () => {
    for (const l of links.filter((l) => l.href.startsWith("https://"))) expect([l.target, l.rel], l.href).toEqual(["_blank", "noopener"]);
    expect(links.filter((l) => !l.href.startsWith("/") && !l.href.startsWith("https://")).map((l) => l.href)).toEqual(["mailto:contact@n8builds.dev", "mailto:contact@n8builds.dev"]);
  });

  it("says it is inspired by Nick Saraev, with his channel, his picture, both videos and Maker Zero on Skool", () => {
    const nick = part('<div class="credit"', "div", credits);
    expect(linksIn(nick).map((l) => [l.text, l.href])).toEqual([
      ["Nick Saraev", "https://www.youtube.com/@nicksaraev"],
      ["I Threw $1000 at Fable 5.2 to Build The Coolest Demos Possible", "https://www.youtube.com/watch?v=wpFw66kKixU"],
      ["13 INSANE Things You Can Build w/ Claude Fable 5.2", "https://www.youtube.com/watch?v=5mA9Hab09Do"],
      ["Maker Zero", "https://www.skool.com/maker-zero/about"],
    ]);
    expect(nick).toMatch(/<h3>\s*Inspired by\s*<a class="yt" href="https:\/\/www\.youtube\.com\/@nicksaraev"/);
    expect(nick.replace(/<[^>]+>/g, "").replace(/\s+/g, " ")).toContain("His prompt packs are free in Maker Zero, his community on Skool.");
    // Skool's mark before Maker Zero.
    expect(nick).toMatch(/<a class="skool" [^>]*><svg class="skool-mark"/);
    // His name is on the page once: the link's words and its label.
    expect(html.match(/Nick Saraev/g)).toHaveLength(2);
    expect(nick).toContain('class="yt-icon"');
    // His round photo sits beside his name: decorative (the name is right there), sized, lazy, and shipped.
    expect(nick).toMatch(/<img class="yt-avatar" src="\/art\/nick-saraev\.webp" alt="" width="40" height="40" loading="lazy" \/>/);
    expect(existsSync(join(SITE, "art", "nick-saraev.webp"))).toBe(true);
    expect(css).toMatch(/\.yt-avatar \{[^}]*border-radius: 50%/);
  });

  it("credits only Nick Saraev: Open source is a section of its own after it", () => {
    expect(credits.match(/<div class="credit[ "]/g)).toHaveLength(1);
    expect(credits).not.toContain("open source");
    expect(html.indexOf('<section class="credits"')).toBeLessThan(html.indexOf('<section class="open"'));
    expect(html.indexOf('<section class="open"')).toBeLessThan(html.indexOf('<footer class="n8-foot"'));
  });

  it("says all of n8games is open source: first the whole, its one build page and its code, with its parts under it, then each game", () => {
    const open = part('<section class="open"');
    expect(open).toContain("All of n8games is open source");
    const tree = "https://github.com/n8watkins/n8-games/tree/main/";
    const [whole, games] = [...open.matchAll(/<div class="credit source-card"/g)].map((m) => part(m[0], "div", open.slice(m.index)));
    // The whole comes first: its name, How n8games is made and the repository, then its parts,
    // which that one build page covers, so each has only its code.
    expect(whole).toMatch(/<div class="source-top">\s*<h3>All of n8games<\/h3>/);
    expect(linksIn(whole).map((l) => [l.cls, l.href])).toEqual([
      ["how", "https://n8builds.dev/builds/n8games"],
      ["gh", "https://github.com/n8watkins/n8-games"],
      ...["lobby", "party", "party-kit", "site"].map((dir) => ["gh", tree + dir]),
    ]);
    expect(whole.indexOf("</h3>")).toBeLessThan(whole.indexOf('class="source-list source-parts"'));
    // The parts by name: the Floor is the party room (lobby/), the Table is party/.
    expect(whole.replace(/<[^>]+>/g, " ")).toMatch(/The Floor\s+The party room[\s\S]*The Table[\s\S]*The party kit[\s\S]*This site/);
    // Then the games, each with its own build page and its code.
    const ids = ["cork-and-bell", "tin-derby", "hot-potato", "who-am-i", "paper-masks"];
    // Last the three with a site of their own, each with its own repository (the line above the cards says so).
    const own = gamesIn(tryOut).map((g) => g.id);
    expect(linksIn(games).map((l) => [l.cls, l.href])).toEqual([
      ...ids.flatMap((id) => [["how", `https://n8builds.dev/builds/n8games/${id}`], ["gh", `${tree}games/${id}`]]),
      ...own.map((id) => ["gh", `https://github.com/n8watkins/${id}`]),
    ]);
    expect(open).toContain("The games with a site of their own have a repository each.");
    // Every folder it links is a real one, so no link leads nowhere.
    for (const { href } of linksIn(open).filter((l) => l.href.startsWith(tree))) expect(existsSync(resolve(SITE, "..", href.slice(tree.length))), href).toBe(true);
  });

  it("ends with the n8builds footer, its square mark, and the build line", () => {
    const brand = linksIn(footer).find((l) => l.cls === "n8-brand");
    expect([brand.text, brand.href]).toEqual(["n8builds", "https://n8builds.dev"]);
    expect(footer).toContain('src="/art/n8builds-mark.webp"');
    expect(linksIn(footer).map((l) => l.href)).toEqual(expect.arrayContaining(["https://n8builds.dev/builds/n8games", "https://portfolio.n8builds.dev/", "https://github.com/n8watkins/n8-games"]));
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

describe("coming in", () => {
  it("switches motion on before the first paint, with a safety net if the script never runs", () => {
    expect(html).toMatch(/<script>\s*\(function \(\) \{\s*var root = document\.documentElement;\s*root\.classList\.add\("motion"\);/);
    expect(html).toContain('if (!document.body || !("ready" in document.body.dataset)) root.classList.remove("io");');
  });

  it("below the hero every part waits its turn", () => {
    const below = html.slice(html.indexOf('<section class="try-out"'));
    expect((below.match(/data-reveal/g) ?? []).length).toBeGreaterThan(10);
  });
});

describe("each game's clip", () => {
  const games = [...gamesIn(tryOut), ...gamesIn(solo)];

  it("is the game's own video, muted and looped, its poster shown first, and nothing is loaded until it is near", () => {
    expect(games).toHaveLength(6);
    for (const { id, text } of games) {
      const video = text.match(/<video\b([^>]*)>/)?.[1] ?? "";
      // The smaller webm (AV1) first, the mp4 for a browser that cannot play it.
      const sources = [...text.matchAll(/<source src="([^"]+)" type=(?:'([^']+)'|"([^"]+)")/g)].map((m) => [m[1], m[2] ?? m[3]]);
      expect(sources, id).toEqual([[`/clips/${id}.webm`, 'video/webm; codecs="av01.0.05M.08"'], [`/clips/${id}.mp4`, "video/mp4"]]);
      expect(video, id).toContain(`poster="/clips/${id}.webp"`);
      for (const word of ["muted", "loop", "playsinline", 'preload="none"']) expect(video, `${id}: ${word}`).toContain(word);
      expect(video, id).toMatch(/aria-label="[^"]+"/);
    }
  });

  it("ships with the site, at a size a phone can afford", () => {
    let total = 0;
    const files = [...games.flatMap(({ id }) => [`clips/${id}.webm`, `clips/${id}.mp4`, `clips/${id}.webp`]), "clips/who-am-i.webp", "clips/paper-masks.webp"];
    for (const file of files) {
      const size = statSync(join(SITE, file), { throwIfNoEntry: false })?.size ?? 0;
      expect(size, file).toBeGreaterThan(0);
      expect(size, file).toBeLessThan(2 * 1024 * 1024);
      total += size;
    }
    expect(total).toBeLessThan(11 * 1024 * 1024);
    expect(SERVED).toContain("clips");
  });

  it("every picture the page names is in site/art or site/clips", () => {
    for (const [, name] of html.matchAll(/src="\/art\/([^"]+)"/g)) expect(existsSync(join(SITE, "art", name)), name).toBe(true);
    for (const [, name] of html.matchAll(/(?:src|poster)="\/clips\/([^"]+)"/g)) expect(existsSync(join(SITE, "clips", name)), name).toBe(true);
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

  it("is one four-digit field with a Join button, in the hero", () => {
    const form = part('<form class="join', "form");
    expect(form).toContain('action="/lobby/"');
    expect(form).toMatch(/<input [^>]*id="joinCode"[^>]*name="join"[^>]*inputmode="numeric"[^>]*maxlength="4"/);
    expect(form).toMatch(/<label class="join-title" for="joinCode">Got a party code\?<\/label>/);
    expect(form).toMatch(/<button [^>]*id="joinGo" type="submit">Join<\/button>/);
    expect(hero).toContain('id="joinCode"');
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
