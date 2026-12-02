// IAppState (spec: app, section 2.2): what the application runs, one at a time. The intro, the menus, the
// game and the two scenes implement it.

import type { Surface } from '../engine/surface.ts';
import type { Writer } from '../engine/writer.ts';
import type { CapsuleApp } from './app.ts';
import type { Settings } from './settings.ts';

export const STATE_MENU = 1;
export const STATE_GAME = 2;
export const STATE_INTRO = 3;
export const STATE_INTERLUDE = 5;
export const STATE_FINAL = 6;

export abstract class AppState {
  /** 1 menu, 2 game, 3 intro, 5 interlude scene, 6 final scene */
  id = 0;
  font!: Writer;
  app!: CapsuleApp;
  settings!: Settings;
  /** the game state only: what follows it (1 menu, 4 menu and the web site, 5 interlude, 6 final scene) */
  nextState = 1;

  /** slot 1 (of the base class). Returns an engine result code, 1 = success. */
  init(app: CapsuleApp): number {
    this.app = app;
    this.settings = app.settings;
    this.font = app.font;
    return 1;
  }

  /** slot 2: release what init made; called before the state is dropped. */
  shutdown(): void {}

  /** slot 3: once per frame, before draw. 1 = keep running, 0 = finished, 2 = quit the application. */
  abstract update(dt: number): number;

  /** slot 4: draw the whole frame into the back buffer. */
  abstract draw(target: Surface): void;

  /** slot 5: non-zero when joystick up / down / buttons should arrive as key presses this frame. */
  abstract acceptsJoyNav(): number;

  /** slot 6: a WM_KEYDOWN virtual key (also the keys made from the joystick). */
  onKeyDown(_vk: number): void {}

  /** slot 10: a WM_CHAR character, 1..254. */
  onChar(_ch: number): void {}

  /** slot 11: the pictures were reloaded. */
  onRestore(): number {
    return 1;
  }

  /** slot 12 */
  getId(): number {
    return this.id;
  }
}
