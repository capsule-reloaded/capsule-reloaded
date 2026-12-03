// CCapsuleApp: the application object of the original (spec: app), on top of what the game uses of its
// engine's application class (spec: engine-app): the frame clock, the frame function, the state machine
// with its screen fades, pictures, sounds, settings, and the helpers every state calls.
//
// The object is a self-contained machine: give it the game's files and a host, call frame() once for every
// picture (with the time since the last one), and read `backBuffer`. Keys reach it as the original gets them: the keyboard snapshot for play
// (`keyboard.device`), key-down and character messages for menus (`onKeyDown`, `onChar`), joystick states
// (`joystick[i].device`). Nothing in here touches a browser or a file system, so the same code runs in
// the page and in the tests that compare it with the original frame by frame.

import { Between, useBetween } from '../engine/between.ts';
import { DIK, Joystick, Keyboard, VK } from '../engine/input.ts';
import { f32, fistp, ftol, Vec2, type Rect } from '../engine/num.ts';
import { ParticleEmitter } from '../engine/particles.ts';
import { Rng } from '../engine/rng.ts';
import { silentOutput, SoundFollower, SoundWave, type SoundOutput } from '../engine/sound.ts';
import { Surface } from '../engine/surface.ts';
import { decodeWav } from '../engine/wav.ts';
import { Writer } from '../engine/writer.ts';
import { Language } from './language.ts';
import { TheGame } from './play/theGame.ts';
import { PartyGame } from './play/partyGame.ts';
import { MenuSystem } from './menu/menuSystem.ts';
import type { MouseTaker } from './menu/capsuleMenu.ts';
import { FinalScene } from './scenes/finalScene.ts';
import { Intro } from './scenes/intro.ts';
import { Settings } from './settings.ts';
import { STATE_FINAL, STATE_GAME, STATE_INTERLUDE, STATE_INTRO, STATE_MENU, type AppState } from './state.ts';
import { ORIGINAL, type Fixes } from './fixes.ts';
import * as modern from './modern.ts';
import type { BestScore, BestTime, Match, MatchResult, MatchSetup, ModernHooks, Snapshot } from './modern.ts';

export const SW = 800;
export const SH = 600;

/** Colour ids of bugs, capsule halves and frames. */
export const RED = 0x80000000;
export const YELLOW = 0x20000000;
export const BLUE = 0x40000000;

export interface PictureData {
  width: number;
  height: number;
  /** 4 bytes per pixel: red, green, blue, alpha (alpha is ignored) */
  rgba: Uint8Array | Uint8ClampedArray;
}

/** The game's files: the content of the skin archive, the language files, and what was saved earlier. */
export interface Assets {
  /** decoded pictures by the file name the game asks for: `font.gif`, `Bug_Blue.gif`, `frame1.jpg`, ... */
  pictures: Record<string, PictureData>;
  /** the WAV files by name: `blop.wav`, ... */
  sounds: Record<string, Uint8Array>;
  /** other files by path: `Languages/lang.txt`, `Languages/language0.txt`, ..., and, when they exist, `Settings.dat` and `Languages/lang.cfg` */
  files: Record<string, Uint8Array>;
}

/** What the application asks of its surroundings. */
export interface Host {
  /** GetTickCount(): the seed the game gives its random numbers at start-up and at every level start */
  tickCount(): number;
  /** makes the game's voices audible */
  sound: SoundOutput;
  /** a file the game writes: `Settings.dat`, `Languages/lang.cfg` */
  saveFile(name: string, data: Uint8Array): void;
  /** the game has ended (the original closes its window) */
  quit(): void;
  /**
   * `keyboardNames`: what the player's keyboard prints on the key with DirectInput scan code `dik` (as the page
   * knows it), or null when it cannot tell (a key that prints no character, a browser that does not say)
   */
  keyLabel?(dik: number): string | null;
  /**
   * `settingsPageItems`: the page's full screen, for the FULL SCREEN item of SETTINGS: whether the game fills the
   * screen now, and a switch to the other state (which may take a moment). Absent where the page has none.
   */
  fullScreen?: { get(): boolean; toggle(): void };
  /**
   * `settingsPageItems`: the classic page in use, for the EXACTLY AS IN 2008 item of SETTINGS: on for the 2008 game
   * with only its worst bugs corrected (`?2008`, LEGACY), off for `?classic` (RELOADED); `set` changes the setting and
   * goes to that page. Absent where there is no such choice.
   */
  pure2008?: { get(): boolean; set(on: boolean): void };
  /** `backToTodayItem`: leave the 2008 mode for the new menus (the BACK TO TODAY item of the main menu). Absent where there are none. */
  backToToday?(): void;
}

/**
 * `keyboardNames`: characters of keyboards that the game's font does not have, and the letter of the font that
 * looks like each one.
 */
const LOOK_ALIKE: Record<string, string> = {
  '²': '2', '³': '3', '¹': '1', '´': "'", '¨': '"', '°': 'O', 'º': 'O', 'ª': 'A', '¡': '!', '¿': '?', '§': 'S',
  'µ': 'U', '£': 'L', '¤': 'O', '×': 'X', 'Ø': 'O', 'ø': 'O', '«': '<', '»': '>', '¬': '-', '¦': '|', '·': '.',
};

export interface AppOptions {
  /** ticks per second of the frame clock (the reference rig: 6000) */
  frequency?: number;
  /** ticks per frame (100 of 6000 = 1/60 s) */
  ticksPerFrame?: number;
  /** clock value before the first frame */
  startTicks?: number;
  /** the corrections of the original that are switched on (src/game/fixes.ts); none by default */
  fixes?: Partial<Fixes>;
  /**
   * `browserLanguage`: the player's language (the browser's or the TV's) when the game has it, as an index of
   * Languages/lang.txt: 0 ENGLISH, 1 SUOMI, 2 SVENSKA, 3 DEUTSCH, 4 FRANCAIS, 5 ESPANOLA, 6 ITALIANO. Absent (or
   * not one of these) when the game does not have it. Used by a first run only (no Settings.dat): the game is in
   * that language, chosen as on the list (lang.cfg is written) unless lang.cfg holds an earlier choice, which
   * wins, and the menu starts at the main menu instead of the language list.
   */
  language?: number;
  /**
   * The modern pages (src/game/modern.ts): the original's menus are never built; when the game would build them (or
   * quit), `menuRequested` is called and the app idles until `startMatch`. Absent on the classic pages.
   */
  modern?: ModernHooks;
}

