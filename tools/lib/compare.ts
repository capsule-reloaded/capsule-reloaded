// Replays a reference script on the remake and lists the frames whose fingerprint differs from the original's
// recording (ref/<name>/meta.json). The tests use it; tools/dev/replay.ts is the tool with pictures and details.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { frameHash, ROOT, startSession } from './node-host.ts';
import type { Script } from './script.ts';

export interface Recording {
  hashes: [number, string, number][];
  reseeds: [number, number][];
  frames: Record<string, { frame: number; sounds: [number, string, number, number][] }>;
}

export interface Comparison {
  /** frames played */
  frames: number;
  /** frames of the recording that were compared */
  compared: number;
  /** frame numbers whose picture differs */
  different: number[];
  /** first frame at which the count of rand() calls differs from the original's, or -1 */
  randOutOfStep: number;
}

export function loadScript(name: string): Script {
  return JSON.parse(readFileSync(join(ROOT, 'tools', 'ref', 'scripts', name + '.json'), 'utf8')) as Script;
}

export function loadRecording(name: string): Recording | null {
  const p = join(ROOT, 'ref', name, 'meta.json');
  return existsSync(p) ? (JSON.parse(readFileSync(p, 'utf8')) as Recording) : null;
}

/**
 * Play script `name` and compare. `full` ignores the script's `enterGame` / `enterState` short cut (plays
 * through the menus, and through the game to the menu or scene that follows it).
 */
export function compareWithRecording(name: string, full = true): Comparison {
  const script = loadScript(name);
  const rec = loadRecording(script.name ?? name);
  if (!rec) throw new Error(`no recording of the original for "${name}" (ref/${script.name ?? name}/meta.json): record it with tools/ref/rig.py`);
  if (full) {
    delete script.enterGame;
    delete script.enterState;
  }
  const ref = new Map<number, [string, number]>();
  for (const [f, h, r] of rec.hashes) ref.set(f, [h, r]);
  const s = startSession(script, {}, {}, rec.reseeds);
  const different: number[] = [];
  let randOutOfStep = -1;
  let compared = 0;
  while (s.step()) {
    const r = ref.get(s.frame);
    if (!r) continue;
    compared++;
    if (r[0] !== frameHash(s.app.backBuffer)) different.push(s.frame);
    if (randOutOfStep < 0 && r[1] !== s.app.rng.calls) randOutOfStep = s.frame;
  }
  return { frames: s.frame + 1, compared, different, randOutOfStep };
}
