// CDieselSurface of the original's engine (spec: engine-graphics, section 3), for the one pixel format the
// game runs in on any current machine: 32 bits, pixel = 0x00RRGGBB.
//
// The original draws through DirectDraw; here every operation is done on a Uint32Array with the same integer
// arithmetic, so a frame of the remake has the same pixels as a frame of the original. What DirectDraw itself
// decides (how a stretched copy picks its source pixels) was measured on the running original:
// spec: system-behaviour.

import { CENTER, ftol, f32, type Rect } from './num.ts';

/** Blit flags (engine values). Only 0 and KEY are used by the game. */
export const BLIT_KEY = 1;
export const BLIT_HALF = 2;
export const BLIT_MIRROR_X = 4;
export const BLIT_MIRROR_Y = 8;
export const BLIT_NOCLIP = 0x10;

/** Snapshots: the side of a tile of `Surface.tiles`, and its log2. */
export const TILE = 32;
const TILE_SHIFT = 5;
/** the number given to the tiles drawn into last (every surface draws from the same count, so numbers never repeat) */
let tileClock = 0;

export class Surface {
  width = 0;
  height = 0;
  /** 0x00RRGGBB per pixel, row by row */
  pixels: Uint32Array = new Uint32Array(0);
  /** clip rectangle of Blit, StretchBlit and Fade (Fill and PlotShape ignore it) */
  clip: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
  /** raw pixel value that keyed copies leave out */
  colorKey = 0;
  /** a keyed copy from a surface that never got a key draws nothing (DirectDraw refuses it) */
  hasKey = false;
  frameW = 0;
  frameH = 0;
  cols = 1;
  rows = 1;
  name = '';
  /**
   * Snapshots of a running game (src/game/modern.ts) only: per tile of TILE x TILE pixels, a number that changes
   * whenever something is drawn into it (`track`), so that a snapshot copies only the tiles that changed. Null (no
   * tracking, the original's surfaces) unless `track` was called; a new picture (`create`, `free`) stops it.
   */
  tiles: Uint32Array | null = null;
  tileCols = 0;
  /** `tiles`: rectangles whose drawing does not count (the caller draws them whole before it reads them) */
  volatile: readonly Rect[] = [];

  constructor(width = 0, height = 0) {
    if (width > 0 && height > 0) this.create(width, height);
  }

  /** Create(app, {width, height}): a new surface. DirectDraw does not clear it; here it starts black. */
  create(width: number, height: number): this {
    this.width = width;
    this.height = height;
    this.pixels = new Uint32Array(width * height);
    this.tiles = null;
    this.clip = { left: 0, top: 0, right: width, bottom: height };
    this.colorKey = 0;
    this.hasKey = false;
    this.frameW = width;
    this.frameH = height;
    this.cols = 1;
    this.rows = 1;
    return this;
  }

  /** A surface holding a decoded picture (RGBA bytes as a PNG decoder gives them). */
  static fromRgba(width: number, height: number, rgba: Uint8Array | Uint8ClampedArray, name = ''): Surface {
    const s = new Surface(width, height);
    const p = s.pixels;
    for (let i = 0, j = 0; i < p.length; i++, j += 4) p[i] = (rgba[j] << 16) | (rgba[j + 1] << 8) | rgba[j + 2];
    s.name = name;
    return s;
  }

  /** Free: the surface becomes empty. */
  free(): void {
    this.width = 0;
    this.height = 0;
    this.pixels = new Uint32Array(0);
    this.tiles = null;
    this.clip = { left: 0, top: 0, right: 0, bottom: 0 };
    this.colorKey = 0;
    this.hasKey = false;
    this.frameW = 0;
    this.frameH = 0;
    this.cols = 0;
    this.rows = 0;
  }

  get exists(): boolean {
    return this.width > 0;
  }

  /** Snapshots: from now on, note which tiles are drawn into (`tiles`). Every tile counts as changed. */
  track(): void {
    this.tileCols = Math.ceil(this.width / TILE);
    const rows = Math.ceil(this.height / TILE);
    this.tiles = new Uint32Array(this.tileCols * rows).fill(++tileClock);
  }

