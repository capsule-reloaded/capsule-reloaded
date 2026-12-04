// CTheGame (spec: game): the game state: one or two playing fields (CPlayground), the screen around them
// (score, level, speed, next capsule, the three big bugs that count the bugs left), the dialogs (GET READY,
// pause, level complete, game over) and what follows the game (menu, the scenes after levels 20 and 25, the
// next level or round).
//
// The whole game screen is kept in `buffer`: fixed parts are drawn into it once per level, values when they
// change or every frame. Each frame the buffer is copied to the screen and the dialogs are drawn on top.

import { VK } from '../../engine/input.ts';
import { CENTER, f32, ftol, type Rect } from '../../engine/num.ts';
import { BLIT_KEY, Surface } from '../../engine/surface.ts';
import { BLUE, RED, SH, SND, SW, YELLOW, type CapsuleApp } from '../app.ts';
import { CapsuleMenu } from '../menu/capsuleMenu.ts';
import { AppState, STATE_GAME } from '../state.ts';
import { Bug, BUG_ANIM_DIE, BUG_ANIM_IDLE } from './bug.ts';
import { ID_COLOUR } from './capsuleSprite.ts';
import { ownDrawsOn, PG_APPEARING, PG_COMPLETE, PG_OVER, PG_PAUSED, PG_PLAYING, PG_READY, Playground } from './playground.ts';
import { reloadedText } from './reloadedTexts.ts';
import { roundCompleteText } from '../translations.ts';
import { padKeys } from '../modern.ts';

/** The dark grey of the panels: every value is redrawn on a fill of this colour. */
const PANEL = 0x101010;

/** Indices of the language strings this state uses. */
const L = {
  NEXT: 0x00,
  BEST_SCORE: 0x01,
  BEST: 0x02,
  SPEED: 0x03,
  NEXT_SPEED: 0x04,
  SECONDS: 0x05,
  BUGS: 0x06,
  GAME_OVER: 0x07,
  CONGRATULATIONS_PLAYER: 0x08,
  YOU_ARE_A_WINNER: 0x09,
  WINS: 0x0a,
  YOUR_TIME: 0x0b,
  GET_READY: 0x0c,
  RETURN_TO_GAME: 0x0d,
  EXIT_TO_MAIN_MENU: 0x0e,
  EXIT_GAME: 0x0f,
  ENTER_SELECT: 0x10,
  ESC_BACK: 0x11,
  ENTER_CONFIRM: 0x14,
  ENTER_START: 0x16,
  SCORE: 0x26,
  LEVEL: 0x27,
  TIME: 0x28,
  CONGRATULATIONS: 0x2d,
  COMPLETE: 0x42,
  ROUND: 0x43,
} as const;

/** A number as the C format `%.<n>d` prints it: at least `n` digits. */
function digits(v: number, n: number): string {
  const s = String(Math.abs(v)).padStart(n, '0');
  return v < 0 ? '-' + s : s;
}

/** The low byte, as the original's uint8 casts and byte fields take it. */
function u8(v: number): number {
  return v & 0xff;
}

export class TheGame extends AppState {
  /**
   * The three big bugs beside the field: red, blue, yellow. They are set up with one player only. With two
   * players they stay as constructed: inactive, without animations, so that laughing and dying do nothing.
   * (The original leaves their memory uninitialised there, and its random laugh can crash a two-player game:
   * spec: game, corrections after measurement.)
   */
  readonly hudBug: Bug[] = [new Bug(), new Bug(), new Bug()];
  /** `pg[0]`: the one-player field, with two players the right field ("player 2"); `pg[1]`: the left field ("player 1") */
  readonly pg: [Playground, Playground] = [new Playground(), new Playground()];
  /** the picture of the whole game screen */
  readonly buffer = new Surface();
  /** the dialogs: pause menu, game over / winner, level or round complete, GET READY */
  dlgPause: CapsuleMenu | null = null;
  dlgOver: CapsuleMenu | null = null;
  dlgDone: CapsuleMenu | null = null;
  dlgReady: CapsuleMenu | null = null;
  players = 1;
  /** game clock (milliseconds) of the last flash of the next-capsule slot */
  flashMs = 0;
  /** two players: 0 = player 1 (`pg[1]`) won the last round, 1 = player 2 (`pg[0]`) */
  roundWinner = 0;
  /** level of `pg[0]` */
  level = 1;
  /** level of `pg[1]`; equals `level` with one player */
  level2 = 1;
  roundsToWin = 0;
  /** rounds won by player 1 (`pg[1]`, left) and by player 2 (`pg[0]`, right) */
  winsP1 = 0;
  winsP2 = 0;
  /** 0 NORMAL, 1 TIME CHALLENGE */
  mode = 0;
  /** the time-challenge clock, milliseconds */
  timeMs = 0;
  /** seconds before a random big bug laughs (float32) */
  laughTimer = 0.0;
  /** what `update` returns: 1 run, 0 leave to `nextState`, 2 quit */
  runState = 1;

  // Network matches only (`MatchSetup.readyDelay`, src/game/modern.ts `applyPads`).
  /** GET READY: the players who pressed CONFIRM since it opened (bits, left to right) */
  readyMask = 0;
  /** GET READY: frames until it closes, once every player is ready; -1: not everybody yet; -2: closed */
  readyIn = -1;
  /** GET READY: the players its line names as awaited (-1: no line drawn yet) */
  readyShown = -1;
  /** a round's or the match's panel: frames until it closes after the first press; -1: none yet; -2: closed */
  panelIn = -1;

  // What follows is used by corrections only (src/game/fixes.ts); the original has none of it.
  /** `exactClock`: the part of the time-challenge clock that is less than a millisecond */
  timeFrac = 0;
  /** `teasingOnce`: teasing capsules already sent for the current capsule of `pg[0]` and of `pg[1]` */
  readonly teaseSent: [number, number] = [0, 0];
  /** `drawnRounds`: how each field ended the round (PG_COMPLETE or PG_OVER), 0 while it has not */
  readonly ended: [number, number] = [0, 0];
  /** `drawnRounds`: frames the other field has played on since the first field ended */
  graceFrames = 0;
  /** `drawnRounds`: the round has its result (the panel is up) */
  roundDecided = false;
  /**
   * Network games (`MatchSetup.settleDelay`): the round has its result, which shows in `settleIn` frames; the
   * fields still playing play on meanwhile (nothing they do changes the result). -3: no result waiting; -1: a
   * draw; else the field (`pg` index, or `fields` index with 3 and 4 players) whose player wins.
   */
  settleWinner = -3;
  settleIn = 0;
  /** `drawnRounds`: the result is a draw: nobody wins the round and it is played again */
  roundDrawn = false;
  /** `speedLimit`: the colour of the four frames of a one-player game (to draw the speed box again) */
  frameColour = 0;

