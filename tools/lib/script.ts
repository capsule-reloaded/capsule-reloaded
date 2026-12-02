// Scripts that drive a session frame by frame: the same JSON files drive the original game under the reference
// rig (tools/ref/rig.py, which has the same compiler in Python) and the remake (tools/dev/replay.ts, tests).
//
//   { "name": "...", "seed": 1, "settings": "fresh" | "keep" | "<file>", "steps": [ ["wait", 120], ["shot", "a"], ["tap", "RETURN"], ... ] }
//
//   wait N            let N frames pass
//   shot NAME         keep the frame being drawn now as NAME.png
//   tap KEY [N]       press KEY, hold it for N frames (default 2), release, then one more frame
//   down KEY / up KEY
//   repeat KEY N      N more key-down messages, one a frame (what the system sends while a key is held)
//   text STRING       type the characters
//   state KEY 0|1, key KEY, char C    one half of a key press alone (held state / key-down message / character)
//   every N NAME COUNT   COUNT shots, one every N frames, named NAME-000...
//   cheats 0|1        switch the game's cheat flag (nothing in the game sets it; its cheat keys then work)
//
// A real key press does two things, and the game uses both: the keyboard reports the key as held (play reads
// this, by DirectInput scan code), and the system delivers a key-down message with a virtual key code and, for
// printable keys, a character (menus read these).

export type Step = [string, ...(string | number)[]];

export interface Script {
  name: string;
  seed?: number;
  /** "fresh": no Settings.dat (first run); "keep": the installed game's file; or a path */
  settings?: string;
  about?: string;
  steps: Step[];
  [key: string]: unknown;
}

/** DirectInput keyboard scan codes (DIK_*) by the names scripts use. */
export const DIK: Record<string, number> = {
  ESCAPE: 0x01, '1': 0x02, '2': 0x03, '3': 0x04, '4': 0x05, '5': 0x06, '6': 0x07, '7': 0x08, '8': 0x09, '9': 0x0a, '0': 0x0b,
  MINUS: 0x0c, EQUALS: 0x0d, BACK: 0x0e, TAB: 0x0f, Q: 0x10, W: 0x11, E: 0x12, R: 0x13, T: 0x14, Y: 0x15, U: 0x16, I: 0x17,
  O: 0x18, P: 0x19, LBRACKET: 0x1a, RBRACKET: 0x1b, RETURN: 0x1c, LCONTROL: 0x1d, A: 0x1e, S: 0x1f, D: 0x20, F: 0x21, G: 0x22,
  H: 0x23, J: 0x24, K: 0x25, L: 0x26, SEMICOLON: 0x27, APOSTROPHE: 0x28, GRAVE: 0x29, LSHIFT: 0x2a, BACKSLASH: 0x2b, Z: 0x2c,
  X: 0x2d, C: 0x2e, V: 0x2f, B: 0x30, N: 0x31, M: 0x32, COMMA: 0x33, PERIOD: 0x34, SLASH: 0x35, RSHIFT: 0x36, MULTIPLY: 0x37,
  LMENU: 0x38, SPACE: 0x39, CAPITAL: 0x3a, F1: 0x3b, F2: 0x3c, F3: 0x3d, F4: 0x3e, F5: 0x3f, F6: 0x40, F7: 0x41, F8: 0x42,
  F9: 0x43, F10: 0x44, NUMLOCK: 0x45, SCROLL: 0x46, NUMPAD7: 0x47, NUMPAD8: 0x48, NUMPAD9: 0x49, SUBTRACT: 0x4a, NUMPAD4: 0x4b,
  NUMPAD5: 0x4c, NUMPAD6: 0x4d, ADD: 0x4e, NUMPAD1: 0x4f, NUMPAD2: 0x50, NUMPAD3: 0x51, NUMPAD0: 0x52, DECIMAL: 0x53,
  F11: 0x57, F12: 0x58, NUMPADENTER: 0x9c, RCONTROL: 0x9d, DIVIDE: 0xb5, RMENU: 0xb8, HOME: 0xc7, UP: 0xc8, PRIOR: 0xc9,
  LEFT: 0xcb, RIGHT: 0xcd, END: 0xcf, DOWN: 0xd0, NEXT: 0xd1, INSERT: 0xd2, DELETE: 0xd3,
};