/** The 23 sounds in load order, with the number of extra voices (spec: app 4.5). */
export const SOUND_FILES: [string, number][] = [
  ['blop.wav', 0],
  ['drop.wav', 0],
  ['turn.wav', 0],
  ['bomb_drop.wav', 0],
  ['bomb_explode.wav', 0],
  ['bomb_noeffect.wav', 0],
  ['bonus02.wav', 0],
  ['bug_die.wav', 0],
  ['bug_die_red.wav', 0],
  ['bug_die_blue.wav', 0],
  ['bug_die_yello.wav', 0],
  ['bug_laugh_red.wav', 0],
  ['bug_laugh_blue.wav', 0],
  ['bug_laugh_yello.wav', 0],
  ['speedup.wav', 0],
  ['tick.wav', 1],
  ['error.wav', 0],
  ['menumove.wav', 0],
  ['menusel.wav', 0],
  ['levelcomplete.wav', 0],
  ['gameover.wav', 0],
  ['menumusic.wav', 0],
  ['gamemusic.wav', 0],
];

/** Sound indices by name. */
export const SND = {
  BLOP: 0,
  DROP: 1,
  TURN: 2,
  BOMB_DROP: 3,
  BOMB_EXPLODE: 4,
  BOMB_NOEFFECT: 5,
  BONUS: 6,
  BUG_DIE: 7,
  BUG_DIE_RED: 8,
  BUG_DIE_BLUE: 9,
  BUG_DIE_YELLOW: 10,
  BUG_LAUGH_RED: 11,
  BUG_LAUGH_BLUE: 12,
  BUG_LAUGH_YELLOW: 13,
  SPEEDUP: 14,
  TICK: 15,
  ERROR: 16,
  MENU_MOVE: 17,
  MENU_SEL: 18,
  LEVEL_COMPLETE: 19,
  GAME_OVER: 20,
  MENU_MUSIC: 21,
  GAME_MUSIC: 22,
} as const;


const FADE_MIN_ALPHA = 9.999999747378752e-5; // float64 of the original
const FADE_END = 1.0000000116860974e-7; // float64 of the original
const DT_MAX = 0.4000000059604645; // float64 of the original
const DT_FALLBACK = 0.0010000000474974513;
/** DirectInput scan code of the Enter key of the number pad (it sends the same key-down message as Enter) */
const DIK_NUMPADENTER = 0x9c;
const GRAVITY = new Vec2(0.0, 500.0);
const ORIGIN = new Vec2(0.0, 0.0);
/** DSBVOLUME_MIN, hundredths of a decibel: silence */
const SILENT = -10000;

/**
 * `volumeCurve` (D 12): the attenuation of a volume of the settings (0..10000, the slider position p times 100) in
 * hundredths of a decibel: 15 dB less for each halving of the position, `1500 * log2(p / 100)` rounded. 100 is
 * full volume, 50 -15 dB, 25 -30 dB, 10 -50 dB, 1 -100 dB; 0 is silence (the original switches the sound off at 0).
 * The original's is `min(v - 8000, 0)`: p - 80 dB, so that its default 50 is -30 dB and 80 to 100 are all full.
 */
export function curveAttenuation(v: number): number {
  if (v <= 0) return SILENT;
  const a = Math.round(1500 * Math.log2(v / 10000));
  return a > 0 ? 0 : a < SILENT ? SILENT : a;
}

export class CapsuleApp {
  readonly assets: Assets;
  readonly host: Host;
  readonly options: Required<Omit<AppOptions, 'fixes' | 'language' | 'modern'>>;

  // ----------------------------------------------------------------------------- engine application
  /** elapsed game time of the frame in seconds (float32), `app+0x50` */
  dt = f32(9.999999747378752e-6);
  /** game clock in milliseconds, `app+0x54` */
  nowMs = 0;
  /** the frame clock */
  ticks: number;
  private lastTicks: number;
  /** frames produced so far */
  frameCount = 0;
  /** `app+0x168`: frames only run while 1 */
  active = 1;
  /** the picture of the frame (800 x 600), `app+0xdc` */
  readonly backBuffer = new Surface(SW, SH);
  readonly rng = new Rng(1);
  /**
   * Same draw (`sameDrawOn`): the seed every field's own random numbers start from in this level or round (set by
   * `startDraws`, after the game's random numbers were seeded again)
   */
  drawSeed = 0;
  /** pictures between two frames (src/engine/between.ts, `pictureBetween`): the places noted, the picture, the fades */
  readonly between = new Between();
  private readonly betweenPicture = new Surface();
  private readonly fadesApplied: number[] = [];
  /** the last frame filled the screen black (the end of a fade-out) */
  private blanked = false;
  /** the last frame can have pictures between it and the one before (same state, nothing ended) */
  private betweenOk = false;

  // -------------------------------------------------------------------------------- the game's fields
  cheatsOn = 0;
  readonly bugBlueBig = new Surface();
  readonly bugYellowBig = new Surface();
  readonly bugRedBig = new Surface();
  readonly bugBlueSmall = new Surface();
  readonly bugYellowSmall = new Surface();
  readonly bugRedSmall = new Surface();
  readonly capsulesNext = new Surface();
  readonly capsules = new Surface();
  readonly bomber = new Surface();
  readonly bomb = new Surface();
  readonly borders = new Surface();
  readonly logo = new Surface();
  readonly fontSheet = new Surface();
  readonly background = new Surface();
  /** last name typed in a name entry: 26 one-byte characters, NUL-terminated */
  readonly lastName = new Uint8Array(26);
  readonly sound: SoundWave[] = [];
  /** the sound system is started (`soundEngine.hwnd != 0`) */
  soundStarted = false;
  errorText = '';
  readonly font = new Writer();
  readonly particles: ParticleEmitter;
  /** score or time handed from the game to the next state */
  pendingScore = 0;
  pendingLevel = 0;
  /** 0 none, 1 fading in, 2 fading out */
  fadeState = 0;
  fadeLevel = 0;
  fadeSpeed = 0;
  readonly keyboard = new Keyboard();
  /** two slots; `connected` says whether a device is there */
  readonly joystick: [Joystick, Joystick] = [new Joystick(), new Joystick()];
  readonly joyNavTime = [0, 0];
  backgroundIndex = 0;
  /** 1 when there was no Settings.dat at start-up */
  settingsMissing: number;
  readonly language: Language;
  readonly settings = new Settings();
  /** what to create when the fade-out ends: 0 quit, 1 menu, 2 game, 4 menu and web site, 5 interlude, 6 final scene */
  nextState = 1;
  state: AppState | null = null;
  /** 800 x 600 scratch surface (fades, final scene) */
  readonly work = new Surface();
  /** the application has asked to end */
  quitRequested = false;
  private loaded = false;

  /** the corrections of the original that are on in this game (all off: the original, frame for frame) */
  readonly fixes: Fixes;
  /** `languageOnce`: the language list of a first run has been shown */
  languageListShown = false;
  /** `browserLanguage`: the language the page found (AppOptions.language), -1 when none */
  readonly pageLanguage: number;
  /** `browserLanguage`: a first run in a language the page found: the menu does not start with the language list */
  skipLanguageList = false;
  /** `onePressPerKey`: Enter / Esc has acted, and its key has not been seen up since */
  private enterUsed = false;
  private escUsed = false;
  /** `savesAtOnce`: the settings as they were written last (or loaded) */
  private savedBytes: Uint8Array | null = null;