  // ============================================================================================ set-up

  /** Enter (virtual slot 1) */
  override init(app: CapsuleApp): number {
    super.init(app);
    this.id = STATE_GAME;
    this.nextState = 1;
    // the original seeds its random numbers again here, as at every level start
    app.seedRandom();
    this.buffer.create(SW, SH);
    const st = this.settings;
    const m = app.match;
    if (m) {
      // the modern pages (src/game/modern.ts): the match's choices, not the settings'; player 0 is the left field
      // (`pg[1]` with two players)
      this.players = m.players;
      this.roundsToWin = m.roundsToWin;
      this.mode = m.players === 1 ? m.mode : 0;
      if (this.players === 1) {
        this.level = m.levels[0];
        this.level2 = m.levels[0];
        this.pg[0].score = app.pendingScore | 0;
      } else {
        this.level = m.levels[1];
        this.level2 = m.levels[0];
      }
    } else {
      this.players = st.players;
      this.roundsToWin = st.roundsToWin;
      this.mode = st.mode;
      if (this.players === 1) {
        this.level = st.startLevel;
        this.level2 = st.startLevel;
        // 0 after the menu; the score so far after the scene that follows level 20
        this.pg[0].score = app.pendingScore | 0;
      } else {
        this.level = st.p2Level;
        this.level2 = st.p1Level;
        this.mode = 0;
      }
    }
    this.setupLevel(this.level, this.level2);
    return 1;
  }

  /**
   * SetupLevel: a level (one player) or a round (two players) begins: random numbers seeded again,
   * the screen, GET READY, the fields.
   */
  setupLevel(lvl: number, lvl2: number): void {
    const app = this.app;
    app.seedRandom();
    // same draw, own draws: the seed of the fields' own numbers for this round (none of the game's numbers is drawn)
    if (app.sameDrawOn() || ownDrawsOn(app)) app.startDraws();
    if (this.players === 2) {
      if (lvl >>> 0 > 20) lvl = 20;
      if (lvl2 >>> 0 > 20) lvl2 = 20;
    }
    this.level = lvl;
    this.level2 = lvl2;
    this.timeMs = 0;
    this.roundWinner = 0;
    this.flashMs = 0;
    this.timeFrac = 0;
    this.teaseSent[0] = 0;
    this.teaseSent[1] = 0;
    this.ended[0] = 0;
    this.ended[1] = 0;
    this.graceFrames = 0;
    this.roundDecided = false;
    this.settleWinner = -3;
    this.settleIn = 0;
    this.roundDrawn = false;
    this.buildBackground();
    this.dlgReady = null;
    this.showGetReady();
    const st = this.settings;
    const pg = this.pg;
    // the modern pages (src/game/modern.ts): each field reads its player's pad, as five virtual keys; no joystick
    const modern = app.match !== null;
    if (this.players === 1) {
      pg[0].init(this.level, 0, this, modern ? null : app.joystick[0]);
      if (modern) pg[0].capsule.setKeys(...padKeys(0));
      else pg[0].capsule.setKeys(st.key(0, 0), st.key(1, 0), st.key(2, 0), st.key(4, 0), st.key(3, 0));
      // a bug that did not explode in the level before keeps its old animations (and its old idle speed)
      this.hudBug[0].initBug(app, 0x80000001, null, 1);
      this.hudBug[1].initBug(app, 0x40000001, null, 1);
      this.hudBug[2].initBug(app, 0x20000001, null, 1);
      this.hudBug[0].x = 105.0;
      this.hudBug[0].y = 410.0;
      this.hudBug[1].x = 70.0;
      this.hudBug[1].y = 480.0;
      this.hudBug[2].x = 140.0;
      this.hudBug[2].y = 480.0;
    } else if (modern) {
      pg[0].init(this.level, 0, this, null);
      pg[1].init(this.level2, 1, this, null);
      pg[0].capsule.setKeys(...padKeys(1));
      pg[1].capsule.setKeys(...padKeys(0));
    } else {
      pg[0].init(this.level, 0, this, app.joystick[0]);
      pg[1].init(this.level2, 1, this, app.joystick[1]);
      pg[0].capsule.setKeys(st.key(0, 0), st.key(1, 0), st.key(2, 0), st.key(4, 0), st.key(3, 0));
      pg[1].capsule.setKeys(st.key(0, 1), st.key(1, 1), st.key(2, 1), st.key(4, 1), st.key(3, 1));
    }
    this.drawLevel();
    this.drawScore();
    this.drawSpeed();
    this.laughTimer = app.rng.float(10.0, 60.0);
  }

  /** Exit (virtual slot 2) */
  override shutdown(): void {
    if (!this.app) return;
    const tick = this.app.sound[SND.TICK];
    tick.stop(0);
    tick.stop(1);
    for (const b of this.hudBug) b.releaseAnimations();
    this.dlgPause = null;
    this.dlgOver = null;
    this.dlgDone = null;
    this.dlgReady = null;
    this.pg[0].clear();
    this.pg[1].clear();
    this.buffer.free();
  }

  // =========================================================================================== drawing

  /**
   * DrawTextCentered: `str` centred between the left and right edge of `r` (3 pixels to the right).
   * With `centredTexts` (D 21) on the middle, see `Writer.centredBetween`.
   */
  protected drawTextCentered(r: Rect, y: number, str: string): void {
    const x = this.font.centredBetween(r.left, r.right, str);
    this.font.drawText(x, y, this.buffer, str, 1);
  }

  protected text(i: number): string {
    return this.app.language.get(i);
  }

  /** A time as the game prints it: minutes, seconds, hundredths. */
  private time(ms: number): string {
    const [m, s, cs] = this.app.splitTime(ms);
    return `${digits(m, 2)}:${digits(s, 2)}:${digits(cs, 2)}`;
  }

  /** the top entry of the best-score table */
  private bestScore(): number {
    return this.settings.u32(this.settings.scoreOffset(0));
  }

  /** the best time of a level, milliseconds */
  private bestTime(level: number): number {
    return this.settings.u32(this.settings.timeOffset(level, 0));
  }

