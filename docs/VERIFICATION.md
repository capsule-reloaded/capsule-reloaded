# How Capsule Reloaded was checked against the original

The claim is strong: with its corrections switched off, every frame Capsule Reloaded draws is the frame the
original draws, for the same key presses. This document says what that was checked on, how, and where the
checks stop.

The corrections of the original's mistakes and the additions ([DIFFERENCES.md](DIFFERENCES.md), sections 2
and 3) are switches in `src/game/fixes.ts`. Every comparison with the original below runs with all of them off
(`?fixes=none` in the page's address; the 2008 mode, `?2008`, has most of them on). A switch changes the
game only while it is on, and each one has tests of its own (see the last section).

## The method in one paragraph

The original Capsule SE (2008) is run, unmodified, under a rig that makes it reproducible: hidden
off-screen, on a virtual clock (every frame lasts exactly 1/60 s of game time), with a fixed random seed and
keys given by a script. It runs as the full game, which is what Capsule Reloaded is. The rig
records a fingerprint (MD5) of every frame's 800 x 600 picture, the number of random numbers drawn so far at
every frame, and every sound started or stopped. The remake's game core, which draws its picture in software
with the original's integer arithmetic, is played with the same script and must give the same fingerprints,
random-number counts and sound events. The scripts and the recordings' fingerprints are in the repository
(`tools/ref/scripts`, `ref/*/meta.json`).

## Reference material

* **74 scripts with a recording to compare with** (`tools/ref/scripts`): the intro; every menu screen in
  every language, with sliders at both ends, key capture, name entry, first and later runs; level set-up for
  all 25 levels; the falling capsule (gravity at every speed, both rotations with every kick, slides,
  locking, and a capsule that sinks through a part, oddity 2); lines, chains, falling parts, particles,
  scoring, countdown; Bomber, Flasher and teasing capsules; every dialog; pause; time challenge; two players
  with rounds, ties and winner; the interlude and the ending; and long games with hundreds of random key
  presses (up to 14,000 frames each).

## Result

Every script, played from the first frame (through the intro, the menus, the game, and back), every correction
off:

| | |
|---|---|
| scripts | 74 |
| frames compared | 248,788 |
| frames identical to the original | **248,788** |
| frames different | **0** |
| scripts whose random-number count leaves step with the original's | 0 |
| sound starts and stops that differ | 3 in each of two scripts (when the sound is switched off in the volume screen, the remake tells its sound output to silence the voices it releases; the original just releases them) |

(`node tools/dev/replay.ts <all scripts> --full`, 24 November 2026, with every correction of sections 2 and 3
of DIFFERENCES written.) Also compared and equal: the game's
hand-over values at the end of every game (score or time, level, what comes next), and the files the game
writes (`Settings.dat` after a name entry and at exit, `lang.cfg`), byte for byte.

The same comparison in a browser: the page's own code path (its PNG reader, its sound decoding, the game core
compiled for the browser) plays four of the scripts inside Chrome and gives the original's fingerprints for
every frame; and a screenshot of the page at its natural size equals the game's picture pixel for pixel
(`tests/e2e/page.spec.ts`).

## How far the recordings can be trusted

* **The original is reproducible under the rig**: the same script gives the same frames (six runs of one
  script, identical).
* **Not always.** One run in several hundred came out different (a few hundred frames, then identical again),
  without any error. Cause unknown. So every recording is made twice and kept only when both runs agree; when
  they do not, further runs decide and the incident is logged. All 74 recordings are confirmed that way:
  73 were made again on 23 November 2026, with the original running as the full game, the 74th on
  24 November, and no two runs disagreed.
* **The original can crash with two players.** The code that makes one of the three big bugs beside a
  one-player field laugh still runs in a two-player game, on memory that was never set up. Under the rig, four
  of five runs of an earlier long two-player script ended with an access violation at the same frame. The
  scripts recorded now did not run into it; the remake does nothing at that point, as the surviving runs of
  the original do.
* **One buffer or two.** The original shows its frames by flipping between two buffers; the rig and the
  remake have one picture. That is only the same if every frame paints the whole screen. Checked on the
  original by overwriting the buffer with magenta after every frame, in menus, play, pause, two players and a
  scene: the fingerprints do not change.
* **What the rig changes around the original**: the window (hidden), the clock (virtual), the random seed
  (fixed), the keyboard and joysticks (scripted), the sound (silent, on a virtual play clock), the pictures
  (kept in system memory, where colour keys work), and it runs the original as the full game. The frame rate
  is the assumption that matters most: the original advances by the real time of each frame, and everything
  here is measured at exactly 60 frames a second.

## What the comparison cannot reach

The rig cannot produce these in the original, so the remake follows the specification and has tests of its
own for them:

