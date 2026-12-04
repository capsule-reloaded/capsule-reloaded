// Three and four players on one screen (the modern pages only, src/game/modern.ts). Not in the original: its
// two-player game generalised. Each player has the original's field (CPlayground: the same grid, capsules, bugs,
// lines, speed-ups, special capsules), its panels (name and rounds won, next capsule, score, bugs, speed, the
// countdown) drawn with the game's font and borders, on a picture of 1440 x 810.
//
// The rules, as in two players where there is a choice:
// - a capsule that kills more than two bugs sends teasing capsules (as many as the bugs beyond the second) to one
//   opponent still in the round: the next one to the sender's right, each new combo to the one after (round
//   robin), so that each player gets about what one opponent sends in a two-player game;
// - a field that fills up is out of the round (GAME OVER over it); a player who clears every bug wins the round,
//   and when only one player is left in it, that player wins it;
// - ends that come together follow `drawnRounds` (src/game/fixes.ts): once an end would decide the round, the
//   fields still playing play on for six frames; then one cleared field wins, two or more is a draw, and with none
//   cleared the one left wins (nobody left: a draw). A draw is played again at the same levels. Without the
//   correction the first end that decides, in field order, decides;
// - the first to win `roundsToWin` rounds wins the match; each round starts one level higher (20 at most);
// - GET READY waits for every field; BACK (Esc) pauses every field still in the round.
//
// It is a TheGame (the dialogs, the pause, the keys, what Playground and Bug call) with its own picture and rules.

import { CENTER, f32, type Rect } from '../../engine/num.ts';
import { BLIT_KEY, Surface } from '../../engine/surface.ts';
import { BLUE, RED, SH, SND, SW, YELLOW, type CapsuleApp } from '../app.ts';
import { CapsuleMenu } from '../menu/capsuleMenu.ts';
import { padKeys, PARTY_H, PARTY_W } from '../modern.ts';
import { AppState, STATE_GAME } from '../state.ts';
import { roundCompleteText } from '../translations.ts';
import { ownDrawsOn, PG_APPEARING, PG_COMPLETE, PG_OVER, PG_PAUSED, PG_PLAYING, PG_READY, Playground } from './playground.ts';
import { reloadedText } from './reloadedTexts.ts';
import { TheGame } from './theGame.ts';

const PANEL = 0x101010;
/**
 * where the panels and fields are, top to bottom: as in the two-player game, a field stands right under its top
 * panel (the field has no top edge: the panel's bottom edge is its top, with no band of the background between)
 * and the whole is centred on the picture's height
 */
const TOP_Y = 15;
const TOP_H = 120;
const FIELD_Y = TOP_Y + TOP_H;
const BOTTOM_Y = FIELD_Y + 480 + 10;
const BOTTOM_H = 170;
const FIELD_W = 336;
/** the GAME OVER panel over a field out of the round: near its top, clear of the dialogs in the middle of the picture */
const OUT_Y = 36;
/** language strings */
const L = {
  NEXT: 0x00,
  SPEED: 0x03,
  BUGS: 0x06,
  GAME_OVER: 0x07,
  CONGRATULATIONS_PLAYER: 0x08,
  YOU_ARE_A_WINNER: 0x09,
  WINS: 0x0a,
  GET_READY: 0x0c,
  RETURN_TO_GAME: 0x0d,
  EXIT_TO_MAIN_MENU: 0x0e,
  EXIT_GAME: 0x0f,
  ENTER_SELECT: 0x10,
  ENTER_START: 0x16,
  SCORE: 0x26,
  LEVEL: 0x27,
  TIME: 0x28,
  COMPLETE: 0x42,
  ROUND: 0x43,
} as const;

function digits(v: number, n: number): string {
  const s = String(Math.abs(v)).padStart(n, '0');
  return v < 0 ? '-' + s : s;
}

/** The background pictures stretched to 1440 x 810 (made once; never part of a snapshot). */
const wideBackgrounds = new WeakMap<CapsuleApp, Map<number, Surface>>();