  // ----------------------------------------------------------- the modern pages (src/game/modern.ts) only
  /** the modern menus' hooks; null on the classic pages, where nothing of the modern pages happens */
  modern: ModernHooks | null = null;
  /** the match being played (`startMatch`): what the game reads instead of the settings; null outside one */
  match: Match | null = null;
  /** the match as it was asked for (handed back in the MatchResult) */
  matchAsked: MatchSetup | null = null;
  /** while re-simulating frames (network rollback): nothing reaches the SoundOutput, the voices' model runs on */
  muted = false;
  /** the pads of the last step (`stepPads`): the dialog keys are their edges */
  readonly pads = new Uint8Array(modern.MAX_PLAYERS);
  /**
   * between the voices and the host's output while `modern` is set: what the output heard (`syncSound`). Kept in a
   * holder made with the app, which snapshots leave out whole: what the output heard is never rolled back, and
   * neither is the follower itself, whenever it was made (src/game/modern.ts, snapshotSkip).
   */
  private readonly soundLink: { follower: SoundFollower | null } = { follower: null };
  /** what snapshots leave out, made with the first one */
  private snapshotRules: Set<object> | null = null;
  /**
   * The sound is off (both volumes at 0) but a match needs the voices' model all the same: whether a sound still
   * plays decides some of the game's random numbers (the music), so every machine of a network game must have it.
   * The voices are loaded and nothing is heard (`ensureSoundModel`).
   */
  soundModelOnly = false;

  constructor(assets: Assets, host: Host, options: AppOptions = {}) {
    this.assets = assets;
    this.host = host;
    this.options = {
      frequency: options.frequency ?? 6000,
      ticksPerFrame: options.ticksPerFrame ?? 100,
      startTicks: options.startTicks ?? 1000000,
    };
    this.fixes = { ...ORIGINAL, ...options.fixes };
    this.pageLanguage = options.language ?? -1;
    this.modern = options.modern ?? null;
    this.ticks = this.options.startTicks;
    this.lastTicks = this.ticks;
    const clock = { ticks: () => this.ticks, frequency: this.options.frequency };
    for (let i = 0; i < SOUND_FILES.length; i++) this.sound.push(new SoundWave(i, clock, () => this.soundOutput(clock)));
    this.particles = new ParticleEmitter(this.rng);
    this.language = new Language(this);
    // the constructor of the original ends with these two
    this.settingsMissing = this.settings.load(assets.files['Settings.dat'] ?? null);
    // `boomBudsControls`: Boom Buds' default keys where the player never set any
    if (this.fixes.boomBudsControls) this.settings.boomBudsKeys();
    if (this.fixes.savesAtOnce) this.savedBytes = this.settings.bytes.slice();
    this.seedRandom();
    // the engine then calls OnInit and seeds again (spec: engine-app 8.3)
    this.onInit();
    this.seedRandom();
  }

  // ======================================================================================== the frame

  /**
   * One frame: the engine's UpdateTimer and the game's frame function. Afterwards `backBuffer`
   * holds the picture. `ticks`: the clock ticks since the last frame (default `ticksPerFrame`); the page gives the
   * real time between two refreshes of the display, as the original measured it.
   */
  frame(ticks: number = this.options.ticksPerFrame): void {
    if (this.quitRequested) return;
    this.ticks += ticks;
    const f = this.options.frequency;
    const d = this.ticks - this.lastTicks;
    this.dt = d === 0 ? f32(DT_FALLBACK) : f32(d * (1.0 / f));
    this.nowMs = fistp(this.ticks * (1.0 / (f / 1000.0))) >>> 0;
    if (this.dt > 1.0) this.dt = f32(DT_FALLBACK);
    this.lastTicks = this.ticks;
    // the moving things note where this frame draws them (pictures between two frames, src/engine/between.ts)
    useBetween(this.between);
    this.between.drawing = false;
    this.between.nextFrame();
    this.between.startPicture();
    this.fadesApplied.length = 0;
    this.blanked = false;
    const state = this.state;
    this.onFrame();
    this.between.endPicture(this.backBuffer);
    this.betweenOk = state !== null && this.state === state && this.active !== 0 && !this.blanked && !this.quitRequested;
    if (this.modern) {
      // a frame without a picture (`noPicture`), and the one after it, have no pictures between them and the last
      const skipped = this.noPicture();
      if (skipped || this.skippedPicture) this.betweenOk = false;
      this.skippedPicture = skipped;
    }
    this.frameCount++;
  }

  /**
   * The picture `alpha` of the way from the frame before the last one to the last one: the last frame
   * (`backBuffer`) at 1, and for a screen that refreshes faster than sixty times a second, the moving things in
   * between (src/engine/between.ts). Drawn by the frame's own drawing code; it changes nothing of the game: no
   * position, no random number, no sound. The last frame itself when it changed the state or the screen.
   */
  pictureBetween(alpha: number): Surface {
    const state = this.state;
    if (!(alpha < 1) || !this.betweenOk || state === null) return this.backBuffer;
    const b = this.between;
    const out = this.betweenPicture;
    if (this.modern) {
      // the modern pages: the picture can change size (3 and 4 players)
      const bb = this.backBuffer;
      if (!out.exists || out.width !== bb.width || out.height !== bb.height) out.create(bb.width, bb.height);
    } else if (!out.exists) out.create(SW, SH);
    useBetween(b);
    b.drawing = true;
    b.alpha = alpha > 0 ? alpha : 0;
    b.startPicture();
    try {
      // what the state does not draw again stays as the frame has it
      out.pixels.set(this.backBuffer.pixels);
      state.draw(out);
      this.particles.drawOffset(out, ORIGIN);
      this.drawTexts(out, this.dt);
      for (const a of this.fadesApplied) this.fadeOnto(out, a);
      b.endPicture(out);
    } finally {
      b.drawing = false;
    }
    return out;
  }

