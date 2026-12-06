// Gamepads on the modern page (the classic pages keep src/platform/gamepads.ts). A gamepad is known by its name
// and its rank among the connected gamepads of that name, as in Boom Buds, so that a player finds their gamepad
// again when it reconnects or at the next visit. Buttons are those of the standard mapping:
//
//   d-pad or left stick   move (down drops)
//   A, X, LB, LT          turn anticlockwise (Boom Buds' bomb button; Erwin's default: A anticlockwise)
//   B, Y, RB, RT          turn clockwise
//   Start, Select         pause (BACK)
//   in the game's dialogs A confirms and B goes back
//
// The TV remote (the Android TV app presents it as a gamepad named "TV remote", android/tv/tv.js): its arrows move,
// OK turns anticlockwise and Up turns clockwise (a remote has no second button); Back is Start during play and B
// elsewhere (window.__capsule.backMeans).

import { PAD_BACK, PAD_CCW, PAD_CONFIRM, PAD_CW, PAD_DOWN, PAD_LEFT, PAD_RIGHT, PAD_UP } from './bits.ts';
import { stickDir, systemPad } from '../platform/gamepads.ts';

export const TV_REMOTE = 'TV remote';

let cache: Gamepad[] = [];
let cacheAt = -Infinity;
/** the name of the gamepad last seen at each place of the browser's list, during this visit */
const seenAt: string[] = [];

if (typeof window !== 'undefined') {
  for (const ev of ['gamepadconnected', 'gamepaddisconnected']) window.addEventListener(ev, () => (cacheAt = -Infinity), { capture: true });
}

/** The connected gamepads in the browser's order (kept for a moment: many readers look at them in each frame). */
export function connectedPads(): Gamepad[] {
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  if (now - cacheAt < 2) return cache;
  cacheAt = now;
  const out: Gamepad[] = [];
  const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : [];
  for (const p of pads) {
    // (the box's own devices, as Google TV's "virtual-search", are no controllers: src/platform/gamepads.ts)
    if (!p || !p.connected || systemPad(p.id)) continue;
    out.push(p);
    seenAt[p.index] = p.id;
  }
  cache = out;
  return out;
}

/** How many gamepads of the same name come before this one (also those that went away during this visit). */
export function padRank(gp: Gamepad): number {
  let r = 0;
  for (let j = 0; j < gp.index; j++) if (seenAt[j] === gp.id) r++;
  return r;
}

/** The id of a gamepad's control set: "pad:<rank>:<name>". */
export function padSetId(gp: Gamepad): string {
  return `pad:${padRank(gp)}:${gp.id}`;
}

export function parsePadId(id: string): { name: string; rank: number } | null {
  const m = /^pad:(\d+):([\s\S]*)$/.exec(id);
  return m ? { name: m[2], rank: Number(m[1]) } : null;
}

/** The connected gamepad of a set id (null when it is not here now). */
export function padOf(id: string): Gamepad | null {
  const p = parsePadId(id);
  if (!p) return null;
  for (const gp of connectedPads()) if (gp.id === p.name && padRank(gp) === p.rank) return gp;
  return null;
}

/** A gamepad's name without the vendor and product numbers browsers add. */
export function shortPadName(id: string): string {
  if (id === TV_REMOTE) return id;
  let n = id.replace(/\(.*?(Vendor|STANDARD GAMEPAD).*?\)/gi, '').replace(/\s+/g, ' ').trim();
  if (!n) n = 'Gamepad';
  return n.length > 28 ? `${n.slice(0, 27)}…` : n;
}

/** What kind of gamepad a name says it is, for its drawing and the names of its buttons. */
export function padFamily(name: string): 'xbox' | 'playstation' | 'nintendo' | 'remote' | 'generic' {
  const n = name.toLowerCase();
  if (name === TV_REMOTE) return 'remote';
  if (/xbox|xinput|microsoft|045e/.test(n)) return 'xbox';
  if (/dualsense|dualshock|playstation|sony|054c|ps[345]/.test(n)) return 'playstation';
  if (/nintendo|switch|joy-con|pro controller|057e/.test(n)) return 'nintendo';
  return 'generic';
}

const pressed = (gp: Gamepad, n: number) => !!gp.buttons[n]?.pressed;

/** The directions of the d-pad and the left stick. */
function dirBits(gp: Gamepad): number {
  // (a stick with hysteresis: a thumb resting near half way is one press, src/platform/gamepads.ts stickDir)
  const ax = stickDir(gp, 0);
  const ay = stickDir(gp, 1);
  let bits = 0;
  if (pressed(gp, 14) || ax < 0) bits |= PAD_LEFT;
  if (pressed(gp, 15) || ax > 0) bits |= PAD_RIGHT;
  if (pressed(gp, 13) || ay > 0) bits |= PAD_DOWN;
  if (pressed(gp, 12) || ay < 0) bits |= PAD_UP;
  return bits;
}

/**
 * The pad byte of a gamepad. `dialog`: a dialog of the game is up (pause panel, end of a game): B goes back there,
 * while in play it turns clockwise.
 */
export function padBits(gp: Gamepad, dialog: boolean): number {
  let bits = dirBits(gp);
  if (gp.id === TV_REMOTE) {
    if (pressed(gp, 0)) bits |= PAD_CCW | PAD_CONFIRM;
    if (bits & PAD_UP && !dialog) bits |= PAD_CW;
    if (pressed(gp, 9)) bits |= PAD_BACK;
    if (pressed(gp, 1) && dialog) bits |= PAD_BACK;
    return bits;
  }
  if (pressed(gp, 0) || pressed(gp, 2) || pressed(gp, 4) || pressed(gp, 6)) bits |= PAD_CCW;
  if (pressed(gp, 1) || pressed(gp, 3) || pressed(gp, 5) || pressed(gp, 7)) bits |= PAD_CW;
  if (pressed(gp, 0)) bits |= PAD_CONFIRM;
  if (pressed(gp, 8) || pressed(gp, 9)) bits |= PAD_BACK;
  if (dialog && pressed(gp, 1)) bits |= PAD_BACK;
  return bits;
}

/** Menus: either stick or the d-pad give the directions; A is OK (CONFIRM), B is Back. */
export function padMenuBits(gp: Gamepad): number {
  let bits = dirBits(gp);
  if (gp.mapping === 'standard') {
    const x = stickDir(gp, 2);
    const y = stickDir(gp, 3);
    if (x < 0) bits |= PAD_LEFT;
    if (x > 0) bits |= PAD_RIGHT;
    if (y < 0) bits |= PAD_UP;
    if (y > 0) bits |= PAD_DOWN;
  }
  if (pressed(gp, 0)) bits |= PAD_CONFIRM;
  if (pressed(gp, 1)) bits |= PAD_BACK;
  return bits;
}

/**
 * A gamepad that plays no player (`playing`: the set ids of those that do) asks for the pause: its Start or Select,
 * which is what the TV remote's Back is during play (android/tv/tv.js), or its B while a dialog is up (the remote's
 * Back there). Any match can be paused from any controller, as from the keyboard's Esc.
 */
export function strayBack(playing: ReadonlySet<string>, dialog: boolean): boolean {
  for (const gp of connectedPads()) {
    if (playing.has(padSetId(gp))) continue;
    if (pressed(gp, 8) || pressed(gp, 9) || (dialog && pressed(gp, 1))) return true;
  }
  return false;
}

/** True while any button of any gamepad is held (a press counts as a gesture that may start sound). */
export function anyButton(): boolean {
  for (const gp of connectedPads()) if (gp.buttons.some((b) => b.pressed)) return true;
  return false;
}
