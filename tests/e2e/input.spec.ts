// Keyboard, gamepads and touch buttons of the page reach the game the way the original got its input: the
// keyboard state by scan code for play, key-down messages and characters for menus, two joysticks.

import { expect, test, type Page } from '@playwright/test';

// a browser language the game does not have: a first run opens the language list, as these tests expect
test.use({ locale: 'ja-JP' });

interface Capsule {
  shell: { step: () => void; pollPads: (twoPlayers?: boolean) => void; backMeans: () => string };
  game: {
    keyboard: { device: Uint8Array };
    joystick: { connected: boolean; device: { lX: number; lY: number; buttons: Uint8Array } }[];
    onKeyDown: (vk: number) => void;
    onChar: (ch: number) => void;
    settings: { showFps: number };
  };
}

async function ready(page: Page): Promise<void> {
  await page.goto('./?classic');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  // record the messages the game receives
  await page.evaluate(() => {
    const c = (window as unknown as { __capsule: Capsule; __log: string[] }).__capsule;
    const log: string[] = ((window as unknown as { __log: string[] }).__log = []);
    const kd = c.game.onKeyDown.bind(c.game);
    const ch = c.game.onChar.bind(c.game);
    c.game.onKeyDown = (vk) => {
      log.push('key ' + vk);
      kd(vk);
    };
    c.game.onChar = (x) => {
      log.push('char ' + x);
      ch(x);
    };
  });
}

const log = (page: Page) => page.evaluate(() => (window as unknown as { __log: string[] }).__log.slice());
const held = (page: Page, dik: number) => page.evaluate((d) => (window as unknown as { __capsule: Capsule }).__capsule.game.keyboard.device[d], dik);

test('a key is held by scan code and arrives as key-down message and character', async ({ page }) => {
  await ready(page);
  await page.keyboard.down('ArrowLeft');
  expect(await held(page, 0xcb)).toBe(0x80);
  await page.keyboard.up('ArrowLeft');
  expect(await held(page, 0xcb)).toBe(0);
  await page.keyboard.down('KeyX');
  expect(await held(page, 0x2d)).toBe(0x80);
  await page.keyboard.up('KeyX');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  const l = await log(page);
  // left arrow: a key message without character; x: key 0x58 and the character 'x'; Enter: key 13 and character 13
  expect(l).toEqual(['key 37', 'key 88', 'char 120', 'key 13', 'char 13']);
});

test('the keys are named as the keyboard prints them: a key pressed alone teaches the page what it prints', async ({ page }) => {
  // a browser without a keyboard map (Firefox, Safari): what the page knows comes from the keys pressed
  await page.addInitScript(() => Object.defineProperty(navigator, 'keyboard', { value: undefined, configurable: true }));
  await ready(page);
  // the font is loaded with the menus (a name is given only in letters the font has)
  const menus = () => page.waitForFunction(() => (window as unknown as { __capsule: { game: { font: { font: unknown } } } }).__capsule.game.font.font !== null);
  await menus();
  const names = () =>
    page.evaluate(() => {
      const g = (window as unknown as { __capsule: { game: { keyboardName: (dik: number) => string | null } } }).__capsule.game;
      return [0x10, 0x33, 0x34, 0xcb].map((d) => g.keyboardName(d));
    });
  // the keys of a French keyboard at the places of a US keyboard's Q , . (what they print alone), then with Shift
  await page.evaluate(() => {
    for (const [code, key] of [['KeyQ', 'a'], ['Comma', ';'], ['Period', ':']]) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code, key, bubbles: true }));
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Comma', key: '.', shiftKey: true, bubbles: true }));
  });
  // a key with Shift teaches nothing; the arrows print nothing (the game's own name is used for them)
  expect(await names()).toEqual(['A', ';', ':', null]);
  // kept for the next visit
  await page.reload();
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: unknown }).__capsule);
  await menus();
  expect(await names()).toEqual(['A', ';', ':', null]);
});

test('F12 switches the frame-rate text of the game', async ({ page }) => {
  await ready(page);
  await page.keyboard.press('F12');
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => (window as unknown as { __capsule: Capsule }).__capsule.game.settings.showFps)).toBe(1);
});

