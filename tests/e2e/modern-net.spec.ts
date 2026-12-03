// A network game on the modern page: two browsers on one dev server meet through its relay (?relay=local), one
// creates a game, the other joins with the link, says it is ready, the host starts a two-player match, both play
// a moment, the host pauses (the pause panel opens for everybody) and leaves to the menus: both are back in the
// lobby; the guest's Back leaves the room, then closes the session.

import { expect, test, type Page } from '@playwright/test';

interface C {
  page: { phase: string; menus: { screen: string; isOpen: boolean } | null };
  game: { state: { id: number; acceptsJoyNav(): number } | null; match: { players: number } | null };
}

const info = (page: Page) =>
  page.evaluate(() => {
    const c = (window as unknown as { __capsule?: C }).__capsule;
    if (!c || !c.page) return { phase: 'none', screen: '', state: 0, dialog: false, players: 0 };
    const s = c.game.state;
    return {
      phase: c.page.phase,
      screen: c.page.menus && c.page.menus.isOpen ? c.page.menus.screen : '',
      state: s ? s.id : 0,
      dialog: !!s && s.acceptsJoyNav() !== 0,
      players: c.game.match ? c.game.match.players : 0,
    };
  });

async function past(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: C }).__capsule?.page);
  await page.waitForTimeout(500);
  await page.keyboard.press('Space');
}

test('a two-player network match between two pages', async ({ browser }) => {
  test.setTimeout(240_000);
  const a = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const b = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  const errors: string[] = [];
  for (const p of [a, b]) p.on('pageerror', (e) => errors.push(String(e)));
  // the host
  await past(a, './?relay=local');
  await expect.poll(async () => (await info(a)).screen, { timeout: 20_000 }).toBe('home');
  await a.getByText('Friends anywhere', { exact: false }).click();
  await expect.poll(async () => (await info(a)).screen).toBe('online');
  await a.getByRole('button', { name: 'Create a game' }).click();
  const code = a.locator('.code-big');
  await expect(code).toHaveText(/^[A-Z0-9]{6}$/, { timeout: 30_000 });
  const room = (await code.textContent())!.trim();
  // the guest, with the link
  await past(b, `./?relay=local&join=${room}`);
  await expect(b.locator('.code-big')).toHaveText(room, { timeout: 40_000 });
  await expect(a.locator('.lobby .pcard:not(.empty)')).toHaveCount(2, { timeout: 20_000 });
  await b.locator('.topbar .toggle').click();
  await a.waitForTimeout(1500);
  await a.locator('.topbar .btn.primary').click();
  for (const p of [a, b]) {
    await expect.poll(async () => (await info(p)).state, { timeout: 20_000 }).toBe(2);
    expect((await info(p)).players).toBe(2);
  }
  // GET READY: in a network match it waits for every player (MatchSetup.readyDelay): Enter on both
  await expect.poll(async () => (await info(b)).dialog, { timeout: 15_000 }).toBe(true);
  await a.keyboard.press('Enter');
  await b.keyboard.press('Enter');
  for (const p of [a, b]) await expect.poll(async () => (await info(p)).dialog, { timeout: 15_000 }).toBe(false);
  for (const k of ['ArrowLeft', 'Comma', 'ArrowDown']) {
    await a.keyboard.press(k);
    await b.keyboard.press(k);
    await a.waitForTimeout(150);
  }
  await a.waitForTimeout(1500);
  // the host pauses: the pause panel opens on both
  await a.keyboard.press('Escape');
  for (const p of [a, b]) await expect.poll(async () => (await info(p)).dialog, { timeout: 15_000 }).toBe(true);
  await a.keyboard.press('ArrowDown');
  await a.waitForTimeout(300);
  await a.keyboard.press('Enter');
  for (const p of [a, b]) {
    await expect.poll(async () => (await info(p)).phase, { timeout: 20_000 }).toBe('menus');
    await expect.poll(async () => (await info(p)).screen, { timeout: 10_000 }).toBe('online');
  }
  await expect(b.locator('.code-big')).toHaveText(room);
  // Back (Esc, a gamepad's B, the remote's Back) leaves the room as the top bar's Back does: the host sees the
  // guest go; Back again closes the session and goes home
  await b.keyboard.press('Escape');
  await expect(b.locator('.code-big')).toHaveCount(0, { timeout: 10_000 });
  await expect(a.locator('.lobby .pcard:not(.empty)')).toHaveCount(1, { timeout: 20_000 });
  await b.keyboard.press('Escape');
  await expect.poll(async () => (await info(b)).screen, { timeout: 10_000 }).toBe('home');
  expect(await b.evaluate(() => (window as unknown as { __capsule: { page: { online: { net: unknown; lobby: unknown } } } }).__capsule.page.online.net === null)).toBe(true);
  expect(errors).toEqual([]);
});
