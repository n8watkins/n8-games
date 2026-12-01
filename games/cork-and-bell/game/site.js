// What the site hosting this page offers beyond the game: the party site
// (n8watkins/n8-party-games) says in its /api/party/config where its front page is and how to
// start or join a party, the room that holds several games. On a site with a party room the game
// sends friends there instead of making a battle room of its own. On a site without one (the
// game's own site, worker.js here) `party` is missing, and the game keeps its own battle rooms:
// host, or join with a PIN.

/** A path on this same site: one slash, then anything but a second slash or a backslash (no other host). */
const sitePath = (p) => typeof p === "string" && p.length <= 200 && /^\/(?![/\\])[^\s\\]*$/.test(p);

/**
 * The party site's ways in, from its config: {home, start, join}, each a path on this site, or
 * null when the site has no party room (or says something that is not that).
 *   home   the front page, where "Leave" goes
 *   start  starts a party
 *   join   joins one: a code is put after it ("/lobby/?join=" + "4821")
 */
export function partyWays(config) {
  const party = config?.party;
  if (!party || typeof party !== "object") return null;
  const { home, start, join } = party;
  if (![home, start, join].every(sitePath)) return null;
  return Object.freeze({ home, start, join });
}

/** Where a join code goes on the party site. An empty code opens the party's way in, ready for one. */
export function joinLink(ways, code = "") {
  return ways.join + encodeURIComponent(String(code ?? "").trim());
}
