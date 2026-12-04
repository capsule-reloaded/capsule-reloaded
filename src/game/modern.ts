// The game as the modern pages use it: their own menus around the original's game screens, local games of 1 to 4
// players driven by one input byte per player per frame, and network games that save, load and re-simulate the
// game (rollback). The classic pages (`?classic`, `?2008`) never set `app.modern`, and none of this runs there.
//
// ============================================================================================== the API
//
//   const app = new CapsuleApp(assets, host, { fixes: RELOADED, language, modern: hooks });  // or app.modern = hooks
//   interface ModernHooks { menuRequested(result: MatchResult): void }
//
//   After the intro (CONFIRM or BACK in a pad, or app.skipIntro(), ends it early), and whenever the game would build
//   the original's menu or quit, the app calls hooks.menuRequested(result) and idles: no state of the original,
//   a black 800 x 600 picture, cheap frames, the menu music if app.setMenuMusic(true). Then:
//
//   app.startMatch(setup: MatchSetup): void     the game, faded in, with these choices; Settings.dat is not written
//   app.stepPads(pads: Uint8Array): void        one frame (1/60 s); pads[i] = PAD bits of player i, left to right
//   app.saveState(): Snapshot                   everything the next frames depend on (not the picture: the next
//   app.loadState(s: Snapshot): void            frame draws it whole); exact: see tests/modern-snapshot.test.ts
//   app.checksum(): number                      a 32-bit hash of the game's rules state (fields, capsules, scores,
//                                               dialogs, random numbers, clock), for desync checks between machines
//   app.muted: boolean                          true while re-simulating: nothing reaches the SoundOutput
//   app.syncSound(): void                       after muted frames: what is heard follows the model again
//   app.skipIntro(): void
//   app.setMenuMusic(on: boolean, now = false): void   while idle: the menu music, by the original's rule (a 1 in
//                                               3501 chance per frame once it has ended), or at once with `now`
//   app.volumes(): { effects: number; music: number }  0..100 as the original's sliders
//   app.setVolumes(effects: number, music: number): void   as Enter on SOUND VOLUME: same bytes, same sound system
//   app.setLanguage(n: number): boolean         as the language list: lang.cfg written, the strings loaded
//   app.languageNames(): string[]; app.languageIndex(): number; app.text(i: number): string
//   app.bestScores(): BestScore[]               the 10 best scores; app.bestTimes(level 1..20): BestTime[]
//   app.bestRank(result): number                the row a result gets in its table, -1 for none
//   app.recordBest(result, name: string | null): number   writes it as the original's name entry does, saves
//
// Players and fields: player 0 is the left field. With two players that is the original's "player 1" (`pg[1]`)
// and player 1 its "player 2" (`pg[0]`). Each field's falling capsule reads five virtual scan codes,
// PAD_SCAN + 5 * player + k (k: left, right, down, clockwise, anticlockwise), which `stepPads` writes into
// `keyboard.device`; no joystick. The dialogs (GET READY, pause, round and game panels) get Enter, Esc, Up and Down
// from the edges of CONFIRM, BACK, UP and DOWN of any player, computed inside the step from the pads of the step
// before (part of the snapshot). So a local game and a network game are the same thing: one pad byte per player
// per frame.
//
// 3 and 4 players: src/game/play/partyGame.ts, a 1440 x 810 picture (`app.backBuffer` changes size when such a
// match starts and when it ends; 1 and 2 players stay 800 x 600).

import { VK } from '../engine/input.ts';
import { saveMemento, loadMemento, type Memento } from '../engine/memento.ts';
import { fistp } from '../engine/num.ts';
import { TILE, type Surface } from '../engine/surface.ts';
import { Between, Track } from '../engine/between.ts';
import { SND, type CapsuleApp } from './app.ts';
import { widen, narrow, STR_NAMELESS } from './menu/menuSystem.ts';
import { Intro } from './scenes/intro.ts';
import { FinalScene } from './scenes/finalScene.ts';
import { NAME_SIZE } from './settings.ts';
import { AppState, STATE_MENU } from './state.ts';
import { TheGame } from './play/theGame.ts';
import { isRealCell, type Playground } from './play/playground.ts';
import { StaticCapsule } from './play/staticCapsule.ts';
import type { CapsuleMenu } from './menu/capsuleMenu.ts';

/** The bits of a pad byte. */
export const PAD = {
  LEFT: 1,
  RIGHT: 2,
  DOWN: 4,
  /** turn clockwise */
  CW: 8,
  /** turn anticlockwise */
  CCW: 16,
  UP: 32,
  CONFIRM: 64,
  BACK: 128,
} as const;