  /**
   * BuildBackground: the background picture of the level and the frames with their labels. One
   * random number with one player (the colour of the four frames), two with two players.
   */
  buildBackground(): number {
    const app = this.app;
    const buffer = this.buffer;
    const font = this.font;
    const level = this.level >>> 0;
    const i = level < 11 ? 0 : level < 16 ? 1 : level < 21 ? 2 : 3;
    buffer.blit(0, 0, app.loadBackground(i), null, 0);
    if (this.players === 1) {
      const c = app.randomBugColour();
      this.frameColour = c;
      let r: Rect = { left: 590, top: 10, right: 760, bottom: 130 };
      app.drawFrame(buffer, 590, 10, 170, 120, c);
      this.drawTextCentered(r, 90, this.text(L.NEXT));
      r = { left: 40, top: 10, right: 210, bottom: 210 };
      app.drawFrame(buffer, 40, 10, 170, 200, c);
      if (this.mode === 0) {
        this.drawTextCentered(r, 40, this.text(L.SCORE));
        this.drawTextCentered(r, 85, this.text(L.BEST_SCORE));
      } else {
        this.drawTextCentered(r, 40, this.text(L.TIME));
        this.drawTextCentered(r, 85, this.text(L.BEST));
      }
      this.drawTextCentered(r, 130, this.text(L.LEVEL));
      r = { left: 590, top: 380, right: 760, bottom: 580 };
      app.drawFrame(buffer, 590, 380, 170, 200, c);
      this.drawTextCentered(r, 404, this.text(L.SPEED));
      this.drawTextCentered(r, 476, this.text(L.NEXT_SPEED));
      this.drawTextCentered(r, 524, this.text(L.SECONDS));
      app.drawFrame(buffer, 40, 380, 170, 200, c);
      const s = this.mode === 0 ? digits(this.bestScore(), 8) : this.time(this.bestTime(this.level));
      buffer.fill(PANEL, { left: 83, top: 105, right: 131, bottom: 114 });
      font.drawText(83, 105, buffer, s, 1);
    } else {
      const c1 = app.randomBugColour();
      const c2 = app.randomBugColour();
      app.drawFrame(buffer, 650, 0, 150, 110, c1);
      this.drawTextCentered({ left: 650, top: 0, right: 800, bottom: 110 }, 70, this.text(L.NEXT));
      app.drawFrame(buffer, 250, 0, 150, 110, c2);
      this.drawTextCentered({ left: 250, top: 0, right: 400, bottom: 110 }, 70, this.text(L.NEXT));
      app.drawFrame(buffer, 400, 0, 250, 110, c1);
      font.drawText(425, 25, buffer, this.text(L.SCORE), 1);
      font.drawText(425, 40, buffer, this.text(L.BUGS), 1);
      font.drawText(425, 55, buffer, this.text(L.SPEED), 1);
      font.drawText(425, 70, buffer, this.text(L.TIME), 1);
      app.drawFrame(buffer, 0, 0, 250, 110, c2);
      font.drawText(25, 25, buffer, this.text(L.SCORE), 1);
      font.drawText(25, 40, buffer, this.text(L.BUGS), 1);
      font.drawText(25, 55, buffer, this.text(L.SPEED), 1);
      font.drawText(25, 70, buffer, this.text(L.TIME), 1);
    }
    return 1;
  }

  /**
   * Snapshots (src/game/modern.ts): the parts of `buffer` that `draw` covers whole (the fields) before anything
   * reads them; they need not be saved.
   */
  volatileRects(): Rect[] {
    if (this.players === 1) return [{ left: 232, top: 0, right: 568, bottom: 480 }];
    return [
      { left: 414, top: 110, right: 750, bottom: 590 },
      { left: 50, top: 110, right: 386, bottom: 590 },
    ];
  }

  /** DrawLevel: one player only. */
  drawLevel(): void {
    if (this.players === 1) this.font.drawText(110, 150, this.buffer, digits(this.level, 2), 1);
  }

  /**
   * DrawScore: the score (or the time-challenge clock). A score above the best score also replaces
   * the BEST SCORE line and is noted for the menu.
   */
  drawScore(): void {
    const buffer = this.buffer;
    const font = this.font;
    const pg = this.pg;
    if (this.players === 1) {
      if (this.mode === 0) {
        const v = pg[0].score;
        const s = digits(v, 8);
        buffer.fill(PANEL, { left: 78, top: 59, right: 173, bottom: 75 });
        font.drawText(83, 60, buffer, s, 1);
        if (v >>> 0 > this.bestScore()) {
          this.app.pendingScore = v >>> 0;
          this.app.pendingLevel = u8(pg[0].level);
          buffer.fill(PANEL, { left: 78, top: 104, right: 173, bottom: 120 });
          font.drawText(83, 105, buffer, s, 1);
        }
      } else {
        const s = this.time(this.timeMs);
        buffer.fill(PANEL, { left: 78, top: 59, right: 173, bottom: 75 });
        font.drawText(83, 60, buffer, s, 1);
      }
    } else {
      font.drawText(535, 25, buffer, digits(pg[0].score, 8), 0);
      font.drawText(135, 25, buffer, digits(pg[1].score, 8), 0);
    }
  }

  /** DrawSpeed */
  drawSpeed(): void {
    const buffer = this.buffer;
    const font = this.font;
    const pg = this.pg;
    if (this.app.fixes.speedLimit) this.hideCountdownWords();
    if (this.players === 1) {
      buffer.fill(PANEL, { left: 663, top: 430, right: 703, bottom: 445 });
      font.drawText(663, 430, buffer, digits(pg[0].speedLevel, 2), 1);
    } else {
      font.drawText(535, 55, buffer, digits(pg[0].speedLevel, 2), 0);
      font.drawText(135, 55, buffer, digits(pg[1].speedLevel, 2), 0);
    }
  }

  /**
   * Correction `speedLimit`: a field at its top speed has nothing to count down to; `draw` no longer shows its
   * countdown, and its words go too. One player: the speed box is drawn again with SPEED only (NEXT SPEED and
   * SECONDS can reach over the box's border: in French and Italian NEXT SPEED is wider than its inside), and
   * DrawSpeed then writes the speed into it. Two players: the TIME line of that field's panel (the label of its
   * countdown, and the value) is cleared. Called by DrawSpeed, which follows every change of speed; the words
   * come back with the next level or round, when the background is drawn again.
   */
  private hideCountdownWords(): void {
    const buffer = this.buffer;
    if (this.players === 1) {
      if (!this.pg[0].atTopSpeed()) return;
      this.app.drawFrame(buffer, 590, 380, 170, 200, this.frameColour);
      this.drawTextCentered({ left: 590, top: 380, right: 760, bottom: 580 }, 404, this.text(L.SPEED));
    } else {
      // the insides of the panels {400, 0, 650, 110} and {0, 0, 250, 110}; the line is 70 to 84
      const bottom = 70 + this.font.lineSpacing + this.font.cellH;
      if (this.pg[0].atTopSpeed()) buffer.fill(PANEL, { left: 425, top: 70, right: 626, bottom });
      if (this.pg[1].atTopSpeed()) buffer.fill(PANEL, { left: 25, top: 70, right: 226, bottom });
    }
  }

