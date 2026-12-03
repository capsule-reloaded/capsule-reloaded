// Same bugs and capsules for everyone (MatchSetup.sameDraw; correction `sameDrawOption`): the toggle of the modern
// local game screen, and the item under the start levels of the original menus' two-player setup (`?classic`; not in
// the 2008 mode). Both fields of the game get the same bugs and the same next capsule.

import { expect, test, type Page } from '@playwright/test';

interface Field {
  grid: ({ id: number } | null | number)[];
  nextColorA: number;
  nextColorB: number;
  nextOrient: number;
  sameDraw: boolean;
}
interface C {
  page: { phase: string; menus: { screen: string; isOpen: boolean } | null } | null;
  game: {
    state: { id: number; screen?: number; menu?: { state: number; sliders: unknown[]; getSliderValue(i: number): number }; pg?: Field[] } | null;
    match: { players: number; sameDraw?: boolean } | null;
    settings: { sameDraw: boolean };
    sameDrawOn(): boolean;
  };
}

/** What both fields of the running game got: equal or not, and whether they draw from their own numbers. */
const fields = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __capsule: C }).__capsule.game;
    const pg = g.state?.pg ?? [];
    const key = (f: Field) =>
      JSON.stringify([f.grid.map((c) => (c && typeof c === 'object' ? c.id >>> 0 : 0)), f.nextColorA, f.nextColorB, f.nextOrient]);
    return { on: g.sameDrawOn(), own: pg.map((f) => f.sameDraw), same: pg.length === 2 && key(pg[0]) === key(pg[1]), match: g.match?.sameDraw ?? null };
  });

const look = (page: Page) =>
  page.evaluate(() => {
    const c = (window as unknown as { __capsule?: C }).__capsule;
    const s = c?.game.state;
    return { id: s ? s.id : 0, screen: s?.screen ?? 0, menu: s?.menu ? s.menu.state : -1, sliders: s?.menu ? s.menu.sliders.length : 0, menus: c?.page?.menus?.isOpen ? c.page.menus.screen : '' };
  });

async function key(page: Page, k: string, wait = 180): Promise<void> {
  await page.keyboard.press(k);
  await page.waitForTimeout(wait);
}

/** The original menus at `screen`, the panel fully open. */
async function at(page: Page, screen: number): Promise<void> {
  await expect.poll(async () => { const i = await look(page); return i.id === 1 && i.screen === screen && i.menu === 0; }, { timeout: 20_000 }).toBe(true);
}

test('the modern local game: the toggle, kept with the line-up, and the same bugs and capsules on both fields', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('./');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: C }).__capsule?.page);
  await page.waitForTimeout(600);
  await key(page, 'Space');
  await expect.poll(async () => (await look(page)).menus, { timeout: 20_000 }).toBe('home');
  await key(page, 'Enter', 400);
  await expect.poll(async () => (await look(page)).menus).toBe('local');
  // one player: no toggle; a second player joins with A
  await expect(page.locator('.local-rules .toggle.same-draw')).toHaveCount(0);
  await key(page, 'KeyA', 400);
  const toggle = page.locator('.local-rules .toggle.same-draw');
  await expect(toggle).toHaveCount(1);
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle).toHaveAttribute('aria-label', 'Same bugs and capsules for everyone');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  // (the line-up is saved after the click is handled: wait for it)
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('capsule.modern.lineup') ?? '{}').sameDraw)).toBe(true);
  await page.locator('.topbar .btn.primary').click();
  await expect.poll(async () => (await look(page)).id, { timeout: 10_000 }).toBe(2);
  const f = await fields(page);
  expect(f).toEqual({ on: true, own: [true, true], same: true, match: true });
  // the next visit: still on
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: C }).__capsule?.page);
  await page.waitForTimeout(600);
  await key(page, 'Space');
  await expect.poll(async () => (await look(page)).menus, { timeout: 20_000 }).toBe('home');
  await page.locator('.tile.big').click();
  await expect.poll(async () => (await look(page)).menus).toBe('local');
  await expect(page.locator('.local-rules .toggle.same-draw')).toHaveAttribute('aria-checked', 'true');
  expect(errors).toEqual([]);
});

/** ?classic or ?2008 from a first visit in English (the main menu first: browserLanguage) to the open two-player level screen. */
async function levelScreen(page: Page, query: string): Promise<void> {
  await page.goto(`./?${query}`);
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  await expect.poll(async () => { const i = await look(page); return i.id === 1 && (i.screen === 1 || i.screen === 15) && i.menu === 0; }, { timeout: 20_000 }).toBe(true);
  if ((await look(page)).screen === 15) await key(page, 'Enter');
  await at(page, 1);
  await key(page, 'Enter');
  await at(page, 2);
  await key(page, 'ArrowDown');
  await key(page, 'Enter');
  await at(page, 6);
  await key(page, 'Enter');
  await at(page, 5);
}

test('?classic: the item under the start levels turns the same draw on for the two-player game', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await levelScreen(page, 'classic');
  expect((await look(page)).sliders).toBe(3);
  // Up from the first slider: the switch; Right: ON
  await key(page, 'ArrowUp');
  // (a key held as a hand holds it: the sliders read the keys held at each frame)
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(120);
  await page.keyboard.up('ArrowRight');
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => (window as unknown as { __capsule: C }).__capsule.game.state!.menu!.getSliderValue(2))).toBe(1);
  await key(page, 'Enter');
  await expect.poll(async () => (await look(page)).id, { timeout: 10_000 }).toBe(2);
  const f = await fields(page);
  expect(f.on).toBe(true);
  expect(f.own).toEqual([true, true]);
  expect(await page.evaluate(() => (window as unknown as { __capsule: C }).__capsule.game.settings.sameDraw)).toBe(true);
  expect(errors).toEqual([]);
});

test('?2008: the original two-player level screen, without the item', async ({ page }) => {
  await levelScreen(page, '2008');
  expect((await look(page)).sliders).toBe(2);
});
