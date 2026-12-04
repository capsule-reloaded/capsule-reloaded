// Bots (src/input/cpu.ts): computer players that play through the pad byte a person's controls give. Their copy of
// the rules gives what the game gives; they clear levels on their own, the harder ones clear more and beat the
// easier ones; the same game and seed give the same presses; a decision is spread over frames and costs little.

import { describe, expect, it } from 'vitest';
import type { MatchSetup } from '../src/game/modern.ts';
import { cpuRules, CpuPlayer, fieldOf, type Difficulty } from '../src/input/cpu.ts';
import { CAPSULE_NORMAL } from '../src/game/play/capsule.ts';
import { modernApp } from '../tools/dev/modern-kit.ts';

/** A one-player game of NORMAL from `level`, played by a bot for `frames`: bugs and levels cleared, its presses. */
function play(difficulty: Difficulty, level: number, seed: number, frames: number) {
  const { app } = modernApp({ seed });
  const setup: MatchSetup = { players: 1, mode: 0, levels: [level], roundsToWin: 3, seed, sameDraw: true };
  app.startMatch(setup);
  const bot = new CpuPlayer(difficulty, seed * 7 + 1, { confirms: true });
  const pads = new Uint8Array(1);
  let killed = 0;
  let before = -1;
  let levels = 0;
  let hash = 0;
  let decisions = 0;
  let decisionMs = 0;
  for (let f = 0; f < frames; f++) {
    pads[0] = bot.next(app, 0);
    if (bot.lastPlanMs) {
      decisions++;
      decisionMs += bot.lastPlanMs;
      bot.lastPlanMs = 0;
    }
    hash = (Math.imul(hash, 31) + pads[0] * 7919 + f) >>> 0;
    app.stepPads(pads);
    const pg = fieldOf(app, 0);
    if (!pg) continue;
    const n = pg.redCount + pg.blueCount + pg.yellowCount;
    if (before > 0 && n === 0) levels++;
    if (before >= 0 && n < before) killed += before - n;
    before = n;
  }
  return { killed, levels, presses: `${hash}`, decisions, decisionMs, mostTries: bot.mostTriesInAFrame };
}

/**
 * Two bots in a seeded round of a two-player game (the same bugs and capsules, one round to win, `level` for both):
 * the winner's side, -1 when the round has not ended after 8 minutes.
 */
function duel(left: Difficulty, right: Difficulty, seed: number, level: number): number {
  const { app, results } = modernApp({ seed });
  // (the intro's end is already among the results)
  const before = results.length;
  app.startMatch({ players: 2, mode: 0, levels: [level, level], roundsToWin: 1, seed, sameDraw: true });
  const bots = [new CpuPlayer(left, seed + 1, { confirms: true }), new CpuPlayer(right, seed + 2, { confirms: true })];
  const pads = new Uint8Array(2);
  for (let f = 0; f < 60 * 60 * 8 && results.length === before; f++) {
    pads[0] = bots[0].next(app, 0);
    pads[1] = bots[1].next(app, 1);
    app.stepPads(pads);
  }
  return results.length > before ? results[results.length - 1].winner : -1;
}

/** Rounds `upper` wins against `lower` out of `n` (sides swapped every round, start levels 4 to 10). */
function ladderStep(upper: Difficulty, lower: Difficulty, n: number): number {
  let won = 0;
  for (let k = 0; k < n; k++) {
    const level = 4 + ((k * 3) % 7);
    const seed = 7000 + upper * 100 + k * 13;
    const w = k % 2 === 0 ? duel(upper, lower, seed, level) : duel(lower, upper, seed, level);
    if (w === (k % 2 === 0 ? 0 : 1)) won++;
  }
  return won;
}

const colour = (id: number) => {
  const c = (id & 0xe0000000) >>> 0;
  return c === 0x80000000 ? 1 : c === 0x20000000 ? 2 : c === 0x40000000 ? 3 : 0;
};

