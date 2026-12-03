// The corrections of the menus, the texts and the application shell (src/game/fixes.ts; "D n" is oddity n of
// docs/DIFFERENCES.md section 2): each with its switch on, and where it is cheap also with the switch off, which
// is the original's behaviour (the recordings check that one frame by frame in menus.test.ts and the others).

import { describe, expect, it } from 'vitest';
import { VK } from '../src/engine/input.ts';
import { CENTER } from '../src/engine/num.ts';
import { Surface } from '../src/engine/surface.ts';
import { curveAttenuation, SND, type CapsuleApp } from '../src/game/app.ts';
import { fixesFrom, LEGACY, ORIGINAL, RELOADED } from '../src/game/fixes.ts';
import {
  HINT_ARROWS,
  menuWidthForChars,
  MOUSE_LEFT_DOWN,
  MOUSE_LEFT_UP,
  MOUSE_MOVE,
  MOUSE_RIGHT_DOWN,
  MOUSE_WHEEL_DOWN,
  MOUSE_WHEEL_UP,
  type CapsuleMenu,
} from '../src/game/menu/capsuleMenu.ts';
import { PG_PLAYING } from '../src/game/play/playground.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import { keyName, keyNameCorrected } from '../src/game/menu/keyNames.ts';
import { MenuSystem } from '../src/game/menu/menuSystem.ts';
import { S, scramble, Settings } from '../src/game/settings.ts';
import { STATE_GAME, STATE_MENU } from '../src/game/state.ts';
import { loadScript } from '../tools/lib/compare.ts';
import { startSession, type Session } from '../tools/lib/node-host.ts';
import { DIK, VKEY } from '../tools/lib/script.ts';

/** A later run's Settings.dat (the main menu comes first): volume 50, levels 1, NORMAL, default keys. */
const LATER = 'tools/ref/settings/menu-default.dat';

/** A run from its first frame with the corrections `fixes` on ("none": the original). */
function run(fixes: string, settings = LATER): Session {
  return startSession({ name: 'fixes-menus', seed: 1, settings, steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) });
}

function frames(s: Session, n: number): void {
  for (let i = 0; i < n; i++) s.step();
}

/** A key press as a script's "tap" makes it: held for `hold` frames, its key-down message (and character) in the first. */
function tap(s: Session, key: string, hold = 2): void {
  const [vk, ch] = VKEY[key];
  s.app.keyboard.device[DIK[key]] = 0x80;
  s.app.onKeyDown(vk);
  if (ch !== null) s.app.onChar(ch);
  frames(s, hold);
  s.app.keyboard.device[DIK[key]] = 0;
  frames(s, 1);
}

/** `key` held for `n` frames, then two frames without it: a slider moves 50 units a second, 0.83 a frame. */
function holdKey(s: Session, key: string, n: number): void {
  s.app.keyboard.device[DIK[key]] = 0x80;
  frames(s, n);
  s.app.keyboard.device[DIK[key]] = 0;
  frames(s, 2);
}

/** Frames until the menu is the state, without a fade, and its panel is open. */
function settle(s: Session): MenuSystem {
  for (let i = 0; i < 400; i++) {
    const st = s.app.state;
    if (st && st.getId() === STATE_MENU && (st as MenuSystem).menu.state === 0 && s.app.fadeState === 0) return st as MenuSystem;
    s.step();
  }
  throw new Error('the menu did not come to rest');
}

/** From the open menu: for each number, Down until that item is selected, then Enter. */
function go(s: Session, ...items: number[]): MenuSystem {
  let m = settle(s);
  for (const i of items) {
    while (m.menu.last >= 0 && m.menu.sel !== i) tap(s, 'DOWN');
    tap(s, 'RETURN');
    m = settle(s);
  }
  return m;
}

/** The font as the game loads it. */
function fontOf(fixes: string): CapsuleApp {
  const { app } = run(fixes);
  app.loadAll();
  return app;
}

/** First and last column of `s` with a pixel (the font has no black pixel; a new surface is black). */
function inkColumns(s: Surface): [number, number] {
  let lo = s.width;
  let hi = -1;
  for (let y = 0; y < s.height; y++)
    for (let x = 0; x < s.width; x++)
      if (s.pixels[y * s.width + x] !== 0) {
        if (x < lo) lo = x;
        if (x > hi) hi = x;
      }
  return [lo, hi];
}

// ================================================================================================ decided

describe('centredTexts (D 21): centred texts are centred', () => {
  // the language strings the menus, the game's dialogs and the scenes draw at CENTER
  const CENTRED = [
    0x07, 0x08, 0x09, 0x0b, 0x0c, 0x10, 0x11, 0x13, 0x14, 0x16, 0x17, 0x21, 0x22, 0x23, 0x24, 0x29, 0x2a, 0x2b, 0x2d,
    0x2e, 0x30, 0x31, 0x33, 0x3f, 0x40, 0x44, 0x47, 0x48, 0x4f, 0x50, 0x51, 0x52,
  ];

  it('puts what is seen of each text of the seven languages on the middle of its panel, within half a pixel', () => {
    const app = fontOf('centredTexts');
    let tested = 0;
    for (let n = 0; n < 7; n++) {
      app.language.loadStrings(n);
      for (const i of CENTRED) {
        const str = app.language.get(i);
        // the widths of the panels (500: the scenes' panel)
        for (const w of [500, 552, 580, 648]) {
          if (app.font.textWidth(str) > w - 48) continue;
          tested++;
          const surf = new Surface(w, 14);
          app.font.drawText(CENTER, 0, surf, str, 1);
          const [lo, hi] = inkColumns(surf);
          expect(Math.abs((lo + hi) / 2 - (w - 1) / 2), `language ${n}, string 0x${i.toString(16)} "${str}", width ${w}`).toBeLessThanOrEqual(0.5);
        }
      }
    }
    expect(tested).toBeGreaterThan(800);
  });

  it('the original puts them left of the middle by about half their last letter', () => {
    // spec: menus section 2: "ENTER - SELECT" measures 141 + 11 (the final T again): x = 276 - 76 = 200,
    // and its pixels end at 339: their middle is 269.5, the panel's 275.5. Corrected: 206 to 345.
    for (const [fixes, x] of [['none', 200], ['centredTexts', 206]] as const) {
      const app = fontOf(fixes);
      const surf = new Surface(552, 14);
      app.font.drawText(CENTER, 0, surf, 'ENTER - SELECT', 1);
      expect(inkColumns(surf)[0], fixes).toBe(x);
    }
  });

  it('leaves the panel sizes and every other use of the measuring as they are', () => {
    const app = fontOf('centredTexts');
    expect(app.font.textWidth('W')).toBe(24);
    expect(app.font.textWidth('ENTER - SELECT')).toBe(152);
    expect(menuWidthForChars(app.font, 20)).toBe(552);
    expect(menuWidthForChars(app.font, 24)).toBe(648);
    // a text drawn at a given x stays where it was
    const surf = new Surface(300, 14);
    app.font.drawText(80, 0, surf, 'START GAME', 1);
    expect(inkColumns(surf)[0]).toBe(80);
  });

  it("offers the game's DrawTextCentered the same correction: the original's arithmetic when off, the box's middle when on", () => {
    const off = fontOf('none');
    const on = fontOf('centredTexts');
    // the boxes of the game's labels and of the countdown (spec: game 4.1, 4.4)
    const boxes: [number, number, string][] = [
      [590, 760, 'NEXT'],
      [40, 210, 'SCORE'],
      [40, 210, 'BEST SCORE'],
      [40, 210, 'LEVEL'],
      [590, 760, 'NEXT SPEED'],
      [614, 736, '9.38'],
      [650, 800, 'NEXT'],
      [250, 400, 'NEXT'],
    ];
    for (const [left, right, str] of boxes) {
      expect(off.font.centredBetween(left, right, str)).toBe(((right - left) >> 1) - (off.font.textWidth(str) >> 1) + left + 3);
      const surf = new Surface(800, 14);
      on.font.drawText(on.font.centredBetween(left, right, str), 0, surf, str, 1);
      const [lo, hi] = inkColumns(surf);
      expect(Math.abs((lo + hi) / 2 - (left + right - 1) / 2), str).toBeLessThanOrEqual(0.5);
    }
  });
});

describe('fullGlyphs (D 30): letters are drawn whole', () => {
  // the characters of font.gif with pixels in the last row of their cell (spec: engine-graphics 5.2)
  const LAST_ROW = 'QV\\_epvwèéêë';

  it('gives every glyph the 14 rows of its cell and `"` both its strokes; no other advance changes', () => {
    const off = fontOf('none').font;
    const on = fontOf('fullGlyphs').font;
    for (let c = 0; c < 256; c++) {
      const a = off.glyph[c];
      const b = on.glyph[c];
      expect(a.bottom - a.top).toBe(13);
      expect(b.bottom - b.top).toBe(14);
      expect(b.left).toBe(a.left);
      if (c === 0x22) {
        expect(a.right - a.left).toBe(4);
        expect(b.right - b.left).toBe(8);
      } else expect(b.right, `code 0x${c.toString(16)}`).toBe(a.right);
    }
  });

  it('draws the last pixel row of the twelve glyphs that have one, and never below it', () => {
    for (const [fixes, drawn] of [['none', false], ['fullGlyphs', true]] as const) {
      const font = fontOf(fixes).font;
      for (const ch of LAST_ROW) {
        const surf = new Surface(20, 20);
        font.drawText(2, 0, surf, ch, 1);
        const row = (y: number) => surf.pixels.subarray(y * 20, y * 20 + 20).some((p) => p !== 0);
        expect(row(13), `${fixes} ${ch}`).toBe(drawn);
        expect(row(14), `${fixes} ${ch}`).toBe(false);
      }
    }
  });

  it('draws the two strokes of `"`', () => {
    for (const [fixes, strokes] of [['none', 1], ['fullGlyphs', 2]] as const) {
      const font = fontOf(fixes).font;
      const surf = new Surface(20, 14);
      font.drawText(0, 0, surf, '"', 1);
      const cols = [...Array(20).keys()].filter((x) => [...Array(14).keys()].some((y) => surf.pixels[y * 20 + x] !== 0));
      const runs = cols.filter((x, i) => i === 0 || cols[i - 1] !== x - 1).length;
      expect(runs, fixes).toBe(strokes);
    }
  });

  it('makes the boxes of opaque text (the two-player numbers) as high as its spaces: 14 rows', () => {
    for (const [fixes, glyphRows] of [['none', 13], ['fullGlyphs', 14]] as const) {
      const font = fontOf(fixes).font;
      const surf = new Surface(60, 20);
      surf.fill(0x101010);
      font.drawText(0, 0, surf, '8 8', 0);
      const painted = (x: number) => [...Array(20).keys()].filter((y) => surf.pixels[y * 60 + x] !== 0x101010).length;
      expect(painted(1), `${fixes}: glyph`).toBe(glyphRows);
      expect(painted(font.glyph[0x38].right - font.glyph[0x38].left + 2), `${fixes}: space`).toBe(14);
    }
  });
});

