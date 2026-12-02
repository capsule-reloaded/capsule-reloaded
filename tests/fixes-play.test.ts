// The corrections of the playing field and the game state (src/game/fixes.ts): the decided smoothFall,
// specialsEnd, speedLimit, tickStops, exactClock, particlesCentred, bothFieldsReady, drawnRounds, and the
// proposed slideLanding, specialKillsScore, teasingOnce. Each is checked with its switch on and, where it is
// cheap, off (the original's behaviour; the replays of the other game-*.test.ts files check all of it with
// every switch off). Some checks start from a recording of the original, others from a field set up by hand.

import { expect, it } from 'vitest';
// the game first: its modules import each other in an order that has to start at the application
import { frameHash, startSession, type Session } from '../tools/lib/node-host.ts';
import { loadRecording, loadScript } from '../tools/lib/compare.ts';
import { DIK, VK } from '../src/engine/input.ts';
import { Surface } from '../src/engine/surface.ts';
import { SND, type CapsuleApp } from '../src/game/app.ts';
import { fixesFrom } from '../src/game/fixes.ts';
import { Bug } from '../src/game/play/bug.ts';
import { CAPSULE_BOMBER, CAPSULE_FLASHER, CAPSULE_NORMAL, CAPSULE_TEASER } from '../src/game/play/capsule.ts';
import { ID_BLUE, ID_BOTTOM, ID_COLOUR, ID_LEFT, ID_RED, ID_RIGHT, ID_SINGLE, ID_TOP, ID_YELLOW, WALL } from '../src/game/play/capsuleSprite.ts';
import { isRealCell, PG_COMPLETE, PG_OVER, PG_PAUSED, PG_PLAYING, type Playground } from '../src/game/play/playground.ts';
import { reloadedText } from '../src/game/play/reloadedTexts.ts';
import { StaticCapsule } from '../src/game/play/staticCapsule.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import { STATE_GAME } from '../src/game/state.ts';

// ------------------------------------------------------------------------------------------------ helpers

interface Setup {
  fixes?: string;
  players?: number;
  /** one player: the start level; two players: the level of both fields unless p1Level / p2Level say otherwise */
  level?: number;
  p1Level?: number;
  p2Level?: number;
  mode?: number;
  roundsToWin?: number;
  seed?: number;
}

interface Game {
  s: Session;
  app: CapsuleApp;
  game: TheGame;
}

/** A game at the frame the game state is created. */
function newGame(o: Setup = {}): Game {
  const level = o.level ?? 1;
  const s = startSession(
    {
      name: 'fixes-play',
      seed: o.seed ?? 5,
      steps: [],
      enterGame: { frame: 443, players: o.players ?? 1, mode: o.mode ?? 0, startLevel: level, p1Level: o.p1Level ?? level, p2Level: o.p2Level ?? level, roundsToWin: o.roundsToWin ?? 3 },
    },
    { fixes: fixesFrom(o.fixes ?? 'none') },
  );
  return { s, app: s.app, game: s.app.state as unknown as TheGame };
}

/** Frames until play runs: the bugs appear, Enter closes GET READY. */
function intoPlay({ app, game }: Game): void {
  const playing = () => game.pg[0].state === PG_PLAYING && (game.players === 1 || game.pg[1].state === PG_PLAYING);
  for (let f = 0; f < 600 && !playing(); f++) {
    if (f === 40) app.onKeyDown(VK.RETURN);
    app.frame();
  }
  expect(playing()).toBe(true);
}

function frames({ app }: Game, n: number): void {
  for (let i = 0; i < n; i++) app.frame();
}

/** Take every piece out of a column (and the bugs off the field's counts). */
function emptyColumn(pg: Playground, col: number): void {
  for (let r = 0; r <= 20; r++) {
    const c = pg.getCell(col, r);
    if (!isRealCell(c)) continue;
    if (c instanceof Bug) {
      const colour = (c.id & ID_COLOUR) >>> 0;
      if (colour === ID_RED) pg.redCount -= 1;
      else if (colour === ID_BLUE) pg.blueCount -= 1;
      else if (colour === ID_YELLOW) pg.yellowCount -= 1;
    }
    pg.setCell(col, r, null);
  }
}

/** A single round capsule part in a cell. */
function putPart(app: CapsuleApp, pg: Playground, col: number, row: number, colour = ID_RED): StaticCapsule {
  const p = new StaticCapsule();
  p.initPart(app, (colour | ID_SINGLE) >>> 0, pg, col, row);
  pg.setCell(col, row, p);
  return p;
}

/** The sounds the game starts, as wave numbers (SND), in order. */
function listenToSounds(app: CapsuleApp): number[] {
  const heard: number[] = [];
  const play = app.playSound.bind(app);
  app.playSound = (i: number) => {
    heard.push(i);
    play(i);
  };
  return heard;
}

/** Replay a recording of the original with some corrections on: the first frame whose picture differs, or -1. */
function firstDifference(name: string, fixes: string): number {
  const rec = loadRecording(name)!;
  const ref = new Map<number, string>();
  for (const [f, h] of rec.hashes) ref.set(f, h);
  const s = startSession(loadScript(name), { fixes: fixesFrom(fixes) }, {}, rec.reseeds);
  while (s.step()) {
    const h = ref.get(s.frame);
    if (h !== undefined && h !== frameHash(s.app.backBuffer)) return s.frame;
  }
  return -1;
}

/** A recording of the original played up to (and including) frame `last`, with some corrections on. */
function playRecording(name: string, fixes: string, last: number): Session {
  const rec = loadRecording(name)!;
  const s = startSession(loadScript(name), { fixes: fixesFrom(fixes) }, {}, rec.reseeds);
  while (s.frame < last && s.step());
  return s;
}

// ------------------------------------------------------------------------------- D 1: smoothFall (decided)

/** A part alone in column 6, `n` rows above the floor: [frame it lands in, frame the next capsule appears in]. */
function fallTimes(n: number, fixes: string): [number, number] {
  const g = newGame({ fixes });
  intoPlay(g);
  const pg = g.game.pg[0];
  emptyColumn(pg, 6);
  pg.capsule.active = 0;
  const part = putPart(g.app, pg, 6, 20 - n);
  pg.needSpawn = 1;
  pg.settle = 0;
  let landed = 0;
  for (let f = 1; f < 200; f++) {
    g.app.frame();
    if (landed === 0 && part.row === 20) landed = f;
    if (pg.capsule.active === 1) return [landed, f];
  }
  return [landed, -1];
}

