// CCapsuleSprite (spec: board, section 5): the base of the pieces on a playing field (bugs, the falling
// capsule's halves, settled capsule parts): a sprite that knows its application and its field, with the
// conversion between pixels and grid cells (24 x 24 pixels, two hidden rows above the visible field).

import { f32, ftol, idiv } from '../../engine/num.ts';
import { Sprite } from '../../engine/sprite.ts';
import type { CapsuleApp } from '../app.ts';

/** Bits of a piece's id (sprite field `id`). */
export const ID_RED = 0x80000000;
export const ID_BLUE = 0x40000000;
export const ID_YELLOW = 0x20000000;
export const ID_COLOUR = 0xe0000000;
export const ID_BUG = 0x00000001;
export const ID_SINGLE = 0x00000002;
export const ID_TOP = 0x00000004;
export const ID_RIGHT = 0x00000008;
export const ID_BOTTOM = 0x00000010;
export const ID_LEFT = 0x00000020;
export const ID_PART = 0x0000003e;

/** The value of a grid cell that is a wall, the floor or the game-over mark (the original: 0xCCCCCCCC). */
export const WALL: unique symbol = Symbol('WALL');

export class CapsuleSprite<PG = unknown> extends Sprite {
  app: CapsuleApp | null = null;
  pg: PG | null = null;

  /** CellOf: [column, row] of the point (x + dx, y + dy), each as an unsigned byte. */
  cellOf(dx: number, dy: number): [number, number] {
    const col = idiv(ftol(this.x + dx), 24) & 0xff;
    const row = idiv(ftol(this.y + dy + 48.0), 24) & 0xff;
    return [col, row];
  }

  /**
   * Virtual slot 6: what a line of four does to the piece (CBug::Die, CStaticCapsule::Pop). Empty in the base
   * class and in the falling capsule.
   */
  kill(): void {}

  /** SetCell */
  setCell(col: number, row: number): void {
    this.x = f32(24 * col);
    this.y = f32(24 * (row - 2));
  }
}
