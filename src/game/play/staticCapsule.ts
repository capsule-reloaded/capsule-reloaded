// CStaticCapsule (spec: board, section 8): one settled capsule part in a cell of the field. The two halves
// of a capsule stay linked: the lower half of an upright pair and the left half of a flat pair are "masters"
// that fall when nothing is below them; the other half (the "slave") is carried along. When one half pops, the
// other becomes a single round part.

import { f32 } from '../../engine/num.ts';
import { ANIM_LOOP, ANIM_ONCE } from '../../engine/sprite.ts';
import type { Surface } from '../../engine/surface.ts';
import { SND, type CapsuleApp } from '../app.ts';
import { CapsuleSprite, ID_BLUE, ID_BOTTOM, ID_COLOUR, ID_LEFT, ID_RED, ID_RIGHT, ID_SINGLE, ID_TOP, ID_YELLOW } from './capsuleSprite.ts';
import type { Cell, Playground } from './playground.ts';

export const PART_ANIM_STILL = 0;
export const PART_ANIM_POP = 1;

/** First frame of a colour's row in Capsules.gif, or -1 for a value that is not a colour. */
function sheetBase(id: number): number {
  switch ((id & ID_COLOUR) >>> 0) {
    case ID_RED:
      return 0;
    case ID_YELLOW:
      return 9;
    case ID_BLUE:
      return 18;
    default:
      return -1;
  }
}

/** The settled part in a cell, or null when the cell holds anything else. */
function asPart(c: Cell): StaticCapsule | null {
  return c instanceof StaticCapsule ? c : null;
}

export class StaticCapsule extends CapsuleSprite<Playground> {
  /** for a TOP part the BOTTOM part below it, for a RIGHT part the LEFT part beside it, else null */
  master: StaticCapsule | null = null;
  /** the row it is falling to; 0 when it is not in a "falling" frame */
  targetRow = 0;
  col = 0;
  row = 0;

  /** Init. The master of a TOP or RIGHT part must already be in the grid. */
  initPart(app: CapsuleApp, id: number, pg: Playground, col: number, row: number): number {
    this.app = app;
    this.init(id, null);
    this.pg = pg;
    this.master = null;
    this.targetRow = 0;
    this.col = col;
    this.row = row;
    this.setCell(col, row);
    const base = sheetBase(id);
    if (base < 0) return 2;
    let f: number;
    if (id & ID_TOP) {
      f = base + 0;
      this.master = asPart(pg.getCell(col, row + 1));
    } else if (id & ID_BOTTOM) f = base + 2;
    else if (id & ID_RIGHT) {
      f = base + 1;
      this.master = asPart(pg.getCell(col - 1, row));
    } else if (id & ID_LEFT) f = base + 3;
    else f = base + 4;
    this.addAnimation(app.capsules, [f], 1, 2, ANIM_LOOP);
    this.addAnimation(app.capsules, [base + 4, base + 5, base + 6, base + 7, base + 8], 5, 15, ANIM_ONCE);
    this.setAnimation(PART_ANIM_STILL);
    return 1;
  }

  /** Unlink: the partner is gone; become a single round part. */
  unlink(): void {
    this.id = ((this.id & ID_COLOUR) | ID_SINGLE) >>> 0;
    this.master = null;
    const base = sheetBase(this.id);
    if (base >= 0) this.anims[0].frames[0] = base + 4;
  }

  /** FollowMaster: called on the slave when its master has landed. */
  followMaster(): void {
    const pg = this.pg!;
    const m = this.master;
    if (m === null) return;
    if (this.id & ID_TOP) {
      pg.moveCell(this.col, this.row, m.col, m.row - 1);
      this.col = m.col;
      this.row = m.row - 1;
    } else if (this.id & ID_RIGHT) {
      pg.moveCell(this.col, this.row, m.col + 1, m.row);
      this.col = m.col + 1;
      this.row = m.row;
    }
  }

