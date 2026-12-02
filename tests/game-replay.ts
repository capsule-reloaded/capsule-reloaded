// What the game-*.test.ts files share: replaying a recording of the playing field / game state on the remake
// and comparing everything the recording holds: the fingerprint of every frame, the count of rand() calls,
// every sound started and stopped (by frame, in order), and the values the game hands to the application when
// it ends (score or time, level, start level, run state and next state: memory of the original stored with
// the recording's shots).
//
// The scripts are written by tools/dev/game-gen.ts and recorded with tools/ref/rig.py. In the remake they
// start at the frame in which the original created the game state (their "enterGame"), so they do not depend
// on the menus.

import { expect, it } from 'vitest';
import { loadRecording, loadScript } from '../tools/lib/compare.ts';
import { frameHash, startSession, type EnterGame, type Session } from '../tools/lib/node-host.ts';
import { STATE_GAME } from '../src/game/state.ts';
import type { TheGame } from '../src/game/play/theGame.ts';

interface Shot {
  frame: number;
  sounds: [number, string, number, number][];
  peeks?: Record<string, number[] | null>;
}

export interface GameComparison {
  /** frames of the recording that were compared */
  compared: number;
  /** frame numbers whose picture differs */
  different: number[];
  /** first frame at which the count of rand() calls differs from the original's, or -1 */
  randOutOfStep: number;
  /** '' when the sounds started and stopped are the original's, else the first difference */
  sounds: string;
  /** differences between the hand-over values and the original's memory, by shot */
  handOver: string[];
  /** shots at which the game was on its way out and the hand-over values were compared */
  handOverShots: number;
}

function u32(b: number[], at: number): number {
  return (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16) | (b[at + 3] << 24)) >>> 0;
}

/** Start the remake where a game script's recording has the original create its game. */
export function startGame(name: string): Session {
  const rec = loadRecording(name);
  return startSession(loadScript(name), {}, {}, rec ? rec.reseeds : []);
}

export function compareGame(name: string): GameComparison {
  const script = loadScript(name);
  const rec = loadRecording(name);
  if (!rec) throw new Error(`no recording of the original for "${name}" (ref/${name}/meta.json): record it with tools/ref/rig.py`);
  const from = (script.enterGame as EnterGame).frame + 1;
  const ref = new Map<number, [string, number]>();
  for (const [f, h, r] of rec.hashes) ref.set(f, [h, r]);
  const shots = new Map<number, [string, Shot]>();
  for (const [shot, v] of Object.entries(rec.frames as Record<string, Shot>)) shots.set(v.frame, [shot, v]);
  const lastShot = Math.max(...shots.keys());

  const s = startSession(script, {}, {}, rec.reseeds);
  const out: GameComparison = { compared: 0, different: [], randOutOfStep: -1, sounds: '', handOver: [], handOverShots: 0 };
  while (s.step()) {
    const r = ref.get(s.frame);
    if (r) {
      out.compared++;
      if (r[0] !== frameHash(s.app.backBuffer)) out.different.push(s.frame);
      if (out.randOutOfStep < 0 && r[1] !== s.app.rng.calls) out.randOutOfStep = s.frame;
    }
    // the hand-over: compared while the game is on its way out (before that the original's two values can be
    // stray numbers that nothing reads)
    const shot = shots.get(s.frame);
    const app = s.app;
    const game = app.state as unknown as TheGame | null;
    const p = shot?.[1].peeks;
    if (shot && p && p.run && p.result && p.startLevel && game && game.getId() === STATE_GAME && u32(p.run, 0) !== 1) {
      out.handOverShots++;
      const original = [u32(p.result, 0), p.result[4], p.startLevel[0], u32(p.run, 0), u32(p.run, 4)];
      const mine = [app.pendingScore >>> 0, app.pendingLevel & 0xff, app.settings.startLevel, game.runState, game.nextState];
      if (original.join(' ') !== mine.join(' ')) out.handOver.push(`${shot[0]} (frame ${s.frame}): value, level, start level, run state, next state are ${original.join(' ')} in the original, ${mine.join(' ')} here`);
    }
  }

  const refSounds = [...shots.values()].flatMap((v) => v[1].sounds).filter((e) => e[0] >= from).map((e) => e.join(' '));
  const mine = s.host.sounds.filter((e) => e[0] >= from && e[0] <= lastShot).map((e) => e.join(' '));
  for (let i = 0; i < Math.max(refSounds.length, mine.length); i++) {
    if (refSounds[i] !== mine[i]) {
      out.sounds = `sound event ${i} (frame, what, size, looping): the original has "${refSounds[i]}", the remake "${mine[i]}"`;
      break;
    }
  }
  return out;
}

/**
 * One test per script: `frames` is the number of frames compared; `leaves` says that the script ends with the
 * game handing over to the application (so hand-over values must have been compared).
 */
export function gameScripts(scripts: Record<string, { frames: number; leaves?: boolean }>): void {
  for (const [name, want] of Object.entries(scripts)) {
    it(`${name}: every frame, sound and hand-over value as in the original`, () => {
      const r = compareGame(name);
      expect(r.compared).toBe(want.frames);
      expect(r.different).toEqual([]);
      expect(r.randOutOfStep).toBe(-1);
      expect(r.sounds).toBe('');
      expect(r.handOver).toEqual([]);
      if (want.leaves) expect(r.handOverShots).toBeGreaterThan(0);
    });
  }
}
