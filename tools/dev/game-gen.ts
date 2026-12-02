// Writes the reference scripts of the playing field and the game state (tools/ref/scripts/game-*.json).
//
//   node tools/dev/game-gen.ts [name ...]      write all scripts, or the named ones
//   node tools/dev/game-gen.ts --list          the names
//   node tools/dev/game-gen.ts --check         compare each script's "enterGame" frame with its recording
//
// A script is a list of key presses by frame. The generator runs the remake itself while it writes one, frame
// by frame, so that a script can wait for something ("until the bugs have appeared") and so that the keys can
// be chosen by a small program that looks at the playing field: a planner that places capsules where they make
// lines, key presses from a tape, or random key mashing from a fixed seed. What comes out is an ordinary
// script; the original is then recorded with it (tools/ref/rig.py) and the remake replayed against the
// recording (tools/dev/replay.ts). If the remake and the original ever disagree, the original stops doing what
// the script's author (the remake) expected, and the frames differ from there on: exactly what the comparison
// is for.
//
// Getting into the game goes through the menus (language list on a first run, main menu, START GAME, players,
// mode, level). The remake can skip them ("enterGame": the frame in which the original created the game
// state), which is 36 frames after the Enter that leaves the last menu screen.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, startSession, type Session } from '../lib/node-host.ts';
import { compileScript, DIK, VKEY, type Script, type Step } from '../lib/script.ts';
import { WALL } from '../../src/game/play/capsuleSprite.ts';
import type { Playground } from '../../src/game/play/playground.ts';
import type { TheGame } from '../../src/game/play/theGame.ts';

const SCRIPTS = join(ROOT, 'tools', 'ref', 'scripts');
/** frames from the Enter on the last menu screen to the frame that creates the game */
const ENTER_TO_GAME = 36;

const DEFAULT = 'tools/ref/settings/menu-default.dat';
const BEST_TIME = 'tools/ref/settings/game-besttime.dat';
const BEST_SCORE = 'tools/ref/settings/game-bestscore.dat';

/** A small random number generator of the generator's own (the game's is not touched). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Start {
  players?: number;
  mode?: number;
  /** one player: the start level */
  level?: number;
  /** two players: the levels of player 1 (left field) and player 2 (right field) */
  p1Level?: number;
  p2Level?: number;
  rounds?: number;
  /** a Settings.dat (repository path) instead of first-run settings */
  settings?: string;
}

/** The keys of the two key sets: left, right, down, rotate clockwise, rotate anticlockwise. */
const KEYSET = [
  ['LEFT', 'RIGHT', 'DOWN', 'SPACE', 'RCONTROL'],
  ['X', 'V', 'C', 'W', 'Q'],
];

type Keys = [left: boolean, right: boolean, down: boolean, cw: boolean, ccw: boolean];
type Policy = (pg: Playground, game: TheGame) => Keys;

/** Thrown when a script needs a recording of its first part before the rest can be written. */
class NeedRecording extends Error {}

/** Builds a script step by step and plays it on the remake at the same time. */
class Director {
  readonly name: string;
  readonly seed: number;
  readonly start: Start;
  about = '';
  steps: Step[] = [];
  /** the frame the next step applies to */
  cursor = 0;
  private keys = new Map<number, [number, number][]>();
  private msgs = new Map<number, [number, number][]>();
  private cheatAt = new Map<number, number>();
  private session: Session | null = null;
  private simulated = -1;
  /** the frame in which the original creates the game state the remake starts from, and that game's level */
  enterFrame = -1;
  private enterLevel = -1;
  private held = new Set<string>();
  /** what the play showed, for the summary */
  readonly seen = new Map<string, number>();
  private last: Record<string, number> = {};

  constructor(name: string, seed: number, start: Start) {
    this.name = name;
    this.seed = seed;
    this.start = start;
    this.preamble();
  }

  // --------------------------------------------------------------------------------------- script steps

  private push<T>(m: Map<number, T[]>, frame: number, v: T): void {
    const list = m.get(frame);
    if (list) list.push(v);
    else m.set(frame, [v]);
  }

  private message(key: string): void {
    const v = VKEY[key.toUpperCase()];
    if (!v) throw new Error(`unknown key ${key}`);
    this.push(this.msgs, this.cursor, [0, v[0]]);
    if (v[1] !== null) this.push(this.msgs, this.cursor, [1, v[1]]);
  }

  wait(n: number): this {
    if (n <= 0) return this;
    const last = this.steps[this.steps.length - 1];
    if (last && last[0] === 'wait') last[1] = Number(last[1]) + n;
    else this.steps.push(['wait', n]);
    this.cursor += n;
    return this;
  }

  tap(key: string, hold = 2): this {
    this.steps.push(hold === 2 ? ['tap', key] : ['tap', key, hold]);
    this.push(this.keys, this.cursor, [DIK[key], 1]);
    this.message(key);
    this.push(this.keys, this.cursor + hold, [DIK[key], 0]);
    this.cursor += hold + 1;
    return this;
  }

  down(key: string): this {
    this.steps.push(['down', key]);
    this.push(this.keys, this.cursor, [DIK[key], 1]);
    this.message(key);
    return this;
  }

  up(key: string): this {
    this.steps.push(['up', key]);
    this.push(this.keys, this.cursor, [DIK[key], 0]);
    return this;
  }

  /** The held state of a key alone (what play polls), without a key message. */
  state(key: string, down: boolean): this {
    this.steps.push(['state', key, down ? 1 : 0]);
    this.push(this.keys, this.cursor, [DIK[key], down ? 1 : 0]);
    return this;
  }

  shot(name: string): this {
    this.steps.push(['shot', name]);
    return this;
  }

  every(n: number, name: string, count: number): this {
    this.steps.push(['every', n, name, count]);
    this.cursor += n * count;
    return this;
  }

  cheats(on: number): this {
    this.steps.push(['cheats', on]);
    this.cheatAt.set(this.cursor, on);
    return this;
  }

  /**
   * (rig only) Store with every shot: the two hand-over values of the application (score or time, level), the
   * settings' start level, and the game state's run state and next state.
   */
  peeks(): this {
    this.steps.push(['peek', 'result', ['app', 0x1ce8] as unknown as string, 8]);
    this.steps.push(['peek', 'startLevel', ['app', 0x1ddc] as unknown as string, 1]);
    this.steps.push(['peek', 'run', ['app', 0x364c, 0xe58] as unknown as string, 8]);
    return this;
  }

  // ------------------------------------------------------------------------------------------ preamble

  /** The menu key presses that start the game the way `start` says. */
  private preamble(): void {
    const s = this.start;
    const players = s.players ?? 1;
    // first-run settings: the language list comes first; with a Settings.dat the main menu does
    this.wait(215);
    if (!s.settings) this.tap('RETURN').wait(45);
    this.tap('RETURN').wait(45); // START GAME
    if (players === 1) {
      this.tap('RETURN').wait(45); // 1 PLAYER
      if (s.mode === 1) this.tap('DOWN').wait(15);
      this.tap('RETURN').wait(45); // NORMAL / TIME CHALLENGE
      this.slider(s.level ?? 1, 1, 19);
    } else {
      this.tap('DOWN').wait(15).tap('RETURN').wait(45); // 2 PLAYERS
      const rounds = s.rounds ?? 3;
      if (rounds > 3) this.down('RIGHT').wait(30 * (rounds - 3) + 3).up('RIGHT').wait(8);
      if (rounds < 3) this.down('LEFT').wait(30 * (2 - rounds) + 5).up('LEFT').wait(8);
      this.tap('RETURN').wait(45); // ROUNDS TO WIN
      this.slider(s.p1Level ?? 1, 1, 19);
      if ((s.p2Level ?? 1) > 1) {
        this.tap('DOWN').wait(15);
        this.slider(s.p2Level ?? 1, 1, 19);
      }
    }
    this.enterFrame = this.cursor + ENTER_TO_GAME;
    this.enterLevel = s.level ?? 1;
    // on into the game's second frame: from here on keys go to the game
    this.tap('RETURN').wait(ENTER_TO_GAME - 1);
  }

