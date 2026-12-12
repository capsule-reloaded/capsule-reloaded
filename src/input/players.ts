// The players of a match on this machine, each with one control set, turned into one pad byte per player every
// frame (src/input/bits.ts). Keys count once pressed, even when they went up again before the frame (a quick tap
// between two frames is not lost), as the classic page's keyboard snapshot does.

import { ACTION_BITS, PAD_BACK, PAD_CCW, PAD_CONFIRM, PAD_CW, PAD_DOWN, PAD_LEFT, PAD_RIGHT, PAD_UP } from './bits.ts';
import { connectedPads, padBits, padOf, rebind, strayBack } from './gamepads.ts';
import { touchCode, type ControlPrefs, type ControlSet } from './sets.ts';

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

/**
 * On-screen touch buttons (src/platform/touch.ts) by the key they stand for. The buttons of one side of a shared
 * screen have the same keys, told apart by their side (touchCode): each side has its own OK and ESC.
 */
const TOUCH_BITS: Record<string, number> = {
  ArrowLeft: PAD_LEFT, ArrowRight: PAD_RIGHT, ArrowDown: PAD_DOWN, ArrowUp: PAD_UP, ControlRight: PAD_CCW, Space: PAD_CW,
  Enter: PAD_CONFIRM, Escape: PAD_BACK,
};

/**
 * Keys that work the game's dialogs for every keyboard player: Enter confirms, Esc pauses or goes back. A key that
 * a player of the match plays with (a set of one's own may use Backspace, say) is not a dialog key in that match:
 * turning a capsule never also closes a dialog.
 */
export const CONFIRM_KEYS = ['Enter', 'NumpadEnter'];
export const BACK_KEYS = ['Escape', 'Backspace'];

export class PadReader {
  readonly keys: KeyState;
  readonly touch = new KeyState();
  private readonly prefs: ControlPrefs;
  /** the control set of each player, left to right */
  sets: ControlSet[] = [];
  /** the keys the players of the match play with (never dialog keys then) */
  private playKeys = new Set<string>();
  readonly pads = new Uint8Array(4);

  constructor(prefs: ControlPrefs, keys: KeyState) {
    this.prefs = prefs;
    this.keys = keys;
  }

  /** This machine's players (control set ids, left to right). */
  setPlayers(ids: string[]): void {
    this.sets = ids.map((id) => this.prefs.find(id)).filter((s): s is ControlSet => !!s);
    this.playKeys = new Set(this.sets.flatMap((s) => (s.kind === 'keys' ? s.keys! : [])));
  }

  /** A dialog key of `list` is held (not one a player plays with). */
  private dialogKey(list: readonly string[]): boolean {
    return list.some((c) => !this.playKeys.has(c) && this.keys.held(c));
  }

  /** One player's byte now. `dialog`: one of the game's dialogs is up. */
  bitsOf(set: ControlSet, dialog: boolean, firstKeys: boolean): number {
    let bits = 0;
    if (set.kind === 'keys') {
      const k = set.keys!;
      for (let a = 0; a < ACTION_BITS.length; a++) if (k[a] && this.keys.held(k[a])) bits |= ACTION_BITS[a];
      // Enter and Esc belong to every keyboard player; the first one's byte carries them
      if (firstKeys) {
        if (this.dialogKey(CONFIRM_KEYS)) bits |= PAD_CONFIRM;
        if (this.dialogKey(BACK_KEYS)) bits |= PAD_BACK;
      }
    } else if (set.kind === 'pad') {
      const gp = padOf(set.id);
      if (gp) bits = padBits(gp, dialog);
    } else if (set.kind === 'touch') {
      for (const [code, b] of Object.entries(TOUCH_BITS)) if (this.touch.held(touchCode(set.side, code))) bits |= b;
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
    if (set.kind === 'cpu') return 0;
    let bits = 0;
    for (const [code, b] of Object.entries(TOUCH_BITS)) if (this.touch.down.has(touchCode(set.side, code))) bits |= b;
    return bits;
  }

  /** Enter and Esc of the keyboard as CONFIRM and BACK (for a machine whose players play with no keyboard set). */
  dialogBits(): number {
    return (this.dialogKey(CONFIRM_KEYS) ? PAD_CONFIRM : 0) | (this.dialogKey(BACK_KEYS) ? PAD_BACK : 0);
  }

  /** A gamepad that plays nobody asks for the pause (strayBack): the bit for the first player of this machine. */
  strayBits(sets: readonly (ControlSet | null)[], dialog: boolean): number {
    const playing = new Set<string>();
    for (const s of sets) if (s?.kind === 'pad') playing.add(s.id);
    return strayBack(playing, dialog) ? PAD_BACK : 0;
  }

  /** The pads of every player for this frame (index = player, left to right); the keys pressed are then seen. */
  read(dialog: boolean): Uint8Array {
    this.pads.fill(0);
    // a player's controller that came back under another place in the browser's list: its first press takes the
    // player back (src/input/gamepads.ts rebind)
    const padIds = this.sets.filter((s) => s.kind === 'pad').map((s) => s.id);
    if (padIds.length) for (const gp of connectedPads()) if (gp.buttons.some((b) => b.pressed)) rebind(padIds, gp);
    let firstKeys = true;
    this.sets.forEach((s, i) => {
      if (i >= this.pads.length) return;
      this.pads[i] = this.bitsOf(s, dialog, firstKeys && s.kind === 'keys');
      if (s.kind === 'keys') firstKeys = false;
    });
    // nobody plays with keys: Enter and Esc still work the dialogs, as the first player's
    if (firstKeys && this.sets.length) this.pads[0] |= this.dialogBits();
    if (this.sets.length) this.pads[0] |= this.strayBits(this.sets, dialog);
    this.keys.frameDone();
    this.touch.frameDone();
    return this.pads.subarray(0, Math.max(1, Math.min(4, this.sets.length)));
  }
}
