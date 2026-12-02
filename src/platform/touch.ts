// On-screen controls for phones and tablets, in the bars left and right of the 4:3 picture (over its edges
// when there are no bars). Left: the four directions. Right: the two turn buttons, Enter and Esc.
//
// Each button acts as a keyboard key does in the original: in play, the directions and the two turn buttons are
// the keys of the first key set whatever keys it is set to; in menus, up / down move, OK is Enter and ESC goes
// back.

import type { Viewport } from './display.ts';

export interface TouchKey {
  /** KeyboardEvent.code of the key this button stands for */
  code: string;
  label: string;
}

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

export class TouchControls {
  private root: HTMLDivElement;
  private buttons: { el: HTMLDivElement; key: TouchKey; place: (w: number, h: number, v: Viewport, r: number) => [number, number, number] }[] = [];
  private repeatTimers = new Map<HTMLDivElement, number>();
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
    // left cluster: a cross of four; right cluster: two big turn buttons, two small menu buttons
    const left = (dx: number, dy: number) => (w: number, h: number, v: Viewport, r: number): [number, number, number] => {
      const cx = Math.max(r * 2.6, v.x / 2);
      const cy = h - r * 3.2;
      return [cx + dx * r * 1.7, cy + dy * r * 1.7, r];
    };
    const right = (dx: number, dy: number, k = 1) => (w: number, h: number, v: Viewport, r: number): [number, number, number] => {
      const cx = w - Math.max(r * 2.6, v.x / 2);
      const cy = h - r * 3.2;
      return [cx + dx * r * 1.5, cy + dy * r * 1.5, r * k];
    };
    this.add({ code: 'ArrowLeft', label: '◀' }, left(-1, 0));
    this.add({ code: 'ArrowRight', label: '▶' }, left(1, 0));
    this.add({ code: 'ArrowUp', label: '▲' }, left(0, -1));
    this.add({ code: 'ArrowDown', label: '▼' }, left(0, 1));
    this.add({ code: 'Space', label: '↻' }, right(0.9, -0.2, 1.25));
    this.add({ code: 'ControlRight', label: '↺' }, right(-0.9, 0.6, 1.25));
    this.add({ code: 'Enter', label: 'OK' }, right(0.9, -2.6, 0.8), true);
    this.add({ code: 'Escape', label: 'ESC' }, right(-0.9, -2.6, 0.8), true);
  }

  private add(key: TouchKey, place: (w: number, h: number, v: Viewport, r: number) => [number, number, number], small = false): void {
    const el = document.createElement('div');
    el.className = small ? 'b small' : 'b';
    el.textContent = key.label;
    this.root.appendChild(el);
    this.buttons.push({ el, key, place });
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

  show(on: boolean): void {
    this.visible = on;
    this.root.style.display = on ? 'block' : 'none';
  }

  layout(w: number, h: number, v: Viewport): void {
    const r = Math.max(22, Math.min(46, Math.min(w, h) * 0.075));
    for (const b of this.buttons) {
      const [cx, cy, rr] = b.place(w, h, v, r);
      const s = b.el.style;
      s.width = s.height = `${rr * 2}px`;
      s.left = `${cx - rr}px`;
      s.top = `${cy - rr}px`;
    }
  }
}
