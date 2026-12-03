// CCapsule (spec: board, section 7): the falling capsule. One object per playing field, set up again for
// every capsule that appears. It reads the player's keys itself, falls, slides one cell at a time, rotates with
// kicks, and when it comes to rest turns into two settled parts (CStaticCapsule) of the field's grid.
//
// Four kinds (`type`): 0 the normal two-coloured capsule, 1 the Bomber (one cell, drops bombs on the column
// below it), 2 the Flasher (one cell, removes every part of the colour it lands on), 3 a teasing capsule (a
// normal capsule steered by random input, sent by the other player).

import { between } from '../../engine/between.ts';
import type { Rng } from '../../engine/rng.ts';
import type { Joystick } from '../../engine/input.ts';
import { f32, ftol, idiv, type Rect } from '../../engine/num.ts';
import { ANIM_LOOP, ANIM_ONCE, Sprite } from '../../engine/sprite.ts';
import { BLIT_KEY, type Surface } from '../../engine/surface.ts';
import { SND, type CapsuleApp } from '../app.ts';
import { CapsuleSprite, ID_BLUE, ID_BOTTOM, ID_BUG, ID_LEFT, ID_RED, ID_RIGHT, ID_TOP, ID_YELLOW, WALL } from './capsuleSprite.ts';
import type { Playground } from './playground.ts';
import { StaticCapsule } from './staticCapsule.ts';

export const CAPSULE_NORMAL = 0;
export const CAPSULE_BOMBER = 1;
export const CAPSULE_FLASHER = 2;
export const CAPSULE_TEASER = 3;

/** id of the bomb sprite (never tested by the game) */
const ID_BOMB = 0x80;

/**
 * Correction `slideRepeat`: how long a sideways key is held, from its press, before the capsule slides on
 * (seconds). Falling-block games wait about as long before their auto-repeat; it is longer than a tap on a
 * keyboard, a gamepad or most presses of a TV remote, and short enough not to slow a held key down much.
 */
export const SLIDE_DELAY = 0.2;

/** Top and bottom of a colour's row in Capsules.gif, or null for a value that is not a colour. */
function colourRow(colour: number): number | null {
  switch (colour >>> 0) {
    case ID_RED:
      return 0;
    case ID_YELLOW:
      return 24;
    case ID_BLUE:
      return 48;
    default:
      return null;
  }
}

export class Capsule extends CapsuleSprite<Playground> {
  /** DirectInput scan codes: left, right, down, rotate clockwise, rotate anticlockwise */
  key = [0, 0, 0, 0, 0];
  /** orientation 0..3: the partner half is above, right of, below, left of the main half */
  o = 0;
  /** source rectangle of the main half in Capsules.gif */
  rectA: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
  /** source rectangle of the partner half */
  rectB: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
  /** 0 none, 1 sliding left, 2 sliding right */
  moveDir = 0;
  /** pixels slid in the current slide (float32) */
  moveProgress = 0;
  /** pixels per second (float32) */
  fallSpeed = 60.0;
  colorMain = 0;
  colorPartner = 0;
  type = CAPSULE_NORMAL;
  /** the Bomber's bomb; its `active` flag is "a bomb is in flight" */
  readonly bomb = new Sprite();
  joystick: Joystick | null = null;
  /** 0 free, 3 the clockwise key is still held, 4 the anticlockwise key is still held */
  rotLatch = 0;
  /** game clock (milliseconds) of the last bomb drop */
  lastBombMs = 0;
  /** last computed bounding rectangle (the game only writes it) */
  bbox: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
  /** the y at which the capsule comes to rest (float32) */
  landY = 432.0;

  // What follows is used by corrections only (src/game/fixes.ts); the original has none of it. Like the latch it
  // is kept from one capsule to the next: it follows the player's keys, not the capsule.
  /** `slideRepeat`: the sideways key held when the keys were last looked at: 0 none, 1 left, 2 right */
  slideKey = 0;
  /** `slideRepeat`: seconds `slideKey` has been held since it was pressed */
  slideHeld = 0;
  /** `slideRepeat`: a press that has not moved the capsule yet (it came during a slide): 0 none, 1 left, 2 right */
  slidePress = 0;
  /** capsules set up so far (pictures between two frames do not slide a new capsule from where the last one was) */
  spawns = 0;

