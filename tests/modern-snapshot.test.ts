// Snapshots of a running game (src/game/modern.ts, src/engine/memento.ts): after loadState the game goes on
// exactly as it did after the saveState, frame for frame: the same checksum and the same picture, also when other
// frames were played in between with other pads (what a network rollback does). Checked all through matches of
// 1, 2, 3 and 4 players: rounds ending, dialogs, pause, special and teasing capsules.

import { describe, expect, it } from 'vitest';
import type { CapsuleApp } from '../src/game/app.ts';
import { mementoDifference } from '../src/engine/memento.ts';
import { PAD, STATE_MODERN, type MatchSetup } from '../src/game/modern.ts';
import { STATE_GAME } from '../src/game/state.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import type { Playground } from '../src/game/play/playground.ts';
import { frameHash } from '../tools/lib/node-host.ts';
import { Bots, modernApp } from '../tools/dev/modern-kit.ts';

/** The fields of the game state (1, 2, 3 or 4). */
function fieldsOf(app: CapsuleApp): Playground[] {
  const s = app.state as (TheGame & { fields?: Playground[] }) | null;
  if (!s || s.getId() !== STATE_GAME) return [];
  return s.fields ?? (s.players === 1 ? [s.pg[0]] : [s.pg[1], s.pg[0]]);
}

/** Pads that are a function of the frame only (so that a stretch can be played again with the same pads). */
function padsFor(players: number, seed: number): (frame: number) => Uint8Array {
  const memo: Uint8Array[] = [];
  const bots = new Bots(players, seed);
  return (f) => {
    while (memo.length <= f) memo.push(bots.next(memo.length).slice());
    return memo[f];
  };
}

/** Odd pads, for the stretch played between the save and the load (a mistaken prediction). */
function otherPads(f: number): Uint8Array {
  return new Uint8Array([f % 3 ? PAD.RIGHT : PAD.CW, PAD.LEFT | PAD.DOWN, f % 5 ? 0 : PAD.CONFIRM, PAD.CCW]);
}

interface Checks {
  checked: number;
  frames: number;
}

/**
 * Plays a match with `pads`; every `every` frames: save, play `ahead` frames recording checksum and picture,
 * load, play `ahead` frames of other pads, load again, play the `ahead` frames again: the same sequence. Also: a
 * save right after a load holds what the loaded one held. `poke(frame, app)` may change the game (special
 * capsules...).
 */
function playChecked(
  app: CapsuleApp,
  setup: MatchSetup,
  pads: (f: number) => Uint8Array,
  opts: { every: number; ahead: number; maxFrames: number; poke?: (f: number, app: CapsuleApp) => void },
): Checks {
  app.startMatch(setup);
  const out: Checks = { checked: 0, frames: 0 };
  let f = 0;
  const run = (from: number, n: number, p: (f: number) => Uint8Array): string[] => {
    const seq: string[] = [];
    for (let i = 0; i < n; i++) {
      app.stepPads(p(from + i));
      seq.push(`${app.checksum()} ${frameHash(app.backBuffer)} ${app.backBuffer.width}`);
    }
    return seq;
  };
  while (f < opts.maxFrames && app.state?.getId() !== STATE_MODERN) {
    opts.poke?.(f, app);
    if (f > 0 && f % opts.every === 0) {
      const s = app.saveState();
      const first = run(f, opts.ahead, pads);
      app.loadState(s);
      const again = app.saveState();
      // (betweenOk: no picture between the loaded state and the frame before it, which the screen never saw)
      const diff = mementoDifference(s.memento, again.memento, new Set(['betweenOk']));
      if (diff !== '') throw new Error(`frame ${f}: a save after the load differs: ${diff}`);
      run(f, opts.ahead, otherPads);
      app.loadState(s);
      const second = run(f, opts.ahead, pads);
      for (let i = 0; i < opts.ahead; i++) {
        if (first[i] !== second[i]) throw new Error(`frame ${f}: ${i + 1} frames after the load: ${second[i]} instead of ${first[i]}`);
      }
      out.checked++;
      // the game goes on from the restored state, the stretch now played
      f += opts.ahead;
      continue;
    }
    app.stepPads(pads(f));
    f++;
  }
  out.frames = f;
  return out;
}