describe('levelLatched (D 24): the start level stays as it was when Enter was pressed', () => {
  /**
   * menu-start2p (a recording of the original): Enter on the two-player level screen, then Left held from 11
   * frames later, through the closing of the panel and the fade, to the frame before the game state is
   * created. The first slider (player 1) is the active one.
   */
  function start2p(fixes: string): { shown: number; handed: number; blops: number } {
    const s = startSession(loadScript('menu-start2p'), { fixes: fixesFrom(fixes) });
    let shown = -1;
    let enter = -1;
    while (s.step()) {
      const m = s.app.state as MenuSystem;
      if (enter < 0 && m.screen === 5 && m.menu.state === 4 && m.menu.result === 0) {
        shown = m.menu.getSliderValue(0);
        enter = s.frame;
      }
    }
    expect(s.app.state?.getId()).toBe(STATE_MENU);
    const blop = s.app.sound[0].size;
    const blops = s.host.sounds.filter((e) => e[0] > enter && e[1] === 'play' && e[2] === blop).length;
    return { shown, handed: s.app.settings.p1Level, blops };
  }

  it('hands the game the level shown at Enter, and the slider makes no sound after it', () => {
    const on = start2p('levelLatched');
    expect(on.shown).toBeGreaterThan(2);
    expect(on.handed).toBe(on.shown);
    expect(on.blops).toBe(0);
  });

  it('the original goes on lowering the level, unseen and with the blop sound, while Left is held', () => {
    const off = start2p('none');
    expect(off.handed).toBeLessThan(off.shown - 2);
    expect(off.blops).toBeGreaterThan(20);
  });

  /** Enter on START AT LEVEL at level 10, and `during` once the panel has closed (the fade has begun). */
  function duringFade(fixes: string, during: (s: Session) => void): { s: Session; levels: number[]; screens: number[] } {
    const s = run(fixes);
    const m = go(s, 0, 0, 0);
    expect(m.screen).toBe(4);
    m.menu.setSliderValue(0, 10);
    tap(s, 'RETURN');
    while (s.app.fadeState !== 2) s.step();
    during(s);
    const levels: number[] = [];
    const screens: number[] = [];
    while (s.app.state?.getId() === STATE_MENU) {
      levels.push(s.app.settings.startLevel);
      screens.push((s.app.state as MenuSystem).screen);
      s.step();
    }
    expect(s.app.state?.getId()).toBe(STATE_GAME);
    return { s, levels, screens };
  }

  it('ignores Esc and Left during the fade; on Esc the original builds the previous screen and starts the game anyway', () => {
    const keys = (s: Session) => {
      s.app.keyboard.device[DIK.LEFT] = 0x80;
      frames(s, 8);
      tap(s, 'ESCAPE');
    };
    const on = duringFade('levelLatched', keys);
    expect(new Set(on.levels)).toEqual(new Set([10]));
    expect(new Set(on.screens)).toEqual(new Set([4]));
    const off = duringFade('none', keys);
    // Esc turned the closed panel into a cancelled one: the mode screen was built under the fade, and the
    // level the game gets is the one Left had reached by then
    expect(off.screens).toContain(3);
    expect(off.s.app.settings.startLevel).toBeLessThan(10);
  });

  it('ignores Enter during the fade (the original plays the menu sound again)', () => {
    for (const [fixes, sounds] of [['levelLatched', 0], ['none', 1]] as const) {
      let at = -1;
      const { s } = duringFade(fixes, (s) => {
        at = s.frame;
        tap(s, 'RETURN');
      });
      const sel = s.app.sound[18].size;
      expect(s.host.sounds.filter((e) => e[0] > at && e[1] === 'play' && e[2] === sel).length, fixes).toBe(sounds);
      expect(s.app.settings.startLevel).toBe(10);
    }
  });

  it('two players: Up and Right during the fade change nothing', () => {
    for (const fixes of ['levelLatched', 'none']) {
      const s = run(fixes);
      const m = go(s, 0, 1, 0);
      expect(m.screen).toBe(5);
      m.menu.setSliderValue(0, 4);
      m.menu.setSliderValue(1, 6);
      tap(s, 'RETURN');
      while (s.app.fadeState !== 2) s.step();
      tap(s, 'UP');
      s.app.keyboard.device[DIK.RIGHT] = 0x80;
      while (s.app.state?.getId() === STATE_MENU) s.step();
      const st = s.app.settings;
      if (fixes === 'levelLatched') expect([st.p1Level, st.p2Level]).toEqual([4, 6]);
      else expect(st.p2Level).toBeGreaterThan(6);
    }
  });
});

// =============================================================================================== proposed

describe('sliderRests (D 22): on the two-player level screen the slider that is not selected goes back to its line', () => {
  it('puts the deselected bug back on its line; the original leaves it where its circling was', () => {
    for (const fixes of ['sliderRests', 'none']) {
      const s = run(fixes);
      const m = go(s, 0, 1, 0);
      expect(m.screen).toBe(5);
      const first = m.menu.sliders[0];
      // Down when the circling bug is near the top of its circle (up to 10 pixels above its line)
      while (first.y - first.baseY > -9) s.step();
      tap(s, 'DOWN');
      expect(m.menu.getActiveSliderIndex()).toBe(1);
      const offsets = new Set<number>();
      for (let i = 0; i < 60; i++) {
        s.step();
        offsets.add(first.y - first.baseY);
      }
      if (fixes === 'sliderRests') expect([...offsets]).toEqual([0]);
      else {
        expect(offsets.size).toBe(1);
        expect([...offsets][0]).toBeLessThan(-8);
      }
    }
  });
});

describe('nameLimit (D 18): a name has at most 24 characters', () => {
  /** A score of 5000 handed to a new menu (first row of the best scores), `name` typed, Enter. */
  function nameEntry(fixes: string, name: string): Session {
    const s = run(fixes);
    settle(s);
    s.app.pendingScore = 5000;
    s.app.pendingLevel = 3;
    s.app.startMenu();
    expect(settle(s).screen).toBe(10);
    for (const ch of name) {
      s.app.onChar(ch.charCodeAt(0));
      s.step();
    }
    tap(s, 'RETURN');
    expect(settle(s).screen).toBe(1);
    return s;
  }

  it('takes 24 characters and leaves the next row its name; the original takes 25 and blanks the next name', () => {
    const name = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const on = nameEntry('nameLimit', name).app.settings;
    expect(on.str(on.scoreNameOffset(0), 25)).toBe(name.slice(0, 24));
    expect(on.str(on.scoreNameOffset(1), 25)).toBe('CAPMAN');
    const off = nameEntry('none', name).app.settings;
    expect(off.str(off.scoreNameOffset(0), 25)).toBe(name.slice(0, 25));
    expect(off.str(off.scoreNameOffset(1), 25)).toBe('');
  });

  it('shows a name that fills its 25 bytes (an older Settings.dat) without the next row after it', () => {
    for (const [fixes, shown] of [['nameLimit', 'ABCDEFGHIJKLMNOPQRSTUVWXY'], ['none', 'ABCDEFGHIJKLMNOPQRSTUVWXYJONES']] as const) {
      const s = run(fixes);
      const m = settle(s);
      const st = s.app.settings;
      st.bytes.set([...'ABCDEFGHIJKLMNOPQRSTUVWXY'].map((c) => c.charCodeAt(0)), st.scoreNameOffset(2));
      st.setStr(st.scoreNameOffset(3), 25, 'JONES');
      const tableName = (m as unknown as { tableName(offset: number): string }).tableName.bind(m);
      expect(tableName(st.scoreNameOffset(2)), fixes).toBe(shown);
    }
  });
});

describe('languageOnce (D 19): the language list shows once, at the very first start', () => {
  it('first run: Esc from the list leads to the main menu, and after a game the main menu comes, not the list', () => {
    for (const [fixes, afterEsc, afterGame] of [['languageOnce', 1, 1], ['none', 11, 15]] as const) {
      const s = run(fixes, 'fresh');
      expect(settle(s).screen).toBe(15);
      tap(s, 'ESCAPE');
      expect(settle(s).screen, `${fixes}: after Esc`).toBe(afterEsc);
      // a game left with EXIT TO MAIN MENU hands over (0, 1) and the application makes a new menu
      s.app.pendingScore = 0;
      s.app.pendingLevel = 1;
      s.app.startMenu();
      expect(settle(s).screen, `${fixes}: after a game`).toBe(afterGame);
    }
  });

  it('the list reached from SETTINGS still leads back to SETTINGS', () => {
    const s = run('languageOnce', 'fresh');
    settle(s);
    tap(s, 'RETURN');
    expect(settle(s).screen).toBe(1);
    const m = go(s, 2, 2);
    expect(m.screen).toBe(15);
    tap(s, 'ESCAPE');
    expect(settle(s).screen).toBe(11);
  });
});

