// The other players' fields in a network match (src/net/netMatch.ts), shown a moment late but never wrong.
//
// The match plays this machine's frames at once, with the other machines' pads predicted until they arrive; a late
// pad that differs from its prediction is corrected by playing the frames again (rollback). On this machine's own
// field that is right: a key acts at once. On another player's field it would show: its capsule jumping to where
// it really went once the pad arrives. Nobody can tell when another player pressed a key, so those fields are shown
// from a second copy of the game (`app`, muted, no picture of its own) that only plays frames whose pads every
// machine has sent: what it shows is what really happened, a few frames late (as late as the slowest link), and it
// never jumps. The match drives it (NetMatch: `view`), and the game's picture takes those fields' pictures from it
// (Playground.draw, `shownInstead`). The game itself is not changed: both copies play the same frames.

import { CapsuleApp } from './app.ts';
import { silentOutput } from '../engine/sound.ts';
import type { MatchSetup, ModernHooks } from './modern.ts';
import { TheGame } from './play/theGame.ts';
import { shownInstead, type Playground } from './play/playground.ts';

/** The fields of the match being played, left to right (player order); none outside a match. */
export function fieldsOf(app: CapsuleApp): Playground[] {
  const s = app.state;
  if (!(s instanceof TheGame)) return [];
  const f = (s as TheGame & { fields?: Playground[] }).fields;
  if (f && f.length) return f;
  return s.players === 1 ? [s.pg[0]] : [s.pg[1], s.pg[0]];
}

/** The output's voices for the other players' sounds: the game's voice + this (the outputs have 8 per sound). */
const VIEW_VOICE = 4;

/** The second copy of each app, kept for the next match (making one loads the game's pictures and sounds again). */
const copies = new WeakMap<CapsuleApp, { app: CapsuleApp; hooks: { menuRequested: ModernHooks['menuRequested'] } }>();

export class FieldView {
  readonly main: CapsuleApp;
  /** the copy of the game that plays confirmed frames only */
  readonly app: CapsuleApp;
  /** the players whose fields are shown from it (the other machines' players) */
  readonly remote: readonly number[];
  /** frames played (the next one to play) */
  tick = 0;
  /** the copy's game is over (it idles): the fields are shown live again */
  private over = false;
  private shown = new Set<Playground>();

  constructor(main: CapsuleApp, setup: MatchSetup, remote: readonly number[]) {
    this.main = main;
    this.remote = remote.slice();
    let c = copies.get(main);
    if (!c) {
      const hooks = { menuRequested: (() => {}) as ModernHooks['menuRequested'] };
      const host = { tickCount: () => 0, sound: silentOutput, saveFile: () => {}, quit: () => {} };
      const app = new CapsuleApp(main.assets, host, { ...main.options, fixes: main.fixes, modern: { menuRequested: (r) => hooks.menuRequested(r) } });
      let idle = false;
      hooks.menuRequested = () => (idle = true);
      app.skipIntro();
      const none = new Uint8Array(4);
      for (let k = 0; k < 2000 && !idle; k++) app.stepPads(none);
      c = { app, hooks };
      copies.set(main, c);
    }
    this.app = c.app;
    c.hooks.menuRequested = () => {
      this.over = true;
      this.show(false);
    };
    // muted: nothing is heard, and no picture is made but the fields' own (`paint`)
    this.app.muted = true;
    this.app.startMatch(setup);
  }

  /** Play the next frame with everybody's pads (known on every machine). */
  step(pads: Uint8Array): void {
    if (this.over) return;
    this.app.stepPads(pads);
    this.tick++;
    this.hear();
    const fields = fieldsOf(this.app);
    // (a field showing stars drew them in the frame: drawing them again would move them)
    for (const p of this.remote) {
      const f = fields[p];
      if (f && f.stars === null && f.surface.exists) f.paint();
    }
  }

  /** what the output was told of each of this copy's voices: the start tick of what plays, and its end tick */
  private heard: ({ start: number; end: number } | null)[][] = [];

  /**
   * The other players' sounds, when this copy plays what made them (the game's own follower leaves them unheard:
   * `followRules.quiet`, src/engine/sound.ts): a voice of theirs that starts here starts on the output, a voice
   * stopped before its end stops. On voices VIEW_VOICE + the game's, so that they never cut this machine's own.
   * The game's volumes (this player's settings), nothing when the game's sound is off.
   */
  private hear(): void {
    const main = this.main;
    const out = main.host.sound;
    const off = main.soundModelOnly || main.muted || !out;
    const now = this.app.ticks;
    const perSecond = this.app.options.frequency;
    for (const w of this.app.sound) {
      const seen = (this.heard[w.index] ??= []);
      for (let i = 0; i < w.voiceCount && i + VIEW_VOICE < 8; i++) {
        const v = w.voiceState(i)!;
        const was = seen[i] ?? null;
        const theirs = v.playing && !v.loop && this.remote.includes(v.owner);
        if (was && (!theirs || was.start !== v.startTick)) {
          // it ended, or was stopped (or started again) before its end: stopped there too
          if (now < was.end && !off) out.stop(w.index, i + VIEW_VOICE);
          seen[i] = null;
        }
        if (theirs && !seen[i]) {
          const bytes = Math.max(0, w.size - v.startPos);
          seen[i] = { start: v.startTick, end: v.startTick + Math.floor((bytes * perSecond) / (v.frequency * 2)) };
          const mine = main.sound[w.index]?.voiceState(i);
          if (!off) out.play(w.index, i + VIEW_VOICE, false, v.startPos, mine ? mine.volume : v.volume, v.frequency);
        }
      }
    }
  }

  /** The game's state now (the desync check: equal to the match's checksum at that frame). */
  checksum(): number {
    return this.app.checksum();
  }

  /** The other players' fields come from here in the game's picture (`on`), or the game draws them itself. */
  show(on: boolean): void {
    const mine = fieldsOf(this.main);
    const theirs = on && !this.over ? fieldsOf(this.app) : [];
    const now = new Set<Playground>();
    for (const p of this.remote) {
      const f = mine[p];
      const v = theirs[p];
      if (!f || !v || !v.surface.exists || v.surface.width !== 336 || v.surface.height !== 480) continue;
      shownInstead.set(f, { field: v, between: this.app.between });
      now.add(f);
    }
    for (const f of this.shown) if (!now.has(f)) shownInstead.delete(f);
    this.shown = now;
  }

  dispose(): void {
    this.show(false);
    this.over = true;
    const c = copies.get(this.main);
    if (c) c.hooks.menuRequested = () => {};
  }
}