describe('bots', () => {
  it('their copy of the rules leaves the field the game leaves, capsule after capsule (lines, falls, chains)', () => {
    const { app } = modernApp({ seed: 23 });
    app.startMatch({ players: 1, mode: 0, levels: [6], roundsToWin: 3, seed: 23, sameDraw: true });
    const bot = new CpuPlayer(3, 3, { confirms: true });
    const pads = new Uint8Array(1);
    let predicted: Int8Array | null = null;
    let spawn = -1;
    let compared = 0;
    for (let f = 0; f < 4000; f++) {
      pads[0] = bot.next(app, 0);
      app.stepPads(pads);
      const pg = fieldOf(app, 0);
      if (!pg) continue;
      const c = pg.capsule;
      if (c.spawns !== spawn && c.active) {
        if (predicted) {
          const now = cpuRules.newField();
          cpuRules.readField(pg, now);
          expect([...now.cell]).toEqual([...predicted]);
          compared++;
        }
        spawn = c.spawns;
        predicted = null;
      }
      // just before the capsule rests: the copy plays it out
      if (!predicted && c.active && c.type === CAPSULE_NORMAL && c.moveDir === 0 && c.landY - c.y < 6) {
        const fl = cpuRules.newField();
        cpuRules.readField(pg, fl);
        const col = Math.round(c.x / 24);
        const row = cpuRules.landing(fl.cell, c.o, col, Math.max(1, Math.floor((c.y + 12) / 24) + 2));
        if (row >= 0) {
          cpuRules.put(fl, c.o, col, row, colour(c.colorMain >>> 0), colour(c.colorPartner >>> 0));
          cpuRules.settle(fl);
          predicted = fl.cell.slice();
        }
      }
    }
    expect(compared).toBeGreaterThan(30);
  });

  it('Hard clears the first level on its own, Hardest the first three in four minutes', () => {
    expect(play(2, 1, 23, 60 * 120).levels).toBeGreaterThanOrEqual(1);
    expect(play(3, 1, 23, 60 * 200).levels).toBeGreaterThanOrEqual(3);
  });

  it('the same game and seed give the same presses', () => {
    const a = play(3, 4, 9, 60 * 40);
    const b = play(3, 4, 9, 60 * 40);
    expect(a.presses).toBe(b.presses);
    expect(a.killed).toBe(b.killed);
    expect(a.killed).toBeGreaterThan(0);
  });

  it('the difficulties rank as they should, and a decision costs little', () => {
    const runs = ([0, 1, 2, 3] as Difficulty[]).map((d) => [11, 23, 37].map((seed) => play(d, 5, seed, 60 * 75)));
    const cleared = runs.map((r) => r.reduce((sum, x) => sum + x.killed, 0));
    expect(cleared[1]).toBeGreaterThan(cleared[0]);
    expect(cleared[2]).toBeGreaterThan(cleared[1]);
    expect(cleared[3]).toBeGreaterThanOrEqual(cleared[2]);
    // the work of a frame is bounded (a decision is spread over frames): counted, not timed, since a test machine
    // running the whole suite at once makes any time meaningless; alone, a decision takes about a millisecond
    for (const r of runs.flat()) expect(r.mostTries).toBeLessThanOrEqual(260);
    expect(runs[3].every((r) => r.decisions > 20)).toBe(true);
  });

  // (measured over 30 two-player matches per pair, start levels 5, 8 and 11, sides swapped: each difficulty won 80
  // to 100 % against the one below it; here a seeded sample, short enough for the suite)
  it('each difficulty beats the one below it in most rounds of two-player games', { timeout: 240_000 }, () => {
    expect(ladderStep(1, 0, 6)).toBeGreaterThanOrEqual(5);
    expect(ladderStep(2, 1, 6)).toBeGreaterThanOrEqual(5);
    expect(ladderStep(3, 2, 6)).toBeGreaterThanOrEqual(5);
  });
});
