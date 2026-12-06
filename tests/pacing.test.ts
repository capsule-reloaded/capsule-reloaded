// The pacing of the game's frames on screens of every refresh rate (src/platform/pacing.ts): what each refresh
// shows is the game at the time of that refresh, so that a capsule dropped fast moves at an even speed, also when
// the page misses refreshes now and then (a TV box that is busy) and at rates that are not 60 Hz.

import { describe, expect, test } from 'vitest';
import { MAX_BEHIND_MS, Pacer, STEP_MS } from '../src/platform/pacing.ts';

/** A random number generator that gives the same numbers every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  };
}

interface Shown {
  /** the refresh's time */
  at: number;
  /** the game's time the picture shows (frames made, the picture `alpha` of the way from the one before) */
  game: number;
  /** frames made at this refresh */
  steps: number;
}

/**
 * A screen of `hz` refreshing for `seconds`; the page misses each refresh with chance `miss` (the screen keeps the
 * picture, the next callback comes a refresh later), and its timestamps wobble by up to `jitter` ms.
 */
function play(hz: number, seconds: number, miss = 0, jitter = 0, seed = 7): Shown[] {
  const r = rng(seed);
  const pacer = new Pacer();
  const period = 1000 / hz;
  const out: Shown[] = [];
  let frames = 0;
  for (let k = 1; k * period < seconds * 1000; k++) {
    if (k > 2 && r() < miss) continue;
    const at = 5000 + k * period + (jitter ? (r() - 0.5) * 2 * jitter : 0);
    const steps = pacer.refresh(at);
    frames += steps;
    out.push({ at, steps, game: (frames - 1 + pacer.alpha) * STEP_MS });
  }
  return out;
}

/**
 * For each refresh after the first second: how far the game's time moved, against the screen's time (not after a
 * gap longer than MAX_BEHIND_MS: the page held up that long drops the time lost, on purpose).
 */
function speeds(shown: Shown[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < shown.length; i++) {
    if (shown[i].at < 6000 || shown[i].at - shown[i - 1].at > MAX_BEHIND_MS) continue;
    out.push((shown[i].game - shown[i - 1].game) / (shown[i].at - shown[i - 1].at));
  }
  return out;
}

const RATES = [30, 50, 59.94, 60, 75, 100, 119.88, 120, 144, 165];

