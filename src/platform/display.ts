// Puts the game's 800 x 600 picture on the screen: scaled to fit, 4:3, centred on black. (The modern pages' games of
// 3 and 4 players have a 1440 x 810 picture: the display follows the size of the picture it is given.)
//
// The original ran full screen at 800 x 600 and left the enlargement to the monitor. Here the picture is
// enlarged with sharp edges: each game pixel covers a whole number of screen pixels where the size allows it,
// and where it does not, only the one-pixel seams between game pixels are blended, so the picture is neither
// blurred nor uneven. The pixels themselves are exactly the game's (the game draws them in software).
//
// The falling capsule can be put over the picture apart, at its exact place, to a fraction of a game pixel (a
// Lift, src/engine/between.ts): enlarged the same way, its edges then fall between the screen's pixels as they
// may, so that it moves by the screen's pixels and not by the game's (three or four of the laptop's at a time).

import { CLEAR, type Lift } from '../engine/between.ts';
import type { Surface } from '../engine/surface.ts';

export interface Viewport {
  /** position and size of the picture, CSS pixels */
  x: number;
  y: number;
  w: number;
  h: number;
  /** CSS pixels per game pixel */
  scale: number;
}

/**
 * A small picture shown over the game's, in game pixels (the mouse cursor of `mouseMenus`, src/platform/mouse.ts):
 * it goes through the same enlargement as the game's own pixels, so it is as sharp and as large as they are. The
 * game's picture itself is not touched.
 */
export interface Overlay {
  /** where its top-left corner goes, in pixels of the game's picture (it may reach past the picture's edges) */
  x: number;
  y: number;
  w: number;
  h: number;
  /** 0x00RRGGBB per pixel, row by row, as the game's pictures */
  pixels: Uint32Array;
  /** per pixel: 1 where it covers the game's picture, 0 where the game's picture shows through */
  mask: Uint8Array;
}

const VERT = `#version 300 es
in vec2 p;
out vec2 uv;
void main() {
  uv = vec2(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

/** Lifts shown at once at most (one falling capsule per player), and the size of the texture of each one's patch. */
const LIFTS = 4;
const PATCH = 128;

// The texture holds the game's bytes as they are in memory (blue, green, red, unused), read with bilinear
// filtering at a coordinate snapped towards texel centres: sharp inside a game pixel, blended across a seam. A
// lift's patch is read the same way at its own place (its alpha 0 around the thing) and laid over the picture.
// (`lifting` false: the same without the lifts, for a graphics card that cannot compile them.)
function frag(lifting: boolean): string {
  const lift = (code: string) => (lifting ? code : '');
  return `#version 300 es
