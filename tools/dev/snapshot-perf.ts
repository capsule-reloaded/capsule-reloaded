// What snapshots cost (src/game/modern.ts): milliseconds per saveState, per loadState and per frame of the game,
// during matches of 1 to 4 players played by random pads (tools/dev/modern-kit.ts). Medians and 95th percentiles
// (other programs running on the machine make single measurements jump).
//
//   node tools/dev/snapshot-perf.ts [players...]      e.g. node tools/dev/snapshot-perf.ts 2 4

import { mementoBytes } from '../../src/engine/memento.ts';
import { STATE_GAME } from '../../src/game/state.ts';
import type { Snapshot } from '../../src/game/modern.ts';
import { Bots, modernApp } from './modern-kit.ts';

function stats(v: number[]): string {
  const s = v.slice().sort((a, b) => a - b);
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
  return `${at(0.5).toFixed(3)} ms (95%: ${at(0.95).toFixed(3)})`;
}

const list = process.argv.slice(2).map(Number).filter((n) => n >= 1 && n <= 4);
for (const players of list.length ? list : [1, 2, 3, 4]) {
  const { app } = modernApp();
  app.startMatch({ players: players as 1 | 2 | 3 | 4, mode: 0, levels: Array(players).fill(5), roundsToWin: 9 });
  const bots = new Bots(players, 17);
  const save: number[] = [];
  const load: number[] = [];
  const frame: number[] = [];
  const resim: number[] = [];
  const check: number[] = [];
  let bytes = 0;
  let entries = 0;
  // warm up, then measure over 3000 frames: a save every frame (into a ring of 16, the oldest recycled, as a
  // rollback session keeps them), a load and 8 frames played again (muted: no picture) every 10th
  const ring: (Snapshot | undefined)[] = new Array(16);
  for (let f = 0; f < 600; f++) app.stepPads(bots.next(f));
  for (let f = 600; f < 3600 && app.state?.getId() === STATE_GAME; f++) {
    let t = performance.now();
    const s = (ring[f % 16] = app.saveState(ring[f % 16]));
    save.push(performance.now() - t);
    bytes = mementoBytes(s.memento);
    entries = s.memento.entries.length;
    t = performance.now();
    app.stepPads(bots.next(f));
    frame.push(performance.now() - t);
    t = performance.now();
    app.checksum();
    check.push(performance.now() - t);
    if (f % 10 === 0) {
      const k = (f + 1) % 16;
      const after = (ring[k] = app.saveState(ring[k]));
      t = performance.now();
      app.loadState(s);
      load.push(performance.now() - t);
      app.muted = true;
      for (let i = 0; i < 8; i++) {
        t = performance.now();
        app.stepPads(bots.pads);
        resim.push(performance.now() - t);
      }
      app.muted = false;
      app.loadState(after);
      ring[k] = undefined;
    }
  }
  console.log(
    `${players} player(s), ${app.backBuffer.width} x ${app.backBuffer.height}: save ${stats(save)}, load ${stats(load)}, frame shown ${stats(frame)}, frame re-simulated (muted) ${stats(resim)}, ` +
      `checksum ${stats(check)}; ${entries} objects and ${(bytes / 1e6).toFixed(2)} MB of arrays per snapshot`,
  );
}