/** The first virtual scan code: player p's key k (0 left, 1 right, 2 down, 3 clockwise, 4 anticlockwise) is PAD_SCAN + 5p + k. */
export const PAD_SCAN = 0xe8;

/** Players at most. */
export const MAX_PLAYERS = 4;

/** The size of the 3 and 4 player picture. */
export const PARTY_W = 1440;
export const PARTY_H = 810;

/**
 * Network games: `MatchSetup.settleDelay` when the setup does not give it (frames, a third of a second). With it
 * (and the round panels closing as long after the first press, TheGame.netPanel), no frame of a player's own field
 * was shown other than it really was, up to 600 ms one way with jitter and 4 machines (tools/dev/net-latency.ts;
 * without: 1.4 % of the frames, 4.3 corrections a minute).
 */
export const SETTLE_DELAY = 20;

/** Id of the state the app idles in while the modern menus are shown. */
export const STATE_MODERN = 7;

export interface MatchSetup {
  players: 1 | 2 | 3 | 4;
  /** 0 NORMAL, 1 TIME CHALLENGE (1 player only; 0 otherwise) */
  mode: 0 | 1;
  /** start level per player, left to right: 1 to 20 (as the original's sliders) */
  levels: readonly number[];
  /** 2 to 4 players: rounds a player must win, 1 to 9 (the original's slider: 1 to 5) */
  roundsToWin: number;
  /** network games: the same everywhere; the game's random numbers are then seeded from it and the game clock */
  seed?: number;
  /**
   * 2 to 4 players: every field gets the same bugs and the same capsules (colours, orientation, and the same
   * Bomber or Flasher for each reward), from random numbers of its own started from one seed at each round
   * (`CapsuleApp.sameDrawOn`). Off or absent: the game's own random numbers, as the original. One player with a
   * `seed` (the daily challenge): the field's bugs and capsules come from that seed alone, on every machine.
   */
  sameDraw?: boolean;
  /**
   * Network games (src/net/netMatch.ts sets it), 2 to 4 players without `sameDraw`: every field draws its bugs, its
   * capsules, its rewards and the rest of what it does from random numbers of its own, started at each round from
   * the round's seed and the player (`Playground.ownDraws`), so that another player's pad arriving late never
   * changes this player's next capsule. Off or absent: the game's own random numbers, as the original.
   */
  ownDraws?: boolean;
  /**
   * Network games (src/net/netMatch.ts sets it), 2 to 4 players: GET READY closes only once every player has pressed
   * CONFIRM, this many frames after the last press (TheGame.netReady), instead of at anybody's first press. Absent:
   * as the original.
   */
  readyDelay?: number;
  /** with `readyDelay`: the players ready at once (bits, left to right): the computer's players */
  readyAuto?: number;
  /**
   * Network games, 2 to 4 players: teasing capsules arrive at the field they are sent to this many frames later
   * (Playground.receiveTeasers), and a decided round stops the fields this many frames after it is decided (its
   * result does not change meanwhile). So every machine knows of them before they show, however late the pads
   * that caused them arrive. Absent: SETTLE_DELAY when `readyDelay` is there (a network game), else 0, as the
   * original.
   */
  settleDelay?: number;
}

export interface MatchResult {
  /**
   * 'intro': the intro has ended (no match yet). 'end': the match ended (game over, a level of the time challenge
   * done, the match won, the ending after level 25). 'exit': EXIT TO MAIN MENU in the pause panel. 'quit': EXIT GAME
   * in the pause panel.
   */
  reason: 'intro' | 'end' | 'exit' | 'quit';
  /** the match as it was asked for, null after the intro */
  setup: MatchSetup | null;
  /**
   * 1 player: what the original's menu would put in its tables: the score (NORMAL) or the time in milliseconds of
   * the level completed (TIME CHALLENGE); 0 for nothing
   */
  score: number;
  /** the level that goes with `score` (0 for nothing) */
  level: number;
  /** 1 player: the level the game was at when it ended */
  reached: number;
  /** 2 to 4 players: rounds won, per player left to right */
  wins: number[];
  /** 2 to 4 players: the player who won the match, -1 if none (left before the end) */
  winner: number;
}

/** The match being played (app.match): its setup, the levels as they go on (level 21 after the interlude). */
export interface Match extends Omit<MatchSetup, 'levels'> {
  levels: number[];
}

export interface ModernHooks {
  /** the game would go to the original's menu or quit: the modern menus take over (the app idles) */
  menuRequested(result: MatchResult): void;
}

export interface BestScore {
  name: string;
  score: number;
  level: number;
}

export interface BestTime {
  name: string;
  /** milliseconds; 3600000 (60:00:00) is an empty row */
  ms: number;
}