  /** Constructor */
  constructor() {
    super();
    this.releaseAnimations();
  }

  /** Reset (virtual slot 3). Keys, speed, latch and bomb timer are kept. */
  override releaseAnimations(): void {
    this.moveProgress = 0.0;
    this.pg = null;
    this.o = 0;
    this.moveDir = 0;
    this.colorMain = 0;
    this.colorPartner = 0;
    this.type = CAPSULE_NORMAL;
    super.releaseAnimations();
  }

  /** UpdateSrcRects */
  updateSrcRects(): void {
    let a = this.o + 2;
    if (a > 3) a -= 4;
    this.rectA.left = 24 * a;
    this.rectA.right = 24 * a + 24;
    this.rectB.left = 24 * this.o;
    this.rectB.right = 24 * this.o + 24;
  }

  /** SetSpeedLevel: level 1..9 gives 60, 80, .., 220 pixels per second. */
  setSpeedLevel(level: number): void {
    this.fallSpeed = f32(((level - 1) >>> 0) * 20.0 + 60.0);
  }

  /** SetKeys */
  setKeys(k0: number, k1: number, k2: number, k3: number, k4: number): void {
    this.key[0] = k0;
    this.key[1] = k1;
    this.key[2] = k2;
    this.key[3] = k3;
    this.key[4] = k4;
  }

  /**
   * Init: a new capsule appears above column 7. A Bomber or Flasher plays the bonus sound; the
   * Flasher draws one random number (the colour of its pop animation).
   */
  initCapsule(app: CapsuleApp, pg: Playground, colorMain: number, colorPartner: number, o8: number, type: number, joystick: Joystick | null): number {
    this.releaseAnimations();
    this.spawns++;
    // correction `slideRepeat`: a press that has not moved the last capsule moves this one only if its key is
    // still held (the original sees a key only while it is held)
    if (app.fixes.slideRepeat && this.slidePress !== this.slideKey) this.slidePress = 0;
    this.joystick = joystick;
    this.app = app;
    this.init(0, null);
    const bomb = this.bomb;
    // the bomb's animation list is not freed: one more copy of its only animation per capsule; index 0 stays valid
    bomb.init(ID_BOMB, null);
    bomb.addAnimation(app.bomb, [0, 1, 2, 3, 4], 5, 12, ANIM_LOOP);
    bomb.setAnimation(0);
    bomb.x = 50.0;
    bomb.y = 50.0;
    bomb.vx = 0.0;
    bomb.vy = 0.0;
    bomb.active = 0;
    this.pg = pg;
    this.x = 168.0;
    this.y = -24.0;
    this.vx = 0.0;
    this.vy = this.fallSpeed;
    this.colorMain = colorMain >>> 0;
    this.colorPartner = colorPartner >>> 0;
    this.type = type;
    this.rectA.left = 0;
    this.rectA.right = 24;
    this.rectB.left = 0;
    this.rectB.right = 24;
    switch (type) {
      case CAPSULE_NORMAL:
      case CAPSULE_TEASER: {
        const ta = colourRow(this.colorMain);
        if (ta !== null) {
          this.rectA.top = ta;
          this.rectA.bottom = ta + 24;
        }
        const tb = colourRow(this.colorPartner);
        if (tb !== null) {
          this.rectB.top = tb;
          this.rectB.bottom = tb + 24;
        }
        this.o = Math.min(o8 & 0xff, 3);
        if (this.o === 2) this.y = -48.0;
        this.updateSrcRects();
        break;
      }
      case CAPSULE_BOMBER:
        app.playSound(SND.BONUS);
        this.o = 0;
        this.addAnimation(app.bomber, [0], 1, 999999, ANIM_LOOP);
        this.addAnimation(app.capsules, [22, 23, 24, 25, 26], 5, 15, ANIM_ONCE);
        this.addAnimation(app.bomber, [0, 1, 2, 3, 4, 3, 2, 1, 0], 9, 15, ANIM_ONCE);
        this.setAnimation(0);
        break;
      case CAPSULE_FLASHER: {
        app.playSound(SND.BONUS);
        this.o = 0;
        this.addAnimation(app.capsules, [22], 1, 999999, ANIM_LOOP);
        const r = this.moreDraws().int(0, 2);
        this.addAnimation(app.capsules, r === 0 ? [4, 5, 6, 7, 8] : r === 1 ? [13, 14, 15, 16, 17] : [22, 23, 24, 25, 26], 5, 15, ANIM_ONCE);
        this.addAnimation(app.capsules, [4], 1, 999999, ANIM_LOOP);
        this.addAnimation(app.capsules, [13], 1, 999999, ANIM_LOOP);
        this.setAnimation(0);
        break;
      }
      default:
        break;
    }
    this.computeLandingY();
    return 1;
  }

