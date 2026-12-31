# Handoff: the front page

Written 2026-12-28, updated 2026-12-30 when the new front page was approved.
This page says what is in progress in this repository and what comes next.
Update it when a step is done, and take out what is finished.
It is public: no secrets, no private notes and no security settings go in it.

Read `AGENTS.md` first, then `DEPLOY.md` before any merge that will be deployed.

## What the owner asked for (2026-12-28)

1. Coldsmoke and Lighthouse Keeper move to the front of the page, as the games to try now.
   Done: the owner saw the preview and approved it on 2026-12-30.
2. The address gets simpler than `partygames.n8builds.dev`.
   Done: the site is at https://games.n8builds.dev.

## Where things stand

- What is live: https://games.n8builds.dev/api/version names the commit and the release.
- The old address sends every page to the same page at the new one, with its query, and so does whoami.n8builds.dev, by way of the old address.
  `DEPLOY.md`, "The old address", has the details.
- Not checked: a party started at the new address by a person.
  The bot check loads there and asks for its tap, as it does at the old address, and it does not let a test browser through.
- The preview of the front page, https://n8games-preview.n8builds.workers.dev, is a Worker of its own (`n8games-preview`).
  Nothing needs it once the page is live; deleting it waits for the owner's word.
- #162 is Dependabot's; nobody has looked at it yet.

## The front page, as approved

1. The name and its line.
2. One slim row to join a party by its code, with the way to start one beside it.
   It stays on the first screen of a phone: guests type the address and then the code.
3. "Try these now": Werwulf first, across the whole row, with Coldsmoke and Lighthouse Keeper under it (the owner's order, 2026-12-30).
   On a phone at 390 by 844 the whole first card, down to its Play button, shows without scrolling.
   Coldsmoke's card says that up to 50 people ride together with voice chat (its rooms take 64).
4. "More to play solo": Cork & Bell, Tin Derby and Hot Potato.
5. "With friends", with the clip of the real room, the way to start a party, and the two games for the Table.
6. The credits, open source (every game, the three with a site of their own too) and the footer.

`site/test/home.test.js` and `site/test/e2e-home.mjs` hold this order, and the second one measures the first screen on a phone and a laptop.

## Rules for this work

- Merging, deploying and every change on Cloudflare each wait for the owner's word.
- A new look of the front page is shown to the owner before it goes live, as the real page at an address that opens on a phone.
- Werwulf, Coldsmoke and Lighthouse Keeper stay on their own sites and in their own repositories; this page only links to them.
  None of the three has a license file, so the page does not call them MIT licensed.
- Another agent is working on Lighthouse Keeper itself (its music and its worlds).
  Do not change that game from here.
  When its new version is live, check that the card's words ("70 levels, and a new one every night") and clip are still true.

## A test that fails now and then: test:counters

`test:counters` failed once on #165 and passed when run again.
A runner without a graphics card draws 3 to 5 frames a second, and the check "draws Ada standing until Bo reaches her, then knocked over" needs a frame inside about a quarter of a second.
When none falls there in either look, the run fails with "never seen in the 2 time(s) it ran".
What the room did was right both times.

The fix, not made yet: in `lobby/test/e2e-counters.mjs`, repeat the domino kick (up to `TRIES`) while a page drew no frame in the window, as the boo on the stilts just above it already repeats.
The curling stone below it has the same weakness.

## Good to know

- The old address must stay in `routes` in `wrangler.jsonc`, or its DNS record goes and the redirect stops working.
- A browser keeps names and settings per address, so a returning player types their name once more.
- `landing/tools/scene/scene.js` and `preview/star-lounge` still name the old address.
  They make pictures and an unused preview; change them only when those are made again.
- For about a minute after a deploy some requests still reach the old version, and the new release's files answer 404 there.
  The 404s are not cached and it settles by itself.
  Wait until `/api/version` gives the new release every time, then check the page.
- `gh run watch --exit-status` can end with 0 for a run that was cancelled.
  Read the run's conclusion, or `npm run deploy:check`, before deploying.
