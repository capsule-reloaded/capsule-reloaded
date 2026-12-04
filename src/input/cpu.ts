// A bot: a computer player that plays one field through the same pad byte a person's controls give (PAD bits, one
// byte per frame, src/game/modern.ts), never by touching the game. Every frame it looks at its field as the game
// shows it (the settled pieces, the falling capsule, the next one); for each new capsule it chooses where it goes,
// then presses as a person does: it turns, slides one column per press and drops the capsule.
//
// Choosing: every column and turn the capsule can reach is tried on a copy of the field, played out by the game's
// rules (`settle`): lines of four or more go, what they held falls (a capsule's two halves together, a lone half by
// itself, bugs never), and the lines that makes go in turn. The field left is judged: bugs cleared (and three or
// more at once, which sends teasing capsules to the others), chains, columns of one colour growing on the bugs,
// pieces of another colour over a bug, and how high the stacks are, the entry at the top above all. The harder
// bots also try every place of the next capsule on each of their best fields (two moves ahead).
//
// The copy is the grid of cells and the links between a capsule's two halves; the game's own Playground works on
// sprites with animations, sounds and its clock, so its moves are followed here as rules instead (tests/cpu.test.ts
// plays the bots in the real game).
//
// The difficulty is how a person differs: the time before the first press, how fast presses come, how far it looks,
// how often it picks a worse place, whether it drops the capsule at once. Its decisions come only from the field and
// its own random numbers (from `seed`): the same game and seed give the same presses, as deterministic as a
// recording, also in a network game (where only the machine that plays it runs it and sends its presses as a
// person's). A decision takes well under a millisecond (tests/cpu.test.ts measures it).

import type { CapsuleApp } from '../game/app.ts';
import { PAD } from '../game/modern.ts';
import { STATE_GAME } from '../game/state.ts';
import type { TheGame } from '../game/play/theGame.ts';
import { COLS, isRealCell, ROWS, type Playground } from '../game/play/playground.ts';
import { CAPSULE_BOMBER, CAPSULE_FLASHER, CAPSULE_NORMAL, CAPSULE_TEASER } from '../game/play/capsule.ts';
import { ID_BOTTOM, ID_BUG, ID_COLOUR, ID_LEFT, ID_RIGHT, ID_TOP } from '../game/play/capsuleSprite.ts';

/** Easy, Medium, Hard, Hardest. */
export type Difficulty = 0 | 1 | 2 | 3;
export const DIFFICULTIES: Difficulty[] = [0, 1, 2, 3];

interface Skill {
  /** frames from a new capsule to the first press */
  think: number;
  /** frames between two presses (a press lasts one frame) */
  tap: number;
  /** chance of taking a worse place, and among how many of the best */
  slip: number;
  slipAmong: number;
  /** fields of the first move tried with every place of the next capsule (0: one move only) */
  ahead: number;
  /** chance of dropping the capsule once it is in place (else it lets it fall) */
  drop: number;
  /** drops already on the way where the field leaves room (a practised player's habit) */
  early?: boolean;
}

const SKILLS: Skill[] = [
  { think: 44, tap: 11, slip: 0.45, slipAmong: 8, ahead: 0, drop: 0.2 },
  { think: 22, tap: 6, slip: 0.08, slipAmong: 3, ahead: 0, drop: 0.75 },
  { think: 12, tap: 4, slip: 0.07, slipAmong: 3, ahead: 4, drop: 1 },
  { think: 2, tap: 2, slip: 0, slipAmong: 1, ahead: 14, drop: 1, early: true },
];

/** The field of player `p` (left to right), or null outside a game. */
export function fieldOf(app: CapsuleApp, p: number): Playground | null {
  const s = app.state as (TheGame & { fields?: Playground[] }) | null;
  if (!s || s.getId() !== STATE_GAME) return null;
  if (s.fields) return s.fields[p] ?? null;
  if (s.players === 1) return p === 0 ? s.pg[0] : null;
  return p === 0 ? s.pg[1] : p === 1 ? s.pg[0] : null;
}

// ----------------------------------------------------------------------------------------- the field's copy