  /** Hold Right until a slider that starts at `from` shows `value` (it sweeps `range` in two seconds). */
  private slider(value: number, from: number, range: number): void {
    if (value <= from) return;
    const perFrame = (range * 0.5) / 60;
    this.down('RIGHT').wait(Math.ceil((value - from) / perFrame) + 2).up('RIGHT').wait(8);
  }

  // ---------------------------------------------------------------------------------------- simulation

  /** The remake, played up to (not including) the frame of the cursor. */
  private sync(): Session {
    if (!this.session) {
      const script = this.script();
      script.steps = [];
      this.session = startSession(script);
      this.simulated = this.enterFrame;
      // the cheat flag as the steps before left it
      let cheat = 0;
      for (const [f, v] of [...this.cheatAt].sort((a, b) => a[0] - b[0])) if (f <= this.enterFrame) cheat = v;
      this.session.app.cheatsOn = cheat;
      for (const key of Object.keys(DIK)) this.session.app.keyboard.device[DIK[key]] = 0;
    }
    const app = this.session.app;
    while (this.simulated < this.cursor - 1) {
      const f = ++this.simulated;
      const cheat = this.cheatAt.get(f);
      if (cheat !== undefined) app.cheatsOn = cheat;
      for (const [code, down] of this.keys.get(f) ?? []) app.keyboard.device[code] = down ? 0x80 : 0;
      for (const [kind, code] of this.msgs.get(f) ?? []) {
        if (kind === 0) app.onKeyDown(code);
        else app.onChar(code);
      }
      app.frame();
      this.observe();
    }
    return this.session;
  }

  private count(what: string, n = 1): void {
    this.seen.set(what, (this.seen.get(what) ?? 0) + n);
  }

  /** Notes what happens, for the summary printed with each script. */
  private observe(): void {
    const g = this.session!.app.state as unknown as TheGame;
    if (!g || !g.pg) return;
    const was = this.last;
    const now: Record<string, number> = {};
    for (let i = 0; i < g.players; i++) {
      const pg = g.pg[i];
      const cap = pg.capsule;
      now[`y${i}`] = cap.y;
      now[`a${i}`] = cap.active;
      now[`st${i}`] = pg.state;
      now[`sp${i}`] = pg.speedLevel;
      now[`sc${i}`] = pg.score;
      now[`bugs${i}`] = pg.blueCount + pg.redCount + pg.yellowCount;
      now[`o${i}`] = cap.o;
      now[`x${i}`] = cap.x;
      if (cap.active && pg.state === 0 && (was[`a${i}`] === 0 || cap.y < (was[`y${i}`] ?? 1e9) - 30)) this.count(`capsule${cap.type}.${i}`);
      if (now[`sp${i}`] > (was[`sp${i}`] ?? 99)) this.count(`speedup.${i}`);
      if (now[`bugs${i}`] < (was[`bugs${i}`] ?? 0)) this.count(`kills.${i}`, was[`bugs${i}`] - now[`bugs${i}`]);
      if (pg.killCounter > 2) this.count(`combo3.${i}`);
      if (cap.active && was[`a${i}`] === 1 && now[`o${i}`] !== was[`o${i}`] && cap.y >= was[`y${i}`] - 30) this.count(`turn.${i}`);
      if (cap.bomb.active) this.count(`bombframes.${i}`);
      if (cap.active && cap.type !== 0 && cap.type !== 3 && cap.visible === 0 && pg.state === 0) this.count(`ghost.${i}`);
      if (pg.state === 0 && pg.speedTimer === 0 && cap.type !== 0) this.count(`held0.${i}`);
      if (this.session!.app.sound[15].isPlaying(i)) this.count(`tick.${i}`);
      if (now[`st${i}`] !== was[`st${i}`]) this.count(`state${pg.state}.${i}`);
    }
    for (const k of ['dlgPause', 'dlgOver', 'dlgDone', 'dlgReady'] as const) {
      now[k] = g[k] ? 1 : 0;
      if (now[k] && !was[k]) this.count(k);
    }
    this.last = now;
  }

  /** The game state as it is before the frame of the cursor. */
  get game(): TheGame {
    return this.sync().app.state as unknown as TheGame;
  }

  get app() {
    return this.sync().app;
  }

  /**
   * The game ended and the original goes on to a scene and then creates a new game at `level` (the level 20
   * interlude). The frame of that comes from this script's own recording; the remake starts again there.
   */
  reenter(level: number): void {
    const meta = join(ROOT, 'ref', this.name, 'meta.json');
    const from = this.cursor;
    let frame = -1;
    if (existsSync(meta)) {
      const m = JSON.parse(readFileSync(meta, 'utf8')) as { reseeds: [number, number][] };
      const next = m.reseeds.find((r) => r[0] > from - 400 && r[0] > this.enterFrame + 10 && r[0] >= this.leftAt);
      if (next) frame = next[0];
    }
    if (frame < 0) throw new NeedRecording();
    if (frame < this.cursor) throw new Error(`${this.name}: the next game starts at frame ${frame}, before the cursor ${this.cursor}`);
    this.wait(frame - this.cursor + 1);
    this.enterFrame = frame;
    this.enterLevel = level;
    this.session = null;
    this.last = {};
  }

  /** frame at which the first game was left, and what it hands to the game after it */
  private leftAt = 0;
  private carry: { score: number; particles: number } | null = null;

  /** The game has just been left for a scene and a new game (the frame before the cursor was its last): note what carries over. */
  markLeft(): void {
    const app = this.sync().app;
    this.leftAt = this.cursor;
    this.carry = { score: app.pendingScore >>> 0, particles: app.particles.next };
  }

  /** Wait until `cond` holds (at most `max` frames). Returns the frames waited. */
  until(cond: (g: TheGame) => boolean, max = 2000): number {
    let n = 0;
    while (n < max && !cond(this.game)) {
      this.wait(1);
      n++;
    }
    if (n >= max) console.log(`  ${this.name}: until() gave up after ${max} frames at frame ${this.cursor}`);
    return n;
  }

  /**
   * Let policies hold the play keys, frame by frame, for at most `max` frames or until `stop` says so.
   * `policies[i]` plays field i with key set i.
   */
  play(policies: (Policy | null)[], max: number, stop?: (g: TheGame) => boolean): number {
    let n = 0;
    for (; n < max; n++) {
      const g = this.game;
      if (stop && stop(g)) break;
      for (let i = 0; i < policies.length; i++) {
        const p = policies[i];
        if (!p) continue;
        const want = p(g.pg[i], g);
        for (let k = 0; k < 5; k++) {
          const key = KEYSET[i][k];
          if (want[k] !== this.held.has(key)) {
            this.state(key, want[k]);
            if (want[k]) this.held.add(key);
            else this.held.delete(key);
          }
        }
      }
      this.wait(1);
    }
    this.release();
    return n;
  }

  /** Let go of every play key. */
  release(): this {
    for (const key of [...this.held]) this.state(key, false);
    this.held.clear();
    return this;
  }

  // --------------------------------------------------------------------------------------------- output

  script(): Script {
    const s = this.start;
    const players = s.players ?? 1;
    const script: Script = { name: this.name, seed: this.seed, settings: s.settings ?? 'fresh', hookedKeys: true, about: this.about, steps: this.steps };
    script.enterGame = {
      frame: this.enterFrame,
      players,
      mode: players === 1 ? (s.mode ?? 0) : 0,
      startLevel: this.enterLevel,
      p1Level: s.p1Level ?? 1,
      p2Level: s.p2Level ?? 1,
      roundsToWin: s.rounds ?? 3,
      ...(this.carry && this.enterFrame > this.leftAt ? this.carry : {}),
    };
    return script;
  }

