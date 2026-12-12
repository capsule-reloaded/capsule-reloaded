// The modern page (the default page, `/`): the original's intro, then the modern menus (src/menu/index.tsx), and
// games on the canvas driven by one pad byte per player per frame (src/input, src/game/modern.ts). The shell
// (src/platform/shell.ts) hands this page its keys, touch buttons and frames; the classic pages (`?classic`,
// `?2008`) never create it and keep the shell's own input.

import type { Shell } from '../platform/shell.ts';
import { enterIdle, PAD, type MatchResult, type MatchSetup, type ModernHooks } from '../game/modern.ts';
import { STATE_GAME } from '../game/state.ts';
import type { TheGame } from '../game/play/theGame.ts';
import { CpuPlayer, type Difficulty } from '../input/cpu.ts';
import { dailyEnded, dailySetup, dailyStarted, type Daily } from './daily.ts';
import { Menus } from './index.tsx';
import type { LocalStart, ShownResult } from './ctx.ts';
import { ControlPrefs, learnKey, loadKeyboardLayout, touchSet } from '../input/sets.ts';
import { KeyState, PadReader } from '../input/players.ts';
import { anyButton } from '../input/gamepads.ts';
import { text } from './strings.ts';
import { linkCode, type OnlineState } from './online.tsx';
import type { LobbyModel } from './lobbyModel.ts';
import { NetMatch, type EndReason, type NetStart } from '../net/netMatch.ts';
import type { ControlSet } from '../input/sets.ts';
import type { TouchLayout } from '../platform/touch.ts';

type Phase = 'intro' | 'menus' | 'match' | 'demo';

/** The demo starts after this long without any input on the main menu (ms). */
export const DEMO_AFTER_MS = 30000;

/** nobody presses anything (the intro, and the menus, where the app idles) */
const NO_PADS = new Uint8Array(4);

/** Keys the game's dialogs and the browser must not see during a match (they would scroll or click). */
const GAME_KEYS = /^(Arrow|Key|Digit|Numpad|Space|Enter|Escape|Backspace|Tab|Comma|Period|Semicolon|Quote|Slash|Backslash|Bracket|Minus|Equal|Backquote|Control|Shift|Alt|IntlBackslash)/;

export class ModernPage implements ModernHooks {
  readonly shell: Shell;
  readonly prefs = new ControlPrefs();
  readonly keys = new KeyState();
  readonly reader: PadReader;
  menus: Menus | null = null;
  phase: Phase = 'intro';
  private padHeld = false;
  /** the players of the match being played (control set ids) */
  private playing: string[] = [];
  /** a network match (src/net/netMatch.ts), driven once per display frame instead of `stepPads` */
  net: { match: NetMatch; lobby: LobbyModel; sets: (ControlSet | null)[]; firstKeys: number; bots: (CpuPlayer | null)[] } | null = null;
  /** the online session and lobby (kept while matches are played) */
  readonly online: OnlineState = { net: null, lobby: null, link: linkCode(), startNet: (l, s) => this.startNet(l, s) };
  /** a note over the game during a network match ("waiting for…", "out of sync") */
  private note: HTMLDivElement | null = null;
  /** the local match: its setup (Start again), its bots (one per player, null for a person), its daily challenge */
  private setup: MatchSetup | null = null;
  private bots: (CpuPlayer | null)[] = [];
  private daily: Daily | null = null;
  /** the modern pause menu of a local match is open: no frame of the game runs */
  private pauseOpen = false;
  /** a BACK held since the last frame (a pause needs a new press) */
  private backHeld = false;
  /** the demo: its bots, which demo this is, and whether its match ended (another one starts) */
  private demo: { bots: CpuPlayer[]; again: boolean } | null = null;
  private demos = 0;
  /** the last key, button, click, tap or mouse move (the demo waits for none for DEMO_AFTER_MS) */
  private lastInput = performance.now();
  /** a click that ends the demo is not also a click on the menu that comes back */
  private swallowClickUntil = 0;

