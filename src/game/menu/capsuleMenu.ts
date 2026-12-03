// CCapsuleMenu (spec: menus, section 3): the panel every menu screen and every dialog of the game is made
// of. A panel is a picture of its own (border, texts, slider tracks) that is drawn once when the screen is built
// and copied to the screen every frame, stretched while it opens or closes. On top of it, per frame: the big
// bug that points at the selected item, and the slider bugs with their values.

import { between } from '../../engine/between.ts';
import { DIK, VK } from '../../engine/input.ts';
import { CENTER, cosf, f32, ftol, sinf } from '../../engine/num.ts';
import { BLIT_KEY, Surface } from '../../engine/surface.ts';
import type { Writer } from '../../engine/writer.ts';
import { SH, SND, SW, type CapsuleApp } from '../app.ts';
import { Bug, BUG_ANIM_IDLE, BUG_ANIM_LAUGH } from '../play/bug.ts';

/** Panel states (`CCapsuleMenu+0xD8`). */
export const MENU_OPEN = 0;
export const MENU_ACCEPTED = 1;
export const MENU_CANCELLED = 2;
export const MENU_OPENING = 3;
export const MENU_CLOSING = 4;

/** The dark grey every panel is filled with. */
const PANEL_FILL = 0x101010;

const OPEN_SPEED = 3.5;
const WOBBLE_SPEED = 7.539823055267334; // the float32 of 2.4 pi, widened
const TWO_PI = 6.2831854820251465; // the float32 of 2 pi, widened
const SLIDERS_VISIBLE = 0.9999899864196777; // the float32 0.99999, widened

/** Height of a text line: the font's cell height plus its line spacing (14). */
function lineHeight(font: Writer): number {
  return font.lineSpacing + font.cellH;
}

// The mouse (the correction `mouseMenus`, src/game/fixes.ts; the original has none). The page hands the game the
// mouse as messages in the coordinates of the 800 x 600 picture (CapsuleApp.onMouse), between frames as it hands
// it the keys; the menus, the game's dialogs and the scenes act on them through what the keys do.

/** The mouse moved to (x, y). */
export const MOUSE_MOVE = 0;
/** The left button went down at (x, y). */
export const MOUSE_LEFT_DOWN = 1;
/** The left button went up. */
export const MOUSE_LEFT_UP = 2;
/** The right button went down: Esc. */
export const MOUSE_RIGHT_DOWN = 3;
/** One notch of the wheel away from the player (up) or towards the player (down). */
export const MOUSE_WHEEL_UP = 4;
export const MOUSE_WHEEL_DOWN = 5;

/** What a state that takes the mouse offers the application (the menus, the game for its dialogs, the scenes). */
export interface MouseTaker {
  /** the mouse acts now (the page then shows its cursor) */
  wantsMouse(): boolean;
  /** (x, y) is on what the mouse acts on (the page leaves a double click there to the menus, not to full screen) */
  mouseOver(x: number, y: number): boolean;
  /** a MOUSE_* message at (x, y) */
  onMouse(kind: number, x: number, y: number): void;
  /** the web address shown at (x, y), which a click there opens (the page does that; the game is not told) */
  linkAt?(x: number, y: number): string | null;
}

/** The key a hint line names when it is not Enter or Esc: ARROWS - ADJUST (Left and Right). */
export const HINT_ARROWS = -1;

/**
 * The key named by a hint line of the language strings 0x10 to 0x17: ENTER - SELECT, ESC - BACK TO PREVIOUS,
 * ESC - CANCEL, ENTER - BEST TIMES, ENTER - CONFIRM, ENTER - NEXT PAGE, ENTER - START, ARROWS - ADJUST. 0 for
 * any other text.
 */
function hintKey(app: CapsuleApp, str: string): number {
  const L = (i: number) => app.language.get(i);
  if (str === L(0x11) || str === L(0x12)) return VK.ESCAPE;
  if (str === L(0x17)) return HINT_ARROWS;
  for (const i of [0x10, 0x13, 0x14, 0x15, 0x16]) if (str === L(i)) return VK.RETURN;
  return 0;
}

