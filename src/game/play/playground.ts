// CPlayground (spec: board, section 9): one playing field: the grid of 12 x 19 visible cells with its bugs
// and settled capsule parts, the falling capsule, the rules (lines of four, falling of loose parts, the next
// capsule, the speed-up countdown, level complete and game over) and the field's own picture.
//
// The game state (CTheGame) owns one field per player, calls `update` and `draw` every frame, and reads the
// state `update` returns.

import { between, useBetween, type Between } from '../../engine/between.ts';
import type { Joystick } from '../../engine/input.ts';
import { cosf, f32, ftol, sinf, type Rect } from '../../engine/num.ts';
import { Rng } from '../../engine/rng.ts';
import type { Sprite } from '../../engine/sprite.ts';
import { BLIT_KEY, Surface } from '../../engine/surface.ts';
import { soundOwner } from '../../engine/sound.ts';
import { SND, type CapsuleApp } from '../app.ts';
import { DieselStars } from '../scenes/stars.ts';
import { Bug, type BugField } from './bug.ts';
import { Capsule, CAPSULE_FLASHER, CAPSULE_NORMAL, CAPSULE_TEASER } from './capsule.ts';
import { ID_BLUE, ID_BOTTOM, ID_BUG, ID_COLOUR, ID_LEFT, ID_PART, ID_RED, ID_SINGLE, ID_TOP, ID_YELLOW, WALL } from './capsuleSprite.ts';
import type { StaticCapsule } from './staticCapsule.ts';
import type { TheGame } from './theGame.ts';

/** A bug or a settled capsule part: what a grid cell can point to. */
export type Piece = Bug | StaticCapsule;
/** A grid cell: empty, a wall (also the floor and the game-over mark), or a piece. */
export type Cell = Piece | typeof WALL | null;

export const COLS = 14;
export const ROWS = 21;

/** Field states (`state`, the value `update` returns). */
export const PG_PLAYING = 0;
export const PG_PAUSED = 1;
export const PG_COMPLETE = 2;
export const PG_OVER = 3;
export const PG_APPEARING = 4;
export const PG_READY = 5;

/** Per level 1..25: first row bugs may be placed in, seconds between speed-ups, first and last speed level. */
const LEVELS: [minRow: number, interval: number, startLevel: number, maxLevel: number][] = [
  [15, 90, 1, 9],
  [15, 90, 1, 3],
  [14, 90, 1, 3],
  [14, 80, 1, 4],
  [13, 80, 1, 4],
  [13, 80, 1, 4],
  [12, 70, 1, 5],
  [12, 70, 1, 5],
  [11, 70, 1, 5],
  [11, 60, 1, 6],
  [10, 60, 1, 6],
  [10, 60, 1, 6],
  [9, 50, 1, 7],
  [9, 50, 1, 7],
  [8, 50, 1, 7],
  [8, 40, 1, 8],
  [7, 40, 1, 8],
  [7, 40, 1, 8],
  [6, 30, 1, 9],
  [6, 50, 1, 9],
  [10, 40, 2, 9],
  [9, 40, 2, 9],
  [8, 30, 2, 9],
  [7, 30, 2, 9],
  [6, 20, 2, 9],
];

const HALF_PI = 1.5707963705062866; // float64 (the float32 value of pi / 2 widened)
const TWO_PI = 6.2831854820251465; // float64 (the float32 value of 2 pi widened)

/**
 * Network matches (src/game/netView.ts): fields whose picture is taken from another copy of the game, which plays
 * only the frames every machine agrees on (another player's field, shown a moment late but never corrected).
 * Empty on the classic pages and in local games.
 */
export const shownInstead = new WeakMap<Playground, { field: Playground; between: Between }>();

/**
 * Own draws: in a network match (`MatchSetup.ownDraws`, src/game/modern.ts) of two players or more without same
 * draw, every field draws what it does from random numbers of its own (`Playground.ownDraws`), so that what one
 * player does never changes another player's capsules or bugs. Off elsewhere: the game's numbers, as the original.
 */
export function ownDrawsOn(app: CapsuleApp): boolean {
  const m = app.match;
  return m !== null && m.ownDraws === true && m.players >= 2 && !app.sameDrawOn();
}

/** IsRealCell: the cell holds a piece. */
export function isRealCell(c: Cell | undefined): c is Piece {
  return c !== null && c !== undefined && c !== WALL;
}

