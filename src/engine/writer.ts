// CDieselWriter: the bitmap font text of the original's engine (spec: engine-graphics, section 5).
// 16 x 16 cells of the font picture hold the Latin-1 characters; widths are measured from the picture, with
// the original's quirks kept (the last pixel row of a cell is never drawn, a glyph ends at its first empty
// column, and text measuring counts the last glyph twice). Two corrections can be switched on: `fullGlyphs`
// and `centredTexts`.

import { CENTER, type Rect } from './num.ts';
import type { Surface } from './surface.ts';

export class Writer {
  glyph: Rect[] = [];
  cellW = 0;
  cellH = 0;
  cols = 0;
  letterSpacing = 0;
  lineSpacing = 0;
  spaceWidth = 0;
  font: Surface | null = null;

  // Corrections of the original (src/game/fixes.ts), off unless the application switches them on before `init`.
  /** D 30: a glyph is drawn with the last pixel row of its cell, and up to its last column with a pixel */
  fullGlyphs = false;
  /** D 21: a text drawn at CENTER is centred on what is seen of it */
  centredTexts = false;
  /**
   * `centredTexts` only: per character, its first and one past its last column with a pixel as drawn, counted
   * from the left edge of its glyph ([0, 0] for a glyph without any)
   */
  seen: [number, number][] = [];

  /** Release */
  release(): void {
    this.font = null;
  }

  /**
   * The font picture has something drawn for character `code` (Latin-1). Not the original's: for the correction
   * `keyboardNames`, which keeps the game's own name of a key whose label the font cannot draw.
   */
  hasGlyph(code: number): boolean {
    const font = this.font;
    if (!font || code < 0 || code > 255 || this.cellW === 0) return false;
    const row = Math.trunc(code / this.cols);
    const x0 = (code - this.cols * row) * this.cellW;
    const y0 = this.cellH * row;
    for (let y = 0; y < this.cellH; y++) for (let x = 0; x < this.cellW; x++) if (font.getPixelRaw(x0 + x, y0 + y) !== font.colorKey) return true;
    return false;
  }

  /** Init: measure the glyphs of `font`. */
  init(font: Surface): void {
    this.font = font;
    this.cellW = Math.trunc(font.width / 16);
    this.cellH = Math.trunc(font.height / 16);
    this.letterSpacing = 0;
    this.lineSpacing = 0;
    this.spaceWidth = 10;
    const key = font.colorKey;
    this.cols = Math.trunc(font.width / this.cellW);
    const cellW = this.cellW;
    const cellH = this.cellH;
    const columnHasInk = (x: number, y0: number): boolean => {
      for (let yy = 0; yy < cellH; yy++) if (font.getPixelRaw(x, y0 + yy) !== key) return true;
      return false;
    };
    this.glyph = [];
    for (let c = 0; c < 256; c++) {
      const row = Math.trunc(c / this.cols);
      const x0 = (c - this.cols * row) * cellW;
      const y0 = cellH * row;
      // first scan: the first column that contains a pixel (the last column of the cell is never the start)
      let x = x0;
      let found = false;
      do {
        if (x0 + cellW - 1 <= x) break;
        if (columnHasInk(x, y0)) found = true;
        x += 1;
      } while (!found);
      // second scan: the first empty column at or after x
      let cur = x;
      for (;;) {
        if (!columnHasInk(cur, y0)) break;
        if (!(cur + 1 < x0 + cellW - 1)) break;
        cur += 1;
      }
      if (this.fullGlyphs) {
        // `fullGlyphs` puts right two mistakes of the measuring above; the advance rule (the glyph and two more
        // columns) stays:
        // - the rectangle stops one row short: the scans look at all 14 rows of the cell, and font.gif draws
        //   in the last one (the tail of Q, the tips of V, v and w, the stem of p, the ends of \ and _, a pixel
        //   under e and è é ê ë), but `bottom` is given as the number of the last row where the blit wants
        //   the row after it (exclusive, as `right` is);
        // - a glyph ends at its first empty column, which cuts `"` (the only glyph of font.gif with an empty
        //   column inside it) after its first stroke: here it ends after its last column with a pixel.
        if (found) {
          let lastInk = cur - 1;
          for (let c2 = x0 + cellW - 1; c2 >= cur; c2--) {
            if (columnHasInk(c2, y0)) {
              lastInk = c2;
              break;
            }
          }
          const end = Math.min(lastInk + 1, x0 + cellW - 2);
          if (end > cur) cur = end;
        }
        this.glyph.push({ left: x - 1, top: y0, right: cur + 2, bottom: y0 + cellH });
      } else this.glyph.push({ left: x - 1, top: y0, right: cur + 2, bottom: y0 + cellH - 1 });
    }
    if (this.centredTexts) {
      // what is seen of each glyph: its rectangle as drawn, without the empty columns that end it
      this.seen = this.glyph.map((g): [number, number] => {
        let from = -1;
        let to = 0;
        for (let c2 = g.left; c2 < Math.min(g.right, font.width); c2++) {
          for (let yy = g.top; yy < g.bottom; yy++) {
            if (font.getPixelRaw(c2, yy) !== key) {
              if (from < 0) from = c2 - g.left;
              to = c2 + 1 - g.left;
              break;
            }
          }
        }
        return from < 0 ? [0, 0] : [from, to];
      });
    }
  }