/** `mouseMenus`: a hint line drawn at the bottom of a panel, and the key it names. */
export interface Hint {
  text: string;
  /** VK.RETURN, VK.ESCAPE or HINT_ARROWS */
  key: number;
  /** where a click takes it, in panel coordinates: the text and 8 pixels on either side, the height of its line */
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** MenuWidthForChars: the width of a panel for `n` characters, an even number. */
export function menuWidthForChars(font: Writer, n: number): number {
  let w = font.textWidth('W') * n + 72;
  if (w & 1) w += 1;
  return w;
}

/** MenuHeightForLines: the height of a panel for `n` text lines (`n` is a byte), an even number. */
export function menuHeightForLines(font: Writer, n: number): number {
  let h = lineHeight(font) * (n & 0xff) + 96;
  if (h & 1) h += 1;
  return h;
}

/** MenuHeightForItems: the height of a panel for `n` selectable items. */
export function menuHeightForItems(n: number): number {
  return n * 25 + 120;
}

/** A slider: a big bug that slides along a track, with the fields the original appends to its CBug (0x74 bytes). */
export class Slider extends Bug {
  min = 0;
  max = 0;
  /** float32 */
  value = 0;
  /** screen x of the bug at `min` and at `max` */
  x0 = 0;
  x1 = 0;
  /** screen y of the bug */
  baseY = 0;
  /** where the number is drawn, in panel coordinates */
  valueX = 0;
  valueY = 0;
  /**
   * Correction `sameDrawOption` only: a switch, not a slider: two values (`min` and `max`), Left takes the first and
   * Right the second at once, and these words are shown instead of the number. Null on the original's sliders.
   */
  toggle: readonly [string, string] | null = null;
}

interface Item {
  text: string;
  user: number;
}

export class CapsuleMenu {
  app!: CapsuleApp;
  /** the big bug that points at the selected item */
  readonly cursor = new Bug();
  /** selected row inside the current page */
  sel = 0;
  /** index of the last item; -1 = the panel has no items (and shows no cursor) */
  last = -1;
  /** items per page */
  rows = -1;
  /** the panel's picture; pure black is transparent when it is copied to the screen */
  readonly surf = new Surface();
  /** how far the panel is open, 0..1 (float32) */
  t = 0;
  /** how it grows: 0 in width, 1 in height, 2 both */
  openKind = 0;
  /** openings so far (pictures between two frames do not slide a panel from its last opening) */
  opens = 0;
  /** screen position of the panel's centre */
  cx = 0;
  cy = 0;
  /** first visible page */
  page = 0;
  /** MENU_OPENING, MENU_OPEN, MENU_CLOSING, then MENU_ACCEPTED (closed by Enter) or MENU_CANCELLED (by Esc) */
  state = MENU_OPENING;
  /** what closed the panel: 0 = Enter, 1 = Esc */
  result = 0;
  items: Item[] = [];
  /** angle of the active slider's circling, radians (float32) */
  wobble = 0;
  sliders: Slider[] = [];
  /** the slider that Left / Right move */
  activeSlider: Slider | null = null;

  // Used by the correction `mouseMenus` only (the original has neither).
  /** the hint lines drawn at the bottom (DrawLineBottom), with the key each one names */
  hints: Hint[] = [];
  /** the slider that follows the mouse while the left button, pressed on it, is held (-1: none) */
  drag = -1;
  /** the web addresses written on the panel (addLinkTop), which a click opens */
  links: { url: string; left: number; top: number; right: number; bottom: number }[] = [];

  // Used by the correction `settingsPageItems` only (the original's items are 25 pixels apart, all of them).
  /** the items after item `gapAfter` (-1: none) are `gap` pixels lower: their text, the cursor bug's place, the mouse's rows */
  gapAfter = -1;
  gap = 0;

  /** width and height of the panel */
  get w(): number {
    return this.surf.width;
  }

  get h(): number {
    return this.surf.height;
  }

