# Capsule Reloaded for Google TV

The Android TV / Google TV app is the website's game in a WebView. Gradle runs the repository's own
`npm run build` and packages the result, so there is no second copy of the game to maintain. The TV app adds
only what a TV needs, in this folder. It is the TV app of Boom Buds (`Boom-Buds/android`) with Capsule Reloaded's names,
and it is kept close to it on purpose: a fix made there can be carried over here, and back.

- **Controllers** (`tv/tv.js`, `MainActivity.java`): the WebView has no Gamepad API, so the app forwards the
  key and stick events of gamepads and of the TV remote, and `tv.js` answers `navigator.getGamepads()` with
  them in the standard mapping (A = 0, B = 1, Start = 9, d-pad = 12 to 15, left stick = axes 0 and 1). The
  remote is one more gamepad, called "TV remote": its arrows are the d-pad, OK is A, Back is B in the menus and
  Start during play. Keyboards and mice reach the WebView as usual. The website never loads `tv.js`.
- **Sound** (`NativeAudio.java`): a mixer on Android's `SoundPool` that the page can use for its short effects
  (the WebView's own audio output adds a noticeable delay on TVs). The game does not use it yet: see
  [Sound](#sound).
- **Picture**: full screen, the TV's 4K mode at the current refresh rate when it has one (never 4K at 30 Hz)
  and its low-latency game mode. How the 800 x 600 picture is scaled in that window is the page's business.

**State (2 December 2026):** version 1.0.0 (code 3) sent to Google for review on Google Play's closed testing
([Google Play](#google-play)). The app packages the finished game and was
played on a Google TV emulator with a virtual remote and a virtual gamepad ([TESTING.md](TESTING.md)); it has
not been on a real television yet.

## Controls

| On the TV | Move | Drop faster | Turn | Pause | In menus |
|---|---|---|---|---|---|
| Gamepad | d-pad or left stick | down | A (or X, RB) clockwise, B (or Y, LB) the other way | Start | up / down, A accepts, B goes back, left / right move a slider |
| TV remote | left / right | down | OK | Back | up / down, OK accepts, Back goes back |
| Keyboard (USB or Bluetooth) | as on a computer | | | Esc | arrows, Enter, Esc |

One player: the remote or the first gamepad (they act as one). Two players: the first gamepad plays the right
field, the second gamepad the left field, as the original assigns its joysticks. With fewer than two gamepads
the remote takes the free field in a two-player game (the left one beside a gamepad), so a remote and one
gamepad are enough; a keyboard's two key sets work too. In menus a button counts once per press and a quick press is never lost (the original
looked at its joysticks ten times a second and repeated held buttons). EXIT GAME on the main menu closes the
app.

Typing a name for the best-score tables needs a keyboard; without one, Enter keeps "NAMELESS".

## What the game and the TV app give each other

The page finds the app as `window.AndroidHost` (absent on the website), and `tv.js` finds the game as
`window.__capsule`, which must exist in every build, not only for debugging:

| The game gives (`window.__capsule`) | |
| --- | --- |
| `backMeans()` | `'back'` (menus: the remote's Back is the gamepad button B) or `'pause'` (during play: Back is Start). Without it, Back is B. |
| `app.audio.unlock()` | called by `tv.js` on the first controller press, once: a controller press is not a gesture for the WebView's sound. |

| The app gives (`window.AndroidHost`) | |
| --- | --- |
| `exit()` | closes the app. The game calls it when the player chooses to leave, from its main menu. |
| `playSound(path, volume)`, `preloadSounds(json)`, `hurrySounds()`, `stopSounds()`, `getAudioInfo()` | the native mixer, see [Sound](#sound) |
| `getDisplayInfo()` | JSON: the TV's output mode, the WebView's size in physical pixels, the density |
| `getDevices()` | JSON: Android's input devices, and which of them are forwarded as gamepads (`bridged`) |
| `showKeyboard()` | the on-screen keyboard for the focused text field (`tv.js` calls it on OK) |
| `ready()`, `drainInput()` | used by `tv.js` |
| `now()` | the clock of the forwarded events' `time`, for an input-delay readout |

Back never closes the app by itself, with one exception: while `window.__capsule` does not exist (the page is
still loading, or failed to start), Back leaves the app, so that nobody is stuck on a dead page.

The page is served from the APK as `https://appassets.androidplatform.net/assets/index.html`, so the game must
be built with relative URLs (Vite: `base: './'`). `MainActivity` adds a Content-Security-Policy to it: scripts
and styles from the package (inline ones too), pictures, sounds and fonts from the package, `data:` and `blob:`,
connections to `https:` and `wss:`; no `eval`, no WebAssembly compilation, no workers from `blob:` URLs. Change
the policy in `MainActivity.java` if the game needs one of these.

## Build and install

Requirements: Node.js 22.18 or later (the scripts run `npm ci` when `node_modules` is missing), a JDK 17 to 24
(JDK 21 is what was used; the Gradle of this project, 8.14.3, does not run on JDK 25) and the Android SDK
(platform 36). The scripts find the JDK (`JAVA_HOME`, Android Studio's, a `jdk-*` folder in `D:\Tools` or in
Program Files) and the SDK (`ANDROID_HOME`, or `%LOCALAPPDATA%\Android\Sdk`) by themselves; either can be set
in `publishing/local-config.ps1` (see the `.example`).

| `publishing\` | |
| --- | --- |
| `0-build-sideload-apk.bat` | the signed APK, `releases/capsule-reloaded-tv.apk` (and `capsule-reloaded-v<version>-<code>-tv.apk`) |
| `LAUNCH.bat` / `6-install-on-tv.bat` | build, install and start on a TV with network debugging (pairs once, then remembers the TV) |

The script numbers are those of the Boom Buds scripts (1 to 5 and 7 are its Google Play scripts, see below).
The first build makes the app's own signing key in `publishing/secrets/` (ignored by git): **keep a backup of
that folder**, an APK signed with another key does not install over this one. Each build takes the next version
code (`secrets/release-state.json`), so a newer APK always installs over the one on the TV; the version name is
in `version.properties`.

On the TV, turn on the developer options and its debugging over the network (USB debugging, or Wireless
debugging on a TV that has it; where these are in the settings differs between TVs), with the TV and this
computer on the same network. `LAUNCH.bat` then asks for the TV's address the first time
(`LAUNCH.bat -TvAddress 192.168.1.50`, or `-PairAddress IP:PORT` for the pairing code of Wireless debugging)
and the TV asks whether to trust this computer. The script only installs on a TV (or a TV emulator:
`-Serial emulator-5556`), over the app already there, and never uninstalls anything. The app is
`com.github.capsulereloaded.sideload`; the plain `com.github.capsulereloaded` is the Google Play edition.

By hand, in a PowerShell window (the first line sets `JAVA_HOME`, `ANDROID_HOME` and `PATH` for that window):

```powershell
. android\publishing\_common.ps1; Initialize-AndroidEnvironment
cd android
.\gradlew.bat assembleSideloadDebug        # app\build\outputs\apk\sideload\debug\app-sideload-debug.apk
.\gradlew.bat test lint
.\gradlew.bat --stop                       # the Gradle daemon keeps running otherwise
```

### Without the game: a ready web folder

Gradle normally builds the game (`npm run build` from the repository's root, into `%TEMP%\capsule-tv-web`).
It packages a ready folder instead, without running npm, when it is given one: the Gradle property `webDir`
or the environment variable `CAPSULE_WEB_DIR` (a relative path is taken from `android/`), and `-WebDir` for the
scripts. The folder needs an `index.html` with a `<head>` tag (the build adds `tv/tv.js` to it and fails if it
could not). `tests/standin` is such a folder: a test page that shows the keys and gamepads it sees.

```powershell
.\gradlew.bat assembleSideloadDebug -PwebDir=tests/standin
publishing\0-build-sideload-apk.bat -WebDir tests\standin      # from android\ (the path is taken from where you are)
```

## Sound

`NativeAudio.java` and its part of `AndroidHost` are those of Boom Buds, unchanged. Nothing in Capsule Reloaded calls
them yet: the game's sounds go through Web Audio, and whether a television needs the native mixer for them is
to be judged on a real one (see the roadmap). How it works: the page asks for the sounds it will need
(`preloadSounds('["sounds/blop.wav", ...]')`, loaded in the background, one at a time until `hurrySounds()`),
and plays one with `playSound(path, volume)`. That returns `false` when the sound is not loaded (yet, or
never): the page then plays it itself, with Web Audio. Music stays on Web Audio in any case: `SoundPool` is for
short sounds (Android's source gives it 1 MB of decoded sound per file, about 23 s at 22050 Hz mono, and a
longer one is cut; not tried here).

- **Formats.** `SoundPool` plays what Android's own decoders read. Checked on the Android 16 emulator:
  **16-bit PCM `.wav`** loads (22050 Hz mono was tried; not heard, the emulator ran without sound), and Boom
  Buds ships **Ogg Vorbis `.ogg`**.
  MP3, AAC and FLAC are on Android's list too (not tried here). **Not the original game's `.wav` files as they
  are**: they are IMA ADPCM, which `SoundPool` refuses ("decoder status -10000") and which the WebView's own
  `decodeAudioData` refuses as well. The page does not need either: it decodes the sounds itself
  (`src/engine/wav.ts`, the same samples as the original) and plays them with Web Audio. For the native mixer
  they would have to be shipped a second time as PCM `.wav`.
- **Stored, not compressed.** The mixer opens a sound inside the APK (`AssetManager.openFd`), which only works
  for a file stored without compression. `app/build.gradle` says so for `.ogg` and `.wav`
  (`androidResources { noCompress += ["ogg", "wav"] }`; checked in the built APK, where the test page's `.wav`
  is "Stored"). Another extension has to be added to that list.
- **Paths.** `playSound` and `preloadSounds` take the URL the page would fetch: absolute
  (`https://appassets.androidplatform.net/assets/sounds/blop.wav?v=1`) or relative to `index.html`
  (`./sounds/blop.wav`, `sounds/blop.wav`). One trap: a relative path that starts with `assets/` loses that
  first folder (it is taken for the app's own `/assets/` prefix), and Vite puts the files it bundles in a folder
  called `assets`. Give absolute URLs (`new URL(path, location.href).href`), or keep the sounds in a folder of
  their own (`public/sounds/`).

## Icon and banner

`drawable-xxxhdpi/ic_launcher.png` (192 x 192) is the game's icon and
`app/src/main/res/drawable-xhdpi/tv_banner.png` (320 x 180) the banner of the Google TV launcher. Both are made
with the page's icons from the drawings in `tools/brand` (`app-icon.svg`, `tv-banner.svg`), in the repository's
root:

```powershell
node tools\make-app-icons.ts
```

## Google Play

Set up as Boom Buds' (`Boom-Buds/android`, same scripts, same choices): package `com.github.capsulereloaded`
(the sideload edition is `com.github.capsulereloaded.sideload`, so both can be installed), in the
**ErwinMayerLabs** developer account, closed testing on the **Alpha** track with the testers of the **Erwin Mayer
Labs Beta** Google group (`erwin-mayer-labs-beta@googlegroups.com`, signup at
[its About page](https://groups.google.com/g/erwin-mayer-labs-beta/about)), opt-in link
`https://play.google.com/apps/testing/com.github.capsulereloaded`, through the Play service account Boom Buds uses
(its path in `publishing/local-config.ps1`, which git ignores; the key is not copied). Play Console app ID
4973310528110309385. Version 1.0.0 (code 3) with the listing, app content (IARC rating for all ages: ESRB
Everyone, PEGI 3; audience 13+) and the Android TV opt-in was sent for review on 2 December 2026.

Testers join the group once, then opt in to each app at its testing link and install from Play on the TV.

The signing keys are in `publishing/secrets/` (ignored by git): **keep a backup of that folder** (the upload and
sideload keys, their passwords, the version-code counter). The listing texts are in
[`publishing/store-listing.md`](publishing/store-listing.md), the app content answers in
[`publishing/data-safety.md`](publishing/data-safety.md), the privacy policy is
`https://capsule-reloaded.github.io/privacy.html` (from `public/privacy.html`).

Store graphics: `node android/tools/generate-store-graphics.ts` draws the icon, the feature graphic and the TV
banner from `tools/brand` into `publishing/store-assets/`. The four TV screenshots in `publishing/screenshots/`
(1920 x 1080: the main menu, level 9 before the start, level 9 in play, two players) were taken of the web build
in Chrome at that size, which shows the picture as the TV app does (no Android TV emulator was used).

For each release: raise `versionName` in `version.properties`, write
`app/src/main/play/release-notes/en-US/default.txt`, run script 4. Version codes are reserved automatically
(`publishing/secrets/release-state.json`). When what the app does changes, the listing changes with it: edit
[`publishing/store-listing.md`](publishing/store-listing.md) and run script 7 (`-Screenshots` to send the
screenshots too).

| `publishing\` | |
| --- | --- |
| `1-generate-upload-keystore.bat` | the upload and sideload keys, once; never overwrites |
| `2-show-fingerprints.bat` | the keys' certificate fingerprints |
| `3-build-play-aab.bat` | signed Play AAB and sideload APK |
| `4-publish-to-play.bat` | build and release to the configured tracks (Alpha) |
| `5-publish-to-play-production.bat` | build and release to Alpha and production |
| `7-update-play-listing.bat` | the listing's descriptions from `store-listing.md` (`-Screenshots`: and the TV screenshots); `-Tracks` shows the releases on each track, `-DryRun` changes nothing |

Testing: [TESTING.md](TESTING.md).