  constructor(shell: Shell) {
    this.shell = shell;
    this.reader = new PadReader(this.prefs, this.keys);
    void loadKeyboardLayout();
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('focus', () => void loadKeyboardLayout());
    const seen = () => (this.lastInput = performance.now());
    window.addEventListener('pointermove', seen, { passive: true });
    window.addEventListener('wheel', seen, { passive: true });
    window.addEventListener(
      'pointerdown',
      (e) => {
        seen();
        if (this.phase !== 'demo') return;
        e.preventDefault();
        e.stopPropagation();
        this.swallowClickUntil = performance.now() + 800;
        this.stopDemo();
      },
      { capture: true },
    );
    window.addEventListener(
      'click',
      (e) => {
        if (performance.now() < this.swallowClickUntil) {
          e.preventDefault();
          e.stopPropagation();
          this.swallowClickUntil = 0;
        }
      },
      { capture: true },
    );
  }

  private get app() {
    return this.shell.app;
  }

  /** A network match runs: losing the page's focus must not pause the game (only a BACK pad does). */
  get networked(): boolean {
    return this.net !== null;
  }

  /** The canvas shows the intro and the matches; the menus have their own background. */
  get drawsCanvas(): boolean {
    return this.phase !== 'menus';
  }

  /**
   * The menus made now, hidden until opened (src/main.ts: before the intro's first frame, while the page still says
   * it is loading). Made when the intro ended, they held a TV box's page for a quarter of a second in that frame.
   */
  prepare(): void {
    this.ensureMenus();
  }

  private ensureMenus(): Menus {
    if (!this.menus) {
      this.menus = new Menus(this.app, this.prefs, this.reader, {
        startLocal: (s) => this.startLocal(s),
        leave: () => this.leave(),
        online: this.online,
        pause: {
          players: () => this.playing.map((id) => this.prefs.find(id)),
          resume: () => this.resume(),
          restart: () => this.restart(),
          leave: () => this.leaveMatch(),
        },
      });
    }
    return this.menus;
  }

  // ------------------------------------------------------------------------------------------ input

  onKey(e: KeyboardEvent, code: string, down: boolean): void {
    if (down) learnKey(e);
    if (down) this.lastInput = performance.now();
    // the demo: any key brings the main menu back, and does nothing else (the menus never see it)
    if (this.phase === 'demo') {
      if (down && e.isTrusted) {
        e.preventDefault();
        this.stopDemo();
      }
      return;
    }
    // keys sent by the page itself (the menus' gamepad and remote navigation, src/menu/nav.ts) come without their
    // release: they are the menus' business, never keys held for the players
    if (!e.isTrusted) return;
    if (down) this.keys.press(code);
    else this.keys.release(code);
    if (down && e.altKey && (code === 'Enter' || code === 'NumpadEnter')) {
      e.preventDefault();
      if (!e.repeat) this.shell.toggleFullscreen();
      return;
    }
    if (this.phase === 'intro') {
      e.preventDefault();
      if (down && !e.repeat) this.app.skipIntro();
    } else if (this.phase === 'match' && !this.pauseOpen) {
      // (the pause menu's keys are the menus' own)
      if (GAME_KEYS.test(code)) e.preventDefault();
    }
  }

  /** An on-screen button of a phone (src/platform/touch.ts). */
  touchKey(code: string, down: boolean): void {
    if (down) this.lastInput = performance.now();
    if (this.phase === 'demo') {
      if (down) this.stopDemo();
      return;
    }
    if (down) this.reader.touch.press(code);
    else this.reader.touch.release(code);
    if (down && this.phase === 'intro') this.app.skipIntro();
  }

  /** A tap or click: the intro ends. */
  pointer(): void {
    if (this.phase === 'intro') this.app.skipIntro();
  }

  // ------------------------------------------------------------------------------------------ frames

