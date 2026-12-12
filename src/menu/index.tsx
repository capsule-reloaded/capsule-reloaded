// The modern menus: an HTML layer (Preact, as Boom Buds') over a live background drawn from the game's pictures.
// The canvas of the game is hidden while they are open; games run on it with the original's game screens and
// dialogs. The page (src/menu/modernPage.ts) opens them after the intro and after every match, and gets back what
// the players chose.

import { render, type JSX } from 'preact';
import { useLayoutEffect, useState } from 'preact/hooks';
import './menu.css';
import type { CapsuleApp } from '../game/app.ts';
import { SND } from '../game/app.ts';
import { Ctx, DIFFICULTY_NAMES, type DeviceKind, type LocalStart, type MenuContext, type PauseHost, type ScreenId, type ShownResult } from './ctx.ts';
import { MenuArt } from './art.ts';
import { MenuBackground } from './background.ts';
import { focusables, Nav } from './nav.ts';
import { text, type StringKey } from './strings.ts';
import { Toast } from './ui.tsx';
import { Home } from './home.tsx';
import { LocalGame } from './local.tsx';
import { Controls } from './controls.tsx';
import { Options } from './options.tsx';
import { HowTo } from './howto.tsx';
import { Scores } from './scores.tsx';
import { Result } from './result.tsx';
import { Online, type OnlineState } from './online.tsx';
import { DailyScreen } from './dailyScreen.tsx';
import { Pause } from './pause.tsx';
import { DemoOverlay } from './demo.tsx';
import type { ControlPrefs, ControlSet } from '../input/sets.ts';
import { isTouchOnly, isTvApp, padSetName } from '../input/sets.ts';
import type { PadReader } from '../input/players.ts';

/** What the menus ask of the page. */
export interface MenusHost {
  startLocal(s: LocalStart): void;
  /** the TV app: leave it (AndroidHost.exit) */
  leave(): void;
  online: OnlineState;
  /** the local match, for its pause menu */
  pause: PauseHost;
}

const BUILTIN_NAMES: Record<string, StringKey> = { 'kb-arrows': 'kbArrows', 'kb-esdf': 'kbEsdf', 'kb-ijkl': 'kbIjkl', 'kb-numpad': 'kbNumpad' };

export class Menus {
  readonly app: CapsuleApp;
  readonly art: MenuArt;
  readonly root: HTMLDivElement;
  readonly background: MenuBackground;
  readonly prefs: ControlPrefs;
  readonly reader: PadReader;
  readonly host: MenusHost;
  private readonly nav: Nav;
  screen: ScreenId = 'home';
  private stack: ScreenId[] = [];
  isOpen = false;
  toastMsg: { text: string; bad: boolean; id: number } | null = null;
  result: ShownResult | null = null;
  device: DeviceKind = 'keys';
  /** a finger has touched the menus during this visit */
  private touched = false;
  /** a keyboard has been used (phones, tablets and TVs offer keyboard sets only then) */
  keyboardSeen = false;
  private startAction: (() => void) | null = null;
  /** the screen's own Back (src/menu/ui.tsx, TopBar), else the screen before */
  private backAction: (() => void) | null = null;
  private redrawFn: () => void = () => {};
  /** the screen asked to leave the TV app (a question on the main menu) */
  askLeave = false;

