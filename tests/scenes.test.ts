// The interlude after level 20 and the ending after level 25 against the original (the scene-* recordings):
// the star field, the swarm of bugs with its particle bursts, the panel, the keys, and for the ending the menu
// that follows. The original reaches the scenes through a game played with its cheat key; the remake starts at
// the frame in which the original created the scene (the scripts' "enterState", tools/lib/enter-state.ts).
// With the environment variable CAPSULE_FULL=1 the scripts are played from their first frame instead, through
// the menus and the six levels, and every frame of the recording is compared.

import { expect, it } from 'vitest';
import { cosf, f32, ftol, sinf } from '../src/engine/num.ts';
import { Surface } from '../src/engine/surface.ts';
import { DieselStars } from '../src/game/scenes/stars.ts';
import { compareWithRecording, loadRecording } from '../tools/lib/compare.ts';
import { startSession } from '../tools/lib/node-host.ts';

const FULL = process.env.CAPSULE_FULL === '1';

/** script name -> number of frames of the recording that the remake plays and compares */
const SCRIPTS: Record<string, number> = {
  'scene-interlude': 404,
  'scene-interlude-esc': 128,
  'scene-final': 2522,
  'scene-final-early': 924,
};

for (const [name, frames] of Object.entries(SCRIPTS)) {
  it(`${name}: every frame as in the original`, () => {
    const r = compareWithRecording(name, FULL);
    expect(r.compared).toBe(FULL ? loadRecording(name)!.hashes.length : frames);
    expect(r.different).toEqual([]);
    expect(r.randOutOfStep).toBe(-1);
  });
}

// The star field of a paused playing field (2000 stars with random colours) cannot be compared as a picture
// without the playing field. Its use of random numbers can: in the recording `menu-after-game` the original is
// paused from frame 593 (Esc during a level 1 game) to frame 684, and in each of those frames it draws what the
// star field draws (three numbers for every star it shades or places anew) plus one for the application's
// music. The star field is set up and steered as the playing field does it (spec: game 15.4).
it('the pause star field draws as many random numbers per frame as the original', () => {
  const PAUSE = 593;
  const LAST = 684;
  const rec = loadRecording('menu-after-game')!;
  const seed = 38;
  const count = new Map<number, number>(rec.hashes.map((h) => [h[0], h[2]]));
  const seeding = rec.reseeds.filter((r) => r[0] < PAUSE).pop()!;
  const { app } = startSession({ name: 'pause-stars', seed, steps: [['wait', 1]] });
  // the random numbers where the original's stood before the Esc
  app.rng.seed(seed);
  for (let i = count.get(PAUSE - 1)! - seeding[1]; i > 0; i--) app.rng.rand();

  const field = new Surface(336, 480);
  const area = { left: 24, top: 0, right: 312, bottom: 456 };
  const stars = new DieselStars();
  const start = app.rng.calls;
  stars.init(app, 0, 2000, 350.0, 1, area, field);
  expect(app.rng.calls - start).toBe(12000);
  for (let i = 0; i < 9; i++) app.rng.rand(); // the pause panel is built after the star field
  let extra = 12009;
  let phase = 0;
  const dt = f32(100 * (1.0 / 6000));
  for (let f = PAUSE; f <= LAST; f++) {
    const before = app.rng.calls;
    const [cx] = stars.getCentre();
    stars.setCentre(cx, 228 - ftol(sinf(phase) * -228.0));
    phase = f32(dt * 1.5707963705062866 + phase);
    stars.setSpeed(f32(cosf(f32(phase / 4.5)) * 350.0));
    if (6.2831854820251465 < phase) phase = f32(phase - 6.2831854820251465);
    stars.setDelta(dt);
    field.fill(0, { ...area });
    stars.draw(field);
    app.rng.rand(); // the application's music draw at the end of the frame
    expect(app.rng.calls - before + extra, `frame ${f}`).toBe(count.get(f)! - count.get(f - 1)!);
    extra = 0;
  }
});