describe('keyCapture (D 20): key capture waits for a fresh key press, takes one key, repaints after a cancel', () => {
  /** The controls screen of a later run, first row selected. */
  function controls(fixes: string): { s: Session; m: MenuSystem } {
    const s = run(fixes);
    const m = go(s, 2, 1);
    expect(m.screen).toBe(13);
    return { s, m };
  }

  /** The pixels of the panel where the key name of `row` (0..9) is drawn. */
  function nameRow(m: MenuSystem, row: number): number[] {
    const out: number[] = [];
    const y0 = 26 + 16 * (row + 3);
    for (let y = y0; y < y0 + 16; y++) for (let x = 400; x < m.menu.w - 24; x++) out.push(m.menu.surf.pixels[y * m.menu.w + x]);
    return out;
  }

  const capturing = (m: MenuSystem) => m.helper!.x > 200;
  const key = (s: Session) => s.app.settings.key(0, 0);

  it('repaints the key name when Enter cancels a capture; the original leaves "???" or a blank', () => {
    for (const [fixes, repainted] of [['keyCapture', true], ['none', false]] as const) {
      const { s, m } = controls(fixes);
      const before = nameRow(m, 0);
      tap(s, 'RETURN');
      expect(capturing(m)).toBe(true);
      frames(s, 10);
      tap(s, 'RETURN');
      expect(capturing(m)).toBe(false);
      frames(s, 2);
      expect(nameRow(m, 0).join() === before.join(), fixes).toBe(repainted);
    }
  });

  it('does not take a key that was already held when the capture began; the original binds it at once', () => {
    for (const fixes of ['keyCapture', 'none']) {
      const { s, m } = controls(fixes);
      s.app.keyboard.device[DIK.LSHIFT] = 0x80;
      frames(s, 2);
      tap(s, 'RETURN');
      frames(s, 3);
      if (fixes === 'none') {
        expect(key(s)).toBe(DIK.LSHIFT);
        expect(capturing(m)).toBe(false);
        continue;
      }
      expect(capturing(m)).toBe(true);
      s.app.keyboard.device[DIK.LSHIFT] = 0;
      frames(s, 3);
      expect(capturing(m)).toBe(true);
      tap(s, 'Z');
      expect(key(s)).toBe(DIK.Z);
      expect(capturing(m)).toBe(false);
    }
  });

  it('does not bind the numpad Enter that started the capture', () => {
    for (const [fixes, bound] of [['keyCapture', DIK.LEFT], ['none', DIK.NUMPADENTER]] as const) {
      const { s } = controls(fixes);
      tap(s, 'NUMPADENTER');
      frames(s, 5);
      expect(key(s), fixes).toBe(bound);
    }
  });

  it('takes one key of several pressed together (the first found); the original the highest code', () => {
    for (const [fixes, bound] of [['keyCapture', DIK.Z], ['none', DIK.DELETE]] as const) {
      const { s } = controls(fixes);
      tap(s, 'RETURN');
      frames(s, 5);
      for (const k of ['Z', 'DELETE', 'F5']) s.app.keyboard.device[DIK[k]] = 0x80;
      frames(s, 3);
      for (const k of ['Z', 'DELETE', 'F5']) s.app.keyboard.device[DIK[k]] = 0;
      frames(s, 2);
      expect(key(s), fixes).toBe(bound);
    }
  });

  it('ends a capture on Esc: no key pressed while the panel closes is taken', () => {
    for (const [fixes, bound] of [['keyCapture', DIK.LEFT], ['none', DIK.A]] as const) {
      const { s } = controls(fixes);
      tap(s, 'RETURN');
      frames(s, 5);
      tap(s, 'ESCAPE');
      tap(s, 'A');
      frames(s, 30);
      expect(key(s), fixes).toBe(bound);
    }
  });

  it('names the keys right of L as on the keyboard, the key left of Z, and a key without a name by its number', () => {
    expect([0x27, 0x28, 0x29, 0x2b].map(keyName)).toEqual(['\\', ':', "'", '\\']);
    expect([0x27, 0x28, 0x29, 0x2b].map(keyNameCorrected)).toEqual([';', "'", '`', '\\']);
    expect(keyName(0x56)).toBe('Unknown key.');
    expect(keyNameCorrected(0x56)).toBe('<');
    expect(keyNameCorrected(0x8d)).toBe('KEY 141');
    for (let c = 0; c < 256; c++) {
      if (![0x27, 0x28, 0x29, 0x56].includes(c) && keyName(c) !== 'Unknown key.') expect(keyNameCorrected(c)).toBe(keyName(c));
    }
  });
});

describe('onePressPerKey (D 23): a held Enter or Esc acts once', () => {
  /** `count` key-down messages of `key`, one a frame, while the key is held: what the system repeats. */
  function hold(s: Session, key: string, count: number): void {
    s.app.keyboard.device[DIK[key]] = 0x80;
    for (let i = 0; i < count; i++) {
      s.app.onKeyDown(VKEY[key][0]);
      s.step();
    }
    s.app.keyboard.device[DIK[key]] = 0;
    s.step();
  }

  it('Enter held on the main menu opens one screen; the original runs through three (as in menu-repeat)', () => {
    for (const [fixes, screen] of [['onePressPerKey', 2], ['none', 4]] as const) {
      const s = run(fixes);
      settle(s);
      hold(s, 'RETURN', 20);
      expect(settle(s).screen, fixes).toBe(screen);
      if (fixes === 'onePressPerKey') {
        // a new press acts again
        tap(s, 'RETURN');
        expect(settle(s).screen).toBe(3);
      }
    }
  });

  it('Esc held goes back one screen; the original all the way to the main menu', () => {
    for (const [fixes, screen] of [['onePressPerKey', 2], ['none', 1]] as const) {
      const s = run(fixes);
      go(s, 0, 0);
      hold(s, 'ESCAPE', 40);
      expect(settle(s).screen, fixes).toBe(screen);
    }
  });

  it('leaves the joystick as it was: each press of a button is an Enter', () => {
    const s = run('onePressPerKey');
    settle(s);
    const joy = s.app.joystick[0];
    joy.connected = true;
    joy.buttonCount = 4;
    for (const screen of [2, 3]) {
      joy.device.buttons[0] = 0x80;
      frames(s, 7);
      joy.device.buttons[0] = 0;
      expect(settle(s).screen).toBe(screen);
    }
  });
});

describe('volumePreview (D 25): the volume slider is heard on every sound at once', () => {
  // blop, menumove, menusel, menumusic, gamemusic (hundredths of a decibel)
  const volumes = (s: Session) => [0, 17, 18, 21, 22].map((i) => s.app.sound[i].getVolume(0));

  it('sets every sound, the music included, while the slider moves, and puts them back on Esc', () => {
    const cases = [
      ['volumePreview', [-1200, -1200, -1200, -1200, -1200]],
      ['none', [-1200, -3000, -1200, -3000, -3000]],
    ] as const;
    for (const [fixes, moved] of cases) {
      const s = run(fixes);
      const m = go(s, 2, 0);
      expect(m.screen).toBe(12);
      expect(volumes(s)).toEqual([-3000, -3000, -3000, -3000, -3000]);
      // 18 slider units at 50 a second: from 50 to 68
      s.app.keyboard.device[DIK.RIGHT] = 0x80;
      frames(s, 22);
      s.app.keyboard.device[DIK.RIGHT] = 0;
      frames(s, 2);
      expect(m.menu.getSliderValue(0)).toBe(68);
      expect(volumes(s), fixes).toEqual(moved);
      tap(s, 'ESCAPE');
      expect(settle(s).screen).toBe(11);
      expect(volumes(s), fixes).toEqual([-3000, -3000, -3000, -3000, -3000]);
    }
  });
});

describe('cursorBlinks (D 26): the text cursor blinks', () => {
  it('shows the cursor half a second, hides it half a second, and shows it at once when a character is typed', () => {
    for (const fixes of ['cursorBlinks', 'none']) {
      const s = run(fixes);
      settle(s);
      s.app.pendingScore = 5000;
      s.app.pendingLevel = 3;
      s.app.startMenu();
      const m = settle(s);
      expect(m.screen).toBe(10);
      const seen: boolean[] = [];
      for (let i = 0; i < 128; i++) {
        s.step();
        seen.push(m.writer.display.endsWith('<'));
      }
      const runs: number[] = [];
      let n = 1;
      for (let i = 1; i < seen.length; i++) {
        if (seen[i] === seen[i - 1]) n++;
        else {
          runs.push(n);
          n = 1;
        }
      }
      if (fixes === 'none') expect(runs).toEqual([]);
      else {
        // shown, then hidden, for 32 frames at a time (two counts of a quarter second, 16 frames each)
        expect(runs.length).toBeGreaterThanOrEqual(3);
        expect(runs.slice(1)).toEqual(runs.slice(1).map(() => 32));
        while (m.writer.display.endsWith('<')) s.step();
        s.app.onChar('A'.charCodeAt(0));
        s.step();
        expect(m.writer.display.endsWith('A<')).toBe(true);
      }
    }
  });
});

describe('savesAtOnce (D 27): settings and scores are saved as soon as they change', () => {
  const saved = (s: Session) => {
    const f = s.host.saved['Settings.dat'];
    return f ? scramble('Settings.dat', f.slice()) : null;
  };

  it('saves a new key at the end of the frame that sets it; the original waits for the exit', () => {
    for (const fixes of ['savesAtOnce', 'none']) {
      const s = run(fixes);
      go(s, 2, 1);
      // nothing has changed yet: nothing is written
      expect(saved(s)).toBe(null);
      tap(s, 'RETURN');
      frames(s, 3);
      tap(s, 'Z');
      expect(s.app.settings.key(0, 0)).toBe(DIK.Z);
      const file = saved(s);
      if (fixes === 'none') expect(file).toBe(null);
      else expect(new DataView(file!.buffer).getInt32(0x1800, true)).toBe(DIK.Z);
    }
  });

  it('saves the new row of a table at once, and the name once it is typed', () => {
    const s = run('savesAtOnce');
    settle(s);
    s.app.pendingScore = 5000;
    s.app.pendingLevel = 3;
    s.app.startMenu();
    s.step();
    const nameless = s.app.language.get(0x2c);
    expect(String.fromCharCode(...saved(s)!.subarray(0x18, 0x18 + nameless.length))).toBe(nameless);
    settle(s);
    for (const ch of 'ADA') {
      s.app.onChar(ch.charCodeAt(0));
      s.step();
    }
    tap(s, 'RETURN');
    settle(s);
    expect(String.fromCharCode(...saved(s)!.subarray(0x18, 0x1c))).toBe('ADA\0');
  });
});

describe('endingPad (D 29): a gamepad or the TV remote brings up the panel of the ending at once', () => {
  it('takes a press of the A button (the remote\'s OK) in the first 30 seconds of the ending', () => {
    for (const [fixes, panelUp] of [['endingPad', true], ['none', false]] as const) {
      const script = loadScript('scene-final');
      const s = startSession({ ...script, steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) });
      frames(s, 120);
      const scene = s.app.state as unknown as { waitTimer: number; getId(): number };
      expect(scene.getId()).toBe(6);
      expect(scene.waitTimer).toBeGreaterThan(20);
      const joy = s.app.joystick[0];
      joy.connected = true;
      joy.buttonCount = 4;
      joy.device.buttons[0] = 0x80;
      frames(s, 7);
      joy.device.buttons[0] = 0;
      frames(s, 2);
      expect(scene.waitTimer < 0, fixes).toBe(panelUp);
    }
  });
});

// ================================================================================== added (not an oddity)

