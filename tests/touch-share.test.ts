// Two players on one touch screen (a tablet, a car's screen): each has the on-screen buttons of one side
// (src/input/sets.ts "touch-left" and "touch-right", drawn by src/platform/touch.ts), and each side's buttons move
// that side's player only. A player alone has the whole screen ("touch").

import { describe, expect, it } from 'vitest';
import { availableSets, ControlPrefs, setsClash, shareTouch, touchCode, touchSet } from '../src/input/sets.ts';
import { KeyState, PadReader } from '../src/input/players.ts';
import { PAD_BACK, PAD_CCW, PAD_CONFIRM, PAD_CW, PAD_DOWN, PAD_LEFT, PAD_RIGHT } from '../src/input/bits.ts';

const set = (id: string) => touchSet(id)!;

describe('the touch sets', () => {
  it('the whole screen and its two sides are touch sets; nothing else is', () => {
    expect(set('touch').side).toBeUndefined();
    expect(set('touch-left').side).toBe('left');
    expect(set('touch-right').side).toBe('right');
    expect(touchSet('kb-arrows')).toBeNull();
    expect(new ControlPrefs().find('touch-right')).toBe(set('touch-right'));
  });

  it('the two sides can play together; the whole screen goes with neither, and a side not with itself', () => {
    expect(setsClash(set('touch-left'), set('touch-right'))).toBe(false);
    expect(setsClash(set('touch'), set('touch-left'))).toBe(true);
    expect(setsClash(set('touch-right'), set('touch'))).toBe(true);
    expect(setsClash(set('touch-left'), set('touch-left'))).toBe(true);
    expect(setsClash(set('touch'), new ControlPrefs().find('kb-arrows')!)).toBe(false);
  });

  it('a player alone is offered the whole screen; with another touch player, the two sides', () => {
    const ids = (shared: boolean) => availableSets(new ControlPrefs(), false, true, shared).map((s) => s.id);
    expect(ids(false)).toEqual(['touch']);
    expect(ids(true)).toEqual(['touch-left', 'touch-right']);
    expect(availableSets(new ControlPrefs(), false, false, true)).toEqual([]);
  });
});

describe('sharing the touch screen in a line-up', () => {
  it('a second player takes a side: the player who had the whole screen moves to the other side', () => {
    expect(shareTouch(['touch', 'touch-right'], 1)).toEqual(['touch-left', 'touch-right']);
    expect(shareTouch(['touch', 'touch-left'], 1)).toEqual(['touch-right', 'touch-left']);
    expect(shareTouch(['touch', 'cpu1.1', 'touch-right'], 2)).toEqual(['touch-left', 'cpu1.1', 'touch-right']);
  });

  it('a player who changes side leaves the other player alone', () => {
    expect(shareTouch(['touch-left', 'touch-right'], 0)).toEqual(['touch-left', 'touch-right']);
  });

  it('a player left alone with a side has the whole screen again', () => {
    expect(shareTouch(['touch-left'])).toEqual(['touch']);
    expect(shareTouch(['cpu1.1', 'touch-right'])).toEqual(['cpu1.1', 'touch']);
    // (the other touch player took a gamepad)
    expect(shareTouch(['touch-left', 'pad:0:Xbox Wireless Controller'], 1)).toEqual(['touch', 'pad:0:Xbox Wireless Controller']);
  });

  it('a line-up without a shared screen is not changed', () => {
    expect(shareTouch(['touch', 'cpu1.1'])).toEqual(['touch', 'cpu1.1']);
    expect(shareTouch(['kb-arrows', 'kb-esdf'], 1)).toEqual(['kb-arrows', 'kb-esdf']);
    expect(shareTouch([])).toEqual([]);
  });
});

describe('the buttons of each side', () => {
  function reader(ids: string[]): PadReader {
    const r = new PadReader(new ControlPrefs(), new KeyState());
    r.setPlayers(ids);
    return r;
  }

  it('move their own player only', () => {
    const r = reader(['touch-left', 'touch-right']);
    r.touch.press(touchCode('left', 'ArrowLeft'));
    r.touch.press(touchCode('right', 'Space'));
    r.touch.press(touchCode('right', 'ArrowDown'));
    expect([...r.read(false)]).toEqual([PAD_LEFT, PAD_CW | PAD_DOWN]);
    r.touch.release(touchCode('left', 'ArrowLeft'));
    r.touch.press(touchCode('left', 'ControlRight'));
    r.touch.press(touchCode('left', 'ArrowRight'));
    expect([...r.read(false)]).toEqual([PAD_CCW | PAD_RIGHT, PAD_CW | PAD_DOWN]);
  });

  it('have their own OK and ESC', () => {
    const r = reader(['touch-left', 'touch-right']);
    r.touch.press(touchCode('right', 'Enter'));
    expect([...r.read(true)]).toEqual([0, PAD_CONFIRM]);
    r.touch.release(touchCode('right', 'Enter'));
    r.touch.press(touchCode('left', 'Escape'));
    expect([...r.read(true)]).toEqual([PAD_BACK, 0]);
  });

  it('are not the buttons of a player who has the whole screen, nor the other way round', () => {
    const whole = reader(['touch', 'cpu1.1']);
    whole.touch.press(touchCode('left', 'ArrowLeft'));
    expect(whole.read(false)[0]).toBe(0);
    whole.touch.press('ArrowLeft');
    expect(whole.read(false)[0]).toBe(PAD_LEFT);
    const sides = reader(['touch-left', 'touch-right']);
    sides.touch.press('ArrowLeft');
    expect([...sides.read(false)]).toEqual([0, 0]);
  });

  it('a quick tap between two frames is not lost', () => {
    const r = reader(['touch-left', 'touch-right']);
    r.touch.press(touchCode('right', 'ControlRight'));
    r.touch.release(touchCode('right', 'ControlRight'));
    expect([...r.read(false)]).toEqual([0, PAD_CCW]);
    expect([...r.read(false)]).toEqual([0, 0]);
  });
});
