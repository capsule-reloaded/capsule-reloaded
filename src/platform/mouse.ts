// The mouse in the menus and the game's dialogs: the correction `mouseMenus` (src/game/fixes.ts). The original
// ignores the mouse, and the page hides the system's cursor over the game's picture (index.html). With the
// correction the page shows a cursor of its own over the picture, in the game's style and in game pixels, and
// hands the game the mouse's moves, buttons and wheel as messages in the picture's coordinates, in order with the
// keys' (CapsuleApp.onMouse). The game acts on them through what the keys do.
//
// The cursor shows where the mouse acts (the menus, a dialog of the game, the scenes: CapsuleApp.wantsMouse), once
// the mouse moves. It hides during play, 3 seconds after the mouse last moved, when a key or a gamepad button is
// pressed or the screen is touched (until the mouse moves again), and while the pointer is beside the picture (in
// the bars of a wide window, where the system's cursor shows). Only a mouse moves it (or a pen, outside the TV
// app), so a touch screen never shows it, nor a TV without a mouse.

import type { CapsuleApp } from '../game/app.ts';
import { MOUSE_LEFT_DOWN, MOUSE_LEFT_UP, MOUSE_MOVE, MOUSE_RIGHT_DOWN, MOUSE_WHEEL_DOWN, MOUSE_WHEEL_UP } from '../game/menu/capsuleMenu.ts';
import type { Display, Overlay } from './display.ts';
import { anyPadButton } from './gamepads.ts';

/** The cursor hides this long after the mouse last moved, milliseconds. */
const IDLE_MS = 3000;
/** Wheel events further apart than this start a new turn of the wheel, whose first event is a step at once. */
const WHEEL_GAP_MS = 250;
/** Pixels of wheel movement per step within a turn (one notch of a mouse wheel is about 100). */
const WHEEL_STEP = 100;

/**
 * The cursor (Capsule SE has none): an arrow of 12 x 18 game pixels in the yellow of the panels' borders
 * (borders.gif): their dark olive outline (O), their light edge (H) on the sides that face the top left, their
 * fill (Y), and their bevel (S) on the sides that face the bottom right. The tip, its top-left pixel, is where the
 * mouse points.
 */
const ARROW = [
  'O...........',
  'OO..........',
  'OHO.........',
  'OHYO........',
  'OHYYO.......',
  'OHYYYO......',
  'OHYYYYO.....',
  'OHYYYYYO....',
  'OHYYYYYYO...',
  'OHYYYYYYYO..',
  'OHYYYYYSSSO.',
  'OHYYSHSOOOOO',
  'OHYSOHSO....',
  'OHSOOHSO....',
  'OSO..OHSO...',
  'OO...OHSO...',
  'O.....OHSO..',
  '.......OO...',
];
const COLOURS: Record<string, number> = { O: 0x293100, H: 0xffff5e, Y: 0xffff31, S: 0xc6ce00 };

/** The cursor as an overlay of the display (its x and y are set where it is shown). */
export function arrowCursor(): Overlay {
  const w = ARROW[0].length;
  const h = ARROW.length;
  const pixels = new Uint32Array(w * h);
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = COLOURS[ARROW[y][x]];
      if (c === undefined) continue;
      pixels[y * w + x] = c;
      mask[y * w + x] = 1;
    }
  }
  return { x: 0, y: 0, w, h, pixels, mask };
}

export class MouseMenus {
  private readonly game: CapsuleApp;
  private readonly display: Display;
  /** the shell's list of messages for the next frame (it is replaced every frame) */
  private readonly queue: () => (() => void)[];
  /** the TV app: only a real mouse shows the cursor (no pen, no remote) */
  private readonly tvApp: boolean;
  private readonly cursor = arrowCursor();
  /** the pointer, in pixels of the game's picture (whole pixels), and whether it is over the picture */
  private x = 0;
  private y = 0;
  private inside = false;
  /** when the mouse last moved (or clicked, or turned its wheel), and when a key, a gamepad button or a touch last hid the cursor */
  private movedAt = -Infinity;
  private hiddenAt = 0;
  /** the buttons held (bit 0 left, bit 1 right), and whether the game was told of a left press not yet let go */
  private buttons = 0;
  private leftHeld = false;
  /** a gamepad button was held at the last look */
  private padHeld = false;
  /** wheel movement of this turn not yet given as a step, pixels; when the wheel last moved */
  private wheel = 0;
  private wheelAt = -Infinity;
  /** whether the game took the last two presses of the left button (a double click of them is not a full-screen switch) */
  private took: [boolean, boolean] = [false, false];
  /** the move message waiting at the end of the queue, if it is there (later moves update it) */
  private move: { x: number; y: number; run: () => void } | null = null;

  constructor(game: CapsuleApp, display: Display, queue: () => (() => void)[], tvApp: boolean) {
    this.game = game;
    this.display = display;
    this.queue = queue;
    this.tvApp = tvApp;
    window.addEventListener('pointermove', (e) => this.onPointer(e), { capture: true });
    window.addEventListener('pointerdown', (e) => this.onPointer(e), { capture: true });
    window.addEventListener('pointerup', (e) => this.onPointer(e), { capture: true });
    window.addEventListener('pointercancel', (e) => this.onPointer(e), { capture: true });
    window.addEventListener('wheel', (e) => this.onWheel(e), { passive: true });
    window.addEventListener('mouseout', (e) => {
      // the pointer left the window
      if (!e.relatedTarget) this.inside = false;
    });
    window.addEventListener('blur', () => this.release());
    window.addEventListener('keydown', () => (this.hiddenAt = performance.now()), { capture: true });
  }