/** A saved game (opaque): see `saveState`. */
export interface Snapshot {
  readonly memento: Memento;
  /** the game's picture, by tiles */
  readonly picture: PictureSave | null;
  /** the picture's size then (it changes when a 3 or 4 player match starts or ends) */
  readonly width: number;
  readonly height: number;
}

// ================================================================================================ idle

/** What the app runs while the modern menus are shown: nothing, on black. */
export class ModernIdle extends AppState {
  /** the menu music may play (`setMenuMusic`) */
  music = false;

  override init(app: CapsuleApp): number {
    super.init(app);
    this.id = STATE_MODERN;
    return 1;
  }

  update(): number {
    return 1;
  }

  draw(target: Surface): void {
    target.fill(0, null);
  }

  acceptsJoyNav(): number {
    return 0;
  }
}

/** What follows the state that is running now, as the modern menus see it. */
function resultOf(app: CapsuleApp, reason: MatchResult['reason'] | null): MatchResult {
  const s = app.state;
  const setup = app.matchAsked;
  const out: MatchResult = { reason: 'end', setup, score: app.pendingScore >>> 0, level: app.pendingLevel & 0xff, reached: 0, wins: [], winner: -1 };
  if (s instanceof Intro || (s === null && setup === null)) out.reason = 'intro';
  else if (s instanceof TheGame) {
    if (s.dlgPause) out.reason = s.runState === 2 ? 'quit' : 'exit';
    out.reached = s.level;
    if (s.players === 2) out.wins = [s.winsP1, s.winsP2];
    else if (s.players > 2) out.wins = (s as TheGame & { wins: number[] }).wins.slice();
  } else if (s instanceof FinalScene) out.reached = 25;
  if (reason) out.reason = reason;
  if (setup && out.wins.length > 0) out.winner = out.wins.findIndex((w) => w >= setup.roundsToWin);
  // what the original's menu does with a game played with the cheats on: no place in the tables
  if (app.cheatsOn !== 0 || out.reason === 'exit' || out.reason === 'quit') {
    out.score = 0;
    out.level = 0;
  }
  return out;
}

/**
 * Instead of the original's menu (StartMenu) or the end of the application (the fade-out to Quit): the state
 * ends, the picture goes back to 800 x 600 and black, and the modern menus are told.
 */
export function enterIdle(app: CapsuleApp, reason: MatchResult['reason'] | null): void {
  const result = resultOf(app, reason);
  app.pendingScore = 0;
  app.pendingLevel = 0;
  if (app.state) {
    app.state.shutdown();
    app.state = null;
  }
  app.sound[SND.MENU_MUSIC].stop(0);
  app.sound[SND.GAME_MUSIC].stop(0);
  app.setPictureSize(800, 600);
  app.backBuffer.fill(0, null);
  app.match = null;
  app.matchAsked = null;
  const idle = new ModernIdle();
  idle.init(app);
  app.state = idle;
  app.nextState = 1;
  app.modern?.menuRequested(result);
}

/** The music the frame may start: the game's in a game, the menu's in the original's menu or when the idle state allows it. */
export function musicNow(app: CapsuleApp): number {
  const s = app.state;
  if (!s) return -1;
  const id = s.getId();
  if (id === 2) return SND.GAME_MUSIC;
  if (id === STATE_MENU || (s instanceof ModernIdle && s.music)) return SND.MENU_MUSIC;
  return -1;
}

/** `setMenuMusic` */
export function setMenuMusic(app: CapsuleApp, on: boolean, now: boolean): void {
  const s = app.state;
  if (!(s instanceof ModernIdle)) return;
  s.music = on;
  const m = app.sound[SND.MENU_MUSIC];
  if (!on) m.stop(0);
  else if (now && m.isPlaying(0) === 0 && (!app.fixes.musicVolume || app.settings.musicVolume !== 0)) m.play(0, 0, 0);
}

// ================================================================================================ matches

