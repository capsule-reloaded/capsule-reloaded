// CFinalScene (spec: app section 13, spec: game section 13): one class, two scenes. Id 5, the
// interlude after level 20: stars, the logo, and after 5 seconds a panel saying that five
// more levels follow. Id 6, the ending after level 25: the same with a swarm of big bugs that chase the stars'
// vanishing point and pop one after the other, and the panel after 30 seconds. Enter or Esc brings the panel
// up at once; with the panel up they end the scene.

import { VK } from '../../engine/input.ts';
import { CENTER, cosf, f32, ftol, sinf, Vec2 } from '../../engine/num.ts';
import { BLIT_KEY, type Surface } from '../../engine/surface.ts';
import { SH, SND, SW, type CapsuleApp } from '../app.ts';
import { CapsuleMenu, MOUSE_LEFT_DOWN, MOUSE_RIGHT_DOWN, type MouseTaker } from '../menu/capsuleMenu.ts';
import { Bug, BUG_ANIM_DIE } from '../play/bug.ts';
import { AppState, STATE_FINAL, STATE_INTERLUDE } from '../state.ts';
import { DieselStars } from './stars.ts';

const TWO_PI = 6.2831854820251465; // the float32 of 2 pi, widened
/** How strongly a bug is pulled to the vanishing point, per second. */
const CHASE = 1.5;
/** Language strings of the panel. */
const STR_CONGRATULATIONS = 45;
const STR_WINNER = 9;
const STR_ENTER_START = 22;
/** Not in the language files: the same in every language. */
const MORE_LEVELS = '...BUT THERE ARE STILL 5 MORE LEVELS TO GO...';

export class FinalScene extends AppState implements MouseTaker {
  /** what `update` returns: 0 = the scene has ended */
  running = 1;
  readonly stars = new DieselStars();
  /** seconds until the next bug appears or starts to pop (float32) */
  spawnTimer = 0;
  bugs: Bug[] = [];
  logo: Surface | null = null;
  /** where the vanishing point is on its way around the screen, radians (float32) */
  angle = 0;
  /** the panel with the texts */
  readonly panel = new CapsuleMenu();
  /** seconds until the panel shows (float32); the panel is shown while this is below 0 */
  waitTimer = 0;
  /** 0 = bugs are being added, 1 = bugs are popping */
  phase = 0;

  /** Start: `id` 5 = interlude, 6 = ending. Draws 15006 random numbers (stars, panel). */
  start(app: CapsuleApp, id: number): number {
    super.init(app);
    this.id = id;
    this.stars.init(app, 0, 5000, 100.0, 0, null, app.work);
    this.spawnTimer = 5.0;
    this.logo = app.logo;
    this.angle = 0.0;
    this.waitTimer = 30.0;
    const panel = this.panel;
    const lang = app.language;
    panel.init(app, SW >> 1, SH >> 1, 500, 250);
    panel.drawLineTop(lang.get(STR_CONGRATULATIONS), CENTER, 4, 0);
    panel.drawLineTop(lang.get(STR_WINNER), CENTER, 5, 0);
    if (this.getId() === STATE_INTERLUDE) {
      panel.drawLineTop(MORE_LEVELS, CENTER, 6, 0);
      this.waitTimer = 5.0;
    }
    panel.drawLineBottom(lang.get(STR_ENTER_START), CENTER, 0, 0);
    app.playSound(SND.LEVEL_COMPLETE);
    return 1;
  }

  /** Shutdown */
  override shutdown(): void {
    for (const b of this.bugs) b.releaseAnimations();
    this.bugs = [];
    this.panel.destroy();
    this.stars.reset();
  }