  /**
   * DrawNextPreview: the picture of the next capsule. `which` 0 / 1 = the real next capsule of
   * `pg[0]` / `pg[1]`; 2 / 3 = two random colours in the slot of `pg[0]` / `pg[1]` (two random numbers).
   */
  drawNextPreview(which: number): void {
    which &= 0xff;
    if (which > 3) return;
    const app = this.app;
    let a: number;
    let b: number;
    if (which < 2) [a, b] = this.pg[which].getNextColors();
    else {
      a = app.randomBugColour();
      b = app.randomBugColour();
    }
    a >>>= 0;
    b >>>= 0;
    const pair = (p: number, q: number) => (a === p && b === q) || (a === q && b === p);
    let f = 0;
    if (pair(BLUE, BLUE)) f = 0;
    else if (pair(RED, RED)) f = 1;
    else if (pair(RED, BLUE)) f = 2;
    else if (pair(RED, YELLOW)) f = 3;
    else if (pair(YELLOW, YELLOW)) f = 4;
    else if (pair(BLUE, YELLOW)) f = 5;
    const left = 60 * (f % 3);
    const top = 32 * Math.trunc(f / 3);
    let x: number;
    let y: number;
    if (this.players === 1) {
      x = 645;
      y = 44;
    } else if (which === 0 || which === 2) {
      x = 695;
      y = 30;
    } else {
      x = 295;
      y = 30;
    }
    this.buffer.fill(PANEL, { left: x, top: y, right: x + 60, bottom: y + 32 });
    this.buffer.blit(x, y, app.capsulesNext, { left, top, right: left + 60, bottom: top + 32 }, BLIT_KEY);
  }

  /** DrawBugCounts: the first thing of every frame's drawing. */
  drawBugCounts(): void {
    const buffer = this.buffer;
    const font = this.font;
    const pg = this.pg;
    if (this.players === 1) {
      // also erases the big bugs of the frame before
      buffer.fill(PANEL, { left: 64, top: 404, right: 186, bottom: 556 });
      if (pg[0].blueCount !== 0) font.drawText(77, 525, buffer, digits(pg[0].blueCount, 2), 1);
      if (pg[0].redCount !== 0) font.drawText(112, 455, buffer, digits(pg[0].redCount, 2), 1);
      if (pg[0].yellowCount !== 0) font.drawText(148, 525, buffer, digits(pg[0].yellowCount, 2), 1);
    } else {
      font.drawText(535, 40, buffer, digits(pg[0].blueCount + pg[0].redCount + pg[0].yellowCount, 3) + '  ', 0);
      font.drawText(135, 40, buffer, digits(pg[1].blueCount + pg[1].redCount + pg[1].yellowCount, 3) + '  ', 0);
    }
  }

  /** Draw (virtual slot 4) */
  draw(screen: Surface): void {
    const buffer = this.buffer;
    const pg = this.pg;
    if (this.app.noPicture()) {
      // the modern pages, a re-simulated frame (CapsuleApp.noPicture): everything below is drawn again whole by the
      // next frame shown, but what the fields do as they draw (Playground.drawUnseen)
      pg[0].drawUnseen(buffer, this.players === 1 ? 232 : 414, this.players === 1 ? 0 : 110);
      if (this.players === 2) pg[1].drawUnseen(buffer, 50, 110);
      return;
    }
    this.drawBugCounts();
    if (this.players === 1) {
      pg[0].draw(buffer, 232, 0);
      this.hudBug[0].draw(buffer, BLIT_KEY);
      this.hudBug[1].draw(buffer, BLIT_KEY);
      this.hudBug[2].draw(buffer, BLIT_KEY);
    } else {
      pg[0].draw(buffer, 414, 110);
      pg[1].draw(buffer, 50, 110);
    }
    // seconds to the next speed-up
    if (this.app.fixes.speedLimit) {
      // correction `speedLimit`: a field at its top speed shows no countdown (DrawSpeed has taken its words away)
      if (this.players === 1) {
        if (!pg[0].atTopSpeed()) {
          const r: Rect = { left: 614, top: 500, right: 736, bottom: 524 };
          buffer.fill(PANEL, r);
          this.drawTextCentered(r, 500, pg[0].speedTimer.toFixed(2));
        }
      } else {
        if (!pg[0].atTopSpeed()) this.font.drawText(535, 70, buffer, pg[0].speedTimer.toFixed(2) + '   ', 0);
        if (!pg[1].atTopSpeed()) this.font.drawText(135, 70, buffer, pg[1].speedTimer.toFixed(2) + '   ', 0);
      }
    } else if (this.players === 1) {
      const r: Rect = { left: 614, top: 500, right: 736, bottom: 524 };
      buffer.fill(PANEL, r);
      this.drawTextCentered(r, 500, pg[0].speedTimer.toFixed(2));
    } else {
      this.font.drawText(535, 70, buffer, pg[0].speedTimer.toFixed(2) + '   ', 0);
      this.font.drawText(135, 70, buffer, pg[1].speedTimer.toFixed(2) + '   ', 0);
    }
    screen.blit(0, 0, buffer, null, 0);
    const cx = Math.trunc(screen.width / 2);
    const cy = Math.trunc(screen.height / 2);
    if (this.dlgPause) this.dlgPause.draw(screen, cx, cy);
    if (this.dlgOver) this.dlgOver.draw(screen, cx, cy);
    if (this.dlgDone) this.dlgDone.draw(screen, cx, cy);
    if (this.dlgReady) this.dlgReady.draw(screen, cx, cy);
  }

  /**
   * OnRestore (virtual slot 11): the original calls it after its pictures were lost (it ran in
   * exclusive full screen). The screen and the fields' borders are built again (new random colours) and every
   * dialog that is up is made again; level, score, speed and next capsule are not redrawn until they change.
   */
  override onRestore(): number {
    this.buildBackground();
    this.pg[0].restoreSurface();
    this.pg[1].restoreSurface();
    if (this.dlgPause) this.showPauseMenu();
    if (this.dlgOver) this.showGameOver();
    if (this.dlgDone) this.showLevelComplete();
    if (this.dlgReady) this.showGetReady();
    return 1;
  }

  // ============================================================================================ update