  write(): void {
    const script = this.script();
    // the maps built here must be what the script compiles to
    const c = compileScript(script);
    const same = (a: Map<number, [number, number][]>, b: Map<number, [number, number][]>) => JSON.stringify([...a].sort((x, y) => x[0] - y[0])) === JSON.stringify([...b].sort((x, y) => x[0] - y[0]));
    if (!same(c.keys, this.keys) || !same(c.msgs, this.msgs) || c.last !== this.cursor + 2) throw new Error(`${this.name}: the generator and the script compiler disagree`);
    const head = JSON.stringify({ name: script.name, seed: script.seed, settings: script.settings, hookedKeys: true, about: script.about, enterGame: script.enterGame });
    const lines: string[] = [];
    let line = '';
    for (const st of script.steps) {
      const t = JSON.stringify(st);
      if (line.length + t.length > 110) {
        lines.push(line);
        line = '';
      }
      line += (line ? ', ' : '') + t;
    }
    if (line) lines.push(line);
    const text = head.slice(0, -1) + ',\n  "steps": [\n    ' + lines.join(',\n    ') + '\n  ] }\n';
    const file = join(SCRIPTS, this.name + '.json');
    const changed = !existsSync(file) || readFileSync(file, 'utf8') !== text;
    if (changed) writeFileSync(file, text);
    console.log(`${this.name}: ${this.cursor + 2} frames, ${script.steps.length} steps${changed ? '' : ' (unchanged)'}`);
  }
}

// ================================================================================================ policies

const NONE: Keys = [false, false, false, false, false];

/** Random key mashing: each frame every key may change its state. */
function masher(rnd: () => number, press = 0.06, release = 0.25, downBias = 1): Policy {
  const held = [false, false, false, false, false];
  return () => {
    for (let k = 0; k < 5; k++) {
      const p = held[k] ? release : press * (k === 2 ? downBias : 1);
      if (rnd() < p) held[k] = !held[k];
    }
    return [held[0], held[1], held[2], held[3], held[4]];
  };
}

/** Tells a policy when a new capsule has appeared. */
function spawnWatch(): (pg: Playground) => boolean {
  let lastY = 1e9;
  let wasActive = 0;
  return (pg) => {
    const cap = pg.capsule;
    const fresh = pg.state === 0 && cap.active !== 0 && (wasActive === 0 || cap.y < lastY - 30);
    lastY = cap.y;
    wasActive = pg.state === 0 ? cap.active : 0;
    return fresh;
  };
}

/**
 * Key presses from tapes, one tape per capsule (the list repeats). A tape is a list of tokens "keys + frames":
 * L left, R right, D down, A rotate clockwise, B rotate anticlockwise, - nothing; "*" as the count holds to the
 * end of the capsule. "L3 -5 AB2 D*": left for 3 frames, nothing for 5, both rotations for 2, then down.
 */
function tapes(list: string[]): Policy {
  const fresh = spawnWatch();
  let index = -1;
  let frames: Keys[] = [];
  let tail: Keys = NONE;
  let pos = 0;
  return (pg) => {
    if (fresh(pg)) {
      index++;
      frames = [];
      tail = NONE;
      pos = 0;
      for (const token of list[index % list.length].split(/\s+/).filter(Boolean)) {
        const m = /^([LRDAB-]+)(\d+|\*)$/.exec(token);
        if (!m) throw new Error(`bad tape token ${token}`);
        const k: Keys = [m[1].includes('L'), m[1].includes('R'), m[1].includes('D'), m[1].includes('A'), m[1].includes('B')];
        if (m[2] === '*') tail = k;
        else for (let i = 0; i < Number(m[2]); i++) frames.push(k);
      }
    }
    if (index < 0 || pg.state !== 0) return NONE;
    return pos < frames.length ? frames[pos++] : tail;
  };
}

type Op = ['o', number] | ['x', number] | ['y', number] | ['k', string, number] | ['d'] | ['-'];

/**
 * A program per capsule (the list repeats): ['o', n] turn (clockwise) until the orientation is n, ['x', col]
 * slide until the main half is in `col`, ['y', v] wait until the capsule's y is at least v, ['k', keys, n]
 * hold keys (letters as in a tape) for n frames, ['d'] hold "down" to the end, ['-'] nothing to the end.
 */
function program(list: Op[][]): Policy {
  const fresh = spawnWatch();
  let index = -1;
  let pc = 0;
  let held = 0;
  let rot = false;
  return (pg) => {
    const cap = pg.capsule;
    if (fresh(pg)) {
      index++;
      pc = 0;
      held = 0;
      rot = false;
    }
    const keys: Keys = [false, false, false, false, false];
    if (index < 0 || pg.state !== 0 || cap.active === 0) return keys;
    const ops = list[index % list.length];
    for (;;) {
      const op = ops[pc];
      if (!op || op[0] === '-') return keys;
      if (op[0] === 'd') {
        keys[2] = true;
        return keys;
      }
      if (op[0] === 'o') {
        if (cap.o === op[1]) {
          pc++;
          rot = false;
          continue;
        }
        rot = !rot;
        keys[3] = rot;
        return keys;
      }
      if (op[0] === 'x') {
        const col = Math.round(cap.x / 24);
        if (cap.moveDir === 0 && col === op[1]) {
          pc++;
          continue;
        }
        if (cap.moveDir === 0) keys[col > op[1] ? 0 : 1] = true;
        return keys;
      }
      if (op[0] === 'y') {
        if (cap.y >= op[1]) {
          pc++;
          continue;
        }
        return keys;
      }
      // ['k', keys, n]
      if (held >= op[2]) {
        held = 0;
        pc++;
        continue;
      }
      held++;
      return [op[1].includes('L'), op[1].includes('R'), op[1].includes('D'), op[1].includes('A'), op[1].includes('B')];
    }
  };
}

interface PlannerOptions {
  /** chance per capsule of holding "down" once the capsule is where it should go */
  drop?: number;
  /** chance per capsule of a few useless extra rotations first */
  fidget?: number;
  /** chance per capsule to pick a random place instead of the best */
  blunder?: number;
  /** how much a bug in a line counts against anything else */
  greed?: number;
}

const COLOUR = 0xe0000000;

/** Colours of the field's cells: 0 empty, -1 wall, else the colour id; and which cells are bugs. */
function snapshot(pg: Playground): { colour: number[][]; bug: boolean[][] } {
  const colour: number[][] = [];
  const bug: boolean[][] = [];
  for (let c = 0; c < 14; c++) {
    colour.push([]);
    bug.push([]);
    for (let r = 0; r < 21; r++) {
      const cell = pg.grid[c * 21 + r];
      if (cell === null) {
        colour[c].push(0);
        bug[c].push(false);
      } else if (cell === WALL) {
        colour[c].push(-1);
        bug[c].push(false);
      } else {
        colour[c].push((cell.id & COLOUR) >>> 0);
        bug[c].push((cell.id & 1) !== 0);
      }
    }
  }
  return { colour, bug };
}

/** How good it is to let the current capsule come to rest with its main half in `col` and orientation `o`. */
function rate(pg: Playground, col: number, o: number, greed: number): number {
  const { colour, bug } = snapshot(pg);
  const cap = pg.capsule;
  const first = (c: number) => {
    let r = 0;
    while (r < 21 && colour[c][r] === 0) r++;
    return r;
  };
  let cells: [number, number, number][];
  if (o === 0) {
    const r = first(col) - 1;
    cells = [[col, r, cap.colorMain], [col, r - 1, cap.colorPartner]];
  } else if (o === 2) {
    const r = first(col) - 1;
    cells = [[col, r - 1, cap.colorMain], [col, r, cap.colorPartner]];
  } else {
    const other = o === 1 ? col + 1 : col - 1;
    if (other < 1 || other > 12) return -Infinity;
    const r = Math.min(first(col), first(other)) - 1;
    cells = [[col, r, cap.colorMain], [other, r, cap.colorPartner]];
  }
  for (const [, r] of cells) if (r < 3) return -1e6 + r;
  for (const [c, r, k] of cells) colour[c][r] = k >>> 0;
  let score = 0;
  // lines of four or more through the new cells
  const dead = new Set<number>();
  const dirs: [number, number][] = [[1, 0], [0, 1]];
  for (const [c, r, k0] of cells) {
    const k = k0 >>> 0;
    for (const [dc, dr] of dirs) {
      let a = 0;
      while (colour[c - (a + 1) * dc]?.[r - (a + 1) * dr] === k) a++;
      let b = 0;
      while (colour[c + (b + 1) * dc]?.[r + (b + 1) * dr] === k) b++;
      const len = a + b + 1;
      if (len >= 4) for (let i = -a; i <= b; i++) dead.add((c + i * dc) * 21 + r + i * dr);
      else {
        // a run that grows towards four, better when bugs are in it
        let bugs = 0;
        for (let i = -a; i <= b; i++) if (bug[c + i * dc][r + i * dr]) bugs++;
        score += (len - 1) * (len - 1) * (4 + 10 * bugs);
      }
    }
  }
  for (const i of dead) score += bug[Math.floor(i / 21)][i % 21] ? greed : greed < 0 ? greed : 40;
  // do not bury bugs under another colour, do not build high
  for (const [c, r, k] of cells) {
    if (!dead.has(c * 21 + r) && r + 1 < 21 && bug[c][r + 1] && colour[c][r + 1] !== k >>> 0) score -= 25;
    score -= (21 - r) * 1.5;
  }
  return score;
}

