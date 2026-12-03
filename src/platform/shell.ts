// The game in a browser page: loads the game's files, creates the game (src/game/app.ts), runs it at sixty frames
// a second on every screen, shows a picture at every refresh of the screen, feeds it keyboard, gamepads and touch,
// plays its sounds, keeps its settings. Everything the game itself does is in src/game and src/engine and knows
// nothing of the browser.

import { decodeWav, type Pcm } from '../engine/wav.ts';
import { CapsuleApp, SOUND_FILES, SH, SW, type Assets, type Host, type PictureData } from '../game/app.ts';
import { fixesFrom, LEGACY, RELOADED } from '../game/fixes.ts';
import { browserGameLanguage } from './language.ts';
import { STATE_GAME } from '../game/state.ts';
import type { WebSound } from './audio.ts';
import { pageSound } from './androidSound.ts';
import { Display } from './display.ts';
import { anyPadButton, pollGamepads } from './gamepads.ts';
import { charOf, codeOf, codeOfDik, dikOf, printsCharacter, vkOf } from './keys.ts';
import { md5 } from './md5.ts';
import { MouseMenus } from './mouse.ts';
import { showModeBar } from './modeBar.ts';
import { pageOf, setPure2008, toNewMenus } from './modes.ts';
import { decodePng } from './png.ts';
import { isTouchDevice, TouchControls } from './touch.ts';
import type { MatchResult } from '../game/modern.ts';

/**
 * The modern page (src/menu/modernPage.ts): it takes the keys, the touch buttons and the frames, and shows its own
 * menus. Absent on the classic pages (`?classic`, `?2008`), whose input stays the shell's own.
 */
export interface PageDriver {
  /** the game's picture is shown (not while the modern menus are) */
  readonly drawsCanvas: boolean;
  /** a network match runs: hiding the page does not pause the game (every machine must play the same inputs) */
  readonly networked: boolean;
  onKey(e: KeyboardEvent, code: string, down: boolean): void;
  touchKey(code: string, down: boolean): void;
  /** a tap or a click on the page */
  pointer(): void;
  /** one frame of the game */
  step(): void;
  /** once per refresh of the screen, `dt` seconds after the last */
  displayFrame(dt: number): void;
  backMeans(): 'back' | 'pause';
  menuRequested(result: MatchResult): void;
}

/** The page of the address: the modern menus by default; `?classic`, `?2008` (and `?fixes=`) are the classic pages. */
export function modernPage(search = location.search): boolean {
  const q = new URLSearchParams(search);
  return !q.has('classic') && !q.has('2008') && !q.has('fixes');
}

/** A frame of the game: a sixtieth of a second, on every screen (milliseconds). */
const STEP_MS = 1000 / 60;
/** Further behind than this (the page was held up), the lost time is dropped: the game does not race to catch up. */
const MAX_BEHIND_MS = 100;
const STORE = 'capsule.file.';
/** what the keys of the player's keyboard print, as learnt from the keys pressed (`keyboardNames`) */
const LABELS = 'capsule.keyLabels';

interface Index {
  pictures: Record<string, string>;
  sounds: Record<string, string>;
  files: Record<string, string>;
}

interface AndroidHost {
  exit?: () => void;
}

function androidHost(): AndroidHost | undefined {
  return (window as unknown as { AndroidHost?: AndroidHost }).AndroidHost;
}

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

/** A file the game saved earlier (Settings.dat, Languages/lang.cfg), from the browser's storage. */
function stored(name: string): Uint8Array | null {
  try {
    const v = localStorage.getItem(STORE + name);
    return v ? fromBase64(v) : null;
  } catch {
    return null;
  }
}

function store(name: string, data: Uint8Array): void {
  try {
    localStorage.setItem(STORE + name, toBase64(data));
  } catch {
    /* no storage (private mode): the game runs, nothing is kept */
  }
}

