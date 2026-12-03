// The game as the modern pages run it, outside a browser (src/game/modern.ts): an app with modern hooks, and pads
// made by a little player of no skill, the same from the same seed. Used by the tests of the modern API and by
// tools/dev/party-shots.ts.

import { CapsuleApp, type AppOptions } from '../../src/game/app.ts';
import { RELOADED } from '../../src/game/fixes.ts';
import { PAD, type MatchResult } from '../../src/game/modern.ts';
import { loadAssets, RecordingHost } from '../lib/node-host.ts';

export interface ModernRun {
  app: CapsuleApp;
  host: RecordingHost;
  /** every MatchResult handed to the hooks, in order */
  results: MatchResult[];
}

/** A modern app (RELOADED unless `options.fixes` says otherwise), its intro run (or skipped) to the idle state. */
export function modernApp(options: AppOptions & { files?: Record<string, Uint8Array>; seed?: number; skipIntro?: boolean } = {}): ModernRun {
  const host = new RecordingHost(options.seed ?? 1);
  const results: MatchResult[] = [];
  const app = new CapsuleApp(loadAssets(options.files ?? {}), host, {
    fixes: RELOADED,
    ...options,
    modern: { menuRequested: (r) => void results.push(r) },
  });
  host.app = app;
  const none = new Uint8Array(4);
  if (options.skipIntro !== false) app.skipIntro();
  for (let i = 0; i < 1000 && results.length === 0; i++) app.stepPads(none);
  return { app, host, results };
}

/** Runs frames with no pad pressed until the hooks hear from the app again (or `max` frames); the frames run. */
export function stepUntilResult(run: ModernRun, max: number, pads?: (frame: number) => Uint8Array): number {
  const before = run.results.length;
  const none = new Uint8Array(4);
  let n = 0;
  while (n < max && run.results.length === before) {
    run.app.stepPads(pads ? pads(n) : none);
    n++;
  }
  return n;
}

/**
 * Pads of `players` players who press at random (from `seed`): slide, turn, often drop, and now and then confirm
 * (which closes the round panels and GET READY). Never BACK unless `back` is set.
 */
export class Bots {
  private state: number;
  private readonly held: Uint8Array;
  private readonly left: Uint16Array;
  readonly pads: Uint8Array;
  readonly players: number;
  readonly options: { confirmEvery?: number; dropChance?: number };

  constructor(players: number, seed: number, options: { confirmEvery?: number; dropChance?: number } = {}) {
    this.players = players;
    this.options = options;
    this.state = seed >>> 0 || 1;
    this.held = new Uint8Array(players);
    this.left = new Uint16Array(players);
    this.pads = new Uint8Array(4);
  }

  private rand(n: number): number {
    this.state = (Math.imul(this.state, 1103515245) + 12345) >>> 0;
    return (this.state >>> 8) % n;
  }

  /** The pads of the next frame. */
  next(frame: number): Uint8Array {
    const every = this.options.confirmEvery ?? 90;
    const drop = this.options.dropChance ?? 3;
    for (let p = 0; p < this.players; p++) {
      if (this.left[p] === 0) {
        // a new press: what, and for how many frames
        const r = this.rand(10);
        let b = 0;
        if (r < 3) b = PAD.LEFT;
        else if (r < 6) b = PAD.RIGHT;
        else if (r < 7) b = PAD.CW;
        else if (r < 8) b = PAD.CCW;
        if (this.rand(drop) === 0) b |= PAD.DOWN;
        this.held[p] = b;
        this.left[p] = 2 + this.rand(12);
      }
      this.left[p]--;
      let b = this.held[p];
      if (frame % every === p * 7) b |= PAD.CONFIRM;
      this.pads[p] = b;
    }
    return this.pads;
  }
}