  /** Destroy: free everything `init` made. */
  destroy(): void {
    this.items = [];
    for (const s of this.sliders) s.releaseAnimations();
    this.sliders = [];
    this.cursor.releaseAnimations();
    this.surf.free();
    this.last = -1;
    this.rows = -1;
    this.page = 0;
    this.activeSlider = null;
    // `mouseMenus`: nothing of the old content is clickable
    this.hints = [];
    this.links = [];
    this.drag = -1;
    // `settingsPageItems`: no gap between the items
    this.gapAfter = -1;
    this.gap = 0;
  }

  /**
   * Init: a new, empty panel of `w` x `h` pixels whose centre will be at (cx, cy) on the screen, and
   * the start of its opening animation. Draws six random numbers. Returns 1.
   */
  init(app: CapsuleApp, cx: number, cy: number, w: number, h: number): number {
    this.destroy();
    this.app = app;
    this.cx = cx;
    this.cy = cy;
    if (w >>> 0 > SW) w = SW;
    if (h >>> 0 > SH - 10) h = SH - 10;
    this.surf.create(w, h);
    this.surf.setColorKey(0);
    app.drawFrame(this.surf, 0, 0, w, h, app.randomBugColour());
    this.cursor.initBug(app, app.randomBugColour() | 1, null, 1);
    this.rows = Math.floor(((h - 4 * lineHeight(app.font)) >>> 0) / 25);
    this.page = 0;
    this.open();
    return 1;
  }

  /** Open: start the opening animation; the cursor bug flies in from a random edge of the screen. */
  open(): void {
    const rng = this.app.rng;
    this.opens++;
    this.t = 0.0;
    this.openKind = rng.int(0, 2) & 0xff;
    this.sel = 0;
    this.state = MENU_OPENING;
    this.result = 0;
    switch (rng.int(0, 3)) {
      case 0:
        this.cursor.x = -40.0;
        this.cursor.y = rng.float(0.0, SH);
        break;
      case 1:
        this.cursor.x = rng.float(0.0, SW);
        this.cursor.y = -40.0;
        break;
      case 2:
        this.cursor.x = rng.float(0.0, SW);
        this.cursor.y = SH;
        break;
      case 3:
        this.cursor.x = SW;
        this.cursor.y = rng.float(0.0, SH);
        break;
      default:
        break;
    }
    this.cursor.setAnimation(BUG_ANIM_IDLE);
  }

  /** Close: start the closing animation. */
  close(): void {
    this.state = MENU_CLOSING;
    this.cursor.setAnimation(BUG_ANIM_LAUGH);
  }