  /** IsFalling */
  isFalling(): boolean {
    return this.targetRow !== 0;
  }

  /**
   * What `draw` does to the part's place, without drawing (the modern pages' re-simulated frames,
   * Playground.drawUnseen); the same code.
   */
  followPartner(): void {
    if (!(this.id & ID_SINGLE) && this.master !== null) {
      const m = this.master;
      if (this.id & ID_TOP) {
        this.x = m.x;
        this.y = f32(m.y - 24.0);
      } else if (this.id & ID_RIGHT) {
        this.x = f32(m.x + 24.0);
        this.y = m.y;
      }
    }
  }

  /** Draw (virtual slot 4): a slave takes its position from its master, here and only here. */
  override draw(surface: Surface | null, flags?: number): void {
    if (!(this.id & ID_SINGLE) && this.master !== null) {
      const m = this.master;
      if (this.id & ID_TOP) {
        this.x = m.x;
        this.y = f32(m.y - 24.0);
      } else if (this.id & ID_RIGHT) {
        this.x = f32(m.x + 24.0);
        this.y = m.y;
      }
    }
    super.draw(surface, flags);
  }

  /**
   * FindFallTarget: the row this part can fall to, 0 when it does not fall. It also returns 0 while
   * `targetRow` is set, which is why a falling part moves on every other frame only.
   */
  findFallTarget(): number {
    const pg = this.pg!;
    const col = this.col;
    const row = this.row;
    if (row >= 20) return 0;
    if (this.id & (ID_SINGLE | ID_BOTTOM)) {
      if (pg.getCell(col, row + 1) !== null) return 0;
      if (this.targetRow !== 0) return 0;
      let r = row + 1;
      while (r < 21 && pg.getCell(col, r) === null) r++;
      return (r - 1) & 0xff;
    }
    if (this.id & ID_LEFT) {
      if (pg.getCell(col, row + 1) !== null) return 0;
      if (pg.getCell(col + 1, row + 1) !== null) return 0;
      if (this.targetRow !== 0) return 0;
      let r = row + 1;
      while (r < 21 && pg.getCell(col, r) === null && pg.getCell(col + 1, r) === null) r++;
      return (r - 1) & 0xff;
    }
    return 0;
  }

  /**
   * Correction `fallTogether`: the row this part falls to, the one it comes to rest in once the parts under it
   * have fallen too (playground.ts `restRows`), 0 when it does not fall. As in FindFallTarget only a single
   * part, a lower half or a left half falls by itself.
   */
  private restTarget(): number {
    if (this.row >= 20 || (this.id & (ID_SINGLE | ID_BOTTOM | ID_LEFT)) === 0) return 0;
    const r = this.pg!.restRow(this);
    return r > this.row ? r & 0xff : 0;
  }

  /**
   * Correction `fallTogether`: the cells this part and its partner land in are free. A part under it, or under
   * one half of a flat pair, can still be in one of them: a falling part keeps its old cell until it lands
   * (B9), and a flat pair can come to rest on one column while the other column falls on.
   */
  private roomToLand(slave: Cell): boolean {
    const pg = this.pg!;
    const t = this.targetRow;
    if (pg.getCell(this.col, t) !== null) return false;
    if (!(slave instanceof StaticCapsule) || slave.master !== this) return true;
    if (this.id & ID_BOTTOM) {
      // the upper half lands in the cell this part leaves when it falls one row
      const c = pg.getCell(this.col, t - 1);
      return c === null || c === this;
    }
    return pg.getCell(this.col + 1, t) === null;
  }

