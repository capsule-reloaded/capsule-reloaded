// `enterState` of a script (the remake only): start a run at the frame in which the original, at the end of a
// game, created the state that follows it: the menu with a score to enter, the interlude scene (id 5) or the
// final scene (id 6). The frames before it (menus, the game) are skipped; everything the new state depends on
// is given by the script, taken from the original's recording:
//
//   "enterState": {
//     "frame": 2890,              the frame whose fade-out ended and created the state (it is black)
//     "state": 6,                 what was created: 1 menu, 5 interlude, 6 final scene
//     "randSinceSeed": 1234,      rand() calls between the game's last seeding and the creation of the state
//     "randCalls": 56789,         the original's rand() count just before the creation (keeps the counts comparable)
//     "background": 3,            which frame<n + 1>.jpg the game left loaded (the menu shows it)
//     "pendingScore": 0, "pendingLevel": 0,     what the game handed over (application + 0x1ce8, + 0x1cec)
//     "settings": { "mode": 0, "startLevel": 25 },   settings fields the menus and the game had changed by then
//     "settingsBytes": [[326, [65, 66, 0]]],       bytes of the settings structure changed by then: [offset, bytes]
//     "lastName": "",             the name typed at an earlier name entry of the run, if any
//     "particleNext": 400         the ring position of the particle emitter (application + 0x1c88): how many
//                                 particles the game has emitted so far, modulo 500; it decides which of two
//                                 overlapping particles is drawn on top
//   }
//
// `randSinceSeed` and `randCalls` come from the recording (meta.json): the count at the end of that frame minus
// what the new state itself draws in it, and the same minus the count at the last entry of `reseeds`
// (tools/dev/find-enter.ts prints them). The state is created by the application's own code for the end of a
// fade-out (CCapsuleApp::UpdateFade).

import type { CapsuleApp } from '../../src/game/app.ts';
import { STATE_GAME, STATE_MENU } from '../../src/game/state.ts';
import type { Compiled } from './script.ts';

export interface EnterState {
  frame: number;
  state: number;
  randSinceSeed: number;
  randCalls: number;
  background?: number;
  pendingScore?: number;
  pendingLevel?: number;
  settings?: Record<string, number>;
  settingsBytes?: [number, number[]][];
  lastName?: string;
  particleNext?: number;
}

/** Puts `app` (just constructed) at the end of frame `jump.frame`. Returns that frame number. */
export function enterState(app: CapsuleApp, seed: number, compiled: Compiled, jump: EnterState): number {
  app.loadAll();
  const st = app.settings as unknown as Record<string, number>;
  for (const [field, value] of Object.entries(jump.settings ?? {})) st[field] = value;
  for (const [offset, bytes] of jump.settingsBytes ?? []) app.settings.bytes.set(bytes, offset);
  app.loadBackground(jump.background ?? 0);
  app.pendingScore = jump.pendingScore ?? 0;
  app.pendingLevel = jump.pendingLevel ?? 0;
  const name = jump.lastName ?? '';
  for (let i = 0; i < name.length; i++) app.lastName[i] = name.charCodeAt(i) & 0xff;

  app.particles.next = jump.particleNext ?? 0;

  // the clock at the start of that frame
  const o = app.options;
  app.ticks = o.startTicks + o.ticksPerFrame * (jump.frame + 1);
  (app as unknown as { lastTicks: number }).lastTicks = app.ticks;
  app.nowMs = Math.round(app.ticks / (o.frequency / 1000));
  app.frameCount = jump.frame;

  // the cheat flag as the script's earlier steps left it
  let cheatFrame = -1;
  for (const [f, v] of compiled.cheats) {
    if (f <= jump.frame && f > cheatFrame) {
      cheatFrame = f;
      app.cheatsOn = v;
    }
  }

  // the random numbers where the original's stood
  app.rng.seed(seed);
  for (let i = 0; i < jump.randSinceSeed; i++) app.rng.rand();
  app.rng.calls = jump.randCalls;

  // the end of the fade-out: the screen goes black and the next state is created
  const a = app as unknown as { updateFade(): void };
  app.state = null;
  app.nextState = jump.state;
  app.fadeState = 2;
  app.fadeLevel = 0;
  app.fadeSpeed = 3.0;
  a.updateFade();
  // the last statement of the frame: the music draw
  const id = app.state ? (app.state as { getId(): number }).getId() : 0;
  const music = id === STATE_GAME ? app.sound[22] : id === STATE_MENU ? app.sound[21] : null;
  if (music && music.isPlaying(0) === 0 && app.rng.int(0, 3500) === 0) music.play(0, 0, 0);
  app.frameCount = jump.frame + 1;
  return jump.frame;
}
