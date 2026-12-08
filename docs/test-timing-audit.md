# Wall-clock timing in the pre-deploy gate's tests

An audit of every step in `.github/scripts/predeploy-steps.mjs` (16 steps, base `ed5b16b`) for checks that judge timing on the wall clock, so that a busy machine fails them while the game is fine.
Line numbers are those of `ed5b16b`.

What counts as a finding:

- a fixed window measured on the test runner's clock (`Date.now()` in Node) around something the room or a page did;
- a fixed sleep followed by a check that something has happened by then;
- a count of frames expected inside a stretch of time;
- a short timeout that doubles as an assertion ("the room answers within 3 s").

What does not count:

- a sleep followed by a check that something did NOT happen (a page did not reload, nothing was relayed): a busy machine only makes such a check weaker, never fail;
- setup sleeps whose result is checked by state afterwards (walking a piece by its keys, then reading where the room has it);
- checks already judged on the room's clock (`roomClock` pings, the room's own `now` and stamps) or on a page's own clock against when that page heard the message.

How each finding is moved, in order of preference:

1. **An event**: wait for the thing itself (a message, a page state, a frame drawn past the stretch being judged) with a generous timeout, instead of a fixed sleep.
2. **The room's clock**: bracket each message with `roomClock` pings (`pong.s`), judge only when the brackets prove the timing, and otherwise set up and try again, up to three times, then report it as not seen (the pattern of #119, `e7cbbee`).
3. **The page's own clock**: measure from when the page received the message, or from when the page itself began the move, with the page's own frame times.
4. **A bound in the safe direction**: where only the runner's clock exists, use it only as a bound that a slow machine can widen but never break (time measured before a step and after it brackets what the room saw).

## The failure that started this

`test:moves`, "Rob's phone draws Rob's legs out (18 of 21 frames from 340 to 990 ms after it heard it show it (not at 931ms, 958ms, 986ms))".

The window is built in `lobby/test/e2e-moves.mjs:748` (`drewDuring`, defined at `:506`), already on the page's own clock and from when the page heard `stilts`.
That anchor is wrong for Rob's own phone: his page starts the legs at his key press and keeps that start when the room's word arrives within 400 ms (`lobby/public/move-state.js`, `heardStilts`).
So on his phone the legs come down `STILT_MS` after the press, which is earlier than `STILT_MS` after it heard the room by the round trip; at load 50 that round trip was over 50 ms, and the last frames of the window fell after the legs had begun to fold.
The game is right; the check measured Rob's own phone from the wrong moment.
Fix: on the phone whose own move it is, measure from the press the page handled (its own clock) when the room's word came within 400 ms of it, as the page does.

## `test:moves` (`lobby/test/e2e-moves.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 748 | Rob's own phone draws his legs out from 340 to 990 ms after it heard `stilts` | Page clock: from Rob's own key press when the room's word came within 400 ms of it (see above) |
| 532 | `sleep(1700)`, then every phone drew Pat's pull (a page that has not heard the verdict by then fails) | Event: wait until the page has heard the verdict and drawn past the slide, or its watch is over |
| 582 | `sleep(900)`, then the chain drawn out while the hook flew past Pat | Event: as above |
| 689, 709, 744, 800, 832, 1014 | Fixed sleeps before the drawn checks of the train, the bonk, the legs, the gem, the soft slime and the shove | Event: as above |
| 770, 854 | `sleep(1200)` after a reload, then what the reloaded phone drew | Event: until the page's watch has 1.2 s of its own frames, or is over |
| 703-704 | The bonk: Rob's key and Ada's hook sent "at once"; if Rob's key reaches the room late, Ada's hook pulls him first and there is no bonk | Room clock: Ada throws once her socket hears Rob's throw, between pings; judged only when the pings prove her hook was out when his tip reached her; else tried again (3 times) |
| 724-743 | Pat's kick passes under Rob's legs: pressed 200 ms after the room's word, it must reach the room within `STILT_MS` | Room clock: pings before Rob's key and after the kick; judged only when the kick was surely inside the legs' time; else tried again |
| 728-739 | `sleep(200)`, then Rob's name tag, "lifted with his legs", is clear of the signs (on a late page the legs are not out yet: a false pass) | Event: wait until Sam's page draws the legs out, then measure |
| 792-798 | Pat's page kicks as it hears Sam harden; the kick must reach the room within `HARDEN_MS` | Room clock: ping before Sam's key, ping after the kick; judged only when inside `HARDEN_MS`; else tried again |
| 815-828 | The absorb: the key held a fixed `HOLD_MS + 120` ms, then Rob's hook must reach Sam while soft (`ABSORB_MS`) | Event: held until the room says soft; room clock: the room's own `soft` left, read between pings, against pings around Rob's throw; else tried again |
| 912, 951 | `waitForFunction(..., 2000)` for the page to send its absorb; a slower page fails | Longer timeout (10 s): it is an event |
| 953-966 | `sleep(2200)`, then Sam's phone has heard the refusal | Event: wait for the page to hear `slime-no` |
| 992 | The shove: Sam walks for at most 5 s by the runner's clock | Event: walk until the room has shoved Pat twice and 100 units, for up to 15 s |
| 1110-1112 | `sleep(400)`, then Rob's legs: refused if his page still has the hook out | Event: wait until Rob's page has its hook back in |
| 528, 529, 578, 580, 610, 658, 664, 665, 705, 725, 742, 763, 794, 797, 817, 825 | `after(..., 2000/3000)`: the room's word within 2 or 3 s, else the check fails | Longer timeout (10 s): each is an event the room always sends |

