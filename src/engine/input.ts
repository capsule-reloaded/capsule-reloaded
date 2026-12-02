// The original's input as the game sees it (spec: engine-input-sound, sections 5 and 7).
//
// Keyboard for play: a snapshot of all keys, taken once per frame, indexed by DirectInput scan code (physical
// key positions, like KeyboardEvent.code). Menus and text entry do not use it: they get key-down and
// character messages (CapsuleApp.onKeyDown / onChar).
//
// Joysticks: two slots. The game only looks at the sign of the X and Y axes and at buttons 0, 1, 2 and the
// last one.

/** DirectInput scan codes the game's own code names. */
export const DIK = {
  ESCAPE: 0x01,
  RETURN: 0x1c,
  SPACE: 0x39,
  LEFT: 0xcb,
  RIGHT: 0xcd,
  UP: 0xc8,
  DOWN: 0xd0,
  RCONTROL: 0x9d,
} as const;

/** Windows virtual key codes the game's own code names. */
export const VK = {
  BACK: 0x08,
  RETURN: 0x0d,
  ESCAPE: 0x1b,
  LEFT: 0x25,
  UP: 0x26,
  RIGHT: 0x27,
  DOWN: 0x28,
  F12: 0x7b,
} as const;

/** CDieselInputKeyboard */
export class Keyboard {
  /** what the device reports now (the host or a test script writes it: 0x80 = down) */
  readonly device = new Uint8Array(256);
  /** this frame's snapshot */
  readonly state = new Uint8Array(256);
  /** game time of the snapshot, milliseconds */
  time = 0;

  /** Update: take the frame's snapshot. */
  update(nowMs: number): void {
    this.state.set(this.device);
    this.time = nowMs;
  }

  /** IsKeyDown: the key was down at this frame's snapshot. */
  isKeyDown(code: number): number {
    if (code < 0 || code >= 256) return 0;
    return this.state[code] & 0x80 ? 1 : 0;
  }
}

/** What the game reads of a DirectInput joystick state (DIJOYSTATE2). */
export interface JoyState {
  /** -100..100, 0 inside the dead zone; negative = left */
  lX: number;
  /** -100..100; negative = up */
  lY: number;
  /** non-zero = pressed, DirectInput button order */
  buttons: Uint8Array;
}

/** CDieselInputJoystick */
export class Joystick {
  /** what the device reports now (written by the host); `connected` false = unplugged */
  connected = false;
  readonly device: JoyState = { lX: 0, lY: 0, buttons: new Uint8Array(128) };
  buttonCount = 0;
  /** this frame's snapshot */
  readonly state: JoyState = { lX: 0, lY: 0, buttons: new Uint8Array(128) };

  /** Update: 1 when the device answered. */
  update(_nowMs: number): number {
    if (!this.connected) return 12;
    this.state.lX = this.device.lX;
    this.state.lY = this.device.lY;
    this.state.buttons.set(this.device.buttons);
    return 1;
  }

  /** The application zeroes the state of a joystick that did not answer. */
  clear(): void {
    this.state.lX = 0;
    this.state.lY = 0;
    this.state.buttons.fill(0);
  }

  /** GetState */
  getState(): JoyState {
    return this.state;
  }
}
