// The page keeps what the Windows game kept in files: the chosen language (Languages/lang.cfg) and the settings
// (Settings.dat), in the browser's storage. A browser's very first visit is a first run: in one of the game's
// seven languages it starts in that language at the main menu (correction `browserLanguage`), in another one the
// language list comes first. After a reload the main menu comes first, in the chosen language, with the settings
// as they were.

import { expect, test, type Page } from '@playwright/test';

interface C {
  game: {
    state: { id: number; screen?: number; menu?: { state: number; getSliderValue(i: number): number } } | null;
    language: { current: number };
    settings: { volume: number };
  };
}

const look = (page: Page) =>
  page.evaluate(() => {
    const g = (window as unknown as { __capsule: C }).__capsule.game;
    const s = g.state;
    return { id: s ? s.id : 0, screen: s?.screen ?? 0, menu: s?.menu ? s.menu.state : -1, language: g.language.current, volume: g.settings.volume };
  });

/** Wait until the menu shows `screen` with its panel fully open. */
async function at(page: Page, screen: number): Promise<void> {
  await expect.poll(async () => { const i = await look(page); return i.id === 1 && i.screen === screen && i.menu === 0; }, { timeout: 20_000 }).toBe(true);
}

test.describe('a browser in a language the game does not have', () => {
  test.use({ locale: 'ja-JP' });

test('the language and the settings are kept when the page is opened again', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('./?classic');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  // first visit: the language list (screen 15); the third language of the list
  await at(page, 15);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await at(page, 1);
  expect((await look(page)).language).toBe(2);
  // SETTINGS (third item), SOUNDS (first), the volume slider a little to the right, Enter
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(150);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await at(page, 11);
  await page.keyboard.press('Enter');
  await at(page, 12);
  const before = (await look(page)).volume;
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(400);
  await page.keyboard.up('ArrowRight');
  await page.keyboard.press('Enter');
  await at(page, 11);
  const volume = (await look(page)).volume;
  expect(volume).toBeGreaterThan(before);
  // the page is opened again (a reload hides the page first: that is when the settings are saved)
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  await at(page, 1);
  const again = await look(page);
  expect(again.language).toBe(2);
  expect(again.volume).toBe(volume);
  expect(errors).toEqual([]);
});
});

test.describe('a German browser', () => {
  test.use({ locale: 'de-DE' });

  test('starts in German at the main menu, and stays German when the page is opened again', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('./?classic');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
    // the first menu that opens is the main menu (no language list), in German (language 3)
    await expect.poll(async () => { const i = await look(page); return i.id === 1 && i.menu === 0; }, { timeout: 20_000 }).toBe(true);
    expect(await look(page)).toMatchObject({ screen: 1, language: 3 });
    const title = await page.evaluate(() => (window as unknown as { __capsule: { game: { language: { get(i: number): string } } } }).__capsule.game.language.get(24));
    expect(title).toBe('SPIEL ANFANGEN');
    await page.reload();
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
    await at(page, 1);
    expect((await look(page)).language).toBe(3);
    expect(errors).toEqual([]);
  });
});