Not moved:

- `:1136` `SWAP_DRAWS_MS` (two frames within 30 s) and `:1235` (a page with no frame for 2 s is not judged): already loose bounds kept on purpose, measured on the page's own clock.
- `:893` "ready by the second frame, or within 100 ms": on the page's own clock against what the room told it.

## `test:counters` (`lobby/test/e2e-counters.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 364-368 | `Date.now() - hard.at < HARDEN_MS - 300`: Cy's harden must be heard less than 700 ms before Pat's release, on the runner's clock; then the release must reach the room while Cy is hard | Room clock: ping before Cy's harden on his socket, ping after Pat's kick; judged only when the kick was inside `HARDEN_MS`; else tried again |
| 397-406 | Ada's fade, then Pat's release after `sleep(300)`; and `downFor > BIG_SCARE_MS - (Date.now() - b.at) - 50`, the room's time left against the runner's time since it heard the kick | Room clock: pings around the fade and the kick; the room's `down` read between pings gives the scare's whole length as a range; judged when the range tells a big scare from a plain one, else tried again |
| 323, 378, 409, 447, 472, 552, 572, 623, 643, 718, 765, 819, 882, 910, 943, 962, 996, 1031 | A fixed sleep before every drawn check: a page that heard the move late has drawn none of it yet | Event: wait until the page has heard it and drawn past the stretch, or its watch is over |
| 451 | Walking speeds measured from 700 ms after the page heard "walk" to `WALK - 100` ms after, the walk's length timed by the runner | Page clock: up to 100 ms before the page heard the stop |
| 546-551 | Ride the hook: Bo kicks 60 ms after he hears the pull; it must reach the room inside the counter window | Room clock: pings around Ada's hook and after the kick, as the cut; else tried again |
| 567-571 | The same from Pat's page | Room clock, as above |
| 637-642 | Cannonball: Cy hardens as he hears the pull | Room clock, as above |
| 897-907 | Ghosts meet: both fade, then drift; they must meet before the fade is over | Room clock: pings around the fades and after the pop; judged only when the fades were surely on; else tried again |
| 926-942 | Boo the stilts: Ada's legs up, Bo drifts through her, polled by `where()` every 30 ms, and boos; the boo must reach the room while her legs are up | Room clock: pings before her legs and after the boo; judged only when inside `STILT_MS`; else tried again |
| 984-992 | The curling stone: release timed 700 ms after `kc` on the runner's clock; Cy must still be hard | Room clock, as the bounce above |
| 1018-1026 | The slimes: harden, `sleep(300)`, absorb, then walk into each other; both must still be in their state when they meet | Room clock: pings around each slime's move and after the `goo`; judged only when inside `HARDEN_MS` and `ABSORB_MS`; else tried again |
| 289, 292, 360, 366, 370, 397, 399, 402, 549, 569, 570, 608, 640, 711, 755, 809, 810, 866, 899, 904, 927, 929, 939, 959, 985, 988, 992, 1023, 1026 | `after(..., 2000/3000)` | Longer timeout (10 s) |

Already on the room's clock (#119): the cut (583-622), the steal (683-717), the tug of war (730-764), the plant (780-816), the empty hook (839-881).

## `test:release` (`lobby/test/e2e-release.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 785 | After the game, the older protocol's socket is closed within 5 s | Event: wait for the close, up to 30 s |

Not moved: `:585`, `:723`, `:748`, `:781`, `:859`, `:886`, `:943`, `:980` wait a fixed time and check that a page did not reload or a socket stayed open; a busy machine only makes them weaker.
`:733` waits out the page's own ten-second cache, then waits for the reload as an event.

## `test:who-am-i` (`games/who-am-i/test/e2e-who-am-i.mjs`)

Match 4 times the away clock (a 20 s grace on the test server) on the runner's clock throughout.

| Line | What it asserts | Change |
| --- | --- | --- |
| 833-836 | `rested`: waits `ranMs + 1000` on the runner's clock for the grace to wind back up | Room's word: until the room's view of the guesser carries no `awayIn` or `awaySpare` (the clock is whole again) |
| 870-889 | The stills taken in one hide must take under `AWAY_MS - 2000` (18 s) | Taken a few at a time, each in a hide of its own, so a slow screenshot cannot use up the grace; the check is that the countdown still runs after each |
| 902 | The first countdown reads within 4 s of the whole grace | Bound in the safe direction: no more than the grace, and no less than the grace less the time since the hide began |
| 905-907 | `wait(2000)`, then the countdown has gone down a second | Event: wait for it to go down |
| 908-910 | The timed part must reach 60% of the grace before it is due | Shown at 60% of the grace or at once if already past it, while the room says time is left |
| 917 | The time to spare within 2 s of the runner's estimate | Room's word: the page shows the room's `awaySpare`; and that lies between the brackets of the hide and the show on the runner's clock |
| 918-921 | `wait(1000)` then the countdown gone; `wait(BACK_NOTE_MS)` then the note gone | Event: wait for each |
| 925-931 | The forfeit within -2 s to +5 s of the runner's estimate of the grace left | Room's word: the grace left when hidden again is the room's `awayIn`; the card may not come before it, and comes within a loose bound after |

## `test:paper-masks` (`games/paper-masks/test/e2e-paper-masks.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 1123-1124 | `wait(500)`, then the reader's view says every answer is revealed | Event: wait for that view |
| 477 | `allAt`: every page in the phase within 20 s, else the party stops (found by the run at load 30: eight pages missed the deal of match 3) | Longer timeout (60 s): it is an event |