  /** OnFrame */
  private onFrame(): void {
    // --- input (spec: app 5.1)
    const now = this.nowMs;
    this.keyboard.update(now);
    if (this.fixes.onePressPerKey) {
      // a key that is seen up may act again at its next key-down message (see onKeyDown)
      if (this.keyboard.isKeyDown(DIK.RETURN) === 0 && this.keyboard.isKeyDown(DIK_NUMPADENTER) === 0) this.enterUsed = false;
      if (this.keyboard.isKeyDown(DIK.ESCAPE) === 0) this.escUsed = false;
    }
    const wantsNav = this.state ? this.state.acceptsJoyNav() : 0;
    // the modern pages give the game pads (`stepPads`), never joysticks
    for (let i = 0; i < (this.modern ? 0 : 2); i++) {
      const joy = this.joystick[i];
      if (!joy.connected) {
        joy.clear();
        continue;
      }
      const ok = joy.update(now);
      const s = joy.getState();
      if (ok !== 1) {
        joy.clear();
        continue;
      }
      if (((now - this.joyNavTime[i]) >>> 0) > 100) {
        if (wantsNav !== 0) {
          if (s.lY < 0) this.onKeyDown(VK.UP);
          if (s.lY > 0) this.onKeyDown(VK.DOWN);
          if (s.buttons[0] !== 0 || s.buttons[(joy.buttonCount - 1) & 0x7f] !== 0) this.onKeyDown(VK.RETURN);
          if (s.buttons[1] !== 0) this.onKeyDown(VK.ESCAPE);
        }
        if (s.buttons[2] !== 0) this.onKeyDown(VK.ESCAPE);
        this.joyNavTime[i] = now;
      }
    }

    // --- update, draw, what the state's result means (5.2, 3.2)
    if (this.dt > DT_MAX) this.dt = f32(0.4);
    const dt = this.dt;
    if (this.state) {
      const r = this.state.update(dt);
      this.state.draw(this.backBuffer);
      if (r === 2) {
        this.nextState = 0;
        this.startFadeOut(3.0);
      } else if (r === 0) {
        this.sound[SND.MENU_MUSIC].stop(0);
        this.sound[SND.GAME_MUSIC].stop(0);
        const id = this.state.getId();
        if (id === STATE_INTRO) {
          this.backBuffer.setClipRect(null);
          this.backBuffer.fill(0);
          if (this.startMenu() !== 1) {
            this.errorText = 'Out of memory.';
            this.quit();
            return;
          }
          this.nextState = 1;
          this.startFadeIn(3.0);
        } else if (id === STATE_MENU || id === STATE_INTERLUDE) {
          this.nextState = 2;
          this.startFadeOut(3.0);
        } else if (id === STATE_FINAL) {
          this.nextState = 1;
          this.startFadeOut(3.0);
        } else if (id === STATE_GAME) {
          this.nextState = this.state.nextState;
          this.startFadeOut(3.0);
        }
      }
    }
    if (this.active !== 0) {
      if (this.state && this.state.getId() !== STATE_FINAL) this.particles.applyForce(GRAVITY, dt);
      this.particles.update(dt);
      // a re-simulated frame of a match (`noPicture`) does not draw what only the picture shows
      if (!this.noPicture()) {
        this.particles.drawOffset(this.backBuffer, ORIGIN);
        this.drawTexts(this.backBuffer, dt);
      }
      this.updateFade();
      if (this.quitRequested) return;
    }

    // --- music: the last random number of the frame (5.4)
    if (this.state) {
      const id = this.state.getId();
      let m: SoundWave | null;
      if (this.modern) {
        // the modern pages: also the menu music while their menus are shown (`setMenuMusic`)
        const i = modern.musicNow(this);
        m = i < 0 ? null : this.sound[i];
      } else m = id === STATE_GAME ? this.sound[SND.GAME_MUSIC] : id === STATE_MENU ? this.sound[SND.MENU_MUSIC] : null;
      if (this.fixes.musicVolume) {
        // `musicVolume`: with the music volume at 0 the music is never started; its number is drawn all the
        // same, as the original draws it every frame when the sound is off
        // same, unheard, in a network match (src/game/modern.ts): whether the music plays decides the random numbers
        // drawn, and every machine must draw the same, whatever its volume
        if (m && m.isPlaying(0) === 0 && this.rng.int(0, 3500) === 0 && (this.settings.musicVolume !== 0 || this.match?.seed !== undefined)) m.play(0, 0, 0);
      } else if (m && m.isPlaying(0) === 0 && this.rng.int(0, 3500) === 0) m.play(0, 0, 0);
    }

    // The original writes Settings.dat when it exits and after a name entry, nowhere else. With `savesAtOnce`:
    // at the end of every frame in which the settings (options, keys, tables) are not what was written last.
    if (this.fixes.savesAtOnce && this.savedBytes) {
      const b = this.settings.bytes;
      const saved = this.savedBytes;
      for (let i = 0; i < b.length; i++) {
        if (b[i] !== saved[i]) {
          this.saveSettings();
          break;
        }
      }
    }
  }

  /** The frame-rate text (F12) and CHEATS ON, over everything but the fade. */
  private drawTexts(target: Surface, dt: number): void {
    if (this.settings.showFps !== 0) {
      const fps = 0.0 < dt ? f32(1.0 / dt) : 0.0;
      const text = 'FPS:' + fps.toFixed(2);
      // the modern pages: the picture can be wider (3 and 4 players)
      const W = this.modern ? target.width : SW;
      const H = this.modern ? target.height : SH;
      const x = W - this.font.textWidth(text);
      const y = H - (this.font.lineSpacing + this.font.cellH);
      this.font.drawText(x, y, target, text, 1);
    }
    if (this.cheatsOn === 1) this.font.drawText(0, 0, target, 'CHEATS ON', 1);
  }

  // ============================================================================== keys and activation

  /** OnKeyDown: a WM_KEYDOWN virtual key. F12 switches the frame-rate text. */
  onKeyDown(vk: number): void {
    if (this.fixes.onePressPerKey && (vk === VK.RETURN || vk === VK.ESCAPE)) {
      // The original takes every key-down message, also the ones the system repeats while a key is held: a
      // held Enter runs through the screens. Here Enter and Esc act once, and again only after a frame has
      // seen the key up. (Messages that come without a held key, as a joystick's, pass as before.)
      if (vk === VK.RETURN) {
        if (this.enterUsed) return;
        this.enterUsed = true;
      } else {
        if (this.escUsed) return;
        this.escUsed = true;
      }
    }
    if (vk === VK.F12) this.settings.showFps = this.settings.showFps === 0 ? 1 : 0;
    else if (this.state) this.state.onKeyDown(vk);
  }

  /** OnChar: a WM_CHAR character. */
  onChar(ch: number): void {
    if (this.state && ((ch - 1) & 0xffff) <= 0xfd) this.state.onChar(ch);
  }

  // The mouse: the correction `mouseMenus` (the original has no mouse). The page hands it to the game as
  // messages, between frames as it hands the keys (MOUSE_* of src/game/menu/capsuleMenu.ts, in the coordinates of
  // the 800 x 600 picture). The menus, the game while a dialog is up and the scenes act on them through what the
  // keys do (Enter, Esc, Up and Down arrive at onKeyDown as the keyboard's do), so that the game stays a function
  // of its inputs; during play and in the intro nothing takes the mouse.

