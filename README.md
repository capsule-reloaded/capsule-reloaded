<p align="center">
  <img src="public/icons/icon-192.png" width="128" height="128" alt="Capsule Reloaded">
</p>

<h1 align="center">Capsule Reloaded</h1>

<p align="center">
  <b>The 2008 capsule-dropping puzzle game Capsule SE, rebuilt for the browser and the TV.</b><br>
  Line up four of a colour and get rid of the bugs, alone or up to four on one screen, or online.<br>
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
  <a href="#play-online">Play online</a>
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
turned back, and adds new menus made for the TV, games of up to four players on one screen, and online play.
The 2008 game is still there, its menus included: **2008 mode** in the top right corner of the home screen, with
today's fixes (`?classic`) or exactly as in 2008, only the worst bugs fixed (`?2008`): Options says which, and so
does SETTINGS in the 2008 mode. The game stays in the 2008 mode, even when it is opened again, until **Back to
today** in its top right corner.

## Features

- **The whole game.** 25 levels, NORMAL and TIME CHALLENGE, two players side by side with rounds and teasing
  capsules, the special capsules (Flasher and Bomber), best scores and best times, the interlude after level 20
  and the ending.
- **New menus, made for the TV and the sofa.** The game opens with the original's intro, then menus of its own
  over a live background drawn from the game's pictures: capsules fall and turn, now and then pop, and the bugs
  watch from the bottom of the screen. A bug points at what you choose, as in the original menus. Everything
  works with a TV remote, a gamepad, a keyboard, a mouse or a touch screen, in the game's seven languages. The
  2008 mode, with the original menus, is one choice away (top right of the home screen); there Back to today
  leads back to the new menus.
- **Up to four players on one screen.** Players join by pressing a key of a free keyboard set or holding a
  gamepad button; each has a card with their device and a live test of their buttons. One start level for everyone by default,
  or each their own (a handicap) once "Same level for everyone" is off. Three
  and four players play side by side on a wide picture, with the two-player rules: rounds, draws, and teasing
  capsules sent to each opponent in turn. The line-up is kept: Play again starts the same game in one press,
  and a player whose gamepad is unplugged waits for it.
- **Same bugs and capsules for everyone.** An option of every game of two players or more, in the new menus and
  the original ones: every field gets the same bugs and the same capsules in the same order, so skill decides,
  not luck.