Not moved: `:603` checks that a page did not send a tap by itself in 1.2 s (only weaker on a busy machine); the other waits come before stills and audits.

## `test:cork` (`lobby/test/e2e-cork.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 533-535 | `sleep(8000)`, then the room runs no timer after the game's six-second rest | Event: poll the room until its timer stops, up to 30 s |

Not moved:

- `:486` and `:590` (the round ended within 0.5 s of when the game called time) and `:562` (the room budget counted each round second for second, within `AROUND`): judged on the room's own clock; what they measure is the room's own timers, which is the point of the checks.
- `:462` (a reload in the middle only where the round leaves time for it): a decision on the runner's clock about whether the check fits, not a judgement of the game.

## `test:hot-potato` (`games/hot-potato/test/e2e-game.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 639 | "Paris" judged within 4 s of the tap, on the runner's clock | Page clock: from the tap to the verdict |
| 904-906 | `waitForTimeout(1200)`, then the fuse has burnt 900 ms | Event: wait for the fuse to burn that far while still listening |
| 939-941 | `waitForTimeout(1500)`, then the stress has climbed | Event: wait for it to climb |
| 771-773 | `waitForTimeout(400)` after a resize, then the fuse has burnt on | Event: wait for it to burn on |
| 1038-1040 | `waitForTimeout(800)`, then the fuse burns again after the pause | Event, as above |
| 1186-1193 | The broken recogniser gives way to typing within 6 s of the runner's clock | Page clock: from the tap to the word box, as the page counts it |
| 1393-1405 | At least 20 frames drawn in the fuse and 20 in the doom | Not moved: the phases last as long as the game's own timers make them; the frames a starved page draws in them cannot be waited for |

Not moved: `:805`, `:836`, `:1024`, `:1048`, `:1195`, `:1216` check that nothing changed (no redraw, the fuse held, at most so many starts) over a fixed time: only weaker on a busy machine.

## `test:home` (`site/test/e2e-home.mjs`)

No finding.
The entrances (`:218`, `:224`) are timed on the page's own clock, and the page chains each part from the one before (`site/home.js`, `pump`), so a busy page spaces them further apart, never closer.

## `test:tin-derby` (`games/tin-derby/test/e2e-room.mjs`, `--only=short`)

No change.
The troubles and every hand-over are judged on the room's own clock (its race steps and `quiet`/`gap`), as the file says.
One loose bound stays on the runner's clock by design (`:770`, the stall's hand-over within 3.5 s of the 4 s stall): the stall itself is made by the runner's relay, so there is no room clock for its start.

## `test:lobby` (`lobby/test/e2e-lobby.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 93 | `sleep(300)`, then the keep-alive was answered | Event: wait for the pong |
| 259, 262, 284 | A socket closed within 3 s | Longer timeout (15 s) |
| 277 | `sleep(800)`, then the old form's socket is closed | Event: wait until it is, up to 15 s |
| 291, 295, 304, 312 | `sleep`, then the room counts so many sockets that said nothing | Event: poll the room until it does, up to 15 s |
| 323 | `sleep(400)`, then the one move was relayed and the room sent its fix | Event: wait for the relay and the fix, then a short wait for anything more |
| 413 | The room everyone left is gone 68 s after, on the runner's clock (its alarm is due at 60 s) | Event: poll for it to be gone, up to 68 s plus 30 s |

Not moved: `:115`, `:237`, `:361` and the quiet minute check that nothing happened; `:148` stamps the corks from the room's own start time.

## `test:hearing` (`games/hot-potato/lab/test/e2e-hearing.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 250-254 | Escape, pressed by the runner after the 15th turn, must land within the 400 ms before hands-free starts the next | Page clock: the page presses Escape the moment its 15th turn is in the log, as the moves test's pages kick on hearing a hook |

## `test:two-rooms` (`lobby/test/e2e-two-rooms.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 157 | The note "Ann moved the party here" within 3 s | Longer timeout (15 s): it is an event |
| 223-231 | Bo's page "arrived a moment ago" (`at: Date.now()`) must hear the switch within the loop guard's 3 s, or it is not held | Page clock: Bo's page keeps its arrival fresh until the switch reaches it |

## `test:cork:switches`, `test:table`

No finding: their waits come before stills or check that nothing happened.

## `test:mode` (`lobby/test/e2e-mode.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 99-101 | `sleep(300)`, then Bo's socket sees both players connected | Event: wait for that room view |
| 143-144 | `sleep(400)`, then Ann's move was relayed to Bo | Event: wait for it |

## `test:room` (`party-kit/test/e2e-room.mjs`)

| Line | What it asserts | Change |
| --- | --- | --- |
| 107, 110, 154 | A socket closed within 3 s | Longer timeout (15 s) |
| 120 | `sleep(800)`, then the old form's socket is closed | Event: wait until it is |
| 126, 128, 148, 157 | The room's word within 3 s | Longer timeout (15 s) |
| 133 | `sleep(500)`, then six of twelve silent sockets still open | Event: poll until six are left, up to 15 s |
| 174-177 | A cork stamped 3.5 s into the round from a time read before a 3.6 s sleep | Stamped with the round time when it is sent, as a page does |

Not moved: `:215`, the round's length on the room's own clock (`now` on its messages).

## After #130: three failures under load (branch `test/load-flakes`)

Three checks failed once each after this audit, under heavy load, and passed on a rerun.
Each was reproduced under deliberate load (parallel busy loops, `sh -c 'while :; do :; done'`, beside the run), its cause found, and fixed there.

### `npm test`: vitest's 5 s for a test