  /** `mouseMenus`: the state, if it takes the mouse now. */
  private mouseTaker(): MouseTaker | null {
    if (!this.fixes.mouseMenus || this.quitRequested || !this.state) return null;
    const s = this.state as AppState & Partial<MouseTaker>;
    if (!s.onMouse || !s.wantsMouse || !s.mouseOver) return null;
    return s.wantsMouse() ? (s as AppState & MouseTaker) : null;
  }

  /** `mouseMenus`: a mouse message (MOUSE_*) at (x, y) of the picture. Without the correction: nothing. */
  onMouse(kind: number, x: number, y: number): void {
    this.mouseTaker()?.onMouse(kind, x, y);
  }

  /** `mouseMenus`: the web address written at (x, y) of the picture (a link of a menu), or null. Reads only. */
  linkAt(x: number, y: number): string | null {
    return this.mouseTaker()?.linkAt?.(x, y) ?? null;
  }

  /** `mouseMenus`: the mouse acts now: the page shows its cursor. */
  wantsMouse(): boolean {
    return this.mouseTaker() !== null;
  }

  /** `mouseMenus`: (x, y) of the picture is on what the mouse acts on (a panel): a double click there is no full-screen switch. */
  mouseOver(x: number, y: number): boolean {
    const s = this.mouseTaker();
    return !!s && s.mouseOver(x, y);
  }

  /**
   * OnActivate: `code` 1 = the game lost the screen (the original: focus lost or minimised), 3 = it
   * is back. While inactive the host calls no frame. Losing the screen during play opens the pause panel.
   */
  onActivate(code: number): void {
    this.active = code === 1 ? 0 : 1;
    this.lastTicks = this.ticks; // SetActive resets the frame timer
    if (code === 1) {
      const s = this.state as (AppState & { pause?: (on: number) => void }) | null;
      if (s && s.getId() === STATE_GAME && s.pause) s.pause(1);
    }
  }

  // ==================================================================================== state machine

  /** OnInit */
  private onInit(): void {
    this.work.create(SW, SH);
    const intro = new Intro();
    this.state = intro;
    if (intro.start(this, ['intro2.gif'], () => this.loadAll()) === 1) return;
    // the intro could not be set up: start without it
    intro.shutdown();
    this.state = null;
    if (this.loadAll() !== 1) return;
    if (this.startMenu() !== 1) return;
    this.startFadeIn(3.0);
  }

  /** StartMenu */
  startMenu(): number {
    if (this.modern) {
      // the modern pages: their own menus instead of the original's
      modern.enterIdle(this, null);
      return 1;
    }
    if (this.state) {
      this.state.shutdown();
      this.state = null;
    }
    const s = this.settings;
    const menu = new MenuSystem();
    this.state = menu;
    if (s.startLevel > 20) s.startLevel = 20;
    if (s.p1Level > 20) s.p1Level = 20;
    if (s.p2Level > 20) s.p2Level = 20;
    const r = menu.init(this);
    if (r === 1) {
      this.nextState = 1;
      return 1;
    }
    this.errorText = 'Out of memory.';
    return r;
  }

  /** StartGame */
  startGame(): void {
    if (this.state) {
      this.state.shutdown();
      this.state = null;
    }
    let game: TheGame;
    if (this.match && this.match.players > 2) {
      // the modern pages: 3 and 4 players on a wider picture (src/game/play/partyGame.ts)
      this.setPictureSize(modern.PARTY_W, modern.PARTY_H);
      game = new PartyGame();
    } else {
      if (this.modern) this.setPictureSize(SW, SH);
      game = new TheGame();
    }
    this.state = game;
    game.init(this);
  }

  /** StartFadeOut */
  startFadeOut(speed: number): void {
    if (this.fadeState === 0) {
      this.fadeState = 2;
      this.fadeLevel = 1.0;
      this.fadeSpeed = f32(speed);
    }
  }

  /** StartFadeIn */
  startFadeIn(speed: number): void {
    if (this.fadeState === 0) {
      this.fadeState = 1;
      this.fadeLevel = 0.0;
      this.fadeSpeed = f32(speed);
    }
  }

  /** FadeScreen: darken the whole frame; alpha 1 leaves it as it is. */
  fadeScreen(alpha: number): void {
    if (this.noPicture()) return;
    // noted, for the pictures between this frame and the next (`pictureBetween`)
    this.fadesApplied.push(alpha);
    this.fadeOnto(this.backBuffer, alpha);
  }

  private fadeOnto(target: Surface, alpha: number): void {
    alpha = f32(alpha);
    if (alpha > 1.0) alpha = 1.0;
    else if (alpha < FADE_MIN_ALPHA) alpha = 0.0;
    this.work.blit(0, 0, target, null, 0);
    this.work.fade(null, ftol(alpha * 255.0));
    target.blit(0, 0, this.work, null, 0);
  }

  /** UpdateFade */
  private updateFade(): void {
    const dt = this.dt;
    if (this.fadeState === 1) {
      this.fadeScreen(this.fadeLevel);
      this.fadeLevel = f32(this.fadeSpeed * dt + this.fadeLevel);
      if (1.0 < this.fadeLevel) {
        this.fadeLevel = 1.0;
        this.fadeScreen(1.0);
        this.fadeState = 0;
      }
    } else if (this.fadeState === 2) {
      this.fadeScreen(this.fadeLevel);
      this.fadeLevel = f32(this.fadeLevel - this.fadeSpeed * dt);
      if (this.fadeLevel < FADE_END) {
        this.fadeLevel = 0.0;
        this.fadeState = 0;
        this.backBuffer.fill(0, null);
        this.blanked = true;
        switch (this.nextState) {
          case 0:
            if (this.modern) {
              // the modern pages: EXIT GAME in the pause panel goes back to their menus
              modern.enterIdle(this, 'quit');
              break;
            }
            this.quit();
            return;
          case 1:
            this.startMenu();
            this.startFadeIn(3.0);
            break;
          case 2:
            this.startGame();
            this.startFadeIn(3.0);
            break;
          case 5:
          case 6: {
            if (this.state) {
              this.state.shutdown();
              this.state = null;
            }
            const scene = new FinalScene();
            this.state = scene;
            scene.start(this, this.nextState);
            this.startFadeIn(3.0);
            break;
          }
          default:
            break;
        }
      }
    }
  }

  /** Quit (in the engine) and OnShutdown: save the settings and stop. */
  quit(): void {
    if (this.quitRequested) return;
    this.quitRequested = true;
    this.saveSettings();
    if (this.state) {
      this.state.shutdown();
      this.state = null;
    }
    this.stopSound();
    this.host.quit();
  }