  /** One frame of the game (1/60 s). */
  step(): void {
    const held = anyButton();
    const pressed = held && !this.padHeld;
    if (pressed) {
      this.shell.sound.unlock();
      this.lastInput = performance.now();
      if (this.phase === 'intro') this.app.skipIntro();
    }
    this.padHeld = held;
    if (this.phase === 'demo') {
      if (pressed) this.stopDemo();
      else this.demoStep();
    } else if (this.phase === 'match') {
      if (this.net) return;
      this.matchStep();
    } else {
      if (this.demoDue()) return this.startDemo();
      // the intro, and the menus: the app idles (the menu music goes on by the original's rule)
      this.keys.frameDone();
      this.reader.touch.frameDone();
      this.app.stepPads(NO_PADS);
    }
  }

  /** A network match: once per display frame. */
  displayFrame(dt: number): void {
    const n = this.net;
    if (this.phase !== 'match' || !n) return;
    const s = this.app.state;
    const dialog = !!s && s.acceptsJoyNav() !== 0;
    // (a gamepad or the TV remote that plays nobody pauses with this machine's first player, and Enter and Esc work
    // the dialogs with it when nobody here plays with keys)
    const first = n.sets.findIndex((s) => !!s);
    const stray = first >= 0 ? this.reader.strayBits(n.sets, dialog) | (n.firstKeys < 0 ? this.reader.dialogBits() : 0) : 0;
    const steps = n.match.update(dt * 1000, (slot) => {
      const set = n.sets[slot];
      if (!set) return 0;
      // a bot of this machine (the host's): its byte from the game as it is now, sent like a person's and as final
      const bot = n.bots[slot];
      const own = bot ? bot.next(this.app, slot) : this.reader.bitsOf(set, dialog, slot === n.firstKeys);
      return own | (slot === first ? stray : 0);
    });
    // a key pressed and let go between two frames counts once a frame has seen it
    if (steps > 0) {
      this.keys.frameDone();
      this.reader.touch.frameDone();
    }
  }

  /** One frame of a local match: the players' pads (and the bots'), or the pause menu while it is open. */
  private matchStep(): void {
    const app = this.app;
    if (this.pauseOpen) {
      // the game waits; the page hidden meanwhile may have opened the game's own pause panel: not that one
      this.keys.frameDone();
      this.reader.touch.frameDone();
      this.closeGamePause();
      return;
    }
    if (app.paused()) {
      // the page was hidden (the game paused itself as the original does): the modern pause menu instead
      this.closeGamePause();
      return this.openPause();
    }
    const s = app.state;
    const dialog = !!s && s.acceptsJoyNav() !== 0;
    const pads = this.reader.read(dialog);
    for (let i = 0; i < pads.length; i++) {
      const bot = this.bots[i];
      // (a bot's byte keeps the Enter and Esc of the keyboard and gamepads that play nobody: read() gives them
      // to the first player)
      if (bot) pads[i] = bot.next(app, i) | (pads[i] & (PAD.CONFIRM | PAD.BACK));
    }
    let back = false;
    for (let i = 0; i < pads.length; i++) if (pads[i] & PAD.BACK) back = true;
    if (s && s.getId() === STATE_GAME && !dialog) {
      // during play BACK opens the modern pause menu: the game never sees it (its own panel stays for the dialogs'
      // Esc and for the 2008 pages)
      for (let i = 0; i < pads.length; i++) pads[i] &= ~PAD.BACK;
      if (back && !this.backHeld) {
        this.backHeld = true;
        return this.openPause();
      }
    }
    this.backHeld = back;
    app.stepPads(pads);
  }

  /** The game's own pause panel is up: it goes (the game plays on when the modern pause menu closes). */
  private closeGamePause(): void {
    const s = this.app.state as TheGame | null;
    if (s && s.getId() === STATE_GAME && s.dlgPause) s.setPaused(0);
  }

  private openPause(): void {
    this.pauseOpen = true;
    this.shell.sound.unlock();
    this.ensureMenus().openOverlay('pause');
  }

  /** Continue: the game goes on from the frame it stopped at. */
  private resume(): void {
    if (!this.pauseOpen) return;
    this.pauseOpen = false;
    // (the key or button that closed the menu is still down: it must be let go before it counts in the game)
    this.backHeld = true;
    this.keys.clear();
    this.menus?.close();
  }