it('smoothFall: a loose part moves on every frame by 8.75 pixels (525 a second) instead of 17.5 on every other frame', () => {
  for (const fixes of ['none', 'smoothFall']) {
    const g = newGame({ fixes });
    intoPlay(g);
    const pg = g.game.pg[0];
    emptyColumn(pg, 6);
    pg.capsule.active = 0;
    const part = putPart(g.app, pg, 6, 17);
    pg.needSpawn = 1;
    const ys: number[] = [];
    while (part.row === 17 && ys.length < 30) {
      g.app.frame();
      ys.push(part.y);
    }
    // three rows down to the floor, landed (and put on its cell) in the ninth frame either way
    expect(part.row).toBe(20);
    expect(ys.length).toBe(9);
    expect(ys[8]).toBe(432);
    if (fixes === 'none') expect(ys.slice(0, 8)).toEqual([377.5, 377.5, 395, 395, 412.5, 412.5, 430, 430]);
    else expect(ys.slice(0, 8)).toEqual([368.75, 377.5, 386.25, 395, 403.75, 412.5, 421.25, 430]);
  }
});

it('smoothFall: a fall lands in the same frame as in the original or one frame later, and the next capsule follows it as in the original', () => {
  for (let n = 1; n <= 19; n++) {
    const [a, b] = fallTimes(n, 'none');
    const [c, d] = fallTimes(n, 'smoothFall');
    // original: a step of 17.5 on the frames 1, 3, 5...; corrected: 8.75 on every frame
    expect(a).toBe(2 * Math.floor((24 * n) / 17.5) + 1);
    expect(c).toBe(Math.floor((24 * n) / 8.75) + 1);
    expect([0, 1]).toContain(c - a);
    // the next capsule on the 3rd frame after the landing frame (4th counting it), in both
    expect(b - a).toBe(3);
    expect(d - c).toBe(3);
  }
});

it('smoothFall: the first frame of a fall does not hold the next capsule back, as in the original (after a capsule locked in mid-air)', () => {
  for (const fixes of ['none', 'smoothFall']) {
    const g = newGame({ fixes });
    intoPlay(g);
    const pg = g.game.pg[0];
    emptyColumn(pg, 6);
    pg.capsule.active = 0;
    const part = putPart(g.app, pg, 6, 12);
    // what a capsule that locks above nothing leaves: a landing, and the counter of quiet frames already full
    pg.needSpawn = 1;
    pg.settle = 3;
    g.app.frame();
    expect(part.y).toBeGreaterThan(24 * (12 - 2));
    expect(pg.capsule.active).toBe(1);
  }
});

// ---------------------------------------------------------------------------- D 1b: fallTogether (decided)

/** A capsule half linked to its partner: `kind` ID_BOTTOM (with its ID_TOP above) or ID_LEFT (with its ID_RIGHT beside). */
function putPair(app: CapsuleApp, pg: Playground, col: number, row: number, kind: number, a: number, b: number): [StaticCapsule, StaticCapsule] {
  const m = new StaticCapsule();
  m.initPart(app, (a | kind) >>> 0, pg, col, row);
  pg.setCell(col, row, m);
  const s = new StaticCapsule();
  const [c, r] = kind === ID_BOTTOM ? [col, row - 1] : [col + 1, row];
  s.initPart(app, (b | (kind === ID_BOTTOM ? ID_TOP : ID_RIGHT)) >>> 0, pg, c, r);
  pg.setCell(c, r, s);
  return [m, s];
}

/** Every piece of the field's grid, as "col,row:id". */
function gridOf(pg: Playground): string[] {
  const out: string[] = [];
  for (let col = 0; col < 14; col++)
    for (let row = 0; row <= 20; row++) {
      const c = pg.getCell(col, row);
      if (isRealCell(c)) out.push(`${col},${row}:${c.id >>> 0}`);
    }
  return out;
}

/**
 * Loose parts in columns 3 to 8 of an emptied field, all free to fall at once: (a) column 3: a single part,
 * a gap, an upright pair and a single part under it; (b) columns 5 and 6: a flat pair on a part that falls to
 * the floor and a part that falls one row only; (c) columns 7 and 8: a single part on the right half of a
 * flat pair. Plays until everything rests (the next capsule is kept away) and returns the frame each part
 * landed in, the y of every part on every frame, and the grid at the end.
 */
function fallScene(fixes: string) {
  const g = newGame({ fixes, level: 10 });
  intoPlay(g);
  const { app } = g;
  const pg = g.game.pg[0];
  for (let col = 2; col <= 9; col++) emptyColumn(pg, col);
  pg.capsule.active = 0;
  const parts: Record<string, StaticCapsule> = {};
  // (a)
  parts.a9 = putPart(app, pg, 3, 9, ID_RED);
  [parts.a12, parts.a11] = putPair(app, pg, 3, 12, ID_BOTTOM, ID_BLUE, ID_YELLOW);
  parts.a13 = putPart(app, pg, 3, 13, ID_YELLOW);
  // (b): the pair can only come one row down, where the part on the left (falling to the floor) still is
  [parts.bL, parts.bR] = putPair(app, pg, 5, 8, ID_LEFT, ID_BLUE, ID_RED);
  parts.b5 = putPart(app, pg, 5, 9, ID_YELLOW);
  parts.b6 = putPart(app, pg, 6, 9, ID_RED);
  for (let row = 11; row <= 20; row++) putPart(app, pg, 6, row, row % 2 ? ID_BLUE : ID_YELLOW);
  // (c)
  [parts.cL, parts.cR] = putPair(app, pg, 7, 14, ID_LEFT, ID_RED, ID_YELLOW);
  parts.c8 = putPart(app, pg, 8, 13, ID_BLUE);
  const start = gridOf(pg).length;
  const landed: Record<string, number> = {};
  const ys: Record<string, number[]> = {};
  const rows = Object.fromEntries(Object.entries(parts).map(([k, p]) => [k, p.row]));
  for (let f = 1; f <= 120; f++) {
    pg.settle = 0;
    app.frame();
    for (const [k, p] of Object.entries(parts)) {
      (ys[k] ??= []).push(p.y);
      // the last landing (without the correction a part can first fall into a gap, then on)
      if (p.row !== rows[k]) landed[k] = f;
      rows[k] = p.row;
    }
  }
  return { landed, ys, parts, grid: gridOf(pg), start };
}

