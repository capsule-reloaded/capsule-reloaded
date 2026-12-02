// IDieselSprite and CDieselSprite of the original's engine (spec: engine-graphics, section 4).

import { between } from './between.ts';
import { f32, ftol, type Rect, type Vec2 } from './num.ts';
import { BLIT_KEY, type Surface } from './surface.ts';

export const ANIM_LOOP = 0;
export const ANIM_PINGPONG = 1;
export const ANIM_ONCE = 2;

export interface Animation {
  surface: Surface;
  /** frames per second; negated in place by ping-pong */
  speed: number;
  /** 0 loop, 1 ping-pong, 2 play once */
  mode: number;
  /** sheet frame numbers */
  frames: number[];
}

/** IDieselNotify::OnNotify (virtual slot 1): called when a play-once animation reaches its end. */
export interface SpriteNotify {
  onNotify(sprite: Sprite, id: number, anim: number, a: number, b: number): void;
}

/** IDieselSprite: position and velocity, float32. */
export class BaseSprite {
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;

  /** slot 2 */
  update(dt: number, _user?: unknown): void {
    this.x = f32(dt * this.vx + this.x);
    this.y = f32(dt * this.vy + this.y);
  }

  /** slot 1: empty in the base class */
  drawOffset(_surface: Surface, _offset: Vec2, _user?: unknown): void {}

  /** SetVelocityPolar */
  setVelocityPolar(angle: number, speed: number): void {
    this.vx = f32(f32(Math.cos(f32(angle))) * speed);
    this.vy = f32(f32(Math.sin(f32(angle))) * speed);
  }
}

const scratch: Rect = { left: 0, top: 0, right: 0, bottom: 0 };

/** CDieselSprite */
export class Sprite extends BaseSprite {
  anims: Animation[] = [];
  /** current animation, -1 = none */
  anim = -1;
  /** position inside the current animation, in frames (float32) */
  framePos = 0;
  id = 0;
  /** 1 when a play-once animation has reached its end */
  finished = 0;
  visible = 0;
  active = 0;
  notify: SpriteNotify | null = null;

  /** Reset */
  reset(): void {
    this.framePos = 0;
    this.finished = 0;
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.anim = -1;
    this.active = 0;
    this.visible = 0;
    this.notify = null;
  }

  /** Init: animations are kept. */
  init(id: number, notify: SpriteNotify | null = null): void {
    this.reset();
    this.id = id;
    this.notify = notify;
    this.active = 1;
    this.visible = 1;
  }

  /** slot 3 */
  releaseAnimations(): void {
    this.anims = [];
    this.reset();
  }

  /**
   * AddAnimation: returns the new animation's index, -1 when `count` is 0. `frames` null means
   * 0, 1, .., count - 1.
   */
  addAnimation(surface: Surface | null, frames: number[] | null, count: number, speed: number, mode: number): number {
    if (count === 0 || !surface) return -1;
    const list = frames ? frames.slice(0, count) : Array.from({ length: count }, (_, i) => i);
    this.anims.push({ surface, speed, mode, frames: list });
    return this.anims.length - 1;
  }

  /** SetAnimation: restarts the animation even when it is already the current one. */
  setAnimation(index: number): void {
    if (index <= this.anims.length - 1) {
      this.finished = 0;
      this.framePos = 0;
      this.anim = index;
    }
  }

  /** GetFrame: the sheet and the source rectangle of the frame shown now. */
  getFrame(out: Rect): Surface {
    const a = this.anims[this.anim];
    const f = a.frames[ftol(this.framePos)] ?? 0;
    a.surface.getFrameRect(f, out);
    return a.surface;
  }

  /** slot 2 */
  override update(dt: number, _user?: unknown): void {
    if (this.active === 0) return;
    this.x = f32(dt * this.vx + this.x);
    this.y = f32(this.vy * dt + this.y);
    if (this.anim < 0) return;
    const a = this.anims[this.anim];
    this.framePos = f32(dt * a.speed + this.framePos);
    const i = ftol(this.framePos);
    if (!(i >= a.frames.length || this.framePos < 0.0)) return;
    switch (a.mode) {
      case ANIM_LOOP:
        this.framePos = 0;
        this.finished = 0;
        break;
      case ANIM_PINGPONG:
        this.framePos = a.speed >= 0 ? f32(a.frames.length - 1.0) : 0;
        a.speed = -a.speed;
        this.finished = 0;
        break;
      case ANIM_ONCE:
        this.finished = 1;
        this.framePos = f32(a.frames.length - 1.0);
        if (this.notify) this.notify.onNotify(this, this.id, this.anim, 0, 0);
        break;
      default:
        break;
    }
  }

  /** slot 4: position truncated toward zero. (Between two frames: in between, src/engine/between.ts.) */
  draw(surface: Surface | null, flags = BLIT_KEY): void {
    if (this.visible === 0 || this.active === 0 || this.anim < 0 || !surface) return;
    const [px, py] = between.at(this, this.x, this.y);
    this.drawAt(surface, ftol(px), ftol(py), flags);
  }

  /** The current frame of the animation with its top-left corner at (px, py). */
  drawAt(surface: Surface, px: number, py: number, flags = BLIT_KEY): void {
    if (this.visible === 0 || this.active === 0 || this.anim < 0) return;
    const sheet = this.getFrame(scratch);
    surface.blit(px, py, sheet, scratch, flags);
  }

  /** slot 1 */
  override drawOffset(surface: Surface | null, offset: Vec2, _user?: unknown): void {
    if (this.visible === 0 || this.active === 0 || this.anim < 0 || !surface) return;
    const [px, py] = between.at(this, this.x - offset.x, this.y - offset.y);
    this.drawAt(surface, ftol(px), ftol(py), BLIT_KEY);
  }

  /** slot 5: bounding boxes of the current frames overlap by at least one pixel. */
  collides(other: Sprite | null): boolean {
    if (!other || this.anim < 0 || other.anim < 0) return false;
    const a: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
    const b: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
    this.getFrame(a);
    other.getFrame(b);
    const x1 = ftol(this.x);
    const y1 = ftol(this.y);
    const x2 = ftol(other.x);
    const y2 = ftol(other.y);
    const l = Math.max(x1, x2);
    const r = Math.min(x1 + (a.right - a.left), x2 + (b.right - b.left));
    const t = Math.max(y1, y2);
    const bt = Math.min(y1 + (a.bottom - a.top), y2 + (b.bottom - b.top));
    return l < r && t < bt;
  }
}