/** The setup made safe: the ranges of the original's sliders. */
export function checkedSetup(setup: MatchSetup): MatchSetup {
  const players = Math.max(1, Math.min(MAX_PLAYERS, Math.trunc(setup.players))) as MatchSetup['players'];
  const levels: number[] = [];
  for (let i = 0; i < players; i++) {
    const l = Math.trunc(setup.levels[i] ?? setup.levels[0] ?? 1);
    levels.push(Math.max(1, Math.min(20, Number.isFinite(l) ? l : 1)));
  }
  const rounds = Math.trunc(setup.roundsToWin);
  const out: MatchSetup = {
    players,
    mode: players === 1 && setup.mode === 1 ? 1 : 0,
    levels,
    roundsToWin: Math.max(1, Math.min(9, Number.isFinite(rounds) ? rounds : 3)),
  };
  if (setup.seed !== undefined) out.seed = setup.seed >>> 0;
  // (one player: only with a seed, the daily challenge of the modern menus, the same for everybody that day)
  if (setup.sameDraw === true && (players >= 2 || out.seed !== undefined)) out.sameDraw = true;
  if (setup.ownDraws === true && players >= 2) out.ownDraws = true;
  if (players >= 2 && typeof setup.readyDelay === 'number' && Number.isFinite(setup.readyDelay)) {
    out.readyDelay = Math.max(0, Math.min(600, Math.trunc(setup.readyDelay)));
    out.readyAuto = (setup.readyAuto ?? 0) & ((1 << players) - 1);
    const settle = typeof setup.settleDelay === 'number' && Number.isFinite(setup.settleDelay) ? setup.settleDelay : SETTLE_DELAY;
    out.settleDelay = Math.max(0, Math.min(600, Math.trunc(settle)));
  }
  return out;
}

/**
 * `startMatch`, after the app has checked the setup: everything the match depends on is set as it is on every
 * machine (clock, pads, particles, sounds), so that the same setup and pads give the same game everywhere.
 */
export function beginMatch(app: CapsuleApp, setup: MatchSetup): void {
  // the voices' model, also with the sound off (it decides random numbers: the music)
  app.ensureSoundModel();
  // the menu's music stops as when the original's menu ends; every voice stops, so that the clock can start again
  for (const w of app.sound) for (let i = 0; i < w.voiceCount; i++) w.stop(i);
  const o = app.options;
  app.ticks = o.startTicks;
  app.resetFrameClock();
  app.nowMs = fistp(app.ticks * (1.0 / (o.frequency / 1000.0))) >>> 0;
  for (const w of app.sound) for (let i = 0; i < w.voiceCount; i++) w.setPosition(0, i);
  app.rng.calls = 0;
  app.particles.init(500, 0);
  for (let k = 0; k < 5 * MAX_PLAYERS; k++) app.keyboard.device[PAD_SCAN + k] = 0;
  app.keyboard.state.fill(0);
  // every button counts as held at the start: the press that started the match (OK, A, Enter, still down on the
  // first frame) does not also close GET READY; a dialog key needs a release and a press. The same on every
  // machine of a network game, whatever its players hold.
  app.pads.fill(0xff);
  app.pendingScore = 0;
  app.pendingLevel = 0;
  app.match = { ...setup, levels: setup.levels.slice() };
  app.matchAsked = { ...setup, levels: setup.levels.slice() };
  if (app.state) {
    app.state.shutdown();
    app.state = null;
  }
  app.fadeState = 0;
  app.startGame();
  app.startFadeIn(3.0);
}

/** The five virtual scan codes of player `p`, in the order of Capsule.setKeys. */
export function padKeys(p: number): [number, number, number, number, number] {
  const b = PAD_SCAN + 5 * p;
  return [b, b + 1, b + 2, b + 3, b + 4];
}

/** `stepPads`, before the frame: the pads into the keyboard, the dialog keys from their edges. */
export function applyPads(app: CapsuleApp, pads: Uint8Array): void {
  const dev = app.keyboard.device;
  const before = app.pads;
  for (let p = 0; p < MAX_PLAYERS; p++) {
    const b = p < pads.length ? pads[p] & 0xff : 0;
    const base = PAD_SCAN + 5 * p;
    dev[base] = b & PAD.LEFT ? 0x80 : 0;
    dev[base + 1] = b & PAD.RIGHT ? 0x80 : 0;
    dev[base + 2] = b & PAD.DOWN ? 0x80 : 0;
    dev[base + 3] = b & PAD.CW ? 0x80 : 0;
    dev[base + 4] = b & PAD.CCW ? 0x80 : 0;
  }
  // network games: GET READY waits for every player (TheGame.netReady); no dialog key reaches it meanwhile
  const m = app.match;
  const s = app.state;
  const net = m && m.readyDelay !== undefined && s instanceof TheGame ? s : null;
  const ready = net && net.dlgReady !== null && net.readyIn !== -2 ? net : null;
  // network games: a round's or the match's panel closes a moment after the first press (TheGame.netPanel)
  const ending = net && !ready && !net.dlgReady && !net.dlgPause && (net.dlgDone || net.dlgOver) ? net : null;
  if (net && !ending && !net.dlgDone && !net.dlgOver) net.panelIn = -1;
  const panel = ending && ending.panelIn !== -2 ? ending : null;
  let confirmed = 0;
  for (let p = 0; p < MAX_PLAYERS; p++) {
    const b = p < pads.length ? pads[p] & 0xff : 0;
    const pressed = b & ~before[p];
    before[p] = b;
    if (pressed === 0) continue;
    if (ready || panel) {
      if (pressed & PAD.CONFIRM) confirmed |= 1 << p;
      continue;
    }
    if (app.state instanceof Intro) {
      if (pressed & (PAD.CONFIRM | PAD.BACK)) app.state.skip();
      continue;
    }
    if (pressed & PAD.UP) app.onKeyDown(VK.UP);
    if (pressed & PAD.DOWN) app.onKeyDown(VK.DOWN);
    if (pressed & PAD.CONFIRM) app.onKeyDown(VK.RETURN);
    if (pressed & PAD.BACK) app.onKeyDown(VK.ESCAPE);
  }
  if (ready) ready.netReady(confirmed, m!.readyDelay!, m!.readyAuto ?? 0);
  if (panel) panel.netPanel(confirmed !== 0, m!.readyDelay!);
}

