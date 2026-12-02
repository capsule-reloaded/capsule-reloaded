// CDieselStars (spec: app section 12, spec: game section 15): a star field drawn as single pixels
// straight into a surface. The game uses it twice, both times as a depth field (mode 0): behind the final
// scene (5000 white stars over the whole screen) and inside a paused playing field (2000 coloured stars).
// The original's two other modes (stars scrolling sideways or downwards) are never selected by the game and
// are not here.
//
// A star has a position (x, y) around the vanishing point and a depth z from 1 (near, bright) to 255 (far,
// dark). Each frame every visible star is drawn at (x, y) * 128 / z from the vanishing point and its depth
// changes by speed * time; a star that leaves the area or the depth range is placed anew at random.

import { between, Track } from '../../engine/between.ts';
import { ftol, idiv, type Rect } from '../../engine/num.ts';
import type { Surface } from '../../engine/surface.ts';
import type { CapsuleApp } from '../app.ts';

export class DieselStars {
  app: CapsuleApp | null = null;
  /** x, y, z of each star (float32) and its pixel value; null until `init` */
  private x: Float32Array | null = null;
  private y: Float32Array = new Float32Array(0);
  private z: Float32Array = new Float32Array(0);
  private colour: Uint32Array = new Uint32Array(0);
  count = 0;
  /** change of z per second (float32); negative: the stars come nearer */
  speed = 100.0;
  /** the frame time `draw` moves the stars by (float32) */
  delta = 0;
  /** size of the area */
  width = 0;
  height = 0;
  /** the vanishing point, in surface coordinates */
  centreX = 0;
  centreY = 0;
  /** non-zero: a random colour at every shading of a star, instead of white */
  randomColours = 0;
  /** the area; nothing is drawn on its edges or outside */
  left = 0;
  top = 0;
  right = 9999;
  bottom = 9999;
  /** 0 = depth field (the only mode the game uses) */
  mode = 0;
  /** where each star was drawn, for pictures between two frames (src/engine/between.ts) */
  private readonly track = new Track();

  /** Reset: no stars, default values. */
  reset(): void {
    this.x = null;
    this.y = new Float32Array(0);
    this.z = new Float32Array(0);
    this.colour = new Uint32Array(0);
    this.count = 0;
    this.centreX = 0;
    this.centreY = 0;
    this.randomColours = 0;
    this.left = 0;
    this.top = 0;
    this.right = 9999;
    this.bottom = 9999;
    this.mode = 0;
    this.setSpeed(100.0);
  }

  /** SetSpeed. (The original also fills a table of speeds per depth, which only its other modes read.) */
  setSpeed(s: number): void {
    this.speed = Math.fround(s);
  }

  /** SetDelta: the frame time of the next `draw`. */
  setDelta(dt: number): void {
    this.delta = Math.fround(dt);
  }

  /** SetCentre */
  setCentre(x: number, y: number): void {
    this.centreX = x;
    this.centreY = y;
  }

  /** GetCentre: [x, y] */
  getCentre(): [number, number] {
    return [this.centreX, this.centreY];
  }

  /** SetCount */
  setCount(n: number): number {
    if (n !== this.count) {
      this.count = n;
      return this.allocStars();
    }
    return 1;
  }

  /**
   * Init: `count` stars at random places in `rect` of `surface` (null = the whole surface), the
   * vanishing point in its middle. Draws three random numbers per star, six with random colours.
   * Returns 1, or 2 when there is nothing to draw on.
   */
  init(app: CapsuleApp, mode: number, count: number, speed: number, randomColours: number, rect: Rect | null, surface: Surface | null): number {
    if (!surface || count === 0 || surface.width < 1 || surface.height < 1) return 2;
    this.reset();
    this.app = app;
    this.mode = mode;
    if (!rect) {
      this.left = 0;
      this.top = 0;
      this.right = surface.width;
      this.bottom = surface.height;
    } else {
      this.left = rect.left;
      this.top = rect.top;
      this.right = rect.right;
      this.bottom = rect.bottom;
    }
    this.width = this.right - this.left;
    this.height = this.bottom - this.top;
    this.centreX = (this.width >> 1) + this.left;
    this.centreY = (this.height >> 1) + this.top;
    this.randomColours = randomColours;
    this.setSpeed(speed);
    this.setCount(count);
    return 1;
  }

