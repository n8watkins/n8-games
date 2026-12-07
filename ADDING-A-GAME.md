# Adding a game

A checklist from an empty folder to a game that is live.
Every step names the file it touches.
The code rules a game keeps are in [`party-kit/GAME-CONTRACT.md`](party-kit/GAME-CONTRACT.md) and are not repeated here.
Where to look first: copy the closest existing game (`games/tin-derby` for a game on the Floor, `games/paper-masks` or `games/who-am-i` for a game at the Table, `games/hot-potato` for a game on one device with no server).

First decide where the game is played, because it decides which list it goes in.

- **The Floor** (`GAMES`): a real-time game that hangs on the party room's wall and is played inside the room, as Cork & Bell and Tin Derby are.
- **The Table** (`TURN_GAMES`): a turn-based game (`tickHz: 0`) that the host picks from the Table's list, as Paper Masks and Who Am I? are.
- **One device**: a game with no server at all, like Hot Potato.
  It is not in `games.js`; its files are served by an entry in `scripts/build-public.mjs`.
  The rest of this list is for the first two kinds.

## 1. The folder and its package

1. Make `games/<id>/`, with `<id>` in lower case with dashes.
2. Add `games/<id>/package.json`: a private, `"type": "module"` package named `<id>`, with `exports` (`"."` is the module that exports `game` and `manifest`, plus `./package.json`), a `files` list, and the two scripts `"test": "cd ../.. && vitest run games/<id>"` and `"test:e2e": "cd ../.. && node games/<id>/test/<your e2e script>"`.
   Its `devDependencies` hold `@n8games/lobby` as `file:../../lobby` and `n8-party-games` as `file:../..`, plus each tool it imports with the root's range (`site/test/packages.test.js` checks this).
3. The game is an npm workspace (`"workspaces": ["lobby", "games/*"]` in the root `package.json` already covers it).
   It has no `package-lock.json` and no `node_modules` of its own: there is one root lockfile and one root `node_modules`.
   Never run `vitest` or `npm install` from inside the game's folder.
4. Add the game to the root `package.json`'s `devDependencies` as `"<id>": "file:games/<id>"`, then run `npm install` from the root so the lockfile and `node_modules/<id>` follow.
5. Import the kit by name (`n8-party-games/kit/...`, `n8-party-games/table`), never by a `../` path into the hub.

## 2. The manifest and `games.js`

6. In the game's main module, export `game` (the server definition) and `manifest` (`id`, `name`, `path`, `players`, `devices`, `public`, and the optional fields).
   The fields are in the contract's table "What the package exports".
   - A Floor game also has `lobby: { view: "<module under path>" }`, the module whose `mount()` shows the game in the room, and a `blurb` for its wall box.
     The wall refuses a game without it when the Worker loads (`lobby/wall.js`, `buildWall`).
   - A Table game has `path: "/party/"`, `table: { view: "games/<id>.js" }`, `public` entries that put its view under `games/`, and may add `pitch` and `art`.
     It must be turn-based and have no `settings` (`lobby/wall.js`, `buildTurnWall`).
7. In `games.js`, import it by its package name and add it to `GAMES` (the Floor) or `TURN_GAMES` (the Table).
   The build, the Worker and the wall all read these lists.
   A game with a high score board is picked up for `SCORE_BOARDS` there by its `manifest.scores`.
8. A Floor game takes a frame on the wall.
   The bar has one frame for each box (five today: Cork & Bell, Flood, Tin Derby, Fox Trouble and the ideas poster), and `lobby/test/bar-wall.test.js` pins that.
   A game that is not built yet has a coming-soon box in `COMING_SOON` in `lobby/wall.js` (a Table game has one in `TABLE_SOON`); a hosted game with the same id takes that box's place.
   A Floor game with no such box needs a new frame in the room first, which is a change to `lobby/` and its tests, not to the game.
   A Table game needs no frame: it joins the Table's list.

## 3. Public files and the build