// ============================================================================================== snapshots

/** What a snapshot leaves out: what does not change during a game, and what the app restores itself. */
export function snapshotSkip(app: CapsuleApp, extra: readonly object[]): Set<object> {
  const a = app as unknown as Record<string, object>;
  const skip = new Set<object>([
    app.assets,
    app.host,
    app.options,
    app.fixes,
    app.settings,
    app.language,
    app.font,
    app.fontSheet,
    app.bugBlueBig,
    app.bugYellowBig,
    app.bugRedBig,
    app.bugBlueSmall,
    app.bugYellowSmall,
    app.bugRedSmall,
    app.capsulesNext,
    app.capsules,
    app.bomber,
    app.bomb,
    app.borders,
    app.logo,
    app.background,
    app.work,
    app.backBuffer,
    app.between,
  ]);
  // (`soundLink` always exists: the sound follower in it is left out however late it is made)
  for (const k of ['betweenPicture', 'savedBytes', 'fadesApplied', 'soundLink']) if (a[k]) skip.add(a[k]);
  // the rules themselves (the app keeps them in `snapshotRules`)
  skip.add(skip);
  if (app.modern) skip.add(app.modern);
  for (const o of extra) skip.add(o);
  return skip;
}

export const SNAPSHOT_SKIP_CLASSES = [Between, Track] as const;

/**
 * `saveState`. The pictures of the playing fields are left out but for their reference: a field draws the inside of
 * its picture whole before anything reads it, and its border is drawn once into a new picture at every level
 * (Playground.createSurface), so the picture a field had at the save still holds its border.
 */
export function saveSnapshot(app: CapsuleApp, skip: Set<object>, recycle?: Snapshot): Snapshot {
  const alsoSkip: object[] = [];
  const s = app.state;
  let picture: PictureSave | null = null;
  if (s instanceof TheGame) {
    const fields = (s as TheGame & { fields?: Playground[] }).fields ?? s.pg;
    for (const f of fields) alsoSkip.push(f.surface.pixels);
    // the game's picture: saved by tiles, apart (`savePicture`)
    if (s.buffer.exists) {
      picture = savePicture(s.buffer, s.volatileRects());
      alsoSkip.push(s.buffer.pixels, picture.tiles);
    }
  }
  const memento = saveMemento([app], { skip, alsoSkip, skipClasses: SNAPSHOT_SKIP_CLASSES }, recycle?.memento);
  return { memento, picture, width: app.backBuffer.width, height: app.backBuffer.height };
}

export function loadSnapshot(app: CapsuleApp, s: Snapshot): void {
  loadMemento(s.memento);
  if (s.picture) loadPicture(s.picture);
  app.setPictureSize(s.width, s.height);
}

/** A picture saved by tiles (`savePicture`). */
export interface PictureSave {
  readonly pixels: Uint32Array;
  readonly tiles: Uint32Array;
  /** the tiles' numbers at the save */
  readonly versions: Uint32Array;
  /** each tile's pixels at the save (row by row), null for a tile the game draws whole before it reads it */
  readonly copies: (Uint32Array | null)[];
  readonly width: number;
  readonly height: number;
  readonly cols: number;
  /** the tiles not saved (1), and the rectangles they were worked out from */
  readonly volatileKey: string;
  readonly inside: Uint8Array;
}

/** The last save of each picture: tiles that have not changed since share its copies. */
const lastPictureSave = new WeakMap<Uint32Array, PictureSave>();

/**
 * The game's picture (TheGame.buffer) by tiles of TILE x TILE pixels: only the tiles drawn into since the last save
 * are copied, the others share that save's copies; tiles entirely inside `volatile` (the fields: each frame draws
 * them whole before anything reads them) are not saved at all. The first save of a picture starts its tracking.
 */
