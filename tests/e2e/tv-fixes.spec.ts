// What Erwin found on a Google TV Streamer (5 December 2026), checked in the browser:
//   - the 2008 mode's menus move with any controller, also when the box has a device of its own that shows up as
//     a gamepad (Google TV's "virtual-search") and with a third controller; that device is in no list of the
//     modern menus either;
//   - the end of the intro and the end of a match never make up the frames since the page opened (they did, in
//     one go: seconds after the intro, a minute after a long match on a TV box, with the music looping meanwhile);
//     no refresh makes more than a few frames, and no long task there.

import { expect, test, type Page } from '@playwright/test';

interface FakePad {
  id: string;
  index: number;
  connected: boolean;
  mapping: string;
  timestamp: number;
  axes: number[];
  buttons: { pressed: boolean; touched: boolean; value: number }[];
}

/** Gamepads that the test presses: `ids` in the browser's order. */
async function addPads(page: Page, ids: string[]): Promise<void> {
  await page.addInitScript((ids) => {
    const pads = ids.map((id, index) => ({
      id,
      index,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: null,
    }));
    (window as unknown as { __pads: typeof pads }).__pads = pads;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => pads });
  }, ids);
}

/** Press button `n` of fake gamepad `pad` for a moment. */
async function press(page: Page, pad: number, n: number, hold = 150): Promise<void> {
  const set = (on: boolean) =>
    page.evaluate(
      ([pad, n, on]) => {
        const p = (window as unknown as { __pads: FakePad[] }).__pads[pad as number];
        p.buttons[n as number] = { pressed: on as boolean, touched: on as boolean, value: on ? 1 : 0 };
        p.timestamp++;
      },
      [pad, n, on],
    );
  await set(true);
  await page.waitForTimeout(hold);
  await set(false);
  await page.waitForTimeout(250);
}

interface Classic {
  game: { state: { id: number; screen: number; menu: { sel: number; state: number } } | null; fadeState: number };
}

const menu = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as { __capsule: Classic }).__capsule.game.state;
    return s && s.menu ? { id: s.id, screen: s.screen, sel: s.menu.sel, open: s.menu.state === 0 } : null;
  });

/** Count the game frames made at each refresh of the screen, and the long tasks (from now on). */
async function watchFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __capsule: { shell: { step: () => void } }; __most: number; __long: number[] };
    const sh = w.__capsule.shell;
    const step = sh.step.bind(sh);
    let n = 0;
    w.__most = 0;
    w.__long = [];
    sh.step = () => {
      n++;
      step();
    };
    const loop = () => {
      w.__most = Math.max(w.__most, n);
      n = 0;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__long.push(Math.round(e.duration));
    }).observe({ type: 'longtask' });
  });
}

const frames = (page: Page) => page.evaluate(() => ({ most: (window as unknown as { __most: number }).__most, long: (window as unknown as { __long: number[] }).__long }));

const PAD_A = 0;
const PAD_B = 1;
const PAD_UP = 12;
const PAD_DOWN = 13;