describe('musicVolume (added): MUSIC VOLUME, a slider of its own for the music', () => {
  /** blop, drop, menusel and the tick's two voices: effects (hundredths of a decibel) */
  const effects = (s: Session) => [s.app.sound[0].getVolume(0), s.app.sound[1].getVolume(0), s.app.sound[18].getVolume(0), s.app.sound[15].getVolume(0), s.app.sound[15].getVolume(1)];
  /** menumusic, gamemusic */
  const music = (s: Session) => [s.app.sound[21].getVolume(0), s.app.sound[22].getVolume(0)];
  const five = (v: number) => [v, v, v, v, v];

  /** A run whose Settings.dat is `file` (the main menu comes first). */
  function runFile(fixes: string, file: Uint8Array): Session {
    return startSession({ name: 'fixes-menus', seed: 1, settings: 'fresh', steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) }, { 'Settings.dat': file });
  }

  /** From the main menu: SETTINGS, SOUNDS. */
  function volumeScreen(s: Session): MenuSystem {
    const m = go(s, 2, 0);
    expect(m.screen).toBe(12);
    return m;
  }

  /** The sliders set to `values`, then Enter: back on SETTINGS. */
  function confirm(s: Session, m: MenuSystem, ...values: number[]): void {
    values.forEach((v, i) => m.menu.setSliderValue(i, v));
    tap(s, 'RETURN');
    expect(settle(s).screen).toBe(11);
  }

  const sliders = (m: MenuSystem) => m.menu.sliders.map((_, i) => m.menu.getSliderValue(i));

  it('shows SOUND VOLUME and MUSIC VOLUME with a slider each, on a panel as high as the two-player level screen; the original one slider', () => {
    const cases = [
      ['musicVolume', [['SOUND VOLUME', 30], ['MUSIC VOLUME', 110]], [60, 140], 264],
      ['none', [['SOUND VOLUME', 30]], [60], 180],
    ] as const;
    for (const [fixes, texts, tracks, h] of cases) {
      const s = run(fixes);
      const m = volumeScreen(s);
      // the screen built once more, its texts noted
      const drawn: [string, number][] = [];
      const draw = m.menu.drawTextAt.bind(m.menu);
      m.menu.drawTextAt = (str: string, x: number, y: number) => {
        expect(x).toBe(CENTER);
        drawn.push([str, y]);
        draw(str, x, y);
      };
      m.enterScreen(12);
      expect(drawn, fixes).toEqual(texts);
      expect([m.menu.w, m.menu.h], fixes).toEqual([552, h]);
      // each slider from 0 to 100, its number on the line of its text, its track 30 pixels lower
      expect(m.menu.sliders.map((sl) => [sl.min, sl.max, sl.valueY, sl.baseY - (300 - h / 2) + 12]), fixes).toEqual(texts.map(([, y], i) => [0, 100, y, tracks[i]]));
    }
  });

  it('Up and Down choose the slider and Left and Right move the chosen one only; in the original Up and Down do nothing', () => {
    for (const fixes of ['musicVolume', 'none']) {
      const s = run(fixes);
      const m = volumeScreen(s);
      const sounds = s.host.sounds.length;
      tap(s, 'DOWN');
      // no menu sound for Up and Down here, as on the two-player level screen
      expect(s.host.sounds.length).toBe(sounds);
      const active = m.menu.getActiveSliderIndex();
      holdKey(s, 'LEFT', 23);
      if (fixes === 'none') {
        expect(active).toBe(0);
        expect(sliders(m)).toEqual([30]);
        continue;
      }
      expect(active).toBe(1);
      expect(sliders(m)).toEqual([50, 30]);
      tap(s, 'UP');
      expect(m.menu.getActiveSliderIndex()).toBe(0);
      holdKey(s, 'RIGHT', 13);
      expect(sliders(m)).toEqual([60, 30]);
    }
  });

  it('Enter keeps the music volume at 0x17f0 and gives the effects and the music their own volumes; the original one volume to all', () => {
    for (const fixes of ['musicVolume', 'none']) {
      const s = run(fixes);
      confirm(s, volumeScreen(s), 60, 30);
      const st = s.app.settings;
      expect(st.volume, fixes).toBe(6000);
      if (fixes === 'musicVolume') {
        expect([st.i32(S.musicVolume), st.i32(S.musicVolumeSet), st.musicVolume]).toEqual([3000, 1, 3000]);
        // position p is p - 80 dB below 80, as the original's one slider
        expect(effects(s)).toEqual(five(-2000));
        expect(music(s)).toEqual([-5000, -5000]);
      } else {
        expect(st.bytes.subarray(0x17f0, 0x1800).every((b) => b === 0)).toBe(true);
        expect([...effects(s), ...music(s)]).toEqual([...five(-2000), -2000, -2000]);
      }
    }
  });

  it('with volumePreview each slider is heard at once in its own sounds, the music slider starts the menu music; Esc puts the stored volumes back', () => {
    const s = run('musicVolume,volumePreview');
    const m = volumeScreen(s);
    const mm = s.app.sound[21];
    const plays = () => s.host.sounds.filter((e) => e[1] === 'play' && e[2] === mm.size).length;
    expect(mm.isPlaying(0)).toBe(0);
    holdKey(s, 'RIGHT', 22);
    expect(sliders(m)).toEqual([68, 50]);
    expect(effects(s)).toEqual(five(-1200));
    expect(music(s)).toEqual([-3000, -3000]);
    expect(plays()).toBe(0);
    tap(s, 'DOWN');
    holdKey(s, 'LEFT', 23);
    expect(sliders(m)).toEqual([68, 30]);
    expect(effects(s)).toEqual(five(-1200));
    expect(music(s)).toEqual([-5000, -5000]);
    expect(mm.isPlaying(0)).toBe(1);
    expect(plays()).toBe(1);
    tap(s, 'ESCAPE');
    expect(settle(s).screen).toBe(11);
    expect([...effects(s), ...music(s)]).toEqual([...five(-3000), -3000, -3000]);
    // the music plays on, at the stored volume
    expect(mm.isPlaying(0)).toBe(1);
    expect(s.app.settings.hasMusicVolume).toBe(false);
  });

  it('without volumePreview, as in the original: the first slider is heard in the two sounds of the menu only, the music changes at Enter', () => {
    const s = run('musicVolume');
    const m = volumeScreen(s);
    holdKey(s, 'RIGHT', 22);
    expect(effects(s)).toEqual([-1200, -3000, -1200, -3000, -3000]);
    tap(s, 'DOWN');
    holdKey(s, 'LEFT', 23);
    expect(sliders(m)).toEqual([68, 30]);
    expect(music(s)).toEqual([-3000, -3000]);
    expect(s.app.sound[21].isPlaying(0)).toBe(0);
    tap(s, 'RETURN');
    expect(settle(s).screen).toBe(11);
    expect(effects(s)).toEqual(five(-1200));
    expect(music(s)).toEqual([-5000, -5000]);
  });

  it('music at 0 is never started and its random number is drawn every frame, as the original draws it with the sound off', () => {
    const cases = [
      ['musicVolume', 0, false],
      ['musicVolume', 40, true],
      ['none', 0, true],
    ] as const;
    for (const [fixes, musicAt, started] of cases) {
      const s = run(fixes);
      confirm(s, volumeScreen(s), 50, musicAt);
      s.app.sound[21].stop(0);
      // the music's random test made to succeed from now on
      const rng = s.app.rng;
      const int = rng.int.bind(rng);
      let draws = 0;
      rng.int = (a: number, b: number) => {
        if (a !== 0 || b !== 3500) return int(a, b);
        draws++;
        return 0;
      };
      frames(s, 10);
      expect(s.app.sound[21].isPlaying(0) === 1, `${fixes}, music ${musicAt}`).toBe(started);
      expect(draws, `${fixes}, music ${musicAt}`).toBe(started ? 1 : 10);
    }
  });

  it('music set to 0 stops the music that plays (here started by the preview)', () => {
    const s = run('reloaded');
    const m = volumeScreen(s);
    tap(s, 'DOWN');
    holdKey(s, 'LEFT', 5);
    expect(s.app.sound[21].isPlaying(0)).toBe(1);
    m.menu.setSliderValue(1, 0);
    frames(s, 2);
    // silent while the slider is at 0, stopped once Enter keeps it
    expect(music(s)).toEqual([-10000, -10000]);
    expect(s.app.sound[21].isPlaying(0)).toBe(1);
    tap(s, 'RETURN');
    expect(settle(s).screen).toBe(11);
    expect(s.app.settings.musicVolume).toBe(0);
    expect(s.app.sound[21].isPlaying(0)).toBe(0);
    const last = s.host.sounds[s.host.sounds.length - 1];
    expect([last[1], last[2]]).toEqual(['stop', s.app.sound[21].size]);
  });

  it('effects at 0 are silent while the music plays on; both at 0 switch the sound system off, as the original volume 0 does', () => {
    const s = run('musicVolume');
    confirm(s, volumeScreen(s), 0, 40);
    expect(s.app.soundStarted).toBe(true);
    expect(effects(s)).toEqual(five(-10000));
    expect(music(s)).toEqual([-4000, -4000]);
    confirm(s, go(s, 0), 0, 0);
    expect(s.app.soundStarted).toBe(false);
    expect(s.app.sound[21].voiceCount).toBe(0);
    // the screen starts it so that the sliders can be heard; Esc leaves it off again
    go(s, 0);
    expect(s.app.soundStarted).toBe(true);
    tap(s, 'ESCAPE');
    expect(settle(s).screen).toBe(11);
    expect(s.app.soundStarted).toBe(false);
  });

  it('starts the sound system at start-up when only the music is above 0; the original, with its one volume at 0, does not', () => {
    const st = new Settings();
    st.volume = 0;
    st.musicVolume = 4000;
    for (const [fixes, on] of [['musicVolume', true], ['none', false]] as const) {
      const s = runFile(fixes, st.save());
      settle(s);
      expect(s.app.soundStarted, fixes).toBe(on);
    }
  });

  it('Settings.dat keeps its 6264 bytes and gives the two volumes back; the original reads it as its own and writes the bytes back unchanged', () => {
    const s = run('musicVolume');
    confirm(s, volumeScreen(s), 60, 30);
    s.app.saveSettings();
    const file = s.host.saved['Settings.dat'];
    expect(file.length).toBe(6264);
    const plain = scramble('Settings.dat', file.slice());
    expect(new DataView(plain.buffer).getInt32(0x17f0, true)).toBe(3000);
    // read back: the sounds have their volumes from the start, the sliders show them
    const again = runFile('musicVolume', file);
    settle(again);
    expect(effects(again)).toEqual(five(-2000));
    expect(music(again)).toEqual([-5000, -5000]);
    expect(sliders(volumeScreen(again))).toEqual([60, 30]);
    // the original's way (every switch off, the Windows game's code): the file passes its seven checks (no reset
    // to the defaults: the volume stays 60), the one volume is every sound's, and the file is written back as it
    // was read, the music volume included
    const orig = runFile('none', file);
    settle(orig);
    expect(orig.app.settings.volume).toBe(6000);
    expect([...effects(orig), ...music(orig)]).toEqual([...five(-2000), -2000, -2000]);
    orig.app.saveSettings();
    expect(orig.host.saved['Settings.dat']).toEqual(file);
  });

  it('a Settings.dat without it (the Windows game\'s, an earlier Capsule Reloaded\'s) and a first run: the music follows the sound volume', () => {
    // menu-played.dat: volume 33, nothing at 0x17f0
    const s = run('musicVolume', 'tools/ref/settings/menu-played.dat');
    settle(s);
    expect(s.app.settings.hasMusicVolume).toBe(false);
    expect(music(s)).toEqual([-4700, -4700]);
    expect(sliders(volumeScreen(s))).toEqual([33, 33]);
    // a first run: the defaults, 50 and 50
    const first = run('musicVolume', 'fresh');
    expect(settle(first).screen).toBe(15);
    expect(sliders(go(first, 0, 2, 0))).toEqual([50, 50]);
    // a value without its mark, or out of range, is no music volume
    const st = new Settings();
    st.setI32(S.musicVolume, 3000);
    expect([st.hasMusicVolume, st.musicVolume]).toEqual([false, 5000]);
    st.setI32(S.musicVolumeSet, 1);
    expect([st.hasMusicVolume, st.musicVolume]).toEqual([true, 3000]);
    st.setI32(S.musicVolume, 10100);
    expect([st.hasMusicVolume, st.musicVolume]).toEqual([false, 5000]);
  });

  it('with levelLatched the music slider keeps the value it shows at Enter; without, Left held while the panel closes still lowers it', () => {
    for (const fixes of ['musicVolume,levelLatched', 'musicVolume']) {
      const s = run(fixes);
      const m = volumeScreen(s);
      tap(s, 'DOWN');
      m.menu.setSliderValue(1, 40);
      frames(s, 2);
      // Enter, and Left held from the next frame until SETTINGS is open
      s.app.keyboard.device[DIK.RETURN] = 0x80;
      s.app.onKeyDown(VKEY.RETURN[0]);
      frames(s, 1);
      s.app.keyboard.device[DIK.RETURN] = 0;
      s.app.keyboard.device[DIK.LEFT] = 0x80;
      expect(settle(s).screen).toBe(11);
      s.app.keyboard.device[DIK.LEFT] = 0;
      if (fixes === 'musicVolume') expect(s.app.settings.musicVolume).toBeLessThan(3000);
      else expect(s.app.settings.musicVolume).toBe(4000);
      expect(s.app.settings.volume).toBe(5000);
    }
  });

  it('fits the two labels of the seven languages between the border and the number of their slider', () => {
    const app = fontOf('musicVolume');
    for (let n = 0; n < 7; n++) {
      app.language.loadStrings(n);
      for (const i of [0x33, 0x34]) {
        const str = app.language.get(i);
        const w = app.font.textWidth(str);
        // centred on the 552-pixel panel: clear of its 24-pixel border, and of the number, which starts at x 480
        expect((552 - w) >> 1, `language ${n} "${str}"`).toBeGreaterThan(24 + 10);
        expect((552 + w) >> 1, `language ${n} "${str}"`).toBeLessThan(480 - 10);
      }
    }
  });
});