  constructor(app: CapsuleApp, prefs: ControlPrefs, reader: PadReader, host: MenusHost) {
    this.app = app;
    this.prefs = prefs;
    this.reader = reader;
    this.host = host;
    this.art = new MenuArt(app.assets);
    this.background = new MenuBackground(this.art);
    this.root = document.createElement('div');
    this.root.id = 'menu-root';
    document.body.appendChild(this.root);
    this.nav = new Nav(this.root);
    this.nav.onKeyboardUse = () => this.root.classList.add('kbd');
    // a TV has only the remote and gamepads: the focus ring shows from the start, not after the first press
    if (isTvApp()) this.root.classList.add('kbd');
    this.nav.onDevice = (kind) => this.setDevice(kind);
    this.nav.onStartButton = () => this.startAction?.();
    this.root.addEventListener(
      'pointerdown',
      (e) => {
        this.root.classList.remove('kbd');
        if (e.pointerType !== 'touch') return;
        if (!this.touched) {
          this.touched = true;
          this.redraw();
        }
        this.setDevice('touch');
      },
      { capture: true },
    );
    window.addEventListener('keydown', (e) => {
      if (e.isTrusted && e.code && !this.keyboardSeen) {
        this.keyboardSeen = true;
        this.redraw();
      }
    });
    // a menu sound for every move of the focus made with keys or a gamepad, and for every press
    let lastMove = 0;
    this.root.addEventListener('focusin', () => {
      if (!this.root.classList.contains('kbd') || !this.isOpen) return;
      const now = performance.now();
      if (now - lastMove > 40) this.sound('move');
      lastMove = now;
    });
    this.nav.onBack = () => {
      if (this.root.querySelector('.modal-wrap')) return;
      // the pause menu of a match: Back (Esc, B, the remote's Back) goes back to the game
      if (this.screen === 'pause') return this.host.pause.resume();
      if (this.screen === 'home') {
        // the TV's Back on the main menu: leave the app (asked first)
        if (isTvApp()) {
          this.askLeave = true;
          this.redraw();
        }
        return;
      }
      if (this.backAction) this.backAction();
      else this.back();
    };
    this.device = isTvApp() ? 'remote' : isTouchOnly() ? 'touch' : 'keys';
    this.root.prepend(this.background.canvas);
    const css = this.root.style;
    css.setProperty('--frame-yellow', `url(${this.art.borders[0]})`);
    css.setProperty('--frame-red', `url(${this.art.borders[1]})`);
    css.setProperty('--frame-blue', `url(${this.art.borders[2]})`);
    // the cursor bug (menu.css .kbd .tile:focus::before), its shadow drawn in; the other bugs' strips made ahead
    css.setProperty('--bug-cursor', `url(${this.art.bugStrip(0, false, 'cursor')})`);
    this.art.prepareBugStrips();
    render(<App menus={this} />, this.root);
  }

  private setDevice(kind: DeviceKind): void {
    if (kind === this.device) return;
    this.device = kind;
    this.redraw();
  }

  get lang(): number {
    const n = this.app.language.current;
    return n >= 0 && n < 7 ? n : 0;
  }

  /** Show the menus on `screen`. */
  open(screen: ScreenId = 'home', result: ShownResult | null = null): void {
    this.result = result;
    this.isOpen = true;
    this.stack = screen === 'home' ? [] : ['home'];
    this.root.classList.remove('overlay');
    this.root.classList.add('open');
    this.background.start();
    this.show(screen);
    this.nav.start();
    this.playMusic();
  }

  /**
   * The menus over the game, without their background or music: the pause menu of a match (navigated as the menus
   * are) or the demo's few words (nothing to press: any input ends the demo, src/menu/modernPage.ts).
   */
  openOverlay(screen: 'pause' | 'demo'): void {
    this.result = null;
    this.isOpen = true;
    this.stack = [];
    this.background.stop();
    this.root.classList.add('open', 'overlay');
    this.show(screen);
    if (screen === 'pause') {
      this.nav.start();
      this.startAction = () => this.host.pause.resume();
    } else this.nav.stop();
  }

  /** The menus go away (a match starts). */
  close(): void {
    this.nav.stop();
    this.isOpen = false;
    this.root.classList.remove('open', 'overlay');
    this.background.stop();
    this.startAction = null;
    this.backAction = null;
    this.askLeave = false;
    this.redraw();
  }

  /** The game's menu music, as its MUSIC VOLUME says (it starts at once in the modern menus). */
  playMusic(): void {
    this.app.setMenuMusic(true, true);
  }

  /** where the focus was on each screen left for another: it comes back there */
  private focusAt = new Map<ScreenId, number>();

  private show(screen: ScreenId, restore = false): void {
    this.screen = screen;
    this.startAction = null;
    this.background.quiet = screen !== 'home' && screen !== 'result';
    this.redraw();
    const at = restore ? this.focusAt.get(screen) : undefined;
    requestAnimationFrame(() => {
      const items = focusables(this.root);
      const el = at !== undefined ? items[at] : undefined;
      if (el) el.focus({ preventScroll: true });
      else this.nav.focusFirst();
    });
  }