  /** Update (virtual slot 2): one frame of the falling capsule. */
  override update(dt: number, _user?: unknown): void {
    this.updateBomb(dt);
    if (this.active === 0) {
      // corrections `rotationKeys` and `slideRepeat`: the keys are looked at while the next capsule is awaited
      if (this.app !== null && (this.app.fixes.rotationKeys || this.app.fixes.slideRepeat)) this.keysWhileWaiting(dt);
      return;
    }
    const app = this.app!;
    const pg = this.pg!;
    super.update(dt);
    if (this.type === CAPSULE_BOMBER) {
      if (this.anim === 1) return this.dying();
      if (this.anim === 2 && this.finished !== 0) this.setAnimation(0);
      this.computeLandingY();
    } else if (this.type === CAPSULE_FLASHER) {
      if (this.anim === 1) return this.dying();
      const r = this.moreDraws().int(0, 2);
      this.setAnimation(r === 0 ? 0 : r === 1 ? 2 : 3);
    }
    this.processInput(dt);
    if (this.moveDir !== 0) {
      let step = f32(dt * 320.0);
      if (step > 11.0) step = 11.0;
      if (this.moveDir === 1) this.x = f32(this.x - step);
      if (this.moveDir === 2) this.x = f32(this.x + step);
      this.moveProgress = f32(step + this.moveProgress);
      this.computeLandingY();
    }
    Capsule.boundingRect(this.o, this.x, this.y, this.type, this.bbox);
    if (Capsule.fieldOverlap(pg, this.x, this.y, this.bbox)) {
      this.snapX();
      // correction `slideLanding`: a slide pushed back after more than 12 pixels leaves `landY` at the height
      // of the column the capsule was sliding into (computed on the last frame of the slide); work it out
      // again for the column the capsule is back in.
      if (app.fixes.slideLanding) this.computeLandingY();
      Capsule.boundingRect(this.o, this.x, this.y, this.type, this.bbox);
    } else if (this.moveDir !== 0 && this.moveProgress > 24.0) {
      this.snapX();
      Capsule.boundingRect(this.o, this.x, this.y, this.type, this.bbox);
    }
    this.checkLanded();
  }

  /** A Bomber or Flasher that has landed plays its pop animation, then becomes invisible (but stays active). */
  private dying(): void {
    this.vx = 0.0;
    this.vy = 0.0;
    if (this.finished === 1) {
      if (this.app!.fixes.specialsEnd) {
        // correction `specialsEnd`: the special capsule is over: inactive, as a normal capsule is once it has
        // landed. It no longer reads the keys, falls again and lands on every frame (drop.wav, and a Flasher's
        // pops), nor acts when loose parts land (playground.ts). Its type stays until the next capsule, as
        // before. A bomb still in the air goes on (`update` moves it first) and is drawn (`drawCapsule`).
        this.active = 0;
      } else {
        this.visible = 0;
        this.setAnimation(0);
      }
    }
  }

