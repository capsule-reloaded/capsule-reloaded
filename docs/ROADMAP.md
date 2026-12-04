# Roadmap

## First release: out on 2 December 2026

Decided on 23 November 2026: a first version is published before phase 2 starts. It is the game as it was then,
faithful to the original.

1. **The name: Capsule Reloaded** (decided on 23 November 2026): the page's title and manifest, the launcher,
   the TV app's label, banner and application id (`com.github.capsulereloaded`). Done.
2. **The original's oddities** listed in [DIFFERENCES.md](DIFFERENCES.md), section 2: reviewed on 23 and
   24 November 2026 and all decided; the additions of its section 3 (music volume, browser language, mouse,
   corrected translations, the Reloaded title) done. Each one is a switch in `src/game/fixes.ts`. The 2008
   mode's corrections are chosen too; one column per press (`slideRepeat`) was tried and dropped in both modes
   (25 November 2026). Done.
3. **GitHub**: the repository in the `capsule-reloaded` organization
   ([capsule-reloaded/capsule-reloaded](https://github.com/capsule-reloaded/capsule-reloaded)), the website
   [capsule-reloaded.github.io](https://capsule-reloaded.github.io/), the play link and the badge in the README.
   Done on 2 December 2026.
4. **Google Play** for the TV app: the publishing scripts of Boom Buds brought back
   ([android/README.md](../android/README.md)), the same tester group, version 1.0.0 on closed testing.
   Done on 2 December 2026.
5. **A real television**, real gamepads, and the sound heard there. Still to do: so far the TV app has only run
   on an emulator.

## Phase 2: modern menus, network play, up to four players

Done on 2 December 2026, with the plan that worked for Boom Buds and much of its code. The game as it was before
is unchanged: `?classic` is the former default page, with the original's menus, and `?2008` the 2008 mode.

* **Modern menus** over the game (HTML, as in Boom Buds), on the default page: home, local game, online,
  how to play, controls, options, best scores, over a live background drawn from the game's pictures, in the
  game's seven languages, with a TV remote, a gamepad, a keyboard, a mouse or a touch screen. Options links to
  the original menus and the 2008 mode. A best score's name can be picked letter by letter with the remote or a
  gamepad. See [DIFFERENCES.md](DIFFERENCES.md), section 4.
* **Network play**: Boom Buds' network stack with Capsule's own rooms (the two games never see each other's
  rooms): six-character room codes on public MQTT relays, a link and a QR code, browsers connected directly
  (WebRTC), games on the home network found by themselves, the LAN server's relay for play without internet
  (`?relay=local`). Rollback: one input byte per player and frame, frames played again muted, checksums every
  second (a desync ends the match for everybody, with "out of sync"). A lobby of up to 4 players on up to 4
  devices, with a start level per player, rounds to win, ready states and chat. The pause panel and "Exit to
  main menu" act for everybody; a device leaving leaves its players standing still (also one whose link to
  another device broke, or whose page stayed hidden for 10 seconds: the host decides, the others are told), the
  host leaving ends the match.
* **Up to four players on one screen**: three and four players on a 1440 x 810 picture, the fields at their
  original size, with the two-player rules generalised (rounds, draws, teasing capsules to each opponent in
  turn). See [DIFFERENCES.md](DIFFERENCES.md), section 5. The game's snapshot for rollback is exact
  ([VERIFICATION.md](VERIFICATION.md#snapshots-for-network-play)).
* **Gamepads and keyboards** handled as in Boom Buds: four keyboard sets built in, by physical key position,
  more recorded in Controls; gamepads known by name; players joining by pressing a key or holding a button; the
  line-up remembered, with Play again in one press. The mode (NORMAL or TIME CHALLENGE) is chosen for one
  player; several players play NORMAL, as in the original.
* **Sound on Android TV through Android's own mixer.** The 21 effects play through `SoundPool` (16-bit PCM
  copies made at build time for the app only), the music stays on Web Audio; a test replays every sound call of
  scripted one- and two-player games and checks that each voice sounds as with Web Audio alone
  ([android/README.md](../android/README.md#sound)).

Still to do:

* **Host migration** (Boom Buds has none either): today the host leaving ends the match.
* **TURN relays** for networks where devices cannot connect directly (mobile data, some company or school
  networks): the build supports a credentials API (`VITE_TURN_API`) as Boom Buds does; none is configured.
* **A real television** (item 5 of the first release), now also with the new menus and four players, and the
  sound there: how much earlier the effects come, and whether effects and music are equally loud through the
  TV's speakers and a soundbar.
* **The new texts checked by native speakers** in Finnish, Swedish, German, French, Spanish and Italian (the
  menus and the words of three and four players).

## Later

* **A new host when the host leaves.** Today an online match ends when the host's device leaves (Boom Buds does
  the same). Another device could take over as host: its bots, the players the host played for, and the room,
  with the match going on from the last state every device agrees on.
* **Play with anyone online.** One button that joins a public queue and starts a match as soon as someone else
  waits, with quick emoji reactions during the match. It works without a server (the same public relays as the
  rooms), but it only makes sense once enough people play at the same time; until then a queue would leave
  players waiting. Kept for later (Erwin, 3 December 2026).
* **Continuous music.** In the original the music plays once, then starts again after a random silence of
  about a minute. Kept as it is (Erwin, 24 November 2026); an option could play it without gaps.
* **Options the original lacks**: colour-blind friendly capsules. (The separate music volume was added on
  24 November 2026: `musicVolume`; a repeat delay for sideways moves, `slideRepeat`, was tried and is off.)
* **A larger picture.** The game draws 800 x 600; the pictures of the original are small and enlarged at
  load. Sharper artwork is possible without touching the rules.
* **An about screen of its own**: the original's ABOUT screen names the original and its web site, which is no
  longer online. The remake's credits are only in the README for now.
