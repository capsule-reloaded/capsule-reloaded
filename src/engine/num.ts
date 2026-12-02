// Number helpers that mirror how the original (x87 code compiled by Visual C++ 2005) computes.
//
// The original keeps intermediate results at double precision (control word 0x027F, measured:
// spec: system-behaviour) and rounds to single precision only when it stores into a float field.
// JavaScript numbers are doubles, so the same result comes from computing an expression normally and
// wrapping it in f32() exactly where the original stores a float32. The specifications (spec) write
// f32(...) at each such store.

/** Round to float32, as a store into a `float` field does. */
export const f32 = Math.fround;

/** Float to integer as `__ftol2` / an inline cast does: truncation toward zero. */
export function ftol(v: number): number {
  return Math.trunc(v) | 0;
}

/** `fistp` with the default rounding mode: round to nearest, ties to even. */
export function fistp(v: number): number {
  const f = Math.floor(v);
  const d = v - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}

/** Signed 32-bit integer division truncating toward zero (C `/` on ints). */
export function idiv(a: number, b: number): number {
  return Math.trunc(a / b) | 0;
}

/** The engine's "centre this" coordinate (0xEFFFFFFF as int32). */
export const CENTER = -268435457;

/** `cosf` / `sinf` of the engine: C runtime cos / sin of a float32, rounded to float32. */
export function cosf(a: number): number {
  return f32(Math.cos(f32(a)));
}

export function sinf(a: number): number {
  return f32(Math.sin(f32(a)));
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function rect(left: number, top: number, right: number, bottom: number): Rect {
  return { left, top, right, bottom };
}

/** A 2D vector of float32 components (the engine's Vec2). */
export class Vec2 {
  x: number;
  y: number;

  constructor(x = 0, y = 0) {
    this.x = f32(x);
    this.y = f32(y);
  }

  set(x: number, y: number): this {
    this.x = f32(x);
    this.y = f32(y);
    return this;
  }

  copy(o: Vec2): this {
    this.x = o.x;
    this.y = o.y;
    return this;
  }

  /** Vec2 +=: each component f32(a + b). */
  add(o: Vec2): this {
    this.x = f32(this.x + o.x);
    this.y = f32(this.y + o.y);
    return this;
  }

  /** Vec2 *= k: each component f32(k * a). */
  scale(k: number): this {
    this.x = f32(k * this.x);
    this.y = f32(k * this.y);
    return this;
  }

  /** Vec2::SetLength: m = f32(x*x + y*y); s = f32(sqrt(m)); k = f32(len / s). */
  setLength(len: number): this {
    const m = f32(this.x * this.x + this.y * this.y);
    const s = f32(Math.sqrt(m));
    const k = f32(len / s);
    this.x = f32(k * this.x);
    this.y = f32(k * this.y);
    return this;
  }
}