export function savePicture(surface: Surface, volatile: readonly { left: number; top: number; right: number; bottom: number }[]): PictureSave {
  if (!surface.tiles) surface.track();
  const tiles = surface.tiles!;
  const W = surface.width;
  const H = surface.height;
  const cols = surface.tileCols;
  const pixels = surface.pixels;
  const last = lastPictureSave.get(pixels);
  // which tiles lie inside the rectangles (the same as last time, usually)
  const key = volatile.map((r) => `${r.left},${r.top},${r.right},${r.bottom}`).join(';');
  let inside = last && last.volatileKey === key ? last.inside : null;
  if (!inside) {
    // (set when they change only: the surface's field is part of the snapshot)
    surface.volatile = volatile;
    inside = new Uint8Array(tiles.length);
    for (let i = 0; i < tiles.length; i++) {
      const x0 = (i % cols) * TILE;
      const y0 = Math.trunc(i / cols) * TILE;
      const x1 = Math.min(W, x0 + TILE);
      const y1 = Math.min(H, y0 + TILE);
      for (const r of volatile) if (x0 >= r.left && y0 >= r.top && x1 <= r.right && y1 <= r.bottom) inside[i] = 1;
    }
  }
  const copies: (Uint32Array | null)[] = new Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    if (inside[i]) {
      copies[i] = null;
      continue;
    }
    if (last && last.versions[i] === tiles[i] && last.copies[i]) {
      copies[i] = last.copies[i];
      continue;
    }
    const x0 = (i % cols) * TILE;
    const y0 = Math.trunc(i / cols) * TILE;
    const x1 = Math.min(W, x0 + TILE);
    const y1 = Math.min(H, y0 + TILE);
    const w = x1 - x0;
    const c = new Uint32Array(w * (y1 - y0));
    for (let y = y0, k = 0; y < y1; y++, k += w) c.set(pixels.subarray(y * W + x0, y * W + x1), k);
    copies[i] = c;
  }
  const save: PictureSave = { pixels, tiles, versions: tiles.slice(), copies, width: W, height: H, cols, volatileKey: key, inside };
  lastPictureSave.set(pixels, save);
  return save;
}

/** Back to a picture saved by tiles: the tiles drawn into since are written back. */
export function loadPicture(p: PictureSave): void {
  const { pixels, tiles, versions, copies, width: W, height: H, cols } = p;
  for (let i = 0; i < tiles.length; i++) {
    const c = copies[i];
    if (!c || tiles[i] === versions[i]) continue;
    const x0 = (i % cols) * TILE;
    const y0 = Math.trunc(i / cols) * TILE;
    const x1 = Math.min(W, x0 + TILE);
    const y1 = Math.min(H, y0 + TILE);
    const w = x1 - x0;
    for (let y = y0, k = 0; y < y1; y++, k += w) pixels.set(c.subarray(k, k + w), y * W + x0);
    tiles[i] = versions[i];
  }
}

// =============================================================================================== checksum

/** FNV-1a over 32-bit words. */
class Hash {
  h = 0x811c9dc5;
  private readonly f = new Float64Array(1);
  private readonly u = new Uint32Array(this.f.buffer);

