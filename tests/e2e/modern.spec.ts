// The modern page (the default page, `/`): the intro, then the modern menus; every screen reached with the
// keyboard alone and with a gamepad alone (a stand-in for the Gamepad API); local games of one and two players
// started from the menus, played for a while, paused, and left back to the menus.
//
// SHOTS=1 also writes a picture of every screen at 1920 x 1080 and 1280 x 720 into tmp/phase2/shots-menus.

import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';

interface Page2 {
  phase: string;
  menus: { screen: string; isOpen: boolean } | null;
  backMeans(): string;
}
interface C {
  page: Page2;
  game: { state: { id: number; acceptsJoyNav(): number } | null; match: { players: number } | null; backBuffer: { width: number; height: number } };
}

const info = (page: Page) =>
  page.evaluate(() => {
    const c = (window as unknown as { __capsule?: C }).__capsule;
    if (!c || !c.page) return { phase: 'none', screen: '', state: 0, dialog: false, back: '', players: 0, w: 0 };
    const p = c.page;
    const s = c.game.state;
    return {
      phase: p.phase,
      screen: p.menus && p.menus.isOpen ? p.menus.screen : '',
      state: s ? s.id : 0,
      dialog: !!s && s.acceptsJoyNav() !== 0,
      back: p.backMeans(),
      players: c.game.match ? c.game.match.players : 0,
      w: c.game.backBuffer.width,
    };
  });

/** Wait until the menus show `screen`. */
async function onScreen(page: Page, screen: string): Promise<void> {
  await expect.poll(async () => (await info(page)).screen, { timeout: 20_000 }).toBe(screen);
  await page.waitForTimeout(350);
}

async function key(page: Page, k: string, wait = 160): Promise<void> {
  await page.keyboard.press(k);
  await page.waitForTimeout(wait);
}

/** The page from the start, past the intro (a key skips it), at the main menu. */
async function home(page: Page): Promise<void> {
  await page.goto('./');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: C }).__capsule?.page);
  await page.waitForTimeout(600);
  await key(page, 'Space');
  await onScreen(page, 'home');
}

/** The modern pause menu with the keyboard: down to Leave the match, Enter, right to Leave in the question, Enter. */
async function leaveByPause(page: Page): Promise<void> {
  await key(page, 'ArrowDown', 250);
  await key(page, 'ArrowDown', 250);
  await key(page, 'Enter', 400);
  await key(page, 'ArrowRight', 250);
  await key(page, 'Enter', 400);
}

/** A gamepad of the standard mapping that the test presses (navigator.getGamepads answers it). */
async function addPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pad = {
      id: 'Test Gamepad (STANDARD GAMEPAD Vendor: 045e Product: 02ea)',
      index: 0,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
      vibrationActuator: null,
    };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    window.addEventListener('load', () => {
      const ev = new Event('gamepadconnected');
      (ev as unknown as { gamepad: unknown }).gamepad = pad;
      window.dispatchEvent(ev);
    });
  });
}

/** Press button `n` of the test gamepad for a moment. */
async function padPress(page: Page, n: number, hold = 120): Promise<void> {
  await page.evaluate((n) => {
    const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[]; timestamp: number } }).__pad;
    p.buttons[n] = { pressed: true, value: 1 } as never;
    p.timestamp++;
  }, n);
  await page.waitForTimeout(hold);
  await page.evaluate((n) => {
    const p = (window as unknown as { __pad: { buttons: { pressed: boolean; value: number }[]; timestamp: number } }).__pad;
    p.buttons[n] = { pressed: false, value: 0 } as never;
    p.timestamp++;
  }, n);
  await page.waitForTimeout(220);
}

const PAD_A = 0;
const PAD_B = 1;
const PAD_DOWN = 13;
const PAD_RIGHT = 15;