  /**
   * ProcessInput: keys and joystick of a player, or three random numbers for a teasing capsule. May
   * rotate, drop a bomb, start a slide; chooses the fall speed of the next frame. `dt` (seconds) is read by the
   * correction `slideRepeat` only.
   */
  processInput(dt = 0): void {
    const app = this.app!;
    let left: number;
    let right: number;
    let down: number;
    let cw: number;
    let ccw: number;
    if (this.type === CAPSULE_TEASER) {
      const rng = this.moreDraws();
      left = rng.int(0, 50) === 0 ? 1 : 0;
      right = rng.int(0, 50) === 0 ? 1 : 0;
      down = 1;
      cw = rng.int(0, 20) === 0 ? 1 : 0;
      ccw = 0;
    } else {
      const kb = app.keyboard;
      left = kb.isKeyDown(this.key[0]);
      right = kb.isKeyDown(this.key[1]);
      down = kb.isKeyDown(this.key[2]);
      cw = kb.isKeyDown(this.key[3]);
      ccw = kb.isKeyDown(this.key[4]);
      if (this.joystick !== null) {
        const js = this.joystick.getState();
        if (js.lX < 0) left = 1;
        else if (js.lX > 0) right = 1;
        if (js.lY > 0) down = 1;
        const [b0, b1] = this.turnButtons();
        if (js.buttons[b0] !== 0) cw = 1;
        if (js.buttons[b1] !== 0) ccw = 1;
      }
    }

    if (this.rotLatch === 3 && !cw) this.rotLatch = 0;
    if (this.rotLatch === 4 && !ccw) this.rotLatch = 0;
    if (cw && this.rotLatch === 0) {
      if (this.type === CAPSULE_BOMBER) this.dropBomb();
      else this.rotate(1);
      this.rotLatch = 3;
    } else if (ccw && this.rotLatch === 0) {
      if (this.type === CAPSULE_BOMBER) this.dropBomb();
      else this.rotate(0);
      this.rotLatch = 4;
    }

    if (app.fixes.slideRepeat && this.type === CAPSULE_TEASER) {
      // correction `slideRepeat`: a teasing capsule's random input is not a key, it moves as in the original; the
      // player's keys are still followed, for the capsule after it
      const [l, r] = this.playerKeys();
      this.followSlideKeys(l ? 1 : r ? 2 : 0, dt);
    }
    if (app.fixes.slideRepeat && this.type !== CAPSULE_TEASER) {
      // correction `slideRepeat`: a press moves one column, a held key slides on after SLIDE_DELAY (see
      // `followSlideKeys`)
      this.followSlideKeys(left ? 1 : right ? 2 : 0, dt);
      if (this.moveDir === 0) {
        let dir = this.slidePress;
        // the time held is compared with a microsecond to spare: summed frame times fall just short of a whole
        // number at some frame rates
        if (dir === 0 && this.slideKey !== 0 && this.slideHeld + 1e-6 >= SLIDE_DELAY) dir = this.slideKey;
        if (dir !== 0) {
          this.slidePress = 0;
          this.moveDir = dir;
          this.moveProgress = 0.0;
        }
      }
    } else if (left) {
      if (this.moveDir === 0) {
        this.moveDir = 1;
        this.moveProgress = 0.0;
      }
    } else if (right) {
      if (this.moveDir === 0) {
        this.moveDir = 2;
        this.moveProgress = 0.0;
      }
    }
    this.vx = 0.0;
    this.vy = down ? 350.0 : this.fallSpeed;
  }

  /**
   * Correction `slideRepeat`: what the sideways keys (`dir`: 0 none, 1 left, 2 right, left first as in the
   * original) have done since they were last looked at. A press is kept until it has moved the capsule one
   * column: at once, or when the slide under way ends. The time a key is held counts from its press, also
   * across capsules. The original starts a slide on every frame in which a key is held and the capsule is not
   * sliding, so that a press of more than 5 frames (83 ms) moves it two columns.
   */
  private followSlideKeys(dir: number, dt: number): void {
    if (dir !== this.slideKey) {
      // pressed, let go, or the other way: the time held starts again
      this.slideKey = dir;
      this.slideHeld = 0;
      if (dir !== 0) this.slidePress = dir;
    } else if (dir !== 0) this.slideHeld += dt;
  }