function wideBackground(app: CapsuleApp, index: number): Surface {
  let m = wideBackgrounds.get(app);
  if (!m) wideBackgrounds.set(app, (m = new Map()));
  let s = m.get(index);
  if (!s) {
    // the 800 x 600 picture (the original's 400 x 300 doubled) enlarged 1.8 times, the middle 810 rows kept
    s = new Surface(PARTY_W, PARTY_H);
    const k = PARTY_W / SW;
    const h = Math.round(SH * k);
    s.stretchBlit({ left: 0, top: -((h - PARTY_H) >> 1), right: PARTY_W, bottom: h - ((h - PARTY_H) >> 1) }, app.loadBackground(index), null, 0);
    m.set(index, s);
  }
  return s;
}

/** The frame of Capsules_Next.gif that shows these two colours. */
function previewFrame(a: number, b: number): number {
  a >>>= 0;
  b >>>= 0;
  const pair = (p: number, q: number) => (a === p && b === q) || (a === q && b === p);
  if (pair(RED, RED)) return 1;
  if (pair(RED, BLUE)) return 2;
  if (pair(RED, YELLOW)) return 3;
  if (pair(YELLOW, YELLOW)) return 4;
  if (pair(BLUE, YELLOW)) return 5;
  return 0;
}

export class PartyGame extends TheGame {
  /** the fields, left to right (the first two are TheGame's own `pg[0]` and `pg[1]`) */
  fields: Playground[] = [];
  /** left edge of each field (and of its panels) */
  xs: number[] = [];
  /** start level of each field this round */
  levels: number[] = [];
  /** rounds won per player */
  wins: number[] = [];
  /** how each field ended this round: 0 still in it, PG_COMPLETE (cleared), PG_OVER (full, out) */
  endedAs: number[] = [];
  /** an end has come that decides the round; the fields still playing have their six frames (`drawnRounds`) */
  windowOpen = false;
  /** teasing: capsules already sent for each field's current capsule (`teasingOnce`), the opponent of the current combo, the next one in turn */
  teaseSentBy: number[] = [];
  teaseTarget: number[] = [];
  teaseNext: number[] = [];
  /** game clock of the last flash of each field's next-capsule slot */
  flashAt: number[] = [];
  /** colour of each field's panels */
  colours: number[] = [];

  /** Enter: the match of the modern pages' setup (app.match). */
  override init(app: CapsuleApp): number {
    AppState.prototype.init.call(this, app);
    this.id = STATE_GAME;
    this.nextState = 1;
    app.seedRandom();
    const m = app.match!;
    const n = m.players;
    this.players = n;
    this.roundsToWin = m.roundsToWin;
    this.mode = 0;
    this.buffer.create(PARTY_W, PARTY_H);
    this.fields = [this.pg[0], this.pg[1], new Playground(), new Playground()].slice(0, n);
    const gap = (PARTY_W - n * FIELD_W) / (n + 1);
    this.xs = this.fields.map((_, i) => Math.round(gap + i * (FIELD_W + gap)));
    this.wins = new Array<number>(n).fill(0);
    this.teaseNext = this.fields.map((_, i) => (i + 1) % n);
    this.setupRound(m.levels.slice(0, n));
    return 1;
  }

  /** A round begins: random numbers seeded again, the screen, GET READY, the fields. */
  setupRound(levels: number[]): void {
    const app = this.app;
    const n = this.players;
    app.seedRandom();
    // same draw, own draws: the seed of the fields' own numbers for this round
    if (app.sameDrawOn() || ownDrawsOn(app)) app.startDraws();
    this.levels = levels.map((l) => (l >>> 0 > 20 ? 20 : l));
    this.level = this.levels[0];
    this.level2 = this.levels[1];
    this.timeMs = 0;
    this.roundWinner = 0;
    this.endedAs = new Array<number>(n).fill(0);
    this.teaseSentBy = new Array<number>(n).fill(0);
    this.teaseTarget = new Array<number>(n).fill(-1);
    this.flashAt = new Array<number>(n).fill(0);
    this.graceFrames = 0;
    this.windowOpen = false;
    this.roundDecided = false;
    this.settleWinner = -3;
    this.settleIn = 0;
    this.roundDrawn = false;
    this.buildBackground();
    this.dlgReady = null;
    this.showGetReady();
    this.fields.forEach((f, i) => {
      f.init(this.levels[i], i, this, null);
      f.origin = [this.xs[i], FIELD_Y];
      f.capsule.setKeys(...padKeys(i));
    });
    this.drawScore();
    this.drawSpeed();
    this.drawWins();
  }