test('the intro, then the modern menus; every screen with the keyboard alone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await home(page);
  expect((await info(page)).back).toBe('back');
  // Play: the local game
  await key(page, 'Enter');
  await onScreen(page, 'local');
  await key(page, 'Escape');
  await onScreen(page, 'home');
  // the focus comes back where it was; down to Online
  await key(page, 'ArrowDown');
  await key(page, 'Enter');
  await onScreen(page, 'online');
  await key(page, 'Escape');
  await onScreen(page, 'home');
  // the row of small buttons: how to play, controls, best scores, options
  const row = ['howto', 'controls', 'scores', 'options'];
  await key(page, 'ArrowDown');
  for (let k = 0; k < 3; k++) await key(page, 'ArrowLeft');
  for (let i = 0; i < row.length; i++) {
    if (i) await key(page, 'ArrowRight');
    await key(page, 'Enter');
    await onScreen(page, row[i]);
    // back on the main menu, the focus is where it was
    await key(page, 'Escape');
    await onScreen(page, 'home');
  }
  expect(errors).toEqual([]);
});

test('every screen with a gamepad alone', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await addPad(page);
  await page.goto('./');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: C }).__capsule?.page);
  await page.waitForTimeout(600);
  // a button skips the intro
  await padPress(page, PAD_A);
  await onScreen(page, 'home');
  await padPress(page, PAD_A);
  await onScreen(page, 'local');
  await padPress(page, PAD_B);
  await onScreen(page, 'home');
  // down to Online (Daily challenge beside it), down to the row of small buttons (How to play, under Online), right
  // to Controls
  await padPress(page, PAD_DOWN);
  await padPress(page, PAD_DOWN);
  await padPress(page, PAD_RIGHT);
  await padPress(page, PAD_A);
  await onScreen(page, 'controls');
  await padPress(page, PAD_B);
  await onScreen(page, 'home');
  await padPress(page, PAD_RIGHT);
  await padPress(page, PAD_A);
  await onScreen(page, 'scores');
  await padPress(page, PAD_B);
  await onScreen(page, 'home');
  // the menus' gamepad moves are keys sent by the page itself, which no player holds (they come with no release)
  expect(await page.evaluate(() => (window as unknown as { __capsule: { page: { keys: { down: Set<string> } } } }).__capsule.page.keys.down.size)).toBe(0);
  expect(errors).toEqual([]);
});

test('a one-player game from the menus: played, paused, left back to the menus', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await home(page);
  await key(page, 'Enter');
  await onScreen(page, 'local');
  // the Start button has the focus
  await key(page, 'Enter');
  await expect.poll(async () => (await info(page)).phase).toBe('match');
  await expect.poll(async () => (await info(page)).state, { timeout: 10_000 }).toBe(2);
  expect((await info(page)).players).toBe(1);
  expect((await info(page)).w).toBe(800);
  // GET READY: Enter starts; then some moves
  await expect.poll(async () => (await info(page)).dialog, { timeout: 10_000 }).toBe(true);
  await key(page, 'Enter', 600);
  await expect.poll(async () => (await info(page)).dialog, { timeout: 10_000 }).toBe(false);
  expect((await info(page)).back).toBe('pause');
  for (const k of ['ArrowLeft', 'Comma', 'ArrowRight', 'ArrowRight', 'Period', 'ArrowDown']) await key(page, k, 120);
  await page.waitForTimeout(1200);
  // pause: the modern pause menu (the game's own panel stays for the 2008 pages and network matches)
  await key(page, 'Escape', 600);
  await onScreen(page, 'pause');
  expect((await info(page)).back).toBe('back');
  // Leave the match, asked first (the question's focus is on Keep playing)
  await leaveByPause(page);
  await expect.poll(async () => (await info(page)).phase, { timeout: 15_000 }).toBe('menus');
  await onScreen(page, 'home');
  expect(errors).toEqual([]);
});

