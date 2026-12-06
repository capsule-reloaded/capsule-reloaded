// The modern menus never write in the game's pixel font scaled up (it looked crude at menu sizes): titles, names,
// numbers and levels use the display font (Title, src/menu/ui.tsx) or the menus' text. The game's own screens
// (the canvas, ?classic, ?2008) keep their font. The browser check of the same: tests/e2e/visual-audit.spec.ts.

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', 'src', 'menu');

describe('the modern menus and the pixel font', () => {
  const files = readdirSync(DIR).filter((f) => /\.(tsx?|css)$/.test(f));

  it('no screen writes with the game font enlarged (PixelText, .ptext, art.text)', () => {
    const found: string[] = [];
    for (const f of files) {
      const src = readFileSync(join(DIR, f), 'utf8');
      src.split(/\r?\n/).forEach((line, i) => {
        if (/\bPixelText\b|\bptext\b|\bart\.text\(/.test(line)) found.push(`${f}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(found).toEqual([]);
  });
});