/** a cell: 0 empty, -1 a wall (or the floor), else a colour (1 red, 2 yellow, 3 blue) + BUG for a bug */
const WALLED = -1;
const BUG = 4;
/** where a half's partner is: 0 none (a lone half), 1 right, 2 below, 3 left, 4 above */
const LINK_DX = [0, 1, 0, -1, 0];
const LINK_DY = [0, 0, 1, 0, -1];
const N = COLS * ROWS;
/** the capsules come in at the top of column 7 (x 168), their partner in column 6, 7 or 8 */
const ENTRY_COL = 7;

interface Field {
  cell: Int8Array;
  link: Int8Array;
}

const newField = (): Field => ({ cell: new Int8Array(N), link: new Int8Array(N) });

function copyField(from: Field, to: Field): void {
  to.cell.set(from.cell);
  to.link.set(from.link);
}

function colourCode(id: number): number {
  const c = (id & ID_COLOUR) >>> 0;
  return c === 0x80000000 ? 1 : c === 0x20000000 ? 2 : c === 0x40000000 ? 3 : 0;
}

/** The field as the game has it now. */
function readField(pg: Playground, f: Field): void {
  for (let i = 0; i < N; i++) {
    const c = pg.grid[i];
    if (c === null) {
      f.cell[i] = 0;
      f.link[i] = 0;
    } else if (!isRealCell(c)) {
      f.cell[i] = WALLED;
      f.link[i] = 0;
    } else {
      const id = c.id >>> 0;
      f.cell[i] = colourCode(id) + (id & ID_BUG ? BUG : 0);
      // (capsule.ts, `lock`: the top half's partner is below it, the left half's on its right)
      f.link[i] = id & ID_BUG ? 0 : id & ID_TOP ? 2 : id & ID_BOTTOM ? 4 : id & ID_LEFT ? 1 : id & ID_RIGHT ? 3 : 0;
    }
  }
}

const at = (g: Int8Array, col: number, row: number) => (col < 0 || col >= COLS || row < 0 || row >= ROWS ? WALLED : g[col * ROWS + row]);
const colourAt = (g: Int8Array, col: number, row: number) => {
  const v = at(g, col, row);
  return v > 0 ? v & 3 : 0;
};

/** The partner half's cell from the main half's, per orientation (capsule.ts, `lock`), and the links they get. */
const PARTNER: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const MAIN_LINK = [4, 1, 2, 3];
const PARTNER_LINK = [2, 3, 4, 1];

/** The main half's row where a capsule turned `o` in column `col` comes to rest from row `from`; -1: it cannot be there. */
function landing(g: Int8Array, o: number, col: number, from: number): number {
  const [dc, dr] = PARTNER[o];
  const free = (r: number) => at(g, col, r) === 0 && (r + dr < 0 || at(g, col + dc, r + dr) === 0);
  let r = Math.max(from, dr < 0 ? 1 : 0);
  if (!free(r)) return -1;
  while (free(r + 1)) r++;
  return r;
}

const hit = new Uint8Array(N);

/**
 * The game's rules after a capsule comes to rest: lines of four or more of one colour go (bugs and halves alike);
 * a half whose partner went is a lone half; what has nothing under it falls (a capsule lying across falls when
 * both its halves can, a standing one as one piece, bugs never); and the lines that makes go in turn.
 */