it('fallTogether: parts on each other fall together, in step, and each lands in the row it lands in without the correction', () => {
  for (const smooth of [true, false]) {
    const before = fallScene(smooth ? 'smoothFall' : 'none');
    const after = fallScene(smooth ? 'smoothFall,fallTogether' : 'fallTogether');
    // the same rows at the end, and no part lost
    expect(after.grid).toEqual(before.grid);
    expect(after.grid.length).toBe(after.start);
    const { parts, landed, ys } = after;
    expect([parts.a13.row, parts.a12.row, parts.a11.row, parts.a9.row]).toEqual([20, 19, 18, 17]);
    expect([parts.bL.row, parts.bR.row, parts.b5.row, parts.b6.row]).toEqual([9, 9, 20, 10]);
    expect([parts.cL.row, parts.cR.row, parts.c8.row]).toEqual([20, 20, 19]);
    // (a) the pair falls with the part under it (the same 7 rows): same frames, 24 pixels apart all the way
    expect(landed.a12).toBe(landed.a13);
    for (let f = 0; f < landed.a13; f++) expect(ys.a12[f]).toBe(ys.a13[f] - 24);
    // the part above the gap falls one row more, so it lands after them; without the correction each part
    // waits for the one under it
    expect(landed.a9).toBeGreaterThan(landed.a12);
    expect(landed.a9 - landed.a13).toBeLessThanOrEqual(3);
    expect(before.landed.a12).toBeGreaterThan(before.landed.a13 + 10);
    expect(before.landed.a9).toBeGreaterThan(before.landed.a12 + 10);
    // (c) the part on the right half falls with the flat pair, though the pair's own column is to its left
    expect(landed.c8).toBe(landed.cL);
    for (let f = 0; f < landed.cL; f++) expect(ys.c8[f]).toBe(ys.cL[f] - 24);
    // (b) the flat pair comes down one row with the part under its right half and rests on it there; it takes
    // its cells once the part on the left, falling to the floor, has left the one it rests in
    expect(landed.b6).toBeLessThan(landed.b5);
    const at = landed.b6 - 1;
    expect(ys.bL[at]).toBe(24 * (9 - 2));
    expect(ys.bL[landed.b5 - 2]).toBe(24 * (9 - 2));
    expect(landed.bL).toBe(landed.b5);
  }
});

it('fallTogether: in game-play-a the blue part falls on the red one and both land in frame 877 (without: 877 and 893)', () => {
  for (const fixes of ['smoothFall', 'smoothFall,fallTogether']) {
    const s = playRecording('game-play-a', fixes, 870);
    const pg = (s.app.state as unknown as TheGame).pg[0];
    const red = pg.getCell(3, 14) as StaticCapsule;
    const blue = pg.getCell(3, 13) as StaticCapsule;
    expect([(red.id & ID_COLOUR) >>> 0, (blue.id & ID_COLOUR) >>> 0]).toEqual([ID_RED, ID_BLUE]);
    // both are falling at 870 with the correction; without it the blue one waits at its place
    if (fixes === 'smoothFall') expect(blue.y).toBe(24 * (13 - 2));
    else expect(blue.y).toBe(red.y - 24);
    while (s.frame < 877) s.step();
    expect(red.row).toBe(20);
    expect(blue.row).toBe(fixes === 'smoothFall' ? 13 : 19);
    while (s.frame < 893) s.step();
    expect(blue.row).toBe(19);
  }
});

it('fallTogether: the next capsule still comes on the 4th frame after the last landing', () => {
  for (const fixes of ['smoothFall', 'smoothFall,fallTogether', 'fallTogether']) {
    const g = newGame({ fixes });
    intoPlay(g);
    const pg = g.game.pg[0];
    emptyColumn(pg, 6);
    pg.capsule.active = 0;
    const low = putPart(g.app, pg, 6, 14, ID_RED);
    const high = putPart(g.app, pg, 6, 13, ID_BLUE);
    pg.needSpawn = 1;
    pg.settle = 0;
    let last = 0;
    let spawn = 0;
    for (let f = 1; f < 200 && spawn === 0; f++) {
      g.app.frame();
      if (low.row === 20 && high.row === 19 && last === 0) last = f;
      if (pg.capsule.active === 1) spawn = f;
    }
    expect(spawn - last).toBe(3);
  }
});

it('fallTogether: a lower half popped while it falls lets go of its upper half, which then falls on its own (B16)', () => {
  for (const fixes of ['smoothFall', 'smoothFall,fallTogether']) {
    const g = newGame({ fixes });
    intoPlay(g);
    const pg = g.game.pg[0];
    emptyColumn(pg, 6);
    pg.capsule.active = 0;
    const [bottom, top] = putPair(g.app, pg, 6, 12, ID_BOTTOM, ID_RED, ID_BLUE);
    // 30 pixels into its fall: a row and a quarter under its cell, which it keeps until it lands (B9)
    while (bottom.y < 24 * (12 - 2) + 30) g.app.frame();
    expect(bottom.row).toBe(12);
    bottom.pop();
    if (fixes === 'smoothFall') {
      // the original's look-up by pixel position finds the lower half's own cell: the upper half keeps its link
      expect(top.master).toBe(bottom);
    } else {
      expect(top.master).toBeNull();
      expect(top.id & ID_SINGLE).toBe(ID_SINGLE);
      for (let f = 0; f < 120; f++) g.app.frame();
      expect([top.row, pg.getCell(6, 20)]).toEqual([20, top]);
    }
  }
});

// ------------------------------------------------------------------------------ D 3: specialsEnd (decided)

it('specialsEnd: a landed Flasher is over when its pop animation ends (game-flasher-a): never invisible and still running', () => {
  for (const fixes of ['none', 'specialsEnd']) {
    const rec = loadRecording('game-flasher-a')!;
    const s = startSession(loadScript('game-flasher-a'), { fixes: fixesFrom(fixes) }, {}, rec.reseeds);
    const heard = listenToSounds(s.app);
    let unseen = 0;
    let dropTwice = 0;
    let lastDrop = -9;
    let before = 0;
    while (s.step()) {
      const game = s.app.state as unknown as TheGame | null;
      if (!game || !game.pg) continue;
      const cap = game.pg[0].capsule;
      if ((cap.type === CAPSULE_BOMBER || cap.type === CAPSULE_FLASHER) && cap.active === 1 && cap.visible === 0) unseen += 1;
      // drop.wav started in two frames in a row: the capsule landed again
      if (heard.slice(before).includes(SND.DROP)) {
        if (lastDrop === s.frame - 1) dropTwice += 1;
        lastDrop = s.frame;
      }
      before = heard.length;
    }
    if (fixes === 'none') {
      // 14 times, mostly for 5 frames (frames 1006 to 1010 the first time)
      expect(unseen).toBe(78);
      expect(dropTwice).toBe(50);
    } else {
      expect(unseen).toBe(0);
      expect(dropTwice).toBe(0);
    }
  }
});

it('specialsEnd: a Flasher that is over does not act when a loose part lands; while its animation plays it does, as in the original', () => {
  for (const fixes of ['none', 'specialsEnd']) {
    for (const active of [1, 0]) {
      const g = newGame({ fixes });
      intoPlay(g);
      const pg = g.game.pg[0];
      emptyColumn(pg, 6);
      emptyColumn(pg, 9);
      const under = putPart(g.app, pg, 6, 20);
      const other = putPart(g.app, pg, 9, 20);
      // the Flasher on the part in (6, 20), its pop animation playing (active) or ended (inactive with the correction)
      const cap = pg.capsule;
      cap.type = CAPSULE_FLASHER;
      cap.x = 144;
      cap.y = 24 * (19 - 2);
      cap.active = active;
      pg.onCapsuleLanded();
      const popped = under.anim === 1 && other.anim === 1;
      expect(popped).toBe(fixes === 'none' || active === 1);
    }
  }
});

