// GetKeyName (spec: engine-input-sound section 6): the label the controls screen shows for a
// DirectInput scan code. The labels are the original's, including its four wrong ones (0x27 and 0x2B both show
// a backslash, 0x28 a colon, 0x29 an apostrophe).

const UNKNOWN = 'Unknown key.';

const NAMES: Record<number, string> = {
  0x01: 'ESC',
  0x0c: '-',
  0x0d: '=',
  0x0e: 'BACKSPACE',
  0x0f: 'TAB',
  0x1a: '[',
  0x1b: ']',
  0x1c: 'ENTER',
  0x1d: 'L CONTROL',
  0x27: '\\',
  0x28: ':',
  0x29: "'",
  0x2a: 'L SHIFT',
  0x2b: '\\',
  0x33: ',',
  0x34: '.',
  0x35: '/',
  0x36: 'R SHIFT',
  0x37: 'NUMPAD *',
  0x38: 'L ALT',
  0x39: 'SPACE',
  0x3a: 'CAPS LOCK',
  0x45: 'NUMLOCK',
  0x46: 'SCROLL LOCK',
  0x47: 'NUMPAD 7',
  0x48: 'NUMPAD 8',
  0x49: 'NUMPAD 9',
  0x4a: 'NUMPAD -',
  0x4b: 'NUMPAD 4',
  0x4c: 'NUMPAD 5',
  0x4d: 'NUMPAD 6',
  0x4e: 'NUMPAD +',
  0x4f: 'NUMPAD 1',
  0x50: 'NUMPAD 2',
  0x51: 'NUMPAD 3',
  0x52: 'NUMPAD 0',
  0x53: 'NUMPAD .',
  0x57: 'F11',
  0x58: 'F12',
  0x64: 'F13',
  0x65: 'F14',
  0x66: 'F15',
  0x9c: 'NUMPAD ENTER',
  0x9d: 'R CONTROL',
  0xb5: 'NUMPAD /',
  0xb8: 'R ALT',
  0xc7: 'HOME',
  0xc8: 'ARROW UP',
  0xc9: 'PAGEUP',
  0xcb: 'ARROW LEFT',
  0xcd: 'ARROW RIGHT',
  0xcf: 'END',
  0xd0: 'ARROW DOWN',
  0xd1: 'PAGEDOWN',
  0xd2: 'INSERT',
  0xd3: 'DELETE',
  0xdb: 'L WIN',
  0xdc: 'R WIN',
  0xdd: 'APPS KEY',
};

// the rows of the keyboard whose labels are their letters and digits
const ROWS: [number, string][] = [
  [0x02, '1234567890'],
  [0x10, 'QWERTYUIOP'],
  [0x1e, 'ASDFGHJKL'],
  [0x2c, 'ZXCVBNM'],
];
for (const [first, keys] of ROWS) for (let i = 0; i < keys.length; i++) NAMES[first + i] = keys[i];
for (let i = 1; i <= 10; i++) NAMES[0x3a + i] = 'F' + i;

/** The original's name of the key with DirectInput scan code `code`; "Unknown key." for a code without one. */
export function keyName(code: number): string {
  return NAMES[code] ?? UNKNOWN;
}

/**
 * The correction `keyCapture`: the three keys right of L that the original names wrongly get the names of
 * their place on the keyboard (as all the others have: the names are those of a US keyboard), the key beside
 * the left Shift of European keyboards gets one, and a key without a name shows its number.
 */
const CORRECTED: Record<number, string> = {
  0x27: ';',
  0x28: "'",
  0x29: '`',
  0x56: '<',
};

export function keyNameCorrected(code: number): string {
  return CORRECTED[code] ?? NAMES[code] ?? `KEY ${code}`;
}