test('gamepads are the game\'s two joysticks; a TV remote shares the first, or is the second player\'s', async ({ page }) => {
  await ready(page);
  const read = () =>
    page.evaluate(() => {
      const c = (window as unknown as { __capsule: Capsule }).__capsule;
      c.shell.step();
      return c.game.joystick.map((j) => ({ on: j.connected, x: j.device.lX, y: j.device.lY, b: Array.from(j.device.buttons.slice(0, 4)) }));
    });
  const fake = (pads: { id: string; axes: number[]; pressed: number[] }[]) =>
    page.evaluate((list) => {
      const made = list.map((p, index) => ({
        id: p.id,
        index,
        connected: true,
        mapping: 'standard',
        axes: p.axes,
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: p.pressed.includes(i), touched: false, value: p.pressed.includes(i) ? 1 : 0 })),
      }));
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => made });
    }, pads);
  expect((await read()).map((j) => j.on)).toEqual([false, false]);
  // first pad: stick left and A; second: d-pad down, B and Start
  await fake([
    { id: 'Pad one', axes: [-0.9, 0, 0, 0], pressed: [0] },
    { id: 'Pad two', axes: [0, 0, 0, 0], pressed: [13, 1, 9] },
  ]);
  expect(await read()).toEqual([
    { on: true, x: -100, y: 0, b: [0x80, 0, 0, 0] },
    { on: true, x: 0, y: 100, b: [0, 0x80, 0x80, 0] },
  ]);
  // the bumpers turn their own way: the left one (4) is button 0 with A, which turns anticlockwise with Boom
  // Buds' controls (boomBudsControls), the right one (5) button 1 with B
  await fake([{ id: 'Pad one', axes: [0, 0, 0, 0], pressed: [4] }]);
  expect((await read())[0].b).toEqual([0x80, 0, 0, 0]);
  await fake([{ id: 'Pad one', axes: [0, 0, 0, 0], pressed: [5] }]);
  expect((await read())[0].b).toEqual([0, 0x80, 0, 0]);
  // a stick barely touched is no direction
  await fake([{ id: 'Pad one', axes: [0.3, -0.3, 0, 0], pressed: [] }]);
  expect(await read()).toEqual([
    { on: true, x: 0, y: 0, b: [0, 0, 0, 0] },
    { on: false, x: 0, y: 0, b: [0, 0, 0, 0] },
  ]);
  // the TV remote shares joystick 1 with the first gamepad
  await fake([
    { id: 'TV remote', axes: [0, 0, 0, 0], pressed: [12, 0] },
    { id: 'Pad one', axes: [0.9, 0, 0, 0], pressed: [] },
  ]);
  expect(await read()).toEqual([
    { on: true, x: 100, y: -100, b: [0x80, 0, 0, 0] },
    { on: false, x: 0, y: 0, b: [0, 0, 0, 0] },
  ]);
  // in a two-player game the first gamepad plays the left field (the game's joystick 2) and the remote is
  // the controller of the player no gamepad plays for: a remote and one gamepad make two players
  const poll = (twoPlayers: boolean) =>
    page.evaluate((two) => {
      const c = (window as unknown as { __capsule: Capsule }).__capsule;
      c.shell.pollPads(two);
      return c.game.joystick.map((j) => [j.connected, j.device.lX, j.device.lY]);
    }, twoPlayers);
  expect(await poll(true)).toEqual([[true, 0, -100], [true, 100, 0]]);
  expect(await poll(false)).toEqual([[true, 100, -100], [false, 0, 0]]);
  // with two gamepads it shares the first one's field again; alone it plays the left field
  await fake([
    { id: 'TV remote', axes: [0, 0, 0, 0], pressed: [12] },
    { id: 'Pad one', axes: [0.9, 0, 0, 0], pressed: [] },
    { id: 'Pad two', axes: [-0.9, 0, 0, 0], pressed: [] },
  ]);
  expect(await poll(true)).toEqual([[true, -100, 0], [true, 100, -100]]);
  await fake([{ id: 'TV remote', axes: [0, 0, 0, 0], pressed: [12] }]);
  expect(await poll(true)).toEqual([[false, 0, 0], [true, 0, -100]]);
  expect(await poll(false)).toEqual([[true, 0, -100], [false, 0, 0]]);
});

test('the on-screen buttons act as keys', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 900, height: 420 } });
  const page = await context.newPage();
  await ready(page);
  await page.waitForSelector('#touch .b', { state: 'visible' });
  const left = page.locator('#touch .b', { hasText: '◀' });
  const box = (await left.boundingBox())!;
  await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y)!;
      el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 5, pointerType: 'touch', clientX: x, clientY: y }));
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(await held(page, 0xcb)).toBe(0x80);
  await page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y)!;
      el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 5, pointerType: 'touch', clientX: x, clientY: y }));
    },
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(await held(page, 0xcb)).toBe(0);
  await page.waitForTimeout(100);
  expect(await log(page)).toEqual(['key 37']);
  await context.close();
});

