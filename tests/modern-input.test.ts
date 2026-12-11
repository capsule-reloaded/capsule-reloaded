// The modern page's controls turned into pad bytes (src/input/players.ts): the dialog keys never collide with the
// keys a player plays with, and a gamepad or the TV remote that plays nobody can still pause the match.

import { afterEach, describe, expect, it } from 'vitest';
import { ControlPrefs, BUILTIN_SETS } from '../src/input/sets.ts';
import { KeyState, PadReader } from '../src/input/players.ts';
import { PAD_BACK, PAD_CONFIRM, PAD_CW, PAD_CCW, PAD_LEFT, PAD_RIGHT } from '../src/input/bits.ts';
import { TV_REMOTE } from '../src/input/gamepads.ts';

const wait = (ms = 5) => new Promise((r) => setTimeout(r, ms));

function reader(ids: string[], extra?: { id: string; keys: string[] }): { r: PadReader; keys: KeyState } {
  const prefs = new ControlPrefs();
  if (extra) prefs.sets.push({ id: extra.id, name: '', kind: 'keys', keys: extra.keys });
  const keys = new KeyState();
  const r = new PadReader(prefs, keys);
  r.setPlayers(ids);
  return { r, keys };
}

/** A gamepad as the browser lists it (the TV app's remote is one, android/tv/tv.js). */
function pad(id: string, index: number, pressed: number[]): Gamepad {
  return {
    id,
    index,
    connected: true,
    mapping: 'standard',
    timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 })),
    vibrationActuator: null,
  } as unknown as Gamepad;
}

function setPads(list: Gamepad[]): void {
  Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => list });
}

afterEach(() => setPads([]));

describe('dialog keys and play keys', () => {
  it('the number pad set turns with Num 0 and Num . and confirms with Num Enter', () => {
    const numpad = BUILTIN_SETS.find((s) => s.id === 'kb-numpad')!;
    expect(numpad.keys).not.toContain('NumpadEnter');
    const { r, keys } = reader(['kb-numpad']);
    keys.press('NumpadDecimal');
    expect(r.read(false)[0]).toBe(PAD_CW);
    keys.release('NumpadDecimal');
    keys.press('NumpadEnter');
    expect(r.read(true)[0]).toBe(PAD_CONFIRM);
  });

  it('a key a player plays with is not a dialog key in that match', () => {
    // a set of one's own with Backspace and Num Enter among its keys
    const own = { id: 'kb-own', keys: ['Backspace', 'KeyX', 'KeyC', 'NumpadEnter', 'KeyV', 'KeyB'] };
    const { r, keys } = reader(['kb-arrows', 'kb-own'], own);
    keys.press('Backspace');
    keys.press('NumpadEnter');
    const p = r.read(true);
    expect(p[0]).toBe(0);
    expect(p[1]).toBe(PAD_LEFT | PAD_CCW);
    keys.release('Backspace');
    keys.release('NumpadEnter');
    keys.press('Escape');
    keys.press('Enter');
    expect(r.read(true)[0]).toBe(PAD_BACK | PAD_CONFIRM);
  });
});

describe('a controller that plays nobody', () => {
  it("the TV remote's Back (Start during play, B in a dialog) pauses a match it does not play in", async () => {
    const { r } = reader(['kb-arrows', 'kb-esdf']);
    setPads([pad(TV_REMOTE, 0, [9])]);
    await wait();
    expect(r.read(false)[0]).toBe(PAD_BACK);
    setPads([pad(TV_REMOTE, 0, [1])]);
    await wait();
    expect(r.read(false)[0]).toBe(0);
    expect(r.read(true)[0]).toBe(PAD_BACK);
  });

  it('a gamepad that plays reads as its player only', async () => {
    const id = `pad:0:${TV_REMOTE}`;
    const { r } = reader([id, 'kb-arrows']);
    setPads([pad(TV_REMOTE, 0, [9])]);
    await wait();
    const p = r.read(false);
    expect(p[0]).toBe(PAD_BACK);
    expect(p[1]).toBe(0);
    expect(r.strayBits(r.sets, false)).toBe(0);
  });
});

describe('a controller that went away and came back at another place', () => {
  // 10 December 2026, two Xbox controllers on a Google TV Streamer: back after the box slept, they still moved
  // the menus, but the game no longer read them, and A held in the lobby added "Xbox controller 3".
  const XBOX = 'Xbox Wireless Controller';

  it('takes back its player with its first press, and never plays two players', async () => {
    const p1 = `pad:0:${XBOX}`, p2 = `pad:1:${XBOX}`;
    const { r } = reader([p1, p2]);
    setPads([pad(XBOX, 0, [14]), pad(XBOX, 1, [15])]);
    await wait();
    let p = r.read(false);
    expect([p[0], p[1]]).toEqual([PAD_LEFT, PAD_RIGHT]);
    // both go away; they come back at places 2 and 3 (as 'pad:2:…' and 'pad:3:…')
    setPads([]);
    await wait();
    r.read(false);
    setPads([pad(XBOX, 2, []), pad(XBOX, 3, [])]);
    await wait();
    p = r.read(false);
    expect([p[0], p[1]]).toEqual([0, 0]);
    // the first to press takes the first player, the other the second
    setPads([pad(XBOX, 2, []), pad(XBOX, 3, [14])]);
    await wait();
    p = r.read(false);
    expect([p[0], p[1]]).toEqual([PAD_LEFT, 0]);
    setPads([pad(XBOX, 2, [15]), pad(XBOX, 3, [14])]);
    await wait();
    p = r.read(false);
    expect([p[0], p[1]]).toEqual([PAD_LEFT, PAD_RIGHT]);
    // neither asks for the pause as a stray controller
    setPads([pad(XBOX, 2, [9]), pad(XBOX, 3, [])]);
    await wait();
    expect(r.strayBits(r.sets, false)).toBe(0);
    setPads([]);
  });
});
