// Control sets: the ways one player can play (a keyboard set, a gamepad, the TV remote, the touch buttons of a
// phone, or of one side of a tablet that two players share), as in Boom Buds (src/app/controls.ts there). Keyboard sets are physical key positions
// (KeyboardEvent.code), so a set plays the same on QWERTY, AZERTY and QWERTZ keyboards, and are named by what the
// player's own keyboard prints on them. Gamepads are known by name (src/input/gamepads.ts). The sets the player
// edits or makes are kept in the browser's storage (capsule.modern.controls); Settings.dat is never touched.

import { connectedPads, padOf, padSetId, parsePadId, shortPadName, TV_REMOTE } from './gamepads.ts';

export type ControlKind = 'keys' | 'pad' | 'touch' | 'cpu';
/** A side of a touch screen that two players share. */
export type TouchSide = 'left' | 'right';

/** The six keys of a keyboard set: left, right, down (drop), turn anticlockwise, turn clockwise, up (menus). */
export const ACTIONS = ['left', 'right', 'down', 'ccw', 'cw', 'up'] as const;
export type Action = (typeof ACTIONS)[number];

export interface ControlSet {
  id: string;
  /** the player's own name for a set; '' for the built-in sets, named in the player's language */
  name: string;
  kind: ControlKind;
  /** keyboard sets: KeyboardEvent.code per action (ACTIONS order) */
  keys?: string[];
  /** gamepads: Gamepad.id and the rank among the gamepads of that name */
  padName?: string;
  padRank?: number;
  builtin?: boolean;
  /** touch buttons: the side of the screen of a player who shares it with another (none: the whole screen) */
  side?: TouchSide;
  /** a bot (src/input/cpu.ts): its difficulty, 0 Easy to 3 Hardest */
  cpu?: number;
}

/**
 * A bot is a control set too, so that a line-up, Play again and an online lobby keep it as they keep a person's
 * controls: `cpu<n>.<difficulty>`, n telling two bots of one line-up apart (cpu1.2: the first bot, Hard).
 */
const CPU_ID = /^cpu(\d)\.([0-3])$/;

export function cpuId(n: number, difficulty: number): string {
  return `cpu${n}.${difficulty}`;
}

export function cpuSet(id: string): ControlSet | null {
  const m = CPU_ID.exec(id);
  return m ? { id, name: '', kind: 'cpu', cpu: Number(m[2]) } : null;
}

/** The number of a bot (cpu<n>.d), 0 for a person's controls. */
export function cpuNumber(id: string): number {
  const m = CPU_ID.exec(id);
  return m ? Number(m[1]) : 0;
}

/**
 * Boom Buds' default keys (Erwin's rule for all his games): one player alone or the right one, the arrows with
 * `,` turning anticlockwise and `.` clockwise; the left one E S D F with A anticlockwise and Q clockwise; then
 * I J K L and the number pad for a third and fourth player (Num 0 and Num . turn, so that Num Enter stays the
 * number pad's key for the game's dialogs: src/input/players.ts).
 */
export const BUILTIN_SETS: readonly ControlSet[] = [
  { id: 'kb-arrows', name: '', kind: 'keys', keys: ['ArrowLeft', 'ArrowRight', 'ArrowDown', 'Comma', 'Period', 'ArrowUp'], builtin: true },
  { id: 'kb-esdf', name: '', kind: 'keys', keys: ['KeyS', 'KeyF', 'KeyD', 'KeyA', 'KeyQ', 'KeyE'], builtin: true },
  { id: 'kb-ijkl', name: '', kind: 'keys', keys: ['KeyJ', 'KeyL', 'KeyK', 'Semicolon', 'KeyP', 'KeyI'], builtin: true },
  { id: 'kb-numpad', name: '', kind: 'keys', keys: ['Numpad4', 'Numpad6', 'Numpad5', 'Numpad0', 'NumpadDecimal', 'Numpad8'], builtin: true },
];

export const TOUCH_SET: ControlSet = { id: 'touch', name: '', kind: 'touch' };
/**
 * Two players on one touch screen (a tablet, a car's screen): each has the buttons of one side (as Boom Buds'
 * "Touch, left side" and "Touch, right side"). A side is only for sharing: a player alone has the whole screen.
 */
export const TOUCH_SIDE_SETS: readonly ControlSet[] = [
  { id: 'touch-left', name: '', kind: 'touch', side: 'left' },
  { id: 'touch-right', name: '', kind: 'touch', side: 'right' },
];

