<p align="center">
  <img src="public/icons/icon-192.png" width="128" height="128" alt="Capsule Reloaded">
</p>

<h1 align="center">Capsule Reloaded</h1>

<p align="center">
  <b>The 2008 capsule-dropping puzzle game Capsule SE, rebuilt for the browser and the TV.</b><br>
  Line up four of a colour and get rid of the bugs, alone or two on one screen.<br>
  Rebuilt from the original frame for frame, with its bugs fixed. Nothing to install.
</p>

<p align="center">
  <a href="https://capsule-reloaded.github.io/"><b>▶&nbsp;Play now</b></a>
  &nbsp;·&nbsp;
  <a href="#ways-to-play">Ways to play</a>
  &nbsp;·&nbsp;
  <a href="#play-on-a-tv">Play on a TV</a>
  &nbsp;·&nbsp;
  <a href="#how-to-play">How to play</a>
  &nbsp;·&nbsp;
  <a href="docs/DIFFERENCES.md">Differences from the original</a>
  &nbsp;·&nbsp;
  <a href="docs/ROADMAP.md">Roadmap</a>
</p>

<p align="center">
  <a href="https://github.com/capsule-reloaded/capsule-reloaded/actions/workflows/pages.yml"><img src="https://github.com/capsule-reloaded/capsule-reloaded/actions/workflows/pages.yml/badge.svg" alt="Build and deploy"></a>
</p>

<p align="center">
  <img src="docs/img/play.webp" width="800" alt="A capsule falls into a field of red, yellow and blue bugs; a line of four disappears">
</p>

---

Capsule Reloaded is a remake of **Capsule SE 2.0** (Jani Immonen, 1998-2008), a Windows game that no longer looks
right on today's Windows. It runs in any modern browser, on a computer, a phone or a tablet, and on Android TV.
The game was not rewritten from memory: it was rebuilt from a written specification of the original, and every
frame the remake draws was compared with the frame the original draws for the same key presses. 248,788 frames
were checked that way and all of them are identical ([how](docs/VERIFICATION.md)). On top of that exact copy,
Capsule Reloaded corrects the original's mistakes that a player can notice, each one a switch that can be
turned back: add `?2008` to the game's address to play it the 2008 way (the original's fall, controls and
scoring), with its bugs fixed.

## Features

- **The whole game.** 25 levels, NORMAL and TIME CHALLENGE, two players side by side with rounds and teasing
  capsules, the special capsules (Flasher and Bomber), best scores and best times, the interlude after level 20
  and the ending.
- **The original, with its bugs fixed.** The same pictures, sounds, music, menus, timings, rules and random
  numbers, in seven languages (English, Finnish, Swedish, German, French, Spanish, Italian). What was wrong is
  corrected: capsule parts fall smoothly, the tick stops under the panels, the time-challenge
  clock is exact, two players who finish together draw the round, the machine translations of 2008 are proper
  Spanish and Italian, texts are centred and letters whole, and more. Every change is listed in
  [Differences from the original](docs/DIFFERENCES.md) with the switch that undoes it.
- **A few additions.** A music volume slider (SETTINGS, SOUNDS), the browser's language from the first start,
  and the mouse in the menus.