9. List every file a browser loads in `manifest.public` (`{ from, to }`, relative to the package root).
   Nothing else in the package is served, and a Table game's server files are refused as public (`scripts/build-public.mjs`, `SERVER_ONLY`).
10. A page script names the files beside it from its own module (`new URL("./x.mp3", import.meta.url)`), as the contract says.
11. The game's address does not follow its folder.
    Add the game's served files to `PINNED` in `site/test/served-addresses.test.js`, so a move cannot change an address a phone has saved.
12. Run `npm run build` and `npm run assets:list`: the build must pass and list the game's files at its path.
13. The front page (`site/index.html`) lists each game with a card, a clip and a picture (`site/clips/`, `site/art/`).
    Add the game there, and `site/test/home.test.js` checks that every game the page lists is one the wall plays and that every link leads to a served page.

## 4. Unit tests

14. Put the unit tests in `games/<id>/test/*.test.js`.
    They run with `npm test -w <id>` from the root, and with the whole suite in `npm test` (the check every pull request must pass).
15. Cover what the contract names: the rules, determinism where a seed is used, per-seat views and secrets (a Table game's `leaks` and `secrecy` tests are the pattern), a dropped seat, and the room's end.

## 5. An end-to-end script and the gate

16. Write `games/<id>/test/e2e-<name>.mjs`: a script that takes `--base=http://localhost:PORT` and plays the game in headless browsers (or over plain sockets) against `npm run dev`.
    The browser helpers are in `lobby/test/browser.mjs`.
17. Add a root script for it in `package.json`: `"test:<id>": "node games/<id>/test/e2e-<name>.mjs"`.
18. The gate runs it as one step: add a line `[what it checks, "test:<id>"]` to `STEPS` in `.github/scripts/predeploy-steps.mjs`, with its time in mind, because the longest steps come first.
    Describe the step in your pull request, and make this edit as its own change, because that file is shared with the gate's own work.
    `lobby/test/predeploy-steps.test.js` pins the exact list of steps and checks that each step's npm script exists, so the list there changes with it.

## 6. The game's README

19. Write `games/<id>/README.md`: what the game is, how it plays, a table of its files, how its tests run, and how it keeps the contract.
    The games' READMEs (`games/tin-derby/README.md`) are the model.
20. Link it from the games list in the top-level `README.md`, and say which kind it is (Floor, Table or one device).

## 7. Credits and licenses

21. Every asset the game ships needs a license that allows it, and a line saying where it came from.
    Put it in a credits file in the game's folder (`games/hot-potato/shared/CREDITS.txt` is the pattern) or a section of its README, and add a short line to the License section of the top-level `README.md` for anything that is not under the MIT License.
22. If the game is built from one of Nick Saraev's prompts, say so in the top-level README's Credit table and keep the prompt's text unchanged in `credits/nick-saraev/`.
    Never reword his credit or his prompts.

## 8. The room budget

23. A room is paid for only while it is awake, and every room, of every game and the party room, shares one allowance: `PARTY_ROOM_BUDGET_SHARE` in `wrangler.jsonc` (10% of the plan's included room time).
    A game keeps rooms asleep between moves: a turn-based game sleeps between moves and wakes on its alarm, and a real-time game runs its timer only while a round is on.
    A new game must not keep a room awake while nobody plays, and it must not turn the budget off.
    The details, and how rooms are counted, are in "What hosting costs, and the room budget" in `party-kit/README.md`.
24. Measure the game's awake time if it is real-time, and write the number in its README, as `lobby/README.md` does for the party room (its "Awake time" table).
    The deploy checks in `DEPLOY.md` watch the duration after a deploy.

## 9. Before the pull request

25. `npm test` passes, `npm run build` passes, and the game's end-to-end script passes against `npm run dev` (`TEST_GPU=1` for a browser suite on the owner's PC; see `AGENTS.md`).
26. Open a pull request.
    The gate (`npm run gate`) and the deploy happen later, on the owner's word (`DEPLOY.md`).
