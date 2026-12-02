// How long the game takes to make a frame (everything: rules, drawing in software into the 800 x 600 picture),
// measured by playing reference scripts without the comparison.
//
//   node tools/dev/perf.ts [script names = a menu tour, a one-player game, a two-player game, the ending]
//
// Prints, per script: frames, mean, 99th percentile and longest frame in milliseconds, and the share of a 60 Hz
// frame (16.7 ms) the mean takes. A browser adds the upload of the picture to the graphics card (one
// 800 x 600 texture) and the enlargement, both done by the card.

import { loadScript } from '../lib/compare.ts';
import { startSession } from '../lib/node-host.ts';

const names = process.argv.slice(2).length ? process.argv.slice(2) : ['menu-tour-en', 'game-play-a', 'game-2p-b', 'scene-final'];
for (const name of names) {
  const script = loadScript(name);
  delete script.enterGame;
  delete script.enterState;
  const s = startSession(script);
  const times: number[] = [];
  for (;;) {
    const t = performance.now();
    if (!s.step()) break;
    times.push(performance.now() - t);
  }
  // the first frames include the just-in-time compiler warming up
  const warm = times.slice(200).sort((a, b) => a - b);
  const mean = warm.reduce((a, b) => a + b, 0) / warm.length;
  const p99 = warm[Math.floor(warm.length * 0.99)];
  console.log(
    `${name.padEnd(16)} ${String(times.length).padStart(6)} frames  mean ${mean.toFixed(3)} ms  p99 ${p99.toFixed(3)} ms  longest ${warm[warm.length - 1].toFixed(2)} ms  = ${((mean / (1000 / 60)) * 100).toFixed(1)} % of a 60 Hz frame`,
  );
}
