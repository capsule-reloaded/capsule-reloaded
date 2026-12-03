// The daily challenge of the modern menus (src/menu/daily.ts): a one-player match with a seed and same draw. Every
// machine that plays it gets the same bugs and the same capsules in the same order, whatever its clock and whatever
// the player does; another seed gives another game.

import { afterEach, describe, expect, it } from 'vitest';
import type { CapsuleApp } from '../src/game/app.ts';
import { checkedSetup, STATE_MODERN, type MatchSetup } from '../src/game/modern.ts';
import { CAPSULE_NORMAL } from '../src/game/play/capsule.ts';
import { isRealCell, Playground } from '../src/game/play/playground.ts';
import { Bots, modernApp } from '../tools/dev/modern-kit.ts';
import { dailyOf, dailySetup } from '../src/menu/daily.ts';

const originals = { init: Playground.prototype.init, spawnNext: Playground.prototype.spawnNext };
afterEach(() => {
  Playground.prototype.init = originals.init;
  Playground.prototype.spawnNext = originals.spawnNext;
});

interface Seen {
  layout: string;
  capsules: string[];
  own: boolean;
}

/** Plays `setup` on a machine whose clock starts at `machine`, with a player pressing from `seed`; notes the field. */
function play(setup: MatchSetup, machine: number, seed: number, frames: number): Seen {
  const seen: Seen = { layout: '', capsules: [], own: false };
  Playground.prototype.init = function (this: Playground, ...args: Parameters<Playground['init']>) {
    const r = originals.init.apply(this, args);
    const out: string[] = [];
    this.grid.forEach((c, i) => {
      if (isRealCell(c)) out.push(`${i}:${(c.id >>> 0).toString(16)}`);
    });
    seen.layout = out.join(' ');
    seen.own = this.sameDraw;
    return r;
  };
  Playground.prototype.spawnNext = function (this: Playground) {
    const due = this.needSpawn === 1;
    const announced = `${this.nextColorA}/${this.nextColorB}/${this.nextOrient}`;
    originals.spawnNext.call(this);
    if (due && this.capsule.type === CAPSULE_NORMAL) seen.capsules.push(announced);
  };
  const { app } = modernApp({ seed: machine });
  app.startMatch(setup);
  const bots = new Bots(1, seed, { confirmEvery: 50, dropChance: seed % 3 === 0 ? 1 : 4 });
  for (let f = 0; f < frames && (app as CapsuleApp).state?.getId() !== STATE_MODERN; f++) app.stepPads(bots.next(f));
  return seen;
}

describe('the daily challenge', () => {
  it('is a one-player time challenge with a seed and same draw, kept so by checkedSetup', () => {
    const d = dailyOf(new Date(Date.UTC(2026, 11, 3, 15)));
    const s = checkedSetup(dailySetup(d));
    expect(s).toMatchObject({ players: 1, mode: 1, levels: [d.level], seed: d.seed, sameDraw: true });
    // the same UTC day everywhere, from its first to its last millisecond
    expect(dailyOf(new Date(Date.UTC(2026, 11, 3, 0, 0, 0))).seed).toBe(d.seed);
    expect(dailyOf(new Date(Date.UTC(2026, 11, 3, 23, 59, 59, 999))).seed).toBe(d.seed);
    expect(dailyOf(new Date(Date.UTC(2026, 11, 4))).seed).not.toBe(d.seed);
  });

  it('deals the same bugs and capsules on every machine, whatever the player does', () => {
    const setup = dailySetup(dailyOf(new Date(Date.UTC(2026, 11, 3))));
    const a = play(setup, 1, 11, 2400);
    const b = play(setup, 987654, 30, 2400);
    const c = play(setup, 4242, 77, 2400);
    for (const s of [a, b, c]) expect(s.own).toBe(true);
    expect(a.layout.length).toBeGreaterThan(0);
    expect(b.layout).toBe(a.layout);
    expect(c.layout).toBe(a.layout);
    const n = Math.min(a.capsules.length, b.capsules.length, c.capsules.length);
    expect(n).toBeGreaterThan(12);
    expect(b.capsules.slice(0, n)).toEqual(a.capsules.slice(0, n));
    expect(c.capsules.slice(0, n)).toEqual(a.capsules.slice(0, n));
  });

  it('deals another game on another day', () => {
    const a = play(dailySetup(dailyOf(new Date(Date.UTC(2026, 11, 3)))), 1, 11, 600);
    const b = play(dailySetup(dailyOf(new Date(Date.UTC(2026, 11, 4)))), 1, 11, 600);
    expect(b.layout).not.toBe(a.layout);
  });
});
