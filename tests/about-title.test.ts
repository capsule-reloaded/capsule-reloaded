// Two corrections of what the original shows around its menus: `repoAddress` (ABOUT shows the game's repository,
// not the original's web site, which no longer exists) and `titleBlack` (the title picture on pure black, not on a
// dark grey box of dots).

import { describe, expect, it } from 'vitest';
import { CENTER } from '../src/engine/num.ts';
import { fixesFrom, LEGACY, ORIGINAL, RELOADED } from '../src/game/fixes.ts';
import { REPO_ADDRESS, SCREEN_ABOUT, type MenuSystem } from '../src/game/menu/menuSystem.ts';
import { blackBackground } from '../src/game/scenes/reloadedTitle.ts';
import { STATE_MENU } from '../src/game/state.ts';
import { startSession, type Session } from '../tools/lib/node-host.ts';

function run(fixes: string): Session {
  return startSession({ name: 'about-title', seed: 1, settings: 'tools/ref/settings/menu-default.dat', steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) });
}

/** The texts drawn on the ABOUT panel, line by line (drawLineTop: [text, row]), in language `lang`. */
function aboutLines(fixes: string, lang = 0): [string, number][] {
  const s = run(fixes);
  for (let i = 0; i < 400 && s.app.state?.getId() !== STATE_MENU; i++) s.step();
  const m = s.app.state as MenuSystem;
  s.app.language.setLanguage(lang);
  const lines: [string, number][] = [];
  const draw = m.menu.drawLineTop.bind(m.menu);
  m.menu.drawLineTop = (str: string, x: number, row: number, fill = 0) => {
    if (x === CENTER) lines.push([str, row]);
    draw(str, x, row, fill);
  };
  m.enterScreen(SCREEN_ABOUT);
  return lines;
}

describe('repoAddress: the repository on ABOUT', () => {
  it('is on in Reloaded, off in the 2008 mode and the original', () => {
    expect(RELOADED.repoAddress).toBe(true);
    expect(LEGACY.repoAddress).toBe(false);
    expect(ORIGINAL.repoAddress).toBe(false);
  });

  it('Reloaded: the address under RELOADED EDITION, the old web site gone, in every language', () => {
    for (let lang = 0; lang < 7; lang++) {
      const lines = aboutLines('reloaded', lang);
      const at = lines.findIndex(([t]) => t === 'RELOADED EDITION');
      expect(lines[at + 1]).toEqual([REPO_ADDRESS, lines[at][1] + 1]);
      expect(lines.some(([t]) => /JANI-IMMONEN/i.test(t))).toBe(false);
    }
  });

  it('the 2008 mode and the original: the original screen, with its web site', () => {
    for (const fixes of ['legacy', 'none']) {
      const lines = aboutLines(fixes);
      expect(lines.some(([t]) => t === REPO_ADDRESS)).toBe(false);
      expect(lines.find(([, row]) => row === 5)?.[0]).toBe('WWW.JANI-IMMONEN.NET/CAPSULESE');
    }
  });

  it('the address has letters of the font and fits inside the panel, centred either way', () => {
    const s = run('reloaded');
    s.app.loadAll();
    const font = s.app.font;
    for (const ch of REPO_ADDRESS) expect(font.hasGlyph(ch.charCodeAt(0)), ch).toBe(true);
    const W = 552;
    const [a, b] = font.seenSpan(REPO_ADDRESS);
    for (const x of [(W >> 1) - (font.textWidth(REPO_ADDRESS) >> 1), (W >> 1) - ((a + b) >> 1)]) {
      expect(x + a).toBeGreaterThanOrEqual(24);
      expect(x + b).toBeLessThanOrEqual(W - 24);
    }
  });
});

describe('titleBlack: the title on pure black', () => {
  it('is on in Reloaded and the 2008 mode, off in the original', () => {
    expect(RELOADED.titleBlack).toBe(true);
    expect(LEGACY.titleBlack).toBe(true);
    expect(ORIGINAL.titleBlack).toBe(false);
  });

  const dark = (v: number) => ((v >>> 16) & 0xff) <= 8 && ((v >>> 8) & 0xff) <= 8 && (v & 0xff) <= 8;

  it('the dots of the background become black, every other pixel stays', () => {
    const s = run('none');
    const p = s.app.loadPicture('intro2.gif')!;
    const before = p.pixels.slice();
    const dots = before.filter((v) => dark(v) && (v & 0xffffff) !== 0).length;
    expect(dots).toBeGreaterThan(20000);
    blackBackground(p);
    for (let i = 0; i < before.length; i++) {
      if (dark(before[i])) expect(p.pixels[i] & 0xffffff).toBe(0);
      else expect(p.pixels[i]).toBe(before[i]);
    }
  });

  /** The picture the intro shows once it has faded in (frame 80: the hold), around the logo. */
  function introFrame(fixes: string): Uint32Array {
    const s = run(fixes);
    for (let i = 0; i < 80; i++) s.step();
    return s.app.backBuffer.pixels.slice();
  }

  it('the intro shows it so with the switch on; without, the dots are there', () => {
    const on = introFrame('titleBlack');
    expect(on.some((v) => dark(v) && (v & 0xffffff) !== 0)).toBe(false);
    const off = introFrame('none');
    expect(off.filter((v) => dark(v) && (v & 0xffffff) !== 0).length).toBeGreaterThan(20000);
    // the logo itself: the same pixels
    let same = 0;
    for (let i = 0; i < on.length; i++) if (!dark(off[i])) {
      expect(on[i]).toBe(off[i]);
      same++;
    }
    expect(same).toBeGreaterThan(10000);
  });
});
