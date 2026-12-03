// sameDrawOption (added): SAME BUGS AND CAPSULES under the two start levels of the original menus' two-player setup:
// drawn and moved as the sliders of that screen (keyboard, joystick, mouse), saved in a byte of Settings.dat the
// original never reads (0x17fc), and read by the two-player game. Off (the 2008 mode, the recordings): the screen
// is the original's.

import { describe, expect, it } from 'vitest';
import { fixesFrom } from '../src/game/fixes.ts';
import { MOUSE_LEFT_DOWN, MOUSE_LEFT_UP, MOUSE_MOVE, menuHeightForLines, type CapsuleMenu } from '../src/game/menu/capsuleMenu.ts';
import type { MenuSystem } from '../src/game/menu/menuSystem.ts';
import { isRealCell, type Playground } from '../src/game/play/playground.ts';
import { reloadedText } from '../src/game/play/reloadedTexts.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import { S } from '../src/game/settings.ts';
import { STATE_GAME, STATE_MENU } from '../src/game/state.ts';
import { startSession, type Session } from '../tools/lib/node-host.ts';
import { DIK, VKEY } from '../tools/lib/script.ts';

const LATER = 'tools/ref/settings/menu-default.dat';
const SCREEN_PLAYER_LEVELS = 5;

function run(fixes: string): Session {
  const s = startSession({ name: 'same-draw-menu', seed: 1, settings: LATER, steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) });
  s.app.joystick[0].connected = true;
  s.app.joystick[0].buttonCount = 4;
  return s;
}

function frames(s: Session, n: number): void {
  for (let i = 0; i < n; i++) s.step();
}

function tap(s: Session, key: string, hold = 2): void {
  const [vk, ch] = VKEY[key];
  s.app.keyboard.device[DIK[key]] = 0x80;
  s.app.onKeyDown(vk);
  if (ch !== null) s.app.onChar(ch);
  frames(s, hold);
  s.app.keyboard.device[DIK[key]] = 0;
  frames(s, 1);
}

function holdKey(s: Session, key: string, n: number): void {
  s.app.keyboard.device[DIK[key]] = 0x80;
  frames(s, n);
  s.app.keyboard.device[DIK[key]] = 0;
  frames(s, 2);
}

function settle(s: Session): MenuSystem {
  for (let i = 0; i < 400; i++) {
    const st = s.app.state;
    if (st && st.getId() === STATE_MENU && (st as MenuSystem).menu.state === 0 && s.app.fadeState === 0) return st as MenuSystem;
    s.step();
  }
  throw new Error('the menu did not come to rest');
}

/** PLAY, 2 PLAYERS, ROUNDS TO WIN: the two-player level screen, open. */
function levelsScreen(s: Session): MenuSystem {
  let m = settle(s);
  for (const i of [0, 1, -1]) {
    while (i >= 0 && m.menu.sel !== i) tap(s, 'DOWN');
    tap(s, 'RETURN');
    m = settle(s);
  }
  expect(m.screen).toBe(SCREEN_PLAYER_LEVELS);
  return m;
}

const active = (m: MenuSystem) => m.menu.getActiveSliderIndex();

/** Enter, then frames until the game state runs (after the fade); its two fields, left first. */
function startGame(s: Session): Playground[] {
  tap(s, 'RETURN');
  for (let i = 0; i < 400 && s.app.state?.getId() !== STATE_GAME; i++) s.step();
  expect(s.app.state?.getId()).toBe(STATE_GAME);
  const g = s.app.state as TheGame;
  return [g.pg[1], g.pg[0]];
}

function layout(pg: Playground): string {
  return pg.grid.map((c, i) => (isRealCell(c) ? `${i}:${c.id >>> 0}` : '')).join(' ');
}

