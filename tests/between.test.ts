// Pictures between two frames (src/engine/between.ts, CapsuleApp.pictureBetween): the page shows them on screens
// that refresh faster than sixty times a second. Drawing them must change nothing of the game, and at the very
// end of the way they must be the frame itself.

import { describe, expect, it } from 'vitest';
import { CLEAR, type Lift } from '../src/engine/between.ts';
import { DIK, VK } from '../src/engine/input.ts';
import { ftol } from '../src/engine/num.ts';
import type { Surface } from '../src/engine/surface.ts';
import { fixesFrom } from '../src/game/fixes.ts';
import { PG_PLAYING } from '../src/game/play/playground.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import { loadRecording, loadScript } from '../tools/lib/compare.ts';
import { frameHash, startSession } from '../tools/lib/node-host.ts';

/** Same pixels. */
function same(a: Uint32Array, b: Uint32Array): boolean {
  return Buffer.compare(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), new Uint8Array(b.buffer, b.byteOffset, b.byteLength)) === 0;
}

/**
 * Replays `name` from its first frame, with pictures between frames drawn after every `every`-th frame (at
 * `alpha`, and at the very end of the way): the frames must still be the original's (pictures and random
 * numbers), drawing a picture must leave the frame as it was, and the picture at the end of the way must be the
 * frame.
 */
function replayWithPictures(name: string, alpha: number, every: number) {
  const script = loadScript(name);
  const rec = loadRecording(script.name ?? name)!;
  delete script.enterGame;
  delete script.enterState;
  const ref = new Map<number, [string, number]>();
  for (const [f, h, r] of rec.hashes) ref.set(f, [h, r]);
  const s = startSession(script, {}, {}, rec.reseeds);
  const different: number[] = [];
  const notTheFrame: number[] = [];
  const frame = new Uint32Array(800 * 600);
  let randOutOfStep = -1;
  let compared = 0;
  let drawn = 0;
  while (s.step()) {
    const app = s.app;
    if (s.frame % every === 0) {
      frame.set(app.backBuffer.pixels);
      // the slide at an even speed is the one thing these pictures show elsewhere than the frames do
      app.between.evenSlides = false;
      const end = app.pictureBetween(1 - 1e-9);
      app.between.evenSlides = true;
      if (end !== app.backBuffer) {
        drawn++;
        if (!same(end.pixels, frame)) notTheFrame.push(s.frame);
      }
      app.pictureBetween(alpha + (s.frame % 5) * 0.1);
      if (!same(app.backBuffer.pixels, frame)) notTheFrame.push(s.frame);
    }
    const r = ref.get(s.frame);
    if (!r) continue;
    if (randOutOfStep < 0 && r[1] !== app.rng.calls) randOutOfStep = s.frame;
    // the picture's fingerprint on every tenth frame (a change of the game's state would show from then on)
    if (s.frame % 10 !== 9) continue;
    compared++;
    if (r[0] !== frameHash(app.backBuffer)) different.push(s.frame);
  }
  return { compared, different, randOutOfStep, notTheFrame, drawn };
}

describe('pictures between two frames change nothing of the game', () => {
  // menus with panels opening and the cursor bug, play with slides, falling parts, particles, bombs, flashers,
  // teasing capsules, the paused field's stars, the ending's stars and bugs, the fades between them
  for (const name of ['menu-tour-en', 'game-move-a', 'game-bomber-a', 'game-teaser-a', 'game-pause-a', 'scene-final']) {
    it(`${name}: the frames stay the original's, and a picture at the end of the way is the frame`, () => {
      const r = replayWithPictures(name, 0.17, 3);
      expect(r.compared).toBeGreaterThan(20);
      expect(r.drawn).toBeGreaterThan(30);
      expect(r.different).toEqual([]);
      expect(r.randOutOfStep).toBe(-1);
      expect(r.notTheFrame).toEqual([]);
    });
  }
});

/** A one-player game in play (corrections `legacy`), its falling capsule lying flat (main half on the left) at y 40. */
function flatCapsule() {
  const s = startSession({ name: 'between', seed: 5, steps: [], enterGame: { frame: 443, players: 1, mode: 0, startLevel: 1 } }, { fixes: fixesFrom('legacy') });
  const app = s.app;
  const game = app.state as unknown as TheGame;
  for (let f = 0; f < 2000 && game.pg[0].state !== PG_PLAYING; f++) {
    if (f === 40) app.onKeyDown(VK.RETURN);
    app.frame();
  }
  const cap = game.pg[0].capsule;
  cap.o = 1;
  cap.y = 40;
  cap.updateSrcRects();
  cap.computeLandingY();
  return { app, game, cap };
}

/** The left edge of the capsule in the field (the field starts at x 232 of the screen), on row `y` of the screen. */
function leftEdge(pic: { pixels: Uint32Array }, y: number): number {
  for (let x = 232 + 24; x < 232 + 312; x++) if (pic.pixels[y * 800 + x] !== 0) return x - 232;
  return -1;
}