/**
 * Places capsules where they make lines (or grow towards them), steering as a player would: first the turns,
 * then the slides, then (often) the drop. A Bomber is flown over a bug and drops bombs; a Flasher is put on a
 * capsule part when there is one.
 */
function planner(rnd: () => number, opt: PlannerOptions = {}): Policy {
  const drop = opt.drop ?? 1;
  const fidget = opt.fidget ?? 0.1;
  const blunder = opt.blunder ?? 0.05;
  const greed = opt.greed ?? 1000;
  const fresh = spawnWatch();
  let target = { col: 7, o: 0 };
  let extra = 0;
  let useDrop = true;
  let rotHeld = false;
  let tries = 0;
  let age = 0;
  return (pg) => {
    const cap = pg.capsule;
    const isNew = fresh(pg);
    const keys: Keys = [false, false, false, false, false];
    if (pg.state !== 0 || cap.active === 0) return keys;
    age++;
    const special = cap.type === 1 || cap.type === 2;
    if (isNew) {
      age = 0;
      tries = 0;
      extra = rnd() < fidget ? 1 + Math.floor(rnd() * 4) : 0;
      useDrop = rnd() < drop;
      if (special) {
        // a column whose top piece is a bug (Bomber) or a capsule part (Flasher), if there is one
        const { colour, bug } = snapshot(pg);
        const good: number[] = [];
        for (let c = 1; c <= 12; c++) {
          let r = 0;
          while (r < 21 && colour[c][r] === 0) r++;
          if (r < 21 && bug[c][r] === (cap.type === 1)) good.push(c);
        }
        target = { col: good.length && rnd() < 0.8 ? good[Math.floor(rnd() * good.length)] : 1 + Math.floor(rnd() * 12), o: 0 };
        extra = 0;
      } else {
        let best = -Infinity;
        const all: { col: number; o: number }[] = [];
        for (let o = 0; o < 4; o++) {
          for (let col = 1; col <= 12; col++) {
            const s = rate(pg, col, o, greed) + rnd() * 0.5;
            if (s === -Infinity) continue;
            all.push({ col, o });
            if (s > best) {
              best = s;
              target = { col, o };
            }
          }
        }
        if (rnd() < blunder && all.length) target = all[Math.floor(rnd() * all.length)];
      }
    }
    const col = Math.round(cap.x / 24);
    if (special) {
      if (cap.moveDir === 0 && col !== target.col) keys[col > target.col ? 0 : 1] = true;
      else if (cap.type === 1) {
        // a bomb now and then (a rotation key, pressed for a few frames)
        if (age % 37 < 3) keys[age % 74 < 37 ? 3 : 4] = true;
      } else if (useDrop) keys[2] = true;
      return keys;
    }
    if ((extra > 0 || cap.o !== target.o) && tries < 14) {
      // one key press per quarter turn: press, let go, press
      if (rotHeld) rotHeld = false;
      else {
        rotHeld = true;
        tries++;
        if (extra > 0) extra--;
        const turns = (target.o - cap.o + 4) % 4;
        keys[turns === 3 ? 4 : 3] = true;
      }
      return keys;
    }
    rotHeld = false;
    if (cap.moveDir === 0 && col !== target.col) keys[col > target.col ? 0 : 1] = true;
    else if (cap.moveDir === 0 && useDrop) keys[2] = true;
    return keys;
  };
}

/** Changes between policies every so many frames. */
function mix(rnd: () => number, policies: Policy[], frames = 400): Policy {
  let left = 0;
  let current = policies[0];
  return (pg, g) => {
    if (left-- <= 0) {
      current = policies[Math.floor(rnd() * policies.length)];
      left = frames / 2 + Math.floor(rnd() * frames);
    }
    return current(pg, g);
  };
}

/** Only "down": the capsules pile up in the middle until the game is over. */
const dropper: Policy = () => [false, false, true, false, false];

// ================================================================================================= scripts

type Build = (d: Director) => void;
const defs: { name: string; seed: number; start: Start; about: string; build: Build }[] = [];

function def(name: string, seed: number, start: Start, about: string, build: Build): void {
  defs.push({ name: 'game-' + name, seed, start, about, build });
}

const playing = (g: TheGame) => g.pg[0].state === 0;
const ready = (g: TheGame) => g.pg[0].state === 5;

/** Wait for the bugs, start play with Enter, wait until play runs. */
function begin(d: Director): void {
  d.until(ready, 400);
  d.wait(3).tap('RETURN');
  d.until(playing, 200);
}

interface CampaignOptions {
  shots?: number;
  /** called between stretches of play (every `chunk` frames): cheat keys and the like */
  between?: (d: Director) => void;
  chunk?: number;
  /** stop when this holds */
  stop?: (g: TheGame) => boolean;
}

/**
 * Play through the dialogs for about `frames` frames: GET READY and LEVEL / ROUND COMPLETE are confirmed after
 * a while, the fields are played by `policies`; GAME OVER (or the winner's panel) ends the script while the
 * screen still fades. Returns false when the game has ended.
 */
function campaign(d: Director, policies: (Policy | null)[], frames: number, rnd: () => number, opt: CampaignOptions = {}): boolean {
  const end = d.cursor + frames;
  const shotEvery = Math.max(1, Math.floor(frames / (opt.shots ?? 10)));
  const chunk = opt.chunk ?? 1e9;
  let nextShot = d.cursor + shotEvery;
  while (d.cursor < end) {
    const g = d.game;
    if (opt.stop && opt.stop(g)) return true;
    if (g.runState !== 1) {
      d.wait(12);
      return false;
    }
    if (g.dlgOver) {
      d.wait(20 + Math.floor(rnd() * 60)).shot(`over-${d.cursor}`).tap(rnd() < 0.5 ? 'RETURN' : 'ESCAPE').wait(25).shot(`left-${d.cursor}`).wait(3);
      return false;
    }
    if (g.dlgDone) {
      d.wait(15 + Math.floor(rnd() * 90)).shot(`done-${d.cursor}`).tap(rnd() < 0.5 ? 'RETURN' : 'ESCAPE').wait(3);
      d.until((x) => !x.dlgDone || x.runState !== 1, 100);
    } else if (g.dlgReady) {
      if (rnd() < 0.5) d.until(ready, 400);
      d.wait(2 + Math.floor(rnd() * 30)).tap('RETURN');
      d.until((x) => !x.dlgReady, 400);
    } else {
      d.play(policies, Math.min(end - d.cursor, nextShot - d.cursor, chunk), (x) => x.hasDialog() || (opt.stop ? opt.stop(x) : false));
      if (d.cursor >= nextShot) {
        d.shot(`play-${d.cursor}`);
        nextShot += shotEvery;
      }
      if (opt.between && !d.game.hasDialog()) opt.between(d);
    }
  }
  d.wait(5);
  return true;
}