  /**
   * `keyboardNames`: the name the controls screen gives the key with scan code `dik`: what the player's keyboard
   * prints on it (Host.keyLabel), in capitals, each character one the font has or one that looks like it; null
   * when the page cannot tell or the font has nothing like it (the game's own name is shown then).
   */
  keyboardName(dik: number): string | null {
    const label = this.host.keyLabel?.(dik);
    if (!label) return null;
    let out = '';
    for (const ch of label) {
      const up = ch.toUpperCase();
      let c = up.length === 1 ? up : ch;
      if (!this.font.hasGlyph(c.charCodeAt(0))) c = LOOK_ALIKE[c] ?? LOOK_ALIKE[ch] ?? '';
      if (c === '' || !this.font.hasGlyph(c.charCodeAt(0))) return null;
      out += c;
    }
    return out === '' ? null : out;
  }

  /** SaveSettings */
  saveSettings(): void {
    this.host.saveFile('Settings.dat', this.settings.save());
    if (this.savedBytes) this.savedBytes.set(this.settings.bytes);
  }

  // ========================================================================================== loading

  /** LoadAll: called by the intro; everything is loaded within one frame. */
  loadAll(): number {
    let r = this.language.init();
    if (r !== 1) {
      this.errorText = 'Failed to load language file.';
      return r;
    }
    if (this.language.nameCount === 0) {
      this.errorText = 'No languages found inside language file.';
      return 4;
    }
    if (this.fixes.browserLanguage && this.settingsMissing !== 0 && this.language.has(this.pageLanguage)) {
      // `browserLanguage`: a first run, and the page found the player's language among the game's. It is chosen
      // as on the list (lang.cfg is written), unless lang.cfg holds an earlier choice, which wins; either way the
      // menu starts at the main menu, not at the list.
      if (this.language.cfgMissing !== 0) this.language.setLanguage(this.pageLanguage);
      this.skipLanguageList = true;
    }
    r = this.loadGameGraphics();
    if (r !== 1) return r;
    this.particles.init(500, 0);
    if (this.fixes.musicVolume) {
      // `musicVolume`: the sound system stays off only when the effects and the music are both at 0
      if (this.settings.volume !== 0 || this.settings.musicVolume !== 0) this.startSound();
    } else if (this.settings.volume !== 0) this.startSound();
    this.loaded = true;
    return 1;
  }

  private picture(name: string, into: Surface, scale = 1): number {
    const p = this.assets.pictures[name];
    if (!p) return 8;
    if (scale === 1) {
      const s = Surface.fromRgba(p.width, p.height, p.rgba, name);
      into.create(p.width, p.height);
      into.pixels.set(s.pixels);
    } else {
      // the backgrounds: 400 x 300 enlarged to the screen, every pixel doubled (spec: system-behaviour 3)
      into.create(p.width * scale, p.height * scale);
      const W = into.width;
      for (let y = 0; y < into.height; y++) {
        const sy = Math.floor(y / scale);
        for (let x = 0; x < W; x++) {
          const j = (sy * p.width + Math.floor(x / scale)) * 4;
          into.pixels[y * W + x] = (p.rgba[j] << 16) | (p.rgba[j + 1] << 8) | p.rgba[j + 2];
        }
      }
    }
    into.name = name;
    return 1;
  }

  /** LoadGameGraphics */
  loadGameGraphics(): number {
    this.errorText = 'Failed to load image.';
    let r = this.picture('font.gif', this.fontSheet);
    if (r !== 1) return r;
    this.fontSheet.setColorKeyFromPixel(0, 0);
    this.fontSheet.setFrameSize(this.fontSheet.width >> 4, this.fontSheet.height >> 4);
    this.font.release();
    // the two corrections of the text (both false: the original's glyphs and centring)
    this.font.fullGlyphs = this.fixes.fullGlyphs;
    this.font.centredTexts = this.fixes.centredTexts;
    this.font.init(this.fontSheet);
    this.font.letterSpacing = 0;
    this.font.spaceWidth = this.fontSheet.width >> 4;
    if ((r = this.loadBugSheet(this.bugBlueBig, this.bugBlueSmall, 'Bug_Blue.gif')) !== 1) return r;
    if ((r = this.loadBugSheet(this.bugRedBig, this.bugRedSmall, 'Bug_Red.gif')) !== 1) return r;
    if ((r = this.loadBugSheet(this.bugYellowBig, this.bugYellowSmall, 'Bug_Yello.gif')) !== 1) return r;
    if ((r = this.picture('Capsules.gif', this.capsules)) !== 1) return r;
    this.capsules.setColorKeyFromPixel(0, 0);
    this.capsules.setFrameSize(24, 24);
    if ((r = this.picture('Bomb.gif', this.bomb)) !== 1) return r;
    if ((r = this.picture('Bomber.gif', this.bomber)) !== 1) return r;
    this.bomb.setColorKeyFromPixel(0, 0);
    this.bomb.setFrameSize(Math.trunc(this.bomb.width / 5), 24);
    this.bomber.setColorKeyFromPixel(0, 0);
    this.bomber.setFrameSize(24, 24);
    if ((r = this.picture('borders.gif', this.borders)) !== 1) return r;
    this.borders.setColorKeyFromPixel(0, 0);
    if ((r = this.picture('logo.gif', this.logo)) !== 1) return r;
    this.logo.setColorKeyFromPixel(0, 0);
    if ((r = this.picture('Capsules_Next.gif', this.capsulesNext)) !== 1) return r;
    this.capsulesNext.setColorKeyFromPixel(0, 0);
    this.capsulesNext.setFrameSize(Math.trunc(this.capsulesNext.width / 3), Math.trunc(this.capsulesNext.height / 2));
    if ((r = this.picture('frame1.jpg', this.background, 2)) !== 1) return r;
    this.backgroundIndex = 0;
    return 1;
  }

  /** LoadBugSheet: the 400 x 120 sheet and its 240 x 72 reduction. */
  private loadBugSheet(big: Surface, small: Surface, name: string): number {
    const r = this.picture(name, big);
    if (r !== 1) return r;
    big.setColorKeyFromPixel(0, 0);
    big.setFrameSize(40, 40);
    small.create(240, 72);
    small.stretchBlit(null, big, null, 0);
    small.setColorKeyFromPixel(0, 0);
    small.setFrameSize(24, 24);
    return 1;
  }

  /** LoadBackground: `frame<index + 1>.jpg` into `background`, unless it is there already. */
  loadBackground(index: number): Surface {
    if (index !== this.backgroundIndex && index >>> 0 < 4) {
      if (this.picture(`frame${index + 1}.jpg`, this.background, 2) === 1) this.backgroundIndex = index;
    }
    return this.background;
  }

  /** A picture of the skin archive on a surface of its own (the intro's picture). */
  loadPicture(name: string): Surface | null {
    const s = new Surface();
    return this.picture(name, s) === 1 ? s : null;
  }

  // =========================================================================================== sounds

  /** StartSound */
  startSound(): number {
    this.soundStarted = true;
    this.loadSounds();
    return 1;
  }

