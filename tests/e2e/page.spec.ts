// The page in a real browser: it starts, shows the game's picture pixel for pixel, and its own decoding of the
// game's files gives the same frames as the reference recordings of the original.

import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { compileScript, type Script } from '../../tools/lib/script.ts';

const ROOT = join(import.meta.dirname, '..', '..');

interface Meta {
  hashes: [number, string, number][];
}

function load(name: string): { script: Script; meta: Meta } {
  return {
    script: JSON.parse(readFileSync(join(ROOT, 'tools', 'ref', 'scripts', name + '.json'), 'utf8')) as Script,
    meta: JSON.parse(readFileSync(join(ROOT, 'ref', name, 'meta.json'), 'utf8')) as Meta,
  };
}

/** Play a reference script inside the page (on a game of its own, made from the files the page loaded). */
async function fingerprints(page: import('@playwright/test').Page, script: Script): Promise<string[]> {
  const c = compileScript(script);
  const run = { seed: Number(script.seed ?? 1), frames: c.last + 1, keys: Object.fromEntries(c.keys), msgs: Object.fromEntries(c.msgs) };
  return page.evaluate((r) => (window as unknown as { __capsule: { fingerprints: (x: typeof r) => string[] } }).__capsule.fingerprints(r), run);
}

test('the page starts and runs the game at sixty frames a second, in real time', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('./?classic');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  const read = () =>
    page.evaluate(() => {
      const c = (window as unknown as { __capsule: { game: { frameCount: number; nowMs: number } } }).__capsule;
      return { frames: c.game.frameCount, ms: c.game.nowMs, t: performance.now() };
    });
  await page.waitForTimeout(600);
  const a = await read();
  await page.waitForTimeout(1000);
  const b = await read();
  const seconds = (b.t - a.t) / 1000;
  // sixty frames a second, give or take a busy machine, each 1/60 s of the game's clock
  expect((b.frames - a.frames) / seconds).toBeGreaterThan(48);
  expect((b.frames - a.frames) / seconds).toBeLessThan(72);
  expect(Math.abs(b.ms - a.ms - ((b.frames - a.frames) * 1000) / 60)).toBeLessThan(2);
  expect(errors).toEqual([]);
});

test('on a 165 Hz screen: still sixty frames a second, and a picture at every refresh, most of them between two frames', async ({ page }) => {
  await page.goto('./?classic');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  await page.waitForTimeout(500);
  const r = await page.evaluate(async () => {
    interface Shell {
      tick: (t: number) => void;
      display: { present: (pic: unknown, overlay: unknown) => void };
    }
    const c = (window as unknown as { __capsule: { shell: Shell; game: { frameCount: number; backBuffer: unknown } } }).__capsule;
    // the page's own refreshes stop; the test gives it the refreshes of a 165 Hz screen for two seconds
    window.requestAnimationFrame = () => 0;
    await new Promise((done) => setTimeout(done, 100));
    let frames = 0;
    let shown = 0;
    let between = 0;
    c.shell.display.present = (pic) => {
      shown++;
      if (pic !== c.game.backBuffer) between++;
    };
    let t = performance.now() + 1000;
    // the page needs a few refreshes to measure the new screen's rate (it averages them)
    for (let i = 0; i < 100; i++) {
      t += 1000 / 165;
      c.shell.tick(t);
    }
    shown = 0;
    between = 0;
    const f0 = c.game.frameCount;
    for (let i = 0; i < 330; i++) {
      t += 1000 / 165;
      c.shell.tick(t);
    }
    frames = c.game.frameCount - f0;
    return { frames, shown, between };
  });
  expect(r.shown).toBe(330);
  expect(Math.abs(r.frames - 120)).toBeLessThanOrEqual(2);
  // about 2 refreshes in 3 fall between two frames (165 refreshes, 60 frames a second)
  expect(r.between).toBeGreaterThan(170);
});

// the intro and first menu; menus up to a two-player game; a one-player game played to GAME OVER; busy play
for (const name of ['intro', 'menu-start2p', 'game-over-a', 'game-mash-b']) {
  test(`the frames made in the browser are the original's (${name})`, async ({ page }) => {
    await page.goto('./?classic');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
    const { script, meta } = load(name);
    // from the first frame, through the menus (the scripts' short cuts are for the tests in Node)
    delete script.enterGame;
    delete script.enterState;
    const mine = await fingerprints(page, script);
    expect(meta.hashes.length).toBeGreaterThan(300);
    const different = meta.hashes.filter(([f, h]) => mine[f] !== h).map(([f]) => f);
    expect(different).toEqual([]);
  });
}