describe('volumeCurve (D 12): the volume sliders follow an even curve, 15 dB less for each halving of the position', () => {
  /** the volume of every voice of the 23 sounds (the tick has two), hundredths of a decibel */
  const voices = (s: Session) => [...s.app.sound.map((w) => w.getVolume(0)), s.app.sound[15].getVolume(1)];

  it('gives position 100 full volume, 50 -15 dB, 25 -30 dB, 10 -50 dB, 1 -100 dB and 0 silence', () => {
    const table = [
      [100, 0],
      [80, -483],
      [65, -932],
      [50, -1500],
      [25, -3000],
      [10, -4983],
      [1, -9966],
      [0, -10000],
    ];
    for (const [p, a] of table) expect(curveAttenuation(p * 100), `position ${p}`).toBe(a);
  });

  it('a first run is at the default 50: -15 dB on every sound, the music too; the original -30 dB', () => {
    const cases = [
      ['volumeCurve', -1500],
      ['volumeCurve,musicVolume', -1500],
      ['none', -3000],
    ] as const;
    for (const [fixes, a] of cases) {
      const s = run(fixes, 'fresh');
      expect(settle(s).screen).toBe(15);
      expect(s.app.settings.volume).toBe(5000);
      expect(new Set(voices(s)), fixes).toEqual(new Set([a]));
    }
  });

  it('the preview (with D 25 every sound, without it the two of the menu) and Enter use the curve; Esc goes back', () => {
    for (const fixes of ['volumeCurve,volumePreview', 'volumeCurve']) {
      const s = run(fixes);
      const m = go(s, 2, 0);
      holdKey(s, 'RIGHT', 22);
      expect(m.menu.getSliderValue(0)).toBe(68);
      expect([s.app.sound[0].getVolume(0), s.app.sound[18].getVolume(0)], fixes).toEqual([-835, -835]);
      expect(s.app.sound[22].getVolume(0), fixes).toBe(fixes === 'volumeCurve' ? -1500 : -835);
      tap(s, 'ESCAPE');
      expect(settle(s).screen).toBe(11);
      expect(new Set(voices(s)), fixes).toEqual(new Set([-1500]));
      go(s, 0).menu.setSliderValue(0, 68);
      tap(s, 'RETURN');
      expect(settle(s).screen).toBe(11);
      expect(new Set(voices(s)), fixes).toEqual(new Set([-835]));
      // 0 is still off: Enter at 0 switches the sound system off
      go(s, 0).menu.setSliderValue(0, 0);
      tap(s, 'RETURN');
      expect(settle(s).screen).toBe(11);
      expect(s.app.soundStarted).toBe(false);
    }
  });

  it('with musicVolume each slider is on the curve, and both at 0 are still off', () => {
    const s = run('volumeCurve,musicVolume,volumePreview');
    const m = go(s, 2, 0);
    m.menu.setSliderValue(0, 68);
    m.menu.setSliderValue(1, 30);
    frames(s, 2);
    const fxMusic = () => [s.app.sound[1].getVolume(0), s.app.sound[15].getVolume(1), s.app.sound[21].getVolume(0), s.app.sound[22].getVolume(0)];
    expect(fxMusic()).toEqual([-835, -835, -2605, -2605]);
    tap(s, 'RETURN');
    expect(settle(s).screen).toBe(11);
    expect(fxMusic()).toEqual([-835, -835, -2605, -2605]);
    const again = go(s, 0);
    again.menu.setSliderValue(0, 0);
    again.menu.setSliderValue(1, 0);
    tap(s, 'RETURN');
    expect(settle(s).screen).toBe(11);
    expect(s.app.soundStarted).toBe(false);
  });
});

describe('browserLanguage (added): a first run in a language the game has starts in it, at the main menu', () => {
  /** A first run (no Settings.dat) with `language` from the page, and `cfg` in Languages/lang.cfg when given. */
  function firstRun(fixes: string, language?: number, cfg?: number, settings = 'fresh'): Session {
    const files: Record<string, Uint8Array> = {};
    if (cfg !== undefined) files['Languages/lang.cfg'] = Uint8Array.of(cfg, 0, 0, 0);
    return startSession({ name: 'fixes-menus', seed: 1, settings, steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes), language }, files);
  }
  const cfgSaved = (s: Session) => s.host.saved['Languages/lang.cfg'];

  it('language 3: the main menu comes first, in German, and lang.cfg is written as a choice on the list writes it', () => {
    for (const fixes of ['browserLanguage', 'reloaded']) {
      const s = firstRun(fixes, 3);
      const m = settle(s);
      expect(m.screen, fixes).toBe(1);
      expect(s.app.language.current).toBe(3);
      expect(m.menu.items[0].text).toBe('SPIEL ANFANGEN');
      expect([...cfgSaved(s)]).toEqual([3, 0, 0, 0]);
      // still a first run (no Settings.dat yet); after a game the main menu comes again (the original's first run
      // brings the list back after every game)
      expect(s.app.settingsMissing).toBe(1);
      s.app.pendingScore = 0;
      s.app.pendingLevel = 1;
      s.app.startMenu();
      expect(settle(s).screen, fixes).toBe(1);
    }
  });

  it('a language chosen before (lang.cfg) wins over the page\'s; the main menu comes first all the same', () => {
    const s = firstRun('browserLanguage', 3, 4);
    const m = settle(s);
    expect(m.screen).toBe(1);
    expect(s.app.language.current).toBe(4);
    // the French language file's own text (sic)
    expect(m.menu.items[0].text).toBe('COMMENCEr LE JEU');
    expect(cfgSaved(s)).toBeUndefined();
  });

  it('without a language from the page, or with one the game does not have, the list comes first as before', () => {
    for (const language of [undefined, 7, -1, 2.5]) {
      const s = firstRun('browserLanguage', language);
      expect(settle(s).screen, `language ${language}`).toBe(15);
      expect(s.app.language.current).toBe(0);
      expect(cfgSaved(s)).toBeUndefined();
    }
  });

  it('switch off: the list comes first whatever the page found', () => {
    const s = firstRun('none', 3);
    expect(settle(s).screen).toBe(15);
    expect(s.app.language.current).toBe(0);
    expect(cfgSaved(s)).toBeUndefined();
  });

  it('a later run (a Settings.dat) is left as it was: the stored language, or English without lang.cfg', () => {
    for (const [cfg, current] of [[2, 2], [undefined, 0]] as const) {
      const s = firstRun('browserLanguage', 3, cfg, LATER);
      expect(settle(s).screen).toBe(1);
      expect(s.app.language.current).toBe(current);
      expect(cfgSaved(s)).toBeUndefined();
    }
  });
});

