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
- **Sound** (`NativeAudio.java`): the game's effects play through Android's own mixer (`SoundPool`), because
  the WebView's audio output adds a noticeable delay on TVs; the music stays in the page (Web Audio). See
  [Sound](#sound).
- **Picture**: full screen, the TV's 4K mode at the current refresh rate when it has one (never 4K at 30 Hz)
  and its low-latency game mode. How the 800 x 600 picture is scaled in that window is the page's business.

**State (10 December 2026):** version 1.0.7 (code 10) on Google Play's closed testing
([Google Play](#google-play)). The app packages the finished game and was
played on a Google TV emulator with a virtual remote and a virtual gamepad ([TESTING.md](TESTING.md)) and on a real Google TV Streamer
(measured with `tools/dev/tv-trace.ts`).

## Controls

The app loads the default page, so it opens on the modern menus. There `__capsule.backMeans()` answers `'back'`
on every menu screen (Back goes to the previous screen; on the main menu it asks whether to leave the app) and
during a game's dialogs, and `'pause'` during play. The same buttons work on the original menus (`?classic`,
`?2008`), with the differences in the last two columns.

| On the TV | Move | Drop faster | Turn anticlockwise | Turn clockwise | Pause | In menus | Original menus (`?classic`, `?2008`) |
|---|---|---|---|---|---|---|---|
| Gamepad | d-pad or left stick | down | A, X, LB (LT) | B, Y, RB (RT) | Start or Select | d-pad or stick from button to button, A accepts, B goes back | no triggers; in menus up / down, A accepts, B or Start goes back, left / right move a slider |
| TV remote | left / right | down | OK | up | Back | arrows from button to button, OK accepts, Back goes back | up does not turn (the original has no up in play) |
| Keyboard (USB or Bluetooth) | as on a computer | | | | Esc | arrows, Enter, Esc | the same |

(LT and RT, the triggers: on the modern page only. The original menus read three buttons per gamepad, as the
original's joysticks had: A, X and LB are one, B, Y and RB another, Start and Select the third: see
`src/platform/gamepads.ts`.)

**Who plays which field.** On the modern page every player joins on the Local game screen with the button of
their own controller (OK held on the remote), and the fields go left to right in the order the players joined;
a gamepad or a remote that plays nobody still pauses the match (Start, or the remote's Back). On the original
menus: one player plays with the remote or the first gamepad (they act as one); in a two-player game the first
gamepad plays the left field (PLAYER 1) and the second the right field (PLAYER 2), and the remote plays the
field no gamepad has, so a remote and one gamepad are enough ([DIFFERENCES.md](../docs/DIFFERENCES.md), rows 9b
and A6). In menus a button counts once per press and a quick press is never lost (the original looked at its
joysticks ten times a second and repeated held buttons). EXIT GAME on the original main menu closes the app.

On the original menus, typing a name for the best-score tables needs a keyboard; without one, Enter keeps
"NAMELESS". The modern menus let the remote or a gamepad pick it letter by letter.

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
| `playStream(path, volume, rate, loop)`, `stopStream`, `setStreamVolume`, `setStreamRate`, `setStreamLoop`, `preloadSounds(json)`, `hurrySounds()`, `noteWebSound(reason)`, `stopSounds()`, `getAudioInfo()` | the native mixer, see [Sound](#sound). `playSound(path, volume)` is Boom Buds' call for a sound played once; kept, unused here |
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

The game's effects play through Android's own mixer, `SoundPool` (`NativeAudio.java`), and the music through
the WebView's Web Audio, as on the website. The WebView's audio output adds a noticeable delay on TVs (Boom Buds,
which does the same, found it on real ones); a sample already loaded in `SoundPool` starts at once. The page's
side is `src/platform/androidSound.ts`: in the app (`window.AndroidHost` with `playStream`) the page's sound is
an `AndroidSound`; everywhere else it is the plain `WebSound` (`src/platform/audio.ts`), unchanged.

**What goes native, and what not.** The game's sound model (`src/engine/sound.ts`) starts, stops, loops, changes
the volume (hundredths of a decibel) and the frequency of each voice, and starts a voice from a byte offset when
the page shows again after being hidden. A voice goes to `SoundPool` only when it can play it exactly as Web
Audio would; anything else plays with Web Audio, as before:

| Voice | Where | Why |
| --- | --- | --- |
| The 21 effects, started from their beginning | `SoundPool` | the delay |
| The two music tracks (`menumusic`, `gamemusic`) | Web Audio | 25 and 40 s once decoded: `SoundPool` keeps at most 1 MB of decoded sound per file, and music is not timing-critical |
| A voice started elsewhere than at its beginning (the page shown again with a voice in the middle, e.g. the looping tick) | Web Audio | `SoundPool` always starts at the beginning |
| A rate outside 0.5 to 2 times the file's own | Web Audio | `SoundPool` clamps the rate to that range |
| An effect not loaded yet | Web Audio | nothing waits; the rest is then loaded at full speed |

The page remembers which side plays each voice, so that its stop, volume, rate and looping go to the same side
(`playStream` gives a handle; `stopStream`, `setStreamVolume`, `setStreamRate` and `setStreamLoop` take it). The
game never changes a native voice's rate out of range: the only frequency it sets is the menus' blop, from 22050
to 44100 Hz on a 22050 Hz sound (rate 1 to 2). It never changes a voice's looping while it plays either (the
tick always loops, every other sound never). Should either happen, Web Audio takes the voice over where it is.
Volumes are DirectSound's: gain 10^(volume / 2000), the formula of the Web Audio side, given to `SoundPool` as a
gain from 0 to 1.

**The sounds.** The originals are IMA ADPCM, which `SoundPool` refuses ("decoder status -10000"). Gradle's
`nativeSounds` task (`tools/build/pcm-sounds.ts`) writes the 21 effects as 16-bit PCM mono `.wav` files, decoded
by the game's own decoder (`src/engine/wav.ts`), so their samples are exactly the ones Web Audio plays. They go
into the app only, under `native-sounds/` (1.1 MB, stored uncompressed: `noCompress` in `app/build.gradle`,
which `AssetManager.openFd` needs); the website (`npm run build`, `dist/`) does not have them. A ready web
folder without the game's sounds (`tests/standin`) gives none.

**Loading.** At start-up the page asks for every effect (`preloadSounds`). They decode one at a time while the
intro and the menus show, so that they keep their frame rate (four decoders at once took every core of a TV for
seconds), and all at once (`hurrySounds`) when a match starts, or as soon as a sound is needed before it is
loaded (Web Audio plays that one meanwhile). Paths are relative to `index.html` (`native-sounds/blop.wav`).
Four pools of 16 streams: the game never has more than 7 voices on one pool (the 21 effects in turn over the
four pools, the tick's two voices on one).

**Silence.** Nothing sounds before the first key press, on either side (the page's rule for Web Audio). When
the page is hidden (the app in the background) it stops its voices on both sides; when it shows again it starts
every voice the game considers playing from where the game has it: from the beginning on `SoundPool`, from
elsewhere on Web Audio. `onPause` stops Boom Buds' one-shot sounds and pauses the page's voices on `SoundPool`
(`autoPause`), and `onResume` lets them go on (`autoResume`): those the page stopped meanwhile (it was hidden)
stay stopped, and a page that was not hidden finds its voices playing as it thinks they are (a looping tick
included). `stopSounds()` and a page reload stop every voice for good. Losing the window's focus without a pause
(a panel of the TV over the app) leaves the page's voices playing, on both sides, as Web Audio always did; only
the sounds of Boom Buds' `playSound` stop then.

**Diagnostics.** `AndroidHost.getAudioInfo()` gives `loaded` and `requested` sounds, `plays` (native),
`streams` (of them, the page's voices), `fallbacks` (asked for natively but not loaded, or no stream free), `web`
(sounds the page played with Web Audio on purpose, by reason: `music`, `offset`, `rate`, `handedOver`),
`loadMs` and `lastError`.

**How it was checked.** `tests/android-sound.test.ts` records every call the game makes to its sound output in
scripted games (the menus into a one-player and a two-player game, with and without the corrections; the volume
screen's blop rising to 44100 Hz; the tick of one and two fields; pauses; bombs) and gives them both to
`WebSound` alone and to `AndroidSound` with a stand-in for the app. After every call each voice must be the same
in both: playing or not, from the same byte, at the same rate, looping or not, at the same gain, started by the
same call. Every effect went native, the music never, and nothing went to Web Audio for an offset, a rate or a
hand-over. With the page hidden and shown every 13 frames of a two-player game, the voices caught in the middle
went to Web Audio and the rest stayed native, again the same voices in both. The same test checks that the PCM
files hold exactly the decoded samples. `NativeAudioTest` checks the Java side with a stand-in for `SoundPool`
(handles, rates, gains, loops, focus, diagnostics).

Only a real TV can tell how much earlier the effects are heard, and whether the effects (`SoundPool`, usage
`GAME`) and the music (the WebView) come out equally loud through the TV's speakers and through a soundbar.

Other details:

- **Formats.** `SoundPool` plays what Android's own decoders read: 16-bit PCM `.wav` (checked on the Android 16
  emulator), Ogg Vorbis (Boom Buds), MP3, AAC and FLAC (Android's list; not tried here). Not IMA ADPCM, which
  the WebView's `decodeAudioData` refuses as well; the page decodes those itself.
- **Paths.** The calls take the URL the page would fetch: absolute
  (`https://appassets.androidplatform.net/assets/native-sounds/blop.wav`) or relative to `index.html`
  (`./native-sounds/blop.wav`, `native-sounds/blop.wav`). A relative path that starts with `assets/` loses that
  first folder (it is taken for the app's own `/assets/` prefix), and Vite puts the files it bundles in a folder
  called `assets`: keep sounds in a folder of their own.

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
(1920 x 1080: the home screen, a local game with two bots, four players in play, the daily challenge) were taken of the web build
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
