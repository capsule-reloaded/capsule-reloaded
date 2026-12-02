// CStringWriter (spec: menus, section 5): the line of text the player types (a name for the score table).
// The menus only use its keyboard mode (mode 0); the original's other
// modes (a phone keypad and an arcade letter picker) cannot be reached and are not here.

import { f32 } from '../../engine/num.ts';
import type { Surface } from '../../engine/surface.ts';
import type { Writer } from '../../engine/writer.ts';

export class StringWriter {
  /** the text typed so far */
  text = '';
  /** what is drawn: the text and the cursor */
  display = '';
  cursorStr = '<';
  /** most characters the text can have */
  maxLen = 0;
  /** 0 = keyboard */
  mode = 0;
  pending = 0;
  lastKey = 0;
  /** counts quarter seconds (the cursor of the keyboard mode does not blink, though) */
  blink = 0;
  /** float32 */
  blinkTimer = 0;
  index = 0;
  lastSurface: Surface | null = null;
  lastY = -100;
  /** set by a carriage return character; the menus never let one through */
  finished = 0;
  /** the correction `cursorBlinks` (src/game/fixes.ts): the cursor shows for half a second, then hides for half a second */
  blinks = false;

  /** Reset: everything but the text. */
  reset(): void {
    this.blinkTimer = 0;
    this.maxLen = 0;
    this.pending = 0;
    this.lastKey = 0;
    this.blink = 0;
    this.cursorStr = '<';
    this.finished = 0;
  }

  /** Init */
  init(mode: number, maxLen: number): number {
    this.reset();
    this.maxLen = maxLen;
    this.mode = mode;
    return 1;
  }

  /** SetText */
  setText(str: string): void {
    this.text = str;
    if (this.maxLen < this.text.length) this.text = this.text.slice(0, this.maxLen);
    this.display = str;
  }

  /** Update: what is drawn becomes the text followed by the cursor. */
  update(dt: number): void {
    if (this.finished) return;
    this.blinkTimer = f32(dt + this.blinkTimer);
    if (this.blinkTimer > 0.25) {
      this.blink += 1;
      this.blinkTimer = 0;
    }
    if (this.blinks) this.display = this.blink & 2 ? this.text : this.text + this.cursorStr;
    else this.display = this.text + this.cursorStr;
  }

  /** Draw */
  draw(surface: Surface, font: Writer, x: number, y: number): void {
    this.lastSurface = surface;
    const str = this.finished ? this.text : this.display;
    if (str.length > 0) font.drawText(x, y, surface, str, 1);
    this.lastY = y;
  }

  /** OnChar: a typed character; 8 (Backspace) removes the last one. */
  onChar(ch: number): void {
    if (this.finished) return;
    if (ch === 0x0d) {
      this.finished = 1;
      this.pending = 0;
      this.index = 0;
      return;
    }
    if (ch === 0 || ch > 0xfe || ch === 0x1b || ch === 9) return;
    if (ch === 8) {
      if (this.text.length > 0) this.text = this.text.slice(0, -1);
      this.lastKey = 0;
      this.blink = 0;
      this.index = 0;
      return;
    }
    if (this.text.length >= this.maxLen) return;
    this.text += String.fromCharCode(ch);
    if (this.blinks) {
      // the cursor shows while the player types
      this.blink = 0;
      this.blinkTimer = 0;
    }
  }

  /** OnKey: nothing in keyboard mode. */
  onKey(_vk: number): void {}

  /** CommitPending: nothing in keyboard mode. */
  commitPending(): void {}
}