- **Online.** Create a game and share its code, link or QR code; games on the same network show up by
  themselves. Every device can bring several players, up to four in all ([Play online](#play-online)).
- **Bots.** "Add a bot" fills a place with a computer player, Easy, Medium, Hard or Hardest, in local and online
  games (online, the host's device plays them). They play with the same buttons a person has.
- **Daily challenge.** Every day one TIME CHALLENGE level with the same bugs and capsules for everyone in the
  world. Your best time, attempts and days in a row are kept on the device, and Share copies a line to brag with.
- **Pause menu and demo.** In a local game Back opens a pause menu (continue, start again, volumes, controls,
  leave). Left alone on the home screen, the game plays a demo match between bots; any button brings the menus back.
- **Best scores without a keyboard.** A best score or time asks for a name, typed or picked letter by letter
  with the remote or a gamepad, and goes into the game's own tables.
- **The original, with its bugs fixed.** The same pictures, sounds, music, menus, timings, rules and random
  numbers, in seven languages (English, Finnish, Swedish, German, French, Spanish, Italian). What was wrong is
  corrected: capsule parts fall smoothly, the tick stops under the panels, the time-challenge
  clock is exact, two players who finish together draw the round, the machine translations of 2008 are proper
  Spanish and Italian, texts are centred and letters whole, and more. Every change is listed in
  [Differences from the original](docs/DIFFERENCES.md) with the switch that undoes it.
- **A few additions to the original menus.** A music volume slider (SETTINGS, SOUNDS), the browser's language
  from the first start, and the mouse.
- **It looks right again.** Windows 8 and later draw the original with a black box around every bug, capsule
  and letter. Capsule Reloaded shows the game as it was drawn in 2008
  ([before and after](docs/DIFFERENCES.md#1-what-is-different-because-of-the-platform)).
- **Free and complete.** The original was shareware; Capsule Reloaded is the full game, levels 21 to 25 and
  the ending included.
- **Keyboard, mouse, gamepads, touch, TV remote.** Four keyboard sets built in, with the default keys of
  Boom Buds, and more recorded in Controls; gamepads known by their name, one per player; on-screen buttons on
  phones and tablets, for one player or for two who share the screen, a side each; the mouse and touch everywhere
  in the menus. The original menus have two key sets as in
  the original (change them in SETTINGS, CONTROLS).
- **Your scores stay.** Settings, best scores and best times are kept in the browser, in the original's own
  file format: a `Settings.dat` of the Windows game is read as it is. Both menus share them.
- **The same on every screen, and smooth.** Sixty frames a second everywhere, as the original on a 60 Hz screen,
  so speeds and timings never depend on the screen; a faster screen (a 165 Hz laptop) shows the moving things
  between frames at every refresh. The falling capsule is shown at its exact place, to a fraction of the game's
  pixels, so it falls and slides evenly on any screen, a 60 Hz television included. A frame takes under half a
  millisecond on a laptop.

<p align="center">
  <img src="docs/img/modern-home.webp" width="32%" alt="The home screen: Play, Online, Daily challenge, How to play, Controls, Best scores and Options over falling capsules">
  <img src="docs/img/modern-local.webp" width="32%" alt="Setting up a local game: one player and two bots have joined, one place is free">
  <img src="docs/img/four-players.webp" width="32%" alt="Four players side by side; the fourth field is out of the round">
</p>

## Ways to play

| | Where | How to start | Controls |
|---|---|---|---|
| 💻 | **Computer**<br>Windows, macOS, Linux, ChromeOS | Open **[capsule-reloaded.github.io](https://capsule-reloaded.github.io/)** in Chrome, Edge, Firefox or Safari | Keyboard (up to four players), mouse in the menus, USB or Bluetooth gamepads (one each) |
| 📱 | **Phone or tablet**<br>Android, iPhone, iPad | Open the same address and hold the device sideways. *Add to Home screen* gives it an icon and the full screen | On-screen buttons (two players can share a tablet, a side each), Bluetooth gamepads or keyboard |
| 📺 | **TV**<br>Android TV, Google TV | The Capsule Reloaded app, in a free beta on Google Play: [three steps](#play-on-a-tv) | TV remote (one player), Bluetooth gamepads (one each), keyboard |
| 🌐 | **Online**<br>any of the above, together | **Online** on the home screen: [create a game or join one](#play-online) | Each device its own |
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

No developer options, no sideloading. Google can take a few hours to let a new tester in. Google Play only
accepts testers it knows, which is why there are two steps; to invite someone, send the group's page: it links every app of the
beta. [Report a problem](https://github.com/capsule-reloaded/capsule-reloaded/issues).

| On the TV | Move | Drop faster | Turn | Pause, back |
|---|---|---|---|---|
| Gamepad | d-pad or left stick | down | A / B | Start |
| TV remote | ◀ ▶ | ▼ | OK, and ▲ the other way | Back |
| Keyboard | <kbd>←</kbd> <kbd>→</kbd> | <kbd>↓</kbd> | <kbd>,</kbd> / <kbd>.</kbd> | <kbd>Esc</kbd> |

The app opens on the new menus, where each player joins with their own remote, gamepad or keyboard set: a
remote and one gamepad are enough for two players, a remote and three gamepads for four. A best score's name is picked
letter by letter with the remote or a gamepad. Developers can build and install the app themselves:
[android/README.md](android/README.md).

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
Phones, tablets and other computers can open it to play, even without internet, and play together
([Play online](#play-online)).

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
| Keyboard, arrow set | <kbd>←</kbd> <kbd>→</kbd> | <kbd>↓</kbd> | <kbd>,</kbd> | <kbd>.</kbd> |
| Keyboard, left set | <kbd>S</kbd> <kbd>F</kbd> | <kbd>D</kbd> | <kbd>A</kbd> | <kbd>Q</kbd> |
| Keyboard, right set (new menus) | <kbd>J</kbd> <kbd>L</kbd> | <kbd>K</kbd> | <kbd>;</kbd> | <kbd>P</kbd> |
| Keyboard, number pad (new menus) | <kbd>4</kbd> <kbd>6</kbd> | <kbd>5</kbd> | <kbd>0</kbd> | <kbd>Enter</kbd> |
| Gamepad | d-pad or left stick | down | A (or X, LB; LT in the new menus) | B (or Y, RB; RT in the new menus) |
| TV remote | ◀ ▶ | ▼ | OK | ▲ (new menus) |
| Touch screen | ◀ ▶ | ▼ | ↺ | ↻ |

These are the controls of [Boom Buds](https://boom-buds.github.io/), and the keys are places on the keyboard:
on an AZERTY or QWERTZ keyboard they are the keys in the same places, and the menus name them as that keyboard
prints them. **Controls** in the new menus and SETTINGS, CONTROLS in the original menus change them; each
menu keeps its own keys. In the original menus the arrow set plays alone, or the right field with two players,
and the left set the left field.

### The menus

The menus open after the intro (any key or button skips it). **Play** sets up a game on this screen: every
player joins by pressing a key of a free keyboard set (<kbd>,</kbd> or <kbd>.</kbd> for the arrow keys,
<kbd>A</kbd> or <kbd>Q</kbd> for the left set) or by holding a button of their gamepad (OK on the TV remote)
for a moment. Each player's card shows their buttons light up as they press them, with a capsule that moves
and turns as theirs will. One player chooses NORMAL or TIME CHALLENGE and a start level; two to four players
choose the rounds to win and one start level for everyone; with SAME LEVEL FOR EVERYONE off, each player can set
their own on their card (a higher one is a handicap). The fields are in the order the
players joined, left to right. Three and four players play side by side on a wide picture.

| In the menus | Move | Choose | Back | Start a game |
|---|---|---|---|---|
| Keyboard | arrows | <kbd>Enter</kbd> | <kbd>Esc</kbd> | <kbd>Enter</kbd> on Start |
| Gamepad | d-pad or either stick | A | B | Start |
| TV remote | arrows | OK | Back | OK on Start |

A setting with arrows on both sides (a start level, the rounds) changes with <kbd>Enter</kbd> / A, then left
and right. The mouse and touch work everywhere. In a game, <kbd>Esc</kbd> (Start, the remote's Back) opens the
pause panel; EXIT TO MAIN MENU comes back to the menus. **Online** creates a game (a six-letter code, a link and
a QR code to share) or joins one; every device says when it is ready and the host starts. **How to play** has a
small field that plays by itself until you touch your controls. **Controls** draws each gamepad and keyboard set
with what each button does, lit while held, and records new keyboard sets.

The 2008 mode opens the original menus: `?classic` (with today's fixes), or `?2008` (exactly as in 2008). There
<kbd>↑</kbd> <kbd>↓</kbd> choose, <kbd>Enter</kbd> accepts, <kbd>Esc</kbd> goes back and <kbd>←</kbd>
<kbd>→</kbd> move a slider. The mouse works too: point at an item and click it, click the lines at the bottom
of a panel, drag a slider or turn the wheel; the right button goes back. In a game <kbd>Esc</kbd> (Start on a
gamepad) pauses.

### The game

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
- **Three and four players** play the same way: a full field is out of the round while the others play on, the
  first to clear the bugs (or the last one left) wins the round, and teasing capsules go to each opponent in
  turn.
- In the original menus, with two gamepads, the first plays the left field (PLAYER 1) and the second the right
  one (PLAYER 2).
- <kbd>F12</kbd> shows the frame rate. <kbd>Alt</kbd>+<kbd>Enter</kbd> or a double click outside the menus'
  panels switches to full screen.

## Play online

Up to four players can play together on different devices: one computer, phone, tablet or TV each, or
several players on one device and the rest elsewhere.

1. On the home screen choose **Online**, then **Create a game**. The game gets a code of six letters and
   digits, a link and a QR code.
2. The others choose **Online** and type the code, open the link, or scan the QR code. Games on the same home
   network are listed by themselves: pick one to join it.
3. Each device adds its players by pressing a button on their keyboard keys or gamepad, as in a local game.
   The host chooses the rounds to win and the start level, the same for everyone or each player's own. When
   every device says it is ready, the host starts the game. A device without players can stay in the room and watch.

The devices meet through free public message relays, then play over direct connections between them (WebRTC);
nothing of the game goes through a server. Each device runs the whole game from everybody's buttons: your own
buttons act at once on your field, and when another player's press reaches your device a moment later, the game
corrects itself (rollback). The other players' fields are shown from the presses that have arrived, a fraction
of a second late (as late as the slowest connection), so they never jump; nobody can tell when someone else
pressed a key. Each field draws its capsules from random numbers of its own, so a late press of another player
never changes yours. The game does not wait for a slow device: with up to 300 ms between two devices nothing
shows, and at 600 ms it still plays without stopping. GET READY waits until every player has pressed
OK (it shows who it still waits for; computer players are ready at once), and the round starts a third of a
second after the last press, at the same moment everywhere. In the same way the panel after a round closes a
third of a second after the first press, teasing capsules reach their field a third of a second after they are
sent, and a round that a player has won stops the other fields a third of a second later: by then every device
knows, so nobody's own field is ever corrected. The other players' sounds are heard when their fields show what
made them, and on a screen faster than 60 Hz their fields move as smoothly as your own. The pause panel opens for everybody; "Exit to main menu"
in it ends the game for everybody and brings them back to the lobby.

**Without internet** (a LAN party): start the game with `npm start` (or `Launch.bat`) on one computer
([Run it on your computer](#run-it-on-your-computer)) and open the address it prints on the other devices.
They then meet through that computer and find each other's games by themselves. `?relay=local` in the address
does the same with any copy of the game served by that computer; `?relay=public` uses the public relays even
there.

## Development

You need Node.js 22.18 or newer; the tools run TypeScript directly.

```sh
npm install
npm run dev         # http://localhost:5173 with live reload
npm run typecheck
npm test            # unit tests, replays of the original's recordings, the corrections
npm run e2e         # browser tests (Playwright with Chrome): the page, its inputs, a played game
npm run visual      # every menu screen at 13 screen sizes in 4 languages, measured and photographed
npm run build       # production build in dist/
```

The menus are checked by eye and by measure at TV, laptop, tablet and phone sizes, phones held either way
([`tests/e2e/visual-audit.spec.ts`](tests/e2e/visual-audit.spec.ts)): nothing may leave the screen, be cut,
spill out of its button, cover another control, be too small to tap or to read from a sofa, be out of reach
of a remote's arrows, or stand out of line with the cards beside it. `npm run e2e` runs it at five sizes, `npm run visual` at all of them (about 5 minutes);
the pictures and what was found are in `tmp/visual/index.html`.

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
| `node tools/dev/snapshot-perf.ts` | Time to save and load the game for rollback, and to play a frame again, with two and four players |
| `node tools/dev/net-latency.ts [frames] [ms...]` | Network matches of 2 to 4 devices on slow links (latency, jitter, loss): waits, corrections, fields shown wrong, sounds cut |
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
| [`src/game`](src/game) | The game: application and state machine, settings file, languages, the original menus (`menu/`), playing field and game state (`play/`), intro and scenes (`scenes/`), and `modern.ts`, the way in for the new menus and network play (matches of 1 to 4 players driven by one input byte per player and frame, snapshots for rollback). No browser code: it runs the same in Node and in a page |
| [`src/menu`](src/menu) | The new menus (Preact, HTML over the game): home, local game, online lobby, how to play, controls, options, best scores, the live background |
| [`src/input`](src/input) | Players and their controls for the new menus: keyboard sets, gamepads by name, the TV remote, touch, the line-up |
| [`src/net`](src/net) | Network play: rooms on public MQTT relays, WebRTC between the devices, games on the home network, rollback (`rollback.ts`, `netMatch.ts`) |
| [`src/platform`](src/platform) | The page around the game: display, keyboard, gamepads, touch, sound output, storage |
| [`server`](server) | Local server for `npm start`, with the relay that network games use there (`?relay=local`) |
| [`tools/ref`](tools/ref) | The key presses of every recording (`scripts`) and the `Settings.dat` files they start from (`settings`) |
| [`tools/dev`](tools/dev), [`tools/lib`](tools/lib) | Replay and comparison, pictures, script generators |
| [`ref`](ref) | Fingerprints of the original's frames for every script |
| [`android`](android) | The Android TV app: WebView host, TV controllers, build and Play publishing scripts |
| [`docs`](docs) | Differences from the original, verification, roadmap |

## Documentation

- [Differences from the original](docs/DIFFERENCES.md): every deliberate change, and the original's oddities
  that were kept
- [Verification](docs/VERIFICATION.md): what was compared with the original, how, and where the checks stop
- [Roadmap](docs/ROADMAP.md): the first release, phase 2 (new menus, network play, up to four players on one
  screen), and what comes next

## Credits

**Original game:** Capsule SE by Jani Immonen, 1998-2008.

**This remake:** Erwin Mayer, with Claude (Anthropic).

Capsule Reloaded is a fan project. It is not affiliated with or endorsed by Jani Immonen. Capsule SE and its pictures,
sounds and music belong to their owner. Capsule Reloaded is intended for people who own a copy of the
original game, so that they can keep playing it on today's computers, phones and TVs.
