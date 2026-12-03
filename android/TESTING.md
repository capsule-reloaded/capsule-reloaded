# Testing the TV app

Until the game builds, everything here runs on the test page `tests/standin` (an 800 x 600 picture scaled to
fit, the last key the page received, what `navigator.getGamepads()` says; it keeps the game's side of the
contract with `tv/tv.js`, `window.__capsule`). With the game, drop `-PwebDir=tests/standin` from the commands:
Gradle then builds the game itself (`npm run build`).

## Unit tests

- `node --test android/tests/tv-adapter.cjs` (repository root, Node 22): the controller adapter `tv/tv.js`
  without Android. The remote's devices are one standard gamepad, "TV remote" (arrows = d-pad, OK = A); a
  gamepad keeps its name, its buttons, its sticks and its d-pad on the hat axes; a tap already let go is still
  seen by the next frame; Back is B or Start as `window.__capsule.backMeans()` says, B when it does not say;
  Back never leaves the app while the game is there, and does while it is not; the first press calls
  `window.__capsule.app.audio.unlock()` once, and again later if the game was not there yet; the events waiting
  in the app are taken when the page reads its gamepads.
- `gradlew.bat test lint -PwebDir=tests/standin` (in `android/`): `DisplayPolicy` (which display mode is 4K at
  the current refresh rate), `InputMath` (stick dead zones), `NativeAudio` with a stand-in for `SoundPool`
  (game URLs to packaged files and nothing outside them; the page's streams: handles, gains, rates from 0.5 to
  2, loops, stop; a sound not loaded is left to the page; focus stops only one-shot sounds; diagnostics).