  /** The player's keys and joystick as ProcessInput reads them: [left, right, clockwise, anticlockwise]. */
  private playerKeys(): [number, number, number, number] {
    const kb = this.app!.keyboard;
    let left = kb.isKeyDown(this.key[0]);
    let right = kb.isKeyDown(this.key[1]);
    let cw = kb.isKeyDown(this.key[3]);
    let ccw = kb.isKeyDown(this.key[4]);
    if (this.joystick !== null) {
      const js = this.joystick.getState();
      if (js.lX < 0) left = 1;
      else if (js.lX > 0) right = 1;
      const [b0, b1] = this.turnButtons();
      if (js.buttons[b0] !== 0) cw = 1;
      if (js.buttons[b1] !== 0) ccw = 1;
    }
    return [left, right, cw, ccw];
  }

  /**
   * The joystick buttons that turn the capsule clockwise and anticlockwise: buttons 0 (a gamepad's A, the TV
   * remote's OK) and 1 (B) in the original; the other way round with `boomBudsControls`, as Boom Buds' bomb (A)
   * and special (B) keys.
   */
  private turnButtons(): [number, number] {
    return this.app !== null && this.app.fixes.boomBudsControls ? [1, 0] : [0, 1];
  }

  /**
   * Corrections `rotationKeys` and `slideRepeat`: the keys while no capsule is falling (the last one has landed,
   * the next is awaited). The original does not look at them then. `rotationKeys`: a rotation key seen up frees
   * the latch, so that pressing it again before the next capsule appears turns that capsule, as a fresh press
   * does; a key held all along still does nothing. `slideRepeat`: a sideways key pressed again in that time is
   * a press for the next capsule, not a key held on from the last one.
   */
  private keysWhileWaiting(dt: number): void {
    const fixes = this.app!.fixes;
    const [left, right, cw, ccw] = this.playerKeys();
    if (fixes.rotationKeys) {
      if (this.rotLatch === 3 && !cw) this.rotLatch = 0;
      if (this.rotLatch === 4 && !ccw) this.rotLatch = 0;
    }
    if (fixes.slideRepeat) this.followSlideKeys(left ? 1 : right ? 2 : 0, dt);
  }

  /**
   * Rotate: a quarter turn with its kicks. The candidate position is tested against the field; if
   * it touches anything the rotation is refused silently.
   */
  rotate(clockwise: number): void {
    if (this.type === CAPSULE_BOMBER || this.type === CAPSULE_FLASHER) return;
    const pg = this.pg!;
    const [col, row] = this.cellOf(12.0, 12.0);
    let px = this.x;
    let py = this.y;
    let n: number;
    if (clockwise) {
      n = this.o + 1;
      if (n > 3) n = 0;
      switch (n) {
        case 0:
          px = f32(px - 24.0);
          break;
        case 1:
          if (pg.getCell(col + 1, row) !== null) px = f32(px - 24.0);
          break;
        case 2:
          py = f32(py - 24.0);
          if (pg.getCell(col, row - 1) !== null) py = f32(py + 24.0);
          break;
        default:
          px = f32(px + 24.0);
          py = f32(py + 24.0);
          if (pg.getCell(col + 1, row + 1) !== null) px = f32(px - 24.0);
          break;
      }
    } else {
      n = this.o - 1;
      if (n < 0) n = 3;
      switch (n) {
        case 0:
          break;
        case 1:
          py = f32(py + 24.0);
          if (pg.getCell(col + 1, row + 1) !== null) px = f32(px - 24.0);
          break;
        case 2:
          px = f32(px - 24.0);
          py = f32(py - 24.0);
          break;
        default:
          px = f32(px + 24.0);
          if (pg.getCell(col + 1, row) !== null) px = f32(px - 24.0);
          break;
      }
    }
    const r: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
    Capsule.boundingRect(n, px, py, this.type, r);
    if (!Capsule.fieldOverlap(pg, px, py, r)) {
      this.app!.playSound(SND.TURN);
      this.o = n;
      this.x = px;
      this.y = py;
      this.updateSrcRects();
      this.computeLandingY();
    }
  }