/** Cheat key 1 completes a level; this walks through `from`..`to` that way, with a look at each. */
function cheatLevels(d: Director, from: number, to: number, leaveLast: boolean): void {
  for (let level = from; level <= to; level++) {
    d.until(ready, 400);
    d.shot(`ready-${level}`);
    d.wait(2).tap('RETURN');
    d.until(playing, 200);
    d.wait(20 + (level % 3) * 15).shot(`play-${level}`);
    d.tap('1').wait(25).shot(`done-${level}`);
    if (level < to || leaveLast) d.wait(20 + (level % 4) * 20).tap(level % 2 ? 'RETURN' : 'ESCAPE').wait(3);
  }
}

// ----------------------------------------------------------------------------------- levels and hand-over

def('levels-a', 11, {}, 'One player, levels 1 to 20 in a row with the cheat key that completes a level: every level set-up, the bugs appearing, the screen and its numbers, the three backgrounds, LEVEL COMPLETE and GET READY.', (d) => {
  d.cheats(1);
  cheatLevels(d, 1, 20, false);
  d.wait(60);
});

def('levels-b', 29, { level: 18, settings: DEFAULT }, 'One player from level 18: levels 18 to 20 completed by cheat key, then Enter: the hand-over to the interlude (next state 5, start level 21).', (d) => {
  d.peeks().cheats(1);
  cheatLevels(d, 18, 20, true);
  d.every(4, 'leave', 6).wait(2);
});

def('levels-late', 31, { level: 20, settings: DEFAULT }, 'One player: level 20 completed, the interlude, then the new game at level 21 and the levels 21 to 25 by cheat key, with some play in each; Enter after level 25: the hand-over to the ending (next state 6). The remake starts at the second game.', (d) => {
  d.peeks().cheats(1);
  cheatLevels(d, 20, 20, true);
  // the last frames of the first game (the screen fades), then the interlude: Enter brings its panel forward,
  // Enter again leaves
  d.wait(31).markLeft();
  d.wait(89).tap('RETURN').wait(60).tap('RETURN').wait(10);
  d.reenter(21);
  d.cheats(1);
  const rnd = mulberry32(31);
  for (let level = 21; level <= 25; level++) {
    d.until(ready, 400);
    d.shot(`ready-${level}`);
    d.wait(2).tap('RETURN');
    d.until(playing, 200);
    d.play([planner(rnd)], 240 + level * 10, (g) => g.hasDialog());
    d.shot(`play-${level}`);
    if (!d.game.hasDialog()) d.tap('1');
    d.wait(25).shot(`done-${level}`);
    d.wait(30 + (level % 4) * 20).tap(level % 2 ? 'RETURN' : 'ESCAPE').wait(3);
  }
  d.every(4, 'leave', 6).wait(2);
});

// ------------------------------------------------------------------------------------- the falling capsule

def('move-a', 5, {}, 'One player, level 1: the falling capsule steered from tapes: single slides, slides into both walls, both rotations in the open and against the walls, both rotation keys, left and right together, soft drop, a rotation key held across a landing.', (d) => {
  begin(d);
  const t = tapes([
    '-30 L1 -10 L1 -10 L8 -10 R1 -10 D*',
    'L70 -5 A1 -5 A1 -5 A1 -5 A1 -5 D*',
    'R70 -5 A1 -6 A1 -6 A1 -6 A1 -6 D*',
    'R70 B1 -6 B1 -6 B1 -6 B1 -6 D*',
    'L70 B1 -6 B1 -6 B1 -6 B1 -6 D*',
    'A1 -3 A1 -3 A1 -3 A1 -3 B1 -3 B1 -3 B1 -3 B1 -3 -*',
    'AB10 -5 B5 A5 -5 LR10 -5 RL3 -4 BA6 D*',
    '-20 A*',
    'L3 R3 L3 R3 D5 -5 D5 -5 L*',
    'DL40 DR60 D*',
    'A1 -2 L2 -1 A1 -2 R9 -1 B2 D30 A1 -1 A1 -1 L7 D*',
    'L1 -1 L1 -1 L1 -1 R1 -1 R1 -1 R1 -1 R1 -1 R1 -1 D10 -10 D10 -10 A1 D*',
    'R4 A1 -4 R30 A1 -3 A1 -3 A1 -3 B1 -3 B1 -3 B1 D*',
    'L4 B1 -4 L30 A1 -3 A1 -3 A1 -3 B1 -3 B1 -3 B1 D*',
    'D100 A1 -2 A1 -2 L5 A1 -2 R11 B1 -*',
    'A1 -5 D120 L1 -3 L1 -3 R1 -3 R1 -3 R1 -3 A1 -*',
    'B1 -5 D150 R6 L6 R6 L6 -*',
    'L20 D200 R40 -*',
    'R20 D200 L40 A1 -3 A1 -*',
    '-*',
  ]);
  d.play([t], 4400, (g) => g.hasDialog());
  d.shot('end').wait(5);
});

def('move-b', 6, { level: 9 }, 'One player, level 9 (bugs up to the middle of the field): tapes that turn and slide the capsule close to the bugs and to parts already settled, then random key mashing.', (d) => {
  begin(d);
  const rnd = mulberry32(6);
  const t = tapes([
    'D75 A1 -2 A1 -2 A1 -2 A1 -2 L3 R3 -*',
    'D80 B1 -2 B1 -2 B1 -2 B1 -2 R3 L3 -*',
    'L12 D70 A1 -1 R2 A1 -1 R2 A1 -1 R2 A1 -*',
    'R12 D70 B1 -1 L2 B1 -1 L2 B1 -1 L2 B1 -*',
    'L30 D60 A1 -2 A1 -2 R40 B1 -2 B1 -*',
    'R30 D60 B1 -2 B1 -2 L40 A1 -2 A1 -*',
    'D60 LA1 -2 LA1 -2 RA1 -2 RA1 -2 LB1 -2 RB1 -*',
    'A1 D72 L1 -1 L1 -1 L1 -1 L1 R1 -1 R1 -1 R1 -1 R1 -*',
  ]);
  d.play([t], 1500, (g) => g.hasDialog() || (d.seen.get('capsule0.0') ?? 0) > 8);
  d.shot('tapes');
  campaign(d, [masher(rnd, 0.08, 0.3, 0.5)], 2500, rnd, { shots: 5 });
});

def('mash-a', 7, { level: 12 }, 'One player, level 12: random key mashing (all five keys) for about 4000 frames.', (d) => {
  const rnd = mulberry32(7);
  campaign(d, [masher(rnd, 0.07, 0.25, 0.4)], 4000, rnd, { shots: 8 });
});

def('mash-b', 8, { level: 20 }, 'One player, level 20 (the field almost full of bugs): random key mashing until the game is over.', (d) => {
  const rnd = mulberry32(8);
  d.peeks();
  campaign(d, [masher(rnd, 0.1, 0.2, 0.3)], 3000, rnd, { shots: 6 });
});

def('mash-c', 9, {}, 'One player, level 1, random key mashing with few soft drops, while the cheat key 4 raises the speed level step by step to 9 (and beyond: ignored).', (d) => {
  const rnd = mulberry32(9);
  d.cheats(1);
  let n = 0;
  campaign(d, [masher(rnd, 0.05, 0.3, 0.15)], 5000, rnd, { shots: 10, chunk: 420, between: (x) => void (n++ < 10 && x.tap('4')) });
});

def('speed-a', 13, {}, 'One player, level 1: the planner without soft drop at every speed level (cheat key 4 between capsules): gravity at 60 to 220 pixels per second.', (d) => {
  const rnd = mulberry32(13);
  d.cheats(1);
  let n = 0;
  campaign(d, [planner(rnd, { drop: 0.15, fidget: 0.5 })], 5400, rnd, { shots: 10, chunk: 520, between: (x) => void (n++ < 9 && x.tap('4')) });
});

def('over-a', 17, {}, 'One player, level 1: only "down" is held, the capsules pile up in the middle: game over with a score of 0, Enter: the hand-over to the menu.', (d) => {
  const rnd = mulberry32(17);
  d.peeks();
  campaign(d, [dropper], 3000, () => 0.2 + rnd() * 0.2, { shots: 6 });
});