test('in menus a gamepad button counts once per press, and a quick tap is not lost', async ({ page }) => {
  await ready(page);
  const fake = (pressed: number[]) =>
    page.evaluate((list) => {
      const pad = {
        id: 'Pad one',
        index: 0,
        connected: true,
        mapping: 'standard',
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: list.includes(i), touched: false, value: list.includes(i) ? 1 : 0 })),
      };
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    }, pressed);
  // the first menu (a first run: the language list), fully open
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const s = (window as unknown as { __capsule: { game: { state: { id: number; menu?: { state: number } } | null } } }).__capsule.game.state;
          return !!s && s.id === 1 && s.menu?.state === 0;
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
  const enters = async () => (await log(page)).filter((l) => l === 'key 13').length;
  await fake([]);
  await page.waitForTimeout(300);
  // B (Esc) held for most of a second: one press. (Esc on this screen opens SETTINGS; Enter would start a game.)
  const escapes = async () => (await log(page)).filter((l) => l === 'key 27').length;
  await fake([1]);
  await page.waitForTimeout(700);
  await fake([]);
  await page.waitForTimeout(300);
  expect(await escapes()).toBe(1);
  expect(await enters()).toBe(0);
  // a tap of one frame (far shorter than the game's tenth of a second between looks) still arrives, once
  await page.evaluate(() => {
    const c = (window as unknown as { __capsule: { shell: { step: () => void } } }).__capsule;
    const pads = navigator.getGamepads() as unknown as { buttons: { pressed: boolean }[] }[];
    pads[0].buttons[1].pressed = true;
    c.shell.step();
    pads[0].buttons[1].pressed = false;
  });
  await page.waitForTimeout(400);
  expect(await escapes()).toBe(2);
  // up held: repeats, as the original's joystick does
  await fake([12]);
  await page.waitForTimeout(700);
  await fake([]);
  const ups = (await log(page)).filter((l) => l === 'key 38').length;
  expect(ups).toBeGreaterThanOrEqual(4);
});

test('in menus a short push of the stick moves the cursor by one', async ({ page }) => {
  await ready(page);
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const s = (window as unknown as { __capsule: { game: { state: { id: number; menu?: { state: number } } | null } } }).__capsule.game.state;
          return !!s && s.id === 1 && s.menu?.state === 0;
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
  // d-pad down held for 4 frames (about 70 ms: shorter than the game's tenth of a second between looks), ten times
  for (let i = 0; i < 10; i++) {
    await page.evaluate(() => {
      const c = (window as unknown as { __capsule: { shell: { step: () => void } } }).__capsule;
      const pad = { id: 'Pad one', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, k) => ({ pressed: k === 13, touched: false, value: 0 })) };
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
      for (let k = 0; k < 4; k++) c.shell.step();
      pad.buttons[13].pressed = false;
      for (let k = 0; k < 14; k++) c.shell.step();
    });
  }
  expect((await log(page)).filter((l) => l === 'key 40').length).toBe(10);
});

test('the game\'s sounds reach the browser\'s sound output', async ({ page }) => {
  await ready(page);
  await page.evaluate(() => {
    const s = (window as unknown as { __capsule: { shell: { sound: { play: (...a: number[]) => void } } }; __played: number[][] }).__capsule.shell.sound;
    const played: number[][] = ((window as unknown as { __played: number[][] }).__played = []);
    const play = s.play.bind(s);
    s.play = (...a: number[]) => {
      played.push(a);
      play(...a);
    };
  });
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const s = (window as unknown as { __capsule: { game: { state: { id: number; menu?: { state: number } } | null } } }).__capsule.game.state;
          return !!s && s.id === 1 && s.menu?.state === 0;
        }),
      { timeout: 20_000 },
    )
    .toBe(true);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  const state = await page.evaluate(() => {
    const w = window as unknown as { __capsule: { shell: { sound: { unlocked: boolean; ctx: AudioContext | null } } }; __played: number[][] };
    return { unlocked: w.__capsule.shell.sound.unlocked, rate: w.__capsule.shell.sound.ctx?.sampleRate ?? 0, played: w.__played };
  });
  expect(state.unlocked).toBe(true);
  // the cursor sound (wave 17, menumove.wav): voice 0, not looping, from its start, at the default volume
  // (position 50: -1500 hundredths of a decibel on the corrected volume curve) and its own rate
  expect(state.played).toContainEqual([17, 0, false, 0, -1500, 22050]);
});
