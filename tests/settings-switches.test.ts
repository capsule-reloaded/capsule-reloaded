// The correction `settingsPageItems` (src/game/fixes.ts, docs/DIFFERENCES.md A11): FULL SCREEN and EXACTLY AS IN
// 2008 on the SETTINGS screen of the classic pages, which the page offers through Host.fullScreen and
// Host.pure2008. Without the switch, or without the hooks (the tests and the replays), the original's screen.

import { describe, expect, it } from 'vitest';
import { SND, type Host } from '../src/game/app.ts';
import { fixesFrom, LEGACY, ORIGINAL, RELOADED } from '../src/game/fixes.ts';
import { menuHeightForItems, menuWidthForChars, MOUSE_LEFT_DOWN, MOUSE_LEFT_UP, MOUSE_MOVE } from '../src/game/menu/capsuleMenu.ts';
import { MenuSystem, SCREEN_MAIN, SCREEN_SETTINGS } from '../src/game/menu/menuSystem.ts';
import { STATE_MENU } from '../src/game/state.ts';
import { startSession, type Session } from '../tools/lib/node-host.ts';
import { DIK, VKEY } from '../tools/lib/script.ts';

const LATER = 'tools/ref/settings/menu-default.dat';

/** What the page's hooks were asked, and the state they report. */
interface Page {
  full: boolean;
  pure: boolean;
  toggles: number;
  sets: boolean[];
}

/** A run with the corrections `fixes`; with `hooks`, a host that offers full screen and/or Pure original. */
function run(fixes: string, hooks: { full?: boolean; pure?: boolean } = {}, page: Page = { full: false, pure: false, toggles: 0, sets: [] }): Session & { page: Page } {
  const s = startSession({ name: 'settings-switches', seed: 1, settings: LATER, steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) });
  const host: Host = s.host;
  if (hooks.full) host.fullScreen = { get: () => page.full, toggle: () => void page.toggles++ };
  if (hooks.pure) host.pure2008 = { get: () => page.pure, set: (on) => void page.sets.push(on) };
  return Object.assign(s, { page });
}

function frames(s: Session, n: number): void {
  for (let i = 0; i < n; i++) s.step();
}

function tap(s: Session, key: string, hold = 2): void {
  const [vk] = VKEY[key];
  s.app.keyboard.device[DIK[key]] = 0x80;
  s.app.onKeyDown(vk);
  frames(s, hold);
  s.app.keyboard.device[DIK[key]] = 0;
  frames(s, 1);
}

function settle(s: Session): MenuSystem {
  for (let i = 0; i < 400; i++) {
    const st = s.app.state;
    if (st && st.getId() === STATE_MENU && (st as MenuSystem).menu.state === 0 && s.app.fadeState === 0) return st as MenuSystem;
    s.step();
  }
  throw new Error('the menu did not come to rest');
}

/** From the main menu to SETTINGS, its panel open. */
function settings(s: Session): MenuSystem {
  let m = settle(s);
  while (m.menu.sel !== 2) tap(s, 'DOWN');
  tap(s, 'RETURN');
  m = settle(s);
  expect(m.screen).toBe(SCREEN_SETTINGS);
  return m;
}

/** Down until item `i` is selected. */
function select(s: Session, m: MenuSystem, i: number): void {
  while (m.menu.sel !== i) tap(s, 'DOWN');
}

/** The pixels of the panel's picture between two heights. */
function band(m: MenuSystem, top: number, bottom: number): number[] {
  const surf = m.menu.surf;
  return Array.from(surf.pixels.subarray(top * surf.width, bottom * surf.width));
}

/** The panel's band of the explanation: the 5th and 4th lines from the bottom. */
function explanation(m: MenuSystem): number[] {
  const lineH = m.app.font.lineSpacing + m.app.font.cellH;
  const step = lineH + 2;
  const top = m.menu.h - step * 4 - lineH - 26;
  return band(m, top, top + 2 * step);
}

/** The right part of row `i` of the items, where a switch shows its value. */
function valueArea(m: MenuSystem, i: number): number[] {
  const surf = m.menu.surf;
  const out: number[] = [];
  for (let y = 45 + m.menu.itemY(i); y < 45 + m.menu.itemY(i) + 14; y++) for (let x = surf.width - 140; x < surf.width - 24; x++) out.push(surf.getPixelRaw(x, y));
  return out;
}

