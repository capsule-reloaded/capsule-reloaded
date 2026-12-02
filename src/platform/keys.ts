// Keyboard codes. The game knows keys in two ways, as the Windows original did: by DirectInput scan code
// (physical key position, what play polls and what the key settings store) and by Windows virtual key code and
// character (what menus and text entry receive). A browser's KeyboardEvent.code is a physical position too.

/** KeyboardEvent.code -> DirectInput scan code (DIK_*) */
const CODE_TO_DIK: Record<string, number> = {
  Escape: 0x01, Digit1: 0x02, Digit2: 0x03, Digit3: 0x04, Digit4: 0x05, Digit5: 0x06, Digit6: 0x07, Digit7: 0x08,
  Digit8: 0x09, Digit9: 0x0a, Digit0: 0x0b, Minus: 0x0c, Equal: 0x0d, Backspace: 0x0e, Tab: 0x0f,
  KeyQ: 0x10, KeyW: 0x11, KeyE: 0x12, KeyR: 0x13, KeyT: 0x14, KeyY: 0x15, KeyU: 0x16, KeyI: 0x17, KeyO: 0x18, KeyP: 0x19,
  BracketLeft: 0x1a, BracketRight: 0x1b, Enter: 0x1c, ControlLeft: 0x1d,
  KeyA: 0x1e, KeyS: 0x1f, KeyD: 0x20, KeyF: 0x21, KeyG: 0x22, KeyH: 0x23, KeyJ: 0x24, KeyK: 0x25, KeyL: 0x26,
  Semicolon: 0x27, Quote: 0x28, Backquote: 0x29, ShiftLeft: 0x2a, Backslash: 0x2b,
  KeyZ: 0x2c, KeyX: 0x2d, KeyC: 0x2e, KeyV: 0x2f, KeyB: 0x30, KeyN: 0x31, KeyM: 0x32,
  Comma: 0x33, Period: 0x34, Slash: 0x35, ShiftRight: 0x36, NumpadMultiply: 0x37, AltLeft: 0x38, Space: 0x39,
  CapsLock: 0x3a, F1: 0x3b, F2: 0x3c, F3: 0x3d, F4: 0x3e, F5: 0x3f, F6: 0x40, F7: 0x41, F8: 0x42, F9: 0x43, F10: 0x44,
  NumLock: 0x45, ScrollLock: 0x46, Numpad7: 0x47, Numpad8: 0x48, Numpad9: 0x49, NumpadSubtract: 0x4a,
  Numpad4: 0x4b, Numpad5: 0x4c, Numpad6: 0x4d, NumpadAdd: 0x4e, Numpad1: 0x4f, Numpad2: 0x50, Numpad3: 0x51,
  Numpad0: 0x52, NumpadDecimal: 0x53, IntlBackslash: 0x56, F11: 0x57, F12: 0x58, NumpadEnter: 0x9c,
  ControlRight: 0x9d, NumpadDivide: 0xb5, AltRight: 0xb8, Home: 0xc7, ArrowUp: 0xc8, PageUp: 0xc9,
  ArrowLeft: 0xcb, ArrowRight: 0xcd, End: 0xcf, ArrowDown: 0xd0, PageDown: 0xd1, Insert: 0xd2, Delete: 0xd3,
  MetaLeft: 0xdb, MetaRight: 0xdc, ContextMenu: 0xdd,
};

/** DirectInput scan code -> KeyboardEvent.code (the first code that has it) */
const DIK_TO_CODE: Record<number, string> = {};
for (const [code, dik] of Object.entries(CODE_TO_DIK)) if (!(dik in DIK_TO_CODE)) DIK_TO_CODE[dik] = code;

/** KeyboardEvent.code -> Windows virtual key code */
const CODE_TO_VK: Record<string, number> = {
  Backspace: 0x08, Tab: 0x09, Enter: 0x0d, NumpadEnter: 0x0d, ShiftLeft: 0x10, ShiftRight: 0x10, ControlLeft: 0x11,
  ControlRight: 0x11, AltLeft: 0x12, AltRight: 0x12, Pause: 0x13, CapsLock: 0x14, Escape: 0x1b, Space: 0x20,
  PageUp: 0x21, PageDown: 0x22, End: 0x23, Home: 0x24, ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28,
  Insert: 0x2d, Delete: 0x2e, NumpadMultiply: 0x6a, NumpadAdd: 0x6b, NumpadSubtract: 0x6d, NumpadDecimal: 0x6e,
  NumpadDivide: 0x6f, Semicolon: 0xba, Equal: 0xbb, Comma: 0xbc, Minus: 0xbd, Period: 0xbe, Slash: 0xbf,
  Backquote: 0xc0, BracketLeft: 0xdb, Backslash: 0xdc, BracketRight: 0xdd, Quote: 0xde,
};
for (let i = 0; i < 26; i++) CODE_TO_VK['Key' + String.fromCharCode(65 + i)] = 65 + i;
for (let i = 0; i < 10; i++) {
  CODE_TO_VK['Digit' + i] = 48 + i;
  CODE_TO_VK['Numpad' + i] = 0x60 + i;
}
for (let i = 1; i <= 12; i++) CODE_TO_VK['F' + i] = 0x6f + i;

/** KeyboardEvent.key -> code, for devices that send no `code` (a TV's built-in remote keys) */
const KEY_TO_CODE: Record<string, string> = {
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Enter: 'Enter',
  Escape: 'Escape', Backspace: 'Backspace', Tab: 'Tab', ' ': 'Space', GoBack: 'Escape', BrowserBack: 'Escape',
};

/** The physical key of an event ('' when it cannot be told). */
export function codeOf(e: KeyboardEvent): string {
  return e.code || KEY_TO_CODE[e.key] || '';
}

export function dikOf(code: string): number {
  return CODE_TO_DIK[code] ?? 0;
}

/** The physical key of a DirectInput scan code ('' when none). */
export function codeOfDik(dik: number): string {
  return DIK_TO_CODE[dik] ?? '';
}

/** Keys that print a character, which depends on the keyboard's layout (the keys of a keyboard map). */
export function printsCharacter(code: string): boolean {
  return /^(Key[A-Z]|Digit[0-9]|Backquote|Backslash|BracketLeft|BracketRight|Comma|Equal|IntlBackslash|IntlRo|IntlYen|Minus|Period|Quote|Semicolon|Slash)$/.test(code);
}

export function vkOf(code: string): number {
  return CODE_TO_VK[code] ?? 0;
}

/** The character a key press delivers (WM_CHAR), or 0: printable Latin-1 characters, Enter, Backspace, Escape, Tab. */
export function charOf(e: KeyboardEvent): number {
  if (e.ctrlKey || e.altKey || e.metaKey) return 0;
  if (e.key.length === 1) {
    const c = e.key.charCodeAt(0);
    return c >= 32 && c <= 255 ? c : 0;
  }
  switch (e.key) {
    case 'Enter':
      return 13;
    case 'Backspace':
      return 8;
    case 'Escape':
      return 27;
    case 'Tab':
      return 9;
    default:
      return 0;
  }
}