function settle(f: Field): { bugs: number; cleared: number; chains: number } {
  const { cell, link } = f;
  let bugs = 0;
  let cleared = 0;
  let chains = 0;
  for (;;) {
    hit.fill(0);
    let any = false;
    for (let col = 1; col < COLS - 1; col++) {
      for (let row = 0; row < ROWS; row++) {
        const c = colourAt(cell, col, row);
        if (!c) continue;
        // runs that start here, across and down
        if (colourAt(cell, col - 1, row) !== c) {
          let n = 1;
          while (colourAt(cell, col + n, row) === c) n++;
          if (n >= 4) for (let k = 0; k < n; k++) (hit[(col + k) * ROWS + row] = 1), (any = true);
        }
        if (colourAt(cell, col, row - 1) !== c) {
          let n = 1;
          while (colourAt(cell, col, row + n) === c) n++;
          if (n >= 4) for (let k = 0; k < n; k++) (hit[col * ROWS + row + k] = 1), (any = true);
        }
      }
    }
    if (!any) return { bugs, cleared, chains };
    chains++;
    for (let i = 0; i < N; i++) {
      if (!hit[i]) continue;
      if (cell[i] & BUG) bugs++;
      cleared++;
      const l = link[i];
      if (l) link[i + LINK_DX[l] * ROWS + LINK_DY[l]] = 0;
      cell[i] = 0;
      link[i] = 0;
    }
    // what is left falls, from the bottom up, until nothing moves
    for (let moved = true; moved; ) {
      moved = false;
      for (let row = ROWS - 2; row >= 0; row--) {
        for (let col = 1; col < COLS - 1; col++) {
          const i = col * ROWS + row;
          const v = cell[i];
          if (v <= 0 || v & BUG) continue;
          const l = link[i];
          // a standing capsule moves with its lower half; a lying one with its left half
          if (l === 2 || l === 3) continue;
          if (l === 1) {
            const j = i + ROWS;
            if (cell[i + 1] !== 0 || cell[j + 1] !== 0) continue;
            cell[i + 1] = v;
            link[i + 1] = 1;
            cell[j + 1] = cell[j];
            link[j + 1] = 3;
            cell[i] = cell[j] = 0;
            link[i] = link[j] = 0;
            moved = true;
          } else if (cell[i + 1] === 0) {
            cell[i + 1] = v;
            link[i + 1] = l;
            cell[i] = 0;
            link[i] = 0;
            if (l === 4) {
              // (the upper half follows)
              cell[i] = cell[i - 1];
              link[i] = 2;
              cell[i - 1] = 0;
              link[i - 1] = 0;
            }
            moved = true;
          }
        }
      }
    }
  }
}

/** A capsule (a, b) turned `o` put to rest with its main half at (col, row). */
function put(f: Field, o: number, col: number, row: number, a: number, b: number): void {
  const [dc, dr] = PARTNER[o];
  const i = col * ROWS + row;
  const j = (col + dc) * ROWS + row + dr;
  f.cell[i] = a;
  f.link[i] = MAIN_LINK[o];
  if (row + dr >= 0) {
    f.cell[j] = b;
    f.link[j] = PARTNER_LINK[o];
  } else f.link[i] = 0;
}

/**
 * The weights of the judgement, in one place, chosen by measures over seeded games (the time to clear levels 1 to 3
 * and level 5, bugs cleared in two minutes, two-player matches between difficulties).
 */
export const WEIGHTS = { same2: 26, same1: 14, blockedSame: 15, other: 25, side: 11, height: 1, high: 12, entry: 900, bugLeft: 0, dig: 9, gap: 20, bug: 1100, cleared: 25, chain: 260, tease: 450, ahead: 0.9 };

/**
 * How good a field is: every bug wants pieces of its colour on it (a column of one colour over a bug is a line
 * nearly made) or beside it; pieces of another colour over a bug are a wall to dig through, by lines of their own
 * colour; a bug up in the air wants the columns beside it filled up to it; stacks are a danger, the more so near the
 * top, and in the columns where capsules come in a lost game.
 */
function fieldScore(g: Int8Array): number {
  const W = WEIGHTS;
  let score = 0;
  let bugsLeft = 0;
  for (let col = 1; col < COLS - 1; col++) {
    let top = ROWS;
    for (let row = 1; row < ROWS; row++) {
      const v = g[col * ROWS + row];
      if (v === 0) continue;
      if (top === ROWS) top = row;
      if (!(v & BUG)) continue;
      bugsLeft++;
      const c = v & 3;
      let same = 0;
      let r = row - 1;
      while (r >= 1 && colourAt(g, col, r) === c) {
        same++;
        r--;
      }
      let other = 0;
      while (r >= 1 && g[col * ROWS + r] !== 0) {
        if ((g[col * ROWS + r] & 3) !== c) other++;
        r--;
      }
      score += other === 0 ? same * same * W.same2 + same * W.same1 : same * W.blockedSame - other * W.other;
      // digging: what lies on the bug goes by lines of its own colour; a column of that colour on it is progress
      if (other > 0) {
        const top = row - 1 - same;
        const dc = colourAt(g, col, top);
        let dig = 0;
        for (let y = top; colourAt(g, col, y) === dc; y--) dig++;
        score += dig * dig * W.dig;
      }
      // a bug up in the air: the columns beside it filled up to it make a line across possible
      for (const x of [col - 1, col + 1]) {
        if (x < 1 || x > COLS - 2) continue;
        let t = row;
        while (t < ROWS && g[x * ROWS + t] === 0) t++;
        if (t > row + 1) score -= (t - row - 1) * W.gap;
      }
      let side = 0;
      for (let x = col - 1; colourAt(g, x, row) === c; x--) side++;
      for (let x = col + 1; colourAt(g, x, row) === c; x++) side++;
      score += side * side * W.side;
    }
    const height = ROWS - top;
    score -= height * W.height;
    if (top < 8) score -= (8 - top) * (8 - top) * W.high;
    // the entry: a capsule that cannot come in ends the game
    if (col >= ENTRY_COL - 1 && col <= ENTRY_COL + 1 && top < 6) score -= (6 - top) * W.entry;
  }
  return score - bugsLeft * W.bugLeft;
}