export class Playground implements BugField {
  /** the falling capsule: one object, set up again for every capsule */
  readonly capsule = new Capsule();
  /** bugs alive and revealed, per colour */
  blueCount = 0;
  redCount = 0;
  yellowCount = 0;
  /** the game state that owns the field */
  game!: TheGame;
  /** false until `init` and after `clear` (the original's `game` pointer is NULL then) */
  private hasGame = false;
  /** bugs killed since the current capsule appeared */
  killCounter = 0;
  /** the field's own 336 x 480 picture: borders, and inside them the pieces of this frame */
  readonly surface = new Surface();
  /** the star field shown while paused */
  stars: DieselStars | null = null;
  /** `grid[col * 21 + row]`, 14 columns of 21 rows, column by column */
  readonly grid: Cell[] = new Array<Cell>(COLS * ROWS).fill(null);
  /** 1 = something has landed: look for lines, then bring the next capsule */
  needSpawn = 0;
  /** seconds until the next speed-up (float32) */
  speedTimer = 0;
  /** seconds between speed-ups */
  interval = 0;
  /** colours of the next capsule: main half, partner half */
  nextColorA = 0;
  nextColorB = 0;
  nextOrient = 0;
  /** 0 = the game's field 0, 1 = field 1 */
  playerIndex = 0xff;
  /** type of the capsule to bring next instead of a normal one (also written by the game state) */
  pendingSpecial = 0;
  /** teasing capsules still to come (written by the game state) */
  pendingTeasers = 0;
  /**
   * Network games (`MatchSetup.settleDelay`): teasing capsules on their way, the frames each still needs to arrive
   * (`receiveTeasers`); empty elsewhere.
   */
  readonly teasersComing: number[] = [];
  /**
   * Correction `teasingOnce` only: the reward (1 Bomber, 2 Flasher) that was earned while teasing capsules were
   * waiting; it comes when they are through. Always 0 in the original's behaviour.
   */
  keptReward = 0;
  score = 0;
  state = PG_APPEARING;
  speedLevel = 1;
  maxLevel = 1;
  startLevel = 1;
  /** quiet frames counted before a capsule is brought */
  settle = 0;
  /** phase of the pause animation (float32); never reset */
  pauseAngle = 0;
  /** game level 1..25 */
  level = 0;
  joystick: Joystick | null = null;
  /**
   * Correction `fallTogether` only: the row each loose part of the grid comes to rest in, worked out at the
   * start of the frame's cells loop (`restRows`); null outside it.
   */
  rests: Map<StaticCapsule, number> | null = null;
  /** Correction `fallTogether` with the original's jerky fall only: parts move in the frames in which this is true. */
  fallBeat = false;
  /**
   * 3 and 4 players only (src/game/play/partyGame.ts): where the field's picture goes on the screen, for its
   * particles. Null with 1 and 2 players, whose places the original's code knows.
   */
  origin: [number, number] | null = null;
  /**
   * Same draw (`CapsuleApp.sameDrawOn`), set by `init`: this field draws its bugs' places and colours from
   * `layoutDraws`, its capsules (colours and orientation) from `capsuleDraws` and its rewards (Bomber or Flasher)
   * from `rewardDraws`, all three started from the round's `app.drawSeed`, so every field of the round gets the same
   * ones in the same order. Three sequences, so that the capsules do not depend on the number of bugs (a start
   * level of its own, the handicap) nor on whether a player earned a reward. Everything else the field does (its
   * border's colour, its bugs' idle speed, a Flasher's colours as it falls, the moves of a teasing capsule) keeps
   * the game's random numbers. False: everything from the game's numbers, as the original.
   */
  sameDraw = false;
  readonly layoutDraws = new Rng(1);
  readonly capsuleDraws = new Rng(1);
  readonly rewardDraws = new Rng(1);
  /**
   * Own draws (`ownDrawsOn`), set by `init`: as same draw, but the three sequences start from a seed of this field's
   * own (the round's `app.drawSeed` and the player), and everything else the field does after its border's colour
   * (its bugs' idle speed, a Flasher's colours as it falls, the moves of a teasing capsule) comes from a fourth one,
   * `moreDraws`. In a network match the other players' pads arrive late: with the game's numbers, a late pad that
   * changes how many numbers another field drew would change this field's next capsule, after it was shown.
   */
  ownDraws = false;
  readonly ownMoreDraws = new Rng(1);

  private get app(): CapsuleApp {
    return this.game.app;
  }

  /** Where this field's bugs come from: its own numbers (same draw, own draws), or the game's. */
  private get bugDraws(): Rng {
    return this.sameDraw || this.ownDraws ? this.layoutDraws : this.app.rng;
  }

  /** Where this field's capsules come from: its own numbers (same draw, own draws), or the game's. */
  private get draws(): Rng {
    return this.sameDraw || this.ownDraws ? this.capsuleDraws : this.app.rng;
  }

  /** Where this field's rewards come from: its own numbers (same draw, own draws), or the game's. */
  private get rewards(): Rng {
    return this.sameDraw || this.ownDraws ? this.rewardDraws : this.app.rng;
  }

  /** Where the rest of what this field does draws from: its own numbers (own draws), or the game's. */
  get moreDraws(): Rng {
    return this.ownDraws ? this.ownMoreDraws : this.app.rng;
  }