`games/cork-and-bell/test/room-corks.test.js`, "never refuses a cork the stall would fire", timed out at 5000 ms.
It played 60 whole rounds in one test: 0.6 s on an idle machine, 3.2 to 5.3 s with 24 busy loops beside `npm test` (load 28 to 41); it failed 2 of 5 runs.
Nothing in it is timed; the only clock is vitest's own limit for a test, which a test of that size meets as soon as the machine is busy.
Fix: the rounds are played ten to a test (`it.each`), and a last test checks what they covered together (and that all 60 were played).
After: 10 of 10 runs of `npm test` passed with the batches at 0.6 to 1.9 s each, at load 37 to 56.
With every split below in place, 10 more runs at load 29 to 44 had the batches at 0.4 to 1.4 s; 9 of the 10 passed, and the tenth failed only on the tests listed as not fixed here.

The same file's other whole-round tests were split the same way, a few seeds to a test, with the digest or the sums taken in a test of their own: "are main's for bots" and "for the solo stall" (48 rounds each, 5.1 to 5.7 s at load 55) and "today's page against this room" (eight rounds a link, 5.1 to 5.6 s at load 55).

Three more were past 5 s only at load 47 to 56 (24 busy loops, `npm test` and a second Worker's build) and never at 28 to 41; each did several pieces of work in one test:
`games/paper-masks/test/secrecy.test.js` (the two swaps of 8 seats, the spread over many seeds: in 5 of the 10 runs), `games/who-am-i/test/secrecy.test.js` ("never holds the secret ... in any view": twice) and `site/test/release.test.js` ("a build that carries the releases before it", which also builds: 3 runs).
Measured again at load 60 to 78 on main (one run), "carries the release from before the folders at its old addresses" failed at 5.3 s (one build and a comparison of its files), "goes on carrying it one release later" took 15 s (three builds, under an explicit 60 s limit), and the two "two builds of one tree" tests took 12 and 15 s (under explicit 120 s limits).
In Who Am I?'s file the walk over 300 matches took 69 s in one test (explicit 120 s limit) and the two 120-seed comparisons 9 and 11 s (explicit 60 s limits).
Fix, the same as for `room-corks.test.js`: no limit is raised and nothing is retried or skipped, and each check covers what it covered.
Paper Masks: each swap run is a test of its own per seed (3 seeds, 3 seeds and 2 seeds a seat pair), and the 1500 seeds of the spread are dealt 150 to a test, with a last test checking the counts of all of them together.
Who Am I?: "never holds the secret" is a test per seed, and looks for the secret's pieces with one plain `includes` each instead of an `expect` for each (hundreds a view); the walk over 300 matches is a test per seed (the heaviest take about a second on an idle PC) with a last test checking the matches, states, rounds and hints it covered together; the two 120-seed comparisons are 20 seeds to a test (each seed has a random stream of its own, so the work is the same) with a last test checking how many views they compared.
The release test: every build a test looks at is made once with the others when the file is read, not inside the test (a build is 1.4 s on an idle PC and 2 to 5 s under load, and several tests built two or three), so no test builds more than once; the "two builds of one tree" tests are a test to a set of flags, each compared with one plain build made first, and "goes on carrying it one release later" is two tests (what it carries, and that the third release lets go of the first).
The build code was not changed: most of a build is copying files (`copyFile` was 3.2 s of 12 s in a profile of four builds, esbuild 2.3 s), which a test cannot do less of.
Measured at the PC's normal load (25 to 37 with other sessions' work, no busy loops: the owner stopped the artificial load), `npm test` over 5 runs of the final version: the slowest test of the three files was 2.8 s ("3 seats, room mode" of Paper Masks, a test the change left as it was), and the slowest changed one 2.6 s (seed 17 of the 300-match walk, the heaviest seed).
Four of the five runs passed whole; the fifth failed one test of `games/cork-and-bell/test/run.test.js`, which also failed in the run on main under load (8 s) and is not one of these three.
A run of the final version under load 47 to 56 was not made.
A first version of the walk in batches of 15 and then 5 seeds failed at load 40 (6.0 s and 5.2 s for a batch), because the seeds are uneven (0.1 to 1.1 s each on an idle PC), which is why it is a test a seed.

`games/cork-and-bell/test/run.test.js` failed in 2 of the 9 `npm test` runs at load 25 to 42 ("holds only corks the stall took": 5.4 s; "comes to the score the page showed over many seeds": 5.7 s).
Alone and idle each takes 0.4 s (the file 1.3 s), and in the other runs of `npm test` at that load 1.3 to 4.3 s, so each is a loop of independent runs (40 and 60) that only runs long when the CPU is shared.
Fix: the 40 stall runs are 8 tests of 5 seeds (30 and 120 frames a second, four batches each), and the 60 replays are 12 tests of 5, the seeds drawn first in the order the one loop drew them, with a last test checking that some run fired more than a round's corks (the same check as before).
Alone, the slowest test of the file is now 0.08 to 0.13 s over 10 runs.

`lobby/test/public-files.test.js`, "holds none of Who Am I?'s names" (once, 5.5 s), is in them: it searched the served files (7.7 MB, three.js among them) for each of 929 names in turn, 1 to 3 s at load 40.
Fix: one pattern for them all searches each file once, and the names are listed one by one only for a file that holds one (0.5 s at load 40); the same for Paper Masks' deck.

### `test:moves`: "Pat jumps as it arrives: the hook passes under him"

