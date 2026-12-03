// The corrections Capsule Reloaded makes to the behaviour of Capsule SE 2.0, each one a switch.
//
// Three sets of switches:
//   ORIGINAL  every switch off: the original, frame for frame. That is how the recordings of the original are
//             replayed (tools/dev/replay.ts, the tests). Not offered to players.
//   LEGACY    the 2008 mode (`?2008` in the page's address): the original's play, with the corrections Erwin
//             chose for it, switch by switch.
//   RELOADED  what the page runs by default.
// To take a correction back, set its switch to false in RELOADED (or LEGACY): nothing else has to change. Each
// switch is described in docs/DIFFERENCES.md under the number given here ("D n" is oddity n of its section 2).
//
// Rules for code that reads a switch: the original's path stays in place, untouched, in the `else`; a
// correction may change the count of random numbers drawn, the pictures and the sounds, but only while its
// switch is on.

export interface Fixes {
  // Decided by Erwin (reviews of 23 and 24 November 2026): on in RELOADED.
  /** D 1: loose capsule parts fall on every frame (the original moves them on every other frame only). */
  smoothFall: boolean;
  /** D 2: a capsule whose slide was pushed back lands where it is, not at the height of the column it was pushed out of. */
  slideLanding: boolean;
  /** D 3: a Bomber or Flasher is over when its pop animation ends (the original keeps it running unseen). */
  specialsEnd: boolean;
  /**
   * D 4: a bug removed while a Bomber, Flasher or teasing capsule is current scores 50 (outside the combo count)
   * instead of nothing, and does not cancel a combo.
   */
  specialKillsScore: boolean;
  /**
   * D 5: level 1 speeds up to speed 3 as levels 2 and 3 do (the original: 9); at the top speed the countdown is
   * hidden with its words (two players: its TIME line) and stopped (no new countdown, no tick, no speed-up sound).
   */
  speedLimit: boolean;
  /**
   * D 6: the countdown's tick is silent while the field is not in play (level complete, game over, pause); also
   * the time challenge's warning tick.
   */
  tickStops: boolean;
  /** D 7: the time-challenge clock counts the whole time of each frame (the original drops the fraction of a millisecond). */
  exactClock: boolean;
  /**
   * D 8: a rotation key that was held across a landing, let go and pressed again while the next capsule is awaited
   * turns that capsule (the original never saw it let go and ignores it).
   */
  rotationKeys: boolean;
  /**
   * D 9: a press moves the capsule exactly one column, and each press counts (also one made during a slide); a key
   * held longer than 0.2 s slides on at the original's speed (the original slides on at once, so a press of more
   * than 83 ms moves two columns). Off in both modes: Erwin, 25 November 2026, after trying it, "they're bad and
   * worse than 2008, plain and simple" (the first move looks late, then the capsule pauses).
   */
  slideRepeat: boolean;
  /** D 10: the particles of a pop are centred on the part, and those of a bomb on the bomb (the original: off centre). */
  particlesCentred: boolean;
  /** D 13: with two players a combo sends its teasing capsules once, and does not take away a special capsule the other player had earned. */
  teasingOnce: boolean;
  /** D 14: with two players, play starts when both fields have shown their bugs (the original waits for the right one only). */
  bothFieldsReady: boolean;
  /**
   * D 15: with two players, fields that end within a tenth of a second of each other are compared: a field
   * without bugs claims the round, a full one gives it away; the same player named twice wins, otherwise the round
   * is a draw and is played again (the original: the order in the code decides).
   */
  drawnRounds: boolean;
  /** D 18: a name has at most 24 characters, so that it cannot blank the name of the next row. */
  nameLimit: boolean;
  /** D 19: the language list shows once, at the very first start, and Esc leaves it to the main menu. */
  languageOnce: boolean;
  /**
   * D 20: key capture waits for a fresh key press, takes one key, never binds either Enter key, repaints after a
   * cancel and ends on Esc; key names corrected.
   */
  keyCapture: boolean;
  /** D 21: centred texts are centred (the original measures the last letter twice and puts them left of centre). */
  centredTexts: boolean;
  /** D 22: on the two-player level screen the slider that is not selected goes back to its line. */
  sliderRests: boolean;
  /**
   * D 23: a held Enter or Esc acts once (in menus, dialogs and scenes), so that a keyboard's auto-repeat no longer
   * runs through several screens; it acts again once the key was seen up.
   */
  onePressPerKey: boolean;
  /**
   * D 24: once Enter is pressed a slider keeps the value it shows (start levels, rounds to win, volume); nothing
   * changes the start level while the game is being started.
   */
  levelLatched: boolean;
  /**
   * D 25: the volume slider is heard on every sound at once, the music included (with musicVolume each slider
   * in its own sounds; moving the music slider starts the menu music).
   */
  volumePreview: boolean;
  /**
   * D 29: a gamepad or the TV remote brings up the panel of the ending (and of the interlude after level 20) at
   * once, as Enter and Esc do; the original listens to joysticks only once the panel is up, after 30 seconds
   * (5 in the interlude).
   */
  endingPad: boolean;
  /** D 30: the last pixel row of every letter is drawn, and `"` with both its strokes. */
  fullGlyphs: boolean;
  /**
   * Added: a MUSIC VOLUME slider under SOUND VOLUME, which then sets every sound but the music; at 0 no music,
   * both at 0 switch the sound off; kept at 0x17f0 of Settings.dat, bytes the original never reads (a file
   * without it: the music follows the sound volume). The original's one slider sets effects and music together.
   */
  musicVolume: boolean;
  /**
   * D 12: the volume sliders follow an even curve, 15 dB quieter for each halving of the position: 100 is full
   * volume, 50 (the default) -15 dB, 25 -30 dB, 0 still off. The original's position p is p - 80 dB, so that its
   * default 50 is -30 dB (too quiet) and 80 to 100 are all full volume. Erwin, 24 November 2026: the default must
   * sound like the original's 65 (-15 dB).
   */
  volumeCurve: boolean;
  /**
   * Added: a first run in a language the game has (the browser's or the TV's language, given by the page as
   * `AppOptions.language`) starts in that language at the main menu; the language list comes first only for
   * other languages. A language chosen before (lang.cfg) wins.
   */
  browserLanguage: boolean;
  /**
   * Added: the mouse works in the menus, the game's dialogs and the scenes: a cursor in the game's style; the
   * item under it selected; a click to choose it; the hint lines (ENTER, ESC, ARROWS) clickable; the right button
   * as Esc; the wheel and the sliders. The cursor hides during play, 3 seconds after the mouse last moved, when a
   * key or a gamepad button is pressed, and on screens without a mouse. The original ignores the mouse.
   */
  mouseMenus: boolean;
  /**
   * Added: the original's translations corrected (src/game/translations.ts): machine-translated Spanish and
   * Italian, wrong words, grammar and spelling in German, Swedish and French, words left out, texts wider than
   * their box. Finnish and English unchanged. Erwin, 24 November 2026: "Correct the translations!"
   */
  translations: boolean;
  /**
   * Added: the title picture says RELOADED EDITION and 1998-2026 where the original's says 10th ANNIVERSARY
   * EDITION and 1998-2008, in the picture's own letters (src/game/scenes/reloadedTitle.ts); the ABOUT screen says
   * RELOADED EDITION too. Erwin, 25 November 2026. Not in the 2008 mode.
   */
  reloadedTitle: boolean;
  /**
   * Added: the default controls are Boom Buds' (Erwin, 25 November 2026: "rotate left = bomb, rotate right =
   * special", and "on my keyboard , should turn left, and . turn right"). Alone or on the right field: the arrows,
   * , turns anticlockwise and . clockwise (the original: Right Ctrl and Space); on the left field: S, F, D, then
   * A anticlockwise and Q clockwise (the original: X, V, C, Q, W). Keys are places on the keyboard, as the
   * original's scan codes were: the same keys on an AZERTY or QWERTZ keyboard. A gamepad's A (and the TV remote's
   * OK) turns anticlockwise and B clockwise (the original: the other way). Keys a player set stay: the new ones
   * replace the original's defaults once (src/game/settings.ts).
   */
  boomBudsControls: boolean;
  /**
   * Added: the controls screen names each key as the player's keyboard prints it (as the page learns it from the
   * browser: Chrome's keyboard map, or the keys pressed), so that an AZERTY keyboard shows ; and A where a US one
   * shows , and Q; keys the page cannot tell, and keys the font cannot draw, keep the game's names. The original
   * names them as on a US keyboard. Erwin, 25 November 2026: "Obviously people need to see the current key
   * matching their keyboard."
   */
  keyboardNames: boolean;
  /**
   * Added: SAME DRAW, an item under the two start-level sliders of the two-player setup: when it is on, both fields
   * get the same bugs and the same capsules (each field draws its bugs' places and colours, its capsules and its
   * Bomber or Flasher rewards from random numbers of its own, started from one seed at each round). Kept at 0x17fc
   * of Settings.dat, a byte the original never reads; off by default. Erwin, 2 December 2026: "a toggle option ...
   * to ensure both players have the exact same bugs and sequence of capsules dropping (so it'd rule out chance)".
   */
  sameDrawOption: boolean;
  /**
   * Added: the ABOUT screen shows the address of the game's repository on GitHub, under RELOADED EDITION, instead
   * of the original's web site (jani-immonen.net, which no longer exists).
   */
  repoAddress: boolean;
  /**
   * Added: the title picture's background is pure black. The original's intro2.gif has a background of black and
   * (8, 0, 8)-like dots, which the screen shows as a dark grey box around the logo on the black page; its pixels
   * with no channel above 8 are made black as the picture loads (the logo's colours are all brighter). Erwin,
   * 2 December 2026: "the splashscreen initially has a background that is dark grey instead of black".
   */
  titleBlack: boolean;
  /**
   * Added: two items on the SETTINGS screen, set apart below SOUNDS, CONTROLS and LANGUAGES by a gap with a thin
   * line: FULL SCREEN and EXACTLY AS IN 2008 (the `?2008` page: the 2008 game with only its worst bugs corrected), each
   * with its value, ON or OFF, on its row; Enter or a click switches it there, without leaving the screen. While
   * EXACTLY AS IN 2008 is selected, two lines under the items explain it. The page does the switching
   * (`Host.fullScreen`, `Host.pure2008`): an item shows only when the page offers it (the TV app has no full
   * screen item; the tests and the replays have neither and see the original's screen). Erwin, 3 December 2026:
   * "add a FULL SCREEN toggle in Settings ... and below full screen add a Pure original toggle".
   */
  settingsPageItems: boolean;
  /**
   * Added: BACK TO TODAY in the main menu, above EXIT GAME: it leaves the 2008 mode for the new menus (the page
   * forgets the 2008 mode and loads them), so that a TV remote, a gamepad or the keyboard can do what the corner
   * button does. Shown only when the page offers it (`Host.backToToday`: the classic pages, the TV app's too); the
   * tests and the replays see the original's main menu. Erwin, 3 December 2026.
   */
  backToTodayItem: boolean;

