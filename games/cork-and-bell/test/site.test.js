// What the page keeps and what it reads from its site: the sound as this device last left it
// (game/sound-prefs.js), and the site's party room, which decides where "Battle with friends"
// and "Leave" go (game/site.js). The page itself is checked in a browser on the party site.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { joinLink, partyWays } from "../game/site.js";
import { SOUND_DEFAULTS, SOUND_KEY, gainFor, loadSound, saveSound } from "../game/sound-prefs.js";

/** A storage like the browser's, as a Map. */
function memoryStorage() {
  const map = new Map();
  return { map, getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)) };
}
/** A storage that refuses everything, as a private window or blocked site data may. */
const refusing = {
  getItem() {
    throw new Error("SecurityError");
  },
  setItem() {
    throw new Error("QuotaExceededError");
  },
};

describe("the sound, kept on this device", () => {
  it("starts off, at full volume, on a first visit", () => {
    expect(loadSound(memoryStorage())).toEqual({ on: false, volume: 1 });
    expect(SOUND_DEFAULTS).toEqual({ on: false, volume: 1 });
  });

  it("comes back as it was left", () => {
    const store = memoryStorage();
    expect(saveSound({ on: true, volume: 0.35 }, store)).toBe(true);
    expect(JSON.parse(store.map.get(SOUND_KEY))).toEqual({ on: true, volume: 0.35 });
    expect(loadSound(store)).toEqual({ on: true, volume: 0.35 });
    saveSound({ on: false, volume: 0 }, store);
    expect(loadSound(store)).toEqual({ on: false, volume: 0 });
  });

  it("keeps the volume between 0 and 1, and reads anything else as the defaults", () => {
    const store = memoryStorage();
    saveSound({ on: true, volume: 7 }, store);
    expect(loadSound(store).volume).toBe(1);
    saveSound({ on: true, volume: -1 }, store);
    expect(loadSound(store).volume).toBe(0);
    for (const bad of ["not json", "null", "42", '{"on":"yes","volume":"loud"}']) {
      store.map.set(SOUND_KEY, bad);
      expect(loadSound(store)).toEqual(bad.startsWith("{") ? { on: false, volume: 1 } : SOUND_DEFAULTS);
    }
  });

  it("never breaks the page where the storage refuses or is missing", () => {
    expect(loadSound(refusing)).toEqual(SOUND_DEFAULTS);
    expect(saveSound({ on: true, volume: 0.5 }, refusing)).toBe(false);
    expect(loadSound(null)).toEqual(SOUND_DEFAULTS);
    expect(saveSound({ on: true, volume: 0.5 }, null)).toBe(false);
  });

  it("turns the volume into a gain that is the stall's own mix at full, silent at none, and clearly quieter at half", () => {
    expect(gainFor(1)).toBeCloseTo(0.9);
    expect(gainFor(0)).toBe(0);
    expect(gainFor(0.5)).toBeCloseTo(0.225);
    expect(gainFor(Number.NaN)).toBeCloseTo(0.9);
  });
});

describe("the site's party room", () => {
  const PARTY_SITE = { home: "/", start: "/lobby/?start", join: "/lobby/?join=" };

  it("is the party site's ways in, as its config says", () => {
    expect(partyWays({ ok: true, party: PARTY_SITE })).toEqual(PARTY_SITE);
  });

  it("is none when the config says nothing of a party, or could not be read", () => {
    for (const config of [null, undefined, {}, { ok: true }, { ok: true, party: null }]) expect(partyWays(config)).toBeNull();
  });

  it("takes only paths on this same site, never another host", () => {
    for (const home of ["https://example.com/", "//example.com/", "/\\example.com", "javascript:alert(1)", "lobby/", "", 7, "/ space"]) {
      expect(partyWays({ party: { ...PARTY_SITE, home } })).toBeNull();
    }
    expect(partyWays({ party: { home: "/", start: "/lobby/?start" } })).toBeNull();
  });

  it("puts a join code after the party's join address, and opens it ready for one without", () => {
    const ways = partyWays({ party: PARTY_SITE });
    expect(joinLink(ways, "4821")).toBe("/lobby/?join=4821");
    expect(joinLink(ways, " 4821 ")).toBe("/lobby/?join=4821");
    expect(joinLink(ways, "48&x=1")).toBe("/lobby/?join=48%26x%3D1");
    expect(joinLink(ways)).toBe("/lobby/?join=");
  });
});

describe("the page's controls", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

  it("has a way out that shows only where the site has a party room, and a question before leaving", () => {
    expect(html).toMatch(/<a id="leave" href="\/" hidden/);
    expect(html).toMatch(/<div id="confirm" hidden>/);
    expect(html).toMatch(/role="alertdialog"/);
  });

  it("has a sound panel with an on and off switch and a volume", () => {
    expect(html).toMatch(/<button id="sound"[^>]*aria-controls="sound-panel"/);
    expect(html).toMatch(/<div id="sound-panel"[^>]*hidden/);
    expect(html).toMatch(/<button id="sound-switch"[^>]*role="switch"/);
    expect(html).toMatch(/<input id="volume" type="range" min="0" max="100"/);
  });
});