In the side-by-side gate on the graphics card (load about 25, with the other steps' browsers), in 3D: `{"o":"pull","to":3}`.
Pat's page jumps the moment it hears Rob throw, and the room takes a jump against the hook only until `HOOK_LATE_MS` after the tip reached him (`shared/robot.js`, `jumpedOver`): about 330 ms after it took the throw, for the throw to reach Pat's page, the page to jump and the jump to reach the room.
The check took that round trip for granted; on a busy machine it can take longer, and then the room is right to pull him.
This was the one hook check #130 left on the runner's assumptions: the kick that bats the hook away beside it already tried again when the kick came after the verdict.
Fix (`lobby/test/e2e-moves.mjs`): judged on the room's clock, as the bonk and the legs: a ping before Rob's key is the earliest the room can have taken the throw, and a ping sent once Ada's socket hears the room relay Pat's jump is the latest it can have had the jump.
The check is judged only when those prove the jump reached the room by `strikeIn + HOOK_LATE_MS`; otherwise it is set up again (`TRIES`), after which it is not seen (and a check not seen in both looks fails the run, so a page that never jumps still fails).
A jump that Ada's socket hears relayed after the verdict reached the room after it judged the hook, so it is late without a ping (one socket hears the room's words in order).
The miss that follows and its drawn chain are judged only after a jump the room took.

Reproduction: the load alone did not bring it back (13 runs of the unchanged check at load 22 to 70, both looks or 3D alone, up to two at a time beside another agent's gate; the fixed check's clock showed the jump in at most 33 to 166 ms of the 330 over 11 runs).
Holding Pat's jump back 400 ms on its way to the room (the test's own `__late`) gives the gate's three lines exactly (`{"o":"pull","to":3}`, "flies on ... (pull)", "0 frames in the flight"); with the fix the same delay is tried again and not seen, and a 100 ms delay passes as a jump.

### `test:moves`: "Sam's phone draws the chain out while the hook flies on past Pat"

Found while reproducing the above, not one of the three: with only the 3D look (`--looks=3d`), at load 55 to 70, two runs side by side both failed with "119 frames in the flight, 59 with the chain".
The room's miss reached Sam's phone about 2.2 s after the throw, but a phone waits for the room's word only `HOOK_AIM_MS + HOOK_FLIGHT_MS + HOOK_WAIT_MS` (1.23 s) from when it heard the throw, then winds the chain back by itself (`shared/robot.js`, `hookDrawn`); the check judged every frame until the miss.
Fix: both chain checks (the pull and the miss) judge frames only until the phone's own wait is over when the word came after it.
The miss reaching the phone 2.2 s late is the room's alarm, which a starved local Worker fired late; it was not looked into further.

### `test:counters`: the curling stone, as Pat's own phone draws it

In the same gate run, flat look, three checks on Pat's phone: Cy "sliding as a stone" (frames at 329 to 393 ms showed him standing), "come to rest" (frames at 1044 to 1140 ms still sliding), and Bo "knocked over as the stone reaches him" (frames at 393 to 523 ms not tipped yet); the big screen drew all three right.
Those checks timed Pat's phone from his key coming up, as the page times his own charged kick (`move-state.js`, `heardChargedKick`).
But the page keeps that start only while its drawn kick (390 ms) is still on when the room's word comes; heard after that, it draws the kick and all it set going from the word itself.
On a busy machine the word came 400 ms after the key: the page drew the stone from then, about 230 ms later than the check expected, and no page can draw the stone before it has heard of it.
The page is right; the check had one of the page's two rules.
Fix (`lobby/test/e2e-counters.mjs`, `drewDuring` with `ownKick`): the test's listener reads the kick's start from the page itself (`attack.at` of the kicker's piece, once the page has handled the word) and times from there, as the page does (a plain kick: no earlier than `IMPACT_MS` before the word); and frames drawn before the page heard the word are not judged.
Reproduced the same way under load: "3d: Pat's phone draws Bo knocked flying, eyes shut (3 of 4 frames from 250 to 590 ms ... (not at 277ms:1431))", the charged kick into Bo, on the same `ownKick` timing (1 of 8 runs of the unchanged step at load 22 to 70).

After (this and the big scare below): 10 of 10 runs of the fixed `test:counters` passed at load 27 to 54, one after another, beside 10 of 10 of the fixed `test:moves`.

### `test:counters`: "the room keeps him down for a big scare's time"

Found while running the fixed `test:counters` at load 40, not one of the three: not seen, and with `neverSeenAfter: 1` that failed the run.
The scare's whole length was bracketed by pings around Pat's release and around the look at the room, and told from a plain scare only when the brackets were under 500 ms wide; at load 40 they were wider.
Fix: read from one look at the room, with no ping: the room sets the kick's `bumpAt` and the scare's `stunUntil` at one moment (`LobbyCore.bump`), and its view gives `down` and the kick's cooldown `cool` at one other, so the scare's length is `down + BUMP_COOLDOWN_MS - cool` exactly (or `safe + BUMP_COOLDOWN_MS - cool - IMMUNE_MS` once he is up).

## Three more flakes in `test:counters` and `test:paper-masks` (branch `fix/e2e-flakes`)

Each step was run against one local Worker on port 8800, on the graphics card through `gpu-run`, up to three runs side by side.
No busy loops were started for this branch: the load was the PC's own and other sessions' (5 to 56).
Before the owner's word to stop adding load, other sessions' busy loops were running, which gave the first runs their load of 40 to 56.

### Still not fixed: the steal in `test:counters`

Once in eight runs of the unchanged `test:counters` at load 40 to 70, in 3D: "Cy's hook takes Bo off Ada's chain: the later hook takes it ({"o":"miss"}; the room had Cy's hook 209 to 290 ms after Ada's; throw 2)", after a first throw that came too soon and made a tug of war.
Seen once more here, in 9 runs at load 24 to 56, again in 3D (the second party of the run) and on the first throw: "the room had Cy's hook 113 to 228 ms after Ada's; placed at [1192,1412,1572]; the room said hook:0 hook:2 hk:0:pull:1 hk:2:miss".
The check did not fail: the brackets reached into a tug's lags, so it threw again, and the second throw was a steal.
That verdict fits no lag in the brackets by the room's own rules: under about 156 ms they make a tug of war (both hooks say `tug`), from there to about 300 ms a steal.
So the tug of war is not the cause, and it is not the model (`stealsAfter`) either: run on `LobbyCore` itself at the same three places, every lag from 100 to 300 ms with the room waking 0 to 300 ms late for each hook and other messages in between, and 3000 random throws with a tug first, the room never said a pull and a miss.
A bare-socket copy of the throw against the local Worker (25 throws at lags of 60 to 450 ms, no pages) gave only tugs, steals, and one miss at a lag of 315 to 450 ms, all as the rules say.
What the real run has beyond those is the rest of the run's room (Pat's page, the big screen and every section before the steal), and that was not narrowed down.
A temporary log of every hook the room judged (not committed) was kept through 5 more runs at load 5 to 18; the case did not come again.
Changed: the check's line now also says where all four pieces stood and which way each hook was thrown (`thrown 0 from 1192 facing 1, 2 from 1572 facing -1`) and everything the room said since the throw, so the next time it shows what the room did.
The check itself is unchanged: it still judges only when the brackets prove a steal, and throws again otherwise.
No room or game code was changed.