  /** Start again: the same match from its start (a daily challenge: a new attempt). */
  private restart(): void {
    if (!this.setup) return;
    this.pauseOpen = false;
    this.backHeld = true;
    this.keys.clear();
    this.menus?.close();
    if (this.daily) dailyStarted(this.daily);
    this.makeBots();
    this.app.startMatch(this.setup);
  }

  /** Leave the match: it ends here, as EXIT TO MAIN MENU of the game's pause panel. */
  private leaveMatch(): void {
    this.pauseOpen = false;
    this.menus?.close();
    enterIdle(this.app, 'exit');
  }

  /** One bot per player of the local match who is a bot. */
  private makeBots(): void {
    const sets = this.playing.map((id) => this.prefs.find(id));
    // (bots alone close the game's panels themselves; with people, people do)
    const alone = sets.every((s) => s?.kind === 'cpu');
    this.bots = sets.map((s, i) => (s?.kind === 'cpu' ? new CpuPlayer((s.cpu ?? 0) as Difficulty, (Date.now() + i * 7919) >>> 0, { confirms: alone }) : null));
  }

  // ------------------------------------------------------------------------------------------ the demo

  /** Time for the demo: the main menu, nothing open over it, nobody there for DEMO_AFTER_MS. */
  private demoDue(): boolean {
    const m = this.menus;
    if (!m || !m.isOpen || m.screen !== 'home' || document.hidden || this.online.net) return false;
    if (m.root.querySelector('.modal-wrap')) return false;
    return performance.now() - this.lastInput > DEMO_AFTER_MS;
  }

  /**
   * The demo: a match of two to four bots on the canvas, silent (the page's sound output is quiet, as when the page
   * is hidden; the game's model of its sounds runs on), with the menus' few words over it. Nothing is saved: a match
   * of several players writes no table, and the next match starts the game afresh (beginMatch).
   */
  startDemo(): void {
    if (this.phase !== 'menus') return;
    this.menus?.close();
    this.ensureMenus().openOverlay('demo');
    this.phase = 'demo';
    this.app.setMenuMusic(false);
    this.shell.sound.silence();
    this.reader.setPlayers([]);
    this.demoMatch();
    this.shell.showGame(true);
  }

  private demoMatch(): void {
    const n = 2 + (this.demos++ % 3);
    const seed = (Date.now() ^ (this.demos * 0x9e3779b1)) >>> 0;
    const level = 5 + (seed % 5);
    // good players: a demo that loses at once shows little of the game
    this.demo = { bots: Array.from({ length: n }, (_, i) => new CpuPlayer((2 + ((seed >>> i) & 1)) as Difficulty, seed + i * 7919, { confirms: true })), again: false };
    this.app.startMatch({ players: n as 2 | 3 | 4, mode: 0, levels: new Array(n).fill(level), roundsToWin: 2 });
  }

  private demoStep(): void {
    const d = this.demo;
    if (!d) return;
    if (d.again) return this.demoMatch();
    // the page hidden meanwhile: the game paused itself; the demo is over
    if (this.app.paused()) return this.stopDemo();
    const pads = new Uint8Array(d.bots.length);
    for (let i = 0; i < pads.length; i++) pads[i] = d.bots[i].next(this.app, i);
    this.app.stepPads(pads);
  }

  /** Any input: the demo ends at once, the main menu comes back (as if nothing had been pressed). */
  stopDemo(): void {
    if (this.phase !== 'demo') return;
    this.phase = 'menus';
    this.demo = null;
    this.lastInput = performance.now();
    this.menus?.close();
    enterIdle(this.app, 'exit');
    // the sound back, with what the game plays now (the menu music, started by the menus as they came back)
    const s = this.app.sound;
    this.shell.sound.resume({
      voiceCount: (w) => s[w].voiceCount,
      isPlaying: (w, v) => s[w].isPlaying(v) === 1,
      isLooping: (w, v) => s[w].isLooping(v),
      position: (w, v) => s[w].getPosition(v),
      volume: (w, v) => s[w].getVolume(v),
      frequency: (w, v) => s[w].getFrequency(v),
    });
  }