it('specialsEnd: the bomb of a Bomber that is over goes on falling and is drawn until it lands', () => {
  const g = newGame({ fixes: 'specialsEnd' });
  intoPlay(g);
  const { app, game } = g;
  const pg = game.pg[0];
  // a Bomber as the next capsule (what cheat key 5 does)
  pg.capsule.active = 0;
  pg.pendingSpecial = CAPSULE_BOMBER;
  pg.needSpawn = 1;
  pg.settle = 3;
  emptyColumn(pg, 7);
  app.frame();
  const cap = pg.capsule;
  expect(cap.type).toBe(CAPSULE_BOMBER);
  // drop a bomb at once, then fall fast
  app.keyboard.device[DIK.SPACE] = 0x80;
  app.frame();
  app.keyboard.device[DIK.SPACE] = 0;
  expect(cap.bomb.active).toBe(1);
  app.keyboard.device[DIK.DOWN] = 0x80;
  for (let f = 0; f < 200 && cap.anim !== 1; f++) app.frame();
  app.keyboard.device[DIK.DOWN] = 0;
  expect(cap.anim).toBe(1);
  // the next capsule is held back (as when things are still popping or falling)
  let drawn = 0;
  const draw = cap.bomb.draw.bind(cap.bomb);
  cap.bomb.draw = (surface, flags) => {
    if (cap.active === 0 && cap.bomb.active === 1) drawn += 1;
    draw(surface, flags);
  };
  for (let f = 0; f < 30 && cap.active === 1; f++) {
    pg.needSpawn = 0;
    app.frame();
  }
  expect(cap.active).toBe(0);
  expect(cap.bomb.active).toBe(1);
  const y = cap.bomb.y;
  pg.needSpawn = 0;
  app.frame();
  expect(cap.bomb.y).toBeGreaterThan(y);
  expect(drawn).toBeGreaterThan(0);
});

// ------------------------------------------------------------------------------- D 5: speedLimit (decided)

it('speedLimit: level 1 has the limit of levels 2 and 3; the limits of all levels', () => {
  const original = [9, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8, 9, 9, 9, 9, 9, 9, 9];
  const corrected = [3, ...original.slice(1)];
  for (const fixes of ['none', 'speedLimit']) {
    const { game } = newGame({ fixes });
    const limits: number[] = [];
    for (let level = 1; level <= 25; level++) {
      game.setupLevel(level, level);
      limits.push(game.pg[0].maxLevel);
    }
    expect(limits).toEqual(fixes === 'none' ? original : corrected);
  }
});

it('speedLimit: at the top speed no speed-up sound, no tick; the countdown rests at 0.00 and bugs give no seconds back', () => {
  for (const fixes of ['none', 'speedLimit']) {
    const g = newGame({ fixes, level: 2 });
    intoPlay(g);
    const { app, game } = g;
    const pg = game.pg[0];
    const heard = listenToSounds(app);
    const tick = app.sound[SND.TICK];
    // one speed-up before the top (speed 2 of 3), in half a second
    pg.setSpeedLevel(2);
    pg.speedTimer = 0.5;
    frames(g, 40);
    expect(pg.speedLevel).toBe(3);
    expect(heard.filter((w) => w === SND.SPEEDUP).length).toBe(1);
    if (fixes === 'none') {
      expect(pg.speedTimer).toBeGreaterThan(80);
      // the next countdown at the top speed: the tick in its last ten seconds, the sound when it runs out
      pg.speedTimer = 9.0;
      frames(g, 2);
      expect(tick.isPlaying(0)).toBe(1);
      pg.speedTimer = 0.1;
      frames(g, 20);
      expect(heard.filter((w) => w === SND.SPEEDUP).length).toBe(2);
      expect(pg.speedTimer).toBeGreaterThan(80);
    } else {
      expect(pg.speedTimer).toBe(0);
      frames(g, 120);
      expect(pg.speedTimer).toBe(0);
      expect(tick.isPlaying(0)).toBe(0);
      expect(heard.filter((w) => w === SND.SPEEDUP).length).toBe(1);
      // a bug killed: nothing to count down to, so no seconds
      const bug = pg.grid.find((c): c is Bug => c instanceof Bug && c.anim === 0)!;
      bug.kill();
      expect(pg.speedTimer).toBe(0);
    }
    expect(pg.speedLevel).toBe(3);
  }
});

/** The rows `y0` to `y1` (exclusive) of the game's picture between x0 and x1 are the same in `a` and `b`. */
function sameRows(a: Surface, b: Surface, x0: number, x1: number, y0: number, y1: number): boolean {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (a.pixels[y * a.width + x] !== b.pixels[y * b.width + x]) return false;
  return true;
}

it('speedLimit: at the top speed the countdown is not shown, nor NEXT SPEED and SECONDS (one player; English, and French where the words are wider)', () => {
  for (const fixes of ['none', 'speedLimit']) {
    for (const language of [0, 4]) {
      const g = newGame({ fixes, level: 2 });
      const { app, game } = g;
      if (language !== 0) {
        app.language.setLanguage(language);
        game.setupLevel(2, 2);
      }
      intoPlay(g);
      const pg = game.pg[0];
      pg.setSpeedLevel(2);
      game.drawSpeed();
      pg.speedTimer = 0.5;
      frames(g, 40);
      expect(pg.speedLevel).toBe(3);
      // the box as the background has it, before its words: its frame alone
      const clean = new Surface(800, 600);
      app.drawFrame(clean, 590, 380, 170, 200, game.frameColour);
      // NEXT SPEED (y 476), the countdown (500) and SECONDS (524): nothing left of them with the correction
      expect(sameRows(game.buffer, clean, 590, 760, 470, 545)).toBe(fixes === 'speedLimit');
      // SPEED (y 404) and its value (430) are still there
      expect(sameRows(game.buffer, clean, 590, 760, 404, 418)).toBe(false);
      expect(sameRows(game.buffer, clean, 590, 760, 430, 445)).toBe(false);
    }
  }
});

it('speedLimit: two players: a field at its top speed shows no TIME line (the countdown and its label); the other one counts on', () => {
  for (const fixes of ['none', 'speedLimit']) {
    const g = newGame({ fixes, players: 2, level: 3 });
    intoPlay(g);
    const { game } = g;
    game.pg[0].setSpeedLevel(3);
    game.drawSpeed();
    frames(g, 2);
    // the right field's panel (x 425 to 626) and the left one's (x 25 to 226), on the TIME line (y 70 to 84)
    const blank = (x0: number) => {
      for (let y = 70; y < 84; y++) for (let x = x0; x < x0 + 201; x++) if (game.buffer.pixels[y * 800 + x] !== 0x101010) return false;
      return true;
    };
    expect([blank(425), blank(25)]).toEqual([fixes === 'speedLimit', false]);
  }
});