/** Windows virtual key code and the character of the key's message, if any. */
export const VKEY: Record<string, [number, number | null]> = {
  ESCAPE: [0x1b, 0x1b], RETURN: [0x0d, 0x0d], SPACE: [0x20, 0x20], BACK: [0x08, 0x08], TAB: [0x09, 0x09],
  LEFT: [0x25, null], UP: [0x26, null], RIGHT: [0x27, null], DOWN: [0x28, null], PRIOR: [0x21, null], NEXT: [0x22, null],
  END: [0x23, null], HOME: [0x24, null], INSERT: [0x2d, null], DELETE: [0x2e, null], LSHIFT: [0x10, null], RSHIFT: [0x10, null],
  LCONTROL: [0x11, null], RCONTROL: [0x11, null], LMENU: [0x12, null], RMENU: [0x12, null], MINUS: [0xbd, 0x2d],
  EQUALS: [0xbb, 0x3d], COMMA: [0xbc, 0x2c], PERIOD: [0xbe, 0x2e], SLASH: [0xbf, 0x2f], SEMICOLON: [0xba, 0x3b],
  APOSTROPHE: [0xde, 0x27], NUMPADENTER: [0x0d, 0x0d], ADD: [0x6b, 0x2b], SUBTRACT: [0x6d, 0x2d], MULTIPLY: [0x6a, 0x2a],
  DIVIDE: [0x6f, 0x2f], DECIMAL: [0x6e, 0x2e],
};
for (const c of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') VKEY[c] = [c.charCodeAt(0), c.toLowerCase().charCodeAt(0)];
for (const c of '0123456789') {
  VKEY[c] = [c.charCodeAt(0), c.charCodeAt(0)];
  VKEY['NUMPAD' + c] = [0x60 + Number(c), c.charCodeAt(0)];
}
for (let i = 1; i <= 12; i++) VKEY['F' + i] = [0x6f + i, null];

export interface Compiled {
  /** frame -> [scan code, down] changes of the held state */
  keys: Map<number, [number, number][]>;
  /** frame -> [kind, code]: kind 0 key-down message (virtual key), 1 character */
  msgs: Map<number, [number, number][]>;
  /** frame -> shot name */
  shots: Map<number, string>;
  /** frame -> value of the cheat flag set before that frame */
  cheats: Map<number, number>;
  /** the run ends after this frame */
  last: number;
}

export function compileScript(script: Script): Compiled {
  const keys = new Map<number, [number, number][]>();
  const msgs = new Map<number, [number, number][]>();
  const shots = new Map<number, string>();
  const cheats = new Map<number, number>();
  let f = Number(script.start ?? 0);
  const push = <T>(m: Map<number, T[]>, frame: number, v: T) => {
    const list = m.get(frame);
    if (list) list.push(v);
    else m.set(frame, [v]);
  };
  const dik = (key: string) => {
    const v = DIK[key.toUpperCase()];
    if (v === undefined) throw new Error(`unknown key ${key}`);
    return v;
  };
  const state = (frame: number, key: string, down: boolean) => push(keys, frame, [dik(key), down ? 1 : 0]);
  const message = (frame: number, key: string, withChar = true) => {
    const v = VKEY[key.toUpperCase()];
    if (!v) throw new Error(`unknown key ${key}`);
    push(msgs, frame, [0, v[0]]);
    if (withChar && v[1] !== null) push(msgs, frame, [1, v[1]]);
  };
  for (const step of script.steps) {
    const op = step[0];
    if (op === 'wait') f += Number(step[1]);
    else if (op === 'shot') shots.set(f, String(step[1]));
    else if (op === 'tap') {
      const hold = step.length > 2 ? Number(step[2]) : 2;
      state(f, String(step[1]), true);
      message(f, String(step[1]));
      state(f + hold, String(step[1]), false);
      f += hold + 1;
    } else if (op === 'down') {
      state(f, String(step[1]), true);
      message(f, String(step[1]));
    } else if (op === 'up') state(f, String(step[1]), false);
    else if (op === 'state') state(f, String(step[1]), !!step[2]);
    else if (op === 'key') message(f, String(step[1]), false);
    else if (op === 'char') push(msgs, f, [1, typeof step[1] === 'number' ? step[1] : String(step[1]).charCodeAt(0)]);
    else if (op === 'repeat') {
      for (let i = 0; i < Number(step[2]); i++) {
        message(f, String(step[1]));
        f += 1;
      }
    } else if (op === 'text') {
      for (const ch of String(step[1])) {
        const name = ch === ' ' ? 'SPACE' : ch.toUpperCase();
        state(f, name, true);
        push(msgs, f, [0, VKEY[name][0]]);
        push(msgs, f, [1, ch.charCodeAt(0)]);
        state(f + 2, name, false);
        f += 4;
      }
    } else if (op === 'every') {
      const n = Number(step[1]);
      const count = Number(step[3]);
      for (let i = 0; i < count; i++) {
        shots.set(f, `${step[2]}-${String(i).padStart(3, '0')}`);
        f += n;
      }
    } else if (op === 'cheats') cheats.set(f, step[1] ? 1 : 0);
    else if (op === 'peek' || op === 'poke') {
      /* reference rig only */
    } else throw new Error(`unknown step ${JSON.stringify(step)}`);
  }
  return { keys, msgs, shots, cheats, last: f + 2 };
}