  /** LoadSounds */
  private loadSounds(): void {
    for (let i = 0; i < SOUND_FILES.length; i++) {
      const file = this.assets.sounds[SOUND_FILES[i][0]];
      if (file) this.sound[i].load(decodeWav(file), SOUND_FILES[i][1]);
    }
    if (this.fixes.musicVolume) {
      // `musicVolume`: the effects at the sound volume, the two music tracks at the music volume
      this.setEffectsVolume(this.settings.volume);
      this.setMusicVolume(this.settings.musicVolume);
    } else this.applyVolume(this.settings.volume);
  }

  /** PlaySound: cut the sound and play it from its start. */
  playSound(i: number): void {
    this.sound[i].replay(0, 0, 0);
  }

  /** PlaySoundNoRestart */
  playSoundNoRestart(i: number): void {
    this.sound[i].play(0, 0, 0);
  }

  /** ApplyVolume: `v` is the settings value 0..10000. */
  applyVolume(v: number): void {
    let a: number;
    if (this.fixes.volumeCurve) {
      // `volumeCurve`: 15 dB less for each halving of the slider position (0: silence)
      a = curveAttenuation(v);
    } else {
      a = v - 8000;
      if (a > 0) a = 0;
    }
    for (let i = 0; i < this.sound.length; i++) this.sound[i].setVolume(a, 0);
    this.sound[SND.TICK].setVolume(a, 0);
    this.sound[SND.TICK].setVolume(a, 1);
  }

  /**
   * `musicVolume`: the attenuation (hundredths of a decibel) of a volume of the settings (0..10000), 0 being
   * silence: above 0 the original's `min(v - 8000, 0)`, or the curve of `volumeCurve`.
   */
  attenuation(v: number): number {
    if (this.fixes.volumeCurve) return curveAttenuation(v);
    if (v <= 0) return SILENT;
    const a = v - 8000;
    return a > 0 ? 0 : a;
  }

  /**
   * `musicVolume`: every sound but the two music tracks at volume `v` (0..10000 as in the settings, 0 is
   * silence), the tick's second voice included as in ApplyVolume.
   */
  setEffectsVolume(v: number): void {
    const a = this.attenuation(v);
    for (let i = 0; i < this.sound.length; i++) {
      if (i !== SND.MENU_MUSIC && i !== SND.GAME_MUSIC) this.sound[i].setVolume(a, 0);
    }
    this.sound[SND.TICK].setVolume(a, 1);
  }

  /** `musicVolume`: the menu music and the game music at volume `v` (0..10000 as in the settings, 0 is silence). */
  setMusicVolume(v: number): void {
    const a = this.attenuation(v);
    this.sound[SND.MENU_MUSIC].setVolume(a, 0);
    this.sound[SND.GAME_MUSIC].setVolume(a, 0);
  }

  /**
   * `musicVolume`: the two volumes of the settings, as Enter on the SOUND VOLUME screen sets them (the
   * original's: StopSound at 0, otherwise ApplyVolume). With the effects and the music both at 0 the sound system
   * is switched off, as the original's one volume at 0 does; music at 0 is stopped, and the application does not
   * start it again while its volume is 0.
   */
  applyVolumes(): void {
    const st = this.settings;
    if (st.volume === 0 && st.musicVolume === 0) {
      this.stopSound();
      return;
    }
    this.setEffectsVolume(st.volume);
    this.setMusicVolume(st.musicVolume);
    if (st.musicVolume === 0) {
      this.sound[SND.MENU_MUSIC].stop(0);
      this.sound[SND.GAME_MUSIC].stop(0);
    }
  }

  /** ReleaseSounds */
  releaseSounds(): void {
    for (const w of this.sound) w.releaseVoices();
  }

  /** StopSound */
  stopSound(): void {
    this.releaseSounds();
    this.soundStarted = false;
  }

  // ============================================================== the modern pages (src/game/modern.ts)

  /** Where the voices are heard: nowhere while `muted`; on the modern pages through the follower (`syncSound`). */
  private soundOutput(clock: { ticks(): number; frequency: number }): SoundOutput {
    if (this.muted || this.soundModelOnly) return silentOutput;
    if (this.modern) return (this.soundLink.follower ??= new SoundFollower(() => this.host.sound ?? silentOutput, clock));
    return this.host.sound ?? silentOutput;
  }

  /** the last frame drew no picture (`noPicture`) */
  private skippedPicture = false;

  /**
   * The modern pages: a muted frame of a match is a re-simulated one (network rollback), whose picture nobody sees:
   * it draws only what the frames after it read (the game's own picture of its panels, the moving stars of a pause),
   * not the screen's picture, the particles nor the fades. `backBuffer` is then not this frame's picture: a frame to
   * be shown must not be muted. (tests/modern-snapshot.test.ts: the same games and pictures with and without it)
   */
  noPicture(): boolean {
    return this.muted && this.match !== null;
  }

  /** The modern pages: the voices' model, also with the sound off (`soundModelOnly`). */
  ensureSoundModel(): void {
    if (this.sound.every((w) => w.voiceCount > 0)) return;
    this.soundModelOnly = true;
    this.loadSounds();
  }

  /** The modern pages: the picture's size (800 x 600, or 1440 x 810 for 3 and 4 players). */
  setPictureSize(w: number, h: number): void {
    if (this.backBuffer.width === w && this.backBuffer.height === h) return;
    this.backBuffer.create(w, h);
    this.work.create(w, h);
    this.betweenOk = false;
  }

  /** The modern pages: the frame clock starts again from `ticks` (no time has passed). */
  resetFrameClock(): void {
    this.lastTicks = this.ticks;
    this.enterUsed = false;
    this.escUsed = false;
  }

  /** The modern pages: a match with these choices, faded in from black. Settings.dat is not written. */
  startMatch(setup: MatchSetup): void {
    modern.beginMatch(this, modern.checkedSetup(setup));
  }

  /** The modern pages: one frame (1/60 s) with these pads (one byte per player, left to right: modern.PAD). */
  stepPads(pads: Uint8Array): void {
    modern.applyPads(this, pads);
    this.frame(this.options.ticksPerFrame);
  }

  /** The modern pages: the intro ends now (the game loads first). */
  skipIntro(): void {
    const s = this.state as (AppState & { skip?: () => void }) | null;
    if (s && s.getId() === STATE_INTRO && s.skip) s.skip();
  }

  /**
   * The modern pages: everything the next frames depend on (src/game/modern.ts). `recycle`: a snapshot of this app
   * that is no longer needed (the oldest of a ring); its memory is reused, which makes saving faster.
   */
  saveState(recycle?: Snapshot): Snapshot {
    this.snapshotRules ??= modern.snapshotSkip(this, []);
    return modern.saveSnapshot(this, this.snapshotRules, recycle);
  }