describe('snapshots', () => {
  it('one player: special capsules, pause, level complete, game over', () => {
    const { app } = modernApp();
    const r = playChecked(app, { players: 1, mode: 0, levels: [2], roundsToWin: 3 }, padsFor(1, 3), {
      every: 61,
      ahead: 40,
      maxFrames: 9000,
      poke: (f, a) => {
        const [pg] = fieldsOf(a);
        if (!pg) return;
        // a Bomber, a Flasher, then a teasing capsule
        if (f === 300) pg.pendingSpecial = 1;
        if (f === 900) pg.pendingSpecial = 2;
        if (f === 1500) pg.pendingTeasers = 2;
        // a pause of a second
        if (f === 2000) a.stepPads(new Uint8Array([PAD.BACK]));
        if (f === 2060) a.stepPads(new Uint8Array([PAD.CONFIRM]));
        // the level is cleared: LEVEL COMPLETE, then the next one
        if (f === 2500) pg.blueCount = pg.redCount = pg.yellowCount = 0;
      },
    });
    expect(r.checked).toBeGreaterThan(25);
  });

  it('two players: rounds, teasing capsules, a draw, the end of the match', () => {
    const { app } = modernApp();
    const r = playChecked(app, { players: 2, mode: 0, levels: [3, 6], roundsToWin: 2 }, padsFor(2, 9), {
      every: 53,
      ahead: 30,
      maxFrames: 30000,
      poke: (f, a) => {
        const fields = fieldsOf(a);
        if (fields.length < 2) return;
        if (f === 400) fields[0].killCounter = 5;
        // both fields cleared together: a drawn round (drawnRounds)
        if (f === 1200) for (const pg of fields) pg.blueCount = pg.redCount = pg.yellowCount = 0;
      },
    });
    expect(r.checked).toBeGreaterThan(30);
    expect(app.state?.getId()).toBe(STATE_MODERN);
  });

  for (const players of [2, 4] as const) {
    it(`${players} players, same bugs and capsules for everyone: the fields' own random numbers are part of the snapshot`, () => {
      const { app } = modernApp();
      const r = playChecked(app, { players, mode: 0, levels: new Array(players).fill(5), roundsToWin: 2, sameDraw: true }, padsFor(players, 21 + players), {
        every: 47,
        ahead: 30,
        maxFrames: 3000,
        poke: (f, a) => {
          const fields = fieldsOf(a);
          if (fields.length < 2) return;
          // a reward and teasing capsules on one field, then a round won
          if (f === 300) fields[0].killCounter = 4;
          if (f === 700) fields[1].pendingTeasers = 2;
          if (f === 1500) fields[1].blueCount = fields[1].redCount = fields[1].yellowCount = 0;
        },
      });
      expect(r.checked).toBeGreaterThan(25);
      // (the fields did draw from their own numbers)
      expect(app.drawSeed).not.toBe(0);
    });
  }

  it('the interlude after level 20 and its stars', () => {
    const { app } = modernApp();
    const r = playChecked(app, { players: 1, mode: 0, levels: [20], roundsToWin: 3 }, (f) => new Uint8Array([f % 120 === 60 ? PAD.CONFIRM : 0]), {
      every: 37,
      ahead: 20,
      maxFrames: 1500,
      poke: (f, a) => {
        const [pg] = fieldsOf(a);
        if (pg && f === 200) pg.blueCount = pg.redCount = pg.yellowCount = 0;
      },
    });
    expect(r.checked).toBeGreaterThan(10);
  });

  for (const players of [1, 2, 4] as const) {
    it(`${players} player(s): re-simulated (muted) frames draw no picture, and change nothing of the game nor of the frames shown`, () => {
      const pads = padsFor(players, 50 + players);
      const withPause = (f: number): Uint8Array => {
        const p = pads(f).slice();
        // a pause (its stars move as they are drawn) and its end; nobody else presses meanwhile (DOWN would move the
        // pause panel's selection)
        if (f >= 900 && f <= 1001) p.fill(0);
        if (f === 900) p[0] = PAD.BACK;
        if (f === 1000) p[0] = PAD.CONFIRM;
        if (f === 1001) p[0] = 0;
        return p;
      };
      const setup: MatchSetup = { players, mode: 0, levels: [9, 10, 11, 12].slice(0, players), roundsToWin: 4, seed: 5 };
      const a = modernApp().app;
      const b = modernApp().app;
      a.startMatch(setup);
      b.startMatch(setup);
      const wrong = new Uint8Array([PAD.LEFT | PAD.DOWN, PAD.CW, PAD.RIGHT, PAD.CCW | PAD.DOWN]);
      let shown = 0;
      let skipped = 0;
      let paused = 0;
      for (let f = 0; f < 4000 && a.state?.getId() === STATE_GAME; f++) {
        a.stepPads(withPause(f));
        if (a.paused()) paused++;
        if (f % 6 === 2) {
          // b predicts wrong for 3 frames (shown), rolls back and plays the frame again, muted
          const s = b.saveState();
          for (let k = 0; k < 3; k++) b.stepPads(wrong);
          b.loadState(s);
          b.muted = true;
          b.stepPads(withPause(f));
          b.muted = false;
          skipped++;
          if (a.checksum() !== b.checksum()) throw new Error(`frame ${f} (muted): apart`);
          continue;
        }
        b.stepPads(withPause(f));
        shown++;
        if (a.checksum() !== b.checksum()) throw new Error(`frame ${f}: apart`);
        if (frameHash(a.backBuffer) !== frameHash(b.backBuffer)) throw new Error(`frame ${f}: another picture`);
      }
      expect(skipped).toBeGreaterThan(150);
      expect(paused).toBeGreaterThan(90);
      expect(shown).toBeGreaterThan(800);
    });
  }

  for (const players of [3, 4] as const) {
    it(`${players} players: fields out, rounds, a draw, teasing, the wide picture coming and going`, () => {
      const { app } = modernApp();
      const sizes = new Set<number>();
      const r = playChecked(app, { players, mode: 0, levels: [5, 6, 7, 8].slice(0, players), roundsToWin: 2 }, padsFor(players, 13 + players), {
        every: 97,
        ahead: 20,
        maxFrames: 40000,
        poke: (f, a) => {
          sizes.add(a.backBuffer.width);
          const fields = fieldsOf(a);
          if (fields.length < players) return;
          if (f === 500) fields[0].killCounter = 5;
          if (f === 700) fields[players - 1].pendingSpecial = 1;
          // two fields cleared together: a draw
          if (f === 1500) {
            fields[0].blueCount = fields[0].redCount = fields[0].yellowCount = 0;
            fields[1].blueCount = fields[1].redCount = fields[1].yellowCount = 0;
          }
        },
      });
      expect(r.checked).toBeGreaterThan(20);
      expect(app.state?.getId()).toBe(STATE_MODERN);
      expect(sizes).toEqual(new Set([1440]));
      expect(app.backBuffer.width).toBe(800);
    });
  }
});