  // ------------------------------------------------------------------------------------- small accessors

  /** GetCell: outside the grid is wall. */
  getCell(col: number, row: number): Cell {
    return col >>> 0 <= 13 && row >>> 0 <= 20 ? this.grid[col * ROWS + row] : WALL;
  }

  /** SetCell */
  setCell(col: number, row: number, p: Cell): void {
    this.grid[col * ROWS + row] = p;
  }

  /** MoveCell */
  moveCell(c0: number, r0: number, c1: number, r1: number): void {
    const p = this.getCell(c0, r0);
    this.grid[c0 * ROWS + r0] = null;
    this.grid[c1 * ROWS + r1] = p;
  }

  /** GetCellColor: the colour of the piece in a cell (arguments are bytes), 0 when there is none. */
  getCellColor(col8: number, row8: number): number {
    col8 &= 0xff;
    row8 &= 0xff;
    if (col8 <= 13 && row8 <= 20) {
      const c = this.grid[col8 * ROWS + row8];
      if (isRealCell(c)) return (c.id & ID_COLOUR) >>> 0;
    }
    return 0;
  }

  /** AddScore */
  addScore(points: number): void {
    this.score = (this.score + Math.imul(this.killCounter, points)) | 0;
    this.game.drawScore();
  }

  /** GetScore */
  getScore(): number {
    return this.score;
  }

  /** SetScore */
  setScore(v: number): void {
    this.score = v | 0;
  }

  /** GetNextColors */
  getNextColors(): [number, number] {
    return [this.nextColorA, this.nextColorB];
  }

  /** GetBugCount */
  getBugCount(colour: number): number {
    switch (colour >>> 0) {
      case ID_YELLOW:
        return this.yellowCount;
      case ID_BLUE:
        return this.blueCount;
      case ID_RED:
        return this.redCount;
      default:
        return 0;
    }
  }

  /** SetSpeedLevel: ignored above the level's maximum. */
  setSpeedLevel(level: number): void {
    if (level >>> 0 <= this.maxLevel >>> 0) {
      this.speedLevel = level;
      this.capsule.setSpeedLevel(level);
    }
  }

  // ------------------------------------------------------------- questions the corrections ask (fixes.ts)

  /** The speed is at the level's limit: no speed-up is to come. */
  atTopSpeed(): boolean {
    return this.speedLevel >>> 0 >= this.maxLevel >>> 0;
  }

  /**
   * Correction `teasingOnce`: the next capsule will not be the announced one (its slot flashes): a special
   * capsule, a teasing capsule or a kept reward is due. (The original looks at `pendingSpecial` only, which the
   * game state sets to 3 for as long as the other player's combo stands.)
   */
  specialDue(): boolean {
    return this.pendingSpecial !== 0 || this.pendingTeasers >>> 0 > 0 || this.keptReward !== 0;
  }

  /**
   * Correction `fallTogether`: the row in which every loose capsule part of the grid comes to rest once all
   * that is under it has fallen as far as it can. A part rests on the first piece under it, at the row where
   * that piece comes to rest (a bug, a wall and the floor stay where they are; a part may itself fall); a flat
   * pair rests on the higher of its two columns; the upper or right half of a pair goes where its partner goes.
   * The grid is taken as it is at the start of the frame, with the pieces whose pop or death has ended taken
   * away: the cells loop removes them in this frame, before it reaches anything above them. With nothing
   * falling these are the rows the original's parts fall to; the original gets there one part after the other.
   */
  restRows(): Map<StaticCapsule, number> {
    const rests = new Map<StaticCapsule, number>();
    const gone = (c: Cell): boolean => isRealCell(c) && c.anim === 1 && c.finished === 1;
    const restOf = (p: StaticCapsule): number => {
      let r = rests.get(p);
      if (r !== undefined) return r;
      const m = p.master;
      if (m !== null) {
        // a link to a partner that is no longer in the grid keeps the part where it is: it never falls by itself
        if (this.getCell(m.col, m.row) !== m || gone(m)) r = p.row;
        else r = p.id & ID_TOP ? restOf(m) - 1 : restOf(m);
      } else if (p.row >= 20 || (p.id & (ID_SINGLE | ID_BOTTOM | ID_LEFT)) === 0) {
        r = p.row;
      } else {
        r = under(p.col, p.row) - 1;
        if (p.id & ID_LEFT) r = Math.min(r, under(p.col + 1, p.row) - 1);
      }
      rests.set(p, r);
      return r;
    };
    // where the first piece under (col, row) comes to rest; 21 is the floor
    const under = (col: number, row: number): number => {
      for (let r = row + 1; ; r++) {
        const c = this.getCell(col, r);
        if (c === null || gone(c)) continue;
        if (isRealCell(c) && (c.id & ID_BUG) === 0) return restOf(c as StaticCapsule);
        return r;
      }
    };
    for (const c of this.grid) if (isRealCell(c) && (c.id & ID_BUG) === 0) restOf(c as StaticCapsule);
    return rests;
  }