  /** AllocStars: every star at a random place and depth. */
  allocStars(): number {
    const rng = this.app!.rng;
    const n = this.count;
    const x = new Float32Array(n);
    this.x = x;
    this.y = new Float32Array(n);
    this.z = new Float32Array(n);
    this.colour = new Uint32Array(n);
    if (this.mode !== 0) return 1;
    for (let i = 0; i < n; i++) {
      x[i] = rng.int(0, this.width) - (this.width >> 1);
      this.y[i] = rng.int(0, this.height) - (this.height >> 1);
      this.z[i] = rng.int(1, 255);
      this.shade(i);
    }
    return 1;
  }

  /**
   * Shade: the pixel value of star `i` from its depth: white (or, with random colours, three random
   * numbers) halved once per 64 units of depth. The first number drawn ends up as blue, the third as red.
   */
  private shade(i: number): void {
    let r = 255;
    let g = 255;
    let b = 255;
    if (this.randomColours !== 0) {
      const rng = this.app!.rng;
      r = rng.int(0, 255);
      g = rng.int(0, 255);
      b = rng.int(0, 255);
    }
    const zi = ftol(this.z[i]);
    const shift = (this.mode !== 0 ? zi >> 7 : zi >> 6) & 31;
    r >>= shift;
    g >>= shift;
    b >>= shift;
    this.colour[i] = ((((b << 8) | g) << 8) | r) >>> 0;
  }

  /**
   * Draw: draws the stars on `surface` and moves them by `delta` in the same pass. The caller clears
   * the area first. Stars that have to be placed anew draw random numbers (two, or three while the speed is
   * not negative), and so does every visible star when random colours are on (three).
   */
  draw(surface: Surface): void {
    const x = this.x;
    if (!x || !surface.exists || this.mode !== 0) return;
    if (between.drawing) return this.drawBetween(surface);
    const y = this.y;
    const z = this.z;
    const rng = this.app!.rng;
    const pixels = surface.pixels;
    const pitch = surface.width;
    const track = this.track;
    track.begin(this.count);
    for (let i = 0; i < this.count; i++) {
      const zi = ftol(z[i]);
      if ((zi - 1) >>> 0 > 254) {
        // outside the depth range: a new place; the star is not drawn in this frame
        x[i] = rng.int(0, this.width) - (this.width >> 1);
        y[i] = rng.int(0, this.height) - (this.height >> 1);
        if (this.speed < 0.0) z[i] = 255.0;
        else z[i] = rng.float(1.0, 255.0);
      } else {
        const sx = idiv(ftol(x[i]) << 7, zi) + this.centreX;
        const sy = idiv(ftol(y[i]) << 7, zi) + this.centreY;
        if (sx > this.left && sx < this.right && sy > this.top && sy < this.bottom) {
          this.shade(i);
          pixels[pitch * sy + sx] = this.colour[i];
          track.note(i, sx, sy);
          z[i] = this.delta * this.speed + z[i];
        } else {
          // outside the area: a new place in the next frame
          z[i] = 256.0;
        }
      }
    }
  }

  /**
   * A picture between two frames of the game (src/engine/between.ts): the stars the last frame drew, each between
   * where it was then and in the frame before, in the colour it was drawn in. Nothing moves, no random number.
   */
  private drawBetween(surface: Surface): void {
    const pixels = surface.pixels;
    const pitch = surface.width;
    for (let i = 0; i < this.count; i++) {
      const at = this.track.at(i);
      if (!at) continue;
      // a star's places are whole pixels (worked out from its depth): the nearest one between them
      const sx = Math.round(at[0]);
      const sy = Math.round(at[1]);
      if (sx > this.left && sx < this.right && sy > this.top && sy < this.bottom) pixels[pitch * sy + sx] = this.colour[i];
    }
  }
}