  /**
   * Update: the opening and closing animation, the cursor bug, the sliders (which read Left / Right
   * of the keyboard and the joysticks themselves). Returns `state`; MENU_ACCEPTED and MENU_CANCELLED stay until
   * the owner builds or opens the panel again.
   */
  update(dt: number): number {
    const app = this.app;
    if (this.state === MENU_OPENING) {
      this.t = f32(dt * OPEN_SPEED + this.t);
      if (1.0 < this.t) {
        this.t = 1.0;
        this.state = MENU_OPEN;
      }
    } else if (this.state === MENU_CLOSING) {
      this.t = f32(this.t - dt * OPEN_SPEED);
      if (this.t < 0.0) {
        this.t = 0.0;
        this.state = (this.result !== 0 ? 1 : 0) + 1;
      }
    }

    // the cursor bug approaches its place beside the selected item; a closing panel sends it out at the bottom
    const c = this.cursor;
    const tx = f32(this.cx - (this.w >> 1) + 30);
    let ty: number;
    if (this.state === MENU_CLOSING) ty = f32(Math.trunc(SH / 5) + SH);
    else if (this.gapAfter >= 0) ty = f32(this.itemY(this.sel) - (this.h >> 1) + 31 + this.cy);
    else ty = f32(this.sel * 25 - (this.h >> 1) + 31 + this.cy);
    if (c.y < ty) c.y = f32((ty - c.y) * OPEN_SPEED * 2.0 * dt + c.y);
    if (c.y > ty) c.y = f32(c.y - (c.y - ty) * OPEN_SPEED * 2.0 * dt);
    if (c.x < tx) c.x = f32((tx - c.x) * OPEN_SPEED * 2.0 * dt + c.x);
    if (c.x > tx) c.x = f32(c.x - (c.x - tx) * OPEN_SPEED * 2.0 * dt);

    if (this.sliders.length > 0) {
      let left = app.keyboard.isKeyDown(DIK.LEFT);
      let right = app.keyboard.isKeyDown(DIK.RIGHT);
      for (const joy of app.joystick) {
        if (!joy.connected) continue;
        const lX = joy.getState().lX;
        if (lX < 0) left = 1;
        else if (lX > 0) right = 1;
      }
      if (app.fixes.levelLatched && (this.state === MENU_CLOSING || this.state === MENU_ACCEPTED) && this.result === 0) {
        // The original's sliders follow Left and Right while the panel closes after Enter, although they are
        // no longer drawn: the value taken (a start level) is not the one shown when Enter was pressed. Here
        // they keep that one.
        left = 0;
        right = 0;
      }
      for (const s of this.sliders) {
        const range = f32(s.max - s.min);
        const frac = f32((s.value - s.min) / range);
        s.x = f32((s.x1 - s.x0) * frac + s.x0);
        s.update(dt);
        if (s === this.activeSlider) {
          if (s.toggle) {
            // `sameDrawOption`: a switch goes to its end at once, with the blop of the end it goes to
            const v = left ? s.min : right ? s.max : s.value;
            if (v !== s.value) {
              s.value = f32(v);
              app.sound[SND.BLOP].setFrequency(v === s.max ? 44100 : 22050, 0);
              app.playSound(SND.BLOP);
            }
          } else {
            if (left) {
              // the blop rises from 22050 Hz at the left end to 44100 Hz at the right end
              app.sound[SND.BLOP].setFrequency(22050 - ftol(frac * -22050.0), 0);
              app.playSound(SND.BLOP);
              s.value = f32(s.value - range * 0.5 * app.dt);
              if (f32(s.min) > s.value) s.value = f32(s.min);
            }
            if (right) {
              app.sound[SND.BLOP].setFrequency(22050 - ftol(frac * -22050.0), 0);
              app.playSound(SND.BLOP);
              s.value = f32(range * 0.5 * app.dt + s.value);
              if (f32(s.max) < s.value) s.value = f32(s.max);
            }
          }
          // the active slider's bug circles around its place
          s.x = f32(cosf(this.wobble) * 10.0 + s.x);
          s.y = f32(sinf(this.wobble) * 10.0 + s.baseY);
        } else if (app.fixes.sliderRests) {
          // The original gives only the active slider a height, so one that is no longer active stays at the
          // height its circling had reached (up to 10 pixels off its line). Here it goes back to its line.
          s.y = f32(s.baseY);
        }
      }
      this.wobble = f32(dt * WOBBLE_SPEED + this.wobble);
      if (TWO_PI < this.wobble) this.wobble = f32(this.wobble - TWO_PI);
    }

    c.update(dt);
    return this.state;
  }

  /**
   * Draw: the panel with its centre at (cx, cy) of `dst`, stretched by how far it is open; then the
   * cursor bug (panels with items only) and, once the panel is fully open, the sliders. Returns 1.
   */
  draw(dst: Surface, cx: number, cy: number): number {
    this.cy = cy;
    this.cx = cx;
    let sx = 1.0;
    let sy = 1.0;
    if (this.openKind === 0) sx = this.t;
    else if (this.openKind === 1) sy = this.t;
    else {
      sx = this.t;
      sy = this.t;
    }
    const W = this.w;
    const H = this.h;
    let left = cx - (ftol(sx * W) >> 1);
    let top = cy - (ftol(sy * H) >> 1);
    let right = left + ftol(sx * W);
    let bottom = top + ftol(sy * H);
    // between two frames of the game: a panel that opens or closes, in between (src/engine/between.ts), to the
    // nearest pixel (its edges are whole pixels in the frames)
    const lt = between.at(this, left, top, this.opens, SW);
    const rb = between.at(this.surf, right, bottom, this.opens, SW);
    left = Math.round(lt[0]);
    top = Math.round(lt[1]);
    right = Math.round(rb[0]);
    bottom = Math.round(rb[1]);
    if (right - left > 2 && bottom - top > 2) dst.stretchBlit({ left, top, right, bottom }, this.surf, null, BLIT_KEY);
    if (this.last !== -1) this.cursor.draw(dst, BLIT_KEY);
    for (const s of this.sliders) {
      if (this.t > SLIDERS_VISIBLE) {
        if (s.toggle) {
          // `sameDrawOption`: the switch's word, where the number goes, moved left as far as it must to stay inside
          // the border
          const font = this.app.font;
          const text = s.toggle[s.value >= s.max ? 1 : 0];
          const x = Math.min(s.valueX, W - 26 - font.textWidth(text));
          font.drawText(x - Math.trunc(W / 2) + this.cx, s.valueY - Math.trunc(H / 2) + this.cy, dst, text, 1);
        } else {
          const text = String(ftol(s.value));
          this.app.font.drawText(s.valueX - Math.trunc(W / 2) + this.cx, s.valueY - Math.trunc(H / 2) + this.cy, dst, text, 1);
        }
        s.draw(dst, BLIT_KEY);
      }
    }
    return 1;
  }