  /** Correction `fallTogether`: the row a loose part comes to rest in (see `restRows`). */
  restRow(part: StaticCapsule): number {
    return (this.rests ?? this.restRows()).get(part) ?? part.row;
  }

  // ------------------------------------------------------------------------------------------- set-up

  /** CreateSurface: the field's picture with its border, in one of three colours (one random number). */
  createSurface(): number {
    const app = this.app;
    const surface = this.surface;
    surface.free();
    surface.create(336, 480);
    surface.fill(0, null);
    const s = app.rng.int(0, 2);
    const tile = (left: number): Rect => ({ left, top: 24 * s, right: left + 24, bottom: 24 * s + 24 });
    const wall = tile(72);
    for (let y = 0; y <= 432; y += 24) {
      surface.blit(0, y, app.borders, wall, 0);
      surface.blit(312, y, app.borders, wall, 0);
    }
    const edge = tile(24);
    for (let x = 24; x <= 288; x += 24) surface.blit(x, 456, app.borders, edge, 0);
    surface.blit(0, 456, app.borders, tile(120), 0);
    surface.blit(312, 456, app.borders, tile(96), 0);
    surface.setClipRectLTRB(24, 0, 312, 456);
    return 1;
  }

  /**
   * RestoreSurface: the original calls it after its pictures were lost: the field's picture is made
   * again, with a new random border colour. A field that is not in use has no picture and stays as it is.
   */
  restoreSurface(): void {
    if (this.hasGame && this.surface.exists) this.createSurface();
  }

  /** Clear */
  clear(): void {
    if (this.hasGame) {
      const tick = this.game.app.sound[SND.TICK];
      tick.stop(0);
      tick.stop(1);
    }
    this.stars = null;
    this.capsule.releaseAnimations();
    for (let i = 0; i < this.grid.length; i++) {
      const c = this.grid[i];
      if (isRealCell(c)) c.releaseAnimations();
      this.grid[i] = null;
    }
    this.surface.free();
    this.hasGame = false;
    this.speedTimer = 0.0;
    this.pendingTeasers = 0;
    this.teasersComing.length = 0;
    this.level = 0;
    this.state = PG_APPEARING;
  }

  /**
   * Init: build a level: border, bugs at random places (never three of a colour in a line), the
   * first capsule and the one announced as next. Returns 1, or 2 for a bad level.
   */
  init(level: number, playerIndex: number, game: TheGame | null, joystick: Joystick | null): number {
    if (game === null) return 2;
    this.clear();
    this.game = game;
    this.hasGame = true;
    this.joystick = joystick;
    this.playerIndex = playerIndex;
    this.level = level;
    const r = this.createSurface();
    if (r !== 1) return r;
    // same draw: this field's own numbers start from the level's seed, as every other field's
    this.sameDraw = game.app.sameDrawOn();
    this.ownDraws = ownDrawsOn(game.app);
    if (this.sameDraw || this.ownDraws) {
      // (own draws: a seed per field, from the round's and the player's)
      let seed = game.app.drawSeed;
      if (this.ownDraws) {
        seed = Math.imul((seed ^ Math.imul(playerIndex + 1, 0x9e3779b1)) >>> 0, 0x85ebca6b);
        seed = (seed ^ (seed >>> 13)) >>> 0;
      }
      this.layoutDraws.seed(seed);
      this.capsuleDraws.seed((seed ^ 0x3c6ef372) >>> 0);
      this.rewardDraws.seed((seed ^ 0xa54ff53a) >>> 0);
      this.ownMoreDraws.seed((seed ^ 0x510e527f) >>> 0);
    }
    for (let col = 0; col < COLS; col++) {
      for (let row = 0; row < ROWS; row++) this.grid[col * ROWS + row] = col === 0 || col === 13 ? WALL : null;
    }
    this.blueCount = 0;
    this.redCount = 0;
    this.yellowCount = 0;
    const bugs = level > 20 ? 7 * (level - 5) : 7 * level;
    if (level < 1 || level > 25) return 2;
    const [minRow, interval, startLevel, maxLevel] = LEVELS[level - 1];
    this.interval = interval;
    this.startLevel = startLevel;
    const app = game.app;
    if (app.fixes.speedLimit && level === 1) {
      // correction `speedLimit`: level 1 has the limit of levels 2 and 3 (the original's table sends it to
      // the last levels' 9)
      this.maxLevel = 3;
    } else {
      this.maxLevel = maxLevel;
    }
    const same = (c: number, r: number, colour: number) => this.getCellColor(c, r) === colour;
    const bugDraws = this.bugDraws;
    for (let i = 0; i < bugs; i++) {
      const colour = app.randomBugColour(bugDraws);
      const bug = new Bug();
      bug.initBug(app, (colour | ID_BUG) >>> 0, this, 0);
      bug.visible = 0;
      let tries = 0;
      let col: number;
      let row: number;
      for (;;) {
        col = bugDraws.int(1, 12) & 0xff;
        row = bugDraws.int(minRow, 20) & 0xff;
        if (this.grid[col * ROWS + row] !== null) {
          tries += 1;
          if (tries > 50000) return 4;
          continue;
        }
        // a place that would make three of the colour in a line is drawn again (and is not counted as a try)
        if (same(col - 1, row, colour) && same(col - 2, row, colour)) continue;
        if (same(col + 1, row, colour) && same(col + 2, row, colour)) continue;
        if (same(col - 1, row, colour) && same(col + 1, row, colour)) continue;
        if (same(col, row - 1, colour) && same(col, row - 2, colour)) continue;
        if (same(col, row + 1, colour) && same(col, row + 2, colour)) continue;
        if (same(col, row - 1, colour) && same(col, row + 1, colour)) continue;
        break;
      }
      this.grid[col * ROWS + row] = bug;
      bug.setCell(col, row);
    }
    const draws = this.draws;
    this.nextColorA = app.randomBugColour(draws);
    this.nextColorB = app.randomBugColour(draws);
    game.drawNextPreview(playerIndex);
    this.nextOrient = draws.int(0, 3) & 0xff;
    this.speedTimer = f32(interval);
    this.pendingSpecial = 0;
    this.pendingTeasers = 0;
    this.teasersComing.length = 0;
    this.keptReward = 0;
    this.needSpawn = 1;
    this.state = PG_APPEARING;
    this.settle = 0;
    this.speedLevel = startLevel;
    this.capsule.setSpeedLevel(startLevel);
    this.spawnNext();
    return 1;
  }