  /** Update (virtual slot 3) */
  update(dt: number): number {
    const app = this.app;
    const pg = this.pg;
    const tick = app.sound[SND.TICK];

    // a random big bug laughs every 10 to 60 seconds (the timer also runs under the dialogs)
    this.laughTimer = f32(this.laughTimer - dt);
    if (this.laughTimer < 0) {
      const i = app.rng.int(0, 2);
      this.hudBug[i].laugh();
      this.laughTimer = app.rng.float(10.0, 60.0);
    }

    if (this.players === 1) {
      const r = pg[0].update(dt);
      if (r === PG_OVER) {
        if (!this.dlgOver && !this.dlgDone) this.showGameOver();
      } else if (r === PG_COMPLETE && !this.dlgOver && !this.dlgDone) this.showLevelComplete();

      // the big bugs: hit when a bug of their colour dies, exploding when none is left
      for (const b of this.hudBug) {
        if (b.active !== 1) continue;
        b.update(dt);
        if (r === PG_PLAYING || r === PG_COMPLETE) {
          const n = pg[0].getBugCount((b.id & ID_COLOUR) >>> 0);
          if (b.anim === BUG_ANIM_DIE && b.finished === 1) {
            if (n === 0) this.explodeHudBug(b);
            else {
              b.setAnimation(BUG_ANIM_IDLE);
              b.active = 1;
            }
          } else if (n === 0) b.kill();
        }
      }

      if (this.mode === 1) {
        if (r === PG_PLAYING) {
          if (app.fixes.exactClock) {
            // correction `exactClock`: the whole time of the frame; what is less than a millisecond is carried over
            const t = dt * 1000.0 + this.timeFrac;
            const whole = Math.floor(t);
            this.timeFrac = t - whole;
            this.timeMs = (this.timeMs + whole) >>> 0;
          } else {
            // whole milliseconds per frame: the fraction is lost
            this.timeMs = (this.timeMs + ftol(dt * 1000.0)) >>> 0;
          }
          if (this.timeMs > 3600000) this.timeMs = 3600000;
          this.drawScore();
          const best = this.bestTime(this.level);
          if (this.timeMs > (best - 10000) >>> 0 && this.timeMs < best) {
            if (tick.isPlaying(0) === 0) tick.play(1, 0, 0);
          }
          if (tick.isPlaying(0) === 1 && this.timeMs > best) {
            tick.stop(0);
            app.sound[SND.BUG_LAUGH_BLUE].replay(0, 0, 0);
          }
        } else if (app.fixes.tickStops && tick.isPlaying(0) === 1) {
          // correction `tickStops`: the warning tick of the last ten seconds before the best time is silent
          // while the field is not in play (pause; the end panels stop it themselves); the
          // lines above start it again when play goes on
          tick.stop(0);
        }
      } else if (app.fixes.tickStops || app.fixes.speedLimit) {
        this.countdownTick(0);
      } else {
        // the tick of the last ten seconds before a speed-up, whatever the field is doing
        if (10.0 > pg[0].speedTimer) tick.play(1, 0, 0);
        else if (tick.isPlaying(0) === 1) tick.stop(0);
      }

      // the next-capsule slot flashes random colours while a special capsule is due
      if (pg[0].pendingSpecial !== 0) {
        if (app.nowMs >>> 0 > (this.flashMs + 100) >>> 0) {
          this.flashMs = app.nowMs >>> 0;
          this.drawNextPreview(2);
        }
      }
    } else if (app.fixes.drawnRounds) {
      this.updateFieldsWithDraws(dt);
    } else {
      for (let i = 0; i < 2; i++) {
        const r = pg[i].update(dt);
        if (r === PG_OVER || r === PG_COMPLETE) {
          // the round is decided: stop the other field
          pg[1 - i].state = PG_OVER;
          if (!this.dlgDone && !this.dlgOver) {
            const pg0Won = i === 0 ? r === PG_COMPLETE : r === PG_OVER;
            if (pg0Won) {
              this.winsP2 = u8(this.winsP2 + 1);
              this.roundWinner = 1;
            } else {
              this.winsP1 = u8(this.winsP1 + 1);
              this.roundWinner = 0;
            }
            if (this.winsP1 < this.roundsToWin && this.winsP2 < this.roundsToWin) this.showLevelComplete();
            else this.showGameOver();
          }
        } else {
          this.whileRoundRuns(i);
        }
      }
    }

    this.updateDialogs(dt);
    return this.runState;
  }

  /**
   * Two players, a frame in which field `i` has not ended the round (part of Update): teasing
   * capsules, the countdown ticks of both fields, the flash of field `i`'s next-capsule slot.
   */
  private whileRoundRuns(i: number): void {
    const app = this.app;
    const pg = this.pg;
    const tick = app.sound[SND.TICK];
    if (app.fixes.teasingOnce) {
      // correction `teasingOnce`: a capsule's bugs beyond the second are sent once, as they are killed, and
      // added to what the other field still has to come
      for (let from = 0; from < 2; from++) {
        const combo = pg[from].killCounter >>> 0;
        const earned = combo > 2 ? combo - 2 : 0;
        if (earned > this.teaseSent[from]) pg[1 - from].receiveTeasers(earned - this.teaseSent[from]);
        // back to 0 with the sender's next capsule
        this.teaseSent[from] = earned;
      }
    } else {
      // teasing capsules for the opponent of a player who killed three or more bugs with one capsule
      if (pg[0].killCounter >>> 0 > 2) {
        pg[1].pendingTeasers = pg[0].killCounter - 2;
        pg[1].pendingSpecial = 3;
      }
      if (pg[1].killCounter >>> 0 > 2) {
        pg[0].pendingTeasers = pg[1].killCounter - 2;
        pg[0].pendingSpecial = 3;
      }
    }
    if (app.fixes.tickStops || app.fixes.speedLimit) {
      this.countdownTick(0);
      this.countdownTick(1);
    } else {
      if (10.0 > pg[0].speedTimer) tick.play(1, 0, 0);
      else if (tick.isPlaying(0) === 1) tick.stop(0);
      if (10.0 > pg[1].speedTimer) tick.play(1, 1, 0);
      else if (tick.isPlaying(1) === 1) tick.stop(1);
    }
    const due = app.fixes.teasingOnce ? pg[i].specialDue() : pg[i].pendingSpecial !== 0;
    if (due && app.nowMs >>> 0 > (this.flashMs + 100) >>> 0) {
      this.flashMs = app.nowMs >>> 0;
      this.drawNextPreview(i + 2);
    }
  }

