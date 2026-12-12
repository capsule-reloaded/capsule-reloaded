// On-screen controls for phones and tablets, in the bars left and right of the 4:3 picture (over its edges
// when there are no bars). One player: left, the four directions; right, the two turn buttons, Enter and Esc.
// Two players who share the screen (a tablet, a car's screen; the modern page only): each has all their buttons
// in a column on their own side, clear of the two fields.
//
// Each button acts as a keyboard key does in the original: in play, the directions and the two turn buttons are
// the keys of the first key set whatever keys it is set to; in menus, up / down move, OK is Enter and ESC goes
// back.

import type { Viewport } from './display.ts';
import { touchCode, type TouchSide } from '../input/sets.ts';

export interface TouchKey {
  /** KeyboardEvent.code of the key this button stands for (after its side for a side's button: touchCode) */
  code: string;
  label: string;
}

/** The buttons a match shows. */
export interface TouchLayout {
  /** the buttons of a player who has the whole screen */
  whole: boolean;
  /** the column of the player of each side of a shared screen */
  left: boolean;
  right: boolean;
  /** how many fields the match's picture has (1 to 4) */
  fields: number;
}

/** One player with the whole screen: the classic pages, and the layout until a match says otherwise. */
const WHOLE: TouchLayout = { whole: true, left: false, right: false, fields: 1 };

/**
 * A match of two, on the 4:3 picture: how far from the picture's left and right edges the fields begin, as a part
 * of the picture's width. With the bar beside the picture, that is the room the buttons have without covering a
 * field (a field's own frame is in it).
 */
const FIELD_MARGIN = 0.09;
/** the one player's two clusters are this many button radii wide (the cross of the four directions) */
const WHOLE_WIDTH = 5.4;
/** a side's column, in button radii: its width and its height */
const SIDE_WIDTH = 4.2;
const SIDE_HEIGHT = 8.05;
/** what is left free between the buttons and the window's edge (CSS px) */
const EDGE = 6;
/** a button's border, which its box has on top of its diameter (CSS px, both sides together) */
const BORDER = 4;
/** the smallest radius of a button (CSS px): a finger still finds it */
const MIN_RADIUS = 22;

const CSS = `
#touch { position: fixed; inset: 0; z-index: 10; pointer-events: none; display: none; touch-action: none; }
#touch .b { position: absolute; pointer-events: auto; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  color: rgba(255,255,255,0.85); font: 600 18px system-ui, sans-serif; background: rgba(40,110,255,0.28);
  border: 2px solid rgba(255,255,255,0.35); user-select: none; -webkit-user-select: none; }
#touch .b.on { background: rgba(120,180,255,0.6); }
#touch .b.small { font-size: 12px; background: rgba(255,255,255,0.14); }
`;

export function isTouchDevice(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && navigator.maxTouchPoints > 0;
}

/** Where a button is: from the window, the picture in it and the radius of a button, its middle and its radius. */
type Place = (w: number, h: number, v: Viewport, r: number) => [number, number, number];

/**
 * A side's column, from the bottom up: drop alone, left and right, the two turns, then the small ESC and OK.
 * [key, label, across (button radii from the column's middle), up (from the column's foot), size, small].
 */
const SIDE_BUTTONS: [string, string, number, number, number, boolean][] = [
  ['ArrowDown', '▼', 0, 1, 1, false],
  ['ArrowLeft', '◀', -1.1, 2.8, 1, false],
  ['ArrowRight', '▶', 1.1, 2.8, 1, false],
  ['ControlRight', '↺', -1.1, 5, 1, false],
  ['Space', '↻', 1.1, 5, 1, false],
  ['Escape', 'ESC', -1.1, 7.3, 0.75, true],
  ['Enter', 'OK', 1.1, 7.3, 0.75, true],
];

export class TouchControls {
  private root: HTMLDivElement;
  private buttons: { el: HTMLDivElement; key: TouchKey; group: 'whole' | TouchSide; place: Place }[] = [];
  private repeatTimers = new Map<HTMLDivElement, number>();
  private mode: TouchLayout = WHOLE;
  /** the two sides' columns are made (at the first match that shares the screen) */
  private sides = false;
  visible = false;
  /** a button went down (`repeat` true for the repeats while it is held, like a keyboard's) or up */
  onKey: (code: string, down: boolean, repeat: boolean) => void = () => {};