  // -------------------------------------------------------------------------------------------- rules

  /**
   * SpawnNext: the announced capsule appears, or a reward (three or more bugs with the last
   * capsule: Bomber or Flasher) or a teasing capsule, which leave the announced one for later.
   */
  spawnNext(): void {
    if (this.needSpawn !== 1) return;
    const app = this.app;
    let normal = 1;
    if (app.fixes.teasingOnce) {
      // correction `teasingOnce`: a reward earned while teasing capsules wait is kept and comes after them
      // (the original draws its random number and then forgets it)
      if (this.killCounter >>> 0 > 2) {
        this.keptReward = this.rewards.int(0, 1) !== 0 ? 2 : 1;
        this.killCounter = 0;
      }
      if (this.pendingTeasers >>> 0 > 0) {
        this.pendingTeasers -= 1;
        this.pendingSpecial = CAPSULE_TEASER;
        normal = 0;
      } else if (this.keptReward !== 0) {
        this.pendingSpecial = this.keptReward;
        this.keptReward = 0;
        normal = 0;
      }
    } else {
      if (this.killCounter >>> 0 > 2) {
        this.pendingSpecial = this.rewards.int(0, 1) !== 0 ? 2 : 1;
        this.killCounter = 0;
        normal = 0;
      }
      if (this.pendingTeasers >>> 0 > 0) {
        this.pendingTeasers -= 1;
        this.pendingSpecial = CAPSULE_TEASER;
        normal = 0;
      }
    }
    const capsule = this.capsule;
    capsule.releaseAnimations();
    capsule.setSpeedLevel(this.speedLevel);
    capsule.initCapsule(app, this, this.nextColorA, this.nextColorB, this.nextOrient, this.pendingSpecial, this.joystick);
    capsule.active = 1;
    if (normal === 1) {
      const draws = this.draws;
      this.nextColorA = app.randomBugColour(draws);
      this.nextColorB = app.randomBugColour(draws);
      this.nextOrient = draws.int(0, 3) & 0xff;
    }
    this.needSpawn = 0;
    this.pendingSpecial = 0;
    this.killCounter = 0;
  }

  /**
   * CheckMatches: every window of four cells in a row, then in a column, that holds four pieces of
   * one colour: all four are killed. Pieces already dying still count, so a line is found on every frame until
   * its pieces are gone.
   */
  checkMatches(): number {
    const g = this.grid;
    let found = 0;
    const four = (a: Cell | undefined, b: Cell | undefined, c: Cell | undefined, d: Cell | undefined): void => {
      if (isRealCell(a) && isRealCell(b) && isRealCell(c) && isRealCell(d)) {
        const colour = a.id & ID_COLOUR;
        if ((b.id & ID_COLOUR) === colour && (c.id & ID_COLOUR) === colour && (d.id & ID_COLOUR) === colour) {
          a.kill();
          b.kill();
          c.kill();
          d.kill();
          found = 1;
        }
      }
    };
    // columns 11 and 12 look past the right wall (and past the grid): the wall in between always fails the test
    for (let col = 1; col <= 12; col++) {
      for (let row = 0; row <= 20; row++) {
        const i = col * ROWS + row;
        four(g[i], g[i + ROWS], g[i + 2 * ROWS], g[i + 3 * ROWS]);
      }
    }
    for (let col = 1; col <= 12; col++) {
      for (let row = 0; row <= 17; row++) {
        const i = col * ROWS + row;
        four(g[i], g[i + 1], g[i + 2], g[i + 3]);
      }
    }
    return found;
  }