  /** The modern pages: back to a snapshot of this app. The next frame draws the picture. */
  loadState(s: Snapshot): void {
    modern.loadSnapshot(this, s);
    // the background picture the snapshot's game drew from
    const want = `frame${this.backgroundIndex + 1}.jpg`;
    if (this.background.name !== want) this.picture(want, this.background, 2);
    this.betweenOk = false;
  }

  /** The modern pages: the game's pause panel is up (BACK during play). */
  paused(): boolean {
    const s = this.state as (AppState & { dlgPause?: unknown }) | null;
    return !!s && s.getId() === STATE_GAME && !!s.dlgPause;
  }

  /** The modern pages: a hash of the game's rules state (src/game/modern.ts). */
  checksum(): number {
    return modern.gameChecksum(this);
  }

  /** The modern pages: what is heard follows the voices' model again (after muted frames or a loadState). */
  syncSound(): void {
    const f = this.soundLink.follower;
    if (!this.muted && f) f.follow(this.sound);
  }

  /** The modern pages, while their menus are shown: the menu music on or off (`now`: start it at once). */
  setMenuMusic(on: boolean, now = false): void {
    modern.setMenuMusic(this, on, now);
  }

  /** The modern pages: the two volume sliders of SOUND VOLUME, 0..100. */
  volumes(): { effects: number; music: number } {
    return modern.volumes(this);
  }

  /** The modern pages: what Enter on SOUND VOLUME does with these slider positions (0..100); saves. */
  setVolumes(effects: number, music: number): void {
    modern.setVolumes(this, effects, music);
  }

  /** The modern pages: a language of the list (lang.cfg written). */
  setLanguage(n: number): boolean {
    return modern.setLanguage(this, n);
  }

  languageNames(): string[] {
    return this.language.names.slice();
  }

  languageIndex(): number {
    return this.language.current;
  }

  /** A string of the current language file (with the corrections of `translations` when that is on). */
  text(i: number): string {
    return this.language.get(i);
  }

  bestScores(): BestScore[] {
    return modern.bestScores(this);
  }

  bestTimes(level: number): BestTime[] {
    return modern.bestTimes(this, level);
  }

  bestRank(result: MatchResult): number {
    return modern.bestRank(this, result);
  }

  recordBest(result: MatchResult, name: string | null): number {
    return modern.recordBest(this, result, name);
  }

  /** The name typed last in a name entry. */
  lastNameTyped(): string {
    return modern.lastName(this);
  }

  // ========================================================================================== helpers

  /**
   * SeedRandom: srand(GetTickCount()). Besides start-up, the original does this at every level start
   * and whenever the SETTINGS screen is built; the remake does it at the same moments.
   */
  seedRandom(): void {
    const m = this.match;
    if (m && m.seed !== undefined) {
      // a network match (src/game/modern.ts): the same numbers on every machine, from the match's seed and the
      // game clock (which every machine starts at the same value)
      this.rng.seed((m.seed + Math.imul(this.nowMs, 0x9e3779b1)) >>> 0);
      return;
    }
    this.rng.seed(this.host.tickCount());
  }

  /** Burst: `count` particles around (x, y). */
  burst(x: number, y: number, radius: number, count: number): void {
    const P = [0.5, f32(radius), 65.0, f32(0.30000001192092896), f32(0.30000001192092896), 1.0, 0, 0, 0, 0, 1.0, 1.0, 1.0];
    this.particles.emit(count, new Vec2(x | 0, y | 0), new Vec2(0, 0), P);
  }

  /**
   * Same draw: every field draws its bugs, its capsules and its rewards from random numbers of its own, all started
   * from the same seed at each level or round (src/game/play/playground.ts, `Playground.draws`). On in a match of
   * two to four players of the modern pages that asked for it (`MatchSetup.sameDraw`), and in the original menus'
   * two-player game with SAME DRAW on (correction `sameDrawOption`), and in a one-player match with a seed (the modern
   * menus' daily challenge: everybody who plays it that day gets the same bugs and capsules). Off, everything comes
   * from `rng` as in the original.
   */
  sameDrawOn(): boolean {
    const m = this.match;
    if (m) return m.sameDraw === true && (m.players >= 2 || m.seed !== undefined);
    return this.fixes.sameDrawOption && this.settings.sameDraw && this.settings.players === 2;
  }

  /**
   * Same draw: the seed of this level's or round's field streams, made from the game's random numbers as they were
   * just seeded (none is drawn: the game's own sequence is not moved). Every machine of a network game seeds them
   * alike, so it gets the same seed.
   */
  startDraws(): void {
    let x = (this.rng.current ^ 0x5bd1e995) >>> 0;
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    this.drawSeed = (x ^ (x >>> 16)) >>> 0;
  }

  /** RandomBugColour: one random number (from `rng`, the game's, unless a field's own is given: same draw). */
  randomBugColour(rng: Rng = this.rng): number {
    const r = rng.int(1, 3);
    return r === 1 ? RED : r === 2 ? YELLOW : BLUE;
  }

  /** SplitTime: milliseconds to [minutes, seconds, hundredths], unsigned 32-bit arithmetic. */
  splitTime(ms: number): [number, number, number] {
    ms >>>= 0;
    const min = Math.floor(ms / 60000);
    const sec = (Math.floor(ms / 1000) - min * 60) >>> 0;
    const hundredths = (Math.floor(ms / 10) - (sec + min * 60) * 100) >>> 0;
    return [min, sec, hundredths];
  }

  /**
   * DrawFrame: a dark box with a border from borders.gif (yellow, red or blue by `colourId`).
   * spec: menus 3.2.
   */
  drawFrame(surface: Surface, x: number, y: number, w: number, h: number, colourId: number): void {
    const sheet = this.borders;
    const ty = colourId >>> 0 === YELLOW ? 0 : colourId >>> 0 === RED ? 24 : 48;
    const tile = (l: number): Rect => ({ left: l, top: ty, right: l + 24, bottom: ty + 24 });
    surface.fill(0x101010, { left: x, top: y, right: x + w, bottom: y + h });
    if (w - 24 > 24) {
      const n = Math.floor(((w - 49) >>> 0) / 24) + 1;
      for (let k = 1; k <= n; k++) {
        const px = x + 24 * k;
        surface.blit(px, y, sheet, tile(24), 0);
        surface.blit(px, y + h - 24, sheet, tile(24), 0);
      }
    }
    if (h - 24 > 24) {
      const n = Math.floor(((h - 49) >>> 0) / 24) + 1;
      for (let k = 1; k <= n; k++) {
        const py = y + 24 * k;
        surface.blit(x, py, sheet, tile(72), 0);
        surface.blit(x + w - 24, py, sheet, tile(72), 0);
      }
    }
    surface.blit(x, y, sheet, tile(0), 0);
    surface.blit(x + w - 24, y, sheet, tile(48), 0);
    surface.blit(x + w - 24, y + h - 24, sheet, tile(96), 0);
    surface.blit(x, y + h - 24, sheet, tile(120), 0);
  }
}