/**
 * The code of an on-screen button (src/platform/touch.ts): the code of the key it stands for, after its side for
 * the buttons of one side of a shared screen ("left:ArrowDown").
 */
export function touchCode(side: TouchSide | undefined, code: string): string {
  return side ? `${side}:${code}` : code;
}

/** The touch set of an id (the whole screen or a side), null for any other id. */
export function touchSet(id: string): ControlSet | null {
  return id === TOUCH_SET.id ? TOUCH_SET : (TOUCH_SIDE_SETS.find((s) => s.id === id) ?? null);
}

/**
 * The controls of a line-up (control set ids) once its touch players fit one screen. `taken`: the place of the
 * player who has just chosen their controls. When that is a side of the screen, the player who had the whole
 * screen moves to the other side; and a player left alone with a side has the whole screen again.
 */
export function shareTouch(ids: readonly string[], taken = -1): string[] {
  const out = [...ids];
  const side = taken >= 0 ? touchSet(out[taken])?.side : undefined;
  if (side) {
    const other = side === 'left' ? 'touch-right' : 'touch-left';
    const whole = out.findIndex((id, i) => i !== taken && id === TOUCH_SET.id);
    if (whole >= 0 && !out.includes(other)) out[whole] = other;
  }
  const touch = out.filter((id) => touchSet(id));
  if (touch.length === 1 && touch[0] !== TOUCH_SET.id) out[out.indexOf(touch[0])] = TOUCH_SET.id;
  return out;
}

const STORE = 'capsule.modern.controls';

/** The keyboard sets of this browser: the built-in ones (as the player changed them) and the player's own. */
export class ControlPrefs {
  sets: ControlSet[];

  constructor() {
    this.sets = BUILTIN_SETS.map((s) => ({ ...s, keys: [...s.keys!] }));
    try {
      const kept = JSON.parse(localStorage.getItem(STORE) ?? 'null') as { sets?: unknown } | null;
      if (kept && Array.isArray(kept.sets)) {
        const valid = kept.sets.filter(
          (s): s is ControlSet =>
            !!s && typeof s === 'object' && typeof (s as ControlSet).id === 'string' && (s as ControlSet).kind === 'keys' && Array.isArray((s as ControlSet).keys) && (s as ControlSet).keys!.length === ACTIONS.length,
        );
        for (const s of valid) {
          const i = this.sets.findIndex((b) => b.id === s.id);
          const set: ControlSet = { id: s.id, name: typeof s.name === 'string' ? s.name.slice(0, 24) : '', kind: 'keys', keys: s.keys!.map(String), builtin: i >= 0 };
          if (i >= 0) this.sets[i] = set;
          else this.sets.push(set);
        }
      }
    } catch {
      /* no storage, or something else in it: the built-in sets */
    }
  }

  save(): void {
    try {
      localStorage.setItem(STORE, JSON.stringify({ sets: this.sets }));
    } catch {
      /* no storage: for this visit only */
    }
  }

  keySets(): ControlSet[] {
    return this.sets.filter((s) => s.kind === 'keys');
  }

  /** Change or add a keyboard set. */
  put(set: ControlSet): void {
    const i = this.sets.findIndex((s) => s.id === set.id);
    if (i >= 0) this.sets[i] = set;
    else this.sets.push(set);
    this.save();
  }

  remove(id: string): void {
    this.sets = this.sets.filter((s) => s.id !== id || s.builtin);
    this.save();
  }

  /** A built-in set back to its keys. */
  reset(id: string): void {
    const d = BUILTIN_SETS.find((s) => s.id === id);
    if (d) this.put({ ...d, keys: [...d.keys!], name: '' });
  }

  find(id: string): ControlSet | null {
    const k = this.sets.find((s) => s.id === id);
    if (k) return k;
    const pad = parsePadId(id);
    if (pad) return { id, name: '', kind: 'pad', padName: pad.name, padRank: pad.rank };
    return touchSet(id) ?? cpuSet(id);
  }

  /** The keyboard set a key belongs to (for "press a key to join"). */
  setForKey(code: string): ControlSet | null {
    return this.keySets().find((s) => s.keys!.includes(code)) ?? null;
  }
}