  constructor(parent: HTMLElement) {
    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);
    this.root = document.createElement('div');
    this.root.id = 'touch';
    parent.appendChild(this.root);
    // left cluster: a cross of four; right cluster: two big turn buttons, two small menu buttons; each in the
    // middle of its bar, or at the window's edge when the bar is narrower than the cluster (until 12 December
    // 2026 the left arrow was then a tenth of its radius past the edge)
    const left = (dx: number, dy: number): Place => (w, h, v, r) => {
      const cx = Math.max(r * 2.7 + EDGE, v.x / 2);
      const cy = h - r * 3.2;
      return [cx + dx * r * 1.7, cy + dy * r * 1.7, r];
    };
    const right = (dx: number, dy: number, k = 1): Place => (w, h, v, r) => {
      const cx = w - Math.max(r * 2.6 + EDGE, v.x / 2);
      const cy = h - r * 3.2;
      return [cx + dx * r * 1.5, cy + dy * r * 1.5, r * k];
    };
    this.add({ code: 'ArrowLeft', label: '◀' }, 'whole', left(-1, 0));
    this.add({ code: 'ArrowRight', label: '▶' }, 'whole', left(1, 0));
    this.add({ code: 'ArrowUp', label: '▲' }, 'whole', left(0, -1));
    this.add({ code: 'ArrowDown', label: '▼' }, 'whole', left(0, 1));
    this.add({ code: 'Space', label: '↻' }, 'whole', right(0.9, -0.2, 1.25));
    this.add({ code: 'ControlRight', label: '↺' }, 'whole', right(-0.9, 0.6, 1.25));
    this.add({ code: 'Enter', label: 'OK' }, 'whole', right(0.9, -2.6, 0.8), true);
    this.add({ code: 'Escape', label: 'ESC' }, 'whole', right(-0.9, -2.6, 0.8), true);
  }

  /** A shared screen: the same column on each side (not mirrored: left is left for both players). */
  private addSides(): void {
    this.sides = true;
    for (const side of ['left', 'right'] as const) {
      for (const [code, label, dx, dy, k, small] of SIDE_BUTTONS) {
        const place: Place = (w, h, v, r) => {
          const cx = this.sideMiddle(w, h, v, r);
          return [(side === 'left' ? cx : w - cx) + dx * r, h - r * 0.5 - dy * r, r * k];
        };
        this.add({ code: touchCode(side, code), label }, side, place, small);
      }
    }
  }

  private add(key: TouchKey, group: 'whole' | TouchSide, place: Place, small = false): void {
    const el = document.createElement('div');
    el.className = small ? 'b small' : 'b';
    el.textContent = key.label;
    el.dataset.group = group;
    this.root.appendChild(el);
    this.buttons.push({ el, key, group, place });
    const up = () => {
      if (!el.classList.contains('on')) return;
      el.classList.remove('on');
      const t = this.repeatTimers.get(el);
      if (t !== undefined) clearTimeout(t);
      this.repeatTimers.delete(el);
      this.onKey(key.code, false, false);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* a pointer that is already gone: the button still counts as pressed until its release */
      }
      el.classList.add('on');
      navigator.vibrate?.(8);
      this.onKey(key.code, true, false);
      // repeats while held, as a keyboard sends them (menus move on with them): after 400 ms, 12 a second
      const again = () => {
        this.onKey(key.code, true, true);
        this.repeatTimers.set(el, window.setTimeout(again, 83));
      };
      this.repeatTimers.set(el, window.setTimeout(again, 400));
    });
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** The buttons of the match that starts (null, and the classic pages: one player with the whole screen). */
  setLayout(mode: TouchLayout | null): void {
    this.mode = mode ?? WHOLE;
    if ((this.mode.left || this.mode.right) && !this.sides) this.addSides();
    for (const b of this.buttons) b.el.style.display = this.mode[b.group] ? '' : 'none';
  }

  show(on: boolean): void {
    this.visible = on;
    this.root.style.display = on ? 'block' : 'none';
  }

  /** The room beside a match of two on the 4:3 picture: from the window's edge to the nearest field. */
  private roomBeside(v: Viewport): number {
    return v.x + v.w * FIELD_MARGIN;
  }

  /**
   * Buttons that reach `top` above the foot of the window are beside the picture (on a phone held upright they
   * are below it, with the window's whole width to themselves).
   */
  private beside(h: number, v: Viewport, top: number): boolean {
    return v.y + v.h > h - top;
  }

  /** The radius of the buttons of a side's column. */
  private sideRadius(w: number, h: number, v: Viewport, base: number): number {
    const r = base * 0.9;
    // below the picture: half the window each; beside two fields: up to the nearest field; beside three or four
    // (the wide picture, its fields from edge to edge): no room that is nobody's field, the column is as it comes
    const room = !this.beside(h, v, r * (SIDE_HEIGHT + 0.5)) ? w / 2 : this.mode.fields === 2 ? this.roomBeside(v) : Infinity;
    return Math.max(MIN_RADIUS, Math.min(r, (room - EDGE - BORDER) / SIDE_WIDTH));
  }

  /** The middle of the left side's column, from the window's left edge (the right side mirrors it). */
  private sideMiddle(w: number, h: number, v: Viewport, r: number): number {
    const middle = !this.beside(h, v, r * (SIDE_HEIGHT + 0.5)) ? w / 4 : this.mode.fields === 2 ? this.roomBeside(v) / 2 : v.x / 2;
    return Math.max((SIDE_WIDTH * r) / 2 + EDGE, middle);
  }

  layout(w: number, h: number, v: Viewport): void {
    const base = Math.max(MIN_RADIUS, Math.min(46, Math.min(w, h) * 0.075));
    // one player beside another's field (a bot's, a gamepad's): the two clusters keep to the room the fields
    // leave, with smaller buttons, so that no corner of a field is under them (16:10 and 4:3 tablets)
    let whole = base;
    if (this.mode.fields === 2 && this.beside(h, v, base * 5.9)) whole = Math.max(MIN_RADIUS, Math.min(base, (this.roomBeside(v) - EDGE - BORDER) / WHOLE_WIDTH));
    const side = this.sideRadius(w, h, v, base);
    for (const b of this.buttons) {
      const [cx, cy, rr] = b.place(w, h, v, b.group === 'whole' ? whole : side);
      const s = b.el.style;
      s.width = s.height = `${rr * 2}px`;
      s.left = `${cx - rr}px`;
      s.top = `${cy - rr}px`;
    }
  }
}