describe('pacing', () => {
  for (const hz of RATES) {
    for (const miss of [0, 0.1, 0.3]) {
      test(`${hz} Hz, ${miss * 100} % of refreshes missed: every picture at the time of its refresh`, () => {
        const shown = play(hz, 20, miss);
        const v = speeds(shown);
        expect(v.length).toBeGreaterThan(100);
        // about 60 Hz: one whole frame per refresh, so the 59.94 Hz screen runs the game 0.1 % slow, evenly; any
        // other rate shows the game at exactly the refresh's time
        const tolerance = Math.abs(hz - 60) < 1 || hz === 30 ? 0.0015 : 1e-6;
        for (const x of v) expect(Math.abs(x - 1)).toBeLessThan(tolerance);
        // and the game keeps its speed: sixty frames a second
        // (less the time dropped after gaps longer than MAX_BEHIND_MS)
        let frames = 0;
        let ms = 0;
        for (let i = 1; i < shown.length; i++) {
          if (shown[i].at - shown[i - 1].at > MAX_BEHIND_MS) continue;
          frames += shown[i].steps;
          ms += shown[i].at - shown[i - 1].at;
        }
        expect(Math.abs((frames * 1000) / ms / 60 - 1)).toBeLessThan(0.003);
      });
    }
  }

  test('a 60 Hz screen: one frame per refresh, two after a missed one, shown whole', () => {
    const shown = play(60, 10, 0.2);
    const pacer = new Pacer();
    expect(shown.slice(10).every((s) => s.steps >= 1 && s.steps <= 7)).toBe(true);
    expect(shown.some((s) => s.steps === 2)).toBe(true);
    // (the pictures are the frames themselves, as the original showed them)
    pacer.refresh(0);
    for (let k = 1; k < 100; k++) pacer.refresh(k * STEP_MS);
    expect(pacer.locked).toBe(true);
    expect(pacer.alpha).toBe(1);
  });

  test('a box that shows every other refresh of a 60 Hz screen: two whole frames per picture, never one in between', () => {
    const shown = play(30, 10, 0.1);
    const pacer = new Pacer();
    let t = 0;
    for (let k = 0; k < 120; k++) pacer.refresh((t += 2000 / 60));
    expect(pacer.locked).toBe(true);
    expect(pacer.refresh((t += 2000 / 60))).toBe(2);
    expect(pacer.refresh((t += 3000 / 60))).toBe(3);
    expect(pacer.alpha).toBe(1);
    for (const x of speeds(shown)) expect(Math.abs(x - 1)).toBeLessThan(0.0015);
  });

  test('wobbling timestamps at 120 and 144 Hz still give an even picture', () => {
    for (const hz of [120, 144]) {
      const v = speeds(play(hz, 10, 0.05, 0.4));
      // (a picture within a thousandth of a frame of the last one is that frame: 0.02 ms)
      for (const x of v) expect(Math.abs(x - 1)).toBeLessThan(0.005);
    }
  });

  test('timestamps that wobble by up to 1 ms: a 60 Hz screen still gets exactly one frame at every refresh', () => {
    for (const jitter of [0.3, 0.6, 1]) {
      const pacer = new Pacer();
      let x = 12345;
      const rnd = () => (x = (x * 1103515245 + 12345) >>> 0) / 0x100000000;
      const steps: number[] = [];
      for (let k = 1; k <= 1200; k++) {
        const n = pacer.refresh(5000 + (k * 1000) / 60 + (rnd() - 0.5) * 2 * jitter);
        if (k > 40) steps.push(n);
      }
      expect(pacer.locked).toBe(true);
      expect(new Set(steps)).toEqual(new Set([1]));
    }
  });

  test('a screen that changes its rate (a TV box matching a video) is followed within a second', () => {
    const pacer = new Pacer();
    let t = 0;
    for (let k = 0; k < 120; k++) pacer.refresh((t += 1000 / 60));
    expect(pacer.locked).toBe(true);
    for (let k = 0; k < 50; k++) pacer.refresh((t += 20));
    expect(pacer.locked).toBe(false);
    expect(pacer.period).toBeCloseTo(20, 5);
  });

  test('missed refreshes do not change the period (the old average did, and left the 60 Hz pacing)', () => {
    const pacer = new Pacer();
    let t = 0;
    const r = rng(3);
    for (let k = 0; k < 600; k++) {
      t += (r() < 0.3 ? 2 : 1) * (1000 / 60);
      pacer.refresh(t);
      if (k > 30) expect(pacer.locked).toBe(true);
    }
  });

  test('held up longer than MAX_BEHIND_MS: the time lost is dropped, a few frames at most', () => {
    for (const hz of [60, 120]) {
      const pacer = new Pacer();
      let t = 0;
      for (let k = 0; k < 60; k++) pacer.refresh((t += 1000 / hz));
      expect(pacer.refresh((t += 5000))).toBeLessThanOrEqual(Math.ceil(MAX_BEHIND_MS / STEP_MS) + 1);
      expect(pacer.refresh((t += 1000 / hz))).toBeLessThanOrEqual(2);
    }
  });

  test('the clock started again by a frame (a match ends): no frame of the time before is made', () => {
    // the shell: for each frame asked for, make it; a frame that restarts the clock cuts the rest
    for (const hz of [60, 165]) {
      const pacer = new Pacer();
      let t = 0;
      for (let k = 0; k < 600; k++) pacer.refresh((t += 1000 / hz));
      t += 1000 / hz;
      const n = pacer.refresh(t);
      let made = 0;
      for (let i = 0; i < n; i++) {
        made++;
        pacer.restart();
        if (pacer.restarted) {
          pacer.cut(t);
          break;
        }
      }
      expect(made).toBe(1);
      expect(pacer.refresh((t += 1000 / hz))).toBeLessThanOrEqual(1);
      for (let k = 0; k < 60; k++) expect(pacer.refresh((t += 1000 / hz))).toBeLessThanOrEqual(2);
    }
  });
});
