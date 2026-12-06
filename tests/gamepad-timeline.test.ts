// A gamepad moves the capsule exactly as a key does (Erwin, 5 December 2026: an Xbox controller on a TV was
// sometimes "too fast to be precise"). The same presses, at the same moments, given as a key, as the d-pad (on the
// hat axes, as an Xbox controller's on Android) and as the left stick, through the TV app's adapter
// (android/tv/tv.js) and the modern page's reader (src/input/players.ts) into the game, with the screen's refreshes
// paced as the page paces them (src/platform/pacing.ts): at 60 Hz, and on a box that manages only 20 to 24
// pictures a second (two or three game frames each). The capsule is in the same column at every frame. As in the
// original (slideRepeat off, Erwin's choice) a press of up to 5 frames moves one column and a hold slides on at 12
// columns a second, for keys and gamepads alike. A stick that wobbles around half way, or a thumb resting there,
// is one press (hysteresis), not a column at every wobble. And the input devices a TV box makes for itself are
// never controllers.

import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { modernApp } from '../tools/dev/modern-kit.ts';
import { ControlPrefs } from '../src/input/sets.ts';
import { KeyState, PadReader } from '../src/input/players.ts';
import { PAD } from '../src/game/modern.ts';
import { STATE_GAME } from '../src/game/state.ts';
import { connectedPads, padSetId } from '../src/input/gamepads.ts';
import { playerPads, pollGamepads, systemPad } from '../src/platform/gamepads.ts';
import { Pacer } from '../src/platform/pacing.ts';
import { Joystick } from '../src/engine/input.ts';
import type { TheGame } from '../src/game/play/theGame.ts';

// the TV app's adapter, a plain browser script that also exports itself to a `module`
const tvModule = { exports: {} as { Pads: new (now: () => number) => TvPads } };
new Function('module', readFileSync(new URL('../android/tv/tv.js', import.meta.url), 'utf8'))(tvModule);
interface TvPads {
  frame: number;
  input(e: object): number;
  snapshot(): (Gamepad | null)[];
}

let clock = 0;

/** A gamepad of the standard mapping, as a browser lists it. */
function gamepad(id: string, index: number): Gamepad & { axes: number[]; buttons: { pressed: boolean; touched: boolean; value: number }[] } {
  return {
    id,
    index,
    connected: true,
    mapping: 'standard',
    timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
    vibrationActuator: null,
  } as never;
}

function setPads(list: () => (Gamepad | null)[]): void {
  Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: list });
}

beforeEach(() => {
  // (one clock for all the tests, always going forward: the readers keep what they read for a moment)
  clock += 100000;
  vi.spyOn(performance, 'now').mockImplementation(() => clock);
});
afterEach(() => {
  vi.restoreAllMocks();
  setPads(() => []);
});

/** What the player does to "right", at moments in ms from the start: a value from 0 (let go) to 1 (pushed). */
type Timeline = [number, number][];

/**
 * A one-player match played by `how` for `ms`, following `timeline` on the right direction, on a screen that the
 * page refreshes `fps` times a second (with some refreshes later than others); the capsule's place at every game
 * frame. The match and its random numbers are the same each time (same seed).
 */
function play(how: 'key' | 'dpad' | 'stick', timeline: Timeline, ms: number, fps = 60): number[] {
  const { app } = modernApp({ seed: 5 });
  const tv = new tvModule.exports.Pads(() => clock);
  const device = { id: 9, name: 'Xbox Wireless Controller', remote: false, bridged: true };
  tv.input({ type: 'device', action: 'connected', device });
  setPads(() => tv.snapshot());
  clock += 10;
  const prefs = new ControlPrefs();
  const keys = new KeyState();
  const reader = new PadReader(prefs, keys);
  reader.setPlayers([how === 'key' ? 'kb-arrows' : padSetId(connectedPads()[0])]);
  app.startMatch({ players: 1, mode: 0, levels: [3], roundsToWin: 1 });
  // GET READY closed the same way each time (a confirm of its own, not part of what is compared)
  const none = new Uint8Array(1);
  let n = 0;
  while (n < 600 && !(app.state?.getId() === STATE_GAME && app.state.acceptsJoyNav() === 0)) {
    app.stepPads(n % 20 === 10 ? new Uint8Array([PAD.CONFIRM]) : none);
    n++;
  }
  for (let i = 0; i < 30; i++) app.stepPads(none);
  const xs: number[] = [];
  const pacer = new Pacer();
  const start = clock;
  let k = 0;
  // refreshes: every 1000/fps ms, one in four a little late (a busy box)
  for (let r = 0, t = 0; t < ms; r++, t = (r * 1000) / fps + (r % 4 === 3 ? 4 : 0)) {
    // what happened since the last refresh reaches the page before it (key events; the app's forwarded events)
    while (k < timeline.length && timeline[k][0] <= t) {
      const [at, v] = timeline[k++];
      clock = start + at;
      if (how === 'key') v >= 0.5 ? keys.press('ArrowRight') : keys.release('ArrowRight');
      else if (how === 'dpad') tv.input({ type: 'motion', device, axes: { x: 0, y: 0, hatX: v >= 0.5 ? 1 : 0, hatY: 0 }, time: at });
      else tv.input({ type: 'motion', device, axes: { x: v, y: 0, hatX: 0, hatY: 0 }, time: at });
    }
    clock = start + t;
    tv.frame++;
    const steps = pacer.refresh(start + t);
    for (let i = 0; i < steps; i++) {
      const s = app.state as TheGame;
      app.stepPads(reader.read(s.acceptsJoyNav() !== 0));
      xs.push(Math.round((app.state as TheGame).pg[0].capsule.x));
    }
  }
  return xs;
}

