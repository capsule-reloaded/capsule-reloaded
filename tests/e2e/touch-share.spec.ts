// Two players share a touch screen (a tablet, a car's screen), from the menus to the game: the second player
// takes a side of the screen, the first one moves to the other side, each side's column of buttons moves that
// side's capsule only and stays clear of the two fields, and a player left alone has the whole screen again.
// One player beside a bot's field: the two clusters of buttons keep clear of both fields too.

import { expect, test, type Browser, type Page } from '@playwright/test';

interface C {
  page: { phase: string; menus: { screen: string; isOpen: boolean } | null };
  game: {
    skipIntro(): void;
    state: { acceptsJoyNav(): number; pg?: { capsule: { x: number } }[] } | null;
  };
}

/** A tablet as wide as a car's screen (16:10): the 4:3 picture leaves a narrow bar on each side. */
const TABLET = { width: 1024, height: 640 };

async function tablet(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: TABLET, locale: 'en-US' });
  const page = await context.newPage();
  // a tablet has no mouse: Chrome's emulation keeps the desktop's, which a real tablet does not report
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => {
      const m = real(q);
      if (!/any-pointer:\s*fine|any-hover:\s*hover|^\(hover:\s*hover\)/.test(q)) return m;
      return { matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } as MediaQueryList;
    };
  });
  await page.goto('./');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: C }).__capsule?.page);
  await page.evaluate(() => (window as unknown as { __capsule: C }).__capsule.game.skipIntro());
  await onScreen(page, 'home');
  return page;
}

const state = (page: Page) =>
  page.evaluate(() => {
    const c = (window as unknown as { __capsule: C }).__capsule;
    const s = c.game.state;
    return {
      phase: c.page.phase,
      screen: c.page.menus && c.page.menus.isOpen ? c.page.menus.screen : '',
      dialog: !!s && s.acceptsJoyNav() !== 0,
      // (player 1 has the left field, which is pg[1], the original's player 1; player 2 the right one, pg[0])
      x: s && s.pg ? [s.pg[1].capsule.x, s.pg[0].capsule.x] : [],
    };
  });

async function onScreen(page: Page, screen: string): Promise<void> {
  await expect.poll(async () => (await state(page)).screen, { timeout: 20_000 }).toBe(screen);
  await page.waitForTimeout(350);
}

/** The on-screen buttons that show, by group ("whole", "left", "right"): label and box. */
const buttons = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#touch .b')]
      .filter((b) => getComputedStyle(b).display !== 'none' && getComputedStyle(document.getElementById('touch')!).display !== 'none')
      .map((b) => {
        const r = b.getBoundingClientRect();
        return { group: b.dataset.group!, label: b.textContent!, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }),
  );