  /**
   * Corrections `tickStops` and `speedLimit`: the tick of the last ten seconds before a speed-up of field `i`
   * (its voice of the tick sound has the same number). Silent while the field is not in play (a panel is up,
   * the game is paused), and at the top speed, where no speed-up is to come.
   */
  private countdownTick(i: number): void {
    const fixes = this.app.fixes;
    const field = this.pg[i];
    const tick = this.app.sound[SND.TICK];
    let on = 10.0 > field.speedTimer;
    if (fixes.tickStops && field.state !== PG_PLAYING) on = false;
    if (fixes.speedLimit && field.atTopSpeed()) on = false;
    if (on) tick.play(1, i, 0);
    else if (tick.isPlaying(i) === 1) tick.stop(i);
  }

  /**
   * Correction `drawnRounds`, two players: the fields' frame. The original decides a round in the frame in
   * which a field ends it (its last bug dies, or it is full), and when both end in one frame the field it looks
   * at first decides. Here, when a field ends the round the other one plays on for up to six frames, a tenth
   * of a second. If it ends too in that time (or in the same frame), the two ends are compared: a field without
   * bugs claims the round for its player, a full field gives it to the other player; two claims for the same
   * player and that player wins, otherwise (both full, or both without bugs) the round is a draw: nobody wins
   * it and it is played again at the same levels. If the other field has not ended after its six frames, the
   * first end decides, as in the original. Frames in which the game is paused do not count.
   */
  private updateFieldsWithDraws(dt: number): void {
    const pg = this.pg;
    const ended = this.ended;
    // one field ended on an earlier frame: this frame is one of the other field's six, if it plays in it
    const waiting = !this.roundDecided && (ended[0] === 0) !== (ended[1] === 0);
    let played = false;
    const settling = this.settleWinner !== -3;
    for (let i = 0; i < 2; i++) {
      const r = pg[i].update(dt);
      if (settling) {
        // network games: the result is known, it shows in a moment; a field still playing plays on
        if (r !== PG_PAUSED) played = true;
      } else if (this.roundDecided) {
        // the panel is up: a field that had not ended stands still, as the loser's field does in the original
        if (r !== PG_OVER && r !== PG_COMPLETE) pg[i].state = PG_OVER;
      } else if (r === PG_OVER || r === PG_COMPLETE) {
        if (ended[i] === 0) ended[i] = r;
      } else {
        if (r === PG_PLAYING && ended[i] === 0) played = true;
        this.whileRoundRuns(i);
      }
    }
    if (settling) {
      if (played && --this.settleIn <= 0) this.showRoundResult(this.settleWinner);
      return;
    }
    if (this.roundDecided || (ended[0] === 0 && ended[1] === 0)) return;
    if (ended[0] === 0 || ended[1] === 0) {
      if (waiting && played) this.graceFrames += 1;
      if (this.graceFrames < 6) return;
    }
    // what each end says: the field (0 or 1) whose player it gives the round to
    const claim = (i: number): number => (ended[i] === PG_COMPLETE ? i : 1 - i);
    let winner: number;
    if (ended[0] !== 0 && ended[1] !== 0) winner = claim(0) === claim(1) ? claim(0) : -1;
    else winner = ended[0] !== 0 ? claim(0) : claim(1);
    const delay = this.app.match?.settleDelay ?? 0;
    if (delay > 0) {
      this.settleWinner = winner;
      this.settleIn = delay;
      return;
    }
    this.showRoundResult(winner);
  }

  /** `drawnRounds`: the round's result, -1 for a draw, else the field whose player wins: the fields stop, the panel. */
  private showRoundResult(winner: number): void {
    const pg = this.pg;
    const ended = this.ended;
    this.settleWinner = -3;
    this.roundDecided = true;
    for (let i = 0; i < 2; i++) if (ended[i] === 0) pg[i].state = PG_OVER;
    if (winner < 0) {
      // a draw: nobody's count goes up
      this.roundDrawn = true;
      this.showLevelComplete();
      return;
    }
    if (winner === 0) {
      this.winsP2 = u8(this.winsP2 + 1);
      this.roundWinner = 1;
    } else {
      this.winsP1 = u8(this.winsP1 + 1);
      this.roundWinner = 0;
    }
    if (this.winsP1 < this.roundsToWin && this.winsP2 < this.roundsToWin) this.showLevelComplete();
    else this.showGameOver();
  }

  /** ExplodeHudBug: the big bug of a colour that has no bug left bursts and is gone for the level. */
  private explodeHudBug(b: Bug): void {
    if (b.active === 0) return;
    const app = this.app;
    const colour = (b.id & ID_COLOUR) >>> 0;
    if (colour === RED) app.playSound(SND.BUG_DIE_RED);
    else if (colour === YELLOW) app.playSound(SND.BUG_DIE_YELLOW);
    else if (colour === BLUE) app.playSound(SND.BUG_DIE_BLUE);
    const y = ftol(b.y);
    const x = ftol(b.x);
    app.burst(x + 20, y + 20, 20.0, 50);
    this.buffer.fill(PANEL, { left: x, top: y, right: x + 40, bottom: y + 40 });
    b.releaseAnimations();
  }

  // =========================================================================================== dialogs

  /** HasDialog */
  hasDialog(): boolean {
    return !!(this.dlgPause || this.dlgOver || this.dlgDone || this.dlgReady);
  }

  /** Virtual slot 5: with a dialog up, the joysticks' stick and buttons arrive as key presses. */
  acceptsJoyNav(): number {
    return this.hasDialog() ? 1 : 0;
  }

  /** `mouseMenus` (src/game/menu/capsuleMenu.ts, MouseTaker): the dialog that is up; during play, none. */
  private mouseDialog(): CapsuleMenu | null {
    return this.dlgReady ?? this.dlgDone ?? this.dlgOver ?? this.dlgPause;
  }

  /** `mouseMenus`: the mouse acts on a dialog only; during play it does nothing. */
  wantsMouse(): boolean {
    return this.hasDialog();
  }

  /** `mouseMenus`: (x, y) is on the dialog that is up. */
  mouseOver(x: number, y: number): boolean {
    const d = this.mouseDialog();
    return !!d && d.contains(x, y);
  }

  /** `mouseMenus`: a mouse message for the dialog that is up (CapsuleMenu.onMouse); nothing during play. */
  onMouse(kind: number, x: number, y: number): void {
    this.mouseDialog()?.onMouse(kind, x, y);
  }

  /** A new dialog in the middle of the screen (six random numbers). */
  protected newPanel(w: number, h: number): CapsuleMenu {
    const d = new CapsuleMenu();
    d.init(this.app, Math.trunc(SW / 2), Math.trunc(SH / 2), w, h);
    return d;
  }

  protected stopTick(): void {
    const tick = this.app.sound[SND.TICK];
    tick.stop(0);
    tick.stop(1);
  }