describe('mouseMenus (added): the mouse in the menus, the dialogs and the scenes', () => {
  /** A mouse message as the page hands it to the game (between two frames), then `n` frames. */
  function mouse(s: Session, kind: number, [x, y]: [number, number], n = 1): void {
    s.app.onMouse(kind, x, y);
    frames(s, n);
  }

  /** A click: the left button down at `at`, up a frame later. */
  function click(s: Session, at: [number, number]): void {
    mouse(s, MOUSE_LEFT_DOWN, at);
    mouse(s, MOUSE_LEFT_UP, at);
  }

  /** On the screen: a point of the line of item `i` of an open panel, a little right of where its text starts. */
  const item = (m: CapsuleMenu, i: number): [number, number] => [m.screenLeft + 120, m.screenTop + 52 + 25 * i];

  /** On the screen: a point of the hint line naming `key` (VK.RETURN, VK.ESCAPE, HINT_ARROWS), `along` (0 to 1) its box. */
  function hint(m: CapsuleMenu, key: number, along = 0.5): [number, number] {
    const h = m.hints.find((k) => k.key === key);
    if (!h) throw new Error(`no hint line names the key ${key}`);
    return [m.screenLeft + Math.floor(h.left + (h.right - h.left) * along), m.screenTop + ((h.top + h.bottom) >> 1)];
  }

  /** On the screen: the middle of slider `i`'s bug when the slider is at `v`. */
  function knob(m: CapsuleMenu, i: number, v: number): [number, number] {
    const s = m.sliders[i];
    return [Math.round(s.x0 + 20 + ((v - s.min) / (s.max - s.min)) * (s.x1 - s.x0)), s.baseY + 20];
  }

  /** The sounds the game plays from now on (PlaySound), as wave numbers (SND). */
  function sounds(app: CapsuleApp): number[] {
    const heard: number[] = [];
    const play = app.playSound.bind(app);
    app.playSound = (i: number) => {
      heard.push(i);
      play(i);
    };
    return heard;
  }

  /** The key-down messages the application gets from now on. */
  function keys(app: CapsuleApp): number[] {
    const got: number[] = [];
    const down = app.onKeyDown.bind(app);
    app.onKeyDown = (vk: number) => {
      got.push(vk);
      down(vk);
    };
    return got;
  }

  it('is on in RELOADED, off in LEGACY (the 2008 mode) and ORIGINAL', () => {
    expect(RELOADED.mouseMenus).toBe(true);
    expect(LEGACY.mouseMenus).toBe(false);
    expect(ORIGINAL.mouseMenus).toBe(false);
  });

  it('finds the items by their 25-pixel lines, the hint lines by their text, the sliders by their bugs, on the screen', () => {
    const s = run('mouseMenus');
    const menu = settle(s).menu;
    // the main menu: 552 x 270, centred on (400, 300)
    const [L, T] = [menu.screenLeft, menu.screenTop];
    expect([L, T, menu.w, menu.h]).toEqual([124, 165, 552, 270]);
    // item i: from y 40 + 25 i of the panel, 25 pixels high, inside the border (24 pixels on either side)
    expect(menu.itemAt(L + 24, T + 40)).toBe(0);
    expect(menu.itemAt(L + 23, T + 40)).toBe(-1);
    expect(menu.itemAt(L + 527, T + 64)).toBe(0);
    expect(menu.itemAt(L + 528, T + 64)).toBe(-1);
    expect(menu.itemAt(L + 300, T + 39)).toBe(-1);
    expect(menu.itemAt(L + 300, T + 65)).toBe(1);
    expect(menu.itemAt(L + 300, T + 164)).toBe(4);
    // under the fifth and last item
    expect(menu.itemAt(L + 300, T + 165)).toBe(-1);
    // ENTER - SELECT, centred on line 0 from the bottom (y 230): its text and 8 pixels on either side, a pixel
    // above and below its 14 rows
    const tw = s.app.font.textWidth('ENTER - SELECT');
    const left = 276 - (tw >> 1) - 8;
    expect(menu.hints).toEqual([{ text: 'ENTER - SELECT', key: VK.RETURN, left, top: 229, right: left + tw + 16, bottom: 245 }]);
    expect(menu.hintAt(L + left, T + 229)?.key).toBe(VK.RETURN);
    expect(menu.hintAt(L + left - 1, T + 229)).toBeNull();
    expect(menu.hintAt(L + 276, T + 245)).toBeNull();
    expect(menu.contains(L, T) && menu.contains(L + 551, T + 269)).toBe(true);
    expect(menu.contains(L - 1, T) || menu.contains(L, T + 270)).toBe(false);
    // START AT LEVEL: the slider's bug runs from x0 to x1 (160 to 616 on the screen); its square and 4 pixels around
    const m = go(s, 0, 0, 0);
    const sl = m.menu.sliders[0];
    expect([sl.x0, sl.x1]).toEqual([160, 616]);
    expect(m.menu.sliderAt(sl.x0 - 4, sl.baseY - 4)).toBe(0);
    expect(m.menu.sliderAt(sl.x1 + 43, sl.baseY + 43)).toBe(0);
    expect(m.menu.sliderAt(sl.x0 - 5, sl.baseY)).toBe(-1);
    expect(m.menu.sliderAt(sl.x1 + 44, sl.baseY)).toBe(-1);
    expect(m.menu.sliderAt(400, sl.baseY - 5)).toBe(-1);
    expect(m.menu.sliderAt(400, sl.baseY + 44)).toBe(-1);
    expect(m.menu.hints.map((h) => [h.text, h.key])).toEqual([
      ['ARROWS - ADJUST', HINT_ARROWS],
      ['ENTER - SELECT', VK.RETURN],
      ['ESC - BACK TO PREVIOUS', VK.ESCAPE],
    ]);
  });

  it('pointing at an item selects it as Up and Down do, with their sound once per change; a click is Enter', () => {
    const s = run('mouseMenus');
    const m = settle(s);
    const heard = sounds(s.app);
    const got = keys(s.app);
    expect([m.screen, m.menu.sel]).toEqual([1, 0]);
    expect(s.app.wantsMouse()).toBe(true);
    mouse(s, MOUSE_MOVE, item(m.menu, 2));
    expect(m.menu.sel).toBe(2);
    // elsewhere on the same line: no change, no sound
    const [x, y] = item(m.menu, 2);
    mouse(s, MOUSE_MOVE, [x + 150, y + 8]);
    expect(heard).toEqual([SND.MENU_MOVE]);
    // under the last item, beside the panel, off the picture: the selection stays
    mouse(s, MOUSE_MOVE, [x, m.menu.screenTop + 52 + 25 * 5 + 10]);
    mouse(s, MOUSE_MOVE, [m.menu.screenLeft - 5, y]);
    mouse(s, MOUSE_MOVE, [-30, -30]);
    expect(m.menu.sel).toBe(2);
    expect(heard).toEqual([SND.MENU_MOVE]);
    // a click on SETTINGS: Enter, with its sound, and the SETTINGS screen
    click(s, item(m.menu, 2));
    expect(got).toEqual([VK.RETURN]);
    expect(heard).toEqual([SND.MENU_MOVE, SND.MENU_SEL]);
    expect(settle(s).screen).toBe(11);
  });

  it('a key moves the selection away from a resting mouse; a click on another item selects it and chooses it', () => {
    const s = run('mouseMenus');
    const m = settle(s);
    mouse(s, MOUSE_MOVE, item(m.menu, 0));
    tap(s, 'DOWN');
    frames(s, 10);
    expect(m.menu.sel).toBe(1);
    click(s, item(m.menu, 3));
    // ABOUT CAPSULE SE
    expect(settle(s).screen).toBe(16);
  });

  it('the hint lines act as the keys they name; the right button is Esc (which the main menu ignores, as it ignores the key)', () => {
    const s = run('mouseMenus');
    let m = go(s, 2);
    expect(m.screen).toBe(11);
    expect(m.menu.hints.map((h) => [h.text, h.key])).toEqual([
      ['ENTER - SELECT', VK.RETURN],
      ['ESC - BACK TO PREVIOUS', VK.ESCAPE],
    ]);
    // beside the text of a hint line: nothing
    const [hx, hy] = hint(m.menu, VK.ESCAPE, 0);
    click(s, [hx - 2, hy]);
    expect([m.screen, m.menu.state]).toEqual([11, 0]);
    click(s, hint(m.menu, VK.ESCAPE));
    m = settle(s);
    expect(m.screen).toBe(1);
    mouse(s, MOUSE_RIGHT_DOWN, [400, 300]);
    expect([m.screen, m.menu.state]).toEqual([1, 0]);
    m = go(s, 2);
    // CONTROLS pointed at, then ENTER - SELECT
    mouse(s, MOUSE_MOVE, item(m.menu, 1));
    click(s, hint(m.menu, VK.RETURN));
    expect(settle(s).screen).toBe(13);
    // the right button anywhere: back to SETTINGS
    mouse(s, MOUSE_RIGHT_DOWN, [5, 5]);
    expect(settle(s).screen).toBe(11);
  });

  it('a slider: a press on its track sets it there and its bug follows the mouse while the button is held, with the blop', () => {
    const s = run('mouseMenus');
    const m = go(s, 0, 0, 0);
    expect(m.screen).toBe(4);
    const heard = sounds(s.app);
    const value = () => m.menu.getSliderValue(0);
    mouse(s, MOUSE_LEFT_DOWN, knob(m.menu, 0, 10));
    expect(value()).toBe(10);
    // dragged, well below the track: the bug follows the mouse across, to the nearest whole level
    const [x14, y] = knob(m.menu, 0, 14);
    mouse(s, MOUSE_MOVE, [x14 + 5, y + 150]);
    expect(m.menu.sliders[0].value).toBe(14);
    mouse(s, MOUSE_MOVE, [799, y]);
    expect(value()).toBe(20);
    mouse(s, MOUSE_MOVE, [-200, y]);
    expect(value()).toBe(1);
    expect(heard).toEqual([SND.BLOP, SND.BLOP, SND.BLOP, SND.BLOP]);
    // let go: pointing no longer moves it
    mouse(s, MOUSE_LEFT_UP, [-200, y]);
    mouse(s, MOUSE_MOVE, knob(m.menu, 0, 7));
    expect(value()).toBe(1);
    // a click at 5, then ENTER - SELECT: the game starts at level 5
    click(s, knob(m.menu, 0, 5));
    expect(value()).toBe(5);
    click(s, hint(m.menu, VK.RETURN));
    while (s.app.state?.getId() === STATE_MENU) s.step();
    expect(s.app.settings.startLevel).toBe(5);
  });

  it('the wheel moves the selection by one as Up and Down do, and the active slider by one whole value', () => {
    const s = run('mouseMenus');
    let m = settle(s);
    const got = keys(s.app);
    mouse(s, MOUSE_WHEEL_DOWN, [400, 300]);
    expect(m.menu.sel).toBe(1);
    mouse(s, MOUSE_WHEEL_UP, [400, 300]);
    mouse(s, MOUSE_WHEEL_UP, [400, 300]);
    // up from the first item: the last one, as with the key
    expect(m.menu.sel).toBe(4);
    expect(got).toEqual([VK.DOWN, VK.UP, VK.UP]);
    mouse(s, MOUSE_WHEEL_DOWN, [400, 300]);
    m = go(s, 0, 0, 0);
    // between two levels, where Left and Right can leave it: 7 is shown
    m.menu.setSliderValue(0, 7.6);
    mouse(s, MOUSE_WHEEL_UP, [400, 300]);
    expect(m.menu.sliders[0].value).toBe(8);
    mouse(s, MOUSE_WHEEL_DOWN, [400, 300]);
    mouse(s, MOUSE_WHEEL_DOWN, [400, 300]);
    expect(m.menu.getSliderValue(0)).toBe(6);
  });

  it('with two sliders, pointing at one makes it the active one, as Up and Down do (SOUND VOLUME and MUSIC VOLUME)', () => {
    const s = run('mouseMenus,musicVolume');
    const m = go(s, 2, 0);
    expect([m.screen, m.menu.sliders.length, m.menu.getActiveSliderIndex()]).toEqual([12, 2, 0]);
    const music = knob(m.menu, 1, 50);
    mouse(s, MOUSE_MOVE, [music[0], music[1] - 15]);
    expect(m.menu.getActiveSliderIndex()).toBe(1);
    const before = m.menu.getSliderValue(1);
    mouse(s, MOUSE_WHEEL_UP, music);
    expect(m.menu.getSliderValue(1)).toBe(before + 1);
    // a press on the first track: the active one again, at the value pressed
    click(s, knob(m.menu, 0, 30));
    expect([m.menu.getActiveSliderIndex(), m.menu.getSliderValue(0)]).toEqual([0, 30]);
    // ENTER - CONFIRM keeps both
    click(s, hint(m.menu, VK.RETURN));
    expect(settle(s).screen).toBe(11);
    expect([s.app.settings.volume, s.app.settings.musicVolume]).toEqual([3000, (before + 1) * 100]);
  });

  it('ARROWS - ADJUST: a click on its left half is one step of Left, on its right half one of Right', () => {
    const s = run('mouseMenus');
    const m = go(s, 0, 0, 0);
    m.menu.setSliderValue(0, 10);
    click(s, hint(m.menu, HINT_ARROWS, 0.2));
    expect(m.menu.getSliderValue(0)).toBe(9);
    click(s, hint(m.menu, HINT_ARROWS, 0.8));
    click(s, hint(m.menu, HINT_ARROWS, 0.8));
    expect(m.menu.getSliderValue(0)).toBe(11);
  });

  it('the rows of the best times and of the controls: pointing moves their marker as Up and Down do, a click is Enter', () => {
    const s = run('mouseMenus');
    let m = go(s, 1, 0);
    expect(m.screen).toBe(8);
    // table row k is text line k + 3 of the panel
    const row = (mm: MenuSystem, k: number): [number, number] => [mm.menu.screenLeft + 200, mm.menu.screenTop + 26 + 16 * (k + 3) + 7];
    const heard = sounds(s.app);
    mouse(s, MOUSE_MOVE, row(m, 5));
    expect(m.sub).toBe(5);
    const marker = m.helper!.y;
    tap(s, 'UP');
    tap(s, 'DOWN');
    // the keys' marker for row 5 is where the mouse put it, and here neither makes a sound
    expect([m.sub, m.helper!.y]).toEqual([5, marker]);
    expect(heard).toEqual([]);
    click(s, row(m, 7));
    m = settle(s);
    // the best times of level 8
    expect([m.screen, m.sub]).toEqual([9, 7]);

    const s2 = run('mouseMenus');
    const c = go(s2, 2, 1);
    expect(c.screen).toBe(13);
    // a click on a row: its key is awaited
    click(s2, row(c, 3));
    expect([c.sub, c.helper!.x]).toEqual([3, 600]);
    // while it is awaited, pointing does not move the row, and a click (Enter) stops waiting
    mouse(s2, MOUSE_MOVE, row(c, 6));
    expect(c.sub).toBe(3);
    click(s2, row(c, 6));
    expect([c.sub, c.helper!.x]).toEqual([3, 103]);
    mouse(s2, MOUSE_MOVE, row(c, 6));
    expect(c.sub).toBe(6);
  });

  it('the name entry needs the keyboard for the name; ENTER - CONFIRM keeps it, the right button (Esc) leaves NAMELESS', () => {
    for (const [how, kept] of [['confirm', 'MOUSE'], ['right button', 'NAMELESS']] as const) {
      const s = run('mouseMenus');
      settle(s);
      s.app.pendingScore = 5000;
      s.app.pendingLevel = 3;
      s.app.startMenu();
      const m = settle(s);
      expect(m.screen).toBe(10);
      expect(m.menu.hints.map((h) => [h.text, h.key])).toEqual([['ENTER - CONFIRM', VK.RETURN]]);
      for (const ch of 'MOUSE') {
        s.app.onChar(ch.charCodeAt(0));
        s.step();
      }
      if (how === 'confirm') click(s, hint(m.menu, VK.RETURN));
      else mouse(s, MOUSE_RIGHT_DOWN, [400, 300]);
      expect(settle(s).screen).toBe(1);
      const st = s.app.settings;
      expect(st.str(st.scoreNameOffset(0), 25), how).toBe(kept);
    }
  });

  it('in a game: nothing during play (the right button does not pause); GET READY and the pause menu take it', () => {
    const s = startSession(
      { name: 'fixes-menus', seed: 5, steps: [], enterGame: { frame: 443, players: 1, mode: 0, startLevel: 1 } },
      { fixes: fixesFrom('mouseMenus') },
    );
    const app = s.app;
    const g = app.state as unknown as TheGame;
    const play = (n: number) => {
      for (let i = 0; i < n; i++) app.frame();
    };
    const send = (kind: number, [x, y]: [number, number]) => {
      app.onMouse(kind, x, y);
      play(1);
    };
    // GET READY: its ENTER - START line, once the panel is open, starts play as soon as the bugs are there
    const ready = g.dlgReady!;
    while (ready.state !== 0) play(1);
    expect(app.wantsMouse()).toBe(true);
    expect(ready.hints.map((h) => [h.text, h.key])).toEqual([['ENTER - START', VK.RETURN]]);
    expect(app.mouseOver(400, 300)).toBe(true);
    expect(app.mouseOver(100, 300)).toBe(false);
    send(MOUSE_LEFT_DOWN, hint(ready, VK.RETURN));
    send(MOUSE_LEFT_UP, hint(ready, VK.RETURN));
    for (let i = 0; i < 600 && g.dlgReady; i++) play(1);
    expect(g.dlgReady).toBeNull();
    expect([app.wantsMouse(), app.mouseOver(400, 300)]).toEqual([false, false]);
    // during play: the right button (Esc would pause), a click, the wheel: nothing
    const got = keys(app);
    send(MOUSE_RIGHT_DOWN, [400, 300]);
    send(MOUSE_LEFT_DOWN, [400, 300]);
    send(MOUSE_LEFT_UP, [400, 300]);
    send(MOUSE_WHEEL_DOWN, [400, 300]);
    play(10);
    expect(g.hasDialog()).toBe(false);
    expect(got).toEqual([]);
    // Esc pauses: pointing selects an item of the pause menu, the right button closes it as Esc does
    app.onKeyDown(VK.ESCAPE);
    let pause = g.dlgPause!;
    while (pause.state !== 0) play(1);
    expect(app.wantsMouse()).toBe(true);
    send(MOUSE_MOVE, item(pause, 2));
    expect(pause.sel).toBe(2);
    send(MOUSE_RIGHT_DOWN, [10, 10]);
    for (let i = 0; i < 60 && g.dlgPause; i++) play(1);
    expect(g.dlgPause).toBeNull();
    // a click on RETURN TO GAME
    app.onKeyDown(VK.ESCAPE);
    pause = g.dlgPause!;
    while (pause.state !== 0) play(1);
    send(MOUSE_LEFT_DOWN, item(pause, 0));
    for (let i = 0; i < 60 && g.dlgPause; i++) play(1);
    expect(g.dlgPause).toBeNull();
    expect(app.state).toBe(g);
    // a click on EXIT TO MAIN MENU
    app.onKeyDown(VK.ESCAPE);
    pause = g.dlgPause!;
    while (pause.state !== 0) play(1);
    send(MOUSE_LEFT_DOWN, item(pause, 1));
    for (let i = 0; i < 200 && app.state === g; i++) play(1);
    expect(app.state?.getId()).toBe(STATE_MENU);
  });

  it('the scenes: a click brings the panel up at once, as Enter does; its ENTER - START line then ends the scene', () => {
    const script = loadScript('scene-final');
    const s = startSession({ ...script, steps: [['wait', 100000]] }, { fixes: fixesFrom('mouseMenus') });
    frames(s, 120);
    const scene = s.app.state as unknown as { waitTimer: number; panel: CapsuleMenu; getId(): number };
    expect(scene.getId()).toBe(6);
    expect(scene.waitTimer).toBeGreaterThan(20);
    expect([s.app.wantsMouse(), s.app.mouseOver(700, 500)]).toEqual([true, true]);
    click(s, [700, 500]);
    expect(scene.waitTimer).toBeLessThan(0);
    while (scene.panel.state !== 0) s.step();
    // on the panel, away from its line: nothing
    click(s, [400, 300]);
    expect(s.app.state).toBe(scene);
    click(s, hint(scene.panel, VK.RETURN));
    for (let i = 0; i < 200 && s.app.state === (scene as unknown); i++) s.step();
    expect(s.app.state?.getId()).toBe(STATE_MENU);
  });

  it('acts on an open panel only: not while it opens or closes, nor once Enter on a level screen has started the game', () => {
    const s = run('mouseMenus,levelLatched');
    let m = settle(s);
    s.app.onMouse(MOUSE_LEFT_DOWN, ...item(m.menu, 2));
    frames(s, 2);
    // the main menu closes: pointing changes nothing
    expect(m.menu.state).toBe(4);
    mouse(s, MOUSE_MOVE, item(m.menu, 0));
    expect(m.menu.sel).toBe(2);
    // SETTINGS opens: a click on its second item changes nothing
    while (m.screen !== 11) s.step();
    expect(m.menu.state).toBe(3);
    click(s, item(m.menu, 1));
    m = settle(s);
    expect([m.screen, m.menu.sel]).toEqual([11, 0]);

    const s2 = run('mouseMenus,levelLatched');
    const l = go(s2, 0, 0, 0);
    click(s2, knob(l.menu, 0, 6));
    click(s2, hint(l.menu, VK.RETURN));
    while (!l.starting) s2.step();
    expect(s2.app.wantsMouse()).toBe(false);
    while (s2.app.state?.getId() === STATE_MENU) s2.step();
    expect(s2.app.settings.startLevel).toBe(6);
  });

  it('switch off (LEGACY, ORIGINAL): the mouse does nothing, and the panels note no hint line', () => {
    for (const fixes of ['none', 'legacy']) {
      const s = run(fixes);
      const m = settle(s);
      const heard = sounds(s.app);
      const got = keys(s.app);
      expect([s.app.wantsMouse(), s.app.mouseOver(400, 300)]).toEqual([false, false]);
      expect(m.menu.hints).toEqual([]);
      for (const kind of [MOUSE_MOVE, MOUSE_LEFT_DOWN, MOUSE_LEFT_UP, MOUSE_RIGHT_DOWN, MOUSE_WHEEL_DOWN, MOUSE_WHEEL_UP]) mouse(s, kind, item(m.menu, 2));
      frames(s, 30);
      expect([m.screen, m.menu.sel, m.menu.state], fixes).toEqual([1, 0, 0]);
      expect(heard).toEqual([]);
      expect(got).toEqual([]);
    }
  });
});