  override shutdown(): void {
    if (!this.app) return;
    this.stopTick();
    this.dlgPause = null;
    this.dlgOver = null;
    this.dlgDone = null;
    this.dlgReady = null;
    for (const f of this.fields) f.clear();
    this.buffer.free();
  }

  // =========================================================================================== drawing

  /** the word for rounds won: "- WINS -" of the language file without its dashes */
  private winsWord(): string {
    return this.text(L.WINS).replace(/^[\s-]+|[\s-]+$/g, '');
  }

  private playerName(i: number): string {
    return `${reloadedText('PLAYER', this.app.language.current)} ${i + 1}`;
  }

  /** The background and every field's panels with their labels (one random number per field: its colour). */
  override buildBackground(): number {
    const app = this.app;
    const buffer = this.buffer;
    const level = this.levels[0] >>> 0;
    buffer.blit(0, 0, wideBackground(app, level < 11 ? 0 : level < 16 ? 1 : level < 21 ? 2 : 3), null, 0);
    this.colours = [];
    this.fields.forEach((_, i) => {
      const x = this.xs[i];
      const c = app.randomBugColour();
      this.colours.push(c);
      app.drawFrame(buffer, x, TOP_Y, FIELD_W, TOP_H, c);
      this.drawTextCentered({ left: x, top: TOP_Y, right: x + 190, bottom: TOP_Y + TOP_H }, TOP_Y + 30, this.playerName(i));
      this.drawTextCentered({ left: x + 190, top: TOP_Y, right: x + FIELD_W - 24, bottom: TOP_Y + TOP_H }, TOP_Y + 70, this.text(L.NEXT));
      app.drawFrame(buffer, x, BOTTOM_Y, FIELD_W, BOTTOM_H, c);
      const labels = [L.SCORE, L.BUGS, L.SPEED, L.TIME];
      labels.forEach((s, k) => this.font.drawText(x + 30, this.lineY(k), buffer, this.text(s), 1));
    });
    return 1;
  }

  /** Snapshots: the fields, drawn whole by every frame before anything reads them. */
  override volatileRects(): Rect[] {
    return this.xs.map((x) => ({ left: x, top: FIELD_Y, right: x + FIELD_W, bottom: FIELD_Y + 480 }));
  }

  /** y of line `k` of a bottom panel */
  private lineY(k: number): number {
    return BOTTOM_Y + 32 + 28 * k;
  }

  /** A value at the right end of line `k` of field `i`'s bottom panel (its place cleared first). */
  private value(i: number, k: number, s: string): void {
    const x = this.xs[i];
    const y = this.lineY(k);
    this.buffer.fill(PANEL, { left: x + 150, top: y, right: x + FIELD_W - 26, bottom: y + this.font.lineSpacing + this.font.cellH });
    this.font.drawText(x + FIELD_W - 30 - this.font.textWidth(s), y, this.buffer, s, 1);
  }

  /** Rounds won, in each field's top panel. */
  drawWins(): void {
    this.fields.forEach((_, i) => {
      const x = this.xs[i];
      const r: Rect = { left: x, top: TOP_Y, right: x + 190, bottom: TOP_Y + TOP_H };
      this.buffer.fill(PANEL, { left: x + 24, top: TOP_Y + 62, right: x + 190, bottom: TOP_Y + 62 + this.font.cellH });
      this.drawTextCentered(r, TOP_Y + 62, `${this.winsWord()} ${this.wins[i]}`);
    });
  }

  override drawLevel(): void {}

  override drawScore(): void {
    this.fields.forEach((f, i) => this.value(i, 0, digits(f.score, 8)));
  }