### Fixed: the charged kick into a faded ghost (and into a hardened slime) in `test:counters`

Found while reproducing, not one of the three: in one run at load 40 to 56, flat look, "the kick passes through Ada and Pat is scared off ({"sc":0,"x":248}; the room had the release at most 3281 ms after the earliest it can have had her fade, which lasts 2500; the room said kc:3 fade:0 vote b:3:-1 vote; try 1)", and both pages then failed "draws Pat frozen with fright ... past a scare's freeze".
The kick carries no `c`: it was a plain kick, which goes through a faded ghost as a plain scare.
The room keeps a charge only `CHARGE_HOLD_MS` (2500 ms) and a little (`LobbyCore.charging`); this release reached it more than 3.2 s after the press, so the room was right.
The check required a charged kick whenever the kick went through Ada, and judged only the release against the fade, not against the charge.
The bounce off Cy's harden just before it has the same shape: its release is timed from the harden, which comes late in the charge.
Fix (`lobby/test/e2e-counters.mjs`): a ping on Ada's socket before Pat's key goes down is the earliest the room can have had the press; each of the two is judged only when the release surely reached the room within `CHARGE_HOLD_MS` of it as well as inside the fade or the harden, and a kick that went through or bounced uncharged is set up again (`TRIES`), as a late release already was.
The first charged kick (`chargeKick(650)`, at the top of the file) was left as it is: it is released 650 ms after the room's word of the charge, and was never seen to fail.

### Not reproduced: the walking speeds in `test:counters`

The failure in the pre-deploy gate at load near 33 was not kept, so it was looked for in every run here.
No line of the speeds section failed in any of 19 whole runs (18 in both looks and one in 3D alone, 37 parties) at load 5 to 56: "draws each walking at its own speed", "the ghost floats on", "the pawn stops where it is" and "draws the ghost come to rest" all passed.
Nothing was changed there blind.

Found on 2026-12-08, from a failure on GitHub's runners (run 48151989398, the 3D look drawn in software): "the screen draws each walking at its own speed (pawn 568 of 473, slime 413 of 344, ghost 491 of 409)", all three 20% fast alike, their shares of each other right.
The cause was in the page, not the test.
Another player's piece closes on where it should be by `1 - exp(-dt * 14)` a frame, and `dt` is the page's frame step, capped at 0.1 s (`main.js`).
On a page drawing fewer than ten frames a second that closes only three quarters of the gap a frame, so a walking piece trails a third of a frame behind: 160 ms of walk with frames half a second apart.
When the frames then come quicker, the piece catches up, and over the 0.9 s the test measures that reads as 20% fast (frames 500 ms apart, then 100 ms: 1.20 in a calculation of the same steps).
Fix (`lobby/public/move-state.js`, `easeToward`, used by both looks): the piece closes by the time really gone since its own last frame.
The same frame gaps then read within 6% of the speed, and a slow page draws a piece no further behind than a quick one does.
`lobby/test/ease-toward.test.js` holds it; the check in `test:counters` and its limits are unchanged.

### Not reproduced: the 10 s wait in match 2 of `test:paper-masks`

The gate's failure text was not kept.
Five runs of the three matches side by side, at load 5 to 40 (three beside two `test:counters` runs), all passed.
Match 2 has five waits of 10 s (`:555`, `:689`, `:691`, `:708`, `:747`); without the failing line it is not known which one timed out, so nothing was changed.

### After

`test:counters`: 5 of 5 runs passed at load 5 to 18 with the fixes (two side by side, beside two `test:paper-masks` runs); 2 more were cut short by a reload of the local Worker and are not counted.
`test:paper-masks`: 5 of 5 passed at load 5 to 40.
The fixed charge checks were not exercised by a slow release in those runs: at that load every release came well inside the charge.

## Three gate failures before the 2026-12-07 deploy (branch `fix/feel-flat-frames`)