  /** The tiles of [l, r) x [t, b) have changed (`tiles`). */
  private touch(l: number, t: number, r: number, b: number): void {
    for (const v of this.volatile) if (l >= v.left && t >= v.top && r <= v.right && b <= v.bottom) return;
    const tiles = this.tiles!;
    const v = ++tileClock;
    const x0 = Math.max(0, l) >> TILE_SHIFT;
    const x1 = (Math.min(this.width, r) - 1) >> TILE_SHIFT;
    const y0 = Math.max(0, t) >> TILE_SHIFT;
    const y1 = (Math.min(this.height, b) - 1) >> TILE_SHIFT;
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0, i = ty * this.tileCols + x0; tx <= x1; tx++, i++) tiles[i] = v;
  }

  // ------------------------------------------------------------------------------------------ pixels

  /** GetPixelRaw: 0 outside the surface. */
  getPixelRaw(x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return 0;
    return this.pixels[y * this.width + x];
  }

  /** SetPixelRaw */
  setPixelRaw(x: number, y: number, raw: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    if (this.tiles) this.touch(x, y, x + 1, y + 1);
    this.pixels[y * this.width + x] = raw >>> 0;
  }

  /** GetPixelRGB: 0x00RRGGBB, 0 outside. */
  getPixelRGB(x: number, y: number): number {
    return this.getPixelRaw(x, y);
  }

  /** PutPixel: no clip rectangle, surface bounds only. */
  putPixel(x: number, y: number, rgb: number): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    if (this.tiles) this.touch(x, y, x + 1, y + 1);
    this.pixels[y * this.width + x] = rgb & 0xffffff;
  }

  // -------------------------------------------------------------------------------------- colour key

  /** SetColorKey */
  setColorKey(raw: number): void {
    if (!this.exists) return;
    this.colorKey = raw >>> 0;
    this.hasKey = true;
  }

  /** SetColorKeyFromPixel: the game always uses pixel (0, 0). */
  setColorKeyFromPixel(x: number, y: number): void {
    if (!this.exists) return;
    this.setColorKey(this.getPixelRaw(x, y));
  }

  // ------------------------------------------------------------------------------------- sheet frames

  /** SetFrameSize */
  setFrameSize(w: number, h: number): void {
    if (w > 0 && h > 0) {
      this.frameW = w;
      this.frameH = h;
      this.cols = Math.trunc(this.width / w);
      this.rows = Math.trunc(this.height / h);
    }
  }

  /** GetFrameRect: frames are numbered row by row from 0. */
  getFrameRect(frame: number, out: Rect): Rect {
    if (this.cols === 0 || this.rows === 0 || (this.cols === 1 && this.rows === 1) || this.cols * this.rows < frame) {
      out.left = 0;
      out.top = 0;
      out.right = this.width;
      out.bottom = this.height;
      return out;
    }
    const row = Math.trunc(frame / this.cols);
    out.left = this.frameW * (frame - this.cols * row);
    out.top = this.frameH * row;
    out.right = out.left + this.frameW;
    out.bottom = out.top + this.frameH;
    return out;
  }

  // -------------------------------------------------------------------------------------------- clip

  /** SetClipRectLTRB: each value clamped to the surface. */
  setClipRectLTRB(l: number, t: number, r: number, b: number): void {
    const cx = (v: number) => (v < 0 ? 0 : v > this.width ? this.width : v);
    const cy = (v: number) => (v < 0 ? 0 : v > this.height ? this.height : v);
    this.clip = { left: cx(l), top: cy(t), right: cx(r), bottom: cy(b) };
  }

  /** SetClipRect: null = the whole surface. */
  setClipRect(r: Rect | null): void {
    if (r) this.setClipRectLTRB(r.left, r.top, r.right, r.bottom);
    else this.clip = { left: 0, top: 0, right: this.width, bottom: this.height };
  }

  // -------------------------------------------------------------------------------------------- blit

  /**
   * Blit: copy `srcRect` of `src` (the whole surface when null) to (x, y), clipped to this surface's
   * clip rectangle. Flags: 0 opaque, BLIT_KEY leaves out pixels equal to the source's colour key. x or y may be
   * CENTER.
   */
  blit(x: number, y: number, src: Surface, srcRect: Rect | null = null, flags = 0): void {
    if (!this.exists || !src.exists) return;
    const sw0 = srcRect ? srcRect.right - srcRect.left : src.width;
    const sh0 = srcRect ? srcRect.bottom - srcRect.top : src.height;
    if (x === CENTER) x = (this.width >> 1) - (sw0 >> 1);
    if (y === CENTER) y = (this.height >> 1) - (sh0 >> 1);
    let sx = srcRect ? srcRect.left : 0;
    let sy = srcRect ? srcRect.top : 0;
    let w = sw0;
    let h = sh0;
    if (!(flags & BLIT_NOCLIP)) {
      // ClipBlit, unmirrored case
      const c = this.clip;
      if (x < c.left) {
        w += x - c.left;
        sx += c.left - x;
        x = c.left;
      }
      if (x > c.right - w - 1) w = c.right - x;
      if (y < c.top) {
        h += y - c.top;
        sy += c.top - y;
        y = c.top;
      }
      if (y > c.bottom - h - 1) h = c.bottom - y;
    }
    if (w <= 0 || h <= 0) return;
    // DirectDraw refuses a source rectangle that leaves the source surface, or a destination outside this one
    if (sx < 0 || sy < 0 || sx + w > src.width || sy + h > src.height) return;
    if (x < 0 || y < 0 || x + w > this.width || y + h > this.height) return;
    if (this.tiles) this.touch(x, y, x + w, y + h);
    const sp = src.pixels;
    const dp = this.pixels;
    const sW = src.width;
    const dW = this.width;
    if (flags & BLIT_KEY) {
      if (!src.hasKey) return;
      const key = src.colorKey;
      for (let j = 0; j < h; j++) {
        let si = (sy + j) * sW + sx;
        let di = (y + j) * dW + x;
        for (let i = 0; i < w; i++, si++, di++) {
          const p = sp[si];
          if (p !== key) dp[di] = p;
        }
      }
    } else if (sp === dp) {
      // a surface copied onto itself: rows through a temporary copy
      const tmp = sp.slice(sy * sW, (sy + h) * sW);
      for (let j = 0; j < h; j++) dp.set(tmp.subarray(j * sW + sx, j * sW + sx + w), (y + j) * dW + x);
    } else {
      for (let j = 0; j < h; j++) {
        const si = (sy + j) * sW + sx;
        dp.set(sp.subarray(si, si + w), (y + j) * dW + x);
      }
    }
  }

  /**
   * StretchBlit: `srcRect` of `src` scaled into `dstRect` (null = whole surfaces), clipped. Flags:
   * 0 opaque, BLIT_KEY keyed. The source pixel of each destination pixel follows DirectDraw's software
   * scaling, measured on the original (spec: system-behaviour, section 4).
   */
  stretchBlit(dstRect: Rect | null, src: Surface, srcRect: Rect | null = null, flags = 0): void {
    if (!this.exists || !src.exists) return;
    const S = srcRect ? { ...srcRect } : { left: 0, top: 0, right: src.width, bottom: src.height };
    const D = dstRect ? { ...dstRect } : { left: 0, top: 0, right: this.width, bottom: this.height };
    const kx = f32((S.right - S.left) / (D.right - D.left));
    const ky = f32((S.bottom - S.top) / (D.bottom - D.top));
    if (!(flags & BLIT_NOCLIP)) {
      const c = this.clip;
      if (D.left < c.left) {
        S.left += ftol((c.left - D.left) * kx);
        D.left = c.left;
      }
      if (D.top < c.top) {
        S.top += ftol((c.top - D.top) * ky);
        D.top = c.top;
      }
      if (D.right > c.right) {
        S.right -= ftol((D.right - c.right) * kx);
        D.right = c.right;
      }
      if (D.bottom > c.bottom) {
        S.bottom -= ftol((D.bottom - c.bottom) * ky);
        D.bottom = c.bottom;
      }
    }
    const dw = D.right - D.left;
    const dh = D.bottom - D.top;
    const sw = S.right - S.left;
    const sh = S.bottom - S.top;
    if (dh < 1 || dw < 1 || sh < 1 || sw < 1) return;
    // DirectDraw refuses rectangles that leave their surfaces
    if (S.left < 0 || S.top < 0 || S.right > src.width || S.bottom > src.height) return;
    if (D.left < 0 || D.top < 0 || D.right > this.width || D.bottom > this.height) return;
    const keyed = (flags & BLIT_KEY) !== 0;
    if (keyed && !src.hasKey) return;
    if (this.tiles) this.touch(D.left, D.top, D.right, D.bottom);
    const xs = stretchMap(sw, dw, true);
    const ys = stretchMap(sh, dh, false);
    const sp = src.pixels;
    const dp = this.pixels;
    const key = src.colorKey;
    for (let j = 0; j < dh; j++) {
      const srow = (S.top + ys[j]) * src.width + S.left;
      let di = (D.top + j) * this.width + D.left;
      for (let i = 0; i < dw; i++, di++) {
        const p = sp[srow + xs[i]];
        if (!keyed || p !== key) dp[di] = p;
      }
    }
  }

  // -------------------------------------------------------------------------------------------- fill

  /**
   * Fill: solid colour 0x00RRGGBB in `rect` (null = everything). Ignores the clip rectangle and
   * clamps the caller's rectangle in place, as the original does.
   */
  fill(rgb: number, rect: Rect | null = null): void {
    if (rect) {
      if (this.width < rect.left || this.height < rect.top || rect.bottom < 0 || rect.right < 0) return;
      if (rect.left < 0) rect.left = 0;
      if (rect.right > this.width) rect.right = this.width;
      if (rect.top < 0) rect.top = 0;
      if (rect.bottom > this.height) rect.bottom = this.height;
    }
    if (!this.exists) return;
    const l = rect ? rect.left : 0;
    const t = rect ? rect.top : 0;
    const r = rect ? rect.right : this.width;
    const b = rect ? rect.bottom : this.height;
    if (r <= l || b <= t) return; // DirectDraw rejects an empty or inverted rectangle
    if (this.tiles) this.touch(l, t, r, b);
    const c = rgb & 0xffffff;
    const p = this.pixels;
    for (let y = t; y < b; y++) p.fill(c, y * this.width + l, y * this.width + r);
  }

  // -------------------------------------------------------------------------------------------- fade

  /** Fade: every channel multiplied by level / 256 (level 0..255); 255 changes nothing, 0 is black. */
  fade(rect: Rect | null, level: number): void {
    this.fadeRGB(rect, level, level, level);
  }

  /** FadeRGB */
  fadeRGB(rect: Rect | null, r: number, g: number, b: number): void {
    r = Math.min(r >>> 0, 255);
    g = Math.min(g >>> 0, 255);
    b = Math.min(b >>> 0, 255);
    if (r === 255 && g === 255 && b === 255) return;
    if (r === 0 && g === 0 && b === 0) {
      this.fill(0, rect);
      return;
    }
    const c = this.clip;
    const l = Math.max(rect ? rect.left : 0, c.left);
    const t = Math.max(rect ? rect.top : 0, c.top);
    const rr = Math.min(rect ? rect.right : this.width, c.right);
    const bb = Math.min(rect ? rect.bottom : this.height, c.bottom);
    if (rr - l < 1 || bb - t < 1) return;
    if (this.tiles) this.touch(l, t, rr, bb);
    const p = this.pixels;
    if (r === g && g === b) {
      // one table lookup per channel (the same value for all three)
      const lut = new Uint8Array(256);
      for (let i = 0; i < 256; i++) lut[i] = (i * r) >> 8;
      for (let y = t; y < bb; y++) {
        let i = y * this.width + l;
        const end = y * this.width + rr;
        for (; i < end; i++) {
          const v = p[i];
          p[i] = (v & 0xff000000) | (lut[(v >>> 16) & 0xff] << 16) | (lut[(v >>> 8) & 0xff] << 8) | lut[v & 0xff];
        }
      }
      return;
    }
    for (let y = t; y < bb; y++) {
      let i = y * this.width + l;
      const end = y * this.width + rr;
      for (; i < end; i++) {
        const v = p[i];
        p[i] = (v & 0xff000000) | (((((v >>> 16) & 0xff) * r) >> 8) << 16) | (((((v >>> 8) & 0xff) * g) >> 8) << 8) | (((v & 0xff) * b) >> 8);
      }
    }
  }

  // ------------------------------------------------------------------------------------ particle dot

  /**
   * PlotShape: the particle dot: the pixel and the neighbours chosen by the 8 bits of `mask`. Nothing
   * when the centre is on the outermost row or column. Ignores the clip rectangle.
   */
  plotShape(x: number, y: number, rgb: number, mask: number): void {
    if (!(0 < x && 0 < y && x < this.width - 1 && y < this.height - 1)) return;
    if (this.tiles) this.touch(x - 1, y - 1, x + 2, y + 2);
    const p = this.pixels;
    const W = this.width;
    const c = rgb & 0xffffff;
    const i = y * W + x;
    p[i] = c;
    if (mask & 0x01) p[i + 1] = c;
    if (mask & 0x02) p[i + W + 1] = c;
    if (mask & 0x04) p[i + W] = c;
    if (mask & 0x08) p[i + W - 1] = c;
    if (mask & 0x10) p[i - 1] = c;
    if (mask & 0x20) p[i - W - 1] = c;
    if (mask & 0x40) p[i - W] = c;
    if (mask & 0x80) p[i - W + 1] = c;
  }
}

const mapCache = new Map<number, Int32Array>();

/**
 * Which source pixel (0-based, relative to the source rectangle) each of `d` destination pixels takes when `s`
 * source pixels are scaled to `d`: DirectDraw's software scaling as measured on the original.
 */
export function stretchMap(s: number, d: number, horizontal: boolean): Int32Array {
  const id = (s * 4096 + d) * 2 + (horizontal ? 1 : 0);
  let m = mapCache.get(id);
  if (m) return m;
  let c: number;
  if (s === d) c = 0;
  else if (s < d) c = horizontal ? (s - 1) >> 1 : s >> 1;
  else c = Math.floor(((2 * Math.floor(Math.floor(s / d) / 2) + 1) * d) / 2);
  m = new Int32Array(d);
  for (let i = 0; i < d; i++) m[i] = Math.floor((i * s + c) / d);
  if (mapCache.size > 4096) mapCache.clear();
  mapCache.set(id, m);
  return m;
}