  /**
   * OnCapsuleLanded: something came to rest. While the current capsule is a Flasher, every part of
   * the colour of the part in the cell under it pops.
   */
  onCapsuleLanded(): void {
    this.needSpawn = 1;
    if (this.capsule.type !== CAPSULE_FLASHER) return;
    // correction `specialsEnd`: a Flasher whose pop animation has ended is over (made inactive, capsule.ts); the
    // original lets it act again each time a loose part lands, until the next capsule
    if (this.app.fixes.specialsEnd && this.capsule.active === 0) return;
    const [col, row] = this.capsule.cellOf(12.0, 3.0);
    // a raw index: under the bottom row it reads the top cell of the next column
    const t = this.grid[col * ROWS + row + 1];
    if (!isRealCell(t) || (t.id & ID_PART) === 0) return;
    const colour = t.id & ID_COLOUR;
    for (let r = 20; r >= 0; r--) {
      for (let c = 13; c >= 0; c--) {
        const p = this.grid[c * ROWS + r];
        if (isRealCell(p) && (p.id & ID_PART) !== 0 && (p.id & ID_COLOUR) === colour) p.kill();
      }
    }
  }

  /** SetPaused: the star field replaces the field's content. Unpausing always gives state 0. */
  setPaused(on: number): void {
    if (on) {
      if (this.stars !== null) return;
      this.stars = new DieselStars();
      this.stars.init(this.app, 0, 2000, 350.0, 1, { left: 24, top: 0, right: 312, bottom: 456 }, this.surface);
      this.state = PG_PAUSED;
    } else {
      this.stars = null;
      this.state = PG_PLAYING;
    }
  }

  /** SpawnPuff: particles where a piece disappears: 25 for a bug, 10 for anything else. */
  spawnPuff(sprite: Sprite | null): void {
    if (sprite === null) return;
    const count = sprite.id & ID_BUG ? 25 : 10;
    let px: number;
    let py: number;
    const o = this.origin;
    if (o) {
      // 3 and 4 players: the field is at `origin` (as `particlesCentred` below, or the original's 12 pixels)
      const half = this.app.fixes.particlesCentred ? (sprite === this.capsule.bomb ? 7.0 : 12.0) : 12.0;
      px = ftol(sprite.x + o[0] + half);
      py = ftol(12.0 + (sprite.y + o[1]));
    } else if (this.app.fixes.particlesCentred) {
      // correction `particlesCentred`: the particles leave from the middle of what disappears. A part, a bug and a
      // special capsule are 24 pixels wide, the bomb 14 (5 pixels in from the Bomber's edge). The original adds
      // 12 with two players, which puts a bomb's particles 5 pixels right of its middle; with one player it adds
      // 8 (the field is at x 232), 4 pixels left of a part's middle and 1 right of a bomb's.
      const half = sprite === this.capsule.bomb ? 7.0 : 12.0;
      if (this.game.players === 1) {
        px = ftol(sprite.x + 232.0 + half);
        py = ftol(sprite.y + 12.0);
      } else {
        px = ftol(sprite.x + (this === this.game.pg[0] ? 414.0 : 50.0) + half);
        py = ftol(12.0 + (sprite.y + 110.0));
      }
    } else if (this.game.players === 1) {
      px = ftol(sprite.x + 240.0);
      py = ftol(sprite.y + 12.0);
    } else {
      px = ftol(sprite.x + (this === this.game.pg[0] ? 414.0 : 50.0) + 12.0);
      py = ftol(12.0 + (sprite.y + 110.0));
    }
    this.app.burst(px, py, 8.0, count);
  }

  // ------------------------------------------------------------------------------------------- frame

  /** Update: one frame of the field. Returns the state. */
  update(dt: number): number {
    // the sounds of this frame are this field's player's (what is heard only: src/engine/sound.ts, soundOwner)
    const was = soundOwner.field;
    soundOwner.field = this.slot();
    try {
      return this.updateField(dt);
    } finally {
      soundOwner.field = was;
    }
  }

  /** The player this field belongs to, left to right. */
  slot(): number {
    const g = this.game as (TheGame & { fields?: Playground[] }) | undefined;
    if (!g) return -1;
    if (g.fields && g.fields.length) return g.fields.indexOf(this);
    return g.players === 2 ? (this === g.pg[1] ? 0 : 1) : 0;
  }