Each failed once in a pre-deploy gate run (`TEST_GPU=1`, the steps side by side, the CPU up to 81% busy), the page was right each time, and each check is fixed so that it judges what the page drew against the game's own rule.

### `test:feel`: "the one hit is squashed, thrown through the air and tips right over"

It failed with "2 flat on the floor" where the check wanted 3 frames: the page drew in software, and on a busy CPU it drew fewer frames in the 110 ms the piece lies down.
A frame count is the page's frame rate, not the fall.
Fix (`lobby/test/e2e-feel.mjs`): each phase (squashed, in the air, flat) must be seen, and the frames just before and just after it, which bracket it, must be at least as far apart as `knockPose` holds that pose (a piece's drawn height is its lift, `bump-draw.js`).
A slow page only widens the bracket; a phase the page never draws still fails, and at a normal frame rate so does one cut short.
After: "5 frames squashed in 180 ms around them, of 116 ms; 7 frames in the air in 235 ms around them, of 194 ms; 3 frames flat on the floor in 259 ms around them, of 173 ms".

### `test:who-am-i`: "Ann's storage holds King Kong, not a name of its own revealed to it"

Ann's history held her own revealed name, Donkey Kong, as it should.
The secrecy check looks for a name by its whole name and its aliases, and King Kong's alias "Kong" is a word of Donkey Kong; it fails only in a run whose deal gives out both.
Fix (`games/who-am-i/test/e2e-who-am-i.mjs`): the storage and page checks take a phone's own revealed names out of the text before looking for any other name (on the page, not one it must not show now).

### `test:counters`: "flat: Pat is drawn dashing"

Pat's phone drew one frame in the window, 6 ms after his key came up, 1 unit along a dash of 128.
The dash eases in and out over the wind-up (`attackPose`, `smooth(u)`), so that frame was right; the window (5 to 100 ms) took in both ends, where no frame can be clear of them.
Fix (`lobby/test/e2e-counters.mjs`): only frames from 15% to 85% of the wind-up are judged, where the rule has him at least 6% of the way from either end.

After all three: the whole gate passed (`TEST_GPU=1`, 823 s).

### `test:who-am-i`: "final, big screen 1280x720: the big screen does not scroll and cuts nothing off (1077 in 720)"

The next deploy's gate failed here; the still taken a moment later showed the screen as it should be, and 6 runs of the step alone passed.
1077 is the 1920x1080 layout: the step measured the big screen at 1920x1080, set 1280x720, waited a fixed 350 ms and measured again.
The big screen sets its own height in the frame after a resize (`who-am-i.js`, `fit`), and with the gate's steps side by side that frame came later than 350 ms.
Fix (`games/who-am-i/test/e2e-who-am-i.mjs`, `resize`): every change of size waits until the page reports the new size and two frames have passed, so the page has laid itself out before anything is measured (all seven places that set a size and then slept).
The check's message now also names what reaches below the screen, anywhere on the page, when the page is taller.

### `test:lobby`: "a phone whose hello lands after 300 silent sockets ... is still seated" (#148)

A gate run failed it with the phone not seated.
The phone has `HELLO_MS` from its opening to say hello, and the room closes it as `hello_late` after that (`hello-logic.js`, unit-tested).
The check opened the phone, then 300 silent sockets, then waited for the room to let all but 128 of them go before the phone said hello; in the gate, with its steps side by side, that took longer than `HELLO_MS`, and the room was right to close the phone.
Fix (`lobby/test/e2e-lobby.mjs`): a phone the room closed as late was never put to the test, so the whole scenario is set up again (up to three times); a phone closed for any other reason, or not seated, still fails, and the message says which part failed.

## A batch of gate flakes (branch `test/flake-batch`)

The gate was run whole, again and again, at the PC's normal load (no busy loops), and every failure was collected and fixed at its cause in one pull request.
Each run's full output was kept.

### `test:counters`: the steal, "the room said ... hk:2:miss" (a room bug)

The rare failure of the steal check ("Still not fixed: the steal" above) was the room's own.
The room judges a hook when it wakes, `HOOK_LATE_MS` after the tip reached the first piece, or later when it wakes late.
What a hook can catch (`LobbyCore.hookTargets`) left out a piece still safe from another robot's pull once more than `PULL_MS + HOOK_LIFE_MS` (692 ms) had passed since that pull began, measured to when the room woke, not to when the tip flew.
So a room that woke late for Cy's hook found Bo safe, his pull long begun, and not among what the hook could catch: no piece in its way, a miss.
In the gate's own output a verdict due about 240 ms after the throw came 890 ms after it (run 1 of this batch), so the room does wake that late beside the other steps.
Run on `LobbyCore` with the check's own places (Ada 1192, Bo 1412, Cy 1572), Cy's hook 160 to 290 ms after Ada's: a steal for every wake up to 600 ms after Ada's pull, a miss for every wake from 700 ms.
The model checked before (`stealsAfter`, the bare-socket throws) never woke the room late, which is why it never showed.
Fix (`lobby/server/lobby-core.js`, `hookTargets`): a pull counts while it overlaps the tip's flight (it ends after the tip begins to fly, and began before the tip's reach ends), judged by the hook's own times, never by when the room woke.
A unit test (`lobby/test/hook-counters.test.js`, "is a steal however late the room wakes") judges the later hook 0 to 1400 ms after the first pull; it fails on the old rule with `{ o: "miss" }` from 700 ms.

### `test:moves`: "Sam's phone draws Pat pulled across the floor ... off the room's path"