  /** What the TV remote's Back is now: Start during play (the pause panel), B elsewhere. */
  backMeans(): 'back' | 'pause' {
    if (this.phase !== 'match' || this.pauseOpen) return 'back';
    const s = this.app.state;
    return s && s.getId() === STATE_GAME && s.acceptsJoyNav() === 0 ? 'pause' : 'back';
  }

  // ------------------------------------------------------------------------------------ the menus

  /** The game would show the original's menu (after the intro, after a match): the modern menus instead. */
  menuRequested(result: MatchResult): void {
    // a network match decides when its end is final (every machine's pads up to that frame are known)
    if (this.net) {
      this.net.match.menuRequested(result);
      return;
    }
    // the demo's match ended by itself: another one (in the next frame, not inside this one)
    if (this.phase === 'demo') {
      if (this.demo) this.demo.again = true;
      return;
    }
    const menus = this.ensureMenus();
    const daily = this.daily;
    this.daily = null;
    this.pauseOpen = false;
    const was = this.phase;
    this.phase = 'menus';
    this.shell.showGame(false);
    this.app.setMenuMusic(true, true);
    if (result.reason === 'intro' || was === 'intro' || !result.setup) {
      // a shared link (?join=CODE) leads straight into the room
      menus.open(this.online.link ? 'online' : 'home');
      return;
    }
    const setup = result.setup;
    const n = setup.players;
    const shown: ShownResult = {
      players: n,
      winner: n > 1 ? result.winner : -1,
      scores: n === 1 ? [result.score || 0] : [],
      rounds: result.wins.slice(),
      level: result.reached || result.level,
      mode: setup.mode,
      names: this.playing.map((_, i) => text(menus.lang, 'player', { n: i + 1 })),
      raw: result,
    };
    if (daily) {
      // the daily challenge: its own result (the time of a cleared level, kept on this device); left: its screen
      if (result.reason !== 'end') return menus.open('daily');
      const ms = result.score >>> 0;
      shown.daily = { daily, ms, ...dailyEnded(daily, ms) };
    }
    menus.open(result.reason === 'end' ? 'result' : 'home', shown);
  }

  /** Start a local match with the players' choices. */
  startLocal(s: LocalStart): void {
    // (no network game goes on behind a local one: a lobby still there could start a match over it)
    const st = this.online;
    st.lobby?.dispose();
    st.lobby = null;
    if (st.net) {
      st.net.close();
      st.net = null;
    }
    const n = Math.max(1, Math.min(4, s.players.length)) as 1 | 2 | 3 | 4;
    this.playing = s.players.slice(0, n);
    this.reader.setPlayers(this.playing);
    this.keys.clear();
    this.menus?.close();
    this.phase = 'match';
    this.pauseOpen = false;
    this.backHeld = true;
    this.shell.sound.hurry();
    this.app.setMenuMusic(false);
    this.daily = s.daily ?? null;
    this.setup = s.daily
      ? dailySetup(s.daily)
      : { players: n, mode: n === 1 ? s.mode : 0, levels: s.levels.slice(0, n), roundsToWin: s.roundsToWin, sameDraw: n > 1 && s.sameDraw };
    if (s.daily) dailyStarted(s.daily);
    this.makeBots();
    this.app.startMatch(this.setup);
    this.shell.showGame(true, this.touchLayout(n));
    this.turnHint(n);
  }

  /** The on-screen buttons of a match of `fields` players: those of this machine's touch players, if any. */
  private touchLayout(fields: number): TouchLayout | null {
    const sides = this.playing.map((id) => touchSet(id)).filter((s) => !!s);
    if (!sides.length) return null;
    return { whole: sides.some((s) => !s.side), left: sides.some((s) => s.side === 'left'), right: sides.some((s) => s.side === 'right'), fields };
  }

  /**
   * A phone held upright: the wide picture of three or four players is a strip across it, its texts too small to
   * read; a note says so for a few seconds (one or two players fit across the screen, with the buttons below).
   */
  private turnHint(players: number): void {
    const upright = matchMedia('(orientation: portrait)').matches && matchMedia('(pointer: coarse)').matches;
    if (players < 3 || !upright) return;
    const msg = text(this.lang, 'turnPhone');
    this.showNote(msg);
    const off = () => {
      window.removeEventListener('resize', off);
      if (this.note?.textContent === msg) this.showNote('');
    };
    window.addEventListener('resize', off);
    setTimeout(off, 5000);
  }

