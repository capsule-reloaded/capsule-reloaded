// CBug (spec: board, section 6; spec: menus, section 4): a bug. On a playing field it is a small one
// (24 x 24) that sits in a cell until a line of four removes it; the menus use big ones (40 x 40) as cursor
// and slider knobs and a small one as a helper; the game shows three big ones beside the field.

import { ftol } from '../../engine/num.ts';
import type { Rng } from '../../engine/rng.ts';
import { ANIM_ONCE, ANIM_PINGPONG } from '../../engine/sprite.ts';
import { SND, type CapsuleApp } from '../app.ts';
import { CapsuleSprite, ID_BLUE, ID_COLOUR, ID_RED, ID_YELLOW } from './capsuleSprite.ts';

export const BUG_ANIM_IDLE = 0;
export const BUG_ANIM_DIE = 1;
export const BUG_ANIM_LAUGH = 2;

/** What a bug on a field uses of its playground (CPlayground, spec: board 14). */
export interface BugField {
  yellowCount: number;
  blueCount: number;
  redCount: number;
  /** the game state that owns the field: its three big bugs beside the field (red, blue, yellow) */
  game: { hudBug: Bug[] };
  /** where the field's draws other than bugs, capsules and rewards come from (the game's numbers but in own draws) */
  readonly moreDraws?: Rng;
  /** the falling capsule: type 0 = a normal capsule */
  capsule: { type: number };
  killCounter: number;
  /** float32 seconds until the next speed-up */
  speedTimer: number;
  /** the level's speed-up interval, seconds */
  interval: number;
  /** the speed is at the level's limit (read by the correction `speedLimit` only) */
  atTopSpeed(): boolean;
  /** AddScore: score += killCounter * points */
  addScore(points: number): void;
  /** SpawnPuff: the particles of a bug that has finished dying */
  spawnPuff(bug: Bug): void;
}

const IDLE = [18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28];
const DIE_FIELD = [0, 1, 2, 3, 4, 5, 6];
const DIE_HUD = [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1, 0];
const LAUGH: number[] = [];
for (let i = 0; i < 6; i++) for (let f = 7; f <= 17; f++) LAUGH.push(f);

export class Bug extends CapsuleSprite<BugField> {
  /** 1 for a big bug (40 x 40: beside the field, menu cursor, slider knob), 0 for a small one */
  hud = 0;

  /**
   * Init. `id` carries the colour (ID_RED, ID_BLUE, ID_YELLOW) and other bits; `pg` is the field
   * the bug lives on, or null; `hud` 1 = big. Draws one random number (the speed of its idle animation).
   */
  initBug(app: CapsuleApp, id: number, pg: BugField | null, hud: number): void {
    this.app = app;
    this.init(id, null);
    this.pg = pg;
    this.hud = hud;
    let sheet;
    switch ((id & ID_COLOUR) >>> 0) {
      case ID_YELLOW:
        sheet = hud ? app.bugYellowBig : app.bugYellowSmall;
        break;
      case ID_BLUE:
        sheet = hud ? app.bugBlueBig : app.bugBlueSmall;
        break;
      case ID_RED:
        sheet = hud ? app.bugRedBig : app.bugRedSmall;
        break;
      default:
        return;
    }
    // (own draws in a network match: the field's own numbers, src/game/play/playground.ts)
    const s = (pg?.moreDraws ?? app.rng).int(15, 25);
    this.addAnimation(sheet, IDLE, 11, s, ANIM_PINGPONG);
    this.addAnimation(sheet, hud ? DIE_HUD : DIE_FIELD, hud ? 13 : 7, 10, ANIM_ONCE);
    this.addAnimation(sheet, LAUGH, 66, 30, ANIM_ONCE);
    this.setAnimation(BUG_ANIM_IDLE);
  }

  private get colour(): number {
    return (this.id & ID_COLOUR) >>> 0;
  }

  /** Die (virtual slot 6) */
  die(): void {
    if (this.anim === BUG_ANIM_DIE) return;
    const pg = this.pg;
    const app = this.app;
    if (pg && app) {
      app.playSound(SND.BUG_DIE);
      switch (this.colour) {
        case ID_YELLOW:
          app.sound[SND.BUG_LAUGH_YELLOW].stop(0);
          pg.yellowCount -= 1;
          pg.game.hudBug[2].die();
          break;
        case ID_BLUE:
          app.sound[SND.BUG_LAUGH_BLUE].stop(0);
          pg.blueCount -= 1;
          pg.game.hudBug[1].die();
          break;
        case ID_RED:
          app.sound[SND.BUG_LAUGH_RED].stop(0);
          pg.redCount -= 1;
          pg.game.hudBug[0].die();
          break;
        default:
          break;
      }
      if (app.fixes.specialKillsScore && pg.capsule.type !== 0) {
        // correction `specialKillsScore`: under a Bomber, Flasher or teasing capsule the bug is worth 50, outside
        // the count of the capsule (as a popped part scores its 10). The count is left alone: it neither grows
        // (a special capsule earns no reward) nor goes back to 0.
        const saved = pg.killCounter;
        pg.killCounter = 1;
        pg.addScore(50);
        pg.killCounter = saved;
      } else {
        if (pg.capsule.type === 0) pg.killCounter += 1;
        else pg.killCounter = 0;
        pg.addScore(50);
      }
      if (app.fixes.speedLimit && pg.atTopSpeed()) {
        // correction `speedLimit`: at the level's top speed there is no speed-up to count down to and the
        // countdown rests at 0.00 (playground.ts): a bug gives no seconds back
      } else {
        pg.speedTimer = Math.fround(pg.speedTimer + 5.0);
        if (Math.fround(pg.interval) < pg.speedTimer) pg.speedTimer = Math.fround(pg.interval);
      }
    }
    this.setAnimation(BUG_ANIM_DIE);
  }

  /** Virtual slot 6 is Die. */
  override kill(): void {
    this.die();
  }

  /** Laugh: the big bugs beside the field only. */
  laugh(): void {
    if (this.anim === BUG_ANIM_LAUGH || this.anim === BUG_ANIM_DIE || !this.active) return;
    const app = this.app;
    if (app) {
      const c = this.colour;
      app.playSound(c === ID_YELLOW ? SND.BUG_LAUGH_YELLOW : c === ID_BLUE ? SND.BUG_LAUGH_BLUE : SND.BUG_LAUGH_RED);
    }
    this.setAnimation(BUG_ANIM_LAUGH);
  }

  /** Update (virtual slot 2) */
  override update(dt: number, _user?: unknown): void {
    if (this.active !== 1) return;
    super.update(dt);
    if (this.anim === BUG_ANIM_LAUGH && this.finished !== 0) this.setAnimation(BUG_ANIM_IDLE);
    if (this.anim === BUG_ANIM_DIE && this.finished === 1 && this.hud === 0) {
      if (this.pg) this.pg.spawnPuff(this);
      else if (this.app) this.app.burst(ftol(this.x) + 12, ftol(this.y) + 12, 6.0, 50);
      this.active = 0;
    }
  }
}