test.describe('controllers of a TV box', () => {
  test('the 2008 menus move with any controller; the box\'s own device is no controller', async ({ page }) => {
    await addPads(page, ['virtual-search', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)']);
    await page.goto('./?classic');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
    // A of the first controller skips the intro; the main menu (or the language list of a first run)
    for (let i = 0; i < 20 && (await menu(page))?.id !== 1; i++) await press(page, 1, PAD_A);
    await expect.poll(async () => (await menu(page))?.open, { timeout: 20_000 }).toBe(true);
    // every controller moves the cursor: the first, the second (joystick 2) and a third one
    for (const pad of [1, 2, 3]) {
      const before = (await menu(page))!.sel;
      await press(page, pad, PAD_DOWN);
      await expect.poll(async () => (await menu(page))!.sel, { timeout: 5_000 }).not.toBe(before);
    }
    // the box's device does nothing: its "down" moves nothing
    const before = (await menu(page))!.sel;
    await press(page, 0, PAD_DOWN);
    await page.waitForTimeout(400);
    expect((await menu(page))!.sel).toBe(before);
    // back up to the first item (START GAME: another item could leave the page), the third controller chooses it,
    // the second goes back
    for (let i = 0; i < 8 && (await menu(page))!.sel !== 0; i++) await press(page, 1, PAD_UP);
    expect((await menu(page))!.sel).toBe(0);
    const screen = (await menu(page))!.screen;
    await press(page, 3, PAD_A);
    await expect.poll(async () => (await menu(page))!.screen, { timeout: 10_000 }).not.toBe(screen);
    await expect.poll(async () => (await menu(page))!.open, { timeout: 10_000 }).toBe(true);
    await press(page, 2, PAD_B);
    await expect.poll(async () => (await menu(page))!.screen, { timeout: 10_000 }).toBe(screen);
  });

  test('the modern menus list the controllers, never the box\'s own device', async ({ page }) => {
    await addPads(page, ['virtual-search', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)']);
    await page.goto('./');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: { page?: unknown } }).__capsule?.page);
    const listed = await page.evaluate(async () => {
      // (the dev server's module, the one the menus use)
      const path = '/src/input/gamepads.ts';
      const m = (await import(/* @vite-ignore */ path)) as { connectedPads(): Gamepad[] };
      return m.connectedPads().map((p) => p.id);
    });
    expect(listed).toEqual(['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)']);
  });
});

test.describe('no catching up at once', () => {
  test('the intro gives way to the menus without making up the frames since the page opened', async ({ page }) => {
    await page.goto('./');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: { page?: unknown } }).__capsule?.page);
    await watchFrames(page);
    // the page open a while (the intro plays), then the intro ends
    await page.waitForTimeout(5000);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => (window as unknown as { __capsule: { page: { phase: string } } }).__capsule.page.phase === 'menus');
    await page.waitForTimeout(1000);
    const f = await frames(page);
    // (the page catches up 100 ms at most after a slow moment: 7 frames; before the fix: 300 here)
    expect(f.most).toBeLessThanOrEqual(7);
  });

  test('a match that ends goes to its result screen at once, without a long task', async ({ page }) => {
    await page.goto('./');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: { page?: unknown } }).__capsule?.page);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => (window as unknown as { __capsule: { page: { phase: string } } }).__capsule.page.phase === 'menus');
    // a game alone of one player who drops every capsule at once: game over soon
    await page.evaluate(() => {
      const p = (window as unknown as { __capsule: { page: { startLocal: (s: object) => void } } }).__capsule.page;
      p.startLocal({ players: ['kb-arrows'], mode: 0, levels: [1], roundsToWin: 1, sameDraw: false });
    });
    await page.waitForTimeout(500);
    await watchFrames(page);
    await page.keyboard.down('ArrowDown');
    const shown = Date.now();
    // the game's panels (GET READY, then GAME OVER) closed with Enter as they come
    for (let i = 0; i < 200; i++) {
      const s = await page.evaluate(() => {
        const c = (window as unknown as { __capsule: { page: { phase: string; menus: { screen: string } | null }; game: { state: { acceptsJoyNav(): number } | null } } }).__capsule;
        return { phase: c.page.phase, dialog: !!c.game.state && c.game.state.acceptsJoyNav() !== 0, screen: c.page.menus?.screen };
      });
      if (s.phase === 'menus') break;
      if (s.dialog) {
        await page.keyboard.up('ArrowDown');
        await page.keyboard.press('Enter');
        await page.keyboard.down('ArrowDown');
      }
      await page.waitForTimeout(300);
    }
    await page.keyboard.up('ArrowDown');
    expect(Date.now() - shown).toBeLessThan(90_000);
    await expect.poll(() => page.evaluate(() => (window as unknown as { __capsule: { page: { menus: { screen: string } } } }).__capsule.page.menus.screen)).toBe('result');
    await page.waitForTimeout(500);
    const f = await frames(page);
    expect(f.most).toBeLessThanOrEqual(7);
    // (a desktop: no task anywhere near the seconds a TV box took; generous for a busy machine)
    expect(Math.max(0, ...f.long)).toBeLessThan(400);
  });
});
