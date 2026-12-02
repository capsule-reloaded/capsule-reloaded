// Pictures between two frames of the game, and the falling capsule at its exact place.
//
// The game runs sixty frames a second on every screen, each advancing by exactly 1/60 s, as the original did on a
// 60 Hz screen: it then behaves the same everywhere (speeds, timings, random numbers, frame for frame). A screen
// that refreshes faster (the laptop's 165 Hz) gets, between two frames, pictures of the moving things in between:
// every draw of a moving thing (a sprite, the falling capsule, a particle, a star, a panel that opens) notes where
// it is in the frame being drawn, and a picture between two frames draws it at the matching point between its
// places in the last two frames. Such a picture is drawn by the same drawing code, with `drawing` set; it changes
// nothing of the game's state (src/game/app.ts `pictureBetween`).
//
// The places noted are the exact ones (the game keeps them as fractions of a pixel), and the point between them is
// truncated to a whole pixel as the original truncates a place when it draws: a picture shows what the original
// would show at that moment on a screen that fast. (Until 25 November 2026 the whole pixels of the two frames were
// mixed: a capsule falling 1.33 pixels a frame, 1, 1 then 2 pixels in the frames, went down unevenly.)
//
// The game's pictures have whole pixels; a pixel of the game is three or four of the laptop's. So that the falling
// capsule moves evenly all the same, the page can show it apart from the picture, at its exact place, to a fraction
// of a pixel of the game (`lifting`, a Lift per falling capsule): the picture then holds what is under the capsule,
// and the screen puts the capsule over it (src/platform/display.ts). The frames themselves are not changed.

import type { Rect } from './num.ts';
import { Surface } from './surface.ts';

/** A place noted for a moving thing in one frame. `gen` tells apart two things that use one key in turn. */
interface Place {
  x: number;
  y: number;
  gen: number;
}

/** Farther than this between two frames (pixels): a jump, drawn where it lands, not slid. */
const JUMP = 64;

/** Closer than this to one of the two frames, a picture is that frame (float error of the screen's clock). */
const END = 1e-6;

/** A pixel of a lifted thing's patch where the thing is not (its own pixels are 0x00RRGGBB). */
export const CLEAR = 0xff000000;

/** The point `a` of the way from `p` to `x` (0: `p`, 1: `x`). */
function mix(p: number, x: number, a: number): number {
  return a >= 1 - END ? x : a <= END ? p : p + (x - p) * a;
}

/**
 * A moving thing shown apart from the picture, at its exact place (`lifting`). Places are pixels of the game's
 * picture (800 x 600).
 */
export interface Lift {
  /** where the patch's top-left corner goes: the thing's exact place, fractions of a pixel included */
  x: number;
  y: number;
  /** the patch: the thing's own pixels (0x00RRGGBB), CLEAR around them (a border of one at least) */
  w: number;
  h: number;
  pixels: Uint32Array;
  /** the patch shows inside this rectangle only (where the game clips the thing's drawing) */
  clip: Rect;
  /** the part of the picture the thing covers where the picture has it drawn */
  region: Rect;
  /** that part of the picture as drawn, row by row */
  drawn: Uint32Array;
  /** that part of the picture as it is without the thing */
  under: Uint32Array;
  /** where the patch's top-left corner is in the picture (whole pixels: where the thing is drawn) */
  drawnX: number;
  drawnY: number;
}

/** Copy of the pixels of `surface` in `r`, row by row. */
function copyRect(surface: Surface, r: Rect): Uint32Array {
  const w = r.right - r.left;
  const out = new Uint32Array(w * (r.bottom - r.top));
  for (let y = r.top, i = 0; y < r.bottom; y++, i += w) out.set(surface.pixels.subarray(y * surface.width + r.left, y * surface.width + r.right), i);
  return out;
}