def('over-b', 18, { settings: BEST_SCORE }, 'One player with a best score of 150: the planner plays past it (the BEST SCORE line follows the score), then only "down": game over, Esc: the hand-over with the score and the level.', (d) => {
  const rnd = mulberry32(18);
  d.peeks();
  if (campaign(d, [planner(rnd)], 2400, rnd, { shots: 4 })) campaign(d, [dropper], 3000, () => 0.6 + rnd() * 0.3, { shots: 6 });
});

// ------------------------------------------------------------------------------------- lines, chains, play

def('play-a', 3, {}, 'One player from level 1, played by the planner for about 7000 frames: lines, chains, falling parts, bug kills, level changes.', (d) => {
  const rnd = mulberry32(101);
  campaign(d, [planner(rnd)], 7000, rnd, { shots: 12 });
});

def('play-b', 4, { level: 6 }, 'One player from level 6, played by the planner (now and then a random place) for about 9000 frames.', (d) => {
  const rnd = mulberry32(102);
  d.peeks();
  campaign(d, [planner(rnd, { blunder: 0.12, drop: 0.8 })], 9000, rnd, { shots: 12 });
});

def('play-c', 14, { level: 14, settings: DEFAULT }, 'One player from level 14 (second background), played by the planner for about 6000 frames.', (d) => {
  const rnd = mulberry32(103);
  d.peeks();
  campaign(d, [planner(rnd, { drop: 0.9, fidget: 0.3 })], 6000, rnd, { shots: 10 });
});

// ------------------------------------------------------------------------------------------ special capsules

function specials(d: Director, rnd: () => number, keys: string[], frames: number, policy: Policy): void {
  d.cheats(1);
  campaign(d, [policy], frames, rnd, { shots: 12, chunk: 150, between: (x) => void (rnd() < 0.55 && x.tap(keys[Math.floor(rnd() * keys.length)])) });
}

def('bomber-a', 19, { level: 5 }, 'One player, level 5, cheat key 5 again and again: Bombers flown over bugs and capsule parts, bombs that hit bugs, hit parts, miss; in between normal capsules by the planner.', (d) => {
  const rnd = mulberry32(19);
  specials(d, rnd, ['5'], 6000, planner(rnd, { drop: 0.7 }));
});

def('flasher-a', 20, { level: 3 }, 'One player, level 3, cheat key 6 again and again: Flashers landing on capsule parts (every part of that colour pops), on bugs, on the floor; in between normal capsules by the planner.', (d) => {
  const rnd = mulberry32(20);
  specials(d, rnd, ['6'], 6000, planner(rnd, { drop: 0.7 }));
});

def('teaser-a', 21, { level: 2 }, 'One player, level 2, cheat keys 7 (teasing capsule) and 3 (reward: Bomber or Flasher by chance) and 5 and 6, with planner play and random mashing in between.', (d) => {
  const rnd = mulberry32(21);
  specials(d, rnd, ['7', '7', '3', '3', '5', '6', '2'], 7000, mix(rnd, [planner(rnd, { drop: 0.8 }), masher(rnd, 0.06, 0.3, 0.3)], 500));
});

// ------------------------------------------------------------------------------------ countdown, time challenge

def('count-a', 22, { level: 16 }, 'One player, level 16 (40 seconds between speed-ups): a planner that avoids lines lets the countdown run out (the tick in the last ten seconds, the speed-up), then one that goes for bugs (every kill gives 5 seconds back).', (d) => {
  const rnd = mulberry32(22);
  // first a planner that avoids lines: no bug dies, the countdown runs out after 30 seconds
  const shy = planner(rnd, { drop: 0.1, blunder: 0, fidget: 0, greed: -5000 });
  const p = planner(rnd, { drop: 0.25, blunder: 0 });
  if (!campaign(d, [shy], 2600, rnd, { shots: 6, stop: (g) => g.pg[0].speedTimer < 0.05 })) return;
  d.every(1, 'expiry', 6);
  campaign(d, [p], 3800, rnd, { shots: 10 });
});

def('time-a', 53, { mode: 1 }, 'Time challenge, level 1: the clock, the planner playing for 25 seconds, then the level completed (cheat key): YOUR TIME, Enter: the hand-over of time and level.', (d) => {
  const rnd = mulberry32(53);
  d.peeks().cheats(1);
  begin(d);
  d.play([planner(rnd)], 1500, (g) => g.hasDialog());
  d.shot('play');
  if (!d.game.hasDialog()) d.tap('1');
  d.wait(40).cheats(0).shot('done').wait(30).tap('RETURN').wait(3);
  d.every(4, 'leave', 6).wait(2);
});

def('time-b', 54, { mode: 1, settings: BEST_TIME }, 'Time challenge, level 1, with a best time of 20 seconds: the warning tick from 10 seconds on, the laugh when the best time is passed; level completed by cheat key at 27 seconds, Esc.', (d) => {
  const rnd = mulberry32(54);
  d.peeks().cheats(1);
  begin(d);
  d.play([planner(rnd, { drop: 0.5 })], 1650, (g) => g.hasDialog());
  d.shot('play');
  if (!d.game.hasDialog()) d.tap('1');
  d.wait(40).cheats(0).shot('done').wait(30).tap('ESCAPE').wait(3);
  d.every(4, 'leave', 6).wait(2);
});

def('time-c', 55, { mode: 1, level: 2, settings: BEST_TIME }, 'Time challenge, level 2, with a best time of 8 seconds (under ten: no warning tick): only "down" until the game is over: the hand-over of nothing.', (d) => {
  const rnd = mulberry32(55);
  d.peeks();
  campaign(d, [dropper], 3000, () => 0.3 + rnd() * 0.3, { shots: 6 });
});

// ---------------------------------------------------------------------------------------------- two players

def('2p-a', 41, { players: 2, rounds: 1 }, 'Two players, both level 1, one round to win: both fields played by planners for a while, then the left player only drops: the right player wins the match.', (d) => {
  const rnd = mulberry32(41);
  d.peeks();
  if (campaign(d, [planner(rnd), planner(rnd, { drop: 0.6, blunder: 0.3 })], 5000, rnd, { shots: 8 })) campaign(d, [planner(rnd), dropper], 3000, rnd, { shots: 4 });
});

def('2p-b', 43, { players: 2, p1Level: 3, p2Level: 1, rounds: 2 }, 'Two players, levels 3 (left) and 1 (right), two rounds to win: the right field piles up on purpose in the first round (the left player wins it), then planners: ROUND COMPLETE, the levels rising, the winner.', (d) => {
  const rnd = mulberry32(43);
  d.peeks();
  campaign(d, [dropper, planner(rnd)], 3000, rnd, { shots: 5, stop: (g) => g.winsP1 + g.winsP2 >= 1 && !g.hasDialog() });
  if (campaign(d, [planner(rnd), planner(rnd, { blunder: 0.2 })], 8000, rnd, { shots: 10 })) campaign(d, [planner(rnd), dropper], 6000, rnd, { shots: 6 });
});

def('2p-c', 47, { players: 2, p1Level: 20, p2Level: 20, rounds: 5, settings: DEFAULT }, 'Two players, both level 20, five rounds to win: planners that go for bugs: three and more bugs with one capsule send teasing capsules to the other field.', (d) => {
  const rnd = mulberry32(47);
  d.peeks();
  campaign(d, [planner(rnd, { drop: 0.3, blunder: 0, fidget: 0 }), planner(rnd, { drop: 0.3, blunder: 0, fidget: 0 })], 9000, rnd, { shots: 14 });
});

def('2p-d', 48, { players: 2, p1Level: 8, p2Level: 1, rounds: 3 }, 'Two players, levels 8 (left) and 1 (right), Enter pressed at once on GET READY: play starts when the right field has shown its 7 bugs; the left field keeps bugs that never appeared. Random mashing on the left, a planner on the right.', (d) => {
  const rnd = mulberry32(48);
  d.tap('RETURN');
  d.until((g) => !g.dlgReady, 400);
  d.every(1, 'start', 6);
  if (campaign(d, [planner(rnd), masher(rnd, 0.06, 0.3, 0.4)], 5000, () => 0.01, { shots: 8 })) campaign(d, [dropper, planner(rnd)], 6000, rnd, { shots: 6 });
});