  // Implemented and shown; Erwin kept the original's way: off in RELOADED.
  /**
   * D 1b: parts stacked on each other fall together, each to the row it lands in today (the original: each starts
   * when the one below has landed); a half popped while it falls lets go of its partner. On in RELOADED from 24 to
   * 25 November 2026, then off: Erwin, 25 November 2026, the freed parts falling together "changes the feel too
   * much".
   */
  fallTogether: boolean;
  /** D 26: the text cursor blinks (the original's steady "<" is by design). */
  cursorBlinks: boolean;
  /** D 27: settings and scores are saved as soon as they change (the original: at exit or after a name entry; the page also saves when hidden). */
  savesAtOnce: boolean;
}

/** Capsule SE 2.0 as it is: what the recordings of the original are compared with. */
export const ORIGINAL: Readonly<Fixes> = {
  smoothFall: false,
  fallTogether: false,
  slideLanding: false,
  specialsEnd: false,
  specialKillsScore: false,
  speedLimit: false,
  tickStops: false,
  exactClock: false,
  rotationKeys: false,
  slideRepeat: false,
  particlesCentred: false,
  teasingOnce: false,
  bothFieldsReady: false,
  drawnRounds: false,
  nameLimit: false,
  languageOnce: false,
  keyCapture: false,
  centredTexts: false,
  sliderRests: false,
  onePressPerKey: false,
  levelLatched: false,
  volumePreview: false,
  endingPad: false,
  fullGlyphs: false,
  musicVolume: false,
  volumeCurve: false,
  browserLanguage: false,
  mouseMenus: false,
  translations: false,
  reloadedTitle: false,
  boomBudsControls: false,
  keyboardNames: false,
  sameDrawOption: false,
  repoAddress: false,
  titleBlack: false,
  settingsPageItems: false,
  backToTodayItem: false,
  cursorBlinks: false,
  savesAtOnce: false,
};