  /**
   * OnKey: Up and Down move the selection (with wrap-around), Enter and Esc close the panel. Enter
   * and Esc are taken in every state of the panel, also while it opens or closes.
   */
  onKey(vk: number): void {
    const app = this.app;
    if (this.last !== -1) {
      if (vk === VK.UP) {
        app.playSound(SND.MENU_MOVE);
        if (this.last <= this.rows) {
          this.sel -= 1;
          if (this.sel < 0) this.sel = this.last;
          this.setSelection(this.sel);
          return;
        }
        // lists longer than a page (no shipped menu has one)
        if (this.sel === 0 && this.page > 0) {
          this.setSelection(this.rows - 1);
          this.page -= 1;
          this.redrawPage();
          return;
        }
        if (this.sel < 1) return;
        this.setSelection(this.sel - 1);
        if (this.sel === this.rows) {
          this.page -= 1;
          this.redrawPage();
        }
        return;
      }
      if (vk === VK.DOWN) {
        app.playSound(SND.MENU_MOVE);
        if (this.last <= this.rows) {
          this.sel += 1;
          if (this.sel > this.last) this.sel = 0;
          this.setSelection(this.sel);
          return;
        }
        if (this.last <= this.page * this.rows + this.sel) return;
        this.setSelection(this.sel + 1);
        if (this.sel === this.rows) {
          this.setSelection(0);
          this.page += 1;
          this.redrawPage();
        }
        return;
      }
    }
    if (vk === VK.RETURN) {
      app.playSound(SND.MENU_SEL);
      this.close();
      this.result = 0;
      return;
    }
    if (vk === VK.ESCAPE) {
      app.playSound(SND.MENU_SEL);
      this.close();
      this.result = 1;
    }
  }

  // ------------------------------------------------------------------------------ building the content

  /** DrawTextAt: text on the panel at (x, y) of the panel; x or y may be CENTER. */
  drawTextAt(str: string, x: number, y: number): void {
    this.app.font.drawText(x, y, this.surf, str, 1);
  }

  /** DrawLineTop: text on line `row` counted from the top; `fill` clears the line first, from x on. */
  drawLineTop(str: string, x: number, row: number, fill = 0): void {
    const step = lineHeight(this.app.font) + 2;
    const y = step * row + 26;
    if (fill) this.surf.fill(PANEL_FILL, { left: x === CENTER ? 24 : x, top: y, right: this.w - 24, bottom: y + step });
    this.app.font.drawText(x, y, this.surf, str, 1);
  }

  /** `mouseMenus`: the text of line `row` (drawn by drawLineTop at x, which may be CENTER) is a link to `url`. */
  addLinkTop(str: string, x: number, row: number, url: string): void {
    const font = this.app.font;
    const y = (lineHeight(font) + 2) * row + 26;
    const w = font.textWidth(str);
    const left = x === CENTER ? (this.w >> 1) - (w >> 1) : x;
    this.links.push({ url, left: left - 4, top: y - 2, right: left + w + 4, bottom: y + lineHeight(font) + 2 });
  }