  /** BoundingRect: the pixels a capsule at (px, py) with orientation `o` covers. */
  static boundingRect(o: number, px: number, py: number, type: number, r: Rect): void {
    switch (o) {
      case 0:
        r.left = ftol(px);
        r.top = ftol(py - 24.0);
        r.right = r.left + 24;
        r.bottom = r.top + 48;
        break;
      case 1:
        r.left = ftol(px);
        r.top = ftol(py);
        r.right = r.left + 48;
        r.bottom = r.top + 24;
        break;
      case 2:
        r.left = ftol(px);
        r.top = ftol(py);
        r.right = r.left + 24;
        r.bottom = r.top + 48;
        break;
      case 3:
        r.left = ftol(px - 24.0);
        r.top = ftol(py);
        r.right = r.left + 48;
        r.bottom = r.top + 24;
        break;
      default:
        break;
    }
    if (type === CAPSULE_BOMBER || type === CAPSULE_FLASHER) r.top += 24;
  }

  /**
   * FieldOverlap: does the rectangle share a pixel with an occupied cell near (px, py)? Cells count
   * with their full width but only 14 of their 24 rows (5 cut off at the top and at the bottom).
   */
  static fieldOverlap(pg: Playground, px: number, py: number, r: Rect): boolean {
    const c0 = idiv(ftol(px + 12.0), 24) - 2;
    const r0 = idiv(ftol(12.0 + py + 48.0), 24) - 2;
    for (let row = r0; row <= r0 + 4; row++) {
      for (let col = c0; col <= c0 + 4; col++) {
        if (pg.getCell(col, row) !== null) {
          const left = 24 * col;
          const top = 24 * (row - 2) + 5;
          const right = 24 * col + 24;
          const bottom = 24 * (row - 2) + 19;
          // IntersectRect
          if (Math.max(left, r.left) < Math.min(right, r.right) && Math.max(top, r.top) < Math.min(bottom, r.bottom)) return true;
        }
      }
    }
    return false;
  }

  /** ComputeLandingY: the y of the main half when the capsule rests on what is below it now. */
  computeLandingY(): void {
    const pg = this.pg!;
    this.landY = 432.0;
    const [col, row] = this.cellOf(12.0, 12.0);
    for (let r = row; r < 21; r++) {
      if (pg.getCell(col, r) !== null) {
        this.landY = f32(24 * (r - 3));
        break;
      }
    }
    if (this.type !== CAPSULE_BOMBER) {
      if (this.o === 2) this.landY = f32(this.landY - 24.0);
      const side = this.o === 3 ? col - 1 : this.o === 1 ? col + 1 : -1;
      if (this.o === 3 || this.o === 1) {
        for (let r = row; r < 21; r++) {
          if (pg.getCell(side, r) !== null && f32(24 * (r - 3)) < this.landY) {
            this.landY = f32(24 * (r - 3));
            break;
          }
        }
      }
    }
  }

  /** CheckLanded: no lock delay; the capsule locks in the frame in which it passes `landY`. */
  checkLanded(): void {
    if (this.landY < this.y) {
      this.y = this.landY;
      const [col, row] = this.cellOf(12.0, 3.0);
      this.lock(col, row);
    }
  }

  /** SnapX: the end of a slide, or a collision: back onto a column. */
  snapX(): void {
    const m = this.moveProgress;
    if (m >= 24.0) {
      if (this.moveDir === 1) this.x = f32(m - 24.0 + this.x);
      if (this.moveDir === 2) this.x = f32(this.x - (m - 24.0));
    } else if (m > 12.0) {
      if (this.moveDir === 1) this.x = f32(this.x + m);
      if (this.moveDir === 2) this.x = f32(this.x - m);
    }
    let col = ftol((this.x + 12.0) / 24.0);
    if (col < 1) col = 1;
    if (this.o === 3 && col < 2) col = 2;
    else if (col > 12) col = 12;
    if (this.o === 1 && col > 11) col = 11;
    this.moveDir = 0;
    this.x = f32(24 * col);
    this.moveProgress = 0.0;
  }