test.describe('a screen with two pixels to a pixel of the game', () => {
  test.use({ deviceScaleFactor: 2 });

  test('a capsule shown apart (a lift): where it is drawn, the screen shows the picture as it is; half a pixel lower, one screen pixel lower', async ({ page }) => {
    await page.goto('./?classic');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
    await page.evaluate(() => {
      const c = (window as unknown as { __capsule: { shell: { step: () => void }; game: { frameCount: number } } }).__capsule;
      (c.shell as unknown as { ended: boolean }).ended = true; // no more frames by themselves
      while (c.game.frameCount < 60) c.shell.step();
    });
    // a 10 x 10 square of a colour of its own at (300, 200) of the picture, shown as it is or lifted (moved by `dy`)
    const shot = async (dy: number | null) => {
      await page.evaluate((dy) => {
        interface Pic {
          pixels: Uint32Array;
          width: number;
          height: number;
        }
        const c = (window as unknown as { __capsule: { shell: { display: { present: (s: Pic, o: null, l: unknown[] | null) => void } }; game: { backBuffer: Pic } } }).__capsule;
        const pic = c.game.backBuffer;
        const region = { left: 300, top: 200, right: 310, bottom: 210 };
        const under = new Uint32Array(100);
        const drawn = new Uint32Array(100).fill(0xff8000);
        for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) under[y * 10 + x] = pic.pixels[(200 + y) * 800 + 300 + x];
        for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) pic.pixels[(200 + y) * 800 + 300 + x] = 0xff8000;
        const patch = new Uint32Array(144).fill(0xff000000);
        for (let y = 1; y < 11; y++) for (let x = 1; x < 11; x++) patch[y * 12 + x] = 0xff8000;
        const lift = { x: 299, y: 199 + (dy ?? 0), w: 12, h: 12, pixels: patch, clip: { left: 0, top: 0, right: 800, bottom: 600 }, region, drawn, under, drawnX: 299, drawnY: 199 };
        c.shell.display.present(pic, null, dy === null ? null : [lift]);
        for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) pic.pixels[(200 + y) * 800 + 300 + x] = under[y * 10 + x];
      }, dy);
      await page.waitForTimeout(150);
      return PNG.sync.read(await page.locator('#game').screenshot());
    };
    const plain = await shot(null);
    const atDrawn = await shot(0);
    const lower = await shot(0.5);
    expect([plain.width, plain.height]).toEqual([1600, 1200]);
    let differ = 0;
    for (let i = 0; i < plain.data.length; i += 4) {
      for (let k = 0; k < 3; k++) if (Math.abs(plain.data[i + k] - atDrawn.data[i + k]) > 2) differ++;
    }
    expect(differ).toBe(0);
    // the square's top edge, in screen column 610 (game column 305): the first row mostly orange
    const top = (png: PNG): number => {
      for (let y = 380; y < 440; y++) {
        const i = (y * png.width + 610) * 4;
        if (png.data[i] > 200 && png.data[i + 1] > 100 && png.data[i + 1] < 160 && png.data[i + 2] < 60) return y;
      }
      return -1;
    };
    expect(top(plain)).toBe(400);
    expect(top(lower)).toBe(401);
  });
});

test('what the screen shows is the game\'s picture, pixel for pixel', async ({ page }) => {
  await page.goto('./?classic');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  // stop the game on one frame, read its picture, and compare it with a screenshot of the canvas (800 x 600 at 1:1)
  const game = await page.evaluate(() => {
    const c = (window as unknown as { __capsule: { shell: { step: () => void; display: { present: (s: unknown) => void } }; game: { backBuffer: { pixels: Uint32Array }; frameCount: number } } }).__capsule;
    (c.shell as unknown as { ended: boolean }).ended = true; // no more frames by themselves
    while (c.game.frameCount < 120) c.shell.step();
    c.shell.display.present(c.game.backBuffer);
    return Array.from(c.game.backBuffer.pixels);
  });
  await page.waitForTimeout(200);
  const shot = PNG.sync.read(await page.locator('#game').screenshot());
  expect([shot.width, shot.height]).toEqual([800, 600]);
  let bad = 0;
  for (let i = 0; i < game.length; i++) {
    const v = game[i];
    if (shot.data[i * 4] !== ((v >>> 16) & 0xff) || shot.data[i * 4 + 1] !== ((v >>> 8) & 0xff) || shot.data[i * 4 + 2] !== (v & 0xff)) bad++;
  }
  expect(bad).toBe(0);
});