  /** Pop (virtual slot 6): the part starts to disappear; its partner becomes a single part. +10. */
  pop(): void {
    if (this.anim === PART_ANIM_POP) return;
    this.app!.playSound(SND.BLOP);
    const pg = this.pg;
    if (pg === null) return;
    pg.spawnPuff(this);
    if (this.master !== null) {
      this.master.unlink();
    } else if (this.app!.fixes.fallTogether) {
      // correction `fallTogether`: with parts falling together a part is more often popped while it falls (a
      // line is matched at its old cell, B9). Its partner is looked up in the cell where it is, beside its old
      // cell. The original's look-up from the pixel position finds the wrong cell once the part has fallen a
      // row: the partner stays linked to a part that is gone and never falls again (B16).
      let other = null;
      if (this.id & ID_BOTTOM) other = pg.getCell(this.col, this.row - 1);
      else if (this.id & ID_LEFT) other = pg.getCell(this.col + 1, this.row);
      if (other instanceof StaticCapsule && other.master === this) other.unlink();
    } else {
      // the partner is looked up from the pixel position, not from col / row
      let other = null;
      if (this.id & ID_BOTTOM) {
        const [c, r] = this.cellOf(0.0, 0.0);
        other = pg.getCell(c, r - 1);
      } else if (this.id & ID_LEFT) {
        const [c, r] = this.cellOf(0.0, 0.0);
        other = pg.getCell(c + 1, r);
      }
      if (other instanceof StaticCapsule) other.unlink();
    }
    this.master = null;
    const saved = pg.killCounter;
    pg.killCounter = 1;
    pg.addScore(10);
    pg.killCounter = saved;
    this.setAnimation(PART_ANIM_POP);
  }

  override kill(): void {
    this.pop();
  }

  /** Update (virtual slot 2): the animation, and the fall of a part that has no master. */
  override update(dt: number, _user?: unknown): void {
    super.update(dt);
    if (this.master !== null) return;
    const fixes = this.app!.fixes;
    if (fixes.smoothFall) {
      // correction `smoothFall`: the target is looked for afresh on every frame (with `targetRow` cleared
      // first, the look-up does not fail as it does on every other frame in the original), and the part moves
      // on every frame by half the original's step: 525 pixels a second, what the original covers at 60 frames
      // a second (17.5 pixels every other frame). The landing row is found as before.
      // Correction `fallTogether`: the target is the row the part comes to rest in, counting the parts under
      // it where they come to rest: a part on a falling part falls with it, from the same frame on.
      this.targetRow = 0;
      this.targetRow = fixes.fallTogether ? this.restTarget() : this.findFallTarget();
      if (this.targetRow === 0) return;
      this.y = f32(f32(dt * 525.0) + this.y);
    } else if (fixes.fallTogether) {
      // correction `fallTogether` with the original's jerky fall: as above, and the falling parts of a field
      // all move on the same frames, every other one (playground.ts `fallBeat`), so that a stack keeps together
      this.targetRow = this.pg!.fallBeat ? this.restTarget() : 0;
      if (this.targetRow === 0) return;
      this.y = f32(f32(dt * 1050.0) + this.y);
    } else {
      this.targetRow = this.findFallTarget();
      if (this.targetRow === 0) return;
      this.y = f32(f32(dt * 1050.0) + this.y);
    }
    if (!(24 * (this.targetRow - 2) < this.y) && this.y < 432.0) return;
    // landed
    const pg = this.pg!;
    let slave = null;
    if (this.id & ID_BOTTOM) slave = pg.getCell(this.col, this.row - 1);
    else if (this.id & ID_LEFT) slave = pg.getCell(this.col + 1, this.row);
    if (fixes.fallTogether && !this.roomToLand(slave)) {
      // correction `fallTogether`: a part under it is still falling from the cell it lands in; it rests in its
      // place and lands (takes the cell) once that part has gone on
      this.y = f32(24 * (this.targetRow - 2));
      return;
    }
    pg.moveCell(this.col, this.row, this.col, this.targetRow);
    this.row = this.targetRow;
    this.setCell(this.col & 0xff, this.row & 0xff);
    if (slave instanceof StaticCapsule) slave.followMaster();
    this.targetRow = 0;
    pg.onCapsuleLanded();
  }
}
