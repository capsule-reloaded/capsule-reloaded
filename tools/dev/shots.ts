// Pictures of the game for the documents: plays a script of tools/ref/scripts on the remake and writes the
// frames asked for as PNG (800 x 600, the game's own picture), and optionally an animation of them.
//
//   node tools/dev/shots.ts <script> <frames> [--out DIR] [--fixes all|none|a,b] [--anim FILE.webp] [--fps N]
//                                             [--crop X,Y,W,H] [--zoom N]
//
//   <script>    a name of tools/ref/scripts, or the path of a script file (one that ends in .json: a script
//               written for a review, without a recording of the original)
//   <frames>    a list "500,1200,3000", a range with a step "600-3000/100", or both, comma separated
//   --out DIR   default tmp/shots/<script>
//   --fixes     the corrections of src/game/fixes.ts that are on (default none: the original's behaviour)
//   --anim      also write the frames as a lossless animated WebP (needs ffmpeg), --fps frames a second
//               (default 20; with a step of 3 frames that is real time)
//   --crop      keep this rectangle of the picture only (animation and PNGs); --zoom enlarges it without smoothing
//
// The PNG files are named frame-000123.png.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { fixesFrom } from '../../src/game/fixes.ts';
import { ROOT, startSession, toPng } from '../lib/node-host.ts';
import type { Script } from '../lib/script.ts';

const args = process.argv.slice(2);
function option(name: string): string | null {
  const at = args.indexOf(name);
  return at >= 0 ? args.splice(at, 2)[1] : null;
}
function flag(name: string): boolean {
  const at = args.indexOf(name);
  if (at >= 0) args.splice(at, 1);
  return at >= 0;
}
const out = option('--out');
const fixes = fixesFrom(option('--fixes') ?? 'none');
const anim = option('--anim');
const fps = Number(option('--fps') ?? 20);
const crop = option('--crop')?.split(',').map(Number) ?? null;
const zoom = Number(option('--zoom') ?? 1);
const [name, spec] = args;
if (!name || !spec) {
  console.log('usage: node tools/dev/shots.ts <script> <frames, e.g. 500,1200 or 600-3000/100> [--out DIR] [--fixes all|none|a,b] [--anim FILE.webp] [--fps N] [--crop X,Y,W,H] [--zoom N]');
  process.exit(1);
}

const wanted = new Set<number>();
for (const part of spec.split(',')) {
  const m = /^(\d+)(?:-(\d+)(?:\/(\d+))?)?$/.exec(part.trim());
  if (!m) throw new Error(`cannot read "${part}"`);
  const a = Number(m[1]), b = m[2] ? Number(m[2]) : a, step = m[3] ? Number(m[3]) : 1;
  for (let f = a; f <= b; f += step) wanted.add(f);
}
const last = Math.max(...wanted);

const ownFile = name.endsWith('.json');
const script = JSON.parse(readFileSync(ownFile ? resolve(name) : join(ROOT, 'tools', 'ref', 'scripts', name + '.json'), 'utf8')) as Script;
// the recording of the original, when there is one (it keeps the count of random numbers comparable after a jump)
const metaPath = join(ROOT, 'ref', script.name ?? name, 'meta.json');
const meta = (existsSync(metaPath) ? JSON.parse(readFileSync(metaPath, 'utf8')) : {}) as { reseeds?: [number, number][] };
const dir = out ?? join(ROOT, 'tmp', 'shots', ownFile ? basename(name, '.json') : name);
mkdirSync(dir, { recursive: true });

/** The picture cut to --crop and enlarged by --zoom (whole pixels). */
function shape(png: Buffer): Buffer {
  if (!crop && zoom === 1) return png;
  const src = PNG.sync.read(png);
  const [cx, cy, cw, ch] = crop ?? [0, 0, src.width, src.height];
  const dst = new PNG({ width: cw * zoom, height: ch * zoom });
  for (let y = 0; y < ch * zoom; y++)
    for (let x = 0; x < cw * zoom; x++) {
      const s = ((cy + Math.floor(y / zoom)) * src.width + cx + Math.floor(x / zoom)) * 4;
      src.data.copy(dst.data, (y * dst.width + x) * 4, s, s + 4);
    }
  return PNG.sync.write(dst);
}

const s = startSession(script, { fixes }, {}, meta.reseeds ?? []);
const files: string[] = [];
while (s.step() && s.frame <= last) {
  if (wanted.has(s.frame)) {
    const file = join(dir, `frame-${String(s.frame).padStart(6, '0')}.png`);
    writeFileSync(file, shape(toPng(s.app.backBuffer)));
    files.push(file);
  }
}
console.log(`${files.length} pictures in ${dir}`);
if (anim && files.length) {
  const list = join(dir, 'frames.ffconcat');
  const lines = ['ffconcat version 1.0'];
  for (const f of files) lines.push(`file '${resolve(f).split('\\').join('/')}'`, `duration ${1 / fps}`);
  writeFileSync(list, lines.join('\n') + '\n');
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-safe', '0', '-f', 'concat', '-i', list, '-vsync', 'vfr', '-c:v', 'libwebp_anim', '-lossless', '1', '-compression_level', '6', '-loop', '0', resolve(anim)], { stdio: 'inherit' });
  console.log(`animation: ${resolve(anim)}`);
}
