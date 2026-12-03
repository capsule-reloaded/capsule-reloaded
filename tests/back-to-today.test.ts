// The correction `backToTodayItem` (src/game/fixes.ts, docs/DIFFERENCES.md A12): BACK TO TODAY above EXIT GAME in
// the main menu of the classic pages, which the page offers through Host.backToToday. Without the switch, or without
// the hook (the tests and the replays), the original's main menu.

import { describe, expect, it } from 'vitest';
import type { Host } from '../src/game/app.ts';
import { fixesFrom, LEGACY, ORIGINAL, RELOADED } from '../src/game/fixes.ts';
import { MenuSystem, SCREEN_MAIN, SCREEN_SETTINGS } from '../src/game/menu/menuSystem.ts';
import { reloadedText } from '../src/game/play/reloadedTexts.ts';
import { STATE_MENU } from '../src/game/state.ts';
import { startSession, type Session } from '../tools/lib/node-host.ts';
import { DIK, VKEY } from '../tools/lib/script.ts';

const LATER = 'tools/ref/settings/menu-default.dat';

function run(fixes: string, hook: boolean, calls: number[] = []): Session & { calls: number[] } {
  const s = startSession({ name: 'back-to-today', seed: 1, settings: LATER, steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) });
  const host: Host = s.host;
  if (hook) host.backToToday = () => void calls.push(s.app.frameCount);
  return Object.assign(s, { calls });
}

function frames(s: Session, n: number): void {
  for (let i = 0; i < n; i++) s.step();
}

function tap(s: Session, key: string): void {
  const [vk] = VKEY[key];
  s.app.keyboard.device[DIK[key]] = 0x80;
  s.app.onKeyDown(vk);
  frames(s, 2);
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

function choose(s: Session, i: number): void {
  const m = settle(s);
  while (m.menu.sel !== i) tap(s, 'DOWN');
  tap(s, 'RETURN');
}

describe('backToTodayItem: BACK TO TODAY in the main menu', () => {
  it('is on in the 2008 mode and in Reloaded, off for the recordings of the original', () => {
    expect(RELOADED.backToTodayItem).toBe(true);
    expect(LEGACY.backToTodayItem).toBe(true);
    expect(ORIGINAL.backToTodayItem).toBe(false);
  });

  it('with the hook: above EXIT GAME, in the original panel; Enter on it asks the page, EXIT GAME still quits', () => {
    for (const fixes of ['reloaded', 'legacy']) {
      const s = run(fixes, true);
      const m = settle(s);
      expect(m.menu.items.map((i) => i.text)).toEqual(['START GAME', 'BEST SCORES', 'SETTINGS', 'ABOUT CAPSULE SE', 'BACK TO TODAY', 'EXIT GAME']);
      expect(m.menu.items[4].user).not.toBe(0);
      expect(m.menu.rows).toBeGreaterThanOrEqual(6);
      choose(s, 4);
      // the panel closes, then the page is asked; it stays (here): the main menu again
      expect(settle(s).screen).toBe(SCREEN_MAIN);
      expect(s.calls.length).toBe(1);
      // the other items keep their screens
      choose(s, 2);
      expect(settle(s).screen).toBe(SCREEN_SETTINGS);
      tap(s, 'ESCAPE');
      choose(s, 5);
      frames(s, 200);
      expect(s.app.quitRequested || s.host.quitAt >= 0).toBe(true);
      expect(s.calls.length).toBe(1);
    }
  });

  it('in every language, with characters of the font', () => {
    const s = run('reloaded', false);
    s.app.loadAll();
    for (let lang = 0; lang < 7; lang++) {
      for (const ch of reloadedText('BACK_TO_TODAY', lang)) {
        if (ch === ' ') continue;
        expect(ch.charCodeAt(0)).toBeLessThan(0x100);
        const [a, b] = s.app.font.seenSpan(ch);
        expect(b - a, `${lang} ${ch}`).toBeGreaterThan(0);
      }
    }
  });

  it('without the hook, or with the switch off: the original main menu, frame for frame and number for number', () => {
    for (const [fixes, hook] of [['reloaded', false], ['none', true]] as const) {
      const s = run(fixes, hook);
      expect(settle(s).menu.items.length).toBe(5);
    }
    const a = run('none', true);
    const b = run('none', false);
    for (const s of [a, b]) {
      choose(s, 4);
      frames(s, 200);
    }
    expect(a.frame).toBe(b.frame);
    expect(Array.from(a.app.backBuffer.pixels)).toEqual(Array.from(b.app.backBuffer.pixels));
    expect(a.app.rng.calls).toBe(b.app.rng.calls);
    expect(a.host.quitAt).toBe(b.host.quitAt);
    expect(a.calls).toEqual([]);
  });
});