  int(v: number): void {
    let h = this.h;
    for (let i = 0; i < 4; i++) {
      h ^= (v >>> (8 * i)) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
    this.h = h >>> 0;
  }

  num(v: number): void {
    if (Number.isInteger(v) && Math.abs(v) < 2 ** 31) this.int(v | 0);
    else {
      this.f[0] = v;
      this.int(this.u[0]);
      this.int(this.u[1]);
    }
  }

  bool(v: boolean | null | undefined): void {
    this.int(v ? 1 : 0);
  }
}

function hashSprite(h: Hash, s: { x: number; y: number; vx: number; vy: number; anim: number; framePos: number; id: number; finished: number; visible: number; active: number }): void {
  h.num(s.x);
  h.num(s.y);
  h.num(s.vx);
  h.num(s.vy);
  h.int(s.anim);
  h.num(s.framePos);
  h.int(s.id);
  h.int(s.finished);
  h.int(s.visible);
  h.int(s.active);
}

function hashDialog(h: Hash, d: CapsuleMenu | null): void {
  h.bool(d !== null);
  if (!d) return;
  h.int(d.state);
  h.int(d.sel);
  h.num(d.t);
  h.int(d.result);
}

function hashField(h: Hash, f: Playground): void {
  h.int(f.state);
  h.int(f.score);
  h.int(f.speedLevel);
  h.num(f.speedTimer);
  h.int(f.blueCount);
  h.int(f.redCount);
  h.int(f.yellowCount);
  h.int(f.killCounter);
  h.int(f.needSpawn);
  h.int(f.settle);
  h.int(f.pendingSpecial);
  h.int(f.pendingTeasers);
  // (network games: the teasing capsules on their way; nothing is added to the hash without them)
  for (const c of f.teasersComing) h.int(c);
  h.int(f.keptReward);
  h.int(f.nextColorA);
  h.int(f.nextColorB);
  h.int(f.nextOrient);
  h.int(f.level);
  h.num(f.pauseAngle);
  h.bool(f.fallBeat);
  if (f.sameDraw || f.ownDraws) {
    // same draw, own draws: the field's own random numbers (nothing is added to the hash without them)
    h.int(f.layoutDraws.current);
    h.int(f.capsuleDraws.current);
    h.int(f.rewardDraws.current);
    if (f.ownDraws) h.int(f.ownMoreDraws.current);
  }
  const c = f.capsule;
  hashSprite(h, c);
  h.int(c.o);
  h.int(c.type);
  h.int(c.moveDir);
  h.num(c.moveProgress);
  h.num(c.fallSpeed);
  h.int(c.rotLatch);
  h.int(c.lastBombMs);
  h.num(c.landY);
  h.int(c.colorMain);
  h.int(c.colorPartner);
  h.int(c.slideKey);
  h.num(c.slideHeld);
  h.int(c.slidePress);
  hashSprite(h, c.bomb);
  for (let i = 0; i < f.grid.length; i++) {
    const cell = f.grid[i];
    if (cell === null) h.int(0);
    else if (!isRealCell(cell)) h.int(1);
    else {
      hashSprite(h, cell);
      if (cell instanceof StaticCapsule) {
        h.int(cell.targetRow);
        h.int(cell.col);
        h.int(cell.row);
      }
    }
  }
}

/** `checksum` */
export function gameChecksum(app: CapsuleApp): number {
  const h = new Hash();
  h.int(app.rng.current);
  h.int(app.rng.calls);
  h.int(app.nowMs);
  h.int(app.fadeState);
  h.num(app.fadeLevel);
  h.int(app.nextState);
  h.int(app.pendingScore);
  h.int(app.pendingLevel);
  for (let i = 0; i < app.pads.length; i++) h.int(app.pads[i]);
  for (const w of app.sound) {
    for (let i = 0; i < w.voiceCount; i++) {
      const v = w.voiceState(i)!;
      h.bool(v.playing);
      h.bool(v.loop);
      h.num(v.startTick);
      h.int(v.startPos);
    }
  }
  const s = app.state;
  h.int(s ? s.getId() : -1);
  if (s instanceof TheGame) {
    h.int(s.players);
    h.int(s.level);
    h.int(s.level2);
    h.int(s.winsP1);
    h.int(s.winsP2);
    h.int(s.timeMs);
    h.int(s.runState);
    h.num(s.laughTimer);
    h.bool(s.roundDecided);
    h.bool(s.roundDrawn);
    h.int(s.graceFrames);
    if (s.panelIn !== -1) h.int(s.panelIn);
    if (s.settleWinner !== -3) {
      // (network games: a result waiting to show; nothing is added to the hash without it)
      h.int(s.settleWinner);
      h.int(s.settleIn);
    }
    hashDialog(h, s.dlgPause);
    hashDialog(h, s.dlgOver);
    hashDialog(h, s.dlgDone);
    hashDialog(h, s.dlgReady);
    const fields = (s as TheGame & { fields?: Playground[] }).fields ?? (s.players === 1 ? [s.pg[0]] : [s.pg[0], s.pg[1]]);
    for (const f of fields) hashField(h, f);
    const wins = (s as TheGame & { wins?: number[] }).wins;
    if (wins) for (const w of wins) h.int(w);
  }
  return h.h >>> 0;
}

// ======================================================================================== menus' helpers

/** A name of the tables as Latin-1 text (the original keeps 1-byte characters). */
function nameAt(bytes: Uint8Array, off: number): string {
  let s = '';
  for (let i = 0; i < NAME_SIZE; i++) {
    const c = bytes[off + i];
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

export function bestScores(app: CapsuleApp): BestScore[] {
  const st = app.settings;
  const out: BestScore[] = [];
  for (let i = 0; i < 10; i++) out.push({ name: nameAt(st.bytes, st.scoreNameOffset(i)), score: st.u32(st.scoreOffset(i)), level: st.u8(st.scoreLevelOffset(i)) });
  return out;
}

export function bestTimes(app: CapsuleApp, level: number): BestTime[] {
  const st = app.settings;
  const out: BestTime[] = [];
  if (!(level >= 1 && level <= 20)) return out;
  for (let i = 0; i < 10; i++) out.push({ name: nameAt(st.bytes, st.timeNameOffset(level, i)), ms: st.u32(st.timeOffset(level, i)) });
  return out;
}

/** The row `result` gets in its table, as the original's menu finds it; -1 for none. */
export function bestRank(app: CapsuleApp, result: MatchResult): number {
  const st = app.settings;
  const level = result.level & 0xff;
  const v = result.score >>> 0;
  if (level === 0 || v === 0 || !result.setup || result.setup.players !== 1) return -1;
  if (result.setup.mode === 0) {
    for (let i = 0; i < 10; i++) if (st.u32(st.scoreOffset(i)) < v) return i;
  } else if (level <= 20) {
    for (let i = 0; i < 10; i++) if (v < st.u32(st.timeOffset(level, i))) return i;
  }
  return -1;
}

/**
 * The result in its table, as the original's menu and its name entry write it: the rows below move down, the new
 * row gets the score (and level) or time, and the name typed (`null` or '': the original's placeholder name, as
 * when the entry is left with Esc). The name typed is also remembered for the next entry. Settings.dat is saved.
 * Returns the row, or -1 when the result has no place in the table.
 */
export function recordBest(app: CapsuleApp, result: MatchResult, name: string | null): number {
  const rank = bestRank(app, result);
  if (rank < 0) return -1;
  const st = app.settings;
  const level = result.level & 0xff;
  const v = result.score >>> 0;
  let slot: number;
  if (result.setup!.mode === 0) {
    for (let k = 8; k >= rank; k--) {
      st.bytes.copyWithin(st.scoreNameOffset(k + 1), st.scoreNameOffset(k), st.scoreNameOffset(k) + NAME_SIZE);
      st.setU32(st.scoreOffset(k + 1), st.u32(st.scoreOffset(k)));
      st.setU8(st.scoreLevelOffset(k + 1), st.u8(st.scoreLevelOffset(k)));
    }
    st.setU32(st.scoreOffset(rank), v);
    st.setU8(st.scoreLevelOffset(rank), level);
    slot = st.scoreNameOffset(rank);
  } else {
    for (let k = 8; k >= rank; k--) {
      st.bytes.copyWithin(st.timeNameOffset(level, k + 1), st.timeNameOffset(level, k), st.timeNameOffset(level, k) + NAME_SIZE);
      st.setU32(st.timeOffset(level, k + 1), st.u32(st.timeOffset(level, k)));
    }
    st.setU32(st.timeOffset(level, rank), v);
    slot = st.timeNameOffset(level, rank);
  }
  // the original's order: the placeholder name goes into the new row first (as the row opens, menuSystem.ts), then
  // the name confirmed over it, which leaves the placeholder's bytes after a shorter name's 0; an empty name
  // leaves the placeholder
  narrow(app.language.get(STR_NAMELESS), st.bytes, slot);
  const max = app.fixes.nameLimit ? NAME_SIZE - 1 : NAME_SIZE;
  const typed = (name ?? '').slice(0, max);
  if (typed.length > 0) {
    narrow(typed, st.bytes, slot);
    narrow(typed, app.lastName, 0);
  }
  app.saveSettings();
  return rank;
}

/** The name typed last in a name entry (the entry starts with it). */
export function lastName(app: CapsuleApp): string {
  return widen(app.lastName, 0).replace(/[ﾀ-￿]/g, (c) => String.fromCharCode(c.charCodeAt(0) & 0xff));
}

/** `volumes`: the two sliders of SOUND VOLUME (0..100); without `musicVolume` the music follows the sound. */
export function volumes(app: CapsuleApp): { effects: number; music: number } {
  const st = app.settings;
  const effects = Math.trunc(st.volume / 100);
  return { effects, music: app.fixes.musicVolume ? Math.trunc(st.musicVolume / 100) : effects };
}

/** `setVolumes`: what Enter on the SOUND VOLUME screen does with these slider positions. */
export function setVolumes(app: CapsuleApp, effects: number, music: number): void {
  const st = app.settings;
  const e = Math.max(0, Math.min(100, Math.round(effects)));
  const m = Math.max(0, Math.min(100, Math.round(music)));
  // the screen starts the sound system when it opens with the volume at 0, so that the slider can be heard
  if (!app.soundStarted && (e !== 0 || (app.fixes.musicVolume && m !== 0))) {
    app.soundModelOnly = false;
    app.startSound();
  }
  if (app.fixes.musicVolume) {
    st.volume = e * 100;
    st.musicVolume = m * 100;
    app.applyVolumes();
  } else {
    st.volume = e * 100;
    if (st.volume === 0) app.stopSound();
    else app.applyVolume(st.volume);
  }
  app.saveSettings();
}

/** `setLanguage`: as a choice on the language list (lang.cfg is written). */
export function setLanguage(app: CapsuleApp, n: number): boolean {
  if (!app.language.has(n)) return false;
  return app.language.setLanguage(n) === 1;
}