  /**
   * Lock: the capsule has come to rest with its main half in (col, row). A normal capsule becomes
   * two settled parts; one that rests in the hidden rows marks its column's top cell instead (game over) and
   * stays as it is; a Bomber or Flasher starts its pop animation and stays active.
   */
  lock(col: number, row: number): void {
    const app = this.app!;
    const pg = this.pg!;
    app.playSound(SND.DROP);
    if (this.type === CAPSULE_BOMBER || this.type === CAPSULE_FLASHER) {
      if (this.anim === 1) return;
      if (this.visible === 1) {
        pg.spawnPuff(this);
        this.setAnimation(1);
      }
      pg.onCapsuleLanded();
      return;
    }
    if (row < 2) {
      if (pg.getCell(col, 0) === null) pg.setCell(col, 0, WALL);
      return;
    }
    const a = new StaticCapsule();
    const b = new StaticCapsule();
    const main = this.colorMain;
    const partner = this.colorPartner;
    switch (this.o) {
      case 0:
        a.initPart(app, (main | ID_BOTTOM) >>> 0, pg, col, row);
        pg.setCell(col, row, a);
        b.initPart(app, (partner | ID_TOP) >>> 0, pg, col, row - 1);
        pg.setCell(col, row - 1, b);
        break;
      case 1:
        a.initPart(app, (main | ID_LEFT) >>> 0, pg, col, row);
        pg.setCell(col, row, a);
        b.initPart(app, (partner | ID_RIGHT) >>> 0, pg, col + 1, row);
        pg.setCell(col + 1, row, b);
        break;
      case 2:
        a.initPart(app, (partner | ID_BOTTOM) >>> 0, pg, col, row + 1);
        pg.setCell(col, row + 1, a);
        b.initPart(app, (main | ID_TOP) >>> 0, pg, col, row);
        pg.setCell(col, row, b);
        break;
      case 3:
        a.initPart(app, (partner | ID_LEFT) >>> 0, pg, col - 1, row);
        pg.setCell(col - 1, row, a);
        b.initPart(app, (main | ID_RIGHT) >>> 0, pg, col, row);
        pg.setCell(col, row, b);
        break;
      default:
        break;
    }
    this.active = 0;
    pg.onCapsuleLanded();
  }

  /** DropBomb: a rotation key of the Bomber. One bomb at a time, at most one every 700 ms. */
  dropBomb(): void {
    const app = this.app!;
    const now = app.nowMs >>> 0;
    const bomb = this.bomb;
    if (this.type === CAPSULE_BOMBER && now > (this.lastBombMs + 700) >>> 0 && bomb.active === 0 && this.visible === 1) {
      app.playSound(SND.BOMB_DROP);
      bomb.x = f32(this.x + 5.0);
      bomb.y = f32(this.y + 6.0);
      bomb.vx = 0.0;
      bomb.vy = 150.0;
      bomb.setAnimation(0);
      bomb.active = 1;
      this.setAnimation(2);
      this.lastBombMs = now;
    }
  }