/** What a move gains besides the field it leaves: bugs, chains, and (with others to play against) teasing. */
function gain(r: { bugs: number; cleared: number; chains: number }, rivals: boolean): number {
  const W = WEIGHTS;
  let v = r.bugs * W.bug + r.cleared * W.cleared + (r.chains > 1 ? (r.chains - 1) * W.chain : 0);
  // three bugs or more with one capsule send capsules to the next player
  if (rivals && r.bugs >= 3) v += W.tease;
  return v;
}

interface Place {
  o: number;
  col: number;
  score: number;
}

/** The columns a capsule at (col, row) can slide to: up to the first column where its row (or the one above) is taken. */
function reach(g: Int8Array, col: number, row: number): [number, number] {
  let lo = col;
  while (lo > 1 && at(g, lo - 1, row) === 0 && at(g, lo - 1, row - 1) <= 0) lo--;
  let hi = col;
  while (hi < COLS - 2 && at(g, hi + 1, row) === 0 && at(g, hi + 1, row - 1) <= 0) hi++;
  return [lo, hi];
}

const scratch = [newField(), newField(), newField()];
/** places tried so far (each a copy of the field played out and judged): the measure of a decision's work */
let tries = 0;
const NOTHING = { bugs: 0, cleared: 0, chains: 0 };

/** A line of four or more through (c1, r1) or (c2, r2). */
function linesAt(g: Int8Array, c1: number, r1: number, c2: number, r2: number): boolean {
  for (const [col, row] of [
    [c1, r1],
    [c2, r2],
  ]) {
    const c = colourAt(g, col, row);
    if (!c) continue;
    let n = 1;
    for (let x = col - 1; colourAt(g, x, row) === c; x--) n++;
    for (let x = col + 1; colourAt(g, x, row) === c; x++) n++;
    if (n >= 4) return true;
    n = 1;
    for (let y = row - 1; colourAt(g, col, y) === c; y--) n++;
    for (let y = row + 1; colourAt(g, col, y) === c; y++) n++;
    if (n >= 4) return true;
  }
  return false;
}

/** Every place of a capsule (a, b) from (fromCol, fromRow) on field `f`, with what it leaves; `visit` gets each. */
function eachPlace(f: Field, a: number, b: number, fromCol: number, fromRow: number, into: Field, visit: (o: number, col: number, r: ReturnType<typeof settle>) => void): void {
  const [lo, hi] = reach(f.cell, fromCol, fromRow);
  for (let o = 0; o < 4; o++) {
    // (a capsule of one colour turned twice is the same capsule)
    if (a === b && o >= 2) continue;
    const [dc] = PARTNER[o];
    for (let col = lo; col <= hi; col++) {
      if (col + dc < lo || col + dc > hi) continue;
      const row = landing(f.cell, o, col, fromRow);
      if (row < 0) continue;
      tries++;
      copyField(f, into);
      put(into, o, col, row, a, b);
      // (most places make no line: nothing to play out)
      visit(o, col, linesAt(into.cell, col, row, col + dc, row + PARTNER[o][1]) ? settle(into) : NOTHING);
    }
  }
}

/** Every place of the capsule (a, b), best first, by what it gains and the field it leaves. */
function firstMove(f: Field, a: number, b: number, col: number, row: number, rivals: boolean): Place[] {
  const out: Place[] = [];
  eachPlace(f, a, b, col, row, scratch[0], (o, c, r) => out.push({ o, col: c, score: gain(r, rivals) + fieldScore(scratch[0].cell) }));
  return out.sort(byScore);
}

