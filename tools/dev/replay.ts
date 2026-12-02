// Plays a reference script on the remake and compares every frame with the original's.
//
//   node tools/dev/replay.ts <script.json | name> [more scripts...] [options]
//
//   --ref DIR        where the original's recordings are (default ref/); a script's is <DIR>/<name>/meta.json,
//                    made by: PY tools/ref/rig.py run <script.json>
//   --out DIR        where to write pictures of this run (default tmp/replay/<name>)
//   --shots          write every named shot of the script as PNG (default: only those that differ)
//   --dump A-B       also write frames A..B as PNG (frame-000123.png)
//   --stop           stop a script at its first differing frame
//   --full           ignore a script's "enterGame" / "enterState" short cut and play it from the first frame,
//                    through the menus (and the game)
//
// Every frame of the original has a fingerprint in meta.json (MD5 of the 800 x 600 picture); the remake's
// frames get the same fingerprint and the two lists are compared. For a frame that differs and whose reference
// PNG exists (the script's named shots), the differing pixels are counted and a picture of them is written
// (<shot>.diff.png: grey where equal, red where different). Random number use is compared too: the count of
// rand() calls at each frame says where two runs part before a pixel shows it.
//
// Exit code 0 when every frame of every script matches.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { PNG } from 'pngjs';
import { frameHash, ROOT, startSession, toPng } from '../lib/node-host.ts';
import type { Script } from '../lib/script.ts';

interface Meta {
  hashes: [number, string, number][];
  frames: Record<string, { frame: number; hash: string; rand: number; sounds: [number, string, number, number][] }>;
  reseeds: [number, number][];
  lastFrame: number;
}

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const value = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const withValue = new Set(['--ref', '--out', '--dump']);
const scripts = args.filter((a, i) => !a.startsWith('--') && !withValue.has(args[i - 1]));
const refRoot = value('--ref') ?? join(ROOT, 'ref');
const dump = value('--dump')?.split('-').map(Number);

function comparePng(mine: Buffer, refPath: string, diffPath: string): string {
  const a = PNG.sync.read(mine);
  const b = PNG.sync.read(readFileSync(refPath));
  if (a.width !== b.width || a.height !== b.height) return `size ${a.width}x${a.height} against ${b.width}x${b.height}`;
  const out = new PNG({ width: a.width, height: a.height });
  let n = 0;
  let x0 = a.width, y0 = a.height, x1 = -1, y1 = -1, maxd = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(Math.abs(a.data[i] - b.data[i]), Math.abs(a.data[i + 1] - b.data[i + 1]), Math.abs(a.data[i + 2] - b.data[i + 2]));
    const g = (b.data[i] + b.data[i + 1] + b.data[i + 2]) / 6;
    if (d) {
      n++;
      const p = i >> 2;
      const x = p % a.width, y = (p / a.width) | 0;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (d > maxd) maxd = d;
      out.data[i] = 255;
      out.data[i + 1] = 0;
      out.data[i + 2] = 0;
    } else out.data[i] = out.data[i + 1] = out.data[i + 2] = g;
    out.data[i + 3] = 255;
  }
  if (n) writeFileSync(diffPath, PNG.sync.write(out));
  return n ? `${n} pixels differ, in x ${x0}..${x1}, y ${y0}..${y1}, largest channel difference ${maxd}` : 'same pixels';
}