  /** Update: returns `running`. */
  update(dt: number): number {
    const app = this.app;
    const rng = app.rng;

    // the vanishing point of the stars, which is also what the bugs chase, circles the screen
    this.angle = f32(dt + this.angle);
    if (TWO_PI < this.angle) this.angle = f32(this.angle - TWO_PI);
    this.waitTimer = f32(this.waitTimer - dt);
    const halfW = f32(SW >> 1);
    const halfH = f32(SH >> 1);
    const tx = f32(halfW + halfW * cosf(this.angle));
    const ty = f32(halfH + halfH * sinf(this.angle));
    this.stars.setCentre(ftol(tx), ftol(ty));
    this.stars.setDelta(dt);

    // the ending only: a new bug every tenth of a second until there are 30, then one bug after the other pops
    this.spawnTimer = f32(this.spawnTimer - dt);
    if (this.spawnTimer < 0.0 && this.getId() === STATE_FINAL) {
      if (this.phase === 0) {
        const bug = new Bug();
        bug.initBug(app, app.randomBugColour() | 1, null, 1);
        bug.x = 0.0;
        bug.y = 0.0;
        const speed = rng.float(10.0, 100.0);
        const dir = rng.float(0.0, f32(TWO_PI));
        bug.setVelocityPolar(dir, speed);
        this.bugs.push(bug);
        app.playSound(SND.MENU_MOVE);
        app.playSoundNoRestart(SND.BOMB_DROP);
        if (this.bugs.length === 30) this.phase = 1;
      } else if (this.phase === 1) {
        if (this.bugs.length === 0) this.phase = 0;
        else {
          // the last bug of the list that is not popping yet
          for (let i = this.bugs.length - 1; i >= 0; i--) {
            if (this.bugs[i].anim !== BUG_ANIM_DIE) {
              this.bugs[i].setAnimation(BUG_ANIM_DIE);
              break;
            }
          }
        }
      }
      this.spawnTimer = rng.float(f32(0.1), f32(0.11));
    }

    for (let i = 0; i < this.bugs.length; i++) {
      const b = this.bugs[i];
      b.update(dt);
      if (b.y < ty) b.y = f32((ty - b.y) * CHASE * dt + b.y);
      if (ty < b.y) b.y = f32(b.y - (b.y - ty) * CHASE * dt);
      if (b.x < tx) b.x = f32((tx - b.x) * CHASE * dt + b.x);
      if (tx < b.x) b.x = f32(b.x - CHASE * (b.x - tx) * dt);
      if (this.phase === 1 && b.finished !== 0) {
        // popped: particles and one of three sounds. The bugs after it in the list miss this frame's update.
        app.burst(ftol(b.x) + 20, ftol(b.y) + 20, 20.0, 70);
        const k = rng.int(0, 2);
        app.playSound(k === 0 ? SND.BUG_DIE : k === 1 ? SND.BOMB_EXPLODE : SND.BOMB_NOEFFECT);
        b.releaseAnimations();
        this.bugs.splice(i, 1);
        break;
      }
    }

    // particles are pushed away from the vanishing point
    const v = new Vec2(f32(tx - halfW), f32(ty - halfH));
    v.set(-v.x, -v.y);
    v.scale(10.0);
    app.particles.applyForce(v, dt);

    if (this.waitTimer < 0.0) this.panel.update(dt);
    return this.running;
  }

  /** Draw */
  draw(target: Surface): void {
    const work = this.app.work;
    work.fill(0, null);
    this.stars.draw(work);
    target.blit(0, 0, work, null, 0);
    for (const b of this.bugs) b.draw(target, BLIT_KEY);
    if (this.logo) target.blit(CENTER, 10, this.logo, null, BLIT_KEY);
    if (this.waitTimer < 0.0) this.panel.draw(target, Math.trunc(target.width / 2), Math.trunc(target.height / 2));
  }

  /**
   * slot 5: the joystick acts as Enter / Esc once the panel is up. With `endingPad` (D 29) it does
   * from the start, so that a gamepad or the TV remote can bring the panel up at once, as the keys can.
   */
  acceptsJoyNav(): number {
    if (this.app.fixes.endingPad) return 1;
    return this.waitTimer < 0.0 ? 1 : 0;
  }

  /** OnKeyDown: Enter or Esc: first the panel, then the end. */
  override onKeyDown(vk: number): void {
    if (vk !== VK.RETURN && vk !== VK.ESCAPE) return;
    if (0.0 < this.waitTimer) this.waitTimer = 0.0;
    else this.running = 0;
  }

  // ============================================================================== the mouse (mouseMenus)

  /** `mouseMenus`: the mouse acts in the whole scene. */
  wantsMouse(): boolean {
    return true;
  }

  /** `mouseMenus`: before the panel is up the whole screen takes a click; then the panel. */
  mouseOver(x: number, y: number): boolean {
    return 0.0 < this.waitTimer || this.panel.contains(x, y);
  }

  /**
   * `mouseMenus`: before the panel is up, a click anywhere brings it up at once, as Enter (the right button: Esc)
   * does; once it is up, its hint line ENTER - START is clicked as on any panel (CapsuleMenu.onMouse).
   */
  onMouse(kind: number, x: number, y: number): void {
    if (0.0 < this.waitTimer) {
      if (kind === MOUSE_LEFT_DOWN) this.app.onKeyDown(VK.RETURN);
      else if (kind === MOUSE_RIGHT_DOWN) this.app.onKeyDown(VK.ESCAPE);
    } else this.panel.onMouse(kind, x, y);
  }
}