Run 1 of this batch, 3D, the first hook of the look: "0ms:811 (due 899; fright pull begun -85 ms after it heard the verdict, from 899)".
The check times the slide from when the test's listener on the page's socket heard the verdict.
That listener runs after the page's own (`party-client.js`, `onmessage`, set first), so after the page has handled the word and started the slide on its own clock; in this run the page's handling took 85 ms, and every frame of the slide looked early by that much.
The page drew the slide right from its own start.
Fix (`lobby/test/e2e-moves.mjs`): the slide is timed from the page's own start of it (the pull fright's `at`) when that lies between the message event's own time (`e.timeStamp`, before any listener ran) and the listener's stamp, the only moments it can be; a busy page only widens that bracket.
A start outside it is timed from the stamp as before, and fails.

### `npm test`: "two builds of one tree ... the local ones" timed out on a hosted runner

On a GitHub-hosted runner the test ran 10.7 s against vitest's 5 s.
#144 made the plain build once at collection, but each of these tests still built the tree once more inside the test with its own flags, and a build is over a second on an idle PC and far more on a small runner.
Fix (`site/test/release.test.js`): every build of the group (the plain one, the local and production flags, and each flag alone) is made once at collection, and the tests only compare their release ids; the command line's complaint about a set of flags is kept with its build and checked in its test.
No limit was raised.

### `test:home`: "an upright phone: the hero comes in part by part (0 parts, done at 6570 ms)"

Run 6 of this batch, the step started after waiting over a minute for a card token, beside the other steps.
The hero's parts came in, but the page drew no frame for longer than they take (done at 6.6 s, against about 1.4 s in a run alone).
The recorder put in the page (`recordEntrances`) counted a part at its `animationstart` only when that animation was still among the element's live ones and not endless, to leave out the endless shine.
A page that draws no frame for longer than an entrance dispatches its start and its end together, and an entrance that has finished, filled `backwards`, is no longer among its live animations: every part was left out.
The page was right.
Fix (`site/test/e2e-home.mjs`): whether an animation is endless is read from the element's own style (`animation-name` and `animation-iteration-count`), which does not change when the animation ends.
Run alone twice after: 7 parts on the phone, the laptop and with reduced motion, as before.

### `test:counters`: "flat: Pat's phone draws the pawn jumping highest (0 against the slime's 0)"

Run 7 of this batch; on the big screen the same check was not seen ("no frame fell inside it": under 3 frames in its whole 2.7 s watch).
The pages were short of frames at that moment, and a jump lasts 520 ms (`JUMP_MS`): a page drawing a frame every second or so can draw the whole jump between two frames.
The check took the highest frame of the whole watch against the lowest, so a jump drawn between frames read as no jump, and failed.
Fix (`lobby/test/e2e-counters.mjs`): each page's height of each jump is read only from frames it drew near the top of that jump, from 35% to 65% of it (at least 91% of the top) by the page's own start of it (`jumpAt`, now read from the piece), against the frames where it stands.
A jump with no frame near its top on a page is jumped again (up to three times), then not seen; a page that drew frames after it heard the jump and never began it fails, and so does a room that did not pass the jumps on.
Run alone twice after, both looks: every page had 18 to 20 frames near each top, and drew 136 against 110 in the flat look.

### Not seen in this batch

The walking speeds in `test:counters` and the 10 s wait in match 2 of `test:paper-masks` (both under "Not reproduced" above) did not fail in any run of this batch, and nothing was changed for them.
In every whole run that reached them, each page drew each walk within 1% of its speed.

### A failure that was the method's own: a Worker rebuilt in the middle of a run

One single-step run of `test:moves` (3D) failed its last section: Pat's view never stood in, Rob's hook and legs never reached the room.
`wrangler dev` watches the whole working tree, and a test file was edited while the step ran: the local Worker rebuilt ("... changed, restarting build"), its build had another release id, and every page reloaded itself in the middle of the section.
Nothing in the game or the check was wrong; no file may change in the tree while a step's local Worker serves it.
The check's messages there now say what the room answered to the change of room, what Pat's page showed and which of the next view's files were held back, so that a real failure there says which it was.

### After

Whole gate runs at the PC's normal load (load average 0.4 to 6.1), one after another: run 1 failed the pull in `test:moves`, runs 2 to 5 passed with the fixes as they came in, run 6 failed the hero in `test:home` and run 7 the jump in `test:counters` (all three fixed above).
Then three whole runs in a row on the final commit, reported in its pull request.
`test:moves` was run alone in 3D five times against one local Worker: four passed, with the pull timed from the page's own start (1 ms before the stamp when the page was not busy), and one is the method's failure above.
The steal's fix is proven by its unit test and the model; the gate's runs of the steal check all passed (it is rare), and the room's late verdicts were seen in them.

## Cork & Bell's battle is left to a gate run by hand (2026-12-08)

On GitHub's hosted runners `test:cork` stopped with "Frame was detached" in about one run in three.
The runner has no graphics card, so the three pages of the 3D battle draw in software at about 0.1 frames a second.
A page answers a question only between its frames: the slowest page took 76 s of the 90-second round to answer the count of its frames.
The run's later questions then came after the room had ended the round and rightly taken the game away.
Nothing was wrong in the room or the game, and the same test passes on the card, where the pages keep up.
A first change started Ada's clicks beside the frame count (pull request #151, closed); the clicks then came in time, and the checks after them still ran past the round.
The step is now marked `local` in `.github/scripts/predeploy-steps.mjs`: the GitHub workflow leaves it out.
A deploy that trusts a green GitHub run does not run it either (the owner's decision: the machine deploying may have no graphics card); the full gate, `npm run gate`, still does, and is run by hand after a change to the battle.
No limit was raised and no check was removed.
