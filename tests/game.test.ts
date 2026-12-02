// The playing field and the game state against the original (see game-replay.ts): level set-up for all 25
// levels, the first capsules, game over with and without a best score, time challenge, the ways into the
// scenes after levels 20 and 25, and a rotation under an overhang. The other game-*.test.ts files hold the
// rest of the recordings (they run side by side).
//
// At the end: what the reference rig cannot record (joysticks, losing the screen, lost pictures), checked
// against the specification.

import { expect, it } from 'vitest';
import { DIK, VK } from '../src/engine/input.ts';
import { MENU_CLOSING } from '../src/game/menu/capsuleMenu.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import { STATE_GAME, STATE_MENU } from '../src/game/state.ts';
import { frameHash, startSession, type Session } from '../tools/lib/node-host.ts';
import { gameScripts, startGame } from './game-replay.ts';

gameScripts({
  'game-l1-start': { frames: 2714 },
  'game-levels-a': { frames: 4543 },
  'game-levels-b': { frames: 882, leaves: true },
  'game-levels-late': { frames: 3622, leaves: true },
  'game-over-a': { frames: 364, leaves: true },
  'game-over-b': { frames: 2926, leaves: true },
  'game-time-a': { frames: 1631, leaves: true },
  'game-time-b': { frames: 1781, leaves: true },
  'game-time-c': { frames: 444, leaves: true },
  'game-cave': { frames: 1406 },
});

// ------------------------------------------------------------------------------- not recordable with the rig

/** A one-player game at level 1 (or `level`), at the frame the game state is created. */
function newGame(level = 1, seed = 5): { s: Session; game: TheGame } {
  const s = startSession({ name: 'game-unit', seed, steps: [], enterGame: { frame: 443, players: 1, startLevel: level } });
  return { s, game: s.app.state as unknown as TheGame };
}

/** Frames until play runs: the bugs appear, Enter closes GET READY. */
function intoPlay(s: Session, game: TheGame): void {
  for (let f = 0; f < 300 && game.pg[0].state !== 0; f++) {
    if (f === 40) s.app.onKeyDown(VK.RETURN);
    s.app.frame();
  }
  expect(game.pg[0].state).toBe(0);
}

/** What is held from frame `from` to frame `to` of play: L left, R right, D down, A clockwise, B anticlockwise. */
const PLAN: [number, number, string][] = [
  [10, 12, 'L'],
  [30, 70, 'R'],
  [80, 81, 'A'],
  [90, 91, 'B'],
  [95, 96, 'B'],
  [100, 150, 'D'],
  [200, 201, 'A'],
  [210, 260, 'L'],
  [262, 263, 'B'],
  [270, 330, 'D'],
  [340, 344, 'AB'],
  [350, 420, 'LD'],
  [430, 431, 'A'],
  [440, 470, 'RL'],
  [480, 560, 'D'],
];

function playPlan(how: 'keys' | 'joystick' | 'nothing'): string[] {
  const { s, game } = newGame();
  const app = s.app;
  const joy = app.joystick[0];
  if (how === 'joystick') {
    joy.connected = true;
    joy.buttonCount = 8;
  }
  intoPlay(s, game);
  const hashes: string[] = [];
  for (let f = 0; f < 600; f++) {
    let held = '';
    for (const [from, to, keys] of PLAN) if (f >= from && f <= to) held += keys;
    const on = (k: string) => held.includes(k);
    if (how === 'keys') {
      app.keyboard.device[DIK.LEFT] = on('L') ? 0x80 : 0;
      app.keyboard.device[DIK.RIGHT] = on('R') ? 0x80 : 0;
      app.keyboard.device[DIK.DOWN] = on('D') ? 0x80 : 0;
      app.keyboard.device[DIK.SPACE] = on('A') ? 0x80 : 0;
      app.keyboard.device[DIK.RCONTROL] = on('B') ? 0x80 : 0;
    } else if (how === 'joystick') {
      // the stick cannot point left and right at once: left wins, as it does for the keys
      joy.device.lX = on('L') ? -100 : on('R') ? 100 : 0;
      joy.device.lY = on('D') ? 100 : 0;
      joy.device.buttons[0] = on('A') ? 1 : 0;
      joy.device.buttons[1] = on('B') ? 1 : 0;
    }
    app.frame();
    hashes.push(frameHash(app.backBuffer));
  }
  return hashes;
}

