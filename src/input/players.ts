// The players of a match on this machine, each with one control set, turned into one pad byte per player every
// frame (src/input/bits.ts). Keys count once pressed, even when they went up again before the frame (a quick tap
// between two frames is not lost), as the classic page's keyboard snapshot does.

import { ACTION_BITS, PAD_BACK, PAD_CCW, PAD_CONFIRM, PAD_CW, PAD_DOWN, PAD_LEFT, PAD_RIGHT, PAD_UP } from './bits.ts';
import { padBits, padOf } from './gamepads.ts';
import type { ControlPrefs, ControlSet } from './sets.ts';

/** The keys held now, and the keys pressed since the last frame took them. */
export class KeyState {
  readonly down = new Set<string>();
  private readonly latched = new Set<string>();

  press(code: string): void {
    if (!this.down.has(code)) this.latched.add(code);
    this.down.add(code);
  }

  release(code: string): void {
    this.down.delete(code);
  }

  clear(): void {
    this.down.clear();
    this.latched.clear();
  }

  held(code: string): boolean {
    return this.down.has(code) || this.latched.has(code);
  }

  /** After a frame: what was pressed has been seen. */
  frameDone(): void {
    this.latched.clear();
  }
}

/** On-screen touch buttons (src/platform/touch.ts) by the key they stand for. */
const TOUCH_BITS: Record<string, number> = {
  ArrowLeft: PAD_LEFT, ArrowRight: PAD_RIGHT, ArrowDown: PAD_DOWN, ArrowUp: PAD_UP, ControlRight: PAD_CCW, Space: PAD_CW,
  Enter: PAD_CONFIRM, Escape: PAD_BACK,
};

/** Keys that work the game's dialogs for every keyboard player: Enter confirms, Esc pauses or goes back. */
const CONFIRM_KEYS = ['Enter', 'NumpadEnter'];
const BACK_KEYS = ['Escape', 'Backspace'];

export class PadReader {
  readonly keys: KeyState;
  readonly touch = new KeyState();
  private readonly prefs: ControlPrefs;
  /** the control set of each player, left to right */
  sets: ControlSet[] = [];
  readonly pads = new Uint8Array(4);

  constructor(prefs: ControlPrefs, keys: KeyState) {
    this.prefs = prefs;
    this.keys = keys;
  }

  setPlayers(ids: string[]): void {
    this.sets = ids.map((id) => this.prefs.find(id)).filter((s): s is ControlSet => !!s);
  }

  /** One player's byte now. `dialog`: one of the game's dialogs is up. */
  bitsOf(set: ControlSet, dialog: boolean, firstKeys: boolean): number {
    let bits = 0;
    if (set.kind === 'keys') {
      const k = set.keys!;
      for (let a = 0; a < ACTION_BITS.length; a++) if (k[a] && this.keys.held(k[a])) bits |= ACTION_BITS[a];
      // Enter and Esc belong to every keyboard player; the first one's byte carries them
      if (firstKeys) {
        if (CONFIRM_KEYS.some((c) => this.keys.held(c))) bits |= PAD_CONFIRM;
        if (BACK_KEYS.some((c) => this.keys.held(c))) bits |= PAD_BACK;
      }
    } else if (set.kind === 'pad') {
      const gp = padOf(set.id);
      if (gp) bits = padBits(gp, dialog);
    } else if (set.kind === 'touch') {
      for (const [code, b] of Object.entries(TOUCH_BITS)) if (this.touch.held(code)) bits |= b;
    }
    return bits;
  }

  /** What a set's player holds right now (the menus' button test): keys down now, not the presses kept for a frame. */
  liveBits(set: ControlSet): number {
    if (set.kind === 'keys') {
      let bits = 0;
      const k = set.keys!;
      for (let a = 0; a < ACTION_BITS.length; a++) if (k[a] && this.keys.down.has(k[a])) bits |= ACTION_BITS[a];
      return bits;
    }
    if (set.kind === 'pad') {
      const gp = padOf(set.id);
      return gp ? padBits(gp, false) : 0;
    }
    let bits = 0;
    for (const [code, b] of Object.entries(TOUCH_BITS)) if (this.touch.down.has(code)) bits |= b;
    return bits;
  }

  /** The pads of every player for this frame (index = player, left to right); the keys pressed are then seen. */
  read(dialog: boolean): Uint8Array {
    this.pads.fill(0);
    let firstKeys = true;
    this.sets.forEach((s, i) => {
      if (i >= this.pads.length) return;
      this.pads[i] = this.bitsOf(s, dialog, firstKeys && s.kind === 'keys');
      if (s.kind === 'keys') firstKeys = false;
    });
    // nobody plays with keys: Enter and Esc still work the dialogs, as the first player's
    if (firstKeys && this.sets.length) {
      if (CONFIRM_KEYS.some((c) => this.keys.held(c))) this.pads[0] |= PAD_CONFIRM;
      if (BACK_KEYS.some((c) => this.keys.held(c))) this.pads[0] |= PAD_BACK;
    }
    this.keys.frameDone();
    this.touch.frameDone();
    return this.pads.subarray(0, Math.max(1, Math.min(4, this.sets.length)));
  }
}