  /** Network matches: a new GET READY waits for everybody again (`netReady`). */
  protected resetReady(): void {
    this.readyMask = 0;
    this.readyIn = -1;
    this.readyShown = -1;
  }

  /**
   * Network matches (`MatchSetup.readyDelay`): GET READY closes once every player has pressed CONFIRM (`pressed`:
   * the players who pressed it in this frame; `auto`: players ready at once, the computer's), `delay` frames after
   * the last press. That frame is then known on every machine before it comes, however late the last press
   * reaches them, so nobody's capsule starts at a frame that a late press moves. The panel's second line names the
   * players it waits for.
   */
  netReady(pressed: number, delay: number, auto: number): void {
    const d = this.dlgReady;
    if (!d) return;
    this.readyMask |= pressed;
    const all = (1 << this.players) - 1;
    const waiting = all & ~(this.readyMask | auto);
    if (this.readyIn === -1 && waiting === 0) this.readyIn = delay;
    if (this.readyIn === 0) {
      this.readyIn = -2;
      this.app.onKeyDown(VK.RETURN);
    } else if (this.readyIn > 0) this.readyIn--;
    if (waiting !== this.readyShown) {
      this.readyShown = waiting;
      const who: number[] = [];
      for (let p = 0; p < this.players; p++) if (waiting & (1 << p)) who.push(p + 1);
      d.drawLineTop(who.length ? `${reloadedText('WAITING_FOR', this.app.language.current)} ${who.join(' - ')}` : '', CENTER, 1, 1);
    }
  }

  /**
   * Network games (`MatchSetup.readyDelay`): a round's or the match's panel closes `delay` frames after the first
   * press of CONFIRM (`pressed`), as GET READY does after the last one: what follows (the next round's fields)
   * then starts at a frame every machine knows before it comes.
   */
  netPanel(pressed: boolean, delay: number): void {
    if (this.panelIn === -1 && pressed) this.panelIn = delay;
    if (this.panelIn === 0) {
      this.panelIn = -2;
      this.app.onKeyDown(VK.RETURN);
    } else if (this.panelIn > 0) this.panelIn--;
  }

  /** ShowGetReady */
  showGetReady(): void {
    this.resetReady();
    this.stopTick();
    const d = (this.dlgReady = this.newPanel(350, 150));
    if (this.players === 1) {
      d.drawTextAt(`${this.text(L.LEVEL)} ${digits(this.level, 2)}`, CENTER, CENTER);
      d.drawLineTop(this.text(L.GET_READY), CENTER, 0, 0);
    } else {
      d.drawLineTop(`${digits(this.level2, 2)} - ${this.text(L.LEVEL)} - ${digits(this.level, 2)}`, CENTER, 2, 0);
      d.drawLineTop(this.text(L.GET_READY), CENTER, 0, 0);
      d.drawLineTop(`${this.winsP1} ${this.text(L.WINS)} ${this.winsP2}`, CENTER, 3, 0);
    }
    d.drawLineBottom(this.text(L.ENTER_START), CENTER, 0, 0);
    d.open();
  }

  /** ShowGameOver: GAME OVER with one player, the winner of the match with two. */
  showGameOver(): void {
    this.stopTick();
    this.app.playSound(SND.GAME_OVER);
    const d = (this.dlgOver = this.newPanel(350, 150));
    if (this.players === 1) {
      d.drawTextAt(this.text(L.GAME_OVER), CENTER, CENTER);
      d.drawLineBottom(this.text(L.ENTER_CONFIRM), CENTER, 0, 0);
      this.hudBug[0].laugh();
      this.hudBug[1].laugh();
      this.hudBug[2].laugh();
    } else {
      const n = this.winsP2 >= this.roundsToWin ? 2 : 1;
      d.drawLineTop(`${this.text(L.CONGRATULATIONS_PLAYER)} ${n}`, CENTER, 0, 0);
      d.drawLineTop(this.text(L.YOU_ARE_A_WINNER), CENTER, 1, 0);
      d.drawLineTop(`${this.winsP1} ${this.text(L.WINS)} ${this.winsP2}`, CENTER, 3, 0);
      d.drawLineBottom(this.text(L.ENTER_START), CENTER, 0, 0);
    }
    d.open();
  }

  /** ShowLevelComplete: LEVEL n COMPLETE with one player, ROUND n COMPLETE with two. */
  showLevelComplete(): void {
    this.stopTick();
    this.app.playSound(SND.LEVEL_COMPLETE);
    const d = (this.dlgDone = this.newPanel(350, 150));
    if (this.players === 1) {
      const s = `${this.text(L.LEVEL)} ${digits(this.level, 2)} ${this.text(L.COMPLETE)}`;
      if (this.mode === 0) {
        d.drawLineTop(this.text(L.CONGRATULATIONS), CENTER, 0, 0);
        if (this.level === 25) d.drawLineTop(this.text(L.YOU_ARE_A_WINNER), CENTER, 1, 0);
        d.drawTextAt(s, CENTER, CENTER);
      } else {
        d.drawLineTop(s, CENTER, 0, 0);
        d.drawLineTop(this.text(L.YOUR_TIME), CENTER, 2, 0);
        d.drawLineTop(this.time(this.timeMs), CENTER, 3, 0);
      }
    } else if (this.roundDrawn) {
      // correction `drawnRounds`: a drawn round. The word for a draw where the congratulation is, and the round
      // without "COMPLETE": it is played again under the same number (rounds are numbered by the rounds won).
      d.drawLineTop(reloadedText('DRAW', this.app.language.current), CENTER, 0, 0);
      d.drawLineTop(`${this.text(L.ROUND)} ${this.winsP1 + this.winsP2 + 1}`, CENTER, 1, 0);
      d.drawLineTop(`${this.winsP1} ${this.text(L.WINS)} ${this.winsP2}`, CENTER, 2, 0);
    } else {
      // correction `translations`: in French and Spanish COMPLETE agrees with their feminine word for round
      const own = this.app.fixes.translations ? roundCompleteText(this.app.language.current, this.winsP1 + this.winsP2) : undefined;
      if (own !== undefined) d.drawLineTop(own, CENTER, 1, 0);
      else d.drawLineTop(`${this.text(L.ROUND)} ${this.winsP1 + this.winsP2} ${this.text(L.COMPLETE)}`, CENTER, 1, 0);
      d.drawLineTop(`${this.text(L.CONGRATULATIONS_PLAYER)} ${this.roundWinner + 1}`, CENTER, 0, 0);
      d.drawLineTop(`${this.winsP1} ${this.text(L.WINS)} ${this.winsP2}`, CENTER, 2, 0);
    }
    d.drawLineBottom(this.text(L.ENTER_START), CENTER, 0, 0);
    d.open();
  }