  /** The address of the link at (x, y) of the screen, or null. */
  linkAt(x: number, y: number): string | null {
    const px = x - this.screenLeft;
    const py = y - this.screenTop;
    for (const l of this.links) if (px >= l.left && px < l.right && py >= l.top && py < l.bottom) return l.url;
    return null;
  }

  /** DrawLineBottom: text on line `row` counted from the bottom. */
  drawLineBottom(str: string, x: number, row: number, fill = 0): void {
    const lineH = lineHeight(this.app.font);
    const step = lineH + 2;
    const y = this.h - step * row - lineH - 26;
    if (fill) this.surf.fill(PANEL_FILL, { left: x === CENTER ? 24 : x, top: y, right: this.w - 24, bottom: y + step });
    this.app.font.drawText(x, y, this.surf, str, 1);
    // `mouseMenus`: every line drawn here is a hint ("ENTER - SELECT", "ESC - BACK TO PREVIOUS"...); the picture
    // keeps no trace of where, so it is noted now
    if (this.app.fixes.mouseMenus) this.addHint(str, x, y);
  }

  /** `mouseMenus`: note a hint line drawn at (x, y) of the panel (x may be CENTER), with the key it names. */
  private addHint(str: string, x: number, y: number): void {
    const key = hintKey(this.app, str);
    if (key === 0) return;
    const font = this.app.font;
    const w = font.textWidth(str);
    const left = x === CENTER ? (this.w >> 1) - (w >> 1) : x;
    this.hints.push({ text: str, key, left: left - 8, top: y - 1, right: left + w + 8, bottom: y + lineHeight(font) + 1 });
  }

  /** ClearInterior: everything inside the border. */
  clearInterior(): void {
    this.surf.fill(PANEL_FILL, { left: 24, top: 24, right: this.w - 24, bottom: this.h - 24 });
  }

  /** AddItem: one more selectable line. */
  addItem(str: string, user = 0): void {
    this.items.push({ text: str, user });
    this.last = this.items.length - 1;
    if (this.last < this.rows) this.app.font.drawText(80, this.itemY(this.last) + 45, this.surf, str, 1);
    else this.redrawPage();
  }

  /**
   * How far below the first item item `i` (of the page shown) is: 25 pixels for each item, and the gap below item
   * `gapAfter` (`settingsPageItems`; without it, as in the original, 25 i).
   */
  itemY(i: number): number {
    return i * 25 + (this.gapAfter >= 0 && i > this.gapAfter ? this.gap : 0);
  }

  /** SetSelection: `i` is a byte. */
  setSelection(i: number): void {
    i &= 0xff;
    this.sel = i < this.last ? i : this.last;
    if (this.rows < this.last && this.rows < this.sel) {
      this.page = Math.trunc(this.sel / this.rows);
      this.sel = this.sel - this.page * this.rows;
      this.redrawPage();
    }
  }

  /** GetSelectedIndex */
  getSelectedIndex(): number {
    return this.page * this.rows + this.sel;
  }

  /** RedrawPage: the items of the current page (repaints the whole panel, in a new random colour). */
  redrawPage(): void {
    if (!(this.last >= 0 && this.rows > 0 && this.page >= 0)) return;
    const app = this.app;
    this.surf.fill(PANEL_FILL, { left: 24, top: 45, right: this.w - 24, bottom: this.h - 72 });
    app.drawFrame(this.surf, 0, 0, this.w, this.h, app.randomBugColour());
    const first = this.page * this.rows;
    for (let i = first; i < first + this.rows; i++) {
      if (i >= this.items.length) break;
      this.drawTextAt(this.items[i].text, 80, 45 + 25 * (i - first));
    }
  }

