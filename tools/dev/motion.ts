// How evenly the falling capsule moves on screens of different refresh rates: sideways (a slide from column 7 to
// the left wall, the key held), and down (falling at 80 pixels a second, speed 2, and dropping with the down key
// held). Models:
//  - the original on such a screen: one frame for every refresh, each advancing by the refresh's length (so its
//    timings change with the screen), drawn at whole pixels;
//  - the page until 25 November 2026: sixty frames a second, each shown on the refreshes where one was due;
//  - the page of 25 November (commit 3bfd3a5): sixty frames a second, and at every refresh a picture mixing the
//    whole pixels of the last two frames (rounded), a slide at an even speed;
//  - the page now: the same pictures from the frames' exact places, and the capsule shown apart at its exact place
//    (src/engine/between.ts `lifting`, from 1.5 screen pixels per game pixel): it moves by the screen's pixels.
//    On a screen of about 60 Hz the frames themselves, the capsule at its exact place.
//
//   node tools/dev/motion.ts [refresh rates in Hz, default 60 95 144 165 240] [--zoom 3.33]
//
// For every refresh of the screen: where the capsule is in the picture shown. Then, over the move: moves shown per
// second, how long a picture stays (in refreshes), how far the capsule is from an even motion (a straight line, what
// an eye that follows it expects), in screen pixels at the given enlargement (3.33: an 800 x 600 game on a
// 2000-pixel-high screen), and for the slide when it reaches the wall. tmp/motion/ holds the tools that measure
// the same on the real screen (capture-fall.mjs, analyze-fall.py, frames.mjs).

import { DIK, VK } from '../../src/engine/input.ts';
import { ftol } from '../../src/engine/num.ts';
import { fixesFrom } from '../../src/game/fixes.ts';
import type { Capsule } from '../../src/game/play/capsule.ts';
import { PG_PLAYING } from '../../src/game/play/playground.ts';
import type { TheGame } from '../../src/game/play/theGame.ts';
import { startSession } from '../lib/node-host.ts';

const args = process.argv.slice(2);
const zi = args.indexOf('--zoom');
const zoom = zi >= 0 ? Number(args[zi + 1]) : 3.33;
const rates = args.filter((a, i) => a !== '--zoom' && i !== zi + 1).map(Number);
const RATES = rates.length ? rates : [60, 95, 144, 165, 240];
const STEP = 1000 / 60;

type Move = 'slide' | 'fall' | 'drop';

/**
 * A one-player game in play, its falling capsule at the top of column 7 (x 168) with nothing under it: upright for
 * a slide, lying for a fall (speed 2: 80 pixels a second).
 */
function game(options: { frequency: number; ticksPerFrame: number }, move: Move) {
  const s = startSession({ name: 'motion', seed: 5, steps: [], enterGame: { frame: 443, players: 1, mode: 0, startLevel: 1 } }, { fixes: fixesFrom('legacy'), ...options });
  const g = s.app.state as unknown as TheGame;
  for (let f = 0; f < 2000 && g.pg[0].state !== PG_PLAYING; f++) {
    if (f === 40) s.app.onKeyDown(VK.RETURN);
    s.app.frame();
  }
  const pg = g.pg[0];
  for (let r = 0; r <= 18; r++) for (let c = 1; c <= 12; c++) if (pg.getCell(c, r)) pg.setCell(c, r, null as never);
  const cap = pg.capsule;
  cap.o = move === 'slide' ? 0 : 1;
  cap.y = 0;
  cap.updateSrcRects();
  cap.setSpeedLevel(2);
  cap.computeLandingY();
  const key = move === 'slide' ? DIK.LEFT : move === 'drop' ? DIK.DOWN : 0;
  if (key) s.app.keyboard.device[key] = 0x80;
  return { app: s.app, cap };
}

/** Where the capsule is (game pixels), exactly, and where a frame draws it. */
const exact = (cap: Capsule, move: Move): number => (move === 'slide' ? (cap.moveDir === 0 ? cap.x : cap.x + (cap.moveDir === 1 ? 0.1 : -0.1) * cap.moveProgress) : cap.y);
const drawn = (cap: Capsule, move: Move): number => ftol(move === 'slide' ? cap.x : cap.y);

function original(hz: number, n: number, move: Move): number[] {
  // a 6 MHz clock, one frame per refresh
  const ticks = Math.round(6e6 / hz);
  const { app, cap } = game({ frequency: 6e6, ticksPerFrame: ticks }, move);
  const out: number[] = [];
  for (let r = 0; r < n; r++) {
    app.frame(ticks);
    out.push(drawn(cap, move));
  }
  return out;
}

function morning(hz: number, n: number, move: Move): number[] {
  // sixty frames a second, run by the refreshes where one was due
  const { app, cap } = game({ frequency: 6000, ticksPerFrame: 100 }, move);
  const out: number[] = [];
  let acc = 0;
  let shown = drawn(cap, move);
  for (let r = 0; r < n; r++) {
    acc += 1000 / hz;
    let steps = 0;
    while (acc >= STEP - 2 && steps < 5) {
      acc -= STEP;
      app.frame();
      steps++;
    }
    if (steps > 0) shown = drawn(cap, move);
    out.push(shown);
  }
  return out;
}