/**
 * The 2008 mode: the original's play (its jerky fall, its controls, its scoring and teasing rules), with the
 * corrections Erwin wants in every mode. Decided by Erwin on 24 November 2026, switch by switch (review page,
 * round 2): D 14, D 15 and the volume curve (D 12: the original's loudness is not comparable anyway, its sound
 * went through other sound systems); the corrected translations; the real bugs; the centred texts and
 * particles, the whole letters and the slider back on its line; the music slider and the browser's language.
 * Reloaded only: smoothFall, specialKillsScore, teasingOnce, mouseMenus, reloadedTitle. The
 * sideways keys are the original's in both modes (slideRepeat off, Erwin, 25 November 2026). The page's gamepad
 * order (D 16, first gamepad on the left field) is the same in both modes, and so are the default controls
 * (boomBudsControls: both modes keep their keys in one Settings.dat) and the keys' names (keyboardNames).
 */
export const LEGACY: Readonly<Fixes> = {
  ...ORIGINAL,
  // decided first: in every mode
  volumeCurve: true,
  bothFieldsReady: true,
  drawnRounds: true,
  translations: true,
  // real bugs
  slideLanding: true,
  specialsEnd: true,
  speedLimit: true,
  tickStops: true,
  exactClock: true,
  rotationKeys: true,
  nameLimit: true,
  languageOnce: true,
  keyCapture: true,
  onePressPerKey: true,
  levelLatched: true,
  volumePreview: true,
  endingPad: true,
  // chosen by Erwin for the 2008 mode too
  particlesCentred: true,
  centredTexts: true,
  sliderRests: true,
  fullGlyphs: true,
  musicVolume: true,
  browserLanguage: true,
  boomBudsControls: true,
  keyboardNames: true,
  titleBlack: true,
  settingsPageItems: true,
  backToTodayItem: true,
};