  /** Measure: [width, height] in pixels. The advance of the last glyph is counted twice. */
  measure(str: string): [number, number] {
    if (str.length === 0 || !this.font) return [0, 0];
    let w = 0;
    let line = 0;
    let lines = 0;
    let last = 0;
    for (let i = 0; i < str.length && i < 32000; i++) {
      const ch = str.charCodeAt(i);
      if (ch === 0) break;
      if (ch === 10) {
        if (line > w) w = line;
        line = 0;
        lines += this.lineSpacing + this.cellH;
      } else if (ch === 32) line += this.spaceWidth;
      else if (ch === 9) line += this.spaceWidth * 5;
      else {
        const g = this.glyph[ch & 0xff];
        last = this.letterSpacing + g.right - g.left;
        line += last;
      }
    }
    if (line > w) w = line;
    w += last;
    return [w, this.lineSpacing + this.cellH + lines];
  }

  /** TextWidth */
  textWidth(str: string): number {
    return this.measure(str)[0];
  }

  /**
   * `centredTexts`: the first and one past the last column with a pixel of `str`, counted from where it is
   * drawn (over all its lines). Unlike `measure` it counts neither the last glyph a second time, nor the empty
   * columns that end every glyph, nor what shows nothing at either end of a line: two shipped texts have such
   * an end (the Spanish BEST SCORE ends with a space, the Spanish GAME OVER begins with an ¡, a character
   * font.gif does not have).
   */
  seenSpan(str: string): [number, number] {
    if (str.length === 0 || !this.font) return [0, 0];
    let first = -1;
    let end = 0;
    let line = 0;
    for (let i = 0; i < str.length && i < 32000; i++) {
      const ch = str.charCodeAt(i);
      if (ch === 0) break;
      if (ch === 10) line = 0;
      else if (ch === 32) line += this.spaceWidth;
      else if (ch === 9) line += this.spaceWidth * 5;
      else {
        const g = this.glyph[ch & 0xff];
        const [from, to] = this.seen[ch & 0xff];
        if (to > 0) {
          if (first < 0 || line + from < first) first = line + from;
          if (line + to > end) end = line + to;
        }
        line += this.letterSpacing + g.right - g.left;
      }
    }
    return first < 0 ? [0, 0] : [first, end];
  }

  /** `centredTexts`: the offset from where `str` is drawn to the middle of what is seen of it, doubled. */
  private seenMiddle2(str: string): number {
    const [first, end] = this.seenSpan(str);
    return first + end;
  }

  /**
   * Where the game's DrawTextCentered (spec: game 4) starts `str` to centre it between the
   * columns `left` and `right` (exclusive) of its picture. The original: half the box, minus half of
   * `textWidth`, plus 3 pixels; its texts still end up 2 to 3 pixels left of the middle. With `centredTexts`:
   * the middle of what is seen of the text on the middle of the box, without the 3 pixels (they only made up
   * for part of the measuring error, and with that put right they would push every text 3 pixels past the
   * middle). Lets the game's call switch with the correction as the menus' CENTER does.
   */
  centredBetween(left: number, right: number, str: string): number {
    if (this.centredTexts) return ((right - left) >> 1) - (this.seenMiddle2(str) >> 1) + left;
    else return ((right - left) >> 1) - (this.textWidth(str) >> 1) + left + 3;
  }

  /**
   * DrawText (virtual slot 1). `flags` are blit flags: 1 draws the glyphs with the font's colour
   * key, 0 copies their rectangles and fills spaces with black. x or y may be CENTER.
   */
  drawText(x: number, y: number, surface: Surface | null, str: string, flags: number): void {
    const font = this.font;
    if (!surface || !font || str.length === 0) return;
    if (x === CENTER) {
      // the original centres with `textWidth`, which counts the last glyph twice: the text sits left of the
      // middle by half that glyph. `centredTexts`: what is seen of the text, on the middle.
      if (this.centredTexts) x = (surface.width >> 1) - (this.seenMiddle2(str) >> 1);
      else x = (surface.width >> 1) - (this.textWidth(str) >> 1);
    }
    if (y === CENTER) y = (surface.height >> 1) - ((this.lineSpacing + this.cellH) >> 1);
    let cx = x;
    for (let i = 0; i < str.length && i < 32000; i++) {
      const ch = str.charCodeAt(i);
      if (ch === 0) break;
      if (ch === 10) {
        y += this.lineSpacing + this.cellH;
        cx = x;
      } else if (ch === 32) {
        if (!(flags & 1)) surface.fill(0, { left: cx, top: y, right: cx + this.spaceWidth, bottom: y + this.lineSpacing + this.cellH });
        cx += this.spaceWidth;
      } else if (ch === 9) cx += this.spaceWidth * 5;
      else {
        const g = this.glyph[ch & 0xff];
        surface.blit(cx, y, font, g, flags);
        cx += this.letterSpacing - g.left + g.right;
      }
    }
  }
}