  /** Update: one frame of the field. */
  private updateField(dt: number): number {
    const stars = this.stars;
    if (stars !== null) {
      // the pause animation: the vanishing point swings up and down, the speed swells and reverses
      const c = stars.getCentre();
      stars.setCentre(c[0], 228 - ftol(sinf(this.pauseAngle) * -228.0));
      this.pauseAngle = f32(dt * HALF_PI + this.pauseAngle);
      stars.setSpeed(f32(cosf(f32(this.pauseAngle / 4.5)) * 350.0));
      if (this.pauseAngle > TWO_PI) this.pauseAngle = f32(this.pauseAngle - TWO_PI);
      stars.setDelta(dt);
    }
    if (this.state === PG_PAUSED) return PG_PAUSED;
    this.teasersArrive();
    const g = this.grid;

    if (this.state === PG_APPEARING) {
      // the bugs appear, one per call; the cells after the new one in scan order are not updated this frame
      for (let row = 20; row >= 0; row--) {
        for (let col = 13; col >= 0; col--) {
          const c = g[col * ROWS + row];
          if (!isRealCell(c)) continue;
          if (c.visible === 0) {
            c.visible = 1;
            switch ((c.id & ID_COLOUR) >>> 0) {
              case ID_YELLOW:
                this.yellowCount += 1;
                break;
              case ID_BLUE:
                this.blueCount += 1;
                break;
              case ID_RED:
                this.redCount += 1;
                break;
              default:
                break;
            }
            return this.state;
          }
          c.update(dt);
        }
      }
      this.state = PG_READY;
      return PG_READY;
    }

    // cells loop
    let busy = 0;
    let over = 0;
    // Correction `smoothFall`: a falling part makes the frame busy when it was falling before its step and still
    // is after it. The original looks before the step only, and `targetRow` is set there on every other frame
    // of a fall: never in its first frame nor in the frame of its landing. Those two frames are not busy here
    // either, so the next capsule comes as many frames after the start or the end of a fall as in the original
    // (after the last landing: on the 4th frame, 9.11).
    const smooth = this.app.fixes.smoothFall;
    if (this.app.fixes.fallTogether) {
      // correction `fallTogether`: where each loose part comes to rest, worked out for the whole grid before
      // anything moves in this frame (staticCapsule.ts); with the original's jerky fall, the frames in which
      // the falling parts move, all on the same ones
      this.rests = this.restRows();
      this.fallBeat = !this.fallBeat;
    }
    for (let col = 1; col <= 12; col++) {
      for (let row = 20; row >= 0; row--) {
        const i = col * ROWS + row;
        const c = g[i];
        if (c !== null && row === 0) {
          over = 1;
          busy = 1;
        }
        if (!isRealCell(c)) continue;
        let falling = false;
        if (smooth) falling = (c.id & ID_BUG) === 0 && (c as StaticCapsule).isFalling();
        else if ((c.id & ID_BUG) === 0 && (c as StaticCapsule).isFalling()) busy = 1;
        if (c.anim === 1) {
          busy = 1;
          if (c.finished === 1) {
            // its pop or death animation ended on an earlier frame
            c.releaseAnimations();
            g[i] = null;
            continue;
          }
        }
        c.update(dt);
        if (falling && (c as StaticCapsule).isFalling()) busy = 1;
      }
    }
    this.rests = null;

    // lines of four, and the next capsule
    if (this.needSpawn === 1) {
      const found = this.checkMatches();
      if (found === 0 && busy === 0) {
        if (this.settle >>> 0 > 2) {
          this.spawnNext();
          this.game.drawNextPreview(this.playerIndex);
        } else {
          this.settle += 1;
        }
      } else {
        this.settle = 0;
      }
    }

    if (this.blueCount === 0 && this.redCount === 0 && this.yellowCount === 0) this.state = PG_COMPLETE;
    if (over === 1) this.state = PG_OVER;
    if (this.state !== PG_PLAYING) return this.state;

    this.capsule.update(dt);

    // the speed-up countdown
    if (0.0 < this.speedTimer) {
      this.speedTimer = f32(this.speedTimer - dt);
      return PG_PLAYING;
    }
    this.speedTimer = 0.0;
    if (this.capsule.type !== CAPSULE_NORMAL) return PG_PLAYING;
    if (this.app.fixes.speedLimit) {
      // correction `speedLimit`: at the level's top speed there is nothing left to count down to: the
      // countdown rests at 0.00 and nothing sounds. The speed-up that reaches the top speed is the last one
      // that is heard.
      if (this.atTopSpeed()) return PG_PLAYING;
      this.app.playSound(SND.SPEEDUP);
      this.setSpeedLevel(this.speedLevel + 1);
      this.capsule.setSpeedLevel(this.speedLevel);
      this.speedTimer = this.atTopSpeed() ? 0.0 : f32(this.interval);
      this.game.drawSpeed();
    } else {
      this.app.playSound(SND.SPEEDUP);
      this.setSpeedLevel(this.speedLevel + 1);
      this.capsule.setSpeedLevel(this.speedLevel);
      this.speedTimer = f32(this.interval);
      this.game.drawSpeed();
    }
    return PG_PLAYING;
  }