  /** The speeds; a field at its top speed (`speedLimit`) has no countdown: its TIME line goes. */
  override drawSpeed(): void {
    this.fields.forEach((f, i) => {
      this.value(i, 2, digits(f.speedLevel, 2));
      if (this.app.fixes.speedLimit && f.atTopSpeed()) {
        const x = this.xs[i];
        const y = this.lineY(3);
        this.buffer.fill(PANEL, { left: x + 24, top: y, right: x + FIELD_W - 24, bottom: y + this.font.lineSpacing + this.font.cellH });
      }
    });
  }

  override drawBugCounts(): void {
    this.fields.forEach((f, i) => this.value(i, 1, digits(f.blueCount + f.redCount + f.yellowCount, 3)));
  }

  /** The next capsule of field `which` in its slot. */
  override drawNextPreview(which: number): void {
    const f = this.fields[which];
    if (!f) return;
    const [a, b] = f.getNextColors();
    this.preview(which, a, b);
  }

  /** Two random colours in field `i`'s slot: a special or teasing capsule is due (two random numbers). */
  private flashPreview(i: number): void {
    const a = this.app.randomBugColour();
    const b = this.app.randomBugColour();
    this.preview(i, a, b);
  }

  private preview(i: number, a: number, b: number): void {
    const f = previewFrame(a, b);
    const left = 60 * (f % 3);
    const top = 32 * Math.trunc(f / 3);
    const x = this.xs[i] + 221;
    const y = TOP_Y + 26;
    this.buffer.fill(PANEL, { left: x, top: y, right: x + 60, bottom: y + 32 });
    this.buffer.blit(x, y, this.app.capsulesNext, { left, top, right: left + 60, bottom: top + 32 }, BLIT_KEY);
  }

  override draw(screen: Surface): void {
    const buffer = this.buffer;
    if (this.app.noPicture()) {
      // a re-simulated frame (CapsuleApp.noPicture): only what the fields do as they draw (Playground.drawUnseen)
      this.fields.forEach((f, i) => {
        f.drawUnseen(buffer, this.xs[i], FIELD_Y);
      });
      return;
    }
    this.drawBugCounts();
    this.fields.forEach((f, i) => {
      const x = this.xs[i];
      f.draw(buffer, x, FIELD_Y);
      if (this.endedAs[i] === PG_OVER) {
        // out of the round
        this.app.drawFrame(buffer, x + 48, FIELD_Y + OUT_Y, 240, 72, this.colours[i]);
        this.drawTextCentered({ left: x + 48, top: FIELD_Y + OUT_Y, right: x + 288, bottom: FIELD_Y + OUT_Y + 72 }, FIELD_Y + OUT_Y + 29, this.text(L.GAME_OVER));
      }
      if (!(this.app.fixes.speedLimit && f.atTopSpeed())) this.value(i, 3, f.speedTimer.toFixed(2));
    });
    screen.blit(0, 0, buffer, null, 0);
    const cx = Math.trunc(screen.width / 2);
    const cy = Math.trunc(screen.height / 2);
    if (this.dlgPause) this.dlgPause.draw(screen, cx, cy);
    if (this.dlgOver) this.dlgOver.draw(screen, cx, cy);
    if (this.dlgDone) this.dlgDone.draw(screen, cx, cy);
    if (this.dlgReady) this.dlgReady.draw(screen, cx, cy);
  }

  override onRestore(): number {
    this.buildBackground();
    for (const f of this.fields) f.restoreSurface();
    this.drawScore();
    this.drawSpeed();
    this.drawWins();
    return 1;
  }

  // ============================================================================================ rules