  /** A network match: every machine runs the same game from everybody's pads (src/net/netMatch.ts). */
  startNet(lobby: LobbyModel, start: NetStart): void {
    const app = this.app;
    const net = lobby.net;
    this.playing = start.slots.map((s) => (s.owner === net.myId ? s.ctl : ''));
    this.netNames = start.slots.map((s) => s.name);
    const sets = start.slots.map((s) => (s.owner === net.myId ? this.prefs.find(s.ctl) : null));
    const firstKeys = sets.findIndex((s) => s?.kind === 'keys');
    // (the keys this machine's players play with are not dialog keys in this match)
    this.reader.setPlayers(start.slots.filter((s) => s.owner === net.myId).map((s) => s.ctl));
    this.keys.clear();
    this.menus?.close();
    this.phase = 'match';
    this.shell.sound.hurry();
    app.setMenuMusic(false);
    app.startMatch(start.setup);
    const match = new NetMatch(app, net, start, { paused: () => app.paused(), inputDelay: start.setup.players > 2 ? 2 : 1 });
    match.onEvent = (e) => {
      if (e.type === 'waiting') {
        // (a machine whose page is hidden says so: everybody sees why the game waits)
        const why = e.away.length ? text(this.lang, 'leftWindow', { list: e.away.join(', ') }) : '';
        this.showNote(e.names.length ? why || text(this.lang, 'waitingFor', { list: e.names.join(', ') }) : '');
      } else if (e.type === 'desync') this.showNote(text(this.lang, 'outOfSync'));
      else if (e.type === 'left') this.menus?.toast(`${e.name} · ${text(this.lang, 'chatLeft')}`, true);
      else if (e.type === 'ended') this.endNet(e.result as MatchResult | undefined, e.reason);
    };
    const bots = sets.map((s, i) => (s?.kind === 'cpu' ? new CpuPlayer((s.cpu ?? 0) as Difficulty, (start.setup.seed + i * 7919) >>> 0) : null));
    this.net = { match, lobby, sets, firstKeys, bots };
    this.shell.showGame(true, this.touchLayout(start.setup.players));
  }

  private netNames: string[] = [];

  private get lang(): number {
    return this.menus?.lang ?? 0;
  }

  /** The end of a network match: back to the lobby, with who won. */
  private endNet(result: MatchResult | undefined, reason: EndReason): void {
    const n = this.net;
    if (!n) return;
    n.match.dispose();
    this.net = null;
    this.showNote('');
    const menus = this.ensureMenus();
    this.phase = 'menus';
    this.shell.showGame(false);
    if (n.lobby.net.hostLost) {
      n.lobby.dispose();
      this.online.lobby = null;
    } else n.lobby.resume();
    // the game may still be in its match (the host left): it idles until the next one
    this.app.setMenuMusic(true, true);
    menus.open('online');
    if (result && result.winner >= 0) menus.toast(text(this.lang, 'winner', { name: this.netNames[result.winner] ?? '' }));
    else if (n.lobby.net.hostLost) menus.toast(text(this.lang, 'hostLeft'), true);
    else if (reason === 'desync') menus.toast(text(this.lang, 'outOfSync'), true);
    else if (reason === 'dropped') menus.toast(text(this.lang, 'droppedOut'), true);
  }

  private showNote(msg: string): void {
    if (!msg) {
      this.note?.remove();
      this.note = null;
      return;
    }
    if (!this.note) {
      this.note = document.createElement('div');
      this.note.className = 'net-note';
      this.note.setAttribute('role', 'status');
      document.body.appendChild(this.note);
    }
    this.note.textContent = msg;
  }

  /** The TV app: leave it. */
  leave(): void {
    const host = (window as unknown as { AndroidHost?: { exit?: () => void } }).AndroidHost;
    if (host?.exit) host.exit();
  }
}