* **Joysticks** (the rig feeds the original a neutral joystick): in play a joystick state gives the same
  frames as the same keys (`tests/game-*.test.ts`); menu navigation by joystick (`tests/menus-joystick.test.ts`).
* **Losing the screen during play** (the pause it causes), the pictures being reloaded (`OnRestore`).
* The one-hour cap of the time-challenge clock; the 11-pixel cap of a sideways step (needs fewer than 30
  frames a second).

## Tests that run without the original

| Command | What |
|---|---|
| `npm test` | 219 tests: the engine against measured facts (random numbers, scaling, font metrics, fades, sound sizes, the settings file), and replays of the scripts against the recordings' fingerprints (all but the four longest, which are left to `replay.ts`; scripts whose first part is a game or a menu tour start at the frame where their own part begins, `CAPSULE_FULL=1` plays them from the first frame); and the corrections and additions, each with its switch on and, where cheap, off (`tests/fixes-play.test.ts`, 37 tests; `tests/fixes-menus.test.ts`, 69, the mouse included; `tests/translations.test.ts`, 8: the corrected texts use the font's letters and fit where they are drawn, in all seven languages) |
| `npm run e2e` | 19 browser tests (Chrome): the page runs at 60 frames a second; four scripts replayed in the page give the original's frames; the screen shows the game's picture pixel for pixel; keys arrive as held state, key message and character; gamepads as the two joysticks, the first gamepad on the left field in a two-player game and the TV remote sharing the first or playing the free field; in menus a gamepad press counts once and is not lost; the on-screen buttons; the game's sounds reach the browser's sound output with the game's volume and rate; a real-time play-through by keyboard from the first menu into a game, pause and resume, a hidden page (no frame runs, the game is paused on return), and back to the menu; the mouse through the menus into a game, its cursor pixel for pixel, hidden in play, after 3 seconds and after a key, and doing nothing in the 2008 mode; the language and the settings kept when the page is opened again, and a German browser starting in German |
| `npm run visual` | the modern menus' visual gate (`tests/e2e/visual-audit.spec.ts`): every screen and state (main menu with and without Play again, the TV's leave question, daily challenge and its results, local game with 1 to 4 players and bots, the controls picker, Controls and a new key set, How to play, Best scores, the name entry, Options, the online finder, a lobby with a bot, results of 1 to 4 players, the demo, the pause menu and its question) at 13 sizes (TVs 1920 x 1080, 1280 x 720 and 960 x 540 with the remote; laptops 1366 x 768, 1536 x 864, 1920 x 1080; phones 844 x 390 and 915 x 412 lying, 412 x 924, 390 x 844 and 360 x 780 upright; tablets 768 x 1024 and 1024 x 768) in English, German, Finnish and French. It fails on anything off the screen or cut by its box, text shortened with an ellipsis or spilling out of its button or card, controls or texts on top of each other, text under 12 pixels (1.5 % of the height on a TV), a control under 40 x 40 pixels on a touch screen, a control the arrows cannot reach or that shows no focus ring, cards side by side (players, the daily numbers, the main menu's tiles, the modes, Options' 2008 cards, key sets) whose shared parts are not level (one card laid out otherwise than its row), and the game's pixel font scaled up. Pictures: `tmp/visual/index.html`. Five of the combinations run with `npm run e2e`; `tests/menu-fonts.test.ts` (in `npm test`) keeps the pixel font out of the menus' code |
| `node --test android/tests/tv-adapter.cjs`, `gradlew test` | the TV app's controller adapter and Java helpers |

## Android TV

On a Google TV emulator (API 36, 1080p), with a virtual TV remote and a virtual gamepad that go through
Android's input stack (`android/tests`):

* `emulator-smoke.cjs`, 8 checks: the packaged page loads, the remote and the gamepad are gamepads of the
  page, Back never closes the app by itself.
* `emulator-game.cjs`, 10 checks: the remote alone goes from the first menu (the main menu, in the TV's
  language) into a one-player game; in play it moves the capsule, the gamepad turns it, Back pauses; the
  pause menu leaves to the menus; the gamepad starts a two-player game, in which the gamepad (PLAYER 1) moves
  the left field's capsule and the remote (PLAYER 2) the right field's; 60 game frames a second; no page
  errors. Last run on 24 November 2026, with every correction and addition (no mouse cursor on the TV).

Not done: a real television, real controllers, and listening to the sound there.

## Snapshots for network play

Network games roll back: each machine saves the game every frame, and when another machine's input arrives
late it goes back to the frame before it and plays the frames again. This only works if a saved game comes back
exactly. `saveState` keeps everything the following frames depend on (every object of the running game, field by
field, the random numbers, the clock, the sounds' state; not the pictures and texts that never change, nor the
picture of the frame, which the next frame draws whole), and `loadState` writes it back into the same objects.