it('a joystick steers the capsule exactly like the keys (stick left / right / down, buttons 0 and 1 turn)', () => {
  const keys = playPlan('keys');
  const joystick = playPlan('joystick');
  const nothing = playPlan('nothing');
  expect(joystick).toEqual(keys);
  expect(keys).not.toEqual(nothing);
});

it('joystick button 2 pauses; with the pause menu up the stick and the buttons work it', () => {
  const { s, game } = newGame();
  const app = s.app;
  const joy = app.joystick[0];
  joy.connected = true;
  joy.buttonCount = 8;
  intoPlay(s, game);
  for (let f = 0; f < 30; f++) app.frame();
  // the application looks at the joysticks once every 100 ms (seven frames): hold until it has
  joy.device.buttons[2] = 1;
  for (let f = 0; f < 8 && !game.dlgPause; f++) app.frame();
  joy.device.buttons[2] = 0;
  expect(game.dlgPause).not.toBeNull();
  expect(game.pg[0].state).toBe(1);
  // stick down moves the selection; then button 1 (Esc) closes the menu and resumes
  for (let f = 0; f < 30; f++) app.frame();
  joy.device.lY = 100;
  for (let f = 0; f < 8 && game.dlgPause!.sel === 0; f++) app.frame();
  joy.device.lY = 0;
  expect(game.dlgPause!.sel).toBe(1);
  for (let f = 0; f < 10; f++) app.frame();
  joy.device.buttons[1] = 1;
  for (let f = 0; f < 8 && game.dlgPause!.state !== MENU_CLOSING; f++) app.frame();
  joy.device.buttons[1] = 0;
  for (let f = 0; f < 30; f++) app.frame();
  expect(game.dlgPause).toBeNull();
  expect(game.pg[0].state).toBe(0);
});

it('losing the screen during play opens the pause menu; losing it again while paused builds the menu anew', () => {
  const { s, game } = newGame();
  const app = s.app;
  // not while the bugs appear or GET READY is up
  app.frame();
  app.onActivate(1);
  app.onActivate(3);
  expect(game.dlgPause).toBeNull();
  intoPlay(s, game);
  for (let f = 0; f < 20; f++) app.frame();
  app.onActivate(1);
  app.onActivate(3);
  const first = game.dlgPause;
  const stars = game.pg[0].stars;
  expect(first).not.toBeNull();
  expect(stars).not.toBeNull();
  expect(game.pg[0].state).toBe(1);
  for (let f = 0; f < 30; f++) app.frame();
  app.onKeyDown(VK.DOWN);
  expect(first!.sel).toBe(1);
  app.onActivate(1);
  app.onActivate(3);
  expect(game.dlgPause).not.toBe(first);
  expect(game.dlgPause!.sel).toBe(0);
  expect(game.pg[0].stars).toBe(stars);
  // Enter on RETURN TO GAME
  app.onKeyDown(VK.RETURN);
  for (let f = 0; f < 30; f++) app.frame();
  expect(game.dlgPause).toBeNull();
  expect(game.pg[0].stars).toBeNull();
  expect(game.pg[0].state).toBe(0);
});

it('after lost pictures the screen and the dialog are built again (OnRestore)', () => {
  const { s, game } = newGame();
  for (let f = 0; f < 20; f++) s.app.frame();
  const ready = game.dlgReady;
  const calls = s.app.rng.calls;
  expect(game.onRestore()).toBe(1);
  expect(game.dlgReady).not.toBe(ready);
  // frame colour 1, border colour 1, a new panel 6 + 3
  expect(s.app.rng.calls - calls).toBe(11);
  for (let f = 0; f < 20; f++) s.app.frame();
});