precision highp float;
uniform sampler2D tex;
uniform vec2 size;   // game picture, pixels
uniform vec2 zoom;   // screen pixels per game pixel
${lift(`uniform sampler2D lift0;
uniform sampler2D lift1;
uniform sampler2D lift2;
uniform sampler2D lift3;
uniform int lifts;   // lifts shown
uniform vec4 at0;    // lift 0: the patch's top-left corner (game pixels, exact) and its size (texels)
uniform vec4 clip0;  // lift 0: left, top, right, bottom of where it may show (game pixels)
uniform vec4 at1;
uniform vec4 clip1;
uniform vec4 at2;
uniform vec4 clip2;
uniform vec4 at3;
uniform vec4 clip3;`)}
in vec2 uv;
out vec4 color;
// the texel coordinate to read at for point t (texels): 0.5 (the texel's centre) inside a game pixel; moves to 0
// or 1 over the last half screen pixel before a seam
vec2 sharp(vec2 t) {
  vec2 i = floor(t);
  vec2 f = t - i;
  return i + clamp(f * zoom, 0.0, 0.5) + clamp((f - 1.0) * zoom + 0.5, 0.0, 0.5);
}
${lift(`vec3 over(vec3 c, sampler2D layer, vec4 at, vec4 clip, vec2 g) {
  if (g.x < clip.x || g.y < clip.y || g.x >= clip.z || g.y >= clip.w) return c;
  vec2 t = g - at.xy;
  if (t.x < 0.0 || t.y < 0.0 || t.x >= at.z || t.y >= at.w) return c;
  vec4 p = texture(layer, sharp(t) / ${PATCH}.0);
  return p.bgr + (1.0 - p.a) * c;
}`)}
void main() {
  vec2 g = uv * size;
  vec3 c = texture(tex, sharp(g) / size).bgr;
${lift(`  if (lifts > 0) c = over(c, lift0, at0, clip0, g);
  if (lifts > 1) c = over(c, lift1, at1, clip1, g);
  if (lifts > 2) c = over(c, lift2, at2, clip2, g);
  if (lifts > 3) c = over(c, lift3, at3, clip3, g);`)}
  color = vec4(c, 1.0);
}`;
}

/** The screen's pixels per game pixel from which the falling capsule is shown apart (below, its edges would blur). */
const LIFT_ZOOM = 1.5;

/** Row `y` of two pictures `w` pixels wide is the same. */
function sameRow(a: Uint32Array, b: Uint32Array, y: number, w: number): boolean {
  for (let i = y * w, end = i + w; i < end; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** The part `r` of `frame` holds `pixels` (row by row). */
function sameRegion(frame: Surface, r: { left: number; top: number; right: number; bottom: number }, pixels: Uint32Array): boolean {
  const w = r.right - r.left;
  if (r.left < 0 || r.top < 0 || r.right > frame.width || r.bottom > frame.height || pixels.length !== w * (r.bottom - r.top)) return false;
  for (let y = r.top, i = 0; y < r.bottom; y++) {
    for (let k = y * frame.width + r.left, end = k + w; k < end; k++, i++) if (frame.pixels[k] !== pixels[i]) return false;
  }
  return true;
}

/** `pixels` (row by row) into the part `r` of `frame`. */
function putRegion(frame: Surface, r: { left: number; top: number; right: number; bottom: number }, pixels: Uint32Array): void {
  const w = r.right - r.left;
  for (let y = r.top, i = 0; y < r.bottom; y++, i += w) frame.pixels.set(pixels.subarray(i, i + w), y * frame.width + r.left);
}

export class Display {
  readonly canvas: HTMLCanvasElement;
  viewport: Viewport = { x: 0, y: 0, w: 800, h: 600, scale: 1 };
  private gl: WebGL2RenderingContext | null = null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private image: ImageData | null = null;
  private zoomLoc: WebGLUniformLocation | null = null;
  private tex: WebGLTexture | null = null;
  /** the lifts' patches (texture units 1 and 2), their uniforms */
  private liftTex: WebGLTexture[] = [];
  private liftsLoc: WebGLUniformLocation | null = null;
  private atLoc: (WebGLUniformLocation | null)[] = [];
  private clipLoc: (WebGLUniformLocation | null)[] = [];
  /** a patch's pixels as they go to its texture (0xAARRGGBB in memory order: blue, green, red, alpha) */
  private readonly patchPixels = new Uint32Array(PATCH * PATCH);
  /** lifts shown by the last picture drawn (the canvas is drawn again when they change) */
  private shownLifts = '';
  /** screen pixels per game pixel (vertically) */
  private zoom = 1;
  /** the graphics card took the shader with the lifts */
  private liftOk = true;
  /** the size of the game's picture (it changes for 3 and 4 players on the modern pages) */
  private gw: number;
  private gh: number;
  private sizeLoc: WebGLUniformLocation | null = null;
  /** whole multiples only (the picture may then be smaller than the window) */
  integerScale = false;

  constructor(canvas: HTMLCanvasElement, width: number, height: number) {
    this.canvas = canvas;
    this.gw = width;
    this.gh = height;
    // Not `desynchronized`: that low-latency path may put a picture on the screen in the middle of a refresh, the
    // top of the screen showing one frame and the bottom the next (tearing: a moving capsule looks split or
    // doubled). Through the browser's compositor every picture is shown whole, on a refresh, as the original's
    // Flip showed it.
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (gl) {
      this.gl = gl;
      this.initGl(gl);
    } else {
      this.ctx2d = canvas.getContext('2d', { alpha: false });
      this.image = new ImageData(width, height);
    }
    this.layout();
  }

  private initGl(gl: WebGL2RenderingContext): void {
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const program = (lifting: boolean): WebGLProgram => {
      const prog = gl.createProgram()!;
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, frag(lifting)));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'program');
      return prog;
    };
    let prog: WebGLProgram;
    try {
      prog = program(true);
    } catch {
      // a graphics card that cannot take the lifts: the picture alone, the falling capsule in it
      prog = program(false);
      this.liftOk = false;
    }
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const texture = (unit: number, w: number, h: number): WebGLTexture => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      return t;
    };
    for (let i = 0; i < LIFTS; i++) {
      this.liftTex.push(texture(1 + i, PATCH, PATCH));
      gl.uniform1i(gl.getUniformLocation(prog, `lift${i}`), 1 + i);
      this.atLoc.push(gl.getUniformLocation(prog, `at${i}`));
      this.clipLoc.push(gl.getUniformLocation(prog, `clip${i}`));
    }
    // the game's picture last, on unit 0: the one its uploads go to
    this.tex = texture(0, this.gw, this.gh);
    gl.uniform1i(gl.getUniformLocation(prog, 'tex'), 0);
    this.sizeLoc = gl.getUniformLocation(prog, 'size');
    gl.uniform2f(this.sizeLoc, this.gw, this.gh);
    this.zoomLoc = gl.getUniformLocation(prog, 'zoom');
    this.liftsLoc = gl.getUniformLocation(prog, 'lifts');
    gl.uniform1i(this.liftsLoc, 0);
  }

  /** The size of the game's picture shown now. */
  get width(): number {
    return this.gw;
  }

  get height(): number {
    return this.gh;
  }

  /**
   * A picture of another size from now on (the modern pages: 1440 x 810 for 3 and 4 players, back to 800 x 600):
   * the texture, the layout and the next picture whole. `present` calls it when a frame's size differs.
   */
  resize(width: number, height: number): void {
    if (width === this.gw && height === this.gh) return;
    this.gw = width;
    this.gh = height;
    const gl = this.gl;
    if (gl) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.uniform2f(this.sizeLoc, width, height);
    } else this.image = new ImageData(width, height);
    this.shown = null;
    this.overlayRows = null;
    this.shownLifts = '';
    this.redraw = true;
    this.layout();
  }

  /** The falling capsule can be shown apart at its exact place: WebGL, and big enough game pixels. */
  canLift(): boolean {
    return this.gl !== null && this.liftOk && this.zoom >= LIFT_ZOOM;
  }

  /** Fit the picture into the window (call when the window changes). */
  layout(): void {
    const vv = window.visualViewport;
    const cw = vv ? vv.width : window.innerWidth;
    const ch = vv ? vv.height : window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    let scale = Math.min(cw / this.gw, ch / this.gh);
    if (this.integerScale) {
      const whole = Math.floor(scale * dpr);
      if (whole >= 1) scale = whole / dpr;
    }
    const w = Math.round(this.gw * scale * dpr) / dpr;
    const h = Math.round(this.gh * scale * dpr) / dpr;
    this.viewport = { x: (cw - w) / 2, y: (ch - h) / 2, w, h, scale };
    const s = this.canvas.style;
    s.left = `${this.viewport.x}px`;
    s.top = `${this.viewport.y}px`;
    s.width = `${w}px`;
    s.height = `${h}px`;
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    if (this.gl) {
      if (this.canvas.width !== pw || this.canvas.height !== ph) {
        this.canvas.width = pw;
        this.canvas.height = ph;
        this.redraw = true;
      }
      this.gl.viewport(0, 0, pw, ph);
      this.gl.uniform2f(this.zoomLoc, pw / this.gw, ph / this.gh);
      this.zoom = ph / this.gh;
    } else if (this.canvas.width !== this.gw) {
      // no WebGL: the browser scales the canvas
      this.canvas.width = this.gw;
      this.canvas.height = this.gh;
      s.imageRendering = 'pixelated';
    }
  }

  /** the game's pixels the texture holds (the overlay aside), to send only rows that changed; null before the first */
  private shown: Uint32Array | null = null;
  /** the rows the overlay covered in the texture, [first, end) */
  private overlayRows: [number, number] | null = null;
  /** the canvas must be drawn again even if the picture is the same (its size changed) */
  private redraw = true;

  /**
   * Show a frame, with `overlay` over it when there is one, and the `lifts` (src/engine/between.ts) at their exact
   * places: the frame holds what is under each, and each is laid over it. Only the rows that differ from what the
   * screen shows go to the graphics card, and nothing when the picture is the same: at 165 pictures a second a
   * whole picture each time (1.9 MB) is a load the moving capsule does not need.
   */
  present(frame: Surface, overlay: Overlay | null = null, lifts: readonly Lift[] | null = null): void {
    // the modern pages: a picture of another size (never on the classic pages, whose pictures are all 800 x 600)
    if (frame.width !== this.gw || frame.height !== this.gh) this.resize(frame.width, frame.height);
    const gl = this.gl;
    if (gl) {
      const px = frame.pixels;
      const W = this.gw;
      const H = this.gh;
      // the lifts that belong to this frame (each one's part of the frame is as it was drawn) and leave the mouse's
      // cursor uncovered; the frame holds what is under them while it goes to the graphics card
      const shownLifts: Lift[] = [];
      if (lifts && this.canLift()) {
        for (const l of lifts) {
          if (shownLifts.length === LIFTS || l.w > PATCH || l.h > PATCH || !sameRegion(frame, l.region, l.drawn)) continue;
          if (overlay && overlay.x < l.x + l.w && l.x < overlay.x + overlay.w && overlay.y < l.y + l.h && l.y < overlay.y + overlay.h) continue;
          shownLifts.push(l);
        }
      }
      for (const l of shownLifts) putRegion(frame, l.region, l.under);
      let shown = this.shown;
      let top = 0;
      let bottom = H;
      if (shown) {
        while (top < H && sameRow(px, shown, top, W)) top++;
        while (bottom > top && sameRow(px, shown, bottom - 1, W)) bottom--;
      } else shown = this.shown = new Uint32Array(px.length);
      // the rows under last time's overlay get the game's pixels back
      const old = this.overlayRows;
      if (old) {
        if (top >= bottom) [top, bottom] = old;
        else [top, bottom] = [Math.min(top, old[0]), Math.max(bottom, old[1])];
      }
      const patch = overlay ? this.overlaid(frame, overlay) : null;
      const liftKey = shownLifts.map((l) => `${l.x},${l.y},${l.w},${l.h},${l.pixels.length}`).join(';');
      const liftsChanged = liftKey !== this.shownLifts || shownLifts.length > 0;
      if (top >= bottom && !patch && !this.redraw && !liftsChanged) {
        for (const l of shownLifts) putRegion(frame, l.region, l.drawn);
        return; // the screen keeps the picture it shows
      }
      if (top < bottom) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, top, W, bottom - top, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(px.buffer, px.byteOffset + top * W * 4, (bottom - top) * W * 4));
        shown.set(px.subarray(top * W, bottom * W), top * W);
      }
      // the overlay's pixels over the game's
      if (patch) gl.texSubImage2D(gl.TEXTURE_2D, 0, patch.x, patch.y, patch.w, patch.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(patch.pixels.buffer, 0, patch.w * patch.h * 4));
      this.overlayRows = patch ? [patch.y, patch.y + patch.h] : null;
      // the frame as it was drawn again
      for (const l of shownLifts) putRegion(frame, l.region, l.drawn);
      // each lift's patch to its texture, its place to the shader
      shownLifts.forEach((l, i) => {
        const out = this.patchPixels;
        out.fill(0);
        for (let y = 0; y < l.h; y++) {
          for (let x = 0; x < l.w; x++) {
            const v = l.pixels[y * l.w + x];
            if (v !== CLEAR) out[y * PATCH + x] = (0xff000000 | v) >>> 0;
          }
        }
        gl.activeTexture(gl.TEXTURE1 + i);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PATCH, PATCH, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(out.buffer));
        gl.uniform4f(this.atLoc[i], l.x, l.y, l.w, l.h);
        gl.uniform4f(this.clipLoc[i], l.clip.left, l.clip.top, l.clip.right, l.clip.bottom);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(this.liftsLoc, shownLifts.length);
      this.shownLifts = liftKey;
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      this.redraw = false;
    } else if (this.ctx2d && this.image) {
      const d = this.image.data;
      const p = frame.pixels;
      for (let i = 0, j = 0; i < p.length; i++, j += 4) {
        const v = p[i];
        d[j] = (v >>> 16) & 0xff;
        d[j + 1] = (v >>> 8) & 0xff;
        d[j + 2] = v & 0xff;
        d[j + 3] = 255;
      }
      const patch = overlay ? this.overlaid(frame, overlay) : null;
      if (patch) {
        for (let y = 0; y < patch.h; y++) {
          for (let x = 0; x < patch.w; x++) {
            const v = patch.pixels[y * patch.w + x];
            const j = ((patch.y + y) * this.gw + patch.x + x) * 4;
            d[j] = (v >>> 16) & 0xff;
            d[j + 1] = (v >>> 8) & 0xff;
            d[j + 2] = v & 0xff;
          }
        }
      }
      this.ctx2d.putImageData(this.image, 0, 0);
    }
  }

  private patch = new Uint32Array(0);

  /** The part of the picture that `o` covers (clipped to the picture), with `o` drawn over the frame's pixels; null if none. */
  private overlaid(frame: Surface, o: Overlay): { x: number; y: number; w: number; h: number; pixels: Uint32Array } | null {
    const x0 = Math.max(0, o.x);
    const y0 = Math.max(0, o.y);
    const w = Math.min(this.gw, o.x + o.w) - x0;
    const h = Math.min(this.gh, o.y + o.h) - y0;
    if (w <= 0 || h <= 0) return null;
    if (this.patch.length < w * h) this.patch = new Uint32Array(o.w * o.h);
    const out = this.patch;
    const src = frame.pixels;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const k = (y0 + y - o.y) * o.w + (x0 + x - o.x);
        out[y * w + x] = o.mask[k] ? o.pixels[k] : src[(y0 + y) * this.gw + x0 + x];
      }
    }
    return { x: x0, y: y0, w, h, pixels: out };
  }
}
