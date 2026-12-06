# Differences from the original

Capsule Reloaded is built on a game core that reproduces Capsule SE 2.0 (the Windows game of 2008) frame by
frame: the same pictures, timings, rules, random numbers and sounds, checked against the original executable
([VERIFICATION.md](VERIFICATION.md)). On top of that core it corrects some of the original's mistakes and adds
a few things. This document lists everything that is not the same as the original, and every oddity of the
original with what Capsule Reloaded does with it. Sections 4 and 5 describe what is new on the default page:
its own menus, and games of three and four players.

**Every correction can be undone with one word.** Each one is a switch in
[`src/game/fixes.ts`](../src/game/fixes.ts), named in the tables below. With every switch off the game is the
original, frame for frame: that is what the tests compare with the recordings of the original. To take a
correction back, set its switch to `false` in `RELOADED` (or `LEGACY`) in that file; nothing else has to
change.

The game has two modes, and three pages:

- **Reloaded**: the corrections of section 2 and the additions of section 3. The default page (`/`) plays it
  with menus of its own (section 4), which also offer three and four players (section 5) and online games;
  `?classic` at the end of the game's address plays the same game with the original's menus, as the default
  page did before these menus.
- **The 2008 mode**, `?2008` at the end of the game's address: the original's play, with the corrections Erwin
  chose for it on 24 November 2026, one by one. It has 2, 3, 5, 6, 7, 8, 10, 12, 14, 15, 18 to 25, 29 and
  30, the music slider (A1), the browser's language (A2), the corrected translations (A4), Boom Buds'
  controls (A6) and the keys named as the keyboard prints them (A7). It keeps the original's way for 1 (the jerky fall), 4 and 13
  (scoring and teasing capsules), has no mouse (A3) and shows the original's title (A5). The sideways keys
  (9), the gamepad order (16) and how the picture moves on screen (section 1, row 4) are the same in both
  modes.

`?fixes=none` gives the original with every switch off, and `?fixes=legacy,smoothFall` adds a correction to the
2008 mode, to try it.

## 1. What is different because of the platform