/** A finger on the button `label` of `group`, down or up (as the touch buttons' own test does: tests/e2e/input.spec.ts). */
async function finger(page: Page, group: string, label: string, down: boolean): Promise<void> {
  await page.evaluate(
    ([group, label, down]) => {
      const el = [...document.querySelectorAll<HTMLElement>('#touch .b')].find((b) => b.dataset.group === group && b.textContent === label)!;
      const r = el.getBoundingClientRect();
      const at = { bubbles: true, pointerId: group === 'right' ? 7 : 5, pointerType: 'touch', clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      el.dispatchEvent(new PointerEvent(down ? 'pointerdown' : 'pointerup', at));
    },
    [group, label, down] as const,
  );
}

async function press(page: Page, group: string, label: string, ms = 120): Promise<void> {
  await finger(page, group, label, true);
  await page.waitForTimeout(ms);
  await finger(page, group, label, false);
  await page.waitForTimeout(80);
}

/** The window's part that a match of two leaves free on each side: up to the fields' own frames. */
async function freeBeside(page: Page): Promise<{ left: number; right: number }> {
  const c = await page.evaluate(() => {
    const r = document.getElementById('game')!.getBoundingClientRect();
    return { x: r.left, w: r.width };
  });
  // (the fields begin 9 % of the picture's width from its edges: src/platform/touch.ts FIELD_MARGIN; a button may
  // reach a pixel or two onto the frame's edge by rounding)
  return { left: c.x + c.w * 0.09 + 2, right: c.x + c.w * 0.91 - 2 };
}

const cards = (page: Page) => page.locator('.pcard:not(.empty) .pc-dev');

test('two players share a touch screen, a side each', async ({ browser }) => {
  const page = await tablet(browser);
  await page.locator('.tile.play').tap();
  await onScreen(page, 'local');
  // the first player has the whole screen; the join card says there is room for two
  await expect(cards(page)).toHaveText(['Touch buttons']);
  await expect(page.locator('.pcard.join .join-how li').first()).toHaveText('Two can share this screen, one side each');

  // a second player: the two sides are offered, and the first player moves to the side that is left
  await page.locator('.pcard.join .btn', { hasText: 'Add a player' }).tap();
  await expect(page.locator('.picklist .pick b')).toHaveText(['Touch buttons, left side', 'Touch buttons, right side']);
  await page.locator('.picklist .pick', { hasText: 'right side' }).tap();
  await expect(cards(page)).toHaveText(['Touch buttons, left side', 'Touch buttons, right side']);
  // (no third touch player: the join card no longer offers the screen)
  await expect(page.locator('.pcard.join .join-how')).not.toContainText('Two can share');

  // the first player would rather have the right side: the sides in use are not offered, their own is
  await page.locator('.pcard:not(.empty) .pc-pick').first().tap();
  await expect(page.locator('.picklist .pick b')).toHaveText(['Touch buttons, left side', 'Touch buttons, right side']);
  await expect(page.locator('.picklist .pick').nth(1)).toBeDisabled();
  await page.locator('.picklist .pick').first().tap();
  await expect(cards(page)).toHaveText(['Touch buttons, left side', 'Touch buttons, right side']);

  // the match: a column of seven buttons on each side, none over a field
  await page.locator('.topbar .btn.primary').tap();
  await expect.poll(async () => (await state(page)).phase).toBe('match');
  const shown = await buttons(page);
  const free = await freeBeside(page);
  for (const side of ['left', 'right']) {
    const mine = shown.filter((b) => b.group === side);
    expect(mine.map((b) => b.label).sort()).toEqual(['ESC', 'OK', '↺', '↻', '▶', '◀', '▼'].sort());
    for (const b of mine) {
      if (side === 'left') expect(b.right, `${side} ${b.label}`).toBeLessThanOrEqual(free.left);
      else expect(b.left, `${side} ${b.label}`).toBeGreaterThanOrEqual(free.right);
      expect(b.left).toBeGreaterThanOrEqual(0);
      expect(b.right).toBeLessThanOrEqual(TABLET.width);
      expect(b.bottom).toBeLessThanOrEqual(TABLET.height);
    }
  }
  expect(shown.filter((b) => b.group === 'whole')).toEqual([]);

  // GET READY: the OK of either side starts the game
  expect((await state(page)).dialog).toBe(true);
  await press(page, 'right', 'OK');
  await expect.poll(async () => (await state(page)).dialog).toBe(false);
  await page.waitForTimeout(300);

  // each side's buttons move that side's capsule only
  const x0 = (await state(page)).x;
  await press(page, 'right', '◀');
  const x1 = (await state(page)).x;
  expect(x1[1]).toBeLessThan(x0[1]);
  expect(x1[0]).toBe(x0[0]);
  await press(page, 'left', '▶');
  const x2 = (await state(page)).x;
  expect(x2[0]).toBeGreaterThan(x1[0]);
  expect(x2[1]).toBe(x1[1]);

  // ESC of a side pauses, as the one player's ESC does
  await press(page, 'left', 'ESC');
  await onScreen(page, 'pause');
  await page.context().close();
});

test('a player left alone on a shared touch screen has the whole screen again', async ({ browser }) => {
  const page = await tablet(browser);
  await page.locator('.tile.play').tap();
  await onScreen(page, 'local');
  await page.locator('.pcard.join .btn', { hasText: 'Add a player' }).tap();
  await page.locator('.picklist .pick', { hasText: 'left side' }).tap();
  await expect(cards(page)).toHaveText(['Touch buttons, right side', 'Touch buttons, left side']);
  await page.locator('.pcard:not(.empty) .pc-x').first().tap();
  await expect(cards(page)).toHaveText(['Touch buttons']);
  await page.context().close();
});

test('one touch player beside a bot: the buttons keep clear of both fields', async ({ browser }) => {
  const page = await tablet(browser);
  await page.locator('.tile.play').tap();
  await onScreen(page, 'local');
  await page.locator('.pcard.join .add-bot').tap();
  await expect(page.locator('.pcard:not(.empty)')).toHaveCount(2);
  await page.locator('.topbar .btn.primary').tap();
  await expect.poll(async () => (await state(page)).phase).toBe('match');
  const shown = await buttons(page);
  const free = await freeBeside(page);
  expect(shown.map((b) => b.group)).toEqual(Array(8).fill('whole'));
  for (const b of shown) {
    const leftCluster = b.left < TABLET.width / 2;
    if (leftCluster) expect(b.right, b.label).toBeLessThanOrEqual(free.left);
    else expect(b.left, b.label).toBeGreaterThanOrEqual(free.right);
  }
  // (and a finger still finds them: 44 CSS px at least)
  for (const b of shown) expect(b.right - b.left).toBeGreaterThanOrEqual(44);
  await page.context().close();
});