describe('settingsPageItems: FULL SCREEN and EXACTLY AS IN 2008 on SETTINGS', () => {
  it('is on in the 2008 mode and in Reloaded, off for the recordings of the original', () => {
    expect(RELOADED.settingsPageItems).toBe(true);
    expect(LEGACY.settingsPageItems).toBe(true);
    expect(ORIGINAL.settingsPageItems).toBe(false);
  });

  it('with both hooks: the two items under the original three, identified by their user codes, in a panel that fits them', () => {
    for (const fixes of ['reloaded', 'legacy']) {
      const s = run(fixes, { full: true, pure: true });
      const m = settings(s);
      expect(m.menu.items.map((i) => i.text)).toEqual(['SOUNDS', 'CONTROLS', 'LANGUAGES', 'FULL SCREEN', 'EXACTLY AS IN 2008']);
      expect(m.menu.items.map((i) => i.user)).toEqual([0, 0, 0, 1, 2]);
      // every item on one page (no repaint of the panel, which would draw a random colour)
      expect(m.menu.rows).toBeGreaterThanOrEqual(5);
      expect(m.menu.w).toBeGreaterThanOrEqual(menuWidthForChars(s.app.font, 20));
    }
  });

  it('only the hooks the page offers: Pure original alone (the TV app) gives one item', () => {
    const s = run('reloaded', { pure: true });
    const m = settings(s);
    expect(m.menu.items.map((i) => i.user)).toEqual([0, 0, 0, 2]);
  });

  it('without the hooks (tests, replays), or with the switch off, the original screen: three items, its size, its pictures', () => {
    for (const [fixes, hooks] of [['reloaded', {}], ['none', { full: true, pure: true }], ['none', {}]] as const) {
      const s = run(fixes, hooks);
      const m = settings(s);
      expect(m.menu.items.map((i) => i.user)).toEqual([0, 0, 0]);
      expect([m.menu.w, m.menu.h]).toEqual([menuWidthForChars(s.app.font, 20), menuHeightForItems(4)]);
    }
    // the original with hooks: frame for frame the original without them
    const a = run('none', { full: true, pure: true });
    const b = run('none');
    for (const s of [a, b]) {
      const m = settings(s);
      select(s, m, 2);
      tap(s, 'DOWN');
      frames(s, 20);
    }
    expect(a.frame).toBe(b.frame);
    expect(Array.from(a.app.backBuffer.pixels)).toEqual(Array.from(b.app.backBuffer.pixels));
    expect(a.app.rng.calls).toBe(b.app.rng.calls);
  });

  it('draws no random number: the same numbers and seedings as without the hooks, through the screen and its switches', () => {
    const page: Page = { full: false, pure: false, toggles: 0, sets: [] };
    const a = run('reloaded', { full: true, pure: true }, page);
    const b = run('reloaded');
    // the same frames on both; where `a` switches, `b` (on SOUNDS and CONTROLS) gets a key that does nothing there
    for (const s of [a, b]) {
      const m = settings(s);
      select(s, m, 2);
      const enter = s === a ? 'RETURN' : 'LEFT';
      tap(s, 'DOWN');
      tap(s, enter);
      tap(s, 'DOWN');
      tap(s, enter);
      frames(s, 30);
    }
    expect(a.frame).toBe(b.frame);
    expect(page.toggles).toBe(1);
    expect(page.sets).toEqual([true]);
    expect(a.app.rng.calls).toBe(b.app.rng.calls);
    expect(a.host.reseeds).toEqual(b.host.reseeds);
  });

  it('Enter on FULL SCREEN asks the page once per press, the panel stays; the value follows the page', () => {
    const s = run('reloaded', { full: true, pure: true });
    const m = settings(s);
    select(s, m, 3);
    const off = valueArea(m, 3);
    // a held Enter (the keyboard's repeat, or a gamepad's button every tenth of a second) switches once
    s.app.keyboard.device[DIK.RETURN] = 0x80;
    for (let i = 0; i < 5; i++) {
      s.app.onKeyDown(VKEY.RETURN[0]);
      frames(s, 6);
    }
    s.app.keyboard.device[DIK.RETURN] = 0;
    frames(s, 1);
    expect(s.page.toggles).toBe(1);
    expect([m.screen, m.menu.state]).toEqual([SCREEN_SETTINGS, 0]);
    // the value changes when the page is in full screen (also when it got there some other way), and back
    expect(valueArea(m, 3)).toEqual(off);
    s.page.full = true;
    frames(s, 1);
    expect(valueArea(m, 3)).not.toEqual(off);
    s.page.full = false;
    frames(s, 1);
    expect(valueArea(m, 3)).toEqual(off);
    tap(s, 'RETURN');
    expect(s.page.toggles).toBe(2);
  });

  it('Enter on EXACTLY AS IN 2008 hands the page the other value and shows it', () => {
    for (const pure of [false, true]) {
      const s = run('legacy', { full: true, pure: true });
      s.page.pure = pure;
      const m = settings(s);
      select(s, m, 4);
      const before = valueArea(m, 4);
      const heard: number[] = [];
      const play = s.app.playSound.bind(s.app);
      s.app.playSound = (i: number) => void (heard.push(i), play(i));
      tap(s, 'RETURN');
      expect(s.page.sets).toEqual([!pure]);
      expect(heard).toEqual([SND.MENU_SEL]);
      expect(valueArea(m, 4)).not.toEqual(before);
      expect([m.screen, m.menu.state]).toEqual([SCREEN_SETTINGS, 0]);
    }
  });

  it('the explanation shows while EXACTLY AS IN 2008 is selected (keys or mouse), and goes when another item is', () => {
    const s = run('reloaded', { full: true, pure: true });
    const m = settings(s);
    const blank = explanation(m);
    for (let i = 0; i < 4; i++) {
      select(s, m, i);
      expect(explanation(m)).toEqual(blank);
    }
    select(s, m, 4);
    expect(explanation(m)).not.toEqual(blank);
    tap(s, 'DOWN');
    expect(m.menu.sel).toBe(0);
    expect(explanation(m)).toEqual(blank);
    tap(s, 'UP');
    expect(explanation(m)).not.toEqual(blank);
    // the mouse: pointing at FULL SCREEN, then at EXACTLY AS IN 2008, which a click switches
    const at = (i: number): [number, number] => [m.menu.screenLeft + 120, m.menu.screenTop + 52 + m.menu.itemY(i)];
    s.app.onMouse(MOUSE_MOVE, ...at(3));
    frames(s, 1);
    expect(explanation(m)).toEqual(blank);
    s.app.onMouse(MOUSE_MOVE, ...at(4));
    frames(s, 1);
    expect(explanation(m)).not.toEqual(blank);
    s.app.onMouse(MOUSE_LEFT_DOWN, ...at(4));
    frames(s, 1);
    s.app.onMouse(MOUSE_LEFT_UP, ...at(4));
    frames(s, 1);
    expect(s.page.sets).toEqual([true]);
    expect(m.screen).toBe(SCREEN_SETTINGS);
  });

  it('the switches stand apart: a gap with the line in it, clear of the cursor bug; the bug and the mouse follow the gap', () => {
    const s = run('reloaded', { full: true, pure: true });
    const m = settings(s);
    const menu = m.menu;
    expect([menu.itemY(2), menu.itemY(3), menu.itemY(4)]).toEqual([50, 75 + 20, 100 + 20]);
    // the line: the only pixels between the texts of LANGUAGES and FULL SCREEN, from the texts' left edge on
    const surf = menu.surf;
    const lit: number[] = [];
    for (let y = 45 + menu.itemY(2) + s.app.font.cellH; y < 45 + menu.itemY(3); y++)
      for (let x = 24; x < surf.width - 24; x++) if (surf.getPixelRaw(x, y) !== 0x101010) lit.push(y * 10000 + x);
    expect(lit.length).toBeGreaterThan(0);
    const ys = [...new Set(lit.map((v) => Math.floor(v / 10000)))];
    expect(ys.length).toBe(2);
    expect(Math.min(...lit.map((v) => v % 10000))).toBe(80);
    // the cursor bug rests beside each item, also the lower ones, always left of the line (its right edge is under 80)
    for (let i = 0; i < 5; i++) {
      select(s, m, i);
      frames(s, 60);
      expect(Math.round(menu.cursor.y - menu.screenTop)).toBe(31 + menu.itemY(i));
      expect(menu.cursor.x - menu.screenLeft + 40).toBeLessThanOrEqual(80);
    }
    // the mouse: each item's line, nothing in the gap
    expect(menu.itemAt(menu.screenLeft + 120, menu.screenTop + 40 + menu.itemY(3) + 3)).toBe(3);
    expect(menu.itemAt(menu.screenLeft + 120, menu.screenTop + 40 + 75 + 5)).toBe(-1);
    expect(menu.itemAt(menu.screenLeft + 120, menu.screenTop + 40 + menu.itemY(4) + 24)).toBe(4);
  });

  it('Esc still goes back to the main menu, also from a switch', () => {
    const s = run('reloaded', { full: true, pure: true });
    let m = settings(s);
    select(s, m, 4);
    tap(s, 'ESCAPE');
    m = settle(s);
    expect(m.screen).toBe(SCREEN_MAIN);
    expect(s.page.sets).toEqual([]);
    // the original's items still lead to their screens
    m = settings(s);
    tap(s, 'RETURN');
    expect(settle(s).screen).toBe(12);
  });
});
