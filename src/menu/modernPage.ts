// The modern page (the default page, `/`): the original's intro, then the modern menus (src/menu/index.tsx), and
// games on the canvas driven by one pad byte per player per frame (src/input, src/game/modern.ts). The shell
// (src/platform/shell.ts) hands this page its keys, touch buttons and frames; the classic pages (`?classic`,
// `?2008`) never create it and keep the shell's own input.

import type { Shell } from '../platform/shell.ts';
import type { MatchResult, ModernHooks } from '../game/modern.ts';
import { STATE_GAME } from '../game/state.ts';
import { Menus } from './index.tsx';
import type { LocalStart, ShownResult } from './ctx.ts';
import { ControlPrefs, learnKey, loadKeyboardLayout } from '../input/sets.ts';
import { KeyState, PadReader } from '../input/players.ts';
import { anyButton } from '../input/gamepads.ts';
import { text } from './strings.ts';
import { linkCode, type OnlineState } from './online.tsx';
import type { LobbyModel } from './lobbyModel.ts';
import { NetMatch, type EndReason, type NetStart } from '../net/netMatch.ts';
import type { ControlSet } from '../input/sets.ts';

type Phase = 'intro' | 'menus' | 'match';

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
  net: { match: NetMatch; lobby: LobbyModel; sets: (ControlSet | null)[]; firstKeys: number } | null = null;
  /** the online session and lobby (kept while matches are played) */
  readonly online: OnlineState = { net: null, lobby: null, link: linkCode(), startNet: (l, s) => this.startNet(l, s) };
  /** a note over the game during a network match ("waiting for…", "out of sync") */
  private note: HTMLDivElement | null = null;

  constructor(shell: Shell) {
    this.shell = shell;
    this.reader = new PadReader(this.prefs, this.keys);
    void loadKeyboardLayout();
    window.addEventListener('blur', () => this.keys.clear());
    window.addEventListener('focus', () => void loadKeyboardLayout());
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

  private ensureMenus(): Menus {
    if (!this.menus) {
      this.menus = new Menus(this.app, this.prefs, this.reader, {
        startLocal: (s) => this.startLocal(s),
        leave: () => this.leave(),
        online: this.online,
      });
    }
    return this.menus;
  }

  // ------------------------------------------------------------------------------------------ input

  onKey(e: KeyboardEvent, code: string, down: boolean): void {
    if (down) learnKey(e);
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
    } else if (this.phase === 'match') {
      if (GAME_KEYS.test(code)) e.preventDefault();
    }
  }

  /** An on-screen button of a phone (src/platform/touch.ts). */
  touchKey(code: string, down: boolean): void {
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
    if (held && !this.padHeld) {
      this.shell.sound.unlock();
      if (this.phase === 'intro') this.app.skipIntro();
    }
    this.padHeld = held;
    if (this.phase === 'match') {
      if (this.net) return;
      const s = this.app.state;
      const dialog = !!s && s.acceptsJoyNav() !== 0;
      this.app.stepPads(this.reader.read(dialog));
    } else {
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
      return set ? this.reader.bitsOf(set, dialog, slot === n.firstKeys) | (slot === first ? stray : 0) : 0;
    });
    // a key pressed and let go between two frames counts once a frame has seen it
    if (steps > 0) {
      this.keys.frameDone();
      this.reader.touch.frameDone();
    }
  }

  /** What the TV remote's Back is now: Start during play (the pause panel), B elsewhere. */
  backMeans(): 'back' | 'pause' {
    if (this.phase !== 'match') return 'back';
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
    const menus = this.ensureMenus();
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
    this.shell.sound.hurry();
    this.app.setMenuMusic(false);
    this.app.startMatch({ players: n, mode: n === 1 ? s.mode : 0, levels: s.levels.slice(0, n), roundsToWin: s.roundsToWin, sameDraw: n > 1 && s.sameDraw });
    this.shell.showGame(true, this.playing.includes('touch'));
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
    this.net = { match, lobby, sets, firstKeys };
    this.shell.showGame(true, this.playing.includes('touch'));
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
