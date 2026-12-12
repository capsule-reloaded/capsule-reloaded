// The first player of a device (src/menu/local.tsx): the one a new line-up starts with, on Local Game, the daily
// challenge and an online room. In the TV app the Back key makes a "TV remote" gamepad (android/tv/tv.js); where
// a finger has touched the menus and that remote has sent nothing but Back (a tablet, a car's head unit) nobody
// holds a remote, so it does not take the first player there. A remote that is used keeps it, and so does a TV's,
// also on one that says it has a touch screen.

import { afterEach, describe, expect, it } from 'vitest';
import { forgetRemote, TV_REMOTE } from '../src/input/gamepads.ts';
import type { MenuContext } from '../src/menu/ctx.ts';
import { firstPlayer } from '../src/menu/local.tsx';

const XBOX = 'Xbox Wireless Controller';

/** a reading of the gamepads after this one sees changes (connectedPads() keeps one for 2 ms) */
const later = () => new Promise((r) => setTimeout(r, 5));

/** A gamepad as the browser lists it (the TV app's remote is one), with `held` buttons pressed. */
function pad(id: string, index: number, held: number[] = []): Gamepad {
  return {
    id,
    index,
    connected: true,
    mapping: 'standard',
    timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, n) => ({ pressed: held.includes(n), touched: false, value: held.includes(n) ? 1 : 0 })),
    vibrationActuator: null,
  } as unknown as Gamepad;
}

async function setPads(list: Gamepad[]): Promise<void> {
  Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => list });
  await later();
}

/** The page inside the Android app (isTvApp() looks for the app's bridge), or a plain browser. */
function inApp(app: boolean): void {
  const g = globalThis as unknown as { window?: unknown };
  if (app) g.window = { AndroidHost: {} };
  else delete g.window;
}

/** The first player where the screen is a touch screen or not, and a finger has touched the menus or not. */
const first = (touchScreen: boolean, touched = touchScreen, keyboards = false) => firstPlayer({ touchScreen, touched, keyboards } as MenuContext);

afterEach(async () => {
  inApp(false);
  await setPads([]);
  forgetRemote();
});

describe('the first player of a device', () => {
  it('in a browser: the touch buttons on a touch screen without a keyboard, the arrow keys elsewhere', async () => {
    await setPads([pad(XBOX, 0)]);
    expect(first(true)).toBe('touch');
    expect(first(true, true, true)).toBe('kb-arrows');
    expect(first(false)).toBe('kb-arrows');
  });

  it('in the app on a TV: a gamepad before the remote, the remote when it is alone', async () => {
    inApp(true);
    await setPads([pad(TV_REMOTE, 0), pad(XBOX, 1)]);
    expect(first(false)).toBe(`pad:0:${XBOX}`);
    await setPads([pad(TV_REMOTE, 0)]);
    expect(first(false)).toBe(`pad:0:${TV_REMOTE}`);
  });

  it('in the app on a TV that says it has a touch screen: still the remote, as nobody touched it', async () => {
    inApp(true);
    await setPads([pad(TV_REMOTE, 0)]);
    expect(first(true, false)).toBe(`pad:0:${TV_REMOTE}`);
  });

  it('in the app on a touch screen that was touched: a gamepad, else the touch buttons, not a remote that is only Back', async () => {
    inApp(true);
    await setPads([pad(TV_REMOTE, 0)]);
    expect(first(true)).toBe('touch');
    // (Back is B in the menus and Start during play: neither makes it a remote somebody holds)
    await setPads([pad(TV_REMOTE, 0, [1])]);
    expect(first(true)).toBe('touch');
    await setPads([pad(TV_REMOTE, 0, [9])]);
    expect(first(true)).toBe('touch');
    await setPads([pad(TV_REMOTE, 0), pad(XBOX, 1)]);
    expect(first(true)).toBe(`pad:0:${XBOX}`);
    await setPads([]);
    expect(first(true)).toBe('touch');
  });

  it('in the app on a touch screen that was touched, with a remote that is used: the remote, as on a TV', async () => {
    inApp(true);
    // (an arrow of the remote, seen while it was held)
    await setPads([pad(TV_REMOTE, 0, [13])]);
    expect(first(true)).toBe(`pad:0:${TV_REMOTE}`);
    await setPads([pad(TV_REMOTE, 0)]);
    expect(first(true)).toBe(`pad:0:${TV_REMOTE}`);
    await setPads([pad(TV_REMOTE, 0), pad(XBOX, 1)]);
    expect(first(true)).toBe(`pad:0:${XBOX}`);
  });
});