it('speedLimit: at level 1 the speed stops at 3 (game-speed-a raises it with cheat key 4 to 9 in the original)', () => {
  const off = playRecording('game-speed-a', 'none', 99999);
  const on = playRecording('game-speed-a', 'speedLimit', 99999);
  const speed = (s: Session) => (s.app.state as unknown as TheGame | null)?.pg?.[0].speedLevel;
  // the game is left at the end of the script; its field keeps its last speed
  expect(speed(off)).toBe(9);
  expect(speed(on)).toBe(3);
});

// -------------------------------------------------------------------------------- D 6: tickStops (decided)

it('tickStops: the countdown tick stops under the pause menu and LEVEL COMPLETE, and comes back with play (game-pause-tick)', () => {
  // the recording: the tick from frame 2462, pause from 2643 to 2813, LEVEL COMPLETE (cheat key) at 2949
  for (const fixes of ['none', 'tickStops']) {
    const rec = loadRecording('game-pause-tick')!;
    const s = startSession(loadScript('game-pause-tick'), { fixes: fixesFrom(fixes) }, {}, rec.reseeds);
    const at = new Map<number, number>();
    while (s.step() && s.frame <= 3000) at.set(s.frame, s.app.sound[SND.TICK].isPlaying(0));
    const on = fixes === 'none' ? 1 : 0;
    expect(at.get(2500)).toBe(1);
    expect(at.get(2700)).toBe(on); // paused
    expect(at.get(2820)).toBe(1); // playing again, the countdown still under ten seconds
    expect(at.get(2990)).toBe(on); // LEVEL COMPLETE
  }
});

it('tickStops: with two players both ticks stop while the game is paused, and start again', () => {
  for (const fixes of ['none', 'tickStops']) {
    const g = newGame({ fixes, players: 2, level: 3 });
    intoPlay(g);
    const { app, game } = g;
    const tick = app.sound[SND.TICK];
    game.pg[0].speedTimer = 9;
    game.pg[1].speedTimer = 8;
    frames(g, 2);
    expect([tick.isPlaying(0), tick.isPlaying(1)]).toEqual([1, 1]);
    game.setPaused(1);
    frames(g, 30);
    expect(game.pg[0].state).toBe(PG_PAUSED);
    const on = fixes === 'none' ? 1 : 0;
    expect([tick.isPlaying(0), tick.isPlaying(1)]).toEqual([on, on]);
    game.setPaused(0);
    frames(g, 2);
    expect([tick.isPlaying(0), tick.isPlaying(1)]).toEqual([1, 1]);
  }
});

it('tickStops: GAME OVER silences the tick too', () => {
  for (const fixes of ['none', 'tickStops']) {
    const on = fixes === 'none' ? 1 : 0;
    // game over: a capsule at rest in the hidden rows
    const h = newGame({ fixes, level: 3 });
    intoPlay(h);
    h.game.pg[0].speedTimer = 9;
    h.game.pg[0].setCell(5, 0, WALL);
    frames(h, 10);
    expect(h.game.dlgOver).not.toBeNull();
    expect(h.app.sound[SND.TICK].isPlaying(0)).toBe(on);
  }
});

it('tickStops: in a time challenge the warning tick of the last ten seconds before the best time stops during pause', () => {
  for (const fixes of ['none', 'tickStops']) {
    const g = newGame({ fixes, mode: 1 });
    intoPlay(g);
    const { app, game } = g;
    // a best time of 20 seconds for level 1, the clock at 15 seconds
    app.settings.setU32(app.settings.timeOffset(1, 0), 20000);
    game.timeMs = 15000;
    frames(g, 2);
    const tick = app.sound[SND.TICK];
    expect(tick.isPlaying(0)).toBe(1);
    game.setPaused(1);
    frames(g, 10);
    expect(tick.isPlaying(0)).toBe(fixes === 'none' ? 1 : 0);
    game.setPaused(0);
    frames(g, 2);
    expect(tick.isPlaying(0)).toBe(1);
  }
});

// ------------------------------------------------------------------------------ D 7: exactClock (decided)

it('exactClock: a minute of play in a time challenge shows a minute (the original: 57.60 seconds); the cap of one hour stays', () => {
  for (const fixes of ['none', 'exactClock']) {
    const g = newGame({ fixes, mode: 1 });
    intoPlay(g);
    const { game } = g;
    const pg = game.pg[0];
    // the field stays in play without anything moving: no capsule, nothing to bring
    pg.capsule.active = 0;
    pg.needSpawn = 0;
    const start = game.timeMs;
    frames(g, 3600);
    expect(pg.state).toBe(PG_PLAYING);
    expect(game.timeMs - start).toBe(fixes === 'none' ? 57600 : 60000);
    game.timeMs = 3599990;
    frames(g, 2);
    expect(game.timeMs).toBe(3600000);
  }
});

// ------------------------------------------------------- frames of any length, as the original on a faster screen

// The page gives the game 1/60 s per frame on every screen (src/platform/shell.ts); the original measured each
// frame, so on a faster screen its timings changed. tools/dev/motion.ts compares the two.
it('the original on a 165 Hz screen: a held key moves the capsule on every frame, 2 pixels at a time, and it reaches the wall sooner (78 frames, 473 ms)', () => {
  const g = slideGame('legacy');
  const cap = g.game.pg[0].capsule;
  const ticks = 6000 / 165; // the tests' clock: 6000 ticks a second
  g.app.keyboard.device[DIK.LEFT] = 0x80;
  const xs: number[] = [];
  while (cap.x !== 24 && xs.length < 200) {
    g.app.frame(ticks);
    xs.push(Math.trunc(cap.x));
  }
  expect(xs.length).toBe(78);
  const steps = xs.map((x, i) => (i ? xs[i - 1] : 168) - x);
  // 320 pixels a second is 1.94 a frame; the end of each column's slide snaps back to the column (0 to 1 pixel)
  expect(Math.max(...steps)).toBe(2);
  expect(steps.filter((d) => d === 0).length).toBeLessThanOrEqual(6);
  // at sixty frames a second: 5.33 pixels a frame, the wall after 30 frames (500 ms)
  const g60 = slideGame('legacy');
  g60.app.keyboard.device[DIK.LEFT] = 0x80;
  let n = 0;
  while (g60.game.pg[0].capsule.x !== 24 && n < 100) {
    g60.app.frame();
    n++;
  }
  expect(n).toBe(30);
});

// ------------------------------------------------------------------------------ D 9: slideRepeat (tried by Erwin: off in both modes)

