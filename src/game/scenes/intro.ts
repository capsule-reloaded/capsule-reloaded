// CDieselIntro (spec: app, section 11): the title picture fades in over one second, the game loads
// during one frame, the picture stays one second and fades out over one second. On the classic pages nothing skips it
// (the modern pages can: `skip`).

import { f32, ftol } from '../../engine/num.ts';
import type { Surface } from '../../engine/surface.ts';
import type { CapsuleApp } from '../app.ts';
import { AppState, STATE_INTRO } from '../state.ts';
import { blackBackground, reloadedTitle } from './reloadedTitle.ts';

export class Intro extends AppState {
  private pictures: Surface[] = [];
  private loader: (() => number) | null = null;
  /** fade value / timer (float32) */
  private alpha = 0;
  /** 0 fade in, 2 load, 1 hold, 3 fade out, 4 done */
  private phase = 0;
  /** modern pages (src/game/modern.ts `skipIntro`): the player asked to skip; the picture fades out once loaded */
  private skipping = false;

  /** Start: `names` are pictures of the skin archive; `loader` is called once the first is shown. */
  start(app: CapsuleApp, names: string[], loader: () => number): number {
    super.init(app);
    this.id = STATE_INTRO;
    this.shutdown();
    this.loader = loader;
    for (const name of names) {
      const s = app.loadPicture(name);
      // correction `reloadedTitle`: RELOADED EDITION 1998-2026 under the logo
      if (s && app.fixes.reloadedTitle && name === 'intro2.gif') reloadedTitle(s);
      // correction `titleBlack`: the picture's dark dots around the logo made black
      if (s && app.fixes.titleBlack && name === 'intro2.gif') blackBackground(s);
      if (s) this.pictures.push(s);
    }
    app.backBuffer.fill(0, null);
    this.alpha = 0;
    this.phase = 0;
    return 1;
  }

  /** Shutdown */
  override shutdown(): void {
    this.pictures = [];
    this.alpha = 0;
    this.loader = null;
  }

  /** Update */
  update(dt: number): number {
    switch (this.phase) {
      case 0:
        this.alpha = f32(this.alpha + dt);
        if (1.0 < this.alpha) {
          this.alpha = 1.0;
          this.phase = this.pictures.length === 1 ? 2 : 1;
        }
        return 1;
      case 2:
        if (this.loader && this.loader() === 1) {
          this.phase = 1;
          if (this.skipping) this.skip();
          return 1;
        }
        return 2;
      case 1:
        this.alpha = f32(this.alpha - dt);
        if (this.alpha < 0.0) {
          this.phase = 3;
          this.alpha = 1.0;
        }
        return 1;
      case 3:
        this.alpha = f32(this.alpha - dt);
        if (this.alpha < 0.0) {
          this.pictures.shift();
          this.alpha = 0;
          this.phase = this.pictures.length !== 0 ? 0 : 4;
        }
        return 1;
      case 4:
        this.shutdown();
        return 0;
      default:
        return 1;
    }
  }

  /**
   * Modern pages only (src/game/modern.ts): end the intro early. The game still loads first (one frame, as
   * always); then the picture fades out in a quarter of a second instead of staying.
   */
  skip(): void {
    this.skipping = true;
    if (this.phase === 1) {
      this.phase = 3;
      this.alpha = 0.25;
    } else if (this.phase === 3 && this.alpha > 0.25) this.alpha = 0.25;
    else if (this.phase === 0) this.alpha = 1.0; // loads with the next frame
  }

  /** Draw */
  draw(target: Surface): void {
    if (this.pictures.length === 0) {
      target.fill(0, null);
      return;
    }
    const p = this.pictures[0];
    const rgb = p.getPixelRGB(0, 0);
    if (p.width < target.width || p.height < target.height) target.fill(rgb, null);
    target.blit((target.width >> 1) - (p.width >> 1), (target.height >> 1) - (p.height >> 1), p, null, 0);
    let a = this.alpha;
    if (a < 0.0) a = 0.0;
    else if (a > 1.0) a = 1.0;
    if (this.phase === 1 || this.phase === 2) a = 1.0;
    const work = this.app.work;
    work.blit(0, 0, target, null, 0);
    work.fade(null, ftol(a * 255.0));
    target.blit(0, 0, work, null, 0);
  }

  acceptsJoyNav(): number {
    return 0;
  }
}