  /** ShowPauseMenu */
  showPauseMenu(): void {
    const d = (this.dlgPause = this.newPanel(350, 180));
    this.app.playSound(SND.MENU_SEL);
    d.addItem(this.text(L.RETURN_TO_GAME), 0);
    d.addItem(this.text(L.EXIT_TO_MAIN_MENU), 0);
    d.addItem(this.text(L.EXIT_GAME), 0);
    d.drawLineBottom(this.text(L.ENTER_SELECT), CENTER, 0, 0);
    d.open();
  }

  /** SetPaused: not while the bugs appear or another dialog is up. */
  setPaused(on: number): void {
    const pg = this.pg;
    if (pg[0].state === PG_APPEARING || this.dlgOver || this.dlgDone || this.dlgReady) return;
    pg[0].setPaused(on);
    if (this.players === 2) pg[1].setPaused(on);
    if (on === 1) this.showPauseMenu();
    else if (this.dlgPause) this.dlgPause = null;
  }

  /** The application calls this when the game loses the screen (`on` = 1). */
  pause(on: number): void {
    this.setPaused(on);
  }

  /**
   * UpdateDialogs: the dialogs' animations and what their closing means: next level, the menu, the
   * scenes, quitting.
   */
  updateDialogs(dt: number): void {
    const app = this.app;
    const pg = this.pg;
    const st = this.settings;
    if (!this.hasDialog()) return;

    const closed = (d: CapsuleMenu | null): boolean => {
      if (!d) return false;
      const r = d.update(dt);
      return r === 1 || r === 2;
    };

    // A. game over, or the winner of the match
    if (closed(this.dlgOver)) {
      let v = 0;
      let lv = 0;
      if (this.mode === 0 && this.players === 1) {
        // the modern pages keep their choices themselves (src/game/modern.ts): the settings are not written
        if (!app.match) st.startLevel = u8(this.level);
        lv = u8(this.level);
        v = pg[0].score >>> 0;
      }
      app.pendingScore = v;
      app.pendingLevel = lv;
      this.runState = 0;
      this.nextState = 1;
    }

    // B. level complete, or round complete. On two paths the original stores hand-over values it never set
    // (stack locals; spec: game, suspected bug B1). Measured on the original: the level is 0 there. The
    // value stored after an ordinary level change is a stray number that nothing ever reads (every way out of
    // the game writes the value first); 0 stands in for it here.
    if (closed(this.dlgDone)) {
      if (this.players === 1) {
        if (this.mode === 0) {
          if (this.level === 20) {
            app.pendingScore = pg[0].score >>> 0;
            app.pendingLevel = 0;
            this.runState = 0;
            // the scene after level 20, then levels 21 to 25
            this.nextState = 5;
            // the modern pages: the match goes on at level 21 after the scene (the settings are not written)
            if (app.match) app.match.levels[0] = 21;
            else st.startLevel = 21;
            return;
          }
          if (this.level === 25) {
            if (!app.match) st.startLevel = 25;
            app.pendingScore = pg[0].score >>> 0;
            app.pendingLevel = 25;
            this.runState = 0;
            this.nextState = 6;
            return;
          }
          this.dlgDone = null;
          this.setupLevel(this.level + 1, this.level2 + 1);
          app.pendingScore = 0;
          app.pendingLevel = 0;
        } else {
          app.pendingScore = this.timeMs >>> 0;
          app.pendingLevel = u8(this.level);
          this.runState = 0;
          this.nextState = 1;
        }
      } else {
        this.dlgDone = null;
        // correction `drawnRounds` (the flag is never set without it): a drawn round is played again
        if (this.roundDrawn) this.setupLevel(this.level, this.level2);
        else this.setupLevel(this.level + 1, this.level2 + 1);
        app.pendingScore = 0;
        app.pendingLevel = 0;
      }
    }

    // C. GET READY: play starts once the bugs have all appeared
    let ready: boolean;
    if (app.fixes.bothFieldsReady && this.players === 2) {
      // correction `bothFieldsReady`: both fields must have shown all their bugs (the original looks at the
      // right one only)
      ready = pg[0].state === PG_READY && pg[1].state === PG_READY;
    } else {
      ready = pg[0].state === PG_READY;
    }
    if (closed(this.dlgReady) && ready) {
      this.dlgReady = null;
      pg[0].state = PG_PLAYING;
      this.drawNextPreview(0);
      if (this.players === 2) {
        pg[1].state = PG_PLAYING;
        this.drawNextPreview(1);
      }
    }

    // D. the pause menu
    if (this.dlgPause) {
      const r = this.dlgPause.update(dt);
      if (r === 2) {
        this.setPaused(0);
        return;
      }
      if (r === 1) {
        let lv = 0;
        const sel = u8(this.dlgPause.getSelectedIndex());
        if (sel === 0) this.setPaused(0);
        else if (sel === 1) {
          this.runState = 0;
          this.nextState = 1;
          lv = 1;
        } else if (sel === 2) {
          this.runState = 2;
          this.nextState = 1;
          lv = 1;
        }
        app.pendingScore = 0;
        app.pendingLevel = lv;
      }
    }
  }

  // ============================================================================================== keys

  /** OnKeyDown (virtual slot 6): every dialog gets the key; Esc pauses; the cheat keys. */
  override onKeyDown(vk: number): void {
    if (this.dlgOver) this.dlgOver.onKey(vk);
    if (this.dlgPause) this.dlgPause.onKey(vk);
    if (this.dlgDone) this.dlgDone.onKey(vk);
    if (this.dlgReady) this.dlgReady.onKey(vk);
    if (vk === VK.ESCAPE && !this.hasDialog()) this.setPaused(1);
    const app = this.app;
    if (app.cheatsOn === 1 && this.players === 1) {
      // dead code in the original, where nothing sets the flag: the keys 1 to 7
      const pg0 = this.pg[0];
      switch (vk) {
        case 0x31:
          pg0.blueCount = 0;
          pg0.redCount = 0;
          pg0.yellowCount = 0;
          break;
        case 0x32:
          this.hudBug[app.rng.int(0, 2)].laugh();
          break;
        case 0x33:
          pg0.killCounter = 3;
          break;
        case 0x34:
          app.playSound(SND.SPEEDUP);
          pg0.setSpeedLevel(pg0.speedLevel + 1);
          this.drawSpeed();
          break;
        case 0x35:
          pg0.pendingSpecial = 1;
          break;
        case 0x36:
          pg0.pendingSpecial = 2;
          break;
        case 0x37:
          pg0.pendingSpecial = 3;
          break;
        default:
          break;
      }
    }
  }
}
