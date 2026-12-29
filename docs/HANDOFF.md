# Handoff: the front page

Written 2026-12-28, updated the same day when the new address went live.
This page says what is in progress in this repository and what comes next.
Update it when a step is done, and take out what is finished.
It is public: no secrets, no private notes and no security settings go in it.

Read `AGENTS.md` first, then `DEPLOY.md` before any merge that will be deployed.

## What the owner asked for (2026-12-28)

1. Coldsmoke and Lighthouse Keeper move to the front of the page, as the games to try now.
   Built, with a preview for the owner; not merged or live.
2. The address gets simpler than `partygames.n8builds.dev`.
   Done: the site is at https://games.n8builds.dev.

## Where things stand

- Live: commit `d7c0095` (#165), release `ecf5eb86f101`, deployed 2026-12-28.
  Checked at 390, 667, 820 and 1440 wide, with every check in `DEPLOY.md` from the config to the cache.
  The gate passed on GitHub; the steps no runner does (`test:cork` and `npm run playtest:battle`) were not run, as only the address changed.
- The old address sends every page to the same page at the new one, with its query, and so does whoami.n8builds.dev, by way of the old address.
  `DEPLOY.md`, "The old address", has the details.
- Not checked: a party started at the new address by a person.
  The bot check loads there and asks for its tap, as it does at the old address, and it does not let a test browser through.
- Front page: built on the branch `feat/front-page-try-now`, with the layout below, and waiting for the owner's look.
  The preview is https://n8games-preview.n8builds.workers.dev, a Worker of its own (`n8games-preview`) that serves only this page and sends every other page to the live site.
  After a yes: update `site/test/home.test.js` (ten tests describe the old layout) and `site/test/e2e-home.mjs`, then open the pull request.
  Once it is live, the preview Worker can go, on the owner's word.
- #162 is Dependabot's; nobody has looked at it yet.

## Rules for this work

- Merging, deploying and every change on Cloudflare each wait for the owner's word.
- The new front page is shown to the owner before it goes live, as the real page at an address that opens on a phone.
- Coldsmoke and Lighthouse Keeper stay on their own sites and in their own repositories; this page only links to them.
- Another agent is working on Lighthouse Keeper itself (its music and its worlds).
  Do not change that game from here.
  When its new version is live, check that the card's words ("70 levels, and a new one every night") and clip are still true.

## Next: the front page

Today both games start about 2,700 px down the page on a phone, below "Games to play solo".

Proposed order:

1. The name and its line.
   The line says "Little party games you can play right now", which no longer fits; for example "Games you can play right now. Free, no app, no sign-up."
2. One slim row to join a party by its code, with "Start a party" beside or under it.
   It has to stay on the first screen of a phone: guests type the address and then the code.
3. "Try these now": Coldsmoke and Lighthouse Keeper, as two big cards.
   On a phone at 390 by 844 the first card's picture and name should show without scrolling.
4. "Games to play solo", as today.
5. "With friends", with the clip of the real room moved here from the hero.

Where it is:

- `site/index.html`: the sections `hero`, `solo`, `try-out` and `friends-only`.
- `site/site.css`: "The hero", "Coming in" (the delays `--d`), "Games to play solo" and `.try-games`.
- `site/home.js`: `data-zone` (the background's color), `data-perch` (the props on the cards) and `data-reveal`.
- `site/test/home.test.js` holds the order of the hero's parts, five entrance delays, the list of headings and the grid areas.
- `site/test/e2e-home.mjs` (about line 249) holds the order of the sections on a phone.

Done when:

- The owner has said yes to the preview.
- It holds at 390x844, 320x568, 667x375, 820x1180 and 1440x900, with nothing wider than the screen.
- Joining by code still works from the first screen.
- `npm test` and `test:home` pass.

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