const byScore = (p: Place, q: Place) => q.score - p.score || p.col - q.col || p.o - q.o;

/** Two moves: place `p` of the capsule (a, b), then the next capsule's (`ahead`) best place on what it leaves. */
function secondMove(f: Field, p: Place, a: number, b: number, row: number, ahead: [number, number], rivals: boolean): void {
  copyField(f, scratch[1]);
  put(scratch[1], p.o, p.col, landing(scratch[1].cell, p.o, p.col, row), a, b);
  const g1 = gain(settle(scratch[1]), rivals);
  let best = -Infinity;
  eachPlace(scratch[1], ahead[0], ahead[1], ENTRY_COL, 1, scratch[2], (_o, _c, r) => {
    best = Math.max(best, gain(r, rivals) * WEIGHTS.ahead + fieldScore(scratch[2].cell));
  });
  // (no place for the next one: the game would be lost)
  p.score = g1 + (best === -Infinity ? -100000 : best) + 0.001 * p.score;
}

/** Second moves tried per frame: a decision spreads over a few frames, never more than about a millisecond in one. */
const SECOND_PER_FRAME = 4;

// ---------------------------------------------------------------------------------------------- the player

/** The computer player of one field. */
export class CpuPlayer {
  readonly difficulty: Difficulty;
  private readonly skill: Skill;
  private state: number;
  private readonly field = newField();
  /** the capsule being played (Capsule.spawns), the frames since it came, the place chosen, the last press */
  private spawn = -1;
  private since = 0;
  private target: Place | null = null;
  private dropIt = false;
  private lastPress = -100;
  private frame = 0;
  private held = 0;
  /** presses Enter on the game's panels (only a demo of bots: people close their own panels) */
  readonly confirms: boolean;
  /** the time the last decision took (ms, all its frames), and its slowest frame, for tests/cpu.test.ts */
  lastPlanMs = 0;
  slowestFrameMs = 0;
  /** the most places tried in one frame (the work of a frame, the same on every machine) */
  mostTriesInAFrame = 0;
  private planMs = 0;
  /** a decision under way: the places of the first move, those tried with the next capsule so far */
  private pending: { list: Place[]; done: number; width: number; a: number; b: number; row: number; ahead: [number, number]; rivals: boolean } | null = null;

  constructor(difficulty: Difficulty, seed: number, options: { confirms?: boolean } = {}) {
    this.difficulty = difficulty;
    this.skill = SKILLS[difficulty];
    this.state = (seed >>> 0) || 1;
    this.confirms = options.confirms ?? false;
  }

  private rand(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state / 4294967296;
  }

  /** The pad byte of player `p` for the next frame. */
  next(app: CapsuleApp, p: number): number {
    this.frame++;
    const s = app.state;
    if (!s || s.getId() !== STATE_GAME) return 0;
    if (s.acceptsJoyNav() !== 0) {
      // a panel (GET READY, a round's end): a demo closes it after a moment, a person's game waits for them
      this.held = 0;
      return this.confirms && this.frame % 100 === 50 ? PAD.CONFIRM : 0;
    }
    const pg = fieldOf(app, p);
    if (!pg) return 0;
    const c = pg.capsule;
    // (a teasing capsule moves by itself: the player's keys wait for the next one)
    if (c.active === 0 || c.visible === 0 || c.type === CAPSULE_TEASER) {
      this.held = 0;
      return 0;
    }
    if (c.spawns !== this.spawn) {
      this.spawn = c.spawns;
      this.since = 0;
      this.target = null;
      this.pending = null;
      this.held = 0;
    }
    this.since++;
    if (this.since < this.skill.think) return 0;
    const col = Math.round(c.x / 24);
    const row = Math.max(1, Math.floor((c.y + 12) / 24) + 2);
    if (!this.target) {
      const t0 = performance.now();
      const tried = tries;
      if (!this.pending) {
        this.plan(pg, c.type, c.colorMain >>> 0, c.colorPartner >>> 0, col, row, (app.state as TheGame).players > 1);
        this.planMs = 0;
      } else this.think();
      const ms = performance.now() - t0;
      this.slowestFrameMs = Math.max(this.slowestFrameMs, ms);
      this.mostTriesInAFrame = Math.max(this.mostTriesInAFrame, tries - tried);
      this.planMs += ms;
      if (this.target) this.lastPlanMs = this.planMs;
      // (the next frames go on thinking)
      if (!this.target) return 0;
    }
    const t = this.target;
    // a press lasts one frame; the next one waits for the slide under way and for the player's pace
    let bits = 0;
    const ready = this.frame - this.lastPress >= this.skill.tap && c.moveDir === 0;
    const turnable = c.type === CAPSULE_NORMAL;
    if (this.held) {
      this.held = 0;
    } else if (ready && turnable && c.o !== t.o) {
      // the shorter way round
      bits = (t.o - c.o + 4) % 4 === 3 ? PAD.CCW : PAD.CW;
    } else if (ready && col !== t.col) {
      bits = col > t.col ? PAD.LEFT : PAD.RIGHT;
    }
    // the fastest drop down while still on its way, as long as the stacks on the way are well below it
    const early = this.skill.early && this.dropIt && this.clearWay(col, t.col, row) ? PAD.DOWN : 0;
    if (bits) {
      this.held = bits;
      this.lastPress = this.frame;
      return bits | early;
    }
    if ((!turnable || c.o === t.o) && col === t.col && c.moveDir === 0 && this.dropIt) return PAD.DOWN;
    return early;
  }