describe('reloadedTitle (added): the title picture says RELOADED EDITION and 1998-2026', () => {
  /** The intro's picture, once faded in, with the corrections `fixes`. */
  function title(fixes: string): Surface {
    const s = run(fixes);
    frames(s, 70);
    const pictures = (s.app.state as unknown as { pictures: Surface[] }).pictures;
    expect(pictures.length).toBe(1);
    return pictures[0];
  }

  it('switch on (RELOADED): only the two lines under the logo change, drawn with the picture\'s own colours', () => {
    // (Reloaded also has titleBlack, which makes the picture's dark dots black: compared with it alone)
    const before = title('titleBlack');
    const after = title('reloaded');
    expect([after.width, after.height]).toEqual([420, 216]);
    const colours = new Set(before.pixels);
    let changed = 0;
    for (let y = 0; y < before.height; y++) {
      for (let x = 0; x < before.width; x++) {
        const i = y * before.width + x;
        if (before.pixels[i] === after.pixels[i]) continue;
        changed++;
        // inside the two lines of text (rows 135 to 163, columns 112 to 311)
        expect(y >= 135 && y <= 163 && x >= 112 && x <= 311, `${x},${y}`).toBe(true);
        expect(colours.has(after.pixels[i])).toBe(true);
      }
    }
    // (1408: the letters, and the old lines covered; the dots of the background are black on both sides)
    expect(changed).toBeGreaterThan(1300);
  });

  it('switch off (LEGACY, ORIGINAL): 10th ANNIVERSARY EDITION and 1998-2008, as the original', () => {
    const original = title('none');
    // (the 2008 mode has titleBlack, which makes the picture's dark dots black: compared with it alone)
    expect(Array.from(title('legacy').pixels)).toEqual(Array.from(title('titleBlack').pixels));
    expect(Array.from(title('none').pixels)).toEqual(Array.from(original.pixels));
    expect(LEGACY.reloadedTitle || ORIGINAL.reloadedTitle).toBe(false);
    expect(RELOADED.reloadedTitle).toBe(true);
  });
});

