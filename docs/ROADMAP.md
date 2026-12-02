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

## Phase 2: modern menus and network play

The plan is the one that worked for Boom Buds, whose code can be reused for most of it.

* **Modern menus** over the game (HTML, as in Boom Buds): start a game in two steps, players joining with their
  key or gamepad button, controller drawings, options. The original menus stay available, pixel for pixel, as
  a "2008 mode" (today `?2008`: the original's play with the corrections Erwin chose for it, `LEGACY` in
  `src/game/fixes.ts`). The game mode (NORMAL or TIME CHALLENGE) is remembered separately for one player and
  for several, once several players have modes to choose from (today a two-player game is always NORMAL and
  skips the mode screen; Erwin, 24 November 2026).
* **Network play**: rooms with a 6-character code, games found by themselves on the home network, browsers
  connected directly (WebRTC, relay when needed), no server to run. The game core is already made for it: it
  is deterministic (a game is a function of its seed and its inputs, checked against the original frame by
  frame), runs at a fixed sixty frames a second on every screen (the pictures between frames change nothing),
  and has no state outside the game object, so rollback netcode can copy and replay it. To do: a serialisable
  snapshot of the game state, an input record per player, the lobby.
* **Up to four players on one screen.** The original has two playing fields; a 16:9 screen has room for three
  or four side by side. Needs more fields in the game state (the original's two-player logic generalised:
  rounds, draws, teasing capsules to the other players) and a layout for each count. One gamepad per player,
  the TV remote as one of them.
* **Gamepads and keyboards** handled as in Boom Buds: sets known by gamepad name, players joining by holding
  a button, key sets by physical key position, the line-up remembered.

## Later

* **Sound on Android TV through the native mixer** (as in Boom Buds), if the WebView's sound turns out late
  on real TVs. The Android app already contains the mixer; the page does not use it yet.
* **Continuous music.** In the original the music plays once, then starts again after a random silence of
  about a minute. Kept as it is (Erwin, 24 November 2026); an option could play it without gaps.
* **Options the original lacks**: colour-blind friendly capsules. (The separate music volume was added on
  24 November 2026: `musicVolume`; a repeat delay for sideways moves, `slideRepeat`, was tried and is off.)
* **A larger picture.** The game draws 800 x 600; the pictures of the original are small and enlarged at
  load. Sharper artwork is possible without touching the rules.
* **Name entry without a keyboard** on a TV: letters chosen with the remote or a gamepad.
* **An about screen of its own**: the original's ABOUT screen names the original and its web site, which is no
  longer online. The remake's credits are only in the README for now.