  /** Nothing from column `from` to `to` (and one beside them) stands within reach of a capsule at `row`. */
  private clearWay(from: number, to: number, row: number): boolean {
    const g = this.field.cell;
    const lo = Math.max(1, Math.min(from, to) - 1);
    const hi = Math.min(COLS - 2, Math.max(from, to) + 1);
    // (a column a slide takes about 6 frames, a turn 2: the capsule drops about a row in 4 frames)
    const margin = 3 + Math.abs(from - to) * 2;
    for (let x = lo; x <= hi; x++) for (let r = Math.max(0, row - 1); r <= Math.min(ROWS - 1, row + margin); r++) if (g[x * ROWS + r] !== 0) return false;
    return true;
  }

  private plan(pg: Playground, type: number, main: number, partner: number, col: number, row: number, rivals: boolean): void {
    readField(pg, this.field);
    const g = this.field.cell;
    this.dropIt = this.rand() < this.skill.drop;
    if (type === CAPSULE_BOMBER || type === CAPSULE_FLASHER) {
      // a special capsule: over the highest column (a Bomber's bombs and a Flasher's flash do the most there)
      let best = col;
      let top = ROWS;
      for (let x = 1; x <= COLS - 2; x++) {
        for (let r = 2; r < ROWS - 1; r++) {
          if (at(g, x, r) > 0) {
            if (r < top) {
              top = r;
              best = x;
            }
            break;
          }
        }
      }
      this.target = { o: 0, col: best, score: 0 };
      return;
    }
    const a = colourCode(main);
    const b = colourCode(partner);
    const list = firstMove(this.field, a, b, col, row, rivals);
    if (!list.length) {
      this.target = { o: 0, col, score: 0 };
      return;
    }
    if (this.skill.ahead) {
      const ahead: [number, number] = [colourCode(pg.nextColorA >>> 0), colourCode(pg.nextColorB >>> 0)];
      this.pending = { list, done: 0, width: Math.min(this.skill.ahead, list.length), a, b, row, ahead, rivals };
      return;
    }
    this.decide(list);
  }

  /** A few more second moves of the decision under way; the place, once they are all tried. */
  private think(): void {
    const p = this.pending!;
    const end = Math.min(p.width, p.done + SECOND_PER_FRAME);
    for (; p.done < end; p.done++) secondMove(this.field, p.list[p.done], p.a, p.b, p.row, p.ahead, p.rivals);
    if (p.done < p.width) return;
    const deep = p.list.slice(0, p.width).sort(byScore);
    this.pending = null;
    this.decide([...deep, ...p.list.slice(p.width)]);
  }

  private decide(list: Place[]): void {
    let pick = list[0];
    if (this.rand() < this.skill.slip) pick = list[Math.min(list.length - 1, Math.floor(this.rand() * this.skill.slipAmong))];
    this.target = pick;
  }
}

/** The copy of the rules, for tests/cpu.test.ts (it checks them against the game's own). */
export const cpuRules = { newField, readField, landing, put, settle, firstMove, fieldScore };