test('two players join with their keys and play side by side', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await home(page);
  await key(page, 'Enter');
  await onScreen(page, 'local');
  // A is a key of the left keyboard set: a second player joins with it
  await key(page, 'KeyA', 400);
  await expect(page.locator('.pcard:not(.empty)')).toHaveCount(2);
  await page.locator('.topbar .btn.primary').click();
  await expect.poll(async () => (await info(page)).state, { timeout: 10_000 }).toBe(2);
  expect((await info(page)).players).toBe(2);
  await expect.poll(async () => (await info(page)).dialog, { timeout: 10_000 }).toBe(true);
  await key(page, 'Enter', 600);
  for (const k of ['KeyS', 'ArrowLeft', 'KeyA', 'Comma', 'KeyD', 'ArrowDown']) await key(page, k, 120);
  await page.waitForTimeout(1500);
  await key(page, 'Escape', 600);
  await onScreen(page, 'pause');
  await leaveByPause(page);
  await expect.poll(async () => (await info(page)).phase, { timeout: 15_000 }).toBe('menus');
  // Play again keeps the line-up: two players
  await onScreen(page, 'home');
  await expect(page.locator('.tile.again')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('start levels: the same for everyone, or each their own; a line-up saved before the shared level keeps its levels', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await home(page);
  // a line-up of the earlier format: a level per player only, two different ones
  await page.evaluate(() =>
    localStorage.setItem(
      'capsule.modern.lineup',
      JSON.stringify({ players: ['kb-arrows', 'kb-esdf'], levels: { 'kb-arrows': 2, 'kb-esdf': 5 }, mode: 0, rounds: 2, sameDraw: false, played: true }),
    ),
  );
  await home(page);
  await key(page, 'Enter');
  await onScreen(page, 'local');
  const sameLevel = page.locator('.local-rules .toggle.same-level');
  const cardLevels = page.locator('.pcard:not(.empty) .stepper');
  // different levels: each their own, the second player's set by hand (with the way back to the shared level)
  await expect(sameLevel).toHaveAttribute('aria-checked', 'false');
  await expect(cardLevels).toHaveCount(2);
  await expect(cardLevels.nth(0)).toHaveAttribute('aria-label', /: 2$/);
  await expect(cardLevels.nth(1)).toHaveAttribute('aria-label', /: 5$/);
  await expect(page.locator('.pcard .level-reset')).toHaveCount(1);
  await page.locator('.pcard .level-reset').click();
  await expect(cardLevels.nth(1)).toHaveAttribute('aria-label', /: 2$/);
  // the same level for everyone: one setting, no level on the cards
  await sameLevel.click();
  await expect(sameLevel).toHaveAttribute('aria-checked', 'true');
  await expect(cardLevels).toHaveCount(0);
  await page.locator('.local-rules .stepper').nth(1).locator('.arrow').nth(1).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('capsule.modern.lineup') ?? '{}'))).toMatchObject({ level: 3, sameLevel: true });
  await page.locator('.topbar .btn.primary').click();
  await expect.poll(async () => (await info(page)).state, { timeout: 10_000 }).toBe(2);
  expect(await page.evaluate(() => (window as unknown as { __capsule: { game: { match: { levels: number[] } } } }).__capsule.game.match.levels)).toEqual([3, 3]);
  expect(errors).toEqual([]);
});

test('pictures of every screen', async ({ page }) => {
  test.skip(!process.env.SHOTS, 'SHOTS=1 writes them');
  const dir = 'tmp/phase2/shots-menus';
  mkdirSync(dir, { recursive: true });
  for (const [w, h] of [
    [1920, 1080],
    [1280, 720],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await home(page);
    await page.waitForTimeout(1200);
    const shot = (name: string) => page.screenshot({ path: `${dir}/${w}x${h}-${name}.png` });
    await shot('home');
    await key(page, 'Enter');
    await onScreen(page, 'local');
    await key(page, 'KeyA', 500);
    await shot('local');
    await key(page, 'Escape');
    await onScreen(page, 'home');
    await key(page, 'ArrowDown');
    await key(page, 'ArrowDown');
    for (let k = 0; k < 3; k++) await key(page, 'ArrowLeft');
    for (const [i, name] of ['howto', 'controls', 'scores', 'options'].entries()) {
      if (i) await key(page, 'ArrowRight');
      await key(page, 'Enter');
      await onScreen(page, name);
      await page.waitForTimeout(name === 'howto' ? 2500 : 600);
      await shot(name);
      await key(page, 'Escape');
      await onScreen(page, 'home');
    }
    await key(page, 'ArrowUp');
    await key(page, 'Enter');
    await onScreen(page, 'online');
    await page.waitForTimeout(1500);
    await shot('online');
    await key(page, 'Escape');
    await onScreen(page, 'home');
  }
});