/** The pages since: a frame once the screen's time has passed the one before, a picture at every refresh. */
function page(hz: number, n: number, move: Move, kind: 'mixed' | 'now'): number[] {
  const { app, cap } = game({ frequency: 6000, ticksPerFrame: 100 }, move);
  const lifted = kind === 'now' && zoom >= 1.5;
  // what a picture shows of a place between two frames: the capsule apart (to the screen's pixel), or drawn
  const show = (v: number): number => (lifted ? Math.round(v * zoom) / zoom : kind === 'now' ? ftol(v) : Math.round(v));
  const out: number[] = [];
  if (Math.abs(1000 / hz - STEP) < 0.4) {
    // about 60 Hz: the frames themselves
    for (let r = 0; r < n; r++) {
      app.frame();
      out.push(lifted ? show(exact(cap, move)) : drawn(cap, move));
    }
    return out;
  }
  const place = (): number => (kind === 'now' ? exact(cap, move) : move === 'slide' ? ftol(exact(cap, move)) : drawn(cap, move));
  let frameTime = -STEP;
  let prev = place();
  let cur = prev;
  for (let r = 0; r < n; r++) {
    const t = (r * 1000) / hz;
    while (frameTime < t) {
      app.frame();
      prev = cur;
      cur = place();
      frameTime += STEP;
    }
    const a = 1 - (frameTime - t) / STEP;
    out.push(show(a >= 1 - 1e-6 ? cur : prev + (cur - prev) * a));
  }
  return out;
}

interface Measure {
  moves: number;
  holds: Record<number, number>;
  rms: number;
  worst: number;
  wallMs: number;
}

function measure(xs: number[], hz: number, move: Move): Measure {
  // the move: from the first refresh that shows it to the wall (a slide), or 0.1 s in for 0.4 s (the drop) or 1.2 s
  const start = move === 'slide' ? xs.findIndex((x) => x !== xs[0]) - 1 : Math.round(hz * 0.1);
  // (a capsule shown apart is at the screen pixel nearest the game's: 24 is 24.02 at 3.33 screen pixels a game pixel)
  const end = move === 'slide' ? xs.findIndex((x) => Math.abs(x - 24) < 0.5 / zoom + 1e-9) : start + Math.round(hz * (move === 'drop' ? 0.4 : 1.2));
  const run = xs.slice(start, end + 1);
  const t = run.map((_, i) => i);
  const n = t.length;
  const mt = t.reduce((a, b) => a + b, 0) / n;
  const mx = run.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (t[i] - mt) * (run[i] - mx);
    den += (t[i] - mt) ** 2;
  }
  const a = num / den;
  const b = mx - a * mt;
  const err = run.map((x, i) => (x - (a * t[i] + b)) * zoom);
  const rms = Math.sqrt(err.reduce((s, e) => s + e * e, 0) / n);
  const worst = Math.max(...err.map(Math.abs));
  const holds: Record<number, number> = {};
  let changes = 0;
  let last = 0;
  for (let i = 1; i < n; i++) {
    if (run[i] !== run[i - 1]) {
      holds[i - last] = (holds[i - last] ?? 0) + 1;
      last = i;
      changes++;
    }
  }
  return { moves: (changes / (n - 1)) * hz, holds, rms, worst, wallMs: ((end + 1) * 1000) / hz };
}

const fmt = (h: Record<number, number>) =>
  Object.entries(h)
    .map(([k, v]) => `${k}:${v}`)
    .join(' ');
const TITLES: Record<Move, string> = {
  slide: 'Sideways slide from column 7 to the wall, key held',
  fall: 'Falling at 80 pixels a second (speed 2), no key',
  drop: 'Dropping, down key held (350 pixels a second)',
};
for (const move of ['slide', 'fall', 'drop'] as Move[]) {
  console.log(`\n${TITLES[move]} (screen pixels at ${zoom} per game pixel)\n`);
  console.log(`| Screen | Model | Moves shown per second | Refreshes a picture stays (count) | Off an even motion: RMS / worst |${move === 'slide' ? ' At the wall after |' : ''}`);
  console.log(`|---|---|---|---|---|${move === 'slide' ? '---|' : ''}`);
  for (const hz of RATES) {
    const n = Math.ceil(hz * (move === 'fall' ? 1.5 : 0.8));
    for (const [name, xs] of [
      ['the original on this screen', original(hz, n, move)],
      ['the page until 25 November', morning(hz, n, move)],
      ['the page of 25 November (3bfd3a5)', page(hz, n, move, 'mixed')],
      ['the page now', page(hz, n, move, 'now')],
    ] as [string, number[]][]) {
      const m = measure(xs, hz, move);
      console.log(`| ${hz} Hz | ${name} | ${m.moves.toFixed(0)} | ${fmt(m.holds)} | ${m.rms.toFixed(1)} / ${m.worst.toFixed(1)} px |${move === 'slide' ? ` ${m.wallMs.toFixed(0)} ms |` : ''}`);
    }
  }
}