  /**
   * AddSlider: a slider from `min` to `max` whose track starts at (x, y) of the panel (CENTER
   * allowed) and whose number is drawn at height `labelY`. Draws three random numbers.
   */
  addSlider(min: number, max: number, x: number, y: number, labelY: number): void {
    const app = this.app;
    const W = this.w;
    const H = this.h;
    const trackW = W - 72;
    const s = new Slider();
    if (x === CENTER) x = Math.trunc(W / 2) - (trackW >>> 1);
    if (y === CENTER) y = Math.trunc(H / 2) - 12;
    s.initBug(app, app.randomBugColour() | 1, null, 1);
    s.min = min;
    s.max = max;
    s.value = f32(min);
    s.x0 = this.cx - Math.trunc(W / 2) + x;
    s.x1 = s.x0 + trackW - 24;
    s.x = f32(s.x0);
    s.y = f32(this.cy - Math.trunc(H / 2) + y - 12);
    s.baseY = ftol(s.y);
    s.valueY = labelY;
    s.valueX = trackW;
    this.sliders.push(s);
    // the track: the border's horizontal piece, drawn again and again one pixel further
    const r = app.rng.int(0, 2);
    const tile = { left: 24, top: r * 24, right: 48, bottom: r * 24 + 24 };
    for (let px = x; px < x + trackW - 24; px++) this.surf.blit(px, y, app.borders, tile, BLIT_KEY);
  }

  /** SetSliderValue */
  setSliderValue(i: number, v: number): void {
    const s = this.sliders[i];
    if (!s) return;
    if (v < s.min) v = s.min;
    if (v > s.max) v = s.max;
    s.value = f32(v);
  }

  /** GetSliderValue: the whole part of the value; 0 when there is no such slider. */
  getSliderValue(i: number): number {
    const s = this.sliders[i];
    return s ? ftol(s.value) : 0;
  }

  /** SetActiveSlider */
  setActiveSlider(i: number): void {
    if (this.sliders.length !== 0 && i >>> 0 <= this.sliders.length - 1) this.activeSlider = this.sliders[i];
  }

  /** GetActiveSliderIndex: -1 when no slider is active. */
  getActiveSliderIndex(): number {
    return this.activeSlider ? this.sliders.indexOf(this.activeSlider) : -1;
  }

  // ============================================================================== the mouse (mouseMenus)
  // Where things are, in the coordinates of the screen, for a panel that is fully open: items are drawn at
  // (80, 45 + 25 i) of the panel and the cursor bug flies to (30, 31 + 25 i); a slider's bug (40 x 40, drawn from
  // its top-left corner) runs from x0 to x1 at the height baseY, over its track.

  /** The panel's left edge on the screen, once it is open. */
  get screenLeft(): number {
    return this.cx - (this.w >> 1);
  }

  /** The panel's top edge on the screen, once it is open. */
  get screenTop(): number {
    return this.cy - (this.h >> 1);
  }

  /** (x, y) of the screen is on the panel. */
  contains(x: number, y: number): boolean {
    const px = x - this.screenLeft;
    const py = y - this.screenTop;
    return px >= 0 && px < this.w && py >= 0 && py < this.h;
  }

  /** The row (of the page shown) of the item at (x, y) of the screen: its line, 25 pixels high, inside the border; -1 for none. */
  itemAt(x: number, y: number): number {
    if (this.last < 0) return -1;
    const px = x - this.screenLeft;
    const py = y - this.screenTop - 40;
    if (px < 24 || px >= this.w - 24 || py < 0) return -1;
    const n = Math.min(this.rows, this.last + 1 - this.page * this.rows);
    if (this.gapAfter >= 0) {
      // `settingsPageItems`: the line of each item, 25 pixels high where its text is; nothing in the gap
      for (let i = 0; i < n; i++) if (py >= this.itemY(i) && py < this.itemY(i) + 25) return i;
      return -1;
    }
    const row = Math.floor(py / 25);
    return row < n ? row : -1;
  }

  /** The slider whose bug or track is at (x, y) of the screen, or -1. */
  sliderAt(x: number, y: number): number {
    for (let i = 0; i < this.sliders.length; i++) {
      const s = this.sliders[i];
      if (x >= s.x0 - 4 && x < s.x1 + 44 && y >= s.baseY - 4 && y < s.baseY + 44) return i;
    }
    return -1;
  }