/** Load the game's files from `base` (the folder made by tools/extract.py). */
export async function loadAssets(base: string, urlOf: (path: string) => string = (p) => base + p, progress?: (done: number, total: number) => void): Promise<Assets> {
  const get = async (path: string): Promise<Uint8Array> => {
    const r = await fetch(urlOf(path));
    if (!r.ok) throw new Error(`cannot load ${path}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  const index = JSON.parse(new TextDecoder().decode(await get('index.json'))) as Index;
  const total = Object.keys(index.pictures).length + Object.keys(index.sounds).length + Object.keys(index.files).length;
  let done = 0;
  const tick = <T>(v: T): T => {
    progress?.(++done, total);
    return v;
  };
  const pictures: Record<string, PictureData> = {};
  const sounds: Record<string, Uint8Array> = {};
  const files: Record<string, Uint8Array> = {};
  await Promise.all([
    ...Object.entries(index.pictures).map(async ([name, path]) => void (pictures[name] = tick(await decodePng(await get(path))))),
    ...Object.entries(index.sounds).map(async ([name, path]) => void (sounds[name] = tick(await get(path)))),
    ...Object.entries(index.files).map(async ([name, path]) => void (files[name] = tick(await get(path)))),
  ]);
  for (const name of ['Settings.dat', 'Languages/lang.cfg']) {
    const data = stored(name);
    if (data) files[name] = data;
  }
  return { pictures, sounds, files };
}

export class Shell {
  readonly app: CapsuleApp;
  readonly display: Display;
  /** Web Audio; in the Android TV app the short effects through Android's own mixer (src/platform/androidSound.ts) */
  readonly sound: WebSound = pageSound();
  readonly touch: TouchControls;
  readonly assets: Assets;
  /** key messages waiting for the next frame, in the order they arrived */
  private messages: (() => void)[] = [];
  private last = 0;
  private running = false;
  private ended = false;
  /** frames per second shown by the display (measured), for ?fps */
  displayFps = 0;

  /** true when the page runs the 2008 mode (`?2008`: the corrections of LEGACY) */
  readonly original: boolean;
  /** `mouseMenus`: the mouse in the menus and dialogs, and its cursor (null without the correction) */
  private mouse: MouseMenus | null = null;
  /** the modern page (the default page); false on `?classic` and `?2008` */
  readonly modern: boolean;
  /** the modern page's driver, set by src/main.ts right after the shell is made (null on the classic pages) */
  driver: PageDriver | null = null;

  constructor(canvas: HTMLCanvasElement, assets: Assets) {
    this.assets = assets;
    this.display = new Display(canvas, SW, SH);
    const host: Host = {
      tickCount: () => (Date.now() & 0x7fffffff) >>> 0,
      sound: this.sound,
      saveFile: (name, data) => store(name, data),
      quit: () => this.onQuit(),
      keyLabel: (dik) => this.labels.get(codeOfDik(dik)) ?? null,
    };
    this.loadLabels();
    // `?2008` in the address: the 2008 mode, the original's play with the corrections Erwin chose for it (LEGACY)
    // `?fixes=reloaded,cursorBlinks` (or `all`, or a list): chosen corrections, to try the proposed ones
    const query = new URLSearchParams(location.search);
    this.original = query.has('2008');
    this.modern = modernPage(location.search);
    const chosen = query.get('fixes');
    if (!this.modern) {
      // `settingsPageItems`: the classic pages' SETTINGS switch full screen (not in the TV app, which always fills
      // the screen) and EXACTLY AS IN 2008, which is the Pure original setting: on, the `?2008` page, off `?classic`
      if (!androidHost()) host.fullScreen = { get: () => !!document.fullscreenElement, toggle: () => this.toggleFullscreen() };
      // `backToTodayItem`: BACK TO TODAY in the main menu, as the corner button (in the TV app too, which has no corner button)
      host.backToToday = () => toNewMenus();
      host.pure2008 = {
        get: () => this.original,
        set: (on) => {
          setPure2008(on);
          location.href = pageOf(on ? '2008' : 'classic');
        },
      };
    }
    // the browser's (or the TV's) language, when it is one of the game's seven: with `browserLanguage` a first run
    // starts in it at the main menu (src/platform/language.ts)
    const language = browserGameLanguage();
    const fixes = this.original ? LEGACY : chosen !== null ? fixesFrom(chosen) : RELOADED;
    if (this.modern) this.app = new CapsuleApp(assets, host, { fixes, language, modern: { menuRequested: (r) => this.driver?.menuRequested(r) } });
    else this.app = new CapsuleApp(assets, host, { fixes, language });
    // the classic pages: the way to the new menus and the other classic page, in the corner while in the menus (the
    // TV app has no pointer for it: there the game's EXIT leads back to the new menus, see onQuit)
    if (!this.modern && !androidHost()) showModeBar(this.app, this.original);
    const pcm: (Pcm | null)[] = SOUND_FILES.map(([name]) => (assets.sounds[name] ? decodeWav(assets.sounds[name]) : null));
    this.sound.setSounds(pcm);
    this.touch = new TouchControls(document.body);
    this.touch.onKey = (code, down, repeat) => this.touchKey(code, down, repeat);
    this.listen();
    this.listenMouse();
    this.layout();
    // on-screen buttons on phones and tablets; a TV has its remote (and shows them only if somebody touches it)
    if (isTouchDevice() && !androidHost() && !this.modern) this.touch.show(true);
    // opening the audio device can take a moment: do it while the intro shows, before the first key
    (window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 300)))(() => this.sound.prepare());
  }

  // ------------------------------------------------------------------------------------------- input

  /**
   * What each key of the player's keyboard prints (KeyboardEvent.code -> label), for the controls screen's names
   * (`keyboardNames`): the browser's keyboard map where it gives one (Chrome, Edge), and the character of every key
   * pressed without Shift, Ctrl or Alt (any browser; kept in the browser's storage for the next visit).
   */
  private readonly labels = new Map<string, string>();

  private loadLabels(): void {
    try {
      const kept = JSON.parse(localStorage.getItem(LABELS) ?? '{}') as Record<string, unknown>;
      for (const [code, label] of Object.entries(kept)) if (printsCharacter(code) && typeof label === 'string' && label.length === 1) this.labels.set(code, label);
    } catch {
      /* no storage, or something else in it */
    }
    this.readKeyboardMap();
  }

  /** The browser's keyboard map (it changes when the player switches the keyboard's language). */
  private readKeyboardMap(): void {
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
    if (!kb?.getLayoutMap) return;
    kb.getLayoutMap()
      .then((map) => {
        for (const [code, label] of map) if (printsCharacter(code) && label.length === 1) this.labels.set(code, label);
      })
      .catch(() => {
        /* not allowed here (a frame of another site): the keys pressed teach it */
      });
  }

  /** A key pressed alone tells what it prints. */
  private learnLabel(e: KeyboardEvent, code: string): void {
    if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || !printsCharacter(code)) return;
    if (this.labels.get(code) === e.key) return;
    this.labels.set(code, e.key);
    try {
      const kept: Record<string, string> = JSON.parse(localStorage.getItem(LABELS) ?? '{}') as Record<string, string>;
      kept[code] = e.key;
      localStorage.setItem(LABELS, JSON.stringify(kept));
    } catch {
      /* no storage: known for this visit only */
    }
  }

  private listen(): void {
    window.addEventListener('keydown', (e) => this.onKey(e, true), { capture: true });
    window.addEventListener('keyup', (e) => this.onKey(e, false), { capture: true });
    window.addEventListener('blur', () => this.app.keyboard.device.fill(0));
    window.addEventListener('focus', () => this.readKeyboardMap());
    window.addEventListener('resize', () => this.layout());
    window.visualViewport?.addEventListener('resize', () => this.layout());
    document.addEventListener('visibilitychange', () => (document.hidden ? this.hide() : this.show()));
    window.addEventListener('pagehide', () => this.app.saveSettings());
    for (const ev of ['pointerdown', 'touchend', 'click']) window.addEventListener(ev, () => this.sound.unlock(), { capture: true });
    window.addEventListener('pointerdown', (e) => {
      if (this.driver) {
        // the modern page shows the touch buttons only during a match of a touch player
        this.driver.pointer();
        return;
      }
      if (e.pointerType === 'touch' && !this.touch.visible) {
        this.touch.show(true);
        this.layout();
      }
    });
    this.display.canvas.addEventListener('dblclick', () => {
      if (!this.mouse || this.mouse.fullscreenOnDoubleClick()) this.toggleFullscreen();
    });
    this.display.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /**
   * `mouseMenus` (src/platform/mouse.ts): the mouse's moves, buttons and wheel reach the game as messages in the
   * order of the keys', and a cursor in the game's style shows where the mouse acts. Without the correction the
   * mouse does nothing, as in the original.
   */
  private listenMouse(): void {
    if (!this.app.fixes.mouseMenus || this.modern) return;
    this.mouse = new MouseMenus(this.app, this.display, () => this.messages, !!androidHost());
  }

  private onKey(e: KeyboardEvent, down: boolean): void {
    const code = codeOf(e);
    if (down) this.learnLabel(e, code);
    // the browser's own keys stay the browser's: reload, developer tools, full screen, tab and window keys
    const browserKey = code === 'F5' || code === 'F11' || (e.ctrlKey && !e.altKey && ['KeyR', 'KeyW', 'KeyT', 'KeyN', 'KeyL'].includes(code)) || (e.ctrlKey && e.shiftKey) || e.metaKey;
    if (browserKey) return;
    if (this.driver) {
      // the modern page: its menus are HTML (text fields, focus), its games read pads
      if (down) this.sound.unlock();
      this.driver.onKey(e, code, down);
      return;
    }
    if (code !== 'F12') e.preventDefault();
    if (this.ended) {
      if (down && !e.repeat) location.reload();
      return;
    }
    if (down) this.sound.unlock();
    // Alt+Enter: full screen (the original always ran full screen)
    if (down && e.altKey && (code === 'Enter' || code === 'NumpadEnter')) {
      if (!e.repeat) this.toggleFullscreen();
      return;
    }
    const dik = dikOf(code);
    if (dik) {
      if (down) {
        if (!e.repeat) this.app.keyboard.device[dik] = 0x80;
      } else this.app.keyboard.device[dik] = 0;
    }
    if (!down) return;
    // as Windows delivers them: a key-down message (repeated while the key is held), then its character
    const vk = vkOf(code);
    const ch = charOf(e);
    if (vk) this.messages.push(() => this.app.onKeyDown(vk));
    if (ch) this.messages.push(() => this.app.onChar(ch));
  }

  /** An on-screen button: the key of the first key set for play, and its own key for the menus. */
  private touchKey(code: string, down: boolean, repeat: boolean): void {
    this.sound.unlock();
    if (this.driver) {
      if (!repeat) this.driver.touchKey(code, down);
      return;
    }
    const action: Record<string, number> = { ArrowLeft: 0, ArrowRight: 1, ArrowDown: 2, ControlRight: 3, Space: 4 };
    const dik = code in action ? this.app.settings.key(action[code], 0) & 0xff : dikOf(code);
    if (dik && !repeat) this.app.keyboard.device[dik] = down ? 0x80 : 0;
    if (!down) return;
    const vk = vkOf(code);
    if (vk) this.messages.push(() => this.app.onKeyDown(vk));
    if (code === 'Enter') this.messages.push(() => this.app.onChar(13));
    if (code === 'Escape') this.messages.push(() => this.app.onChar(27));
  }

  /** The modern page: the game's picture shown (a match) or hidden (its menus); `touch`: the on-screen buttons too. */
  showGame(on: boolean, touch = false): void {
    this.display.canvas.style.visibility = on ? '' : 'hidden';
    this.touch.show(on && touch);
    this.layout();
    this.last = 0;
    this.frameTime = 0;
  }

  toggleFullscreen(): void {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  }

  layout(): void {
    this.display.layout();
    const vv = window.visualViewport;
    this.touch.layout(vv ? vv.width : window.innerWidth, vv ? vv.height : window.innerHeight, this.display.viewport);
  }

  // ------------------------------------------------------------------------------------ hide and show

  /** The page is hidden: as when the original lost the screen, no frame runs and a game in play pauses. */
  private hide(): void {
    this.app.keyboard.device.fill(0);
    if (!this.app.quitRequested && !this.driver?.networked) {
      this.app.onActivate(1);
      this.app.saveSettings();
    }
    this.sound.silence();
  }

  private show(): void {
    if (!this.app.quitRequested && !this.driver?.networked) this.app.onActivate(3);
    this.last = 0;
    this.frameTime = 0;
    const s = this.app.sound;
    this.sound.resume({
      voiceCount: (w) => s[w].voiceCount,
      isPlaying: (w, v) => s[w].isPlaying(v) === 1,
      isLooping: (w, v) => s[w].isLooping(v),
      position: (w, v) => s[w].getPosition(v),
      volume: (w, v) => s[w].getVolume(v),
      frequency: (w, v) => s[w].getFrequency(v),
    });
  }

  private onQuit(): void {
    this.ended = true;
    const exit = androidHost()?.exit;
    // the TV app on a classic page (entered from the new menus' Options): EXIT goes back to the new menus, which
    // leave the app with their own Leave
    if (exit && !this.modern) {
      toNewMenus();
      return;
    }
    if (exit) {
      androidHost()!.exit!();
      return;
    }
    // a browser page cannot close itself: black screen; any key starts the game again
    const el = document.createElement('div');
    el.id = 'ended';
    el.textContent = 'Press a key to play again';
    document.body.appendChild(el);
    window.addEventListener('pointerdown', () => location.reload(), { once: true });
  }

  // -------------------------------------------------------------------------------------------- loop

  start(): void {
    if (this.running) return;
    this.running = true;
    requestAnimationFrame((t) => this.tick(t));
  }

  private fpsFrames = 0;
  private fpsSince = 0;
  private padHeld = false;

  /** the screen's time between two refreshes, averaged (milliseconds; 0 until measured) */
  private refreshMs = 0;
  /** a screen of about 60 Hz: one frame of the game per refresh, shown as it is */
  private direct = false;
  /** the time the last frame of the game stands for, on the clock of the refreshes (0: start again) */
  private frameTime = 0;
  /** the falling capsule may be shown apart, at its exact place (`?whole` in the address: never, for comparing) */
  lifting = !new URLSearchParams(location.search).has('whole');

  /**
   * The game runs sixty frames a second on every screen, each advancing by exactly 1/60 s, as the original on a
   * 60 Hz screen: it behaves the same everywhere (speeds, timings, random numbers, frame for frame; Erwin, 25
   * November 2026). On a screen of about 60 Hz (a TV, most monitors) each refresh gets the next frame, shown as it
   * is, as the original showed it. On any other screen (the laptop's 165 Hz, a 50 Hz TV) the frames come at their
   * own times, and every refresh shows the game at its own time: the moving things between their places in the
   * last two frames (CapsuleApp.pictureBetween, src/engine/between.ts), so that they move as evenly as the screen
   * allows. A frame is made as soon as the screen's time has passed the one before, so a key acts as soon as in the
   * original. (Until 25 November 2026 the page showed the frames on the refreshes where one was due, which on a
   * 165 Hz screen held a picture for three refreshes, then two: the slide jerked.)
   */
  private tick(now: number): void {
    if (this.ended) return;
    requestAnimationFrame((t) => this.tick(t));
    if (document.hidden) return;
    const since = this.last ? now - this.last : 0;
    this.last = now;
    this.fpsFrames++;
    if (now - this.fpsSince >= 500) {
      this.displayFps = (this.fpsFrames * 1000) / (now - this.fpsSince);
      this.fpsFrames = 0;
      this.fpsSince = now;
    }
    if (since > 0 && since < MAX_BEHIND_MS) this.refreshMs = this.refreshMs ? this.refreshMs + (since - this.refreshMs) * 0.05 : since;
    const overlay = this.mouse ? this.mouse.overlay() : null;
    const direct = this.refreshMs > 0 && Math.abs(this.refreshMs - STEP_MS) < (this.direct ? 0.8 : 0.4);
    if (direct !== this.direct) {
      this.direct = direct;
      this.frameTime = 0;
    }
    // the falling capsule shown apart, at its exact place, where the screen can (src/engine/between.ts)
    const between = this.app.between;
    between.lifting = this.lifting && this.display.canLift();
    if (this.driver) this.driver.displayFrame(since / 1000);
    const shown = !this.driver || this.driver.drawsCanvas;
    if (direct) {
      this.step();
      if (shown) this.display.present(this.app.backBuffer, overlay, between.lifting ? between.lifts : null);
      return;
    }
    if (!this.frameTime || now - this.frameTime > MAX_BEHIND_MS) this.frameTime = now - STEP_MS;
    while (this.frameTime < now) {
      this.step();
      this.frameTime += STEP_MS;
    }
    if (!shown) return;
    const picture = this.app.pictureBetween(1 - (this.frameTime - now) / STEP_MS);
    this.display.present(picture, overlay, between.lifting ? between.lifts : null);
  }

  /** The gamepads into the game's joysticks. `twoPlayers`: whether a two-player game is on (tests give it). */
  pollPads(twoPlayers?: boolean): void {
    const state = this.app.state;
    const two = twoPlayers ?? (!!state && state.getId() === STATE_GAME && this.app.settings.players === 2);
    // D 16: the first gamepad plays the left field, in the 2008 mode too (Erwin, 24 November 2026); false would
    // give the original's order
    // `boomBudsControls`: button 0 (A) turns anticlockwise, and the left bumper with it
    pollGamepads(this.app.joystick, { wanted: !!state && state.acceptsJoyNav() !== 0, sampleTime: this.app.joyNavTime }, two, true, this.app.fixes.boomBudsControls ? 0 : 1);
  }

  /** One game frame: gamepads, the key messages that arrived since the last one, the frame itself. */
  step(): void {
    if (this.driver) {
      this.driver.step();
      return;
    }
    this.pollPads();
    const held = anyPadButton();
    if (held && !this.padHeld) this.sound.unlock();
    this.padHeld = held;
    if (this.messages.length) {
      const list = this.messages;
      this.messages = [];
      for (const m of list) m();
    }
    this.app.frame();
  }

  /** What the Back key of a TV remote should be now: 'pause' during play (Esc opens the pause menu), 'back' elsewhere. */
  backMeans(): 'back' | 'pause' {
    if (this.driver) return this.driver.backMeans();
    const s = this.app.state;
    return s && s.getId() === STATE_GAME && s.acceptsJoyNav() === 0 ? 'pause' : 'back';
  }

  /**
   * For tests: play a script on a fresh game made from the files this page loaded and return the fingerprint of
   * every frame, in the form of the reference recordings (ref/<name>/meta.json). Shows that a browser's decoding
   * of the pictures and sounds gives the same game as the tests in Node.
   */
  fingerprints(run: { seed: number; frames: number; keys: Record<string, [number, number][]>; msgs: Record<string, [number, number][]>; settings?: string }): string[] {
    const files = { ...this.assets.files };
    delete files['Settings.dat'];
    delete files['Languages/lang.cfg'];
    if (run.settings) files['Settings.dat'] = fromBase64(run.settings);
    const host: Host = { tickCount: () => run.seed, sound: { play() {}, stop() {}, setVolume() {}, setFrequency() {}, setLoop() {} }, saveFile() {}, quit() {} };
    const app = new CapsuleApp({ pictures: this.assets.pictures, sounds: this.assets.sounds, files }, host);
    const out: string[] = [];
    for (let f = 0; f < run.frames; f++) {
      for (const [code, down] of run.keys[f] ?? []) app.keyboard.device[code] = down ? 0x80 : 0;
      for (const [kind, code] of run.msgs[f] ?? []) {
        if (kind === 0) app.onKeyDown(code);
        else app.onChar(code);
      }
      app.frame();
      out.push(md5(new Uint8Array(app.backBuffer.pixels.buffer, app.backBuffer.pixels.byteOffset, app.backBuffer.pixels.byteLength)));
    }
    return out;
  }
}