/** The top edge of the capsule in the field, in column `x` of the field (the bugs are far below). */
function topEdge(pic: { pixels: Uint32Array }, x: number): number {
  for (let y = 0; y < 300; y++) if (pic.pixels[y * 800 + 232 + x] !== 0) return y;
  return -1;
}

describe('pictures between two frames show the moving things in between', () => {
  it('a capsule sliding sideways: at the point between its exact places in the two frames, truncated as the original draws', () => {
    const { app, cap } = flatCapsule();
    app.frame();
    app.keyboard.device[DIK.LEFT] = 0x80;
    const before = cap.x;
    app.frame();
    const now = cap.x;
    expect(before - now).toBeGreaterThan(4);
    const row = ftol(cap.y) + 12;
    expect(leftEdge(app.backBuffer, row)).toBe(ftol(now));
    app.between.evenSlides = false;
    for (const a of [0.5, 0.2, 0.7]) expect(leftEdge(app.pictureBetween(a), row)).toBe(ftol(before + (now - before) * a));
    app.between.evenSlides = true;
  });

  it('a falling capsule: every picture shows the whole pixel of its exact place at that moment, never two steps running at 80 pixels a second on a 165 Hz screen', () => {
    const { app, cap } = flatCapsule();
    cap.setSpeedLevel(2); // 80 pixels a second: 1.33 a frame, drawn 1, 1, then 2 pixels further in the frames
    app.frame();
    const col = ftol(cap.x) + 12;
    const shown: number[] = [];
    const STEP = 1000 / 60;
    let frameTime = 0;
    let before = cap.y;
    let now = cap.y;
    for (let r = 0; r < 120; r++) {
      const t = (r * 1000) / 165;
      while (frameTime < t) {
        app.frame();
        before = now;
        now = cap.y;
        frameTime += STEP;
      }
      const a = 1 - (frameTime - t) / STEP;
      const y = topEdge(app.pictureBetween(a), col);
      expect(y).toBe(ftol(a >= 1 - 1e-6 ? now : before + (now - before) * a));
      shown.push(y);
    }
    const steps = shown.slice(1).map((y, i) => y - shown[i]);
    expect(Math.max(...steps)).toBe(1);
    expect(steps.some((d, i) => d === 1 && steps[i + 1] === 1)).toBe(false);
  });

  it('a held slide shows at an even speed between frames: 4.8 pixels a frame, five frames a column, as the frames', () => {
    const { app, cap } = flatCapsule();
    app.frame();
    app.keyboard.device[DIK.LEFT] = 0x80;
    const start = ftol(cap.x);
    const seen: number[] = [];
    const frames: number[] = [];
    for (let f = 1; f <= 10; f++) {
      app.frame();
      frames.push(start - ftol(cap.x));
      const row = ftol(cap.y) + 12;
      for (const a of [0.25, 0.5, 0.75, 0.999]) seen.push(start - leftEdge(app.pictureBetween(a), row));
    }
    // the frames: 5.33 pixels four times (drawn at whole pixels), then the snap onto the column: 24 and 48 pixels
    // after 5 and 10 frames
    expect([frames[4], frames[9]]).toEqual([24, 48]);
    expect(frames.map((v, i) => v - (i ? frames[i - 1] : 0))).toEqual([6, 5, 5, 6, 2, 6, 5, 5, 6, 2]);
    // between them: even steps of 1.2 pixels (4.8 a frame), rounded
    const steps = seen.map((v, i) => v - (i ? seen[i - 1] : 0));
    expect(Math.min(...steps.slice(1))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps.slice(1))).toBeLessThanOrEqual(2);
    expect(seen[19]).toBe(24);
    expect(seen[39]).toBe(48);
  });
});

/**
 * What the screen makes of a picture and its lifts at whole pixels: the picture with what is under each lifted
 * capsule, the capsule's patch laid over it where the picture has it drawn (inside its clip). It must be the picture.
 */
function composeAtDrawn(picture: Surface, lifts: readonly Lift[]): Uint32Array {
  const out = picture.pixels.slice();
  for (const l of lifts) {
    const w = l.region.right - l.region.left;
    for (let y = l.region.top, i = 0; y < l.region.bottom; y++, i += w) out.set(l.under.subarray(i, i + w), y * 800 + l.region.left);
    for (let y = 0; y < l.h; y++) {
      for (let x = 0; x < l.w; x++) {
        const v = l.pixels[y * l.w + x];
        const sx = l.drawnX + x;
        const sy = l.drawnY + y;
        if (v !== CLEAR && sx >= l.clip.left && sx < l.clip.right && sy >= l.clip.top && sy < l.clip.bottom) out[sy * 800 + sx] = v;
      }
    }
  }
  return out;
}