- **It looks right again.** Windows 8 and later draw the original with a black box around every bug, capsule
  and letter. Capsule Reloaded shows the game as it was drawn in 2008
  ([before and after](docs/DIFFERENCES.md#1-what-is-different-because-of-the-platform)).
- **Free and complete.** The original was shareware; Capsule Reloaded is the full game, levels 21 to 25 and
  the ending included.
- **Keyboard, mouse, gamepads, touch, TV remote.** Two key sets as in the original, with the default keys of
  Boom Buds (change them in SETTINGS, CONTROLS), the mouse in the menus, one gamepad per player, on-screen
  buttons on phones and tablets.
- **Your scores stay.** Settings, best scores and best times are kept in the browser, in the original's own
  file format: a `Settings.dat` of the Windows game is read as it is.
- **The same on every screen, and smooth.** Sixty frames a second everywhere, as the original on a 60 Hz screen,
  so speeds and timings never depend on the screen; a faster screen (a 165 Hz laptop) shows the moving things
  between frames at every refresh. The falling capsule is shown at its exact place, to a fraction of the game's
  pixels, so it falls and slides evenly on any screen, a 60 Hz television included. A frame takes under half a
  millisecond on a laptop.

<p align="center">
  <img src="docs/img/menu.png" width="32%" alt="The main menu">
  <img src="docs/img/two-players.png" width="32%" alt="Two players side by side">
  <img src="docs/img/level-14.png" width="32%" alt="Level 14, one player">
</p>

## Ways to play

| | Where | How to start | Controls |
|---|---|---|---|
| 💻 | **Computer**<br>Windows, macOS, Linux, ChromeOS | Open **[capsule-reloaded.github.io](https://capsule-reloaded.github.io/)** in Chrome, Edge, Firefox or Safari | Keyboard (two players), mouse in the menus, USB or Bluetooth gamepads (one each) |
| 📱 | **Phone or tablet**<br>Android, iPhone, iPad | Open the same address and hold the device sideways. *Add to Home screen* gives it an icon and the full screen | On-screen buttons, Bluetooth gamepads or keyboard |
| 📺 | **TV**<br>Android TV, Google TV | The Capsule Reloaded app, in a free beta on Google Play: [three steps](#play-on-a-tv) | TV remote (one player), Bluetooth gamepads (one each), keyboard |
| 🏠 | **Your own computer, offline** | [`Launch.bat` or `npm start`](#run-it-on-your-computer): the phones, tablets and computers of your network play from it, even without internet | All of the above |

The website updates itself: a game opened again after a release runs the new version.

## Play on a TV

Capsule Reloaded for **Android TV and Google TV** (Google TV Streamer, Chromecast with Google TV, TVs with
Google TV built in) is in a free beta on Google Play: the same game, full screen, with the TV remote or
Bluetooth gamepads. A Bluetooth or USB keyboard works as on a computer.

1. **Join the tester group.** On a phone or a computer, signed in with the Google account of your TV, open
   the [tester group](https://groups.google.com/g/erwin-mayer-labs-beta/about) and choose **Join group**.
2. **Become a tester.** With the same account, open
   [play.google.com/apps/testing/com.github.capsulereloaded](https://play.google.com/apps/testing/com.github.capsulereloaded)
   and choose **Become a tester**.
3. **Install it.** Find Capsule Reloaded in Google Play on your TV, or follow the download link of the testing
   page and pick your TV as the device.

No developer options, no sideloading. Google can take a few hours to let a new tester in, and the beta opens
once Google has approved its first release (submitted in December 2026). Google Play only accepts testers it
knows, which is why there are two steps; to invite someone, send the group's page: it links every app of the
beta. [Report a problem](https://github.com/capsule-reloaded/capsule-reloaded/issues).

| On the TV | Move | Drop faster | Turn | Pause, back |
|---|---|---|---|---|
| Gamepad | d-pad or left stick | down | A / B | Start |
| TV remote | ◀ ▶ | ▼ | OK | Back |
| Keyboard | <kbd>←</kbd> <kbd>→</kbd> | <kbd>↓</kbd> | <kbd>,</kbd> / <kbd>.</kbd> | <kbd>Esc</kbd> |

A remote and one gamepad are enough for two players: in a two-player game the gamepad is PLAYER 1 (the left
field) and the remote PLAYER 2 (the right field). With two gamepads, each has a field and the remote works the
menus. Typing a name for the best-score tables needs a keyboard (USB or Bluetooth) for now; without one the
entry is "NAMELESS". Developers can build and install the app themselves: [android/README.md](android/README.md).

## Run it on your computer

### Windows

1. Install [Node.js](https://nodejs.org) 22.18 or newer (the LTS version is fine).
2. Get this repository: [download the ZIP](https://github.com/capsule-reloaded/capsule-reloaded/archive/refs/heads/main.zip)
   and unzip it, or `git clone https://github.com/capsule-reloaded/capsule-reloaded.git`.
3. Double-click **`Launch.bat`**.

The first launch installs what the game needs and builds it, which takes a minute or two. Later launches start
in seconds. Your browser opens on `http://localhost:8080`; keep the window open while you play and close it to
stop.

### macOS, Linux, or any terminal

```sh
npm install
npm start
```

### Play with other devices on your network

The launcher also prints your computer's address on the network, for example `http://192.168.1.20:8080`.
Phones, tablets and other computers can open it to play, even without internet.

| Command | What it does |
|---|---|
| `Launch.bat` or `npm start` | Builds when something changed, serves the game on port 8080, opens the browser |
| `Launch.bat dev` or `npm start -- --dev` | Development server with live reload, on port 5173 |
| `npm start -- --port 9000` | Uses another port |
| `npm start -- --no-open` | Does not open a browser |
| `npm start -- --rebuild` | Builds again even if nothing changed |

## How to play

Bugs of three colours sit in the field and two-coloured capsules fall. Line up four or more parts of one
colour, across or down, and they disappear: capsule parts and bugs count alike. Clear every bug to finish the
level.

| Controls | Move | Drop faster | Turn anticlockwise | Turn clockwise |
|---|---|---|---|---|
| Keyboard, one player (and the right field with two) | <kbd>←</kbd> <kbd>→</kbd> | <kbd>↓</kbd> | <kbd>,</kbd> | <kbd>.</kbd> |
| Keyboard, left field with two players | <kbd>S</kbd> <kbd>F</kbd> | <kbd>D</kbd> | <kbd>A</kbd> | <kbd>Q</kbd> |
| Gamepad | d-pad or left stick | down | A (or X, LB) | B (or Y, RB) |
| TV remote | ◀ ▶ | ▼ | OK | |
| Touch screen | ◀ ▶ | ▼ | ↺ | ↻ |

These are the controls of [Boom Buds](https://boom-buds.github.io/), and the keys are places on the keyboard:
on an AZERTY or QWERTZ keyboard they are the keys in the same places, and SETTINGS, CONTROLS names them as
that keyboard prints them (and changes them).

In the menus <kbd>↑</kbd> <kbd>↓</kbd> choose, <kbd>Enter</kbd> accepts, <kbd>Esc</kbd> goes back and
<kbd>←</kbd> <kbd>→</kbd> move a slider. The mouse works there too: point at an item and click it, click the
lines at the bottom of a panel, drag a slider or turn the wheel; the right button goes back. In a game
<kbd>Esc</kbd> (Start on a gamepad) pauses.

- **Special capsules.** Removing three or more bugs with one capsule earns one. Set the **Flasher** on a
  capsule part and every part of that colour disappears. Fly the **Bomber** over a bug and press a turn key to
  drop its bomb.
- **Speed.** If no bug has gone for a while, the capsules fall faster. The time left before that is shown at
  the bottom right.
- **TIME CHALLENGE** is the same game against the clock: the best time of each level is kept.
- **Two players** each have a field, and play rounds: the first to clear the bugs wins the round, and so does
  the one whose opponent's field fills up; two fields that end within a tenth of a second of each other can
  draw the round, which is then played again. Removing three or more bugs with one capsule sends teasing
  capsules to the other field. Each player can start at a different level, which makes a fair match between a
  parent and a child.
- With two gamepads, the first plays the left field (PLAYER 1) and the second the right one (PLAYER 2).
- <kbd>F12</kbd> shows the frame rate. <kbd>Alt</kbd>+<kbd>Enter</kbd> or a double click outside the menus'
  panels switches to full screen.

## Development

You need Node.js 22.18 or newer; the tools run TypeScript directly.

```sh
npm install
npm run dev         # http://localhost:5173 with live reload
npm run typecheck
npm test            # unit tests, replays of the original's recordings, the corrections
npm run e2e         # browser tests (Playwright with Chrome): the page, its inputs, a played game
npm run build       # production build in dist/
```

### How it is checked against the original

```sh
node tools/dev/replay.ts game-play-a          # one recording of the original, compared frame by frame
node tools/dev/replay.ts game-play-a --full   # the same from its first frame (intro and menus included)
```

The recordings were made by running the unmodified original off screen with a virtual clock, a fixed random
seed and the key presses of a script (`tools/ref/scripts`), and storing a fingerprint of every frame
(`ref/*/meta.json`). The replay tool plays the same script on the remake, with every correction of
[`src/game/fixes.ts`](src/game/fixes.ts) switched off, and compares; `npm test` does the same for most of them,
without the original. Each correction has tests of its own (`tests/fixes-*.test.ts`). Details:
[docs/VERIFICATION.md](docs/VERIFICATION.md).

Comments in the code cite the specification of the original by short tags (`spec: board 7.3`).

<details>
<summary><b>More tools</b></summary>
<br>

| Command | What it does |
|---|---|
| `node tools/dev/replay.ts <script> --full` | Plays a script from its first frame and compares every frame with the recording |
| `node tools/dev/shots.ts <script> 500,1200` | Writes frames of a script as pictures (the ones of this page were made that way) |
| `node tools/dev/perf.ts` | Time to make a frame, in the menus, in a game and in the ending |
| `node tools/dev/motion.ts` | How evenly the falling capsule slides, falls and drops on screens of 60 to 240 Hz: the original on such a screen, the page before and now |
| `node tools/make-app-icons.ts` | The icons, from `tools/brand/app-icon.svg` |
| `node --test android/tests/tv-adapter.cjs` | The TV app's controller adapter |

</details>

### Game data

The pictures, sounds and language files in `public/data` are taken from an installed copy of the original
(needs Python with Pillow); the texts of the shareware's trial screens are left out:

```sh
py -3 tools/extract.py --src "C:/path/to/Capsule SE"
```

### Releases

Every push to `main` runs the type check and the tests (the original's recordings included), builds the game
and publishes it at [capsule-reloaded.github.io](https://capsule-reloaded.github.io/) ([workflow](.github/workflows/pages.yml)):
the build is pushed to the [`capsule-reloaded.github.io`](https://github.com/capsule-reloaded/capsule-reloaded.github.io)
repository, which GitHub Pages serves at the root of the organization's address. That push uses the
`WEBSITE_DEPLOY_TOKEN` secret, a fine-grained token that can write to that repository only (no expiration). A running game compares its build
with the `version.json` of the site, so players get a new release the next time they open the game.

### Project layout

| Path | Contents |
|---|---|
| [`src/engine`](src/engine) | The original's engine as the game uses it: surfaces with its exact pixel arithmetic, sprites, bitmap font, particles, the C runtime's random numbers, the sound model, IMA ADPCM decoding |
| [`src/game`](src/game) | The game: application and state machine, settings file, languages, menus (`menu/`), playing field and game state (`play/`), intro and scenes (`scenes/`). No browser code: it runs the same in Node and in a page |
| [`src/platform`](src/platform) | The page around the game: display, keyboard, gamepads, touch, sound output, storage |
| [`server`](server) | Local server for `npm start` |
| [`tools/ref`](tools/ref) | The key presses of every recording (`scripts`) and the `Settings.dat` files they start from (`settings`) |
| [`tools/dev`](tools/dev), [`tools/lib`](tools/lib) | Replay and comparison, pictures, script generators |
| [`ref`](ref) | Fingerprints of the original's frames for every script |
| [`android`](android) | The Android TV app: WebView host, TV controllers, build and Play publishing scripts |
| [`docs`](docs) | Differences from the original, verification, roadmap |

## Documentation

- [Differences from the original](docs/DIFFERENCES.md): every deliberate change, and the original's oddities
  that were kept
- [Verification](docs/VERIFICATION.md): what was compared with the original, how, and where the checks stop
- [Roadmap](docs/ROADMAP.md): the first release, modern menus, network play, up to four players on one screen

## Credits

**Original game:** Capsule SE by Jani Immonen, 1998-2008.

**This remake:** Erwin Mayer, with Claude (Anthropic).

Capsule Reloaded is a fan project. It is not affiliated with or endorsed by Jani Immonen. Capsule SE and its pictures,
sounds and music belong to their owner. Capsule Reloaded is intended for people who own a copy of the
original game, so that they can keep playing it on today's computers, phones and TVs.
