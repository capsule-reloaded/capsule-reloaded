// The daily challenge, the modern pause menu, bots in a local game and the demo of the main menu (the default
// page, `/`).

import { expect, test, type Page } from '@playwright/test';

interface C {
  page: {
    phase: string;
    menus: { screen: string; isOpen: boolean } | null;
    startDemo(): void;
  };
  game: { state: { id: number; acceptsJoyNav(): number } | null; match: { players: number; mode: number; seed?: number; sameDraw?: boolean; levels: number[] } | null; ticks: number };
}

const info = (page: Page) =>
  page.evaluate(() => {
    const c = (window as unknown as { __capsule: C }).__capsule;
    const p = c.page;
    const s = c.game.state;
    return {
      phase: p.phase,
      screen: p.menus && p.menus.isOpen ? p.menus.screen : '',
      state: s ? s.id : 0,
      dialog: !!s && s.acceptsJoyNav() !== 0,
      match: c.game.match ? { ...c.game.match, levels: [...c.game.match.levels] } : null,
      ticks: c.game.ticks,
    };
  });

async function onScreen(page: Page, screen: string): Promise<void> {
  await expect.poll(async () => (await info(page)).screen, { timeout: 20_000 }).toBe(screen);
  await page.waitForTimeout(350);
}

async function key(page: Page, k: string, wait = 200): Promise<void> {
  await page.keyboard.press(k);
  await page.waitForTimeout(wait);
}

async function home(page: Page): Promise<void> {
  await page.goto('./');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: C }).__capsule?.page);
  await page.waitForTimeout(600);
  await key(page, 'Space');
  await onScreen(page, 'home');
}

/** Into the game: GET READY closed (Enter), play under way. */
async function playing(page: Page): Promise<void> {
  await expect.poll(async () => (await info(page)).state, { timeout: 10_000 }).toBe(2);
  await expect.poll(async () => (await info(page)).dialog, { timeout: 10_000 }).toBe(true);
  await key(page, 'Enter', 700);
  await expect.poll(async () => (await info(page)).dialog, { timeout: 10_000 }).toBe(false);
}

test('the daily challenge: the same seeded game, kept on the device, left by the pause menu', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await home(page);
  await page.locator('.daily-tile').click();
  await onScreen(page, 'daily');
  await page.locator('.daily .btn.primary').click();
  await expect.poll(async () => (await info(page)).phase).toBe('match');
  const m = (await info(page)).match!;
  expect(m).toMatchObject({ players: 1, mode: 1, sameDraw: true });
  expect(typeof m.seed).toBe('number');
  // the same day, the same seed and level: what dailyOf gives
  const day = Math.floor(Date.now() / 86400000);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('capsule.modern.daily') ?? '{}'))).toMatchObject({ day, attempts: 1, streak: 1, lastDay: day });
  await playing(page);
  // Esc: the modern pause menu; Leave the match (asked first): back to the daily screen
  await key(page, 'Escape', 600);
  await onScreen(page, 'pause');
  await page.locator('.pause-actions .btn.danger').click();
  await page.locator('.modal .btn.danger').click();
  await onScreen(page, 'daily');
  expect(errors).toEqual([]);
});

test('the pause menu: the game waits underneath, Continue goes on, Start again starts over', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await home(page);
  await key(page, 'Enter');
  await onScreen(page, 'local');
  await key(page, 'Enter');
  await expect.poll(async () => (await info(page)).phase).toBe('match');
  await playing(page);
  await key(page, 'Escape', 600);
  await onScreen(page, 'pause');
  // no frame of the game runs while it is open
  const t0 = (await info(page)).ticks;
  await page.waitForTimeout(700);
  expect((await info(page)).ticks).toBe(t0);
  // the game's own pause panel did not open
  expect(await page.evaluate(() => (window as unknown as { __capsule: { game: { paused(): boolean } } }).__capsule.game.paused())).toBe(false);
  // Continue (it has the focus)
  await key(page, 'Enter', 600);
  expect((await info(page)).screen).toBe('');
  await expect.poll(async () => (await info(page)).ticks).toBeGreaterThan(t0);
  // Start again: GET READY of a new match
  await key(page, 'Escape', 600);
  await onScreen(page, 'pause');
  await page.locator('.pause-actions .btn').nth(1).click();
  await expect.poll(async () => (await info(page)).dialog, { timeout: 10_000 }).toBe(true);
  expect((await info(page)).phase).toBe('match');
  expect(errors).toEqual([]);
});

test('bots: one added in the local game plays its field', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await home(page);
  await key(page, 'Enter');
  await onScreen(page, 'local');
  await page.locator('.add-bot').first().click();
  await expect(page.locator('.pcard:not(.empty)')).toHaveCount(2);
  await expect(page.locator('.pcard .bot-face')).toHaveCount(1);
  // its difficulty: Hard
  await page.locator('.pcard:has(.bot-face) .stepper .arrow').nth(1).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('capsule.modern.lineup') ?? '{}').players)).toContain('cpu1.2');
  await page.locator('.topbar .btn.primary').click();
  await expect.poll(async () => (await info(page)).match?.players).toBe(2);
  await playing(page);
  // the bot's field: its capsule leaves the column it comes in (x 168) before it lands
  const moved = await page.evaluate(async () => {
    const g = (window as unknown as { __capsule: { game: { state: { pg: { capsule: { x: number; spawns: number } }[] } } } }).__capsule.game;
    for (let i = 0; i < 400; i++) {
      await new Promise((r) => setTimeout(r, 25));
      // (two players: the right field, player 2, is pg[0])
      const c = g.state.pg[0].capsule;
      if (c.x !== 168) return true;
    }
    return false;
  });
  expect(moved).toBe(true);
  expect(errors).toEqual([]);
});

test('the demo: bots play on the canvas; any key brings the main menu back without acting on it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await home(page);
  await page.evaluate(() => (window as unknown as { __capsule: C }).__capsule.page.startDemo());
  await expect.poll(async () => (await info(page)).phase).toBe('demo');
  expect((await info(page)).screen).toBe('demo');
  expect((await info(page)).match!.players).toBeGreaterThanOrEqual(2);
  const t0 = (await info(page)).ticks;
  await expect.poll(async () => (await info(page)).ticks).toBeGreaterThan(t0);
  // Enter would press Play on the main menu: it only ends the demo
  await key(page, 'Enter', 800);
  const after = await info(page);
  expect(after.phase).toBe('menus');
  expect(after.screen).toBe('home');
  await page.waitForTimeout(600);
  expect((await info(page)).screen).toBe('home');
  // a click too
  await page.evaluate(() => (window as unknown as { __capsule: C }).__capsule.page.startDemo());
  await expect.poll(async () => (await info(page)).phase).toBe('demo');
  await page.mouse.click(400, 300);
  await page.waitForTimeout(600);
  expect((await info(page)).screen).toBe('home');
  expect(errors).toEqual([]);
});