  /**
   * UpdateBomb: the bomb falls at 150 pixels per second and hits the highest thing in its column: a
   * bug dies (without score), a capsule part is unharmed.
   */
  updateBomb(dt: number): void {
    const bomb = this.bomb;
    if (bomb.active !== 1) return;
    const app = this.app!;
    const pg = this.pg;
    bomb.update(dt);
    if (bomb.y > 432.0 && bomb.vy > 0.0) {
      app.sound[SND.BOMB_DROP].stop(0);
      app.playSound(SND.BOMB_NOEFFECT);
      bomb.vx = 0.0;
      bomb.vy = 0.0;
      bomb.active = 0;
      pg!.spawnPuff(bomb);
      return;
    }
    if (bomb.anim !== 0 || pg === null) return;
    const col = idiv(ftol(bomb.x), 24) & 0xff;
    for (let r = 0; r <= 20; r++) {
      const cell = pg.getCell(col, r);
      if (cell !== null && cell !== WALL && cell.y - 24.0 < bomb.y && bomb.y < cell.y && cell.anim !== 1) {
        bomb.vx = 0.0;
        bomb.vy = 0.0;
        bomb.active = 0;
        pg.spawnPuff(bomb);
        app.sound[SND.BOMB_DROP].stop(0);
        if (cell.id & ID_BUG) {
          app.playSound(SND.BOMB_EXPLODE);
          cell.kill();
        } else app.playSound(SND.BOMB_NOEFFECT);
        return;
      }
    }
  }

  /** The random numbers of the capsule's field (own draws in a network match), else the game's. */
  private moreDraws(): Rng {
    return this.pg ? this.pg.moreDraws : this.app!.rng;
  }

  /** Draw: the bomb, then the main half and the partner half (or the special capsule's sprite). */
  drawCapsule(surface: Surface): void {
    if (this.active === 0) {
      // correction `specialsEnd`: the bomb of a Bomber that is over is still drawn while it flies (in the
      // original the Bomber stays active, unseen, and draws it). The bomb sprite of any other capsule that
      // has landed is inactive and draws nothing.
      if (this.app !== null && this.app.fixes.specialsEnd) this.bomb.draw(surface, BLIT_KEY);
      return;
    }
    const app = this.app!;
    // Between two frames of the game: in between, unless it turned or is a new capsule (src/engine/between.ts).
    // A slide shows at an even speed there: the frames move it 5.33 pixels four times, then snap it the last 2.67
    // onto the column (each column takes five frames), the pictures between them 4.8 pixels a frame. The frames
    // themselves are drawn where the capsule is.
    let ex = this.x;
    if (between.evenSlides && this.moveDir !== 0) ex = this.x + (this.moveDir === 1 ? 0.1 : -0.1) * this.moveProgress;
    const [vx, vy] = between.at(this, ex, this.y, this.spawns * 4 + this.o);
    const x = between.drawing ? ftol(vx) : ftol(this.x);
    const y = ftol(vy);
    let qx = x;
    let qy = y;
    switch (this.o) {
      case 0:
        qy = y - 24;
        break;
      case 1:
        qx = x + 24;
        break;
      case 2:
        qy = y + 24;
        break;
      case 3:
        qx = x - 24;
        break;
      default:
        break;
    }
    this.bomb.draw(surface, BLIT_KEY);
    const normal = this.type === CAPSULE_NORMAL || this.type === CAPSULE_TEASER;
    const draw = (s: Surface, dx: number, dy: number): void => {
      if (normal) {
        s.blit(x + dx, y + dy, app.capsules, this.rectA, BLIT_KEY);
        s.blit(qx + dx, qy + dy, app.capsules, this.rectB, BLIT_KEY);
      } else {
        this.drawAt(s, x + dx, y + dy, BLIT_KEY);
      }
    };
    // `lifting` (src/engine/between.ts): the screen shows the capsule apart, at its exact place (vx, vy)
    if (between.lifting && this.visible !== 0 && (normal || this.anim >= 0)) {
      let area: Rect;
      if (normal) area = { left: Math.min(x, qx), top: Math.min(y, qy), right: Math.max(x, qx) + 24, bottom: Math.max(y, qy) + 24 };
      else {
        const r: Rect = { left: 0, top: 0, right: 0, bottom: 0 };
        this.getFrame(r);
        area = { left: x, top: y, right: x + r.right - r.left, bottom: y + r.bottom - r.top };
      }
      const lift = between.startLift(surface, area, vx, vy, x, y);
      if (lift) {
        const { left, top } = area;
        draw(surface, 0, 0);
        between.endLift(surface, lift, (patch) => draw(patch, 1 - left, 1 - top));
        return;
      }
    }
    draw(surface, 0, 0);
  }
}
