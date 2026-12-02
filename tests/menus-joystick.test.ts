// Joystick in the menus and the scenes, against the specification only (spec: app 5.1, spec: menus
// 1.2 and 3.6, spec: engine-input-sound 7.4): the reference rig feeds the original a neutral joystick, so
// none of this could be compared with a recording.
//
// The application samples each joystick when more than 100 ms have passed since its last sample (every 7th
// frame at 60 frames a second) and turns stick up / down, button 0 or the last button, and button 1 into the
// keys Up / Down, Enter and Esc for a state that asks for it; button 2 is Esc for every state. The menus'
// sliders read the stick's left / right themselves, every frame.

import { describe, expect, it } from 'vitest';
import type { MenuSystem } from '../src/game/menu/menuSystem.ts';
import type { FinalScene } from '../src/game/scenes/finalScene.ts';
import { STATE_FINAL, STATE_MENU } from '../src/game/state.ts';
import { startSession, type Session } from '../tools/lib/node-host.ts';

/** A later run (Settings.dat exists) that has reached the open main menu, with a joystick of four buttons in slot 0. */
function atMainMenu(): { s: Session; menu: MenuSystem } {
  const s = startSession({ name: 'joystick', settings: 'tools/ref/settings/menu-default.dat', steps: [['wait', 100000]] });
  const joy = s.app.joystick[0];
  joy.connected = true;
  joy.buttonCount = 4;
  while (s.frame < 220) s.step();
  expect(s.app.state?.getId()).toBe(STATE_MENU);
  const menu = s.app.state as MenuSystem;
  expect(menu.screen).toBe(1);
  expect(menu.menu.state).toBe(0);
  return { s, menu };
}

function frames(s: Session, n: number): void {
  for (let i = 0; i < n; i++) s.step();
}

/** Hold a button for one sampling period (7 frames: exactly one sample falls into it), then let the panel settle. */
function press(s: Session, button: number, settle = 50): void {
  const b = s.app.joystick[0].device.buttons;
  b[button] = 0x80;
  frames(s, 7);
  b[button] = 0;
  frames(s, settle);
}

const moves = (s: Session) => s.host.sounds.filter((e) => e[1] === 'play' && e[2] === s.app.sound[17].size).length;

describe('joystick navigation (specification only)', () => {
  it('repeats Down every 7 frames while the stick is held down, and wraps around', () => {
    const { s, menu } = atMainMenu();
    const before = moves(s);
    s.app.joystick[0].device.lY = 100;
    frames(s, 70);
    s.app.joystick[0].device.lY = 0;
    // 10 samples in 70 frames: ten times Down over five items is twice around
    expect(moves(s) - before).toBe(10);
    expect(menu.menu.sel).toBe(0);
    frames(s, 7);
    expect(moves(s) - before).toBe(10);
  });

  it('moves up with the stick up, from the first item to the last', () => {
    const { s, menu } = atMainMenu();
    s.app.joystick[0].device.lY = -100;
    frames(s, 7);
    s.app.joystick[0].device.lY = 0;
    expect(menu.menu.sel).toBe(4);
  });

  it('takes button 0 and the last button as Enter, button 1 and button 2 as Esc', () => {
    const { s, menu } = atMainMenu();
    press(s, 0);
    expect(menu.screen).toBe(2); // START GAME -> players
    press(s, 3);
    expect(menu.screen).toBe(3); // the last of four buttons -> mode
    press(s, 1);
    expect(menu.screen).toBe(2);
    press(s, 2);
    expect(menu.screen).toBe(1);
    // Esc does nothing on the main menu
    press(s, 1);
    expect(menu.screen).toBe(1);
    expect(menu.menu.state).toBe(0);
  });

  it('sends Enter and Esc in the same sample when the last button is button 2', () => {
    const { s, menu } = atMainMenu();
    s.app.joystick[0].buttonCount = 3;
    press(s, 0);
    expect(menu.screen).toBe(2);
    // button 2 of three: Enter (last button) then Esc, both in one sample: the panel closes as cancelled
    press(s, 2);
    expect(menu.screen).toBe(1);
  });

  it('ignores a joystick that is not there', () => {
    const { s, menu } = atMainMenu();
    s.app.joystick[0].connected = false;
    s.app.joystick[0].device.lY = 100;
    s.app.joystick[0].device.buttons[0] = 0x80;
    frames(s, 30);
    expect(menu.screen).toBe(1);
    expect(menu.menu.sel).toBe(0);
  });

  it('moves the active slider with the stick of either joystick', () => {
    const { s, menu } = atMainMenu();
    press(s, 0);
    press(s, 0);
    press(s, 0);
    expect(menu.screen).toBe(4); // START AT LEVEL, value 1
    expect(menu.menu.getSliderValue(0)).toBe(1);
    // 19 levels in 2 seconds: 30 frames are a quarter of the range, 4.75 levels
    s.app.joystick[0].device.lX = 100;
    frames(s, 30);
    s.app.joystick[0].device.lX = 0;
    expect(menu.menu.getSliderValue(0)).toBe(5);
    const second = s.app.joystick[1];
    second.connected = true;
    second.device.lX = -100;
    frames(s, 12);
    second.device.lX = 0;
    expect(menu.menu.getSliderValue(0)).toBe(3);
    // the keyboard and a stick pointing the other way cancel out
    s.app.keyboard.device[0xcd] = 0x80;
    second.device.lX = -100;
    frames(s, 10);
    expect(menu.menu.getSliderValue(0)).toBe(3);
  });

  it('gives the final scene Esc from button 2 at any time, the other buttons only once its panel is up', () => {
    const { s } = atMainMenu();
    s.app.nextState = STATE_FINAL;
    s.app.startFadeOut(3.0);
    frames(s, 60);
    expect(s.app.state?.getId()).toBe(STATE_FINAL);
    const scene = s.app.state as FinalScene;
    expect(scene.acceptsJoyNav()).toBe(0);
    press(s, 0, 10);
    press(s, 1, 10);
    expect(scene.waitTimer).toBeGreaterThan(20);
    expect(scene.running).toBe(1);
    // button 2: the first Esc brings the panel up
    press(s, 2, 30);
    expect(scene.waitTimer).toBeLessThan(0);
    expect(scene.acceptsJoyNav()).toBe(1);
    expect(scene.running).toBe(1);
    // now button 0 is Enter: the scene ends
    press(s, 0, 0);
    expect(scene.running).toBe(0);
  });
});
