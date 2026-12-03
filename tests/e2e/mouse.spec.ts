// The mouse in the menus (the correction `mouseMenus`, on in the page's default mode): the page draws a cursor in
// the game's style over the picture, in game pixels, and hands the game the mouse; the game selects the item under
// it and takes clicks on items, hint lines and sliders, and the right button as Esc. The cursor hides during play,
// 3 seconds after the mouse last moved, and when a key is pressed. In the 2008 mode the mouse does nothing.

import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { arrowCursor } from '../../src/platform/mouse.ts';

interface Hint {
  text: string;
  key: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Panel {
  left: number;
  top: number;
  state: number;
  sel: number;
  hints: Hint[];
  sliders: { x0: number; x1: number; baseY: number; min: number; max: number }[];
  values: number[];
}

interface Look {
  /** the state: 1 menu, 2 game */
  id: number;
  screen: number;
  /** a dialog of the game is up */
  dialog: boolean;
  /** the menu's panel, or the dialog of the game that is up */
  panel: Panel | null;
}

const VK_RETURN = 0x0d;
const VK_ESCAPE = 0x1b;

const look = (page: Page): Promise<Look> =>
  page.evaluate(() => {
    interface P {
      screenLeft: number;
      screenTop: number;
      state: number;
      sel: number;
      hints: Hint[];
      sliders: { x0: number; x1: number; baseY: number; min: number; max: number }[];
      getSliderValue(i: number): number;
    }
    interface S {
      id: number;
      screen?: number;
      menu?: P;
      dlgReady?: P | null;
      dlgDone?: P | null;
      dlgOver?: P | null;
      dlgPause?: P | null;
      hasDialog?: () => boolean;
    }
    const s = (window as unknown as { __capsule: { game: { state: S | null } } }).__capsule.game.state;
    const p = s ? (s.menu ?? s.dlgReady ?? s.dlgDone ?? s.dlgOver ?? s.dlgPause ?? null) : null;
    return {
      id: s ? s.id : 0,
      screen: s?.screen ?? 0,
      dialog: !!s?.hasDialog?.(),
      panel: p
        ? {
            left: p.screenLeft,
            top: p.screenTop,
            state: p.state,
            sel: p.sel,
            hints: p.hints.map((h) => ({ ...h })),
            sliders: p.sliders.map((sl) => ({ x0: sl.x0, x1: sl.x1, baseY: sl.baseY, min: sl.min, max: sl.max })),
            values: p.sliders.map((_, i) => p.getSliderValue(i)),
          }
        : null,
    };
  });

/** Wait until the menu shows `screen` with its panel fully open. */
async function at(page: Page, screen: number): Promise<Panel> {
  await expect
    .poll(
      async () => {
        const l = await look(page);
        return l.id === 1 && l.screen === screen && l.panel?.state === 0;
      },
      { timeout: 20_000 },
    )
    .toBe(true);
  return (await look(page)).panel!;
}

/** The page is the picture at 1:1 (playwright.config.ts: 800 x 600, one device pixel per CSS pixel). */
async function oneToOne(page: Page): Promise<void> {
  const v = await page.evaluate(() => (window as unknown as { __capsule: { shell: { display: { viewport: unknown } } } }).__capsule.shell.display.viewport);
  expect(v).toEqual({ x: 0, y: 0, w: 800, h: 600, scale: 1 });
}

/** A point of the line of item `i` of an open panel. */
const item = (p: Panel, i: number): [number, number] => [p.left + 120, p.top + 52 + 25 * i];

/** A point of the hint line naming `key`. */
function hint(p: Panel, key: number): [number, number] {
  const h = p.hints.find((k) => k.key === key)!;
  return [p.left + ((h.left + h.right) >> 1), p.top + ((h.top + h.bottom) >> 1)];
}

/** Where the middle of slider `i`'s bug is when the slider is at `v`. */
function knob(p: Panel, i: number, v: number): [number, number] {
  const s = p.sliders[i];
  return [Math.round(s.x0 + 20 + ((v - s.min) / (s.max - s.min)) * (s.x1 - s.x0)), s.baseY + 20];
}

const ARROW = arrowCursor();

/** Whether the screen shows the cursor with its tip at (x, y), every pixel of it exactly. */
async function cursorAt(page: Page, [x, y]: [number, number]): Promise<boolean> {
  const shot = PNG.sync.read(await page.screenshot({ clip: { x, y, width: ARROW.w, height: ARROW.h } }));
  for (let i = 0; i < ARROW.w * ARROW.h; i++) {
    if (!ARROW.mask[i]) continue;
    const v = ARROW.pixels[i];
    if (shot.data[i * 4] !== ((v >>> 16) & 0xff) || shot.data[i * 4 + 1] !== ((v >>> 8) & 0xff) || shot.data[i * 4 + 2] !== (v & 0xff)) return false;
  }
  return true;
}

async function moveTo(page: Page, [x, y]: [number, number]): Promise<[number, number]> {
  await page.mouse.move(x, y);
  return [x, y];
}

async function clickAt(page: Page, [x, y]: [number, number], button: 'left' | 'right' = 'left'): Promise<void> {
  await page.mouse.move(x, y);
  await page.mouse.down({ button });
  await page.waitForTimeout(60);
  await page.mouse.up({ button });
}

test.describe('a browser in English (the main menu comes first)', () => {
  test.use({ locale: 'en-US' });

  test('the mouse works the menus, with a cursor in the game\'s style that hides during play, after 3 seconds and on a key', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto('./?classic');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
    let p = await at(page, 1);
    await oneToOne(page);

    // pointing at SETTINGS selects it, and the cursor is drawn there
    const onSettings = await moveTo(page, item(p, 2));
    await expect.poll(async () => (await look(page)).panel?.sel).toBe(2);
    await expect.poll(() => cursorAt(page, onSettings)).toBe(true);
    // a click: the SETTINGS screen; ESC - BACK TO PREVIOUS: the main menu again
    await clickAt(page, onSettings);
    p = await at(page, 11);
    await clickAt(page, hint(p, VK_ESCAPE));
    p = await at(page, 1);
    // SETTINGS, SOUND VOLUME: the slider pressed and dragged to 80
    await clickAt(page, item(p, 2));
    p = await at(page, 11);
    await clickAt(page, item(p, 0));
    p = await at(page, 12);
    const before = p.values[0];
    await page.mouse.move(...knob(p, 0, before));
    await page.mouse.down();
    await page.mouse.move(...knob(p, 0, 80), { steps: 8 });
    await expect.poll(async () => (await look(page)).panel?.values[0]).toBe(80);
    await page.mouse.up();
    // the right button is Esc: back to SETTINGS, the volume as it was
    await clickAt(page, [400, 300], 'right');
    p = await at(page, 11);
    expect(await page.evaluate(() => (window as unknown as { __capsule: { game: { settings: { volume: number } } } }).__capsule.game.settings.volume)).toBe(before * 100);
    await clickAt(page, hint(p, VK_ESCAPE));
    p = await at(page, 1);

    // a key hides the cursor until the mouse moves again
    const beside = await moveTo(page, [40, 520]);
    await expect.poll(() => cursorAt(page, beside)).toBe(true);
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => cursorAt(page, beside)).toBe(false);
    const moved = await moveTo(page, [41, 520]);
    await expect.poll(() => cursorAt(page, moved)).toBe(true);
    // 3 seconds without moving: hidden
    await page.waitForTimeout(3300);
    expect(await cursorAt(page, moved)).toBe(false);

    // into a game with the mouse alone: START GAME, 1 PLAYER, NORMAL, ENTER - SELECT
    await moveTo(page, [42, 520]);
    for (const [screen, i] of [[1, 0], [2, 0], [3, 0]]) {
      p = await at(page, screen);
      await clickAt(page, item(p, i));
    }
    p = await at(page, 4);
    await clickAt(page, hint(p, VK_RETURN));
    // GET READY: the cursor shows over the dialog; ENTER - START
    await expect.poll(async () => { const l = await look(page); return l.id === 2 && l.panel?.state === 0; }, { timeout: 20_000 }).toBe(true);
    p = (await look(page)).panel!;
    const onReady = await moveTo(page, [p.left + 30, p.top + 30]);
    await expect.poll(() => cursorAt(page, onReady)).toBe(true);
    await clickAt(page, hint(p, VK_RETURN));
    await expect.poll(async () => (await look(page)).dialog, { timeout: 20_000 }).toBe(false);
    // during play: no cursor, however the mouse moves, and the right button does not pause
    for (const xy of [[300, 200], [500, 400], [120, 300]] as [number, number][]) {
      await moveTo(page, xy);
      await page.waitForTimeout(150);
      expect(await cursorAt(page, xy)).toBe(false);
    }
    await clickAt(page, [400, 300], 'right');
    await page.waitForTimeout(300);
    expect((await look(page)).dialog).toBe(false);
    // Esc pauses: the cursor shows over the pause menu once the mouse moves; RETURN TO GAME clicked
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await look(page)).panel?.state).toBe(0);
    p = (await look(page)).panel!;
    const onPause = await moveTo(page, item(p, 1));
    await expect.poll(async () => (await look(page)).panel?.sel).toBe(1);
    await expect.poll(() => cursorAt(page, onPause)).toBe(true);
    await clickAt(page, item(p, 0));
    await expect.poll(async () => (await look(page)).dialog).toBe(false);
    await page.waitForTimeout(150);
    expect(await cursorAt(page, item(p, 0))).toBe(false);
    expect((await look(page)).id).toBe(2);
    expect(errors).toEqual([]);
  });

  test('a double click on a menu item is two clicks, not a switch to full screen', async ({ page }) => {
    await page.goto('./?classic');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
    const p = await at(page, 1);
    await page.mouse.dblclick(...item(p, 0));
    await at(page, 2);
    expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(false);
    // beside the panel a double click still switches to full screen
    await page.mouse.dblclick(40, 520);
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true);
    await page.evaluate(() => document.exitFullscreen());
  });
});

test.describe('a browser in a language the game does not have', () => {
  // so that the first run opens on the language list, where a click, the right button and the wheel would all
  // act if the mouse were on (`browserLanguage` is on in the 2008 mode too)
  test.use({ locale: 'ja-JP' });

  test('in the 2008 mode the mouse does nothing and no cursor is drawn', async ({ page }) => {
    await page.goto('./?2008');
    await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
    // the first run: the language list
    const p = await at(page, 15);
    await oneToOne(page);
    const on = await moveTo(page, item(p, 3));
    await page.waitForTimeout(300);
    expect(await cursorAt(page, on)).toBe(false);
    await clickAt(page, on);
    await clickAt(page, on, 'right');
    await page.mouse.wheel(0, 100);
    await page.waitForTimeout(500);
    const l = await look(page);
    expect([l.screen, l.panel?.sel, l.panel?.state]).toEqual([15, 0, 0]);
  });
});