def('2p-mash', 49, { players: 2, p1Level: 6, p2Level: 5, rounds: 2 }, 'Two players, levels 6 and 5: random key mashing on both key sets until the match is over.', (d) => {
  const rnd = mulberry32(49);
  d.peeks();
  campaign(d, [masher(rnd, 0.07, 0.25, 0.6), masher(rnd, 0.07, 0.25, 0.6)], 9000, rnd, { shots: 10 });
});

def('cave', 92, {}, 'One player, level 1: a tower of two upright capsules, a flat capsule on top of it that hangs over the next column, then a flat capsule slid under the overhang and turned clockwise there (the kick that lets it hang down), and turned on in the cave.', (d) => {
  begin(d);
  // a column c with room: nothing in c+1 .. c+3 for at least two rows below the top of what is in c
  const { colour } = snapshot(d.game.pg[0]);
  const first = (c: number) => {
    let r = 0;
    while (r < 21 && colour[c][r] === 0) r++;
    return r;
  };
  let c = -1;
  for (let k = 1; k <= 9 && c < 0; k++) if (first(k) >= 12 && first(k + 1) >= first(k) - 2 && first(k + 2) >= first(k) - 2 && first(k + 3) >= first(k) - 2) c = k;
  if (c < 0) throw new Error('cave: no column to build on');
  const roof = first(c) - 5; // the row of the overhanging half
  const under = 24 * (roof - 2) + 19; // from this y on a capsule fits under it
  const p = program([
    [['o', 0], ['x', c], ['d']],
    [['o', 2], ['x', c], ['d']],
    [['o', 1], ['x', c], ['d']],
    // under the overhang, then clockwise: the cell above is taken, so the capsule hangs down instead
    [['o', 1], ['x', c + 2], ['k', 'D', 20], ['y', under + 1], ['x', c + 1], ['k', 'A', 1], ['k', '-', 6], ['k', 'A', 1], ['k', '-', 6], ['k', 'B', 1], ['-']],
    [['o', 3], ['x', c + 3], ['y', under + 1], ['x', c + 2], ['k', 'B', 1], ['k', '-', 5], ['k', 'A', 1], ['k', '-', 5], ['k', 'A', 1], ['-']],
    [['-']],
  ]);
  d.play([p], 2300, (g) => g.hasDialog() || (d.seen.get('capsule0.0') ?? 0) > 5);
  d.shot('end').wait(5);
});

def('count-b', 23, { level: 16, settings: DEFAULT }, 'One player, level 16: the countdown runs out while a Bomber (cheat key 5) is the current capsule: it stays at 0.00 and the speed-up comes with the next normal capsule.', (d) => {
  const rnd = mulberry32(23);
  const shy = planner(rnd, { drop: 0.1, blunder: 0, fidget: 0, greed: -5000 });
  d.cheats(1);
  if (!campaign(d, [shy], 2600, rnd, { shots: 4, stop: (g) => g.pg[0].speedTimer < 8 })) return;
  // from here on every next capsule is a Bomber, until the countdown has run out under one
  campaign(d, [shy], 900, rnd, {
    shots: 3,
    chunk: 10,
    between: (x) => void (x.game.pg[0].pendingSpecial === 0 && x.tap('5')),
    stop: (g) => g.pg[0].speedTimer === 0 && g.pg[0].capsule.type === 1,
  });
  d.every(1, 'held', 6);
  campaign(d, [shy], 400, rnd, { shots: 6 });
});

def('2p-tick', 44, { players: 2, p1Level: 16, p2Level: 16, rounds: 1, settings: DEFAULT }, 'Two players, both level 16, planners that avoid lines: both countdowns run into their last ten seconds (the tick, one voice per field), run out (speed-up) and start again; then the left player only drops.', (d) => {
  const rnd = mulberry32(44);
  const shy = () => planner(rnd, { drop: 0.1, blunder: 0, fidget: 0, greed: -5000 });
  d.peeks();
  if (campaign(d, [shy(), shy()], 3000, rnd, { shots: 10 })) campaign(d, [planner(rnd), dropper], 3000, rnd, { shots: 4 });
});

def('exit-tick', 88, { level: 16, settings: DEFAULT }, 'One player, level 16: with the tick sounding, pause and EXIT TO MAIN MENU; the script goes on into the menu that follows (the game state is shut down: the tick stops).', (d) => {
  const rnd = mulberry32(88);
  const shy = planner(rnd, { drop: 0.1, blunder: 0, fidget: 0, greed: -5000 });
  d.peeks();
  if (!campaign(d, [shy], 2600, rnd, { shots: 4, stop: (g) => g.pg[0].speedTimer < 8 })) return;
  d.tap('ESCAPE').wait(40).tap('DOWN').wait(25).shot('pause').tap('RETURN').wait(3);
  d.every(4, 'leave', 6).wait(2);
  d.every(4, 'menu', 12);
});

/** "Down" held from the capsule's `from`-th frame on (a slower pile). */
function lateDropper(from: number): Policy {
  const fresh = spawnWatch();
  let age = 0;
  return (pg) => {
    if (fresh(pg)) age = 0;
    return [false, false, age++ >= from, false, false];
  };
}

/** Does the game-over mark (a wall in the hidden top row) stand in a field? */
function toppedOut(pg: Playground): boolean {
  for (let c = 1; c <= 12; c++) if (pg.grid[c * 21] !== null) return true;
  return false;
}

/**
 * Found with `--tie-search` (seed 45): delays (right field, left field) with which both fields top out at the
 * same moment. TIE_A: the left field's capsule comes to rest one frame before the right field's, which rests
 * in the very frame the left field's end is noticed: the right player wins a round in which both topped out.
 * TIE_B: both capsules come to rest in the same frame; the right field is looked at first, so the left
 * player wins.
 */
const TIE_A: [number, number] = [4, 5];
const TIE_B: [number, number] = [5, 5];

/** Both only drop; returns 0 when only one field topped out, else the player who won (1 or 2). */
function tie(d: Director, delay: [number, number]): number {
  begin(d);
  d.play([lateDropper(delay[0]), lateDropper(delay[1])], 2500, (g) => g.hasDialog());
  const g = d.game;
  if (!toppedOut(g.pg[0]) || !toppedOut(g.pg[1])) return 0;
  return g.winsP1 ? 1 : 2;
}

def('2p-tie', 45, { players: 2, rounds: 1 }, 'Two players, both level 1, both only drop (each from a chosen frame of every capsule on): both fields top out at the same moment, the left one a frame earlier: the right player wins the match although his capsule also came to rest above the field.', (d) => {
  d.peeks();
  if (tie(d, TIE_A) !== 2) console.log('  2p-tie: not the intended finish');
  d.every(1, 'tie', 8).wait(60).shot('over').tap('RETURN').wait(3);
  d.every(4, 'leave', 6).wait(2);
});

def('2p-tie-b', 45, { players: 2, rounds: 1 }, 'As 2p-tie, but both capsules come to rest in the same frame: the right field is looked at first, so the left player wins.', (d) => {
  d.peeks();
  if (tie(d, TIE_B) !== 1) console.log('  2p-tie-b: not the intended finish');
  d.every(1, 'tie', 8).wait(60).shot('over').tap('ESCAPE').wait(3);
  d.every(4, 'leave', 6).wait(2);
});

// --------------------------------------------------------------------------------------------------- pause