  /** A pointer event: a mouse moves the cursor and is handed to the game; a touch hides the cursor. */
  private onPointer(e: PointerEvent): void {
    if (e.pointerType === 'touch') {
      if (e.type === 'pointerdown') this.hiddenAt = performance.now();
      return;
    }
    if (e.pointerType !== 'mouse' && (this.tvApp || e.pointerType !== 'pen')) return;
    const v = this.display.viewport;
    const x = Math.floor(((e.clientX - v.x) * 800) / v.w);
    const y = Math.floor(((e.clientY - v.y) * 600) / v.h);
    const buttons = e.type === 'pointercancel' ? 0 : e.buttons & 3;
    // a move message with nothing moved (browsers send some when the page changes under a resting pointer)
    if (e.type === 'pointermove' && x === this.x && y === this.y && buttons === this.buttons && this.inside) return;
    // buttons that went down or up (a button pressed while another is held comes with a move, not a down)
    const down = buttons & ~this.buttons;
    const up = this.buttons & ~buttons;
    this.buttons = buttons;
    this.movedAt = performance.now();
    this.x = x;
    this.y = y;
    this.inside = x >= 0 && x < 800 && y >= 0 && y < 600;
    // moves while a left press of the game is held go to it wherever the pointer is (a slider follows to its end)
    if (this.inside || this.leftHeld) this.post(MOUSE_MOVE);
    if ((up & 1) !== 0 && this.leftHeld) {
      this.leftHeld = false;
      this.post(MOUSE_LEFT_UP);
    }
    // presses count over the picture only
    if (!this.inside) return;
    if (down & 1) {
      // a link written on a menu (the repository on ABOUT): the browser opens it, the game is not told (the TV app
      // has no browser to open it in)
      const url = this.tvApp ? null : this.game.linkAt(x, y);
      if (url) {
        window.open(url, '_blank', 'noopener');
        return;
      }
      this.took = [this.took[1], this.game.mouseOver(x, y)];
      this.leftHeld = true;
      this.post(MOUSE_LEFT_DOWN);
      // the moves and the release of a drag come here even from outside the window
      if (e.target === this.display.canvas) this.display.canvas.setPointerCapture(e.pointerId);
    }
    if (down & 2) this.post(MOUSE_RIGHT_DOWN);
  }

  /** The wheel: one step at the start of a turn, then one for each further WHEEL_STEP pixels of the same turn. */
  private onWheel(e: WheelEvent): void {
    if (!this.inside || e.ctrlKey) return;
    const px = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
    if (px === 0) return;
    const now = performance.now();
    const dir = px > 0 ? 1 : -1;
    this.movedAt = now;
    if (now - this.wheelAt > WHEEL_GAP_MS || this.wheel * dir < 0) {
      this.wheel = 0;
      this.post(dir > 0 ? MOUSE_WHEEL_DOWN : MOUSE_WHEEL_UP);
    } else {
      this.wheel += px;
      while (this.wheel * dir >= WHEEL_STEP) {
        this.post(dir > 0 ? MOUSE_WHEEL_DOWN : MOUSE_WHEEL_UP);
        this.wheel -= dir * WHEEL_STEP;
      }
    }
    this.wheelAt = now;
  }

  /** The window lost the focus: a held left button is let go (its release would not come). */
  private release(): void {
    if (this.leftHeld) this.post(MOUSE_LEFT_UP);
    this.leftHeld = false;
    this.buttons = 0;
  }

  /** A message for the game, in order with the keys' (consecutive moves are one: the last position). */
  private post(kind: number): void {
    const q = this.queue();
    const x = this.x;
    const y = this.y;
    if (kind === MOUSE_MOVE) {
      const m = this.move;
      if (m && q.length > 0 && q[q.length - 1] === m.run) {
        m.x = x;
        m.y = y;
        return;
      }
      const next = { x, y, run: () => this.game.onMouse(MOUSE_MOVE, next.x, next.y) };
      this.move = next;
      q.push(next.run);
      return;
    }
    q.push(() => this.game.onMouse(kind, x, y));
  }

  /** The cursor to show over the next picture, or null. Called before each picture is shown. */
  overlay(): Overlay | null {
    const now = performance.now();
    const held = anyPadButton();
    if (held && !this.padHeld) this.hiddenAt = now;
    this.padHeld = held;
    if (!this.inside || this.movedAt <= this.hiddenAt || now - this.movedAt > IDLE_MS || !this.game.wantsMouse()) return null;
    this.cursor.x = this.x;
    this.cursor.y = this.y;
    return this.cursor;
  }

  /** A double click switches to full screen unless one of its two presses went to the menus. */
  fullscreenOnDoubleClick(): boolean {
    return !this.took[0] && !this.took[1];
  }
}