  override update(dt: number): number {
    const fixes = this.app.fixes;
    const waiting = !this.roundDecided && this.windowOpen;
    let played = false;
    const settling = this.settleWinner !== -3;
    this.fields.forEach((f, i) => {
      const r = f.update(dt);
      if (settling) {
        // network games: the result is known, it shows in a moment; a field still playing plays on
        if (r !== PG_PAUSED) played = true;
        if (this.endedAs[i] !== 0 && r !== PG_OVER && r !== PG_COMPLETE) f.state = PG_OVER;
      } else if (this.roundDecided || this.endedAs[i] !== 0) {
        // the panel is up, or the field is out: it stands still, as the loser's field does with two players
        if (r !== PG_OVER && r !== PG_COMPLETE) f.state = PG_OVER;
      } else if (r === PG_OVER || r === PG_COMPLETE) {
        this.endedAs[i] = r;
        if (!fixes.drawnRounds) this.endInOrder(i);
      } else if (r === PG_PLAYING) played = true;
    });
    if (settling) {
      if (played && --this.settleIn <= 0) this.showPartyResult(this.settleWinner);
    } else if (!this.roundDecided) {
      this.tease();
      this.ticks();
      this.flashes();
      if (fixes.drawnRounds) this.endTogether(waiting, played);
    }
    this.updateDialogs(dt);
    return this.runState;
  }

  /** Without `drawnRounds`: field `i` has just ended; the first end that decides the round decides it. */
  private endInOrder(i: number): void {
    if (this.roundDecided) return;
    if (this.endedAs[i] === PG_COMPLETE) return this.decide(i);
    const left = this.endedAs.flatMap((e, k) => (e === 0 ? [k] : []));
    if (left.length === 1) this.decide(left[0]);
    else if (left.length === 0) this.decide(i);
  }

  /**
   * `drawnRounds`: once an end decides the round (a field cleared, or one field or none left), the fields still
   * playing play on for six frames (frames in which one of them plays: not while paused); then the ends are
   * compared.
   */
  private endTogether(waiting: boolean, played: boolean): void {
    const cleared: number[] = [];
    const left: number[] = [];
    this.endedAs.forEach((e, i) => {
      if (e === PG_COMPLETE) cleared.push(i);
      else if (e === 0) left.push(i);
    });
    if (cleared.length === 0 && left.length > 1) return;
    this.windowOpen = true;
    if (left.length > 0) {
      if (waiting && played) this.graceFrames += 1;
      if (this.graceFrames < 6) return;
    }
    if (cleared.length === 1) this.decide(cleared[0]);
    else if (cleared.length > 1) this.decide(-1);
    else this.decide(left.length === 1 ? left[0] : -1);
  }

  /**
   * The round's result: player `w` wins it, or (-1) nobody: a draw, played again. In a network game
   * (`MatchSetup.settleDelay`) it shows a moment later (`showResult`); the fields still playing play on meanwhile.
   */
  private decide(w: number): void {
    const delay = this.app.match?.settleDelay ?? 0;
    if (delay > 0) {
      this.settleWinner = w;
      this.settleIn = delay;
      return;
    }
    this.showPartyResult(w);
  }

  private showPartyResult(w: number): void {
    this.settleWinner = -3;
    this.roundDecided = true;
    this.fields.forEach((f, i) => {
      if (this.endedAs[i] === 0) f.state = PG_OVER;
    });
    if (w < 0) {
      this.roundDrawn = true;
      this.showLevelComplete();
      return;
    }
    this.wins[w] = (this.wins[w] + 1) & 0xff;
    this.roundWinner = w;
    this.drawWins();
    if (this.wins[w] >= this.roundsToWin) this.showGameOver();
    else this.showLevelComplete();
  }

  /** Teasing capsules: each field still playing whose capsule has killed more than two bugs sends them on. */
  private tease(): void {
    const once = this.app.fixes.teasingOnce;
    this.fields.forEach((f, from) => {
      if (this.endedAs[from] !== 0) return;
      const combo = f.killCounter >>> 0;
      if (once) {
        const earned = combo > 2 ? combo - 2 : 0;
        if (earned > this.teaseSentBy[from]) {
          const t = this.target(from);
          if (t >= 0) this.fields[t].receiveTeasers(earned - this.teaseSentBy[from]);
        }
        if (earned === 0) this.teaseTarget[from] = -1;
        this.teaseSentBy[from] = earned;
      } else if (combo > 2) {
        // as the original's two-player game: the count is set again every frame while the combo stands
        const t = this.target(from);
        if (t >= 0) {
          this.fields[t].pendingTeasers = combo - 2;
          this.fields[t].pendingSpecial = 3;
        }
      } else this.teaseTarget[from] = -1;
    });
  }