/** The columns the capsule moved (24 pixels each) from where it was to where it went farthest. */
function moves(xs: number[]): number {
  return Math.round((Math.max(...xs) - xs[0]) / 24);
}

// quick taps (shorter than 5 frames: one column each, as a key's)
const TAPS: Timeline = [
  [100, 1], [150, 0], // a tap of 50 ms
  [600, 1], [640, 0], // 40 ms
  [1100, 1], [1110, 0], // a tap shorter than a frame
];
const HOLD: Timeline = [
  [100, 1], [900, 0], // held 800 ms: one column, then slides on
  [1500, 1], [1700, 0],
];

describe('a gamepad moves the capsule exactly as a key does', () => {
  for (const fps of [60, 24, 20]) {
    it(`taps: one column each, at the same frames, by key, d-pad and stick (${fps} pictures a second)`, () => {
      const key = play('key', TAPS, 1600, fps);
      expect(moves(key)).toBe(3);
      expect(play('dpad', TAPS, 1600, fps)).toEqual(key);
      expect(play('stick', TAPS, 1600, fps)).toEqual(key);
    });

    it(`holds: the same delay and pace, by key, d-pad and stick (${fps} pictures a second)`, () => {
      const key = play('key', HOLD, 2200, fps);
      expect(moves(key)).toBeGreaterThanOrEqual(3);
      expect(play('dpad', HOLD, 2200, fps)).toEqual(key);
      expect(play('stick', HOLD, 2200, fps)).toEqual(key);
    });
  }

  it('a held stick that wobbles across half way and is let go between two pictures is not held a picture longer', () => {
    // held 5 frames (one column, as in the original; 6 would be two), with a dip to 0.4 and back to 0.6 (a crossing of
    // half way while held) just before it is let go, all between two pictures
    const wobble: Timeline = [[100, 0.6], [170, 0.4], [175, 0.6], [180, 0.05]];
    const key = play('key', [[100, 1], [180, 0]], 900, 60);
    expect(moves(key)).toBe(1);
    expect(play('stick', wobble, 900, 60)).toEqual(key);
  });

  it('a stick wobbling around half way, or resting there, is one press held (hysteresis)', () => {
    // a quick push to 0.55 that wobbles down to 0.36 and back before it is let go: one tap of 60 ms, one column;
    // then a thumb resting near half way for 600 ms, wobbling: the same as a key held that long
    const wobble: Timeline = [[100, 0.55], [120, 0.36], [130, 0.52], [140, 0.4], [160, 0.1], [600, 0.6]];
    for (let t = 610; t < 1200; t += 10) wobble.push([t, t % 20 === 0 ? 0.33 : 0.58]);
    wobble.push([1200, 0.05]);
    const key = play('key', [[100, 1], [160, 0], [600, 1], [1200, 0]], 1600);
    expect(play('stick', wobble, 1600)).toEqual(key);
    expect(moves(key.slice(0, 30))).toBe(1);
  });
});

describe("the box's own input devices are never controllers", () => {
  it('known names, with or without the numbers browsers add', () => {
    for (const id of ['virtual-search', 'Virtual-Keyboard', 'uinput-fpc', 'HDMI CEC User or Deck Control', 'hdmi_cec_key', 'gpio-keys', 'virtual-search (Vendor: 18d1 Product: 0200)']) {
      expect(systemPad(id), id).toBe(true);
    }
    for (const id of ['TV remote', 'Xbox Wireless Controller', 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'DualSense Wireless Controller', 'Virtua Stick', 'Capsule QA Pad 2']) {
      expect(systemPad(id), id).toBe(false);
    }
  });

  it('left out of the lists of gamepads (players, controls), and of the 2008 mode\'s two joysticks', () => {
    const sys = gamepad('virtual-search', 0);
    const a = gamepad('Xbox Wireless Controller', 1);
    const b = gamepad('Xbox Wireless Controller', 2);
    setPads(() => [sys, a, b]);
    clock += 10;
    expect(connectedPads().map((p) => p.index)).toEqual([1, 2]);
    expect(playerPads().map((p) => p.index)).toEqual([1, 2]);
    // the second Xbox controller is joystick 2 (before: the box's device was joystick 1 and pushed it out)
    const joy: [Joystick, Joystick] = [new Joystick(), new Joystick()];
    b.buttons[13] = { pressed: true, touched: true, value: 1 };
    pollGamepads(joy, { wanted: true, sampleTime: [0, 0] });
    expect(joy[1].device.lY).toBe(100);
  });

  it('in the 2008 mode\'s menus every controller moves the cursor, also a third one', () => {
    const pads = [gamepad('Pad A', 0), gamepad('Pad B', 1), gamepad('Pad C', 2)];
    setPads(() => pads);
    const joy: [Joystick, Joystick] = [new Joystick(), new Joystick()];
    pads[2].buttons[13] = { pressed: true, touched: true, value: 1 };
    pollGamepads(joy, { wanted: true, sampleTime: [1, 1] });
    expect(joy[0].device.lY).toBe(100);
    // in play the third gamepad plays nobody
    pollGamepads(joy, { wanted: false, sampleTime: [1, 1] });
    expect(joy[0].device.lY).toBe(0);
    expect(joy[1].device.lY).toBe(0);
  });
});