def('pause-a', 83, { level: 2 }, 'One player, level 2: Esc during GET READY (it closes the panel like Enter), then during play: the pause menu over the star field, Up and Down through its items, RETURN TO GAME; pause again, closed with Esc; pause with a special capsule pending (the next slot keeps flashing); at the end EXIT TO MAIN MENU: the hand-over.', (d) => {
  const rnd = mulberry32(83);
  const p = planner(rnd);
  d.peeks().cheats(1);
  d.until(ready, 400);
  d.wait(5).tap('ESCAPE');
  d.until(playing, 200);
  d.play([p], 260);
  d.tap('ESCAPE').every(2, 'pause1', 16);
  d.tap('DOWN').wait(12).tap('DOWN').wait(12).tap('DOWN').wait(12).shot('pause1-wrapped').tap('UP').wait(12).tap('UP').wait(12).tap('UP').wait(20).shot('pause1-top');
  d.wait(200).shot('pause1-long').tap('RETURN').every(2, 'resume1', 14);
  d.play([p], 300);
  d.tap('ESCAPE').wait(8).tap('ESCAPE').every(2, 'pause2', 16);
  d.play([p], 200);
  d.tap('5').wait(10).tap('ESCAPE').every(3, 'pause3', 20).tap('ESCAPE').wait(25);
  d.play([p], 400);
  d.tap('ESCAPE').wait(40).tap('DOWN').wait(25).shot('pause4').tap('RETURN').wait(3);
  d.every(4, 'leave', 6).wait(2);
});

def('pause-quit', 84, {}, 'One player: pause, Up (the selection wraps to EXIT GAME), Enter: the game asks the application to quit (the script ends during the fade).', (d) => {
  const rnd = mulberry32(84);
  d.peeks();
  begin(d);
  d.play([masher(rnd)], 150);
  d.tap('ESCAPE').wait(30).tap('UP').wait(25).shot('pause').tap('RETURN').wait(3);
  d.every(4, 'leave', 5).wait(2);
});

def('pause-2p', 85, { players: 2, p1Level: 2, p2Level: 3, rounds: 1 }, 'Two players: pause (both fields show stars), RETURN TO GAME, play on, pause again and EXIT TO MAIN MENU.', (d) => {
  const rnd = mulberry32(85);
  const ps = [planner(rnd), planner(rnd)];
  d.peeks();
  begin(d);
  d.play(ps, 300);
  d.tap('ESCAPE').every(4, 'pause1', 12).wait(60).tap('RETURN').every(4, 'resume1', 8);
  d.play(ps, 500);
  d.tap('ESCAPE').wait(50).tap('DOWN').wait(20).shot('pause2').tap('RETURN').wait(3);
  d.every(4, 'leave', 6).wait(2);
});

def('pause-tick', 86, { level: 16, settings: DEFAULT }, 'One player, level 16: the countdown is let run into its last ten seconds (the tick), then pause: the tick goes on under the pause menu; resumed; the level completed by cheat key while the tick sounds.', (d) => {
  const rnd = mulberry32(86);
  const shy = planner(rnd, { drop: 0.1, blunder: 0, fidget: 0, greed: -5000 });
  d.cheats(1);
  if (!campaign(d, [shy], 2600, rnd, { shots: 4, stop: (g) => g.pg[0].speedTimer < 7 })) return;
  d.tap('ESCAPE').wait(150).shot('paused').tap('ESCAPE').wait(30);
  d.play([shy], 120);
  d.shot('before').tap('1').wait(60).shot('done').wait(120).tap('RETURN');
  d.until(ready, 400);
  d.wait(30).shot('next');
});

def('pause-time', 87, { mode: 1 }, 'Time challenge: pause stops the clock; Esc resumes; then the game is over (only "down" held): nothing is handed over.', (d) => {
  const rnd = mulberry32(87);
  d.peeks();
  begin(d);
  d.play([planner(rnd)], 200);
  d.tap('ESCAPE').wait(100).shot('paused').tap('ESCAPE').wait(25).shot('resumed');
  campaign(d, [dropper], 3000, () => 0.3, { shots: 4 });
});

// --------------------------------------------------------------------------------------------------- soaks

def('soak-a', 71, { level: 3 }, 'Long play, one player from level 3: planner and random mashing in turns, cheat keys now and then (specials, speed, level complete), about 14000 frames over several levels.', (d) => {
  const rnd = mulberry32(71);
  d.peeks().cheats(1);
  const keys = ['5', '6', '7', '3', '4', '2', '1'];
  campaign(d, [mix(rnd, [planner(rnd, { drop: 0.8 }), planner(rnd, { drop: 0.2, fidget: 0.6 }), masher(rnd, 0.07, 0.25, 0.4)], 600)], 14000, rnd, {
    shots: 14,
    chunk: 400,
    between: (x) => void (rnd() < 0.3 && x.tap(rnd() < 0.25 ? '1' : keys[Math.floor(rnd() * 6)])),
  });
});

def('soak-b', 73, { players: 2, p1Level: 5, p2Level: 9, rounds: 4 }, 'Long play, two players (levels 5 and 9, four rounds to win): planners and random mashing in turns on both fields, about 14000 frames.', (d) => {
  const rnd = mulberry32(73);
  d.peeks();
  const one = () => mix(rnd, [planner(rnd, { drop: 0.7 }), planner(rnd, { drop: 0.3, blunder: 0.2 }), masher(rnd, 0.07, 0.25, 0.5)], 700);
  campaign(d, [one(), one()], 14000, rnd, { shots: 14 });
});

def('soak-c', 79, { level: 10 }, 'Long play, one player from level 10: the planner with many blunders and random mashing, about 12000 frames.', (d) => {
  const rnd = mulberry32(79);
  d.peeks();
  const p = mix(rnd, [planner(rnd, { drop: 0.6, blunder: 0.15 }), planner(rnd, { drop: 0.9 }), masher(rnd, 0.06, 0.3, 0.3)], 400);
  campaign(d, [p], 12000, rnd, { shots: 12 });
});

// ================================================================================================== main

const args = process.argv.slice(2);
if (args.includes('--list')) {
  console.log(defs.map((d) => d.name).join(' '));
  process.exit(0);
}
if (args.includes('--tie-search')) {
  for (let sum = 0; sum < 60; sum++) {
    for (let a = 0; a <= sum; a++) {
      const d = new Director('game-2p-tie', 45, { players: 2, rounds: 1 });
      const who = tie(d, [a, sum - a]);
      if (who) console.log('delays', [a, sum - a], 'both fields top out, player', who, 'wins');
      if (who === 1) process.exit(0);
    }
  }
  console.log('no pair of delays gives a tie');
  process.exit(1);
}
if (args.includes('--check')) {
  let bad = 0;
  for (const def of defs) {
    const meta = join(ROOT, 'ref', def.name, 'meta.json');
    const file = join(SCRIPTS, def.name + '.json');
    if (!existsSync(meta) || !existsSync(file)) continue;
    const m = JSON.parse(readFileSync(meta, 'utf8')) as { reseeds: [number, number][] };
    const s = JSON.parse(readFileSync(file, 'utf8')) as Script;
    const f = (s.enterGame as { frame: number }).frame;
    if (!m.reseeds.some((r) => r[0] === f)) {
      bad++;
      console.log(`${def.name}: enterGame.frame is ${f}, the original seeded at ${m.reseeds.map((r) => r[0]).join(' ')}`);
    }
  }
  console.log(bad ? `${bad} scripts need attention` : 'all recorded scripts enter the game at a frame the original created a game or level in');
  process.exit(bad ? 1 : 0);
}
for (const def of defs) {
  if (args.length && !args.some((a) => def.name === a || def.name === 'game-' + a)) continue;
  const d = new Director(def.name, def.seed, def.start);
  d.about = def.about;
  try {
    def.build(d);
  } catch (e) {
    if (!(e instanceof NeedRecording)) throw e;
    d.wait(900);
    d.write();
    console.log('  first part only: record it, then generate this script again');
    continue;
  }
  d.write();
  const g = d.game;
  if (!g.pg) {
    console.log('  the script runs past the end of the game');
    console.log('  ' + [...d.seen].sort().map(([k, v]) => `${k}=${v}`).join(' '));
    continue;
  }
  const seen = [...d.seen].sort().map(([k, v]) => `${k}=${v}`).join(' ');
  console.log(`  ends at level ${g.level}/${g.level2}, scores ${g.pg[0].score}/${g.pg[1].score}, wins ${g.winsP1}:${g.winsP2}, run ${g.runState}, next ${g.nextState}, hand-over ${d.app.pendingScore}/${d.app.pendingLevel}\n  ${seen}`);
}
