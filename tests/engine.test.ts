// The engine layer against facts measured on the original (spec: system-behaviour, spec: engine-*).

import { describe, expect, it } from 'vitest';
import { Rng } from '../src/engine/rng.ts';
import { stretchMap, Surface } from '../src/engine/surface.ts';
import { decodeWav } from '../src/engine/wav.ts';
import { Writer } from '../src/engine/writer.ts';
import { scramble, Settings, SETTINGS_SIZE } from '../src/game/settings.ts';
import { loadAssets } from '../tools/lib/node-host.ts';

describe('random numbers', () => {
  it('is the C runtime generator of Visual C++', () => {
    const r = new Rng(1);
    // the first values of rand() after srand(1), a well-known sequence
    expect([r.rand(), r.rand(), r.rand(), r.rand(), r.rand()]).toEqual([41, 18467, 6334, 26500, 19169]);
  });

  it('gives the float helper the original rounding', () => {
    const r = new Rng(7);
    const v = r.float(-1.0, 1.0);
    expect(v).toBe(Math.fround(v));
    expect(v).toBeGreaterThanOrEqual(-1);
    expect(v).toBeLessThanOrEqual(1);
  });
});

describe('scaling as DirectDraw does it (measured)', () => {
  it('reduces 400 to 240 like the small bug sheets', () => {
    const m = stretchMap(400, 240, true);
    expect(Array.from(m.subarray(0, 8))).toEqual([0, 2, 3, 5, 7, 8, 10, 12]);
  });

  it('follows the measured rule in each case', () => {
    expect(Array.from(stretchMap(100, 37, true).subarray(0, 8))).toEqual([1, 4, 6, 9, 12, 15, 17, 20]);
    expect(Array.from(stretchMap(50, 75, false).subarray(0, 8))).toEqual([0, 1, 1, 2, 3, 3, 4, 5]);
    expect(Array.from(stretchMap(100, 150, true).subarray(0, 8))).toEqual([0, 0, 1, 2, 2, 3, 4, 4]);
    expect(Array.from(stretchMap(300, 7, true))).toEqual([21, 64, 107, 150, 192, 235, 278]);
    expect(Array.from(stretchMap(5, 5, true))).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('surfaces', () => {
  it('copies with and without the colour key, clipped', () => {
    const src = new Surface(4, 2);
    src.pixels.set([0, 1, 2, 0, 3, 0, 0, 4]);
    src.setColorKey(0);
    const dst = new Surface(4, 4);
    dst.pixels.fill(9);
    dst.blit(-1, 3, src, null, 1);
    // only the first row fits (y = 3), shifted one pixel out on the left
    expect(Array.from(dst.pixels.subarray(12, 16))).toEqual([1, 2, 9, 9]);
    dst.blit(2, 0, src, null, 0);
    expect(Array.from(dst.pixels.subarray(0, 4))).toEqual([9, 9, 0, 1]);
  });

  it('fades by multiply and shift, with 255 a no-op and 0 black', () => {
    const s = new Surface(2, 1);
    s.pixels.set([0xffffff, 0x804020]);
    s.fade(null, 255);
    expect(Array.from(s.pixels)).toEqual([0xffffff, 0x804020]);
    s.fade(null, 254);
    expect(s.pixels[0]).toBe(0xfdfdfd);
    s.fade(null, 0);
    expect(Array.from(s.pixels)).toEqual([0, 0]);
  });
});

describe('the game data', () => {
  const assets = loadAssets();

  it('measures the font as the original does', () => {
    const p = assets.pictures['font.gif'];
    const font = Surface.fromRgba(p.width, p.height, p.rgba);
    font.setColorKeyFromPixel(0, 0);
    const w = new Writer();
    w.init(font);
    // table of spec: engine-graphics 5.3
    const adv = (c: string) => w.glyph[c.charCodeAt(0)].right - w.glyph[c.charCodeAt(0)].left;
    expect([adv('A'), adv('i'), adv('W'), adv('0'), adv('1'), adv('"')]).toEqual([11, 4, 12, 11, 8, 4]);
    expect(w.glyph[0x41]).toEqual({ left: 13, top: 56, right: 24, bottom: 69 });
    w.spaceWidth = 12;
    // the last glyph is counted twice
    expect(w.textWidth('AB')).toBe(11 + 10 + 10);
  });

  it('decodes the sounds to the sizes the original holds', () => {
    // sizes in bytes as the original's sound buffers have them (recorded by the rig: 16-bit mono)
    expect(decodeWav(assets.sounds['menumusic.wav']).samples.length * 2).toBe(1104462);
    expect(decodeWav(assets.sounds['gamemusic.wav']).samples.length * 2).toBe(1759410);
    expect(decodeWav(assets.sounds['blop.wav']).samples.length * 2).toBe(4068);
  });

  it('has seven languages of 83 strings', async () => {
    const { parseLines } = await import('../src/game/language.ts');
    expect(parseLines(assets.files['Languages/lang.txt'])).toEqual(['ENGLISH', 'SUOMI', 'SVENSKA', 'DEUTSCH', 'FRANÇAIS', 'ESPAÑOLA', 'ITALIANO']);
    for (let i = 0; i < 7; i++) expect(parseLines(assets.files[`Languages/language${i}.txt`]).length).toBe(83);
  });
});

describe('settings', () => {
  it('scrambling twice gives the data back', () => {
    const data = Uint8Array.from({ length: 300 }, (_, i) => (i * 7) & 0xff);
    const once = scramble('Settings.dat', data.slice());
    expect(Array.from(once)).not.toEqual(Array.from(data));
    expect(Array.from(scramble('Settings.dat', once))).toEqual(Array.from(data));
  });

  it('writes the original file format', () => {
    const s = new Settings();
    const file = s.save();
    expect(file.length).toBe(SETTINGS_SIZE);
    // default volume 5000 scrambled: the first bytes of every default Settings.dat
    expect(Array.from(file.subarray(0, 4))).toEqual([0xe7, 0xdb, 0xd8, 0xd8]);
    const t = new Settings();
    expect(t.load(file)).toBe(0);
    expect(t.volume).toBe(5000);
    expect(t.str(t.scoreNameOffset(0), 25)).toBe('CAPMAN');
    expect(t.key(0, 0)).toBe(0xcb);
  });
});