  /** The opponent the current combo of field `from` goes to: chosen at its first teasing capsule, in turn. */
  private target(from: number): number {
    const t = this.teaseTarget[from];
    if (t >= 0 && this.endedAs[t] === 0) return t;
    const n = this.players;
    for (let k = 0; k < n; k++) {
      const j = (this.teaseNext[from] + k) % n;
      if (j === from || this.endedAs[j] !== 0) continue;
      this.teaseTarget[from] = j;
      this.teaseNext[from] = (j + 1) % n;
      return j;
    }
    return -1;
  }

  /** The countdown's tick: two voices, shared by fields 1 and 3, 2 and 4 (as `countdownTick` of two players). */
  private ticks(): void {
    const fixes = this.app.fixes;
    const tick = this.app.sound[SND.TICK];
    for (let v = 0; v < 2; v++) {
      let on = false;
      this.fields.forEach((f, i) => {
        if ((i & 1) !== v || this.endedAs[i] !== 0) return;
        let wants = 10.0 > f.speedTimer;
        if (fixes.tickStops && f.state !== PG_PLAYING) wants = false;
        if (fixes.speedLimit && f.atTopSpeed()) wants = false;
        if (wants) on = true;
      });
      if (on) tick.play(1, v, 0);
      else if (tick.isPlaying(v) === 1) tick.stop(v);
    }
  }

  /** The next-capsule slot of a field flashes while a special or teasing capsule is due. */
  private flashes(): void {
    const app = this.app;
    this.fields.forEach((f, i) => {
      if (this.endedAs[i] !== 0) return;
      const due = app.fixes.teasingOnce ? f.specialDue() : f.pendingSpecial !== 0;
      if (due && app.nowMs >>> 0 > (this.flashAt[i] + 100) >>> 0) {
        this.flashAt[i] = app.nowMs >>> 0;
        this.flashPreview(i);
      }
    });
  }

  // =========================================================================================== dialogs

  /** A dialog in the middle of the wide picture; its cursor bug flies in from the edges of that picture. */
  protected override newPanel(w: number, h: number): CapsuleMenu {
    const d = new CapsuleMenu();
    d.init(this.app, PARTY_W >> 1, PARTY_H >> 1, w, h);
    return d;
  }

  /** Open (or open again) a dialog: CapsuleMenu.open, its cursor's start moved from the 800 x 600 edges to the wide ones. */
  private openWide(d: CapsuleMenu): void {
    d.open();
    const c = d.cursor;
    if (c.x >= SW) c.x = PARTY_W;
    else if (c.x > 0) c.x = f32((c.x * PARTY_W) / SW);
    if (c.y >= SH) c.y = PARTY_H;
    else if (c.y > 0) c.y = f32((c.y * PARTY_H) / SH);
  }

  /** The width of a dialog for these lines. */
  private panelWidth(lines: string[]): number {
    let w = 350;
    for (const s of lines) w = Math.max(w, this.font.textWidth(s) + 80);
    return Math.min(800, (w + 1) & ~1);
  }

  private tally(): string {
    return `${this.winsWord()} ${this.wins.join(' - ')}`;
  }

  override showGetReady(): void {
    this.resetReady();
    this.stopTick();
    const lines = [this.text(L.GET_READY), `${this.text(L.LEVEL)} ${this.levels.map((l) => digits(l, 2)).join(' - ')}`, this.tally(), this.text(L.ENTER_START)];
    const d = (this.dlgReady = this.newPanel(this.panelWidth(lines), 150));
    d.drawLineTop(lines[0], CENTER, 0, 0);
    d.drawLineTop(lines[1], CENTER, 2, 0);
    d.drawLineTop(lines[2], CENTER, 3, 0);
    d.drawLineBottom(lines[3], CENTER, 0, 0);
    this.openWide(d);
  }