/** Two sets that cannot be played by two players at once. */
export function setsClash(a: ControlSet, b: ControlSet): boolean {
  if (a.id === b.id) return true;
  if (a.kind === 'keys' && b.kind === 'keys') return a.keys!.some((k) => b.keys!.includes(k));
  if (a.kind === 'touch' && b.kind === 'touch') return !a.side || !b.side || a.side === b.side;
  if (a.kind === 'cpu' && b.kind === 'cpu') return cpuNumber(a.id) === cpuNumber(b.id);
  return false;
}

export function isTvApp(): boolean {
  return typeof window !== 'undefined' && !!(window as unknown as { AndroidHost?: unknown }).AndroidHost;
}

export function isTouchOnly(): boolean {
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
}

/** Whether a set can be played here now (its gamepad connected; touch on touch screens). */
export function setHere(set: ControlSet, keyboards: boolean, touch: boolean): boolean {
  if (set.kind === 'keys') return keyboards;
  if (set.kind === 'touch') return touch;
  if (set.kind === 'cpu') return true;
  return !!padOf(set.id);
}

/**
 * Every set that can be picked here now: keyboard sets, each connected gamepad, the touch buttons. `shared`:
 * another player has touch buttons, so the two sides of the screen are offered in place of the whole of it.
 */
export function availableSets(prefs: ControlPrefs, keyboards: boolean, touch: boolean, shared = false): ControlSet[] {
  const out: ControlSet[] = keyboards ? [...prefs.keySets()] : [];
  for (const gp of connectedPads()) out.push(prefs.find(padSetId(gp))!);
  if (touch) out.push(...(shared ? TOUCH_SIDE_SETS : [TOUCH_SET]));
  return out;
}

/** A gamepad set's name: the gamepad's, numbered when several of that name are here. */
export function padSetName(set: ControlSet): string {
  if (set.padName === TV_REMOTE) return TV_REMOTE;
  const base = shortPadName(set.padName ?? 'Gamepad');
  return set.padRank ? `${base} ${set.padRank + 1}` : base;
}

// ------------------------------------------------------------------------------------- key labels

/** what the player's keyboard prints on each key (KeyboardEvent.code -> label), learnt as on the classic page */
const labels = new Map<string, string>();

function learnLabels(): void {
  try {
    const kept = JSON.parse(localStorage.getItem('capsule.keyLabels') ?? '{}') as Record<string, unknown>;
    for (const [code, label] of Object.entries(kept)) if (typeof label === 'string' && label.length === 1) labels.set(code, label);
  } catch {
    /* nothing kept */
  }
}

/** The browser's keyboard map, where it gives one (Chrome, Edge); call again when the window gets the focus. */
export function loadKeyboardLayout(): Promise<void> {
  learnLabels();
  const kb = typeof navigator !== 'undefined' ? (navigator as unknown as { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard : undefined;
  if (!kb?.getLayoutMap) return Promise.resolve();
  return kb
    .getLayoutMap()
    .then((map) => {
      for (const [code, label] of map) if (label.length === 1) labels.set(code, label);
    })
    .catch(() => {});
}

/** A key pressed alone teaches what it prints (the classic page keeps them too, under capsule.keyLabels). */
export function learnKey(e: KeyboardEvent): void {
  if (e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.key.length !== 1 || !e.code) return;
  if (/^(Key|Digit)|^(Comma|Period|Semicolon|Quote|Slash|Backslash|Bracket|Minus|Equal|Backquote|IntlBackslash)/.test(e.code)) labels.set(e.code, e.key);
}

const NAMED: Record<string, string> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Space: '␣', Enter: '⏎', NumpadEnter: 'Num ⏎',
  ShiftLeft: '⇧ L', ShiftRight: '⇧ R', ControlLeft: 'Ctrl L', ControlRight: 'Ctrl R', AltLeft: 'Alt', AltRight: 'Alt Gr',
  Tab: '⇥', Backspace: '⌫', CapsLock: '⇪', Escape: 'Esc', Insert: 'Ins', Delete: 'Del', Home: 'Home', End: 'End',
  PageUp: 'PgUp', PageDown: 'PgDn', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", BracketLeft: '[',
  BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', IntlBackslash: '<', NumpadAdd: 'Num +',
  NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .',
};

/** What is printed on the key at physical position `code` of this keyboard. */
export function keyLabel(code: string): string {
  const own = labels.get(code);
  if (own && own.trim()) return own.toUpperCase();
  if (NAMED[code]) return NAMED[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  return code;
}