  /**
   * The modern pages, a re-simulated frame that draws nothing (CapsuleApp.noPicture): what `draw` does besides
   * drawing. A settled half takes its place from its partner when it is drawn (StaticCapsule.draw), and the stars of
   * a pause move as they are drawn.
   */
  drawUnseen(dst: Surface, x: number, y: number): void {
    if (this.stars !== null) {
      this.draw(dst, x, y);
      return;
    }
    const g = this.grid;
    for (let col = 1; col <= 12; col++) {
      for (let row = 1; row <= 20; row++) {
        const c = g[col * ROWS + row];
        if (isRealCell(c) && (c.id & ID_BUG) === 0) (c as StaticCapsule).followPartner();
      }
    }
  }

  /**
   * `n` teasing capsules sent to this field. In a network game (`MatchSetup.settleDelay`) they arrive that many
   * frames later: by then every machine knows of them, however late the sender's pads reached it, so none of them
   * replaces a capsule this field's player already saw. Elsewhere they are there at once, as in the original.
   */
  receiveTeasers(n: number): void {
    const delay = this.app.match?.settleDelay ?? 0;
    if (delay <= 0) this.pendingTeasers += n;
    else for (let k = 0; k < n; k++) this.teasersComing.push(delay);
  }

  /** A frame of this field: the teasing capsules on their way come nearer, and those that arrive are there. */
  private teasersArrive(): void {
    const c = this.teasersComing;
    if (c.length === 0) return;
    let n = 0;
    for (let k = 0; k < c.length; k++) {
      if (--c[k] <= 0) this.pendingTeasers += 1;
      else c[n++] = c[k];
    }
    c.length = n;
  }

  /** Draw: redraw the inside of the field's picture and copy the picture to (x, y) of `dst`. */
  draw(dst: Surface, x: number, y: number): void {
    const instead = this.stars === null ? shownInstead.get(this) : undefined;
    if (instead !== undefined) {
      // a network match: this field's picture from the copy of the game that plays confirmed frames
      // (src/game/netView.ts); what drawing does to the field is done all the same
      this.drawUnseen(dst, x, y);
      const fits = x + 336 <= dst.width && y + 480 <= dst.height;
      const f = instead.field;
      if (f.stars === null && f.surface.exists) {
        // drawn again as this picture is drawn: a frame, or a picture between two frames of the copy (its own
        // places of the frames before), its falling capsule lifted as this field's own would be
        const shown = between;
        const own = instead.between;
        const was = { drawing: own.drawing, alpha: own.alpha, lifting: own.lifting };
        useBetween(own);
        own.drawing = shown.drawing;
        own.alpha = shown.alpha;
        own.lifting = shown.lifting;
        own.startPicture();
        try {
          f.paint();
          own.placeLifts(x, y, fits);
          for (const l of own.lifts) shown.lifts.push(l);
        } finally {
          own.drawing = was.drawing;
          own.alpha = was.alpha;
          own.lifting = was.lifting;
          own.startPicture();
          useBetween(shown);
        }
      }
      if (fits) dst.blit(x, y, f.surface, null, 0);
      else dst.stretchBlit({ left: x, top: y, right: x + 336, bottom: dst.height }, f.surface, null, 0);
      return;
    }
    this.paint();
    if (x + 336 <= dst.width && y + 480 <= dst.height) {
      dst.blit(x, y, this.surface, null, 0);
      // the falling capsule shown apart (src/engine/between.ts `lifting`) goes where the field goes
      between.placeLifts(x, y);
    } else {
      dst.stretchBlit({ left: x, top: y, right: x + 336, bottom: dst.height }, this.surface, null, 0);
      between.placeLifts(x, y, false);
    }
  }

  /** Redraw the inside of the field's own picture (`surface`): its pieces and falling capsule, or its stars. */
  paint(): void {
    const surface = this.surface;
    surface.fill(0, { left: 24, top: 0, right: 312, bottom: 456 });
    if (this.stars === null) {
      const g = this.grid;
      for (let col = 1; col <= 12; col++) {
        for (let row = 1; row <= 20; row++) {
          const c = g[col * ROWS + row];
          if (isRealCell(c)) c.draw(surface, BLIT_KEY);
        }
      }
      this.capsule.drawCapsule(surface);
    } else {
      this.stars.draw(surface);
    }
  }
}
