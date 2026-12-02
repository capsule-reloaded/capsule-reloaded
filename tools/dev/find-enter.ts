// Finds, in a recording of the original, the frames in which a game ended and the menu or a scene was created,
// and prints the numbers a script's "enterState" needs (tools/lib/enter-state.ts):
//
//   node tools/dev/find-enter.ts <script name>              lists candidate frames
//   node tools/dev/find-enter.ts <script name> <frame> <n>  the numbers for a frame you know, in which the new
//                                                           state and the rest of the frame drew n random numbers
//
// A new state shows in the count of rand() calls (meta.json, `hashes`): a menu draws 7 in the frame of its
// creation (6 for its panel, 1 for the music draw at the end of the frame), 9 when it opens on the name entry
// (2 more for the helper bug); a scene draws 15006 (5000 stars, the panel). The candidates listed are the frames
// with such a step after a fade-out in which the game drew at most one number per frame. When the game drew
// more during its fade-out (a paused field's star field), look the frame up in the counts and give it by hand.
//
// `randCalls` is the count just before the state was created, `randSinceSeed` the same counted from the game's
// last seeding (`reseeds`). The rig stores what a script peeks with each shot: the particle emitter's ring
// position (`["peek", "particleNext", ["app", 7304], 4]`), the score and level handed over
// (`["peek", "result", ["app", 7400], 8]`).

import { loadRecording } from '../lib/compare.ts';

interface Shot {
  frame: number;
  peeks?: Record<string, number[] | null>;
}

const [name, frameArg, drawsArg] = process.argv.slice(2);
if (!name) {
  console.log('usage: node tools/dev/find-enter.ts <script name> [<frame> <random numbers drawn by the new state in it>]');
  process.exit(2);
}
const rec = loadRecording(name);
if (!rec) {
  console.log(`no recording ref/${name}/meta.json`);
  process.exit(1);
}
const h = rec.hashes;
const shots = Object.values(rec.frames as unknown as Record<string, Shot>).sort((a, b) => a.frame - b.frame);

function report(i: number, draws: number): void {
  const frame = h[i][0];
  const randCalls = h[i][2] - draws;
  const seeding = rec!.reseeds.filter((r) => r[0] < frame).pop() ?? [-1, 0];
  const peeks = shots.filter((s) => s.frame < frame).pop()?.peeks ?? {};
  console.log(`frame ${frame}: +${h[i][2] - h[i - 1][2]}  "frame": ${frame}, "randSinceSeed": ${randCalls - seeding[1]}, "randCalls": ${randCalls}   (last seeding at frame ${seeding[0]}; peeks of the shot before: ${JSON.stringify(peeks)})`);
}

if (frameArg !== undefined) {
  const i = h.findIndex((x) => x[0] === Number(frameArg));
  if (i < 1) {
    console.log(`frame ${frameArg} is not in the recording`);
    process.exit(1);
  }
  report(i, Number(drawsArg ?? 0));
} else {
  const steps = new Set([7, 9, 15006]);
  for (let i = 20; i < h.length; i++) {
    const d = h[i][2] - h[i - 1][2];
    if (!steps.has(d)) continue;
    let quiet = true;
    for (let k = 1; k <= 15; k++) if (h[i - k][2] - h[i - k - 1][2] > 1) quiet = false;
    if (quiet) report(i, d);
  }
}