  /** The hint line at (x, y) of the screen, or null. */
  hintAt(x: number, y: number): Hint | null {
    const px = x - this.screenLeft;
    const py = y - this.screenTop;
    for (const h of this.hints) if (px >= h.left && px < h.right && py >= h.top && py < h.bottom) return h;
    return null;
  }

  /**
   * Slider `i` to the whole value whose bug is centred on x of the screen (a press on the track, a drag of the
   * bug).
   */
  slideTo(i: number, x: number): void {
    const s = this.sliders[i];
    if (!s) return;
    const frac = (x - 20 - s.x0) / (s.x1 - s.x0);
    this.sliderTo(i, Math.round(s.min + frac * (s.max - s.min)));
  }

  /** Slider `i` one whole value up (`d` 1) or down (-1) from the value it shows (the wheel, ARROWS - ADJUST). */
  stepSlider(i: number, d: number): void {
    if (this.sliders[i]) this.sliderTo(i, this.getSliderValue(i) + d);
  }

  /** A slider to value `v` (kept within its range) with the blop that Left and Right make, at the new position's pitch. */
  private sliderTo(i: number, v: number): void {
    const s = this.sliders[i];
    if (v < s.min) v = s.min;
    if (v > s.max) v = s.max;
    if (f32(v) === s.value) return;
    s.value = f32(v);
    const frac = f32((s.value - s.min) / f32(s.max - s.min));
    this.app.sound[SND.BLOP].setFrequency(22050 - ftol(frac * -22050.0), 0);
    this.app.playSound(SND.BLOP);
  }

  /**
   * A mouse message for this panel, at (x, y) of the screen. Taken only while the panel is fully open, and only as
   * what the keys do: pointing at an item selects it as Up and Down do (with their sound, once per change); a
   * left click on an item selects it and is Enter; a click on a hint line is the key it names (ARROWS - ADJUST: its
   * left half one step of Left, its right half one of Right); the right button is Esc; the wheel is Up and Down,
   * or one step of the active slider. Pointing at a slider makes it the active one (as Up and Down do on the
   * screens with two); a press on it sets it where the mouse is and it follows the mouse until the button is let
   * go. Enter, Esc, Up and Down go through the application (CapsuleApp.onKeyDown), as the keyboard's do.
   */
  onMouse(kind: number, x: number, y: number): void {
    const app = this.app;
    if (kind === MOUSE_LEFT_UP) {
      this.drag = -1;
      return;
    }
    if (this.state !== MENU_OPEN) return;
    switch (kind) {
      case MOUSE_MOVE: {
        if (this.drag >= 0) {
          this.slideTo(this.drag, x);
          return;
        }
        const row = this.itemAt(x, y);
        if (row >= 0 && row !== this.sel) {
          app.playSound(SND.MENU_MOVE);
          this.setSelection(row);
        }
        const s = this.sliderAt(x, y);
        if (s >= 0) this.setActiveSlider(s);
        return;
      }
      case MOUSE_LEFT_DOWN: {
        const s = this.sliderAt(x, y);
        if (s >= 0) {
          this.setActiveSlider(s);
          this.drag = s;
          this.slideTo(s, x);
          return;
        }
        const row = this.itemAt(x, y);
        if (row >= 0) {
          this.setSelection(row);
          app.onKeyDown(VK.RETURN);
          return;
        }
        const hint = this.hintAt(x, y);
        if (!hint) return;
        if (hint.key !== HINT_ARROWS) app.onKeyDown(hint.key);
        else if (this.activeSlider) this.stepSlider(this.getActiveSliderIndex(), x - this.screenLeft < (hint.left + hint.right) >> 1 ? -1 : 1);
        return;
      }
      case MOUSE_RIGHT_DOWN:
        app.onKeyDown(VK.ESCAPE);
        return;
      case MOUSE_WHEEL_UP:
      case MOUSE_WHEEL_DOWN: {
        const up = kind === MOUSE_WHEEL_UP;
        if (this.activeSlider) this.stepSlider(this.getActiveSliderIndex(), up ? 1 : -1);
        else app.onKeyDown(up ? VK.UP : VK.DOWN);
        return;
      }
      default:
        return;
    }
  }
}