function runScript(path: string): boolean {
  if (!existsSync(path)) path = join(ROOT, 'tools', 'ref', 'scripts', path.endsWith('.json') ? path : path + '.json');
  const script = JSON.parse(readFileSync(path, 'utf8')) as Script;
  const name = script.name ?? basename(path, '.json');
  const refDir = join(refRoot, name);
  const outDir = value('--out') ?? join(ROOT, 'tmp', 'replay', name);
  mkdirSync(outDir, { recursive: true });
  const metaPath = join(refDir, 'meta.json');
  const meta = existsSync(metaPath) ? (JSON.parse(readFileSync(metaPath, 'utf8')) as Meta) : null;
  const refHash = new Map<number, [string, number]>();
  if (meta) for (const [f, h, r] of meta.hashes) refHash.set(f, [h, r]);
  if (flag('--full')) {
    delete script.enterGame;
    delete script.enterState;
  }
  const s = startSession(script, {}, {}, meta?.reseeds ?? []);
  let same = 0, different = 0, firstDiff = -1, firstRand = -1;
  const lines: string[] = [];
  const t0 = performance.now();
  while (s.step()) {
    const f = s.frame;
    const shot = s.compiled.shots.get(f);
    const hash = frameHash(s.app.backBuffer);
    const ref = refHash.get(f);
    const differs = !!ref && ref[0] !== hash;
    if (ref) {
      if (differs) {
        different++;
        if (firstDiff < 0) firstDiff = f;
      } else same++;
      if (firstRand < 0 && ref[1] !== s.app.rng.calls) firstRand = f;
    }
    const inDump = dump && f >= dump[0] && f <= (dump[1] ?? dump[0]);
    if (shot || inDump) {
      const png = (shot && (differs || flag('--shots') || !meta)) || inDump ? toPng(s.app.backBuffer) : null;
      if (png && inDump) writeFileSync(join(outDir, `frame-${String(f).padStart(6, '0')}.png`), png);
      if (png && shot) writeFileSync(join(outDir, shot + '.png'), png);
      if (shot && meta) {
        const refPng = join(refDir, shot + '.png');
        const detail = differs && png && existsSync(refPng) ? comparePng(png, refPng, join(outDir, shot + '.diff.png')) : differs ? 'differs' : 'same';
        const rr = meta.frames[shot]?.rand;
        lines.push(`  ${differs ? 'DIFF' : 'ok  '} ${shot.padEnd(18)} frame ${String(f).padStart(5)}  ${detail}${rr !== undefined && rr !== s.app.rng.calls ? `  [rand calls ${s.app.rng.calls}, original ${rr}]` : ''}`);
      }
    }
    if (differs && flag('--stop')) break;
  }
  const ms = performance.now() - t0;
  console.log(`${name}: ${s.frame + 1} frames in ${(ms / 1000).toFixed(1)} s${meta ? `, ${same} identical to the original, ${different} different` : ' (no reference recording: ' + metaPath + ')'}`);
  for (const l of lines) console.log(l);
  if (firstDiff >= 0) console.log(`  first differing frame: ${firstDiff}`);
  if (firstRand >= 0) console.log(`  random numbers first out of step at frame ${firstRand} (rand() calls so far: ${refHash.get(firstRand)?.[1]} in the original)`);
  if (meta) {
    // sounds started and stopped, by frame
    const refSounds = Object.values(meta.frames).flatMap((v) => v.sounds).map((e) => e.join(' '));
    const lastShot = Math.max(-1, ...Object.values(meta.frames).map((v) => v.frame));
    const mine = s.host.sounds.filter((e) => e[0] <= lastShot).map((e) => e.join(' '));
    const missing = refSounds.filter((e) => !mine.includes(e));
    const extra = mine.filter((e) => !refSounds.includes(e));
    if (missing.length || extra.length) {
      console.log(`  sounds: ${missing.length} of the original's events missing, ${extra.length} extra`);
      for (const e of missing.slice(0, 8)) console.log(`    original only: ${e}`);
      for (const e of extra.slice(0, 8)) console.log(`    remake only:   ${e}`);
    }
  }
  return !!meta && different === 0 && firstRand < 0;
}

if (!scripts.length) {
  console.log('usage: node tools/dev/replay.ts <script.json | name> ... [--ref DIR] [--out DIR] [--shots] [--dump A-B] [--stop]');
  process.exit(2);
}
let ok = true;
for (const p of scripts) ok = runScript(p) && ok;
process.exit(ok ? 0 : 1);