describe('the falling capsule shown apart, at its exact place (lifting)', () => {
  // one player, a Bomber and its bombs, teasing capsules, two players
  for (const name of ['game-move-a', 'game-bomber-a', 'game-teaser-a', 'game-2p-a']) {
    it(`${name}: the frames stay the original's; the picture without the capsule and the capsule over it give the picture back`, () => {
      const script = loadScript(name);
      const rec = loadRecording(script.name ?? name)!;
      delete script.enterGame;
      delete script.enterState;
      const ref = new Map<number, [string, number]>();
      for (const [f, h, r] of rec.hashes) ref.set(f, [h, r]);
      const s = startSession(script, {}, {}, rec.reseeds);
      s.app.between.lifting = true;
      const different: number[] = [];
      const notBack: number[] = [];
      let lifted = 0;
      let twice = 0;
      let off = 0;
      let randOutOfStep = -1;
      while (s.step()) {
        const app = s.app;
        const check = (pic: Surface) => {
          const lifts = app.between.lifts;
          lifted += lifts.length;
          if (lifts.length === 2) twice++;
          // the exact place is within a pixel of where the capsule is drawn; sideways, a slide at an even speed is
          // up to 2.13 pixels more (src/game/play/capsule.ts drawCapsule)
          for (const l of lifts) if (Math.abs(l.x - l.drawnX) >= 3.2 || Math.abs(l.y - l.drawnY) >= 1) off++;
          if (lifts.length && !same(composeAtDrawn(pic, lifts), pic.pixels)) notBack.push(s.frame);
        };
        check(app.backBuffer);
        if (s.frame % 3 === 0) check(app.pictureBetween(0.2 + (s.frame % 7) * 0.1));
        const r = ref.get(s.frame);
        if (!r) continue;
        if (randOutOfStep < 0 && r[1] !== app.rng.calls) randOutOfStep = s.frame;
        if (s.frame % 10 === 9 && r[0] !== frameHash(app.backBuffer)) different.push(s.frame);
      }
      expect(lifted).toBeGreaterThan(200);
      if (name === 'game-2p-a') expect(twice).toBeGreaterThan(1000);
      expect(off).toBe(0);
      expect(notBack).toEqual([]);
      expect(different).toEqual([]);
      expect(randOutOfStep).toBe(-1);
    });
  }

  it('a lifted capsule is at its exact place: a fall of 1.33 pixels a frame, a slide of 4.8', () => {
    const { app, cap } = flatCapsule();
    app.between.lifting = true;
    cap.setSpeedLevel(2);
    app.frame();
    app.frame();
    const y0 = cap.y;
    const l0 = app.between.lifts[0];
    // the patch has a border of one pixel around the capsule; the field is at x 232 of the screen
    expect(l0.y + 1).toBeCloseTo(y0, 5);
    expect(l0.x + 1 - 232).toBeCloseTo(cap.x, 5);
    app.frame();
    expect(app.between.lifts[0].y - l0.y).toBeCloseTo(cap.y - y0, 5);
    expect(cap.y - y0).toBeCloseTo(4 / 3, 4);
    app.keyboard.device[DIK.LEFT] = 0x80;
    const xs: number[] = [];
    for (let f = 0; f < 5; f++) {
      app.frame();
      xs.push(app.between.lifts[0].x + 1 - 232);
    }
    const start = xs[0] + 4.8;
    xs.forEach((x, i) => expect(x).toBeCloseTo(start - 4.8 * (i + 1), 4));
    expect(xs[4]).toBe(ftol(xs[4]));
  });

  it('nothing is lifted when something is drawn over the capsule afterwards (the pause panel)', () => {
    const { app, game, cap } = flatCapsule();
    app.between.lifting = true;
    // the column with the most room below, the capsule at y 220 of the screen: the pause panel (350 x 180 in the
    // middle of the screen, y 210 to 390) covers it once open
    let best = 1;
    let deepest = 0;
    for (let c = 1; c <= 11; c++) {
      cap.x = 24 * c;
      cap.computeLandingY();
      if (cap.landY > deepest) [best, deepest] = [c, cap.landY];
    }
    expect(deepest).toBeGreaterThan(250);
    cap.x = 24 * best;
    cap.y = 220;
    cap.computeLandingY();
    app.frame();
    expect(app.between.lifts.length).toBe(1);
    app.onKeyDown(VK.ESCAPE);
    for (let f = 0; f < 60; f++) app.frame();
    expect(game.dlgPause).not.toBeNull();
    expect(app.between.lifts.length).toBe(0);
  });
});

describe('pictures between two frames change nothing with the corrections on either', () => {
  for (const [fixes, name] of [['reloaded', 'game-teaser-a'], ['legacy', 'game-mash-b'], ['reloaded', 'menu-tour-de']] as const) {
    it(`${fixes}, ${name}: the same frames with and without pictures between them`, () => {
      const play = (pictures: boolean): string[] => {
        const script = loadScript(name);
        delete script.enterGame;
        delete script.enterState;
        const s = startSession(script, { fixes: fixesFrom(fixes) });
        const out: string[] = [];
        while (s.step()) {
          if (pictures && s.frame % 2 === 0) {
            s.app.pictureBetween(0.3 + (s.frame % 7) * 0.1);
            s.app.between.evenSlides = !s.app.between.evenSlides;
          }
          if (s.frame % 10 === 9) out.push(frameHash(s.app.backBuffer) + ' ' + s.app.rng.calls);
        }
        return out;
      };
      const plain = play(false);
      expect(plain.length).toBeGreaterThan(50);
      expect(play(true)).toEqual(plain);
    });
  }
});