/** A game in play whose falling capsule stands upright in column 7, near the top, nothing under it for rows. */
function slideGame(fixes: string, ticksPerFrame = 100): Game {
  const s = startSession(
    { name: 'fixes-play', seed: 5, steps: [], enterGame: { frame: 443, players: 1, mode: 0, startLevel: 1 } },
    { fixes: fixesFrom(fixes), ticksPerFrame },
  );
  const g: Game = { s, app: s.app, game: s.app.state as unknown as TheGame };
  intoPlay(g);
  const cap = g.game.pg[0].capsule;
  cap.o = 0;
  cap.y = 0;
  cap.updateSrcRects();
  cap.computeLandingY();
  return g;
}

/**
 * LEFT held in the frames for which `held(f)` is true (f = 1, 2, ...): the frames in which the capsule arrived
 * in a column (its slide ended there), with the column.
 */
function slide(g: Game, frames: number, held: (f: number) => boolean): [number, number][] {
  const cap = g.game.pg[0].capsule;
  const out: [number, number][] = [];
  let last = cap.x;
  for (let f = 1; f <= frames; f++) {
    g.app.keyboard.device[DIK.LEFT] = held(f) ? 0x80 : 0;
    g.app.frame();
    if (cap.x % 24 === 0 && cap.x !== last) out.push([f, cap.x / 24]);
    last = cap.x;
  }
  g.app.keyboard.device[DIK.LEFT] = 0;
  return out;
}

it('slideRepeat: a press of up to 0.2 s (12 frames) moves the capsule one column; the original: two from 6 frames on', () => {
  for (let n = 1; n <= 18; n++) {
    const off = slide(slideGame('none'), 40, (f) => f <= n).length;
    const on = slide(slideGame('slideRepeat'), 40, (f) => f <= n).length;
    // the original starts a slide on every frame the key is held and the capsule is not sliding (5 frames each)
    expect(off).toBe(1 + Math.floor((n - 1) / 5));
    // corrected: one column, and a second one only for a key still held 0.2 s after its press (frame 13)
    expect(on).toBe(n <= 12 ? 1 : 2 + Math.floor((n - 13) / 5));
  }
});

it('slideRepeat: a held key slides on after 0.2 s at the original speed, 12 columns a second; a slide to the wall ends 7 frames later', () => {
  const off = slide(slideGame('none'), 60, () => true);
  const on = slide(slideGame('slideRepeat'), 60, () => true);
  expect(off).toEqual([[5, 6], [10, 5], [15, 4], [20, 3], [25, 2], [30, 1]]);
  expect(on).toEqual([[5, 6], [17, 5], [22, 4], [27, 3], [32, 2], [37, 1]]);
});

it('slideRepeat: the delay is time, not frames: the same at 30 and 120 frames a second', () => {
  // 30 frames a second: a slide takes 3 frames; 0.2 s is 6 frames
  expect(slide(slideGame('slideRepeat', 200), 20, (f) => f <= 6).length).toBe(1);
  expect(slide(slideGame('slideRepeat', 200), 30, () => true).slice(0, 3)).toEqual([[3, 6], [9, 5], [12, 4]]);
  expect(slide(slideGame('none', 200), 20, (f) => f <= 6).length).toBe(2);
  // 120 frames a second: a slide takes 10 frames; 0.2 s is 24 frames
  expect(slide(slideGame('slideRepeat', 50), 60, (f) => f <= 24).length).toBe(1);
  expect(slide(slideGame('slideRepeat', 50), 60, () => true).slice(0, 2)).toEqual([[10, 6], [34, 5]]);
});

it('slideRepeat: a second press during a slide moves the capsule a second column (the original loses it when it is let go before the slide ends)', () => {
  const twice = (f: number) => f <= 2 || f === 4;
  expect(slide(slideGame('none'), 30, twice).length).toBe(1);
  expect(slide(slideGame('slideRepeat'), 30, twice)).toEqual([[5, 6], [10, 5]]);
});

it('slideRepeat: a key let go and pressed again while the next capsule is awaited moves it at once; held on, it slides on after its delay', () => {
  for (const again of [true, false]) {
    const g = slideGame('slideRepeat');
    const { app } = g;
    const pg = g.game.pg[0];
    const cap = pg.capsule;
    // LEFT pressed 0.1 s before the capsule lands (it moves one column in 5 frames), held on
    app.keyboard.device[DIK.LEFT] = 0x80;
    for (let i = 0; i < 5; i++) app.frame();
    expect(cap.x).toBe(144);
    cap.y = cap.landY - 0.5;
    app.frame();
    expect(cap.active).toBe(0);
    // the next capsule comes on the 4th frame; meanwhile LEFT is let go for a frame and pressed again
    pg.settle = 0;
    let f = 0;
    while (cap.active === 0) {
      f += 1;
      app.keyboard.device[DIK.LEFT] = again && f === 1 ? 0 : 0x80;
      app.frame();
    }
    // pressed again: it slides from its first frame; held on (0.1 s so far), it waits for the rest of the delay
    expect(cap.moveDir).toBe(again ? 1 : 0);
    app.keyboard.device[DIK.LEFT] = 0;
  }
});

// ----------------------------------------------------------------------------- D 8: rotationKeys (decided)

it('rotationKeys: a rotation key held across a landing, let go and pressed again before the next capsule turns it at once; held all along it does not', () => {
  for (const fixes of ['none', 'rotationKeys']) {
    for (const again of [true, false]) {
      const g = slideGame(fixes);
      const { app } = g;
      const pg = g.game.pg[0];
      const cap = pg.capsule;
      // the clockwise key turns the capsule, and is held while it lands
      app.keyboard.device[DIK.SPACE] = 0x80;
      app.frame();
      expect(cap.o).toBe(1);
      cap.y = cap.landY - 0.5;
      app.frame();
      expect(cap.active).toBe(0);
      // the next capsule comes on the 4th frame; meanwhile the key is let go for a frame and pressed again
      pg.settle = 0;
      let turns = 0;
      const rotate = cap.rotate.bind(cap);
      cap.rotate = (cw: number) => {
        turns += 1;
        rotate(cw);
      };
      let f = 0;
      while (cap.active === 0) {
        f += 1;
        app.keyboard.device[DIK.SPACE] = again && f === 1 ? 0 : 0x80;
        app.frame();
      }
      // the next capsule's first frame
      expect(turns).toBe(fixes === 'rotationKeys' && again ? 1 : 0);
      // a key held all along does nothing until it is let go, with or without the correction
      app.keyboard.device[DIK.SPACE] = 0;
      app.frame();
      app.keyboard.device[DIK.SPACE] = 0x80;
      app.frame();
      expect(turns).toBe(fixes === 'rotationKeys' && again ? 2 : 1);
      app.keyboard.device[DIK.SPACE] = 0;
    }
  }
});

// ------------------------------------------------------------------------- D 10: particlesCentred (decided)

