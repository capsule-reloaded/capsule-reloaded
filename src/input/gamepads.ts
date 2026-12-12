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

/**
 * The TV remote's keys that play: OK and the arrows. Back is not one: the app gives the Back key of any device to
 * the "TV remote" (android/tv/tv.js), so on a tablet or a car's head unit the remote is that key and nothing else.
 */
const REMOTE_PLAY_BUTTONS = [0, 12, 13, 14, 15];
/** the TV remote has sent OK or an arrow during this visit: somebody holds a remote */
let remoteUsed = false;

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
    if (!remoteUsed && p.id === TV_REMOTE && REMOTE_PLAY_BUTTONS.some((n) => p.buttons[n]?.pressed)) remoteUsed = true;
  }
  cache = out;
  return out;
}

/**
 * Somebody holds a TV remote: it has sent OK or an arrow during this visit (see REMOTE_PLAY_BUTTONS). A remote
 * known only by Back so far may be the Back key of a touch screen.
 */
export function remoteInUse(): boolean {
  connectedPads();
  return remoteUsed;
}

/** For the tests: no remote has been used yet. */
export function forgetRemote(): void {
  remoteUsed = false;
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

/** The connected gamepad that is this set id itself (null when it is not here now). */
function livePad(id: string): Gamepad | null {
  const p = parsePadId(id);
  if (!p) return null;
  for (const gp of connectedPads()) if (gp.id === p.name && padRank(gp) === p.rank) return gp;
  return null;
}

/**
 * A player's set id -> the set id of the gamepad that took its place (rebind). A controller that goes away and
 * comes back may come back at another place in the browser's list, so under another set id: the browser gives no
 * lasting identity of a controller (the TV app keeps its place: android/tv/tv.js). Its player would lose it, and
 * holding a button would add it as a new player (10 December 2026: "Xbox controller 3" on a Google TV Streamer).
 */
const takenBy = new Map<string, string>();

/** The connected gamepad of a set id, or of the gamepad that took its place (null when neither is here now). */
export function padOf(id: string): Gamepad | null {
  const gp = livePad(id);
  if (gp) return gp;
  const other = takenBy.get(id);
  return other ? livePad(other) : null;
}

/**
 * `gp` (a button of it pressed) takes the place of a player of `used` whose gamepad of the same name is not here
 * any more, when it plays nobody itself: the set id it plays for, or null. The first such player, left to right.
 */
export function rebind(used: readonly string[], gp: Gamepad): string | null {
  if (gp.id === TV_REMOTE || systemPad(gp.id)) return null;
  const mine = padSetId(gp);
  if (used.includes(mine)) return null;
  for (const id of used) if (takenBy.get(id) === mine && livePad(mine)) return null;
  for (const id of used) {
    const p = parsePadId(id);
    if (!p || p.name !== gp.id || padOf(id)) continue;
    takenBy.set(id, mine);
    return id;
  }
  return null;
}

/** The set ids of the gamepads `ids` play with now (theirs, or the one that took their place). */
export function playingPads(ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of ids) {
    out.add(id);
    const other = takenBy.get(id);
    if (other && !livePad(id)) out.add(other);
  }
  return out;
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
  const mine = playingPads(playing);
  for (const gp of connectedPads()) {
    if (mine.has(padSetId(gp))) continue;
    if (pressed(gp, 8) || pressed(gp, 9) || (dialog && pressed(gp, 1))) return true;
  }
  return false;
}

/** True while any button of any gamepad is held (a press counts as a gesture that may start sound). */
export function anyButton(): boolean {
  for (const gp of connectedPads()) if (gp.buttons.some((b) => b.pressed)) return true;
  return false;
}