describe("boomBudsControls (added): Boom Buds' default controls", () => {
  const keys = (st: Settings): number[] => Array.from({ length: 10 }, (_, i) => st.key(i >> 1, i & 1));
  const ORIGINAL_TEN = [0xcb, 0x2d, 0xcd, 0x2f, 0xd0, 0x2e, 0x9d, 0x10, 0x39, 0x11];
  // alone or right field: arrows, , (rotate 1, anticlockwise) and . (rotate 2, clockwise); left field: S F D, A, Q
  const BUDS_TEN = [0xcb, 0x1f, 0xcd, 0x21, 0xd0, 0x20, 0x33, 0x1e, 0x34, 0x10];
  // what the build of 25 November 2026 gave (mark 1): . and , the other way round
  const EARLY_TEN = [0xcb, 0x1f, 0xcd, 0x21, 0xd0, 0x20, 0x34, 0x1e, 0x33, 0x10];

  /** A Settings.dat whose keys are `ten` (in the order of `keys`), with the mark `mark` of `boomBudsControls`. */
  function file(ten: number[], mark: number): Uint8Array {
    const st = new Settings();
    ten.forEach((v, i) => st.setKey(i >> 1, i & 1, v));
    st.setI32(S.boomBudsKeys, mark);
    return st.save();
  }
  const session = (fixes: string, dat: Uint8Array | null) =>
    startSession({ name: 'controls', seed: 1, settings: 'fresh', steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) }, dat ? { 'Settings.dat': dat } : {});

  it('a first run gets them; the original\'s defaults with the switch off (LEGACY has it: both modes keep their keys in one Settings.dat)', () => {
    expect(keys(session('reloaded', null).app.settings)).toEqual(BUDS_TEN);
    expect(keys(session('legacy', null).app.settings)).toEqual(BUDS_TEN);
    expect(keys(session('none', null).app.settings)).toEqual(ORIGINAL_TEN);
    expect(RELOADED.boomBudsControls && LEGACY.boomBudsControls).toBe(true);
    expect(ORIGINAL.boomBudsControls).toBe(false);
  });

  it('a Settings.dat with the original\'s ten keys (the Windows game, an earlier Capsule Reloaded) gets them once; keys a player set stay', () => {
    const migrated = session('reloaded', file(ORIGINAL_TEN, 0)).app.settings;
    expect(keys(migrated)).toEqual(BUDS_TEN);
    expect(migrated.i32(S.boomBudsKeys)).toBe(2);
    const own = [...ORIGINAL_TEN];
    own[8] = 0x1c + 0x10; // one key changed
    const kept = session('reloaded', file(own, 0)).app.settings;
    expect(keys(kept)).toEqual(own);
    expect(kept.i32(S.boomBudsKeys)).toBe(2);
    // the mark is there: the original's keys, set again by the player, stay
    expect(keys(session('reloaded', file(ORIGINAL_TEN, 2)).app.settings)).toEqual(ORIGINAL_TEN);
    // the build of 25 November 2026 (mark 1): its keys, never changed, become these; keys set by hand stay
    expect(keys(session('reloaded', file(EARLY_TEN, 1)).app.settings)).toEqual(BUDS_TEN);
    expect(keys(session('reloaded', file(ORIGINAL_TEN, 1)).app.settings)).toEqual(ORIGINAL_TEN);
  });

  it('in play , turns anticlockwise and . clockwise, A and Q on the left field; a gamepad\'s A (button 0) anticlockwise and B clockwise (the original: the other way)', () => {
    const turn = (fixes: string, press: (app: CapsuleApp, down: boolean) => void): number => {
      const s = startSession({ name: 'controls', seed: 5, settings: 'fresh', steps: [], enterGame: { frame: 443, players: 1, mode: 0, startLevel: 1 } }, { fixes: fixesFrom(fixes) });
      const app = s.app;
      const game = app.state as unknown as TheGame;
      for (let f = 0; f < 2000 && game.pg[0].state !== PG_PLAYING; f++) {
        if (f === 40) app.onKeyDown(VK.RETURN);
        app.frame();
      }
      const cap = game.pg[0].capsule;
      cap.o = 0; // the partner half above
      cap.x = 144;
      cap.y = 60;
      cap.updateSrcRects();
      cap.computeLandingY();
      app.frame();
      press(app, true);
      app.frame();
      press(app, false);
      app.frame();
      return cap.o; // 3: the partner on the left (anticlockwise), 1: on the right (clockwise)
    };
    const key = (dik: number) => (app: CapsuleApp, down: boolean) => void (app.keyboard.device[dik] = down ? 0x80 : 0);
    const pad = (b: number) => (app: CapsuleApp, down: boolean) => {
      const j = app.joystick[0];
      j.connected = true;
      j.buttonCount = 4;
      j.device.buttons[b] = down ? 0x80 : 0;
    };
    expect(turn('reloaded', key(0x33))).toBe(3);
    expect(turn('reloaded', key(0x34))).toBe(1);
    expect(turn('reloaded', pad(0))).toBe(3);
    expect(turn('reloaded', pad(1))).toBe(1);
    expect(turn('none', key(0x9d))).toBe(3);
    expect(turn('none', key(0x39))).toBe(1);
    expect(turn('none', pad(0))).toBe(1);
    expect(turn('none', pad(1))).toBe(3);
  });
});

describe("keyboardNames (added): the controls screen names the keys as the player's keyboard prints them", () => {
  // what a French (AZERTY) keyboard prints at the places of a US keyboard's , . A Q ` 2
  const AZERTY: Record<number, string> = { 0x33: ';', 0x34: ':', 0x1e: 'q', 0x10: 'a', 0x29: '²', 0x03: 'é', 0x1f: 's' };
  const session = (fixes: string, labels: Record<number, string> | null) => {
    const s = startSession({ name: 'keynames', seed: 1, settings: LATER, steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) });
    if (labels) s.app.host.keyLabel = (dik: number) => labels[dik] ?? null;
    for (let f = 0; f < 300 && !s.app.font.font; f++) s.step();
    return s;
  };
  // the controls screen's name of a key (MenuSystem.shownKeyName, which reads only the application)
  const shown = (s: Session, dik: number): string =>
    (MenuSystem.prototype as unknown as { shownKeyName(this: { app: CapsuleApp }, code: number): string }).shownKeyName.call({ app: s.app }, dik);

  it('in capitals, from what the page says; a character the font lacks by one that looks like it; others keep the game\'s name', () => {
    const s = session('reloaded', AZERTY);
    expect(s.app.font.font).not.toBeNull();
    expect([0x33, 0x34, 0x1e, 0x10, 0x1f, 0x03, 0x29].map((d) => shown(s, d))).toEqual([';', ':', 'Q', 'A', 'S', 'É', '2']);
    // keys that print no character, and keys the page knows nothing of: the game's names
    expect([0xcb, 0x39, 0x9d, 0x20].map((d) => shown(s, d))).toEqual(['ARROW LEFT', 'SPACE', 'R CONTROL', 'D']);
  });

  it('a page that cannot tell (no label): the game\'s names; switch off: the original\'s names whatever the page says (ORIGINAL)', () => {
    expect([0x33, 0x1e].map((d) => shown(session('reloaded', null), d))).toEqual([',', 'A']);
    expect([0x33, 0x1e, 0x28].map((d) => shown(session('none', AZERTY), d))).toEqual([',', 'A', ':']);
    expect(RELOADED.keyboardNames && LEGACY.keyboardNames).toBe(true);
    expect(ORIGINAL.keyboardNames).toBe(false);
  });
});