`tests/modern-snapshot.test.ts` plays matches of 1, 2, 3 and 4 players with scripted pads (special and teasing
capsules, pauses, cleared levels, rounds won and drawn, the interlude after level 20, the end of the match, the
picture changing size) and every 37 to 97 frames saves, plays 20 to 40 frames recording a checksum of the game and
the MD5 of every picture, loads, plays the same number of frames with other pads, loads again and plays the first
frames again: every checksum and every picture is the same, more than 200 times over. A save made right after a
load holds exactly what the loaded one held. Two machines given the same seed and inputs stay identical frame for
frame whatever they did before the match (one with its sound off, one that idled longer with the music on), and
rollbacks with muted frames and sound syncing give the same game as playing straight through
(`tests/modern.test.ts`, `tests/modern-party.test.ts`).

Cost on the development laptop (`node tools/dev/snapshot-perf.ts`, medians): a snapshot keeps only what changed
since the last one of the game's own picture (by tiles of 32 x 32 pixels; the fields, drawn whole every frame, not
at all) and saves sprites and particles packed. Two players: 0.28 ms per save, 0.20 ms per load; four players:
0.79 ms and 0.41 ms. A frame played again during a rollback is muted and draws no picture (only what later frames
read: the game's panels, a pause's stars, the places of settled halves), 0.02 to 0.03 ms; a frame shown costs
0.9 ms with two players and 2.5 ms with four. `tests/modern-snapshot.test.ts` checks that such frames change
nothing: a game rolled back every sixth frame has, frame for frame, the checksum and the picture of the same game
played straight (1, 2 and 4 players, a pause included).

## Network play

`tests/net-*.test.ts` check the network layer without a browser. The rollback session converges under
latency, jitter and loss, and refuses inputs it cannot use (ticks outside its ring, values that are not bytes)
(`net-rollback`). Rooms, codes,
refusals, the MQTT codec and Capsule's own topics (`net-room`); the ICE server list and relay checks
(`net-ice`). The LAN server serves its pages with the relay tag and carries the room handshake and the home
network's game list on `/signal`, and nothing a client sends stops it: addresses that are not ones (400),
broken or oversized frames, pages of other sites, too many topics, another socket's room id (`net-lan`). The lobby orders players, levels, rounds, ready states, chat
and the start message, taken from the host only (`net-lobby`). `NetMatch` runs 2, 3 and 4 machines through an in-memory network with
latency, jitter and loss and checks that every machine has the same checksum at every frame once inputs are
confirmed, that frames played again are muted, that a desync is shown on both sides and ends the match, that
pause and "Exit to main menu" end the match on every machine at the same frame, what happens when a device or
the host leaves, when two machines lose the link between them, when a page leaves the game window, and that
pads and control messages are only taken from the machine that may send them (`net-match`). `net-game` does the same with
real `CapsuleApp` instances in Node, the game's data loaded as the replay tests load it.

## Performance

The game makes a frame (rules and software drawing of the 800 x 600 picture) in a fraction of a
millisecond on a laptop (`node tools/dev/perf.ts`, while other jobs were running):

| Script | mean | 99th percentile | longest |
|---|---|---|---|
| a tour of the menus | 0.48 ms | 1.3 ms | 2.4 ms |
| a one-player game | 0.25 ms | 0.7 ms | 4.4 ms |
| a two-player game | 0.36 ms | 0.9 ms | 3.2 ms |
| the ending (5000 stars, 30 bugs, particles) | 0.48 ms | 1.7 ms | 5.5 ms |

That is 1.5 to 3 % of a 60 Hz frame; the page adds one texture upload and the enlargement by the graphics
card. On a screen faster than 60 Hz it also draws a picture between two frames at every refresh (the frame's own
drawing, without the rules), which the tests check changes nothing of the game (`tests/between.test.ts`). A television's processor is several times slower, which leaves a wide margin; it has not been measured
on a real one.

How evenly the capsule moves on screen was measured on the laptop's 165 Hz screen (25 November 2026, the tools
of `tmp/motion/`, local): a capsule falling at 80 pixels a second, then one dropping with the down key, filmed
by the screen's own capture, each picture numbered, at two screen pixels per game pixel. Chrome's own account
of its frames (a trace of the page) showed a picture presented at every refresh, 497 of 497 in 3 seconds of
fall, also in a window of 2287 x 1715 pixels. Picture by picture the capsule went down 0.97 screen pixels each
time (0.93 to 1.03), 0.02 pixels from an even fall on average (the drop: 4.24 pixels a picture, 0.05 from
even); the page of earlier that day (commit 3bfd3a5) went 0, 1 or 2 pixels at a time, 0.77 pixels from even
(the drop: 4 to 6, 0.68). `node tools/dev/motion.ts` models the same for other screens.