  override showGameOver(): void {
    this.stopTick();
    this.app.playSound(SND.GAME_OVER);
    const lines = [`${this.text(L.CONGRATULATIONS_PLAYER)} ${this.roundWinner + 1}`, this.text(L.YOU_ARE_A_WINNER), this.tally(), this.text(L.ENTER_START)];
    const d = (this.dlgOver = this.newPanel(this.panelWidth(lines), 150));
    d.drawLineTop(lines[0], CENTER, 0, 0);
    d.drawLineTop(lines[1], CENTER, 1, 0);
    d.drawLineTop(lines[2], CENTER, 3, 0);
    d.drawLineBottom(lines[3], CENTER, 0, 0);
    this.openWide(d);
  }

  override showLevelComplete(): void {
    this.stopTick();
    this.app.playSound(SND.LEVEL_COMPLETE);
    const lang = this.app.language.current;
    const round = this.wins.reduce((a, b) => a + b, 0);
    let lines: string[];
    if (this.roundDrawn) lines = [reloadedText('DRAW', lang), `${this.text(L.ROUND)} ${round + 1}`, this.tally()];
    else {
      const own = this.app.fixes.translations ? roundCompleteText(lang, round) : undefined;
      lines = [reloadedText('PLAYER_WINS', lang).replace('#', String(this.roundWinner + 1)), own ?? `${this.text(L.ROUND)} ${round} ${this.text(L.COMPLETE)}`, this.tally()];
    }
    lines.push(this.text(L.ENTER_START));
    const d = (this.dlgDone = this.newPanel(this.panelWidth(lines), 150));
    d.drawLineTop(lines[0], CENTER, 0, 0);
    d.drawLineTop(lines[1], CENTER, 1, 0);
    d.drawLineTop(lines[2], CENTER, 2, 0);
    d.drawLineBottom(lines[3], CENTER, 0, 0);
    this.openWide(d);
  }

  override showPauseMenu(): void {
    const d = (this.dlgPause = this.newPanel(350, 180));
    this.app.playSound(SND.MENU_SEL);
    d.addItem(this.text(L.RETURN_TO_GAME), 0);
    d.addItem(this.text(L.EXIT_TO_MAIN_MENU), 0);
    d.addItem(this.text(L.EXIT_GAME), 0);
    d.drawLineBottom(this.text(L.ENTER_SELECT), CENTER, 0, 0);
    this.openWide(d);
  }

  /** Pause: every field still in the round; not while bugs appear or another dialog is up. */
  override setPaused(on: number): void {
    if (this.fields.some((f) => f.state === PG_APPEARING) || this.dlgOver || this.dlgDone || this.dlgReady) return;
    this.fields.forEach((f, i) => {
      if (this.endedAs[i] === 0) f.setPaused(on);
    });
    if (on === 1) this.showPauseMenu();
    else if (this.dlgPause) this.dlgPause = null;
  }

  /** What closing a dialog means: the next round, the end of the match, play, the pause panel's choices. */
  override updateDialogs(dt: number): void {
    const app = this.app;
    if (!this.hasDialog()) return;
    const closed = (d: CapsuleMenu | null): boolean => {
      if (!d) return false;
      const r = d.update(dt);
      return r === 1 || r === 2;
    };
    if (closed(this.dlgOver)) {
      app.pendingScore = 0;
      app.pendingLevel = 0;
      this.runState = 0;
      this.nextState = 1;
    }
    if (closed(this.dlgDone)) {
      this.dlgDone = null;
      this.setupRound(this.roundDrawn ? this.levels : this.levels.map((l) => l + 1));
      app.pendingScore = 0;
      app.pendingLevel = 0;
    }
    const ready = this.fields.every((f) => f.state === PG_READY);
    if (closed(this.dlgReady) && ready) {
      this.dlgReady = null;
      this.fields.forEach((f, i) => {
        f.state = PG_PLAYING;
        this.drawNextPreview(i);
      });
    }
    if (this.dlgPause) {
      const r = this.dlgPause.update(dt);
      if (r === 2) {
        this.setPaused(0);
        return;
      }
      if (r === 1) {
        const sel = this.dlgPause.getSelectedIndex() & 0xff;
        let lv = 0;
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
}