- `npx vitest run tests/android-sound.test.ts` (repository root): the page's side of the native mixer, see
  [README.md](README.md#sound), How it was checked.

## The Google TV emulator

One AVD, `capsule_tv_qa`: Google TV, Android 16 (API 36), 1920 x 1080 at 320 dpi (the page sees 960 x 540 CSS
pixels at a device pixel ratio of 2), 2 GB of memory. It was made on 22 November 2026 with the SDK's command
line tools (`avdmanager` needs a JDK: `JAVA_HOME`), from the system image
`system-images;android-36;google-tv;x86_64` (to install it: `sdkmanager "system-images;android-36;google-tv;x86_64"`):

```powershell
$env:JAVA_HOME = 'D:\Tools\jdk-21.0.13.1+2'
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
& "$sdk\cmdline-tools\latest\bin\avdmanager.bat" create avd -n capsule_tv_qa -k "system-images;android-36;google-tv;x86_64" -d tv_1080p
```

Nothing else was changed in it (`%USERPROFILE%\.android\avd\capsule_tv_qa.avd\config.ini` is what `avdmanager`
wrote). It was then started once without `-read-only` (the first start prepares its data, about 2 minutes) and
stopped; it takes 3.2 GB there. Every start since is read-only, about 40 seconds, and leaves the AVD as it was:

```powershell
# its working files (hundreds of MB while it runs) on D:, for this window only. TEMP and TMP are what moves
# them with this emulator (36.5.11); ANDROID_TMP alone only moved a log folder
$env:ANDROID_TMP = $env:TEMP = $env:TMP = 'D:\Temp\android-emulator'
New-Item -ItemType Directory -Force $env:TEMP | Out-Null
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd capsule_tv_qa -port 5556 -no-window -read-only -no-snapshot -no-audio -no-boot-anim
```

`-no-window`: no window, nothing takes the keyboard; pictures come from `adb exec-out screencap -p`. It is
ready when `adb -s emulator-5556 shell getprop sys.boot_completed` says `1`. Stop it with

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" -s emulator-5556 emu kill
```

### Traps

- **Stop the emulator with `emu kill`, never by ending its process.** Stopped properly it removes its working
  files; a killed one leaves them behind (in `%TEMP%\AndroidEmulator` unless moved as above), gigabytes after a
  while.
- **One emulator at a time**, and shut it down when done: it takes 4 cores and 2 GB.
- **Do not pipe the output of a command that starts the Gradle daemon** (`gradlew.bat ... | Tee-Object`, or a
  tool that captures it): the daemon keeps the pipe open and the command never returns. Run it plainly, or with
  `--no-daemon`, or send the output to a file; `gradlew.bat --stop` ends the daemons (all of this Gradle
  version, an editor's too: it starts its own again).
- **Tests wait for what a press should do, never for a fixed time**: an emulator can fall seconds behind (this
  one was quick with the test page; Boom Buds' drew a few frames a second with its game).
- **`adb shell input keyevent` is not a TV remote.** Android sends such a key from its built-in virtual
  keyboard, and the app treats a keyboard as a keyboard: the page gets a key event (`ArrowDown`, `Enter` for
  `DPAD_CENTER`; `key` is set, `code` is empty), not a gamepad button. Only Back is the same either way (the
  app makes it a button of the "TV remote" gamepad wherever it comes from). The tests therefore create a real
  remote and real gamepads with AOSP's `uinput` tool, as Boom Buds' did. On a TV, this is the difference
  between a remote paired with the TV box (a gamepad to the game) and a keyboard (key events to the page);
  keys that come through HDMI-CEC from the television's own remote probably arrive like a keyboard's too
  (not checked).
- The debug APK and the APK of the numbered scripts have the same name (`com.github.capsulereloaded.sideload`) and
  different signing keys: one does not install over the other (`adb uninstall com.github.capsulereloaded.sideload`
  first, on the emulator).
- The Home key of this emulator opens "Set up Google TV" (a Google account), which was left alone: the
  launcher's rows, and so the app's banner in them, were not looked at.

## Emulator tests

`tests/emulator-driver.cjs` (Node 22, no dependency) drives the debug APK: it refuses anything but an emulator,
attaches to the app's own WebView through its DevTools socket (forwarded by adb), and creates a virtual TV
remote (d-pad, OK, Back), virtual gamepads and a virtual keyboard with `uinput`, so their events go through
Android's input stack, `MainActivity` and `tv.js` like a paired controller's.

```powershell
. android\publishing\_common.ps1; Initialize-AndroidEnvironment     # JAVA_HOME, ANDROID_HOME, PATH
cd android; .\gradlew.bat assembleSideloadDebug -PwebDir=tests/standin; .\gradlew.bat --stop; cd ..
$env:CAPSULE_QA_SERIAL = 'emulator-5556'       # the default
node android\tests\emulator-smoke.cjs
node android\tests\emulator-standin.cjs        # only with the APK built from tests/standin
node android\tests\emulator-game.cjs           # only with the APK built from the game (no -PwebDir)
node android\tests\emulator-sound.cjs          # only with the APK built from the game (no -PwebDir)
```

`emulator-smoke.cjs` works with whatever page is packaged (to be extended with the game's own screens). From a
fresh install it checks that:

1. the page loads in the WebView from the APK, with `tv.js` and `AndroidHost`;
2. the remote and a gamepad show up in `navigator.getGamepads()` in the standard mapping; the remote's d-pad
   down is button 13 of "TV remote", the gamepad's d-pad left its own button 14 (only directions: OK and A
   would choose something in the game);
3. a d-pad key from `adb shell input keyevent DPAD_DOWN` reaches the page (as a key event, see the traps);
4. Back, from `adb shell input keyevent BACK` and from the remote's own key, is a button of "TV remote" (B, or
   Start when the game says `'pause'`), the app stays in front, its process is the same and the page answers;
5. nothing threw in the page.

It writes a screenshot and `emulator-smoke.json` to `app/build/qa/<serial>/`. Look at the screenshot:
capturing is not checking.

`emulator-standin.cjs` checks, with the test page, what the app promises the game: the remote's OK is A; the
gamepad's A, B, Start and d-pad up are buttons 0, 1, 9 and 12; the first press unlocks the game's sound, once;
Back is B when the game says `'back'` and Start when it says `'pause'`; a keyboard's keys are key events and no
gamepad; `SoundPool` decodes the packaged 16-bit PCM `sound/pcm16.wav` (and `playSound` takes it only once it
is loaded); a page without `window.__capsule` lets Back leave the app.

`emulator-game.cjs` plays the game itself, from a fresh install, with the virtual remote and the virtual
gamepad, waiting for the game's own state at every step: the first menu appears (the main menu in the TV's
language, or the language list for a language the game does not have) and no on-screen buttons show; the
remote's OK goes through the menus into a one-player game; in play the remote's left moves the capsule, the
gamepad's A turns it, Back pauses; the pause menu leaves to the menus; the gamepad starts a two-player game and
both fields play, the gamepad (PLAYER 1) moving the left field's capsule and the remote (PLAYER 2) the right
field's; frames per second; no page errors. It writes `game-ready.png`, `game-pause.png` and
`game-two-players.png`.

`emulator-sound.cjs` checks the native mixer with the game: the page's sound is the app's (`AndroidSound`); the
21 effects load in the background before any press, and the music is not asked for; after a press of the remote
the game's sounds play natively; through the page's sound output an effect, the blop at 44100 Hz (rate 2) and
the looping tick go native, a start from the middle of a sound and the music go to Web Audio, and
`getAudioInfo()` counts them by reason; after the app went to the background and came back, effects are native
again; no page errors. The emulator runs with `-no-audio`: this checks where each sound is played, not what is
heard.

Not carried over from Boom Buds, because they play its game: `emulator-keyboard.cjs`, `emulator-1997.cjs`,
`emulator-screenshots.cjs` and `emulator-release-smoke.cjs` (the signed APK, without DevTools). Write their
like when the game exists.

## Results (2 December 2026, the effects through Android's mixer)

- `gradlew.bat assembleSideloadDebug testSideloadDebugUnitTest` (the real `npm run build`): builds; the APK holds
  the 21 effects as 16-bit PCM under `assets/native-sounds/`, stored (1.1 MB), and the website's build has none;
  16 JVM tests pass (9 of them `NativeAudioTest`).
- `emulator-sound.cjs` on `capsule_tv_qa`: 4 checks pass. The 21 effects loaded one at a time before any press
  in 4.1 s (8.3 s on a first try just after the emulator started, while Google Play updated itself; that try
  ended in an ANR of the WebView's drawing, the emulator's graphics being busy, not of the sound code);
  `getAudioInfo()` then: 21 loaded, 0 failed, 5 native plays, 0 fallbacks, Web Audio only for the music (2) and
  the test's start from the middle (1).

## Results (24 November 2026, every correction and addition)

- `gradlew.bat assembleSideloadDebug` (the real `npm run build`): builds. Emulator `capsule_tv_qa` on port 5560
  (`CAPSULE_QA_SERIAL=emulator-5560`).
- `emulator-smoke.cjs`: 8 checks pass.
- `emulator-game.cjs`: 10 checks pass, 60.3 game frames a second. The first menu is now the main menu: the
  emulator is in English, one of the game's languages (correction `browserLanguage`); the test was changed to
  accept either first menu. No mouse cursor on the screenshots (`mouseMenus` shows it only after a real mouse
  moves).

## Results (23 November 2026, Capsule Reloaded, with the corrections)

- Built as `com.github.capsulereloaded.sideload` (the Java package moved with it); `testSideloadDebugUnitTest`: 9
  tests pass.
- `emulator-smoke.cjs`: 8 checks pass (the page's title is Capsule Reloaded).
- `emulator-game.cjs`: 10 checks pass, 59.8 game frames a second. In the two-player game the gamepad (PLAYER 1)
  moves the left field's capsule and the remote (PLAYER 2) the right field's.

## Results (23 November 2026, version 0.1.0, the game)

- `gradlew.bat assembleSideloadDebug` (the real `npm run build`): builds.
- `emulator-smoke.cjs` on `capsule_tv_qa`: 8 checks pass; the game's first menu is on the screenshot, drawn
  1440 x 1080 in the middle of 1920 x 1080.
- `emulator-game.cjs`: 10 checks pass. The game ran at 60 frames a second on the emulator. Two faults were found
  with it and fixed in the page (`src/platform/gamepads.ts`): a short press of OK could fall between two of the
  game's looks at the joystick and be lost, and a short press of down could count twice (which chose EXIT GAME
  instead of EXIT TO MAIN MENU in the pause menu).
- Not done: a real television, real controllers, sound heard (the emulator runs without audio), the signed
  release APK.

## Results (22 November 2026, version 0.1.0, test page)

JDK 21 (Temurin 21.0.13, `D:\Tools\jdk-21.0.13.1+2`; Android Studio's JBR 21.0.10 for the numbered scripts),
Gradle 8.14.3, Android Gradle Plugin 8.13.0, SDK platform 36, emulator 36.5.11, Node 22.19.

- `node --test android/tests/tv-adapter.cjs`: 6 tests pass.
- `gradlew.bat assembleSideloadDebug test lint -PwebDir=tests/standin`: builds; 9 JVM tests pass (in the debug
  and in the release variant); lint: 0 errors, 8 warnings (attributes newer than the oldest Android supported,
  the placeholder icon's shape and densities, a newer Gradle 8.14.8).
- `emulator-smoke.cjs` on `capsule_tv_qa` (read-only start): 8 checks pass. Output 1920 x 1080 at 60 Hz, WebView
  1920 x 1080 (960 x 540 at 2), the test picture drawn 1440 x 1080 in the middle.
- `emulator-standin.cjs`: passes. `SoundPool` loaded the `.wav` in about 0.3 to 1 s.
- `publishing\6-install-on-tv.ps1 -Serial emulator-5556 -WebDir ..\tests\standin`: made the signing key, built
  `capsule-v0.1.0-1-tv.apk` (0.97 MB), installed and started it; the page was there on a screenshot.
- Tried by hand with the game's original sounds in the package: `SoundPool` refuses the IMA ADPCM `.wav`
  files ("decoder status -10000"), and so does the WebView's `decodeAudioData` ("Unable to decode audio data");
  the 16-bit PCM one loads in both.
- Not done: a real TV, real controllers, sound out of a speaker (the emulator ran with `-no-audio`), the game.

Before a release, try on the real TV: the remote, one and two gamepads, and whether the sound is in time with
the picture through the TV's speakers and through a soundbar.