| # | Original | Capsule Reloaded | Why |
|---|---|---|---|
| 1 | Shareware: a reminder panel every minute of play from level 7, and the game ends after level 20 | The full game: no reminder, and levels 21 to 25 and the ending follow level 20 | This version is free |
| 2 | On Windows 8 and later the original draws every bug, capsule part and letter in a black box, and its logo in a black rectangle, because DirectDraw there ignores colour keys | Transparency as the game asks for it, and as it looked on the Windows of its time | A fault of current Windows, not of the game (measured, see [VERIFICATION.md](VERIFICATION.md)). This is the first thing one notices when the two are put side by side today |
| 3 | Exclusive full screen, 800 x 600, enlarged by the monitor | A page: the 800 x 600 picture enlarged to fit the window, 4:3, with sharp pixel edges (three and four players: 1440 x 810, 16:9, section 5); Alt+Enter or a double click (beside the menus' panels) for full screen | A browser page cannot set a display mode |
| 4 | The game runs as fast as the display allows; every frame advances by the time the last one took, so its timings change with the screen. It draws everything at whole pixels of its 800 x 600 picture | **Sixty frames a second on every screen**, each advancing by exactly 1/60 s: the game behaves everywhere as the original did on a 60 Hz screen (speeds, timings, random numbers, frame for frame). A screen of about 60 Hz (a TV, most monitors) gets each frame; a faster or slower one gets a picture at every refresh, with the moving things where they are at that moment between the last two frames (from their exact places, truncated to whole pixels as the original draws), and a sideways slide at an even speed. **The falling capsule is shown at its exact place**, to a fraction of a game pixel, wherever a game pixel is at least 1.5 screen pixels (the laptop: 3.33, a 1080p television: 1.8): the picture holds what is under it and the capsule is laid over it, enlarged the same way, so it falls and slides by the screen's pixels, not by the game's. The frames themselves stay the original's | Erwin, 25 November 2026: "The game should absolutely behave the same regardless of refresh rate", then "please fix so it is absolutely smooth under all conditions" (the fall "goes down with a slight random stutter", also with the down key). On his 165 Hz laptop screen the original slides to the wall in 0.47 s instead of 0.50, its music comes back three times as often and a teasing capsule wiggles three times as much. Until 25 November the page showed its sixty frames on the refreshes where one was due (a picture stayed three refreshes, then two: the slide jerked and looked doubled); that morning it mixed the whole pixels of two frames (a capsule falling 1.33 pixels a frame, drawn 1, 1, then 2 pixels further, went down unevenly). Measured on that screen now: a picture at every refresh (Chrome's own account: 497 of 497 in 3 s), the capsule falling 0.97 screen pixels a picture at 80 pixels a second, 0.02 from an even fall (that morning: 0, 1 or 2 pixels, 0.77 from even); see [VERIFICATION.md](VERIFICATION.md). Smoother than the original on any screen: `node tools/dev/motion.ts` gives 0.3 screen pixels from even for the page, 1 to 3 for the original. Only the rows that change are sent to the graphics card, nothing when the picture stays the same. Every picture is shown whole, on a refresh (no tearing). `?whole` in the address shows the capsule at whole pixels, to compare. 5 December 2026, after a TV box (a Google TV Streamer) felt jerky: a refresh the page missed is made up at the next one (two frames, then one again), so the game keeps its speed and a capsule dropped fast falls evenly; the screen's rate is its usual time between refreshes, which missed ones no longer change (they had the page switch between its two ways of showing frames); a box that shows only every other refresh gets two whole frames per picture; when a match ends or the intro gives way to the menus the clock starts again (it had made up every frame since the page opened, at once: seconds after the intro, a minute after a long match on the TV). Checked at 30, 50, 59.94, 60, 75, 100, 119.88, 120, 144 and 165 Hz with up to 30 % of refreshes missed (`tests/pacing.test.ts`) |
| 5 | Losing the keyboard focus (Alt+Tab) stops everything and opens the pause panel in a game | The same when the page is hidden (another tab, minimised, the TV app in the background). Clicking elsewhere on the page does not pause | A page loses "focus" too easily |
| 6 | `Settings.dat` and `Languages\lang.cfg` beside the executable; settings written at exit and after a name entry | The same two files, with the same bytes, in the browser's storage; settings also written whenever the page is hidden | A page has no "exit" it can rely on. A `Settings.dat` of the Windows game is read as it is (best scores, times, keys) |
| 7 | EXIT GAME closes the window | A black screen, "Press a key to play again"; the TV app closes | A page cannot close itself |
| 8 | Joysticks (DirectInput): the X and Y axes with a dead zone of 0.5 %, buttons 0 and 1 turn, button 2 is Esc, and the **last** button of the device also acts as Enter in menus | Gamepads (standard layout): d-pad or left stick (a stick counts from half way, and as let go only back under 0.3, so that a thumb resting near half way is one press), A / X / LB turn anticlockwise and B / Y / RB clockwise (A6; without it A / X / RB clockwise and B / Y / LB anticlockwise), Start or Select is Esc. No "last button" | Analogue sticks never rest at exactly zero; a pad with ten buttons would otherwise send Enter from an arbitrary one. Gamepads can also be plugged in at any time (the original only saw those present at start-up). The input devices a TV box makes for itself and shows as gamepads (a Google TV Streamer's `virtual-search` and `virtual-remote`, uinput helpers, the HDMI-CEC link) are never a player's gamepad: in no list and on no joystick (`virtual-search` took the first joystick on a Streamer, 5 December 2026); in the TV app their arrows and OK are the TV remote's. In the TV app a press of the d-pad or the stick counts as long as it lasts, as a key's (it read at least 60 ms and two pictures long, which moved a capsule two columns on a box that makes two or three frames a picture) |
| 9 | In menus and dialogs the joystick is looked at ten times a second, and whatever is held then counts as a key press: a quick press can be missed, a button held a moment too long is taken several times (it runs through several screens, or closes the pause menu it has just opened) | A press of a gamepad button counts exactly once, and is never missed; up and down still repeat while held | With a TV remote the original's way made the menus unreliable (found with the TV test: a short OK was lost, a short "down" counted twice). Play is not affected: there the game reads the joystick every frame, as the original |
| 9b | Two joysticks: the first plays the right field ("PLAYER 2"), the second the left ("PLAYER 1") | The first gamepad plays the left field (PLAYER 1), the second the right (PLAYER 2). On a TV the remote shares the first gamepad's field when one person plays; in a two-player game it plays the field no gamepad has, so with one gamepad the gamepad is PLAYER 1 and the remote PLAYER 2 | Oddity 16, inverted on Erwin's request (23 November 2026). A remote and one gamepad are enough for two players. This is in the page's gamepad layer (`src/platform/gamepads.ts`), not a switch, and the same in the 2008 mode (Erwin, 24 November 2026). In the menus and dialogs any further gamepad moves and chooses too, as the first (a third controller, or one that came after another device, could not move the 2008 mode's menus). In the modern menus (section 4) the fields are in the order the players joined |
| 10 | No touch input | On-screen buttons on phones and tablets: four directions, the two turn buttons, OK and ESC | |
| 11 | F12 shows the frame rate | The same; in a desktop browser F12 also opens the browser's developer tools | The browser's own key cannot be taken away |
| 12 | A 2-player game can crash (see 6.1) | Does not | |
| 13 | On Windows XP the sound was limited to 8 kHz by the format the game asked for (16 kHz mixing); on later Windows it is not | Not limited | Later Windows is how the game sounds today |
| 13b | DirectSound mixes every sound | In the Android TV app the effects go through Android's own mixer (`SoundPool`) and the music through the page's Web Audio, as on the website. Same samples (decoded by the game's own decoder), same volumes, same pitches, same starts and stops | The WebView's audio output adds a noticeable delay on TVs. A voice goes native only when Android's mixer can play it exactly (from the start of the sound, at 0.5 to 2 times its rate, once loaded); otherwise Web Audio plays it as before. See [android/README.md](../android/README.md#sound) |
| 14 | A second copy of the game cannot be started | Any number of pages | |

Difference 2, the same frame twice (left: the original as Windows 11 draws it; right: Capsule Reloaded, and
the original on the Windows of its time):

![The bug counters with and without black boxes around the sprites](img/colour-keys.png)

Apart from these, the corrections of section 2, the additions of section 3 and the default page's own menus
and party games (sections 4 and 5), nothing is changed: the layout, scoring and speeds are the original's, and
so are the menus of `?classic` and `?2008`.

## 2. The original's oddities, and what Capsule Reloaded does with each

All of these were found in the executable or seen in the original. Erwin reviewed them on 23 and
24 November 2026. In the column "Capsule Reloaded":

- **Corrected**: the switch is on in Reloaded; the list at the top says which ones the 2008 mode has.
- **Kept**: the original's way stays. Where a switch exists, it is off.

Pictures of each one, before and after, were made with `node tools/dev/shots.ts` (the script names and frame
numbers are in the review notes).

### In play

| # | The original | Capsule Reloaded | Switch |
|---|---|---|---|
| 1 | **Loose capsule parts fall in jerks**: a part moves 17.5 pixels, then stands still for a frame | **Corrected.** A part moves 8.75 pixels on every frame: the same speed (525 pixels a second), smoothly. It lands on the same frame as in the original or one frame later; the next capsule comes on the 4th frame after the last landing, as before | `smoothFall` |
| 1b | **Loose parts on each other fall one after the other**: a part waits in its cell until the one under it has landed, so a stack comes down one part at a time | **Kept** (Erwin, 25 November 2026: falling together "changes the feel too much"). Implemented and off in both modes: parts on each other fall together, from the same frame, each to the row it lands in today; a flat pair rests on the higher of its columns; a half popped while it falls lets go of its partner. `?fixes=reloaded,fallTogether` to try it | `fallTogether` |
| 2 | **A capsule can lock in mid-air** after a sideways slide is pushed back by an obstacle, because it keeps the landing height of the column it was sliding into; its parts then drop. The same cause can make it sink into the part below it and, if no key is pressed, lock one row lower in that part's cell, which then vanishes without popping (a bug there would make the level impossible to finish) | **Corrected.** The landing height is computed again after the push-back | `slideLanding` |
| 3 | **A landed Bomber or Flasher stays alive, unseen**, when the next capsule is delayed: it lands again on every frame (the drop sound restarts each frame) and a Flasher keeps popping parts that come under it | **Corrected.** It is over when its pop animation ends; a bomb already falling still lands | `specialsEnd` |
| 4 | **Bugs removed while a Bomber, Flasher or teasing capsule is the current capsule score nothing** and cancel a combo | **Corrected.** Such a bug scores 50 and does not cancel a combo; it does not count towards a combo either, so a special still cannot earn another | `specialKillsScore` |
| 5 | **Level 1 can speed up to speed 9; levels 2 and 3 only to 3.** At the top speed the speed-up sound still plays, and a new countdown with its tick starts although the speed cannot rise | **Corrected.** Level 1 stops at speed 3, as levels 2 and 3. At the top speed the countdown is hidden with its words NEXT SPEED and SECONDS (two players: its TIME line), and silent | `speedLimit` |
| 6 | **The tick sound keeps looping** under LEVEL COMPLETE, GAME OVER and during pause when the countdown is under 10 seconds; in a time challenge the warning tick goes on during pause | **Corrected.** Silent while the field is not in play; it comes back with play | `tickStops` |
| 7 | **The time-challenge clock runs about 4 % slow**: it counts 16 ms for each 16.67 ms frame (25 seconds of play show 24.00), and would run differently at another frame rate | **Corrected.** The clock counts the exact time of each frame. Best times recorded by the Windows game were measured with the slow clock, so they are about 4 % harder to beat | `exactClock` |
| 8 | **A rotation key held across a landing** does nothing for the next capsule (one press is one quarter turn, there is no auto-repeat), which avoids unwanted turns. But a key let go and pressed again while the next capsule is awaited is ignored too: the game does not look at the keys in that wait | **Corrected.** A key held across a landing still does nothing; one let go and pressed again while the next capsule is awaited turns it as soon as it appears | `rotationKeys` |
| 9 | **Sideways movement has no key repeat delay**: a press of up to 5 frames (83 ms) moves one column, 6 to 10 frames two; held, 12 columns a second. A second press during a slide is lost if the key is let go before the slide ends. In the original it also depends on the frame rate (at most 11 pixels a frame) | **Kept**, in both modes. The correction (a press moves one column, a key held 0.2 s slides on) was tried by Erwin on 25 November 2026 and felt worse than the original: the first move looks late, then the capsule pauses | `slideRepeat` (off) |
| 10 | **Particles are off centre**: they leave 12 pixels from the left of what pops (8 with one player), so with one player 4 pixels left of a part's middle, and a bomb's (14 pixels wide) 1 pixel right of its middle with one player, 5 with two | **Corrected.** The particles of a pop leave from the middle of what pops, a bomb's from the bomb's middle, with one player and with two | `particlesCentred` |
| 11 | **Music does not loop**: it plays once, then starts again at a random moment (one chance in 3501 per frame: about a minute on average, also before its first start). The same draw is part of the game's random numbers | **Kept.** It looks intended: the music is started without looping where the tick is started looping, and the restart is a deliberate random test. Only the average pause depended on the frame rate of the time (58 s at 60 frames a second, 41 s at 85); Capsule Reloaded always runs sixty | |
| 12 | **The default volume is quiet** (-30 dB); positions 80 to 100 of the volume slider are all full volume; position 0 switches the sound system off. Position p is p - 80 dB below 80: 40 is -40 dB, 74 is half volume | **Corrected, also in the 2008 mode.** The sliders follow an even curve, 15 dB quieter for each halving of the position: 100 is full volume, 50 (the default) is -15 dB, as loud as the original's 65 (Erwin, 24 November 2026), 25 is -30 dB, 0 still switches the sound off. In the 2008 mode too: the original's loudness cannot be compared anyway, its sound went through other sound systems | `volumeCurve` |

### Two players

| # | The original | Capsule Reloaded | Switch |
|---|---|---|---|
| 13 | **More teasing capsules can arrive than were earned**: the sender's live combo is copied to the receiver on every frame, so the receiver gets one more for every capsule it brings in while the sender's combo stands. And a reward capsule the receiver had earned is lost when a teasing capsule is due. A bug in the code, not a race: the same play always gives the same result | **Corrected.** Combo - 2 teasing capsules are sent once; a reward earned meanwhile is kept and comes after them | `teasingOnce` |
| 14 | **Enter pressed at once on GET READY with different levels** leaves invisible, uncounted bugs in the left field: play starts when the right field has shown its bugs | **Corrected, also in the 2008 mode.** Play starts when both fields have shown their bugs (at most 133 frames later, with levels 1 and 20) | `bothFieldsReady` |
| 15 | **When both fields end within a frame, the order of the code decides** (the right field is looked at first): both full in the same frame, the left player wins; the left one frame earlier, the right player wins although both topped out | **Corrected, also in the 2008 mode.** When a field ends, the other plays on for up to 6 frames (0.1 s). A field without bugs claims the round, a full field gives it to the other player; the same player named twice wins, otherwise the round is a **draw**: the panel says so (in the seven languages), nobody scores, and the round is played again at the same levels | `drawnRounds` |
| 16 | **The first gamepad plays the right field** ("PLAYER 2"), the second the left | **Inverted**: the first gamepad plays the left field (PLAYER 1). See section 1, row 9b | page (`gamepads.ts`) |
| 17 | **Choosing 2 PLAYERS keeps the mode of the last one-player game** in the settings | **Not an oddity**: listed by mistake. The specification first said that a two-player result went into the table of the remembered mode; the code shows it does not: a two-player game skips the mode screen, always plays NORMAL and enters no table. The remembered mode only preselects the last one-player choice. (The roadmap keeps a mode per player count for when several players get modes) | |

### Menus and text

| # | The original | Capsule Reloaded | Switch |
|---|---|---|---|
| 18 | **A name of 25 characters blanks the name of the row below it** in the table | **Corrected.** A name has at most 24 characters | `nameLimit` |
| 19 | **In a first run the language list comes back after every game**, and Esc from it leads into SETTINGS | **Corrected.** The list shows once, at the very first start; Esc leaves it to the main menu. The page keeps the chosen language and the settings in the browser's storage, so they are there when it is opened again (`tests/e2e/persist.spec.ts`); with `browserLanguage` (section 3) a browser in one of the seven languages skips the list | `languageOnce` |
| 20 | **Controls screen**: a key capture cancelled with Enter leaves "???" or a blank; a key already held is bound at once; numpad Enter binds itself; with several keys down the highest scan code wins; three keys have wrong names and the key left of Z shows "Unknown key." | **Corrected.** Only a fresh press counts, one key is taken, neither Enter key can be bound, a cancel repaints, Esc ends the capture; the names are right | `keyCapture` |
| 21 | **Centred texts sit slightly left of centre** (text measuring counts the last letter twice) | **Corrected.** What is seen of a text is centred, in the menus, the panels and the game's labels. Panel sizes do not change | `centredTexts` |
| 22 | **On the two-player level screen the slider that is not selected stays frozen** up to 10 pixels off its line | **Corrected.** It goes back to its line | `sliderRests` |
| 23 | **Enter and Esc act while a panel opens or closes**, and a keyboard's auto-repeat counts: a held Enter runs through the screens and starts a game (0.4 to 0.8 s), a held Esc runs back to the main menu, and in play opens and closes the pause menu in turn. Gamepads and the TV remote are not affected (a press counts once there) | **Corrected.** A held Enter or Esc acts once, and again after the key is let go | `onePressPerKey` |
| 24 | **Left or Right during the fade into the game still changes the start level**; Up and Down, Enter and Esc also still act there | **Corrected.** Once Enter is pressed, a slider keeps the value it shows, and the menu ignores keys until the game starts | `levelLatched` |
| 25 | **The volume preview affects only two sounds**: music that is playing keeps the old volume until Enter | **Corrected.** Every sound follows the slider (with the music slider of section 3: each slider its own sounds; moving the music slider starts the menu music); Esc puts them all back | `volumePreview` |
| 26 | **The text cursor never blinks** | **Kept.** By design: the blink counter serves the letter-picker modes, which the menus do not use | `cursorBlinks` (off) |
| 27 | **Esc on name entry leaves "NAMELESS"**; options, keys and scores are saved only at exit or after a name entry | **Kept.** Esc means "no name". The page also saves whenever it is hidden or closed | `savesAtOnce` (off) |
| 28 | **After a game the menu's background is the last level's picture** | **Kept.** No downside found: the menus stay readable on all four pictures | |
| 29 | **The ending**, after level 25 of a one-player game: stars rushing towards a point that circles the screen, the logo, 30 big bugs chasing the point and popping, without end; after 30 seconds a panel CONGRATULATIONS! YOU ARE A WINNER!. Enter or Esc brings the panel up at once; pressed again, it leads to the menu (the name entry if the score makes the table). A joystick is not listened to before the panel is up | **Kept**, and a gamepad's A or B, and the TV remote's OK or Back, act as Enter and Esc from the start (the same in the interlude after level 20) | `endingPad` |
| 30 | **The font**: the last pixel row of every letter is never drawn (Q, V, e, p, v, w, `\` and `_` lose pixels), and `"` is drawn as a single stroke. Not intended: two mistakes in the engine's measuring of the font picture, which has the pixels | **Corrected.** Whole letters, and both strokes of `"` | `fullGlyphs` |

### Not visible

The specification of the original lists about a hundred more suspected bugs of the original:
uninitialised values, off-by-one bounds, dead code. Nearly all of them cannot be noticed by a player or cannot
happen in Capsule Reloaded. Worth knowing here:

- The game's **cheat keys exist but nothing can switch them on** (the tests switch the flag on to reach late
  levels).
- Some texts of the language files are never used ("SEND BEST SCORES", "THEMES"): the menu has no such
  screens. "MUSIC VOLUME" was one of them; the music slider of section 3 uses it.
- Two can be noticed and are **kept** as in the original (Erwin, 24 November 2026): parts still popping or
  falling count in a line of four, at the cell they left (with `fallTogether`, off in both modes, such a part
  can pop on its way down), and the countdown waits at 0.00 while a special capsule is in play.

## 3. Added in Capsule Reloaded

Things the original does not have. They are switches too, on in Reloaded; the 2008 mode has all of them but
the mouse, the title, the same draw and the repository's address.

| # | Capsule Reloaded | Why | Switch |
|---|---|---|---|
| A1 | **A music volume slider**: SETTINGS, SOUNDS has MUSIC VOLUME under SOUND VOLUME, which then sets every other sound. At 0 there is no music; both at 0 switch the sound off. The value is kept in `Settings.dat` at bytes the original never reads (0x17F0), so the file still works with the Windows game; a file without it gives the music the sound volume | The original has one slider for everything. The text "MUSIC VOLUME" was already in every language file | `musicVolume` |
| A2 | **The browser's language**: a first start in a browser (or on a TV) set to one of the seven languages starts in that language, at the main menu. The language list comes first only for other languages; a language chosen before wins | The original asks every first run, in English | `browserLanguage` |
| A3 | **The mouse in the menus**, the game's dialogs and the scenes: a cursor in the game's style (a yellow arrow in the colours of the panels' borders, in game pixels) shows where it acts; pointing at an item selects it (with the move sound), a click chooses it, the lines at the bottom of a panel can be clicked, the right button is Esc, the wheel moves the selection or the active slider, a slider follows the mouse while its button is held. During play the mouse does nothing. The cursor hides during play, 3 seconds after the mouse last moved, when a key or a gamepad button is pressed, on touch screens, and in the TV app without a mouse. A double click on a panel is two clicks, not a switch to full screen | The original ignores the mouse and the page hid its pointer over the game, which is disorienting in the menus (Erwin, 24 November 2026) | `mouseMenus` |
| A4 | **The translations corrected**, also in the 2008 mode. The Spanish and Italian texts of 2008 were machine translations ("¡CONSIGA LISTO!" and "OTTENGA ASPETTANO!" for GET READY!, "CUENTA", a bill, for SCORE); German, Swedish and French had wrong words, grammar and spelling ("IHR ZEIT", "COMMENCEr", "BOGUES" for the bugs), words left out ("ZURÜ" for EXIT GAME), and exits "to Windows". Three texts crossed the border of their box (the French BEST SCORE and NEXT SPEED, the Italian NEXT SPEED), and the Italian DROP ran under its key name. French and Spanish ROUND n COMPLETE agree with their feminine word for round. Finnish (Jani Immonen's) and English are as they were | Wrong words are not part of the original's look and feel. Each correction is listed with the text it replaces in [`src/game/translations.ts`](../src/game/translations.ts); the language files stay the original's | `translations` |
| A5 | **The title**: the first picture says RELOADED EDITION and 1998-2026 under the logo, where the original's says 10th ANNIVERSARY EDITION and 1998-2008; ABOUT says RELOADED EDITION. The new lines are made of the picture's own letters (its L is the E without the upper bars, its 6 the 9 upside down), so they look as the original's did. The 2008 mode shows the original's title | Erwin, 25 November 2026 | `reloadedTitle` |
| A6 | **Boom Buds' default controls**, also in the 2008 mode. Alone, or on the right field with two players: the arrows, with <kbd>,</kbd> to turn anticlockwise and <kbd>.</kbd> clockwise, the left key to the left (the original: Right Ctrl and Space). On the left field: <kbd>S</kbd> <kbd>F</kbd> <kbd>D</kbd>, with <kbd>A</kbd> anticlockwise and <kbd>Q</kbd> clockwise (the original: X, V, C, Q and W). A gamepad's A (and X, and the left bumper), and the TV remote's OK, turn anticlockwise; B (and Y, and the right bumper) clockwise (the original: buttons 0 and 1 the other way round). The keys are places on the keyboard, as the original's scan codes were: the same keys on an AZERTY or QWERTZ keyboard. Keys a player has set stay: a `Settings.dat` with the original's ten keys gets the new ones once (marked at 0x17F8, bytes the original never reads) | Erwin, 25 November 2026: "use the same default buttons as boom buds (rotate left = bomb, rotate right = special)", then "on my keyboard to be clear, , should turn left, and . turn right". Boom Buds' keys there are the arrows with , and ., and A and Q; on a gamepad A is the bomb and B the special. In both modes because they keep their keys in one `Settings.dat` | `boomBudsControls` |
| A7 | **The keys' names as the keyboard prints them**, also in the 2008 mode: the controls screen shows <kbd>;</kbd> and <kbd>A</kbd> on a French keyboard where a US one shows <kbd>,</kbd> and <kbd>Q</kbd>, for the same key. The page learns what each key prints from the browser's keyboard map (Chrome, Edge) and from every key pressed alone (any browser, kept for the next visit). A character the game's font does not have is shown by one that looks like it (<kbd>²</kbd> as 2); keys that print no character (arrows, Space, Ctrl) and keys the page knows nothing of keep the game's names. The original names every key as on a US keyboard | Erwin, 25 November 2026: "Obviously people need to see the current key matching their keyboard." | `keyboardNames` |
| A8 | **Same bugs and capsules for everyone**: SAME BUGS AND CAPSULES under the two start levels of the two-player setup (ARROWS move it as the sliders, OFF at the left, ON at the right; Up and Down go through the three rows; the mouse as on the sliders), in the 7 languages. When it is on, both fields get the same bugs and the same capsules in the same order, and the same Bomber or Flasher for each reward: each field draws its bugs, its capsules and its rewards from three sequences of random numbers of its own, started from one seed at each round (the capsules stay the same with different start levels, and whatever rewards or teasing capsules one player gets). Everything else (teasing capsules received, animations, laughs, particles, music) keeps the game's random numbers. Kept in `Settings.dat` at 0x17FC, a byte the original never reads; off by default. The modern menus have the same option for 2 to 4 players, local and online (see section 4) | Erwin, 2 December 2026: "a toggle option ... to ensure both players have the exact same bugs and sequence of capsules dropping (so it'd rule out chance)" | `sameDrawOption` |
| A9 | **The repository's address on ABOUT**: GITHUB.COM/CAPSULE-RELOADED/CAPSULE-RELOADED, in the game's font under RELOADED EDITION (in capitals, as the original writes its site: the font's lower case g has no tail and reads as a 9), where the original shows WWW.JANI-IMMONEN.NET/CAPSULESE further down. The modern menus' About shows the same address as a link. The original never opens the site itself (its state "menu and web site" is not reached in the full game) | jani-immonen.net no longer exists (2 December 2026) | `repoAddress` |
| A10 | **The title on pure black**, also in the 2008 mode: the title picture's background is black with dots of 8 (out of 255) in red, blue or both, which the screen's smooth enlargement shows as a dark grey box around the logo (measured in Chrome: #040004 to #080008 inside the box, #000000 around it). Its pixels with no channel above 8 are made black as the picture loads; the logo's colours start at 16 | Erwin, 2 December 2026: "the splashscreen initially has a background that is dark grey instead of black" | `titleBlack` |
| A11 | **Full screen and Exactly as in 2008 on SETTINGS**, also in the 2008 mode: under SOUNDS, CONTROLS and LANGUAGES, set apart by a gap with a thin line in the colour of the panel's border, FULL SCREEN and EXACTLY AS IN 2008, each with its value (ON or OFF) at the end of its row, in the 7 languages. Enter, a click or a gamepad's button switches the selected one without leaving the screen. FULL SCREEN follows the page also when full screen is left with Esc or entered with a double click; the TV app, always full screen, does not show it. EXACTLY AS IN 2008 is the Pure original setting of the 2008 mode: on, the 2008 game with only its worst bugs fixed (`?2008`); off, the 2008 game with today's fixes (`?classic`); switching it loads that page. While it is selected two lines under the items say "EVERYTHING EXACTLY AS IN 2008 / ONLY THE WORST BUGS FIXED" | Erwin, 3 December 2026: "add a FULL SCREEN toggle in Settings ... and below full screen add a Pure original toggle (off by default), clearly explaining 'Everything exactly as in 2008, only the worst bugs fixed'" | `settingsPageItems` |
| A12 | **Back to today in the main menu**, also in the 2008 mode: BACK TO TODAY above EXIT GAME, in the 7 languages, leaves the 2008 mode for the new menus, as the corner button does (the game no longer opens in the 2008 mode). For a TV remote, a gamepad or the keyboard, which cannot reach the corner button; in the TV app too. The panel keeps its size: the original's has room for a sixth item | Erwin, 3 December 2026 | `backToTodayItem` |

## 4. The modern menus (the default page)

The default page no longer shows the original's menus: after the intro (which a key, a button or a tap skips;
the original's could not be skipped) the page shows menus of its own, in HTML over the game, and the games run on
the canvas with the original's game screens and dialogs, unchanged. The original menus are still the page of
`?classic`, exactly as the default page was before, and `?2008` is unchanged. Options in the modern menus links
to both.

What the modern menus do that the original's menus do not:

- Up to four players on one screen (the original: two; see section 5), each with their own controls: a keyboard
  set (four built in: the arrows with `,` `.`, E S D F with A Q, I J K L with `;` P, the number pad), a gamepad
  known by its name, the TV remote, or the touch buttons of a phone.
- Games online, with players on up to four devices ([README](../README.md#play-online)). There each field draws
  its bugs, its capsules, its rewards, a Flasher's colours and a teasing capsule's moves from random numbers of its
  own, started at each round from the round's seed and the player (`MatchSetup.ownDraws`): with the original's
  single sequence, another player's press arriving late could change your next capsule after it was shown. Local
  games keep the original's numbers. The other players' fields are drawn from a copy of the game that plays only
  the frames whose presses have all arrived, a fraction of a second late, so they are never corrected on screen.
  GET READY closes only once every player has pressed Enter (`MatchSetup.readyDelay`; the computer's players are
  ready at once), a third of a second after the last press, and its second line names the players it waits for. In the
  original, the first Enter closes it; online, the other devices would learn of that press late and see their own
  capsule start with a jump. For the same reason, online: the panel after a round closes a third of a second after
  the first Enter; teasing capsules reach the field they are sent to a third of a second later
  (`MatchSetup.settleDelay`); and when a round is decided (with the six frames of `drawnRounds`), the fields still
  playing play on for a third of a second before they stop and the panel opens, the result unchanged.
- The keys are not the two key sets of Settings.dat: the modern menus keep their own sets in the browser's
  storage (`capsule.modern.controls`), so the original menus' CONTROLS screen and its bytes are not affected. A
  set has a sixth key, Up, used by the game's dialogs.
- Gamepads: A, X, LB and LT turn anticlockwise, B, Y, RB and RT clockwise, Start and Select pause; in the game's
  dialogs A confirms and B goes back. The TV remote: OK turns anticlockwise, Up clockwise.
- **Same bugs and capsules for everyone**, an option of games of 2 to 4 players, local (with the line-up) and
  online (a rule of the host, sent to every machine with the start): every field gets the same bugs and the same
  capsules in the same order, as SAME BUGS AND CAPSULES of the original menus (section 3, A8). Off by default.
- The start level of one player, the mode, the rounds, the same-draw option and the line-up are kept in the
  browser's storage (`capsule.modern.lineup`), not in Settings.dat. The volumes and the language are the game's
  own (the same bytes of Settings.dat and lang.cfg as SETTINGS).
- The menu music starts as soon as the menus open; the original waited for its random start.
- A best score or time asks for a name in the menus after the game, typed or picked letter by letter with the
  remote or a gamepad; the name is written into the same tables as the original's name entry writes it.

In a game started from these menus, for every number of players: a match is driven by one input byte per player
and frame (left, right, down, two turns, up, confirm, back); the dialogs take Enter, Esc, Up and Down from any
player; the settings file is not written by a match (start levels, players and rounds are the modern menus'
own), and best scores and times are written as the original's name entry writes them. A game of one or two
players is the original's, with the same screen and rules.

## 5. Three and four players

The original has one and two players. Capsule Reloaded adds games of three and four players on one screen,
reached from the modern menus only (`?classic` and `?2008` have the original's menus and do not offer them).
Everything below is new; where a choice had to be made, the two-player game was generalised.

- **Fields.** Each player has the original's field: 12 x 19 visible cells, the same capsules, bugs, lines of
  four, falling parts, speed-ups, Bomber and Flasher, the same start levels (1 to 20) and level table.
- **Screen.** A picture of 1440 x 810 (16:9) instead of 800 x 600; the fields at their original size
  (336 x 480 with their borders), side by side, with even gaps. Above each field a panel with the player's name
  (PLAYER 1 to 4), the rounds won and the next capsule; below it a panel with score, bugs, speed and the countdown
  to the next speed-up (the two-player panel's four lines). The level's background picture is enlarged to fill
  the width. The dialogs (GET READY, pause, round and match panels) are in the middle of the picture, as wide as
  their text needs.
- **Teasing capsules.** A capsule that kills more than two bugs sends teasing capsules (as many as the bugs
  beyond the second, as in two players) to one opponent still in the round: the next one to the sender's right,
  and each new combo to the one after that, in turn (round robin, out players skipped). Each player so receives
  about what one opponent sends in a two-player game. With `teasingOnce` the capsules of a combo are sent once,
  as they are earned, all to the same opponent.
- **Out of the round.** A field that fills up is out of the round: it stands still, with GAME OVER over it; the
  others play on. A player who clears every bug wins the round; when only one player is left in it, that
  player wins it.
- **Ends that come together** (`drawnRounds` generalised). Once an end would decide the round (a field cleared,
  or one field or none left), the fields still playing play on for six frames (a tenth of a second; paused
  frames do not count). Then: one cleared field wins; two or more cleared fields are a draw; with none cleared,
  the one field left wins, and none left (the last ones filled up together) is a draw. A draw is played again at
  the same levels and counts for nobody. Without `drawnRounds` (not used by any page) the first end that
  decides, in field order, decides.
- **Rounds.** The first player to win the chosen number of rounds (1 to 5, as the original's two-player slider)
  wins the match. Each round starts one level higher for every player, 20 at most, as in two players.
- **Panels.** GET READY shows the levels and the rounds won; a round's panel says PLAYER n WINS (new text in the
  7 languages) or DRAW, ROUND n COMPLETE and the rounds won; the match's panel CONGRATULATIONS PLAYER n, YOU ARE A
  WINNER. GET READY waits until every field has shown its bugs (`bothFieldsReady` generalised).
- **Pause.** BACK (Esc) pauses every field still in the round, for everybody; the pause panel is the original's.
- **The countdown's tick** has two voices in the original (one per field): fields 1 and 3 share the first, 2 and
  4 the second.
- **New words**, translated in all 7 languages (`src/game/play/reloadedTexts.ts`): PLAYER (PELAAJA, SPELARE,
  SPIELER, JOUEUR, JUGADOR, GIOCATORE) and PLAYER n WINS (PELAAJA n VOITTAA, SPELARE n VINNER, SPIELER n GEWINNT,
  LE JOUEUR n GAGNE, GANA EL JUGADOR n, VINCE IL GIOCATORE n). The rounds-won label is the language file's
  "- WINS -" without its dashes.

## 6. What the original does that Capsule Reloaded does not

1. **The two-player crash.** With two players the three big bugs beside a one-player field do not exist, but
   the code that makes one of them laugh at random moments still runs on their uninitialised memory. Depending
   on what that memory held, the original dies with an access violation: under the reference rig, four of five
   runs of one long two-player script ended that way at the same frame. Capsule Reloaded does nothing at that
   point, which is what the surviving run of the original does; the random numbers the original draws there
   are drawn.
2. **A falling part that is popped while its partner has moved** looks its partner up by pixel position and
   can keep a pointer to freed memory (undefined behaviour in the original). No script ran into it; Capsule
   Reloaded looks the partner up the same way and simply finds none.

## 7. Still to decide

Nothing at the moment. (9 was decided on 25 November 2026: the original's sideways keys in both modes.)