/** The pixels of `surface` in `r` are `pixels`. */
function sameRect(surface: Surface, r: Rect, pixels: Uint32Array): boolean {
  const w = r.right - r.left;
  for (let y = r.top, i = 0; y < r.bottom; y++) {
    for (let k = y * surface.width + r.left, end = k + w; k < end; k++, i++) if (surface.pixels[k] !== pixels[i]) return false;
  }
  return true;
}

export class Between {
  /** true while a picture between two frames is drawn; false while a frame of the game is drawn (places are noted) */
  drawing = false;
  /** how far between the last two frames: 0 the one before, 1 the last */
  alpha = 1;
  /** frames drawn so far */
  frame = 0;
  /**
   * The falling capsule's sideways slide at an even speed in the pictures between frames and where it is lifted
   * (src/game/play/capsule.ts drawCapsule); off, those pictures are exactly the frames' positions (tests).
   */
  evenSlides = true;
  /** the screen shows the falling capsule apart, at its exact place: each picture drawn notes its Lifts */
  lifting = false;
  /** the Lifts of the picture drawn last (frame or picture between two frames) */
  readonly lifts: Lift[] = [];
  /** Lifts drawn into a playing field's picture, not placed on the screen yet */
  private readonly pending: Lift[] = [];
  /** where a lifted thing is drawn on its own (copied into its Lift) */
  private readonly patch = new Surface();
  private before = new Map<object, Place>();
  private now = new Map<object, Place>();

  /** A frame of the game is about to be drawn: what was noted becomes the frame before. */
  nextFrame(): void {
    const t = this.before;
    this.before = this.now;
    this.now = t;
    this.now.clear();
    this.frame++;
  }

  /**
   * Where to draw `key`, which the frame being drawn puts at (x, y), exact places (fractions of a pixel). In a
   * frame of the game: (x, y), noted. In a picture between two frames: between its place in the frame before and
   * (x, y), when it was there with the same `gen` and did not jump more than `jump` pixels; otherwise (x, y). The
   * caller makes whole pixels of it as it does of (x, y).
   */
  at(key: object, x: number, y: number, gen = 0, jump = JUMP): [number, number] {
    if (!this.drawing) {
      this.now.set(key, { x, y, gen });
      return [x, y];
    }
    const p = this.before.get(key);
    if (!p || p.gen !== gen || Math.abs(x - p.x) > jump || Math.abs(y - p.y) > jump) return [x, y];
    const a = this.alpha;
    return [mix(p.x, x, a), mix(p.y, y, a)];
  }

  // ------------------------------------------------------------------------------------------ lifting

  /** A picture (a frame, or a picture between two frames) is about to be drawn. */
  startPicture(): void {
    this.lifts.length = 0;
    this.pending.length = 0;
  }

  /**
   * `lifting`: a moving thing is about to be drawn into `surface` (a playing field's picture) within `area`, at
   * whole pixels (dx, dy) of its exact place (x, y). Notes what `surface` has there without it. Draw it, then
   * call `endLift`.
   */
  startLift(surface: Surface, area: Rect, x: number, y: number, dx: number, dy: number): LiftStart | null {
    const c = surface.clip;
    const region = { left: Math.max(area.left, c.left), top: Math.max(area.top, c.top), right: Math.min(area.right, c.right), bottom: Math.min(area.bottom, c.bottom) };
    if (region.left >= region.right || region.top >= region.bottom) return null;
    return { area: { ...area }, region, under: copyRect(surface, region), clip: { ...c }, fx: x - dx, fy: y - dy };
  }