it('particlesCentred: with one player the particles of a pop leave from the middle of the part', () => {
  for (const fixes of ['none', 'particlesCentred']) {
    const g = newGame({ fixes });
    intoPlay(g);
    const pg = g.game.pg[0];
    emptyColumn(pg, 6);
    const part = putPart(g.app, pg, 6, 20);
    const at: number[] = [];
    const burst = g.app.burst.bind(g.app);
    g.app.burst = (x, y, r, n) => {
      at.push(x, y);
      burst(x, y, r, n);
    };
    part.pop();
    // the part is drawn at x 232 + 144 .. 232 + 167: its middle is 388
    expect(at).toEqual([fixes === 'none' ? 384 : 388, 432 + 12]);
  }
});

it('particlesCentred: the particles of a bomb leave from its middle (game-bomber-a 1622), with one player and with two', () => {
  for (const fixes of ['none', 'particlesCentred']) {
    // one player: the bomb hits a bug at frame 1622; it is drawn at x 232 + 245 .. 232 + 258, its middle is 484
    const s = playRecording('game-bomber-a', fixes, 1621);
    const at: number[] = [];
    const burst = s.app.burst.bind(s.app);
    s.app.burst = (x, y, r, n) => {
      at.push(x, y);
      burst(x, y, r, n);
    };
    s.step();
    expect(at.slice(0, 2)).toEqual([fixes === 'none' ? 485 : 484, 300]);
    // two players: a bomb at x 245 of each field (the right one at 414, the left one at 50), and a part
    const g = newGame({ fixes, players: 2, level: 3 });
    intoPlay(g);
    const xs: number[] = [];
    g.app.burst = (x) => void xs.push(x);
    for (const pg of g.game.pg) {
      pg.capsule.bomb.x = 245;
      pg.capsule.bomb.y = 100;
      pg.spawnPuff(pg.capsule.bomb);
      pg.spawnPuff(putPart(g.app, pg, 5, 10));
    }
    const off = fixes === 'none' ? 5 : 0;
    expect(xs).toEqual([414 + 252 + off, 414 + 120 + 12, 50 + 252 + off, 50 + 120 + 12]);
  }
});

// -------------------------------------------------------------------------- D 14: bothFieldsReady (decided)

it('bothFieldsReady: play starts when both fields have shown all their bugs (game-2p-d: levels 8 and 1, Enter at once)', () => {
  for (const fixes of ['none', 'bothFieldsReady']) {
    const rec = loadRecording('game-2p-d')!;
    const s = startSession(loadScript('game-2p-d'), { fixes: fixesFrom(fixes) }, {}, rec.reseeds);
    let start = -1;
    let game: TheGame | null = null;
    while (s.step() && start < 0) {
      game = s.app.state as unknown as TheGame;
      if (game.pg && game.pg[0].state === PG_PLAYING) start = s.frame;
    }
    const left = game!.pg[1];
    const bugs = left.grid.filter((c) => c instanceof Bug);
    const hidden = bugs.filter((b) => (b as Bug).visible === 0).length;
    const counted = left.blueCount + left.redCount + left.yellowCount;
    expect(bugs.length).toBe(56);
    if (fixes === 'none') {
      expect(start).toBe(524);
      expect(hidden).toBe(48);
      expect(counted).toBe(8);
    } else {
      expect(start).toBe(573);
      expect(hidden).toBe(0);
      expect(counted).toBe(56);
    }
  }
});

// ------------------------------------------------------------------------------ D 15: drawnRounds (decided)

it('drawnRounds: both fields topped out within a frame (game-2p-tie, game-2p-tie-b) is a draw, and the round is played again', () => {
  // the original: the right player wins game-2p-tie, the left one game-2p-tie-b (the order of the code decides)
  for (const [name, winner] of [['game-2p-tie', 'right'], ['game-2p-tie-b', 'left']] as const) {
    for (const fixes of ['none', 'drawnRounds']) {
      const rec = loadRecording(name)!;
      const s = startSession(loadScript(name), { fixes: fixesFrom(fixes) }, {}, rec.reseeds);
      let panel = -1;
      let wins = '';
      let drawn = false;
      while (s.step()) {
        const game = s.app.state as unknown as TheGame;
        if (panel < 0 && game.pg && (game.dlgDone || game.dlgOver)) {
          panel = s.frame;
          wins = `${game.winsP1}:${game.winsP2}`;
          drawn = game.roundDrawn && !!game.dlgDone;
        }
      }
      const game = s.app.state as unknown as TheGame;
      if (fixes === 'none') {
        expect(panel).toBe(1114);
        expect(wins).toBe(winner === 'right' ? '0:1' : '1:0');
      } else {
        // the left field (game-2p-tie) ended a frame before the right one; game-2p-tie-b: the same frame
        expect(panel).toBe(name === 'game-2p-tie' ? 1115 : 1114);
        expect(wins).toBe('0:0');
        expect(drawn).toBe(true);
        // Enter (or Esc) on the panel: the same round again, at the same levels, GET READY
        expect(game.getId()).toBe(STATE_GAME);
        expect(game.dlgReady).not.toBeNull();
        expect([game.level, game.level2, game.winsP1, game.winsP2, game.roundDrawn]).toEqual([1, 1, 0, 0, false]);
      }
    }
  }
});

/**
 * Two players in play; `ends` says which field ends how and when (frames from now): the field's bugs are gone
 * ('clear') or it is full ('full'). Returns the frame (from now) of the panel and the rounds won (left:right).
 */
function endRound(ends: [field: number, how: 'clear' | 'full', at: number][], pause?: [at: number, frames: number]): [number, string, boolean] {
  const g = newGame({ fixes: 'drawnRounds', players: 2, level: 3 });
  intoPlay(g);
  const { app, game } = g;
  for (let f = 1; f < 200; f++) {
    for (const [i, how, at] of ends) {
      if (at !== f) continue;
      const pg = game.pg[i];
      if (how === 'clear') {
        pg.blueCount = 0;
        pg.redCount = 0;
        pg.yellowCount = 0;
      } else pg.setCell(3, 0, WALL);
    }
    if (pause && pause[0] === f) {
      game.setPaused(1);
      frames(g, pause[1]);
      game.setPaused(0);
    }
    app.frame();
    if (game.dlgDone || game.dlgOver) return [f, `${game.winsP1}:${game.winsP2}`, game.roundDrawn];
  }
  return [-1, '', false];
}

