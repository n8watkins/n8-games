# Handoff: the front page and the new address

Written 2026-12-28.
This page says what is in progress in this repository and what comes next.
Update it when a step is done, and take out what is finished.
It is public: no secrets, no private notes and no security settings go in it.

Read `AGENTS.md` first, then `DEPLOY.md` before any merge that will be deployed.

## What the owner asked for (2026-12-28)

1. Coldsmoke and Lighthouse Keeper move to the front of the page, as the games to try now.
2. The address gets simpler than `partygames.n8builds.dev`: `n8games.n8builds.dev` or `games.n8builds.dev`.

## Where things stand

- Live: commit `9150b50` (#163), release `80fd9e2a87d0`, deployed 2026-12-28 and checked at 390 and 1440 wide.
  It shows the new 3D Lighthouse Keeper clip and the new words on both cards.
  The gate passed on GitHub; the steps no runner does (`test:cork` and `npm run playtest:battle`) were not run, as only the front page changed.
- Address, chosen: `games.n8builds.dev`.
  It is the shorter of the two, and n8builds.dev's own notes already named it for later.
  Neither name existed on Cloudflare on 2026-12-28.
- Address, code: done in #165 (draft, branch `feat/games-address-and-try-now`).
  3,051 unit tests pass; no browser test has run on it.
- Front page: not started.
  The layout below is a proposal the owner has read about but not seen or approved.
- #164 fixes a Paper Masks test that failed now and then on a busy runner.
  Its checks are green and it waits for the owner's word.
- #162 is Dependabot's; nobody has looked at it yet.

## Rules for this work

- Merging, deploying and every change on Cloudflare each wait for the owner's word.
- The new front page is shown to the owner before it goes live, as the real page at an address that opens on a phone.
- Coldsmoke and Lighthouse Keeper stay on their own sites and in their own repositories; this page only links to them.
- Another agent is working on Lighthouse Keeper itself (its music and its worlds).
  Do not change that game from here.
  When its new version is live, check that the card's words ("70 levels, and a new one every night") and clip are still true.

## Step 1: the front page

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

## Step 2: the address

Keep this order, so that neither address is ever broken:

1. Turnstile, widget "Party games new party": add the hostname `games.n8builds.dev` and keep the old one.
   Without it nobody can start a party at the new address.
2. The zone's rate rule "Slow down floods": name the new address wherever it names the old one.
3. Add `games.n8builds.dev` to the Worker `n8-party-games` as a custom domain.
   The site that is live now then answers at both addresses.
   This comes before the deploy because `scripts/carried.mjs` in #165 asks the new address which releases to carry.
4. Merge #165, wait for the green gate on `main`, and deploy as `DEPLOY.md` says.
5. Start a party at the new address and join it from a second device.
6. Add a zone redirect rule (301) from the old address to the same path at the new one, keeping the query.
   Leave out paths that start with `/api/`, `/r/` or `/m/`, so a page still open on the old address can finish its party.
7. Point the redirect rule for `whoami.n8builds.dev` at the new address.
8. Change the links on the other sites, once the new address answers:
   - `n8watkins/n8builds-web`: `N8GAMES_URL` in `data/n8games/index.ts`, the addresses in `data/games.ts` and `data/n8games/games/*.ts`, the privacy page, and `tests/unit/n8games.test.ts`.
   - `n8watkins/dev-portfolio`: `lib/sites.ts`, `components/Projects/BuildsTeaser.tsx`, `tests/home.spec.ts` and `tests/projects.spec.ts`.

Good to know:

- The old address must stay in `routes` in `wrangler.jsonc`, or its DNS record goes and the redirect stops working.
- A browser keeps names and settings per address, so a returning player types their name once more.
  A page reloaded on the old address in the middle of a party loses its seat, so add the redirect when nobody is playing.
- `landing/tools/scene/scene.js` and `preview/star-lounge` still name the old address.
  They make pictures and an unused preview; change them only when those are made again.

Done when both addresses open the same page, the old one by redirect, and a party can be started and joined at the new one.

## Learned on the last deploy

- For about a minute after a deploy some requests still reach the old version, and the new release's files answer 404 there.
  The 404s are not cached and it settles by itself.
  Wait until `/api/version` gives the new release every time, then check the page.