  /**
   * `lifting`: the thing is drawn into the field's picture; `draw` draws it again into its patch, the area's
   * top-left corner at (1, 1) of the patch.
   */
  endLift(surface: Surface, s: LiftStart, draw: (patch: Surface) => void): void {
    const w = s.area.right - s.area.left + 2;
    const h = s.area.bottom - s.area.top + 2;
    const patch = this.patch;
    if (patch.width !== w || patch.height !== h) patch.create(w, h);
    patch.pixels.fill(CLEAR);
    draw(patch);
    this.pending.push({
      x: s.area.left - 1 + s.fx,
      y: s.area.top - 1 + s.fy,
      w,
      h,
      pixels: patch.pixels.slice(),
      clip: s.clip,
      region: s.region,
      drawn: copyRect(surface, s.region),
      under: s.under,
      drawnX: s.area.left - 1,
      drawnY: s.area.top - 1,
    });
  }

  /** The field's picture went to (dx, dy) of the screen's picture: its Lifts follow it. `false`: they are dropped. */
  placeLifts(dx: number, dy: number, placed = true): void {
    if (placed) {
      for (const l of this.pending) {
        l.x += dx;
        l.y += dy;
        l.drawnX += dx;
        l.drawnY += dy;
        for (const r of [l.clip, l.region]) {
          r.left += dx;
          r.right += dx;
          r.top += dy;
          r.bottom += dy;
        }
        this.lifts.push(l);
      }
    }
    this.pending.length = 0;
  }

  /** The picture is drawn: the Lifts whose region something else was drawn over afterwards are dropped. */
  endPicture(picture: Surface): void {
    let n = 0;
    for (const l of this.lifts) if (sameRect(picture, l.region, l.drawn)) this.lifts[n++] = l;
    this.lifts.length = n;
    this.pending.length = 0;
  }
}

/** What `startLift` notes. */
export interface LiftStart {
  area: Rect;
  region: Rect;
  under: Uint32Array;
  clip: Rect;
  /** exact place minus the whole pixels it is drawn at */
  fx: number;
  fy: number;
}

/** The pictures of the application that draws now (each application makes its own the current one). */
export let between = new Between();

export function useBetween(b: Between): void {
  between = b;
}

/**
 * Places of numbered things (the particles, the stars), for the frames in which they are drawn: the frame being
 * drawn and the one before, in arrays. NaN: not drawn.
 */
export class Track {
  private framesBefore = -2;
  private frameNow = -1;
  private bx = new Float64Array(0);
  private by = new Float64Array(0);
  private bg = new Float64Array(0);
  private nx = new Float64Array(0);
  private ny = new Float64Array(0);
  private ng = new Float64Array(0);

  /** Before noting the `count` things of a frame of the game: a new frame keeps the last one as the one before. */
  begin(count: number): void {
    const f = between.frame;
    if (f === this.frameNow && this.nx.length === count) return;
    if (f !== this.frameNow) {
      [this.bx, this.nx] = [this.nx, this.bx];
      [this.by, this.ny] = [this.ny, this.by];
      [this.bg, this.ng] = [this.ng, this.bg];
      this.framesBefore = this.frameNow;
      this.frameNow = f;
    }
    if (this.nx.length !== count) {
      this.nx = new Float64Array(count);
      this.ny = new Float64Array(count);
      this.ng = new Float64Array(count);
    }
    this.nx.fill(NaN);
  }

  note(i: number, x: number, y: number, gen = 0): void {
    this.nx[i] = x;
    this.ny[i] = y;
    this.ng[i] = gen;
  }

  /**
   * In a picture between two frames: where thing `i` is (exact places, as noted), or null when the last frame did
   * not draw it.
   */
  at(i: number): [number, number] | null {
    const x = this.nx[i];
    if (Number.isNaN(x)) return null;
    const y = this.ny[i];
    if (this.framesBefore !== this.frameNow - 1 || i >= this.bx.length) return [x, y];
    const px = this.bx[i];
    const py = this.by[i];
    if (Number.isNaN(px) || this.bg[i] !== this.ng[i] || Math.abs(x - px) > JUMP || Math.abs(y - py) > JUMP) return [x, y];
    const a = between.alpha;
    return [mix(px, x, a), mix(py, y, a)];
  }
}