it('drawnRounds: a field without bugs claims the round, a full field gives it away; within six frames the claims are compared', () => {
  // field 0 is the right field (player 2), field 1 the left one (player 1)
  // the left field clears, the right one is full three frames later: both claims say player 1
  expect(endRound([[1, 'clear', 10], [0, 'full', 13]])).toEqual([13, '1:0', false]);
  // both clear, the second one six frames after the first: a draw
  expect(endRound([[0, 'clear', 10], [1, 'clear', 16]])).toEqual([16, '0:0', true]);
  // seven frames after: too late; the first end decides, six frames after it
  expect(endRound([[0, 'clear', 10], [1, 'clear', 17]])).toEqual([16, '0:1', false]);
  // both full in the same frame: a draw
  expect(endRound([[0, 'full', 10], [1, 'full', 10]])).toEqual([10, '0:0', true]);
  // one field alone: decided six frames later, as the original would decide it
  expect(endRound([[0, 'full', 10]])).toEqual([16, '1:0', false]);
  // frames of a pause do not count: two frames, the pause, four more frames
  expect(endRound([[1, 'clear', 10], [0, 'clear', 16]], [12, 30])).toEqual([16, '0:0', true]);
});

it('drawnRounds: the word for a draw in the seven languages, in the order of the language files, in letters of the font', () => {
  const words = [0, 1, 2, 3, 4, 5, 6].map((n) => reloadedText('DRAW', n));
  expect(words).toEqual(['DRAW', 'TASAPELI', 'OAVGJORT', 'UNENTSCHIEDEN', 'ÉGALITÉ', 'EMPATE', 'PAREGGIO']);
  const g = newGame();
  for (const w of words) {
    expect(w).toMatch(/^[A-ZÀ-Ý ]+$/);
    for (const ch of w.replace(/ /g, '')) expect(g.app.font.textWidth(ch)).toBeGreaterThan(0);
  }
});

// ------------------------------------------------------------------------- D 2: slideLanding (proposed)

it('slideLanding: a capsule whose slide is pushed back lands where it is (game-teaser-a 4466, game-2p-mash 1479)', () => {
  // game-teaser-a: a Bomber slid left into column 8, pushed back after 16 pixels; the original keeps the
  // landing height of column 8 (y 360) and pops it there in mid-air, the column under it being free to 432
  for (const fixes of ['none', 'slideLanding']) {
    const s = playRecording('game-teaser-a', fixes, 4466);
    const cap = (s.app.state as unknown as TheGame).pg[0].capsule;
    expect(cap.type).toBe(CAPSULE_BOMBER);
    if (fixes === 'none') expect([cap.anim, cap.y, cap.landY]).toEqual([1, 360, 360]);
    else {
      // still on its way down (dropping a bomb: animation 2), to land at 432
      expect(cap.anim).not.toBe(1);
      expect(cap.y).toBeGreaterThan(360);
      expect(cap.landY).toBe(432);
    }
  }
  // game-2p-mash, right field: a capsule turned and slid left, pushed back after 21 pixels; the original keeps
  // the landing height of the columns to the left (240) and lets it sink into the part at (7, 11) until a
  // later slide works the height out again (frame 1490); here it rests on that part at once
  for (const fixes of ['none', 'slideLanding']) {
    const s = playRecording('game-2p-mash', fixes, 1479);
    const cap = (s.app.state as unknown as TheGame).pg[0].capsule;
    if (fixes === 'none') {
      expect([cap.active, cap.landY]).toEqual([1, 240]);
      while (s.frame < 1489) s.step();
      expect(cap.y).toBe(223);
    } else expect([cap.active, cap.y]).toEqual([0, 192]);
  }
});

// ------------------------------------------------------------------- D 4: specialKillsScore (proposed)

it('specialKillsScore: a bug killed by a Bomber scores 50 (game-bomber-a 1622; the original: nothing) and the count stays', () => {
  for (const fixes of ['none', 'specialKillsScore']) {
    const s = playRecording('game-bomber-a', fixes, 1621);
    const pg = (s.app.state as unknown as TheGame).pg[0];
    expect(pg.score).toBe(250);
    s.step();
    expect(pg.capsule.type).toBe(CAPSULE_BOMBER);
    expect(pg.score).toBe(fixes === 'none' ? 250 : 300);
    expect(pg.killCounter).toBe(0);
  }
});

// -------------------------------------------------------------------------- D 13: teasingOnce (proposed)

/**
 * Two players: the right field's capsule has killed three bugs (one teasing capsule earned for the left field)
 * and its chain goes on while the left field brings `during` capsules; then the right field's next capsule
 * comes. Returns the types of the left field's next capsules.
 */
function teasing(fixes: string, during: number, leftCombo = 0): number[] {
  const g = newGame({ fixes, players: 2, level: 3 });
  intoPlay(g);
  const { app, game } = g;
  const [right, left] = game.pg;
  const types: number[] = [];
  const bring = () => {
    // the left capsule has landed: the next one comes on the next frame
    left.capsule.active = 0;
    left.needSpawn = 1;
    left.settle = 3;
    left.killCounter = leftCombo;
    app.frame();
    types.push(left.capsule.type);
    leftCombo = 0;
  };
  right.killCounter = 3;
  app.frame();
  for (let i = 0; i < during; i++) bring();
  right.killCounter = 0;
  app.frame();
  for (let i = 0; i < 4; i++) bring();
  return types;
}

it('teasingOnce: a combo of three sends one teasing capsule, however many capsules the other field brings meanwhile', () => {
  // the original: one more for every capsule the left field brings while the right field's combo stands
  expect(teasing('none', 0)).toEqual([CAPSULE_TEASER, CAPSULE_NORMAL, CAPSULE_NORMAL, CAPSULE_NORMAL]);
  expect(teasing('none', 2)).toEqual([CAPSULE_TEASER, CAPSULE_TEASER, CAPSULE_TEASER, CAPSULE_NORMAL, CAPSULE_NORMAL, CAPSULE_NORMAL]);
  expect(teasing('teasingOnce', 0)).toEqual([CAPSULE_TEASER, CAPSULE_NORMAL, CAPSULE_NORMAL, CAPSULE_NORMAL]);
  expect(teasing('teasingOnce', 2)).toEqual([CAPSULE_TEASER, CAPSULE_NORMAL, CAPSULE_NORMAL, CAPSULE_NORMAL, CAPSULE_NORMAL, CAPSULE_NORMAL]);
});

it('teasingOnce: a reward earned while a teasing capsule is due comes after it (the original loses it)', () => {
  const off = teasing('none', 1, 3);
  expect(off).toEqual([CAPSULE_TEASER, CAPSULE_TEASER, CAPSULE_NORMAL, CAPSULE_NORMAL, CAPSULE_NORMAL]);
  const on = teasing('teasingOnce', 1, 3);
  expect(on[0]).toBe(CAPSULE_TEASER);
  expect([CAPSULE_BOMBER, CAPSULE_FLASHER]).toContain(on[1]);
  expect(on.slice(2)).toEqual([CAPSULE_NORMAL, CAPSULE_NORMAL, CAPSULE_NORMAL]);
});

it('teasingOnce: with one player nothing changes (game-play-c, which has a reward)', () => {
  expect(firstDifference('game-play-c', 'teasingOnce')).toBe(-1);
});