describe('sameDrawOption: the item of the two-player setup', () => {
  it('Reloaded: a third row, OFF by default, Up and Down go round the three rows', () => {
    const s = run('reloaded');
    const m = levelsScreen(s);
    const menu = m.menu;
    expect(menu.sliders.length).toBe(3);
    expect(menu.sliders[2].toggle).toEqual([reloadedText('OFF', 0), reloadedText('ON', 0)]);
    expect(menu.getSliderValue(2)).toBe(0);
    expect(menu.h).toBe(menuHeightForLines(s.app.font, 19));
    expect(active(m)).toBe(0);
    tap(s, 'DOWN');
    expect(active(m)).toBe(1);
    tap(s, 'DOWN');
    expect(active(m)).toBe(2);
    tap(s, 'DOWN');
    expect(active(m)).toBe(0);
    tap(s, 'UP');
    expect(active(m)).toBe(2);
    tap(s, 'UP');
    expect(active(m)).toBe(1);
  });

  it('Right turns it on at once, Left off; the start levels do not move meanwhile', () => {
    const s = run('reloaded');
    const m = levelsScreen(s);
    const levels = [m.menu.getSliderValue(0), m.menu.getSliderValue(1)];
    tap(s, 'UP');
    expect(active(m)).toBe(2);
    holdKey(s, 'RIGHT', 1);
    expect(m.menu.getSliderValue(2)).toBe(1);
    holdKey(s, 'RIGHT', 30);
    expect(m.menu.getSliderValue(2)).toBe(1);
    holdKey(s, 'LEFT', 1);
    expect(m.menu.getSliderValue(2)).toBe(0);
    expect([m.menu.getSliderValue(0), m.menu.getSliderValue(1)]).toEqual(levels);
  });

  it('Enter saves it at 0x17fc and the game deals both fields the same bugs and capsules', () => {
    const s = run('reloaded');
    const m = levelsScreen(s);
    tap(s, 'UP');
    holdKey(s, 'RIGHT', 1);
    const fields = startGame(s);
    const st = s.app.settings;
    expect(st.sameDraw).toBe(true);
    expect(st.bytes[S.sameDraw]).toBe(1);
    expect(s.app.sameDrawOn()).toBe(true);
    if (st.p1Level === st.p2Level) expect(layout(fields[0])).toBe(layout(fields[1]));
    expect([fields[0].nextColorA, fields[0].nextColorB, fields[0].nextOrient]).toEqual([fields[1].nextColorA, fields[1].nextColorB, fields[1].nextOrient]);
  });

  it('a saved ON is shown, and turned off again it is saved as 0', () => {
    const s = run('reloaded');
    s.app.settings.sameDraw = true;
    const m = levelsScreen(s);
    expect(m.menu.getSliderValue(2)).toBe(1);
    tap(s, 'UP');
    holdKey(s, 'LEFT', 1);
    startGame(s);
    expect(s.app.settings.bytes[S.sameDraw]).toBe(0);
    expect(s.app.sameDrawOn()).toBe(false);
  });

  it('the joystick: stick down to the row, stick right turns it on', () => {
    const s = run('reloaded');
    const m = levelsScreen(s);
    const joy = s.app.joystick[0].device;
    // one sample of the stick per 7 frames: two Downs
    joy.lY = 100;
    frames(s, 14);
    joy.lY = 0;
    frames(s, 10);
    expect(active(m)).toBe(2);
    joy.lX = 100;
    frames(s, 3);
    joy.lX = 0;
    frames(s, 3);
    expect(m.menu.getSliderValue(2)).toBe(1);
  });

  it('the mouse (mouseMenus): pointing at the row makes it the active one, a click at its right end turns it on', () => {
    const s = run('reloaded');
    const m = levelsScreen(s);
    const menu: CapsuleMenu = m.menu;
    const sw = menu.sliders[2];
    const right: [number, number] = [sw.x1 + 20, sw.baseY + 20];
    s.app.onMouse(MOUSE_MOVE, ...right);
    frames(s, 1);
    expect(active(m)).toBe(2);
    s.app.onMouse(MOUSE_LEFT_DOWN, ...right);
    frames(s, 1);
    s.app.onMouse(MOUSE_LEFT_UP, ...right);
    frames(s, 1);
    expect(menu.getSliderValue(2)).toBe(1);
    s.app.onMouse(MOUSE_LEFT_DOWN, sw.x0 + 20, sw.baseY + 20);
    frames(s, 1);
    s.app.onMouse(MOUSE_LEFT_UP, sw.x0 + 20, sw.baseY + 20);
    frames(s, 1);
    expect(menu.getSliderValue(2)).toBe(0);
  });

  it('every language: the row and its words with letters of the font, inside the panel and clear of each other', () => {
    const s = run('reloaded');
    s.app.loadAll();
    const font = s.app.font;
    const W = 552;
    for (let n = 0; n < 7; n++) {
      const label = reloadedText('SAME_DRAW', n);
      const words = [reloadedText('OFF', n), reloadedText('ON', n)];
      for (const t of [label, ...words]) for (const ch of t.replace(/ /g, '')) expect(font.hasGlyph(ch.charCodeAt(0)), `"${ch}" of "${t}"`).toBe(true);
      const [a, b] = font.seenSpan(label);
      // centred both ways (the original's measure and centredTexts)
      for (const x of [(W >> 1) - (font.textWidth(label) >> 1), (W >> 1) - ((a + b) >> 1)]) {
        expect(x + a, label).toBeGreaterThanOrEqual(24);
        for (const w of words) {
          // the word is drawn where the number goes (x 480), moved left to stay inside the border
          const wx = Math.min(480, W - 26 - font.textWidth(w));
          expect(wx + font.seenSpan(w)[1], w).toBeLessThanOrEqual(W - 24);
          expect(x + b + 8, `${label} / ${w}`).toBeLessThanOrEqual(wx);
        }
      }
    }
  });
});

describe('sameDrawOption off: the original screen', () => {
  for (const fixes of ['legacy', 'none']) {
    it(`${fixes}: two sliders, Up and Down swap them, the byte is never written`, () => {
      const s = run(fixes);
      s.app.settings.bytes[S.sameDraw] = 0;
      const m = levelsScreen(s);
      expect(m.menu.sliders.length).toBe(2);
      expect(m.menu.h).toBe(menuHeightForLines(s.app.font, 12));
      tap(s, 'DOWN');
      expect(active(m)).toBe(1);
      tap(s, 'DOWN');
      expect(active(m)).toBe(0);
      expect(m.menu.sliders.every((x) => x.toggle === null)).toBe(true);
      startGame(s);
      expect(s.app.settings.bytes[S.sameDraw]).toBe(0);
      expect(s.app.sameDrawOn()).toBe(false);
    });
  }
});

