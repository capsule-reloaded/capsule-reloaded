// The game's own pictures for the modern menus: the sprites with their colour key made transparent, the
// Reloaded title, the frames of the original's panels as a CSS border image, and the game's font (to know which
// letters a name for its tables can have). Made once from the files the page loaded (no other picture is downloaded).

import { Surface } from '../engine/surface.ts';
import { Writer } from '../engine/writer.ts';
import type { Assets, PictureData } from '../game/app.ts';
import { reloadedTitle } from '../game/scenes/reloadedTitle.ts';

/** The colours of the menus' titles (src/menu/ui.tsx, Title). */
export type Tone = 'blue' | 'gold' | 'white' | 'red' | 'dim';

function canvasOf(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** A surface of the engine as a canvas; pixels equal to `key` are transparent. */
function surfaceCanvas(s: Surface, key: number | null): HTMLCanvasElement {
  const c = canvasOf(s.width, s.height);
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s.width, s.height);
  const d = img.data;
  const p = s.pixels;
  for (let i = 0, j = 0; i < p.length; i++, j += 4) {
    const v = p[i];
    if (key !== null && v === key) continue;
    d[j] = (v >>> 16) & 0xff;
    d[j + 1] = (v >>> 8) & 0xff;
    d[j + 2] = v & 0xff;
    d[j + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

function pictureSurface(p: PictureData): Surface {
  return Surface.fromRgba(p.width, p.height, p.rgba);
}

export class MenuArt {
  readonly logo: string;
  readonly title: string;
  /** bug sheets by colour (red, yellow, blue): 10 x 3 frames of 40 x 40 */
  readonly bugs: HTMLCanvasElement[];
  /** capsule pieces (9 x 3 frames of 24 x 24: top, right, bottom, left, single, popping; rows red, yellow, blue) */
  readonly capsules: HTMLCanvasElement;
  /** whole capsules (3 x 2 of 60 x 32) */
  readonly capsulesNext: HTMLCanvasElement;
  /** the four backgrounds (400 x 300, grey) */
  readonly frames: HTMLCanvasElement[];
  /** the frame of the original's panels, yellow, red and blue, for `border-image` */
  readonly borders: string[];
  readonly bomb: HTMLCanvasElement;
  private readonly writer = new Writer();
  private readonly urls = new Map<string, string>();

  constructor(assets: Assets) {
    const pic = (name: string) => assets.pictures[name];
    const keyed = (name: string) => {
      const s = pictureSurface(pic(name));
      return surfaceCanvas(s, s.pixels[0]);
    };
    this.logo = keyed('logo.gif').toDataURL();
    const t = pictureSurface(pic('intro2.gif'));
    reloadedTitle(t);
    // the title's black background goes: dark pixels fade out, so that it stands on the menus' own background
    const tc = surfaceCanvas(t, null);
    const tx = tc.getContext('2d')!;
    const img = tx.getImageData(0, 0, tc.width, tc.height);
    for (let j = 0; j < img.data.length; j += 4) {
      const m = Math.max(img.data[j], img.data[j + 1], img.data[j + 2]);
      img.data[j + 3] = Math.max(0, Math.min(255, ((m - 22) * 255) / 50));
    }
    tx.putImageData(img, 0, 0);
    this.title = tc.toDataURL();
    this.bugs = ['Bug_Red.gif', 'Bug_Yello.gif', 'Bug_Blue.gif'].map(keyed);
    this.capsules = keyed('Capsules.gif');
    this.capsulesNext = keyed('Capsules_Next.gif');
    this.bomb = keyed('Bomb.gif');
    this.frames = [1, 2, 3, 4].map((n) => surfaceCanvas(pictureSurface(pic(`frame${n}.jpg`)), null));
    const sheet = pictureSurface(pic('borders.gif'));
    const sheetCanvas = surfaceCanvas(sheet, sheet.pixels[0]);
    this.borders = [0, 24, 48].map((ty) => {
      const c = canvasOf(72, 72);
      const ctx = c.getContext('2d')!;
      const tile = (l: number, x: number, y: number) => ctx.drawImage(sheetCanvas, l, ty, 24, 24, x, y, 24, 24);
      tile(0, 0, 0);
      tile(24, 24, 0);
      tile(48, 48, 0);
      tile(72, 0, 24);
      tile(72, 48, 24);
      tile(120, 0, 48);
      tile(24, 24, 48);
      tile(96, 48, 48);
      return c.toDataURL();
    });
    const font = pictureSurface(pic('font.gif'));
    font.setColorKeyFromPixel(0, 0);
    font.setFrameSize(font.width >> 4, font.height >> 4);
    this.writer.fullGlyphs = true;
    this.writer.centredTexts = true;
    this.writer.init(font);
    this.writer.letterSpacing = 0;
    this.writer.spaceWidth = font.width >> 4;
  }

  /** Whether the game's font can write every character of `s` (a name in its tables is written with it). */
  canWrite(s: string): boolean {
    for (const ch of s) {
      const c = ch.charCodeAt(0);
      if (ch === ' ' || ch === '\n') continue;
      if (c > 255 || !this.writer.hasGlyph(c)) return false;
    }
    return true;
  }

  /** One frame of a sheet as a picture (bugs: `sheet` 0 red, 1 yellow, 2 blue). */
  frame(src: HTMLCanvasElement, fw: number, fh: number, n: number): string {
    const id = `${this.indexOf(src)}:${fw}:${n}`;
    const kept = this.urls.get(id);
    if (kept) return kept;
    const cols = Math.floor(src.width / fw);
    const c = canvasOf(fw, fh);
    c.getContext('2d')!.drawImage(src, (n % cols) * fw, Math.floor(n / cols) * fh, fw, fh, 0, 0, fw, fh);
    const url = c.toDataURL();
    this.urls.set(id, url);
    return url;
  }

  /** Frames of a sheet side by side, as one picture (for CSS sprite animations). */
  strip(src: HTMLCanvasElement, fw: number, fh: number, frames: number[]): string {
    const id = `strip:${this.indexOf(src)}:${fw}:${frames.join(',')}`;
    const kept = this.urls.get(id);
    if (kept) return kept;
    const cols = Math.floor(src.width / fw);
    const c = canvasOf(fw * frames.length, fh);
    const ctx = c.getContext('2d')!;
    frames.forEach((n, i) => ctx.drawImage(src, (n % cols) * fw, Math.floor(n / cols) * fh, fw, fh, i * fw, 0, fw, fh));
    const url = c.toDataURL();
    this.urls.set(id, url);
    return url;
  }

  /**
   * The same strip with each frame's shadow drawn in, as CSS's drop-shadow draws it: the frame's own shape, `dy`
   * frame pixels lower, blurred by `blur` (its standard deviation, frame pixels), in `colour`. Each frame is a cell of
   * `fw + 2 * SHADOW_MARGIN` by `fh + 2 * SHADOW_MARGIN` with the frame in its middle (room for the shadow), drawn
   * SHADOW_SCALE times larger: the frame's pixels as squares (sharp), the shadow smooth. A shadow on the screen's
   * side (a CSS filter) was worked out again at every frame of the animation by the graphics: on a TV box, a third
   * of the main menu's drawing time for three bugs (5 December 2026). The strips are made once, in idle time, and
   * encoded away from the page's thread (`prepareBugStrips`): made when a screen opens, each cost a TV box 50 to
   * 90 ms of that screen's first frame.
   */
  shadowStrip(src: HTMLCanvasElement, fw: number, fh: number, frames: number[], dy: number, blur: number, colour: string): string {
    const id = this.shadowId(src, fw, frames, dy, blur, colour);
    const kept = this.urls.get(id);
    if (kept) return kept;
    const url = this.shadowCanvas(src, fw, fh, frames, dy, blur, colour).toDataURL();
    this.urls.set(id, url);
    return url;
  }

  private shadowId(src: HTMLCanvasElement, fw: number, frames: number[], dy: number, blur: number, colour: string): string {
    return `shadow:${this.indexOf(src)}:${fw}:${frames.join(',')}:${dy.toFixed(2)}:${blur.toFixed(2)}:${colour}`;
  }

  private shadowCanvas(src: HTMLCanvasElement, fw: number, fh: number, frames: number[], dy: number, blur: number, colour: string): HTMLCanvasElement {
    const k = SHADOW_SCALE;
    const m = SHADOW_MARGIN;
    const cols = Math.floor(src.width / fw);
    const cw = fw + 2 * m;
    const ch = fh + 2 * m;
    const c = canvasOf(cw * frames.length * k, ch * k);
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.shadowColor = colour;
    // (a canvas's shadowBlur is twice the standard deviation; it is not scaled with the drawing, the offset neither)
    ctx.shadowBlur = 2 * blur * k;
    ctx.shadowOffsetY = dy * k;
    frames.forEach((n, i) => ctx.drawImage(src, (n % cols) * fw, Math.floor(n / cols) * fh, fw, fh, (i * cw + m) * k, m * k, fw * k, fh * k));
    return c;
  }

  /** A bug of the menus with its shadow (ui.tsx Bug): `kind` the shadow, BUG_SHADOWS. */
  bugStrip(colour: number, laugh: boolean, kind: keyof typeof BUG_SHADOWS): string {
    const [dy, blur, shade] = BUG_SHADOWS[kind];
    return this.shadowStrip(this.bugs[colour], 40, 40, bugFrames(laugh), dy, blur, shade);
  }

  /** Every bug strip of the menus made ahead, one at a time in idle time, encoded away from the page's thread. */
  prepareBugStrips(): void {
    const todo: [number, boolean, keyof typeof BUG_SHADOWS][] = [];
    for (const kind of Object.keys(BUG_SHADOWS) as (keyof typeof BUG_SHADOWS)[]) for (const laugh of kind === 'cursor' ? [false] : [false, true]) for (let colour = 0; colour < (kind === 'cursor' ? 1 : 3); colour++) todo.push([colour, laugh, kind]);
    const idle = (cb: () => void) => ((window as unknown as { requestIdleCallback?: (f: () => void) => void }).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 50)))(cb);
    const next = () => {
      const item = todo.shift();
      if (!item) return;
      const [colour, laugh, kind] = item;
      const [dy, blur, shade] = BUG_SHADOWS[kind];
      const frames = bugFrames(laugh);
      const id = this.shadowId(this.bugs[colour], 40, frames, dy, blur, shade);
      if (this.urls.has(id)) return idle(next);
      this.shadowCanvas(this.bugs[colour], 40, 40, frames, dy, blur, shade).toBlob((blob) => {
        if (blob && !this.urls.has(id)) this.urls.set(id, URL.createObjectURL(blob));
        idle(next);
      });
    };
    idle(next);
  }

  private indexOf(src: HTMLCanvasElement): number {
    const all = [...this.bugs, this.capsules, this.capsulesNext, this.bomb];
    return all.indexOf(src);
  }

  /** A big bug of colour 0 red, 1 yellow, 2 blue (frame 18: the first of its idle look). */
  bug(colour: number, frame = 18): string {
    return this.frame(this.bugs[colour], 40, 40, frame);
  }

  /** A whole capsule: 0 blue-blue, 1 red-red, 2 red-blue, 3 red-yellow, 4 yellow-yellow, 5 yellow-blue. */
  capsule(n: number): string {
    return this.frame(this.capsulesNext, 60, 32, n);
  }
}

/**
 * The menus' bug shadows in pixels of the 40-pixel frame, [lower by, blur, colour]: CSS's drop-shadow of 0.12 em and
 * 0.1 em on a bug of 2.5 em (`plain`), the Play button's brown one of 0.12 em (`warm`), the cursor's 0.1 em on a bug
 * of 2.1 em. (One size for every bug: the shadow of a bug of another size differs by a pixel at most.)
 */
export const BUG_SHADOWS = {
  plain: [1.92, 1.6, 'rgba(0,0,0,0.6)'],
  warm: [1.92, 1.92, 'rgba(90,45,0,0.5)'],
  cursor: [1.9, 1.9, 'rgba(0,0,0,0.7)'],
} as const;

/** The frames of a bug of the menus: idle (there and back) or laughing. */
export function bugFrames(laugh: boolean): number[] {
  return laugh ? BUG_LAUGH : [...BUG_IDLE, ...BUG_IDLE.slice(1, -1).reverse()];
}

/** `shadowStrip`: the room around each frame for its shadow (frame pixels), and how much larger it is drawn. */
export const SHADOW_MARGIN = 7;
export const SHADOW_SCALE = 3;

/** Frames of a bug's animations in its sheet (src/game/play/bug.ts). */
export const BUG_IDLE = [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28];
export const BUG_LAUGH = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
export const BUG_DIE = [0, 1, 2, 3, 4, 5, 6];