  private remember(): void {
    const items = focusables(this.root);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i >= 0) this.focusAt.set(this.screen, i);
  }

  go(screen: ScreenId): void {
    this.remember();
    if (screen === 'home') {
      this.stack = [];
      return this.show(screen, true);
    }
    if (screen !== this.screen && this.screen !== 'result') this.stack.push(this.screen);
    this.show(screen);
  }

  back(): void {
    this.sound('move');
    this.show(this.stack.pop() ?? 'home', true);
  }

  sound(kind: 'move' | 'ok' | 'no'): void {
    const app = this.app;
    if (!app.soundStarted) return;
    app.playSound(kind === 'move' ? SND.MENU_MOVE : kind === 'ok' ? SND.MENU_SEL : SND.ERROR);
  }

  toast(t: string, bad = false): void {
    const id = Math.random();
    this.toastMsg = { text: t, bad, id };
    this.redraw();
    setTimeout(
      () => {
        if (this.toastMsg?.id === id) {
          this.toastMsg = null;
          this.redraw();
        }
      },
      bad ? 3600 : 2200,
    );
  }

  redraw(): void {
    this.redrawFn();
  }

  bind(f: () => void): void {
    this.redrawFn = f;
    f();
  }

  setName(set: ControlSet | null): string {
    if (!set) return '?';
    if (set.kind === 'touch') return text(this.lang, set.side === 'left' ? 'touchLeft' : set.side === 'right' ? 'touchRight' : 'touch');
    if (set.kind === 'cpu') return `${text(this.lang, 'bot')} · ${text(this.lang, DIFFICULTY_NAMES[set.cpu ?? 0])}`;
    if (set.kind === 'pad') return set.padName === 'TV remote' ? text(this.lang, 'remote') : padSetName(set);
    if (set.name) return set.name;
    const k = BUILTIN_NAMES[set.id];
    if (k) return text(this.lang, k);
    const own = this.prefs.keySets().filter((s) => !s.builtin);
    return text(this.lang, 'kbOwn', { n: Object.keys(BUILTIN_NAMES).length + own.indexOf(set) + 1 });
  }

  context(): MenuContext {
    const lang = this.lang;
    return {
      app: this.app,
      art: this.art,
      prefs: this.prefs,
      reader: this.reader,
      playMusic: () => this.playMusic(),
      lang,
      t: (key, fill) => text(lang, key, fill),
      game: (i) => this.app.language.get(i),
      setName: (s) => this.setName(s),
      go: (s) => this.go(s),
      back: () => this.back(),
      startLocal: (s) => {
        this.sound('ok');
        this.host.startLocal(s);
      },
      toast: (t, bad) => this.toast(t, bad),
      sound: (k) => this.sound(k),
      setJoinHook: (h) => (this.nav.joinHook = h),
      setStartAction: (f) => (this.startAction = f),
      setBackAction: (f, ifCurrent) => {
        if (ifCurrent === undefined || this.backAction === ifCurrent) this.backAction = f;
      },
      device: this.device,
      touchScreen: isTouchOnly() || (matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0),
      touched: this.touched,
      keyboards: !(isTouchOnly() || isTvApp()) || this.keyboardSeen,
      result: this.result,
      online: this.host.online,
      pause: this.screen === 'pause' ? this.host.pause : null,
      redraw: () => this.redraw(),
    };
  }
}

function App(props: { menus: Menus }): JSX.Element {
  const { menus } = props;
  const [, setTick] = useState(0);
  useLayoutEffect(() => menus.bind(() => setTick((t) => t + 1)), []);
  const ctx = menus.context();
  let screen: JSX.Element;
  switch (menus.screen) {
    case 'local':
      screen = <LocalGame />;
      break;
    case 'online':
    case 'lobby':
      screen = <Online />;
      break;
    case 'controls':
      screen = <Controls />;
      break;
    case 'options':
      screen = <Options />;
      break;
    case 'howto':
      screen = <HowTo />;
      break;
    case 'scores':
      screen = <Scores />;
      break;
    case 'result':
      screen = <Result />;
      break;
    case 'daily':
      screen = <DailyScreen />;
      break;
    case 'pause':
      screen = <Pause />;
      break;
    case 'demo':
      screen = <DemoOverlay />;
      break;
    default:
      screen = <Home askLeave={menus.askLeave} onLeaveAnswer={(yes) => (yes ? menus.host.leave() : ((menus.askLeave = false), menus.redraw()))} />;
  }
  return (
    <Ctx.Provider value={ctx}>
      {menus.isOpen && (
        <div key={menus.screen} class={`screen-wrap s-${menus.screen}`} lang={['en', 'fi', 'sv', 'de', 'fr', 'es', 'it'][ctx.lang]}>
          {screen}
        </div>
      )}
      {menus.toastMsg && <Toast text={menus.toastMsg.text} bad={menus.toastMsg.bad} />}
    </Ctx.Provider>
  );
}
