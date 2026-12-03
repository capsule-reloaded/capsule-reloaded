// Correction `reloadedTitle` (src/game/fixes.ts): the title picture of Capsule Reloaded. Under the logo the
// original's intro2.gif says 10th ANNIVERSARY EDITION and 1998-2008; here it says RELOADED EDITION and
// 1998-2026. The new lines are made of the picture's own letters, with their colour and their soft edges: each
// letter is copied from where the picture has it, L is its E without the two upper bars, 6 its 9 turned upside
// down, and the letters of EDITION keep their spacing. The old lines are covered with the picture's own dark
// background from the rows under them. A picture of another size (not the original intro2.gif) is left as it is.

import type { Surface } from '../../engine/surface.ts';

const WIDTH = 420;
const HEIGHT = 216;
/** first and last row of each line of text */
const LINE1: [number, number] = [135, 144];
const LINE2: [number, number] = [154, 163];
/** first and last column of each old line */
const OLD1: [number, number] = [112, 311];
const OLD2: [number, number] = [173, 242];
/** first row of plain background under the text (ten rows of it are copied over each old line) */
const CLEAN = 166;
/** the new lines */
export const TITLE_LINES: [string, string] = ['RELOADED EDITION', '1998-2026'];

interface Glyph {
  line: [number, number];
  x0: number;
  x1: number;
  /** L: the E without its upper two bars */
  stemOnly?: boolean;
  /** 6: the 9 turned upside down */
  turned?: boolean;
}

const LETTERS: Record<string, Glyph> = {
  A: { line: LINE1, x0: 148, x1: 155 },
  D: { line: LINE1, x0: 261, x1: 267 },
  E: { line: LINE1, x0: 252, x1: 258 },
  I: { line: LINE1, x0: 269, x1: 274 },
  L: { line: LINE1, x0: 252, x1: 258, stemOnly: true },
  N: { line: LINE1, x0: 303, x1: 311 },
  O: { line: LINE1, x0: 292, x1: 301 },
  R: { line: LINE1, x0: 204, x1: 209 },
  T: { line: LINE1, x0: 276, x1: 283 },
  '-': { line: LINE2, x0: 205, x1: 209 },
  '0': { line: LINE2, x0: 221, x1: 226 },
  '1': { line: LINE2, x0: 173, x1: 178 },
  '2': { line: LINE2, x0: 212, x1: 218 },
  '6': { line: LINE2, x0: 181, x1: 186, turned: true },
  '8': { line: LINE2, x0: 197, x1: 202 },
  '9': { line: LINE2, x0: 181, x1: 186 },
};
/** pairs set one pixel apart (EDITION's, as in the original; LO, as the L's empty top widens the gap); others two; words six */
const CLOSE = new Set(['DI', 'IT', 'TI', 'IO', 'ON', 'LO']);
const WORD_GAP = 6;

/** a pixel of the blue lettering (the background is black with a dither of at most 8 per channel) */
function ink(v: number): boolean {
  const r = (v >>> 16) & 0xff;
  const g = (v >>> 8) & 0xff;
  const b = v & 0xff;
  return b >= 20 && b > r + 10 && b > g + 10;
}

function lineWidth(text: string): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === ' ') continue;
    w += LETTERS[c].x1 - LETTERS[c].x0 + 1;
    const next = text[i + 1];
    if (next === undefined) break;
    w += next === ' ' ? WORD_GAP : CLOSE.has(c + next) ? 1 : 2;
  }
  return w;
}

/** Writes the two Reloaded lines into the title picture (in place). */
export function reloadedTitle(p: Surface): void {
  if (p.width !== WIDTH || p.height !== HEIGHT) return;
  const src = p.pixels.slice();
  const dst = p.pixels;
  const W = p.width;
  // cover the old lines with background
  for (const [[top, bottom], [left, right]] of [[LINE1, OLD1], [LINE2, OLD2]] as const) {
    for (let y = top; y <= bottom; y++) {
      for (let x = left; x <= right; x++) dst[y * W + x] = src[(CLEAN + y - top) * W + x];
    }
  }
  // the new lines, each centred where the old one was
  const lines: [string, [number, number], number][] = [
    [TITLE_LINES[0], LINE1, (OLD1[0] + OLD1[1]) / 2],
    [TITLE_LINES[1], LINE2, (OLD2[0] + OLD2[1]) / 2],
  ];
  for (const [text, [top], centre] of lines) {
    let x = Math.round(centre - (lineWidth(text) - 1) / 2);
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === ' ') continue;
      const g = LETTERS[c];
      const w = g.x1 - g.x0 + 1;
      const h = g.line[1] - g.line[0] + 1;
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          if (g.stemOnly && dx >= 2 && dy < h - 2) continue;
          const sx = g.turned ? g.x1 - dx : g.x0 + dx;
          const sy = g.turned ? g.line[1] - dy : g.line[0] + dy;
          const v = src[sy * W + sx];
          if (ink(v)) dst[(top + dy) * W + x + dx] = v;
        }
      }
      x += w;
      const next = text[i + 1];
      if (next !== undefined) x += next === ' ' ? WORD_GAP : CLOSE.has(c + next) ? 1 : 2;
    }
  }
}

/**
 * Correction `titleBlack`: every pixel of the title picture with no channel above 8 becomes black (in place). The
 * picture's background is black with dots of 8 in red, blue or both, which the screen's smooth enlargement turns into
 * a dark grey box on the black page; the logo and the lines under it are 16 and more.
 */
export function blackBackground(p: Surface): void {
  const px = p.pixels;
  for (let i = 0; i < px.length; i++) {
    const v = px[i];
    if (((v >>> 16) & 0xff) <= 8 && ((v >>> 8) & 0xff) <= 8 && (v & 0xff) <= 8) px[i] = v & 0xff000000;
  }
}