/** What the published game runs with. */
export const RELOADED: Readonly<Fixes> = {
  smoothFall: true,
  fallTogether: false,
  slideLanding: true,
  specialsEnd: true,
  specialKillsScore: true,
  speedLimit: true,
  tickStops: true,
  exactClock: true,
  rotationKeys: true,
  particlesCentred: true,
  teasingOnce: true,
  bothFieldsReady: true,
  drawnRounds: true,
  nameLimit: true,
  languageOnce: true,
  keyCapture: true,
  centredTexts: true,
  sliderRests: true,
  onePressPerKey: true,
  levelLatched: true,
  volumePreview: true,
  endingPad: true,
  fullGlyphs: true,
  musicVolume: true,
  volumeCurve: true,
  browserLanguage: true,
  mouseMenus: true,
  translations: true,
  reloadedTitle: true,
  boomBudsControls: true,
  keyboardNames: true,
  sameDrawOption: true,
  repoAddress: true,
  titleBlack: true,
  settingsPageItems: true,
  backToTodayItem: true,
  // the original's way is kept
  slideRepeat: false,
  cursorBlinks: false,
  savesAtOnce: false,
};

/**
 * "reloaded" (what is published), "legacy" (the 2008 mode), "all" (every switch), "none", or names separated by
 * commas ("smoothFall,tickStops"); a name may follow "reloaded," or "legacy," to add to it. For tools, tests and
 * `?fixes=`.
 */
export function fixesFrom(text: string): Fixes {
  const out: Fixes = { ...ORIGINAL };
  if (text === 'none' || text === '') return out;
  for (const name of text.split(',')) {
    const word = name.trim();
    if (word === 'reloaded') {
      Object.assign(out, RELOADED);
      continue;
    }
    if (word === 'legacy') {
      Object.assign(out, LEGACY);
      continue;
    }
    if (word === 'all') {
      for (const k of Object.keys(out) as (keyof Fixes)[]) out[k] = true;
      continue;
    }
    const key = word as keyof Fixes;
    if (!(key in out)) throw new Error(`no correction is called "${name}" (see src/game/fixes.ts)`);
    out[key] = true;
  }
  return out;
}
