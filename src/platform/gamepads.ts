// Gamepads as the game's two joysticks.
//
// The original read DirectInput joysticks: only the sign of the X and Y axes, and buttons 0, 1 and 2
// (spec: engine-input-sound 7). In play: left / right move, down drops, button 0 and button 1 turn the
// capsule (clockwise and anticlockwise; the other way round with the correction `boomBudsControls`, so that A
// turns anticlockwise as Boom Buds' bomb key does); button 2 is Esc (pause). In menus and dialogs: up / down,
// button 0 = Enter, button 1 = Esc.
// A modern gamepad (standard mapping) is presented that way:
//
//   d-pad or left stick   the axes (a stick counts once pushed half way)
//   A, X, RB              button 0 (with `boomBudsControls`: A, X, LB)
//   B, Y, LB              button 1 (with `boomBudsControls`: B, Y, RB)
//   Start, Select         button 2
// so that a bumper turns the capsule its own way: the right one clockwise, the left one anticlockwise.
//
// The first gamepad is joystick 1, the second joystick 2. A TV remote (the Android TV app presents it as a
// gamepad named "TV remote") shares joystick 1 with the first gamepad, so that one player can use either.
//
// In a two-player game:
//   - the remote is the controller of the player no gamepad plays for, when there is one: a remote and one
//     gamepad are then enough for two players;
//   - the first gamepad plays the left field, "PLAYER 1", and the second the right field, "PLAYER 2". The
//     original has it the other way round: its joystick 1 plays the right field. So the two joysticks are
//     handed to the game crossed (`firstPadLeft`; false gives the original's assignment).

import type { Joystick } from '../engine/input.ts';

const STICK = 0.5;
export const REMOTE_ID = 'TV remote';

interface Reading {
  lX: number;
  lY: number;
  b0: boolean;
  b1: boolean;
  b2: boolean;
}

/** `leftBumper`: the joystick button the left bumper (LB) is, the right one being the other. */
function read(gp: Gamepad, leftBumper: number): Reading {
  const b = (n: number) => !!gp.buttons[n]?.pressed;
  const [lb, rb] = [b(4), b(5)];
  const ax = gp.axes[0] ?? 0;
  const ay = gp.axes[1] ?? 0;
  let lX = 0;
  let lY = 0;
  if (b(14) || ax < -STICK) lX = -100;
  else if (b(15) || ax > STICK) lX = 100;
  if (b(12) || ay < -STICK) lY = -100;
  else if (b(13) || ay > STICK) lY = 100;
  return { lX, lY, b0: b(0) || b(2) || (leftBumper === 0 ? lb : rb), b1: b(1) || b(3) || (leftBumper === 0 ? rb : lb), b2: b(9) || b(8) };
}

function merge(a: Reading | null, c: Reading): Reading {
  if (!a) return c;
  return { lX: a.lX || c.lX, lY: a.lY || c.lY, b0: a.b0 || c.b0, b1: a.b1 || c.b1, b2: a.b2 || c.b2 };
}

/** True while any button of any gamepad is held (a press counts as a gesture that may start sound). */
export function anyPadButton(): boolean {
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) if (gp && gp.connected && gp.buttons.some((x) => x.pressed)) return true;
  return false;
}

/** What is remembered of a gamepad between frames for the menus, per slot. */
interface Latch {
  lY: number;
  b0: boolean;
  b1: boolean;
  b2: boolean;
  /** the stick and the buttons as they were at the last frame */
  wasY: number;
  was0: boolean;
  was1: boolean;
  was2: boolean;
  /** the game's sample time when the latch was last cleared */
  sample: number;
}
let crossed = false;
const latches: Latch[] = [0, 1].map(() => ({ lY: 0, b0: false, b1: false, b2: false, wasY: 0, was0: false, was1: false, was2: false, sample: -1 }));

/**
 * Write the connected gamepads into the game's two joystick slots. Call once per game frame, before it.
 *
 * `nav` describes the game's menus and dialogs. There the game looks at a joystick only about ten times a
 * second (as the original does: at each look, up, down and the buttons become key presses). Left as it is, a
 * quick tap can fall between two looks and be lost, and a button held a little longer is taken as several
 * presses and runs through several screens. So while `nav.wanted` is true:
 *   - a direction or button press is kept until the game has looked once (`nav.sampleTime[i]` changes then);
 *   - a button counts once per press, however long it is held; up and down repeat while held, as before.
 * In play the game reads the joystick every frame and gets it as it is.
 *
 * `twoPlayers`: a two-player game is on; `firstPadLeft`: the first gamepad then plays the left field (see the
 * top of this file for both). `leftBumper`: the joystick button of the left bumper, 1 as in the original (button 1
 * turns anticlockwise there), 0 with `boomBudsControls` (button 0 turns anticlockwise).
 */
export function pollGamepads(joystick: [Joystick, Joystick], nav?: { wanted: boolean; sampleTime: number[] }, twoPlayers = false, firstPadLeft = true, leftBumper = 1): void {
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
  const slots: (Reading | null)[] = [null, null];
  let next = 0;
  let remote: Reading | null = null;
  for (const gp of pads) {
    if (!gp || !gp.connected) continue;
    if (gp.id === REMOTE_ID) remote = merge(remote, read(gp, leftBumper));
    else if (next < 2) slots[next++] = read(gp, leftBumper);
  }
  if (remote) {
    const own = twoPlayers && next < 2 ? next : 0;
    slots[own] = merge(slots[own], remote);
  }
  // the game's joystick 1 plays the right field: cross them when the first gamepad is to play the left one
  const cross = twoPlayers && firstPadLeft;
  if (cross) slots.reverse();
  if (cross !== crossed) {
    // what is remembered of each controller follows it to its new joystick, so that a button still held
    // while a two-player game starts or ends is not taken for a new press
    latches.reverse();
    crossed = cross;
  }
  for (let i = 0; i < 2; i++) {
    const j = joystick[i];
    let r = slots[i];
    const L = latches[i];
    const raw = r;
    if (nav && nav.wanted && r) {
      if (nav.sampleTime[i] !== L.sample) {
        // the game has looked since: what was kept has been seen
        L.lY = 0;
        L.b0 = L.b1 = L.b2 = false;
        L.sample = nav.sampleTime[i];
      }
      // a press is kept from the moment it begins; one that is still held when the game looks counts by itself
      if (r.lY !== 0 && r.lY !== L.wasY) L.lY = r.lY;
      if (r.b0 && !L.was0) L.b0 = true;
      if (r.b1 && !L.was1) L.b1 = true;
      if (r.b2 && !L.was2) L.b2 = true;
      r = { lX: r.lX, lY: r.lY || L.lY, b0: L.b0, b1: L.b1, b2: L.b2 };
    } else {
      L.lY = 0;
      L.b0 = L.b1 = L.b2 = false;
      L.sample = nav ? nav.sampleTime[i] : -1;
    }
    L.wasY = raw ? raw.lY : 0;
    L.was0 = !!raw && raw.b0;
    L.was1 = !!raw && raw.b1;
    L.was2 = !!raw && raw.b2;
    j.connected = !!r;
    // four buttons, the fourth never pressed: the original also takes a device's last button for Enter
    j.buttonCount = 4;
    j.device.lX = r ? r.lX : 0;
    j.device.lY = r ? r.lY : 0;
    j.device.buttons[0] = r && r.b0 ? 0x80 : 0;
    j.device.buttons[1] = r && r.b1 ? 0x80 : 0;
    j.device.buttons[2] = r && r.b2 ? 0x80 : 0;
    j.device.buttons[3] = 0;
  }
}
