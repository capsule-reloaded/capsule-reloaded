// A person at the keyboard, in real time: from the first run's language list through the menus into a game,
// a capsule moved and dropped, pause, and back to the menu. Checks the page's own path for keys (events,
// message queue, the page's loop), which the frame comparisons do not use.

import { expect, test, type Page } from '@playwright/test';

// a browser language the game does not have: the first run opens the language list
test.use({ locale: 'ja-JP' });

interface G {
  game: {
    frameCount: number;
    state: {
      id: number;
      screen?: number;
      menu?: { state: number };
      pg?: { state: number; score: number; capsule: { x: number; y: number; active: number } }[];
      dlgReady?: unknown;
      dlgPause?: { state: number } | null;
    } | null;
    settings: { players: number };
  };
  backMeans: () => string;
}

const info = (page: Page) =>
  page.evaluate(() => {
    const c = (window as unknown as { __capsule: G }).__capsule;
    const s = c.game.state;
    return {
      id: s ? s.id : 0,
      screen: s?.screen ?? 0,
      menu: s?.menu ? s.menu.state : -1,
      pg: s?.pg ? s.pg[0].state : -1,
      x: s?.pg ? s.pg[0].capsule.x : 0,
      y: s?.pg ? s.pg[0].capsule.y : 0,
      paused: !!s?.dlgPause,
      back: c.backMeans(),
    };
  });

/** Wait until the menu shows `screen` with its panel fully open, then press `key`. */
async function onScreen(page: Page, screen: number, key: string): Promise<void> {
  await expect.poll(async () => { const i = await info(page); return i.id === 1 && i.screen === screen && i.menu === 0; }, { timeout: 20_000 }).toBe(true);
  await page.keyboard.press(key);
}

test('from the first menu into a game and back, with the keyboard', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('./?classic');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  // first run: the language list (screen 15), then the main menu (1), players (2), mode (3), start level (4)
  await onScreen(page, 15, 'Enter');
  await onScreen(page, 1, 'Enter');
  await onScreen(page, 2, 'Enter');
  await onScreen(page, 3, 'Enter');
  await onScreen(page, 4, 'Enter');
  // the game state, with GET READY
  await expect.poll(async () => (await info(page)).id, { timeout: 20_000 }).toBe(2);
  expect((await info(page)).back).toBe('back'); // a dialog is up: Back would close it
  await page.waitForTimeout(1500);
  await page.keyboard.press('Enter');
  // play: a capsule is falling
  await expect.poll(async () => (await info(page)).pg, { timeout: 20_000 }).toBe(0);
  expect((await info(page)).back).toBe('pause');
  await page.waitForTimeout(700);
  const before = await info(page);
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowLeft');
  const moved = await info(page);
  expect(moved.x).toBeLessThan(before.x);
  expect(moved.y).toBeGreaterThan(before.y);
  // Esc pauses; Esc again resumes
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await info(page)).paused, { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(800);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await info(page)).paused, { timeout: 10_000 }).toBe(false);
  await expect.poll(async () => (await info(page)).pg, { timeout: 10_000 }).toBe(0);
  // the page is hidden (another tab, the TV app in the background): no frame runs, and the game is paused when
  // the page is back, as the original pauses when it loses the screen
  const frames = () => page.evaluate(() => (window as unknown as { __capsule: G }).__capsule.game.frameCount);
  const visibility = (hidden: boolean) =>
    page.evaluate((h) => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await visibility(true);
  const f0 = await frames();
  await page.waitForTimeout(500);
  expect(await frames()).toBe(f0);
  expect((await info(page)).paused).toBe(true);
  await visibility(false);
  await expect.poll(async () => (await frames()) > f0 + 10, { timeout: 10_000 }).toBe(true);
  expect((await info(page)).paused).toBe(true);
  // the pause menu's second item leaves to the main menu
  await page.waitForTimeout(800);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await info(page)).id, { timeout: 20_000 }).toBe(1);
  expect(errors).toEqual([]);
});
