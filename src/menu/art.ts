// The game's own pictures for the modern menus: the sprites with their colour key made transparent, the
// Reloaded title, the frames of the original's panels as a CSS border image, and texts written with the game's
// font. Made once from the files the page loaded (no other picture is downloaded).

import { Surface } from '../engine/surface.ts';
import { Writer } from '../engine/writer.ts';
import type { Assets, PictureData } from '../game/app.ts';
import { reloadedTitle } from '../game/scenes/reloadedTitle.ts';

export type Tone = 'blue' | 'gold' | 'white' | 'red' | 'dim';

/** dark and light end of each tone (the font's glyphs are blue, darker at their bottom) */
const TONES: Record<Tone, [[number, number, number], [number, number, number]]> = {
  blue: [[18, 92, 230], [120, 205, 255]],
  gold: [[235, 150, 10], [255, 246, 150]],
  white: [[150, 190, 235], [255, 255, 255]],
  red: [[200, 20, 30], [255, 140, 120]],
  dim: [[60, 90, 140], [130, 160, 210]],
};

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
  private readonly texts = new Map<string, { url: string; w: number; h: number }>();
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

  /** Whether the game's font can write every character of `s` (else the menus use their own font). */
  canWrite(s: string): boolean {
    for (const ch of s) {
      const c = ch.charCodeAt(0);
      if (ch === ' ' || ch === '\n') continue;
      if (c > 255 || !this.writer.hasGlyph(c)) return false;
    }
    return true;
  }

  /** `text` written with the game's font in `tone`, as a picture (width and height in font pixels). */
  text(text: string, tone: Tone): { url: string; w: number; h: number } {
    const id = `${tone}\u0000${text}`;
    const kept = this.texts.get(id);
    if (kept) return kept;
    const w = this.writer;
    const lines = text.split('\n');
    const width = Math.max(1, ...lines.map((l) => (l ? w.seenSpan(l)[1] + 2 : 1)));
    const lineH = w.cellH;
    const height = lineH * lines.length;
    const KEY = 0xff00ff;
    const s = new Surface(width, height);
    s.fill(KEY);
    lines.forEach((l, i) => w.drawText(0, i * lineH, s, l, 1));
    const c = canvasOf(width, height);
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(width, height);
    const [lo, hi] = TONES[tone];
    for (let i = 0, j = 0; i < s.pixels.length; i++, j += 4) {
      const v = s.pixels[i];
      if (v === KEY) continue;
      const k = Math.min(1, Math.max((v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff) / 255);
      img.data[j] = lo[0] + (hi[0] - lo[0]) * k;
      img.data[j + 1] = lo[1] + (hi[1] - lo[1]) * k;
      img.data[j + 2] = lo[2] + (hi[2] - lo[2]) * k;
      img.data[j + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const out = { url: c.toDataURL(), w: width, h: height };
    this.texts.set(id, out);
    return out;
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

/** Frames of a bug's animations in its sheet (src/game/play/bug.ts). */
export const BUG_IDLE = [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28];
export const BUG_LAUGH = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
export const BUG_DIE = [0, 1, 2, 3, 4, 5, 6];
