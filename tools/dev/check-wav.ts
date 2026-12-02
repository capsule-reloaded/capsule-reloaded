// Checks src/engine/wav.ts against what the original game got from Windows' ADPCM codec.
//   PY tools/ref/rig.py run tools/ref/scripts/acm.json --out tmp     (dumps tmp/acm/acm-NN.raw)
//   node tools/dev/check-wav.ts [folder of .wav files = tmp/assets/Sounds] [folder of dumps = tmp/acm]
// Every sound, decoded by the remake, must be found byte for byte in the dumps.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeWav } from '../../src/engine/wav.ts';

const dir = process.argv[2] ?? 'tmp/assets/Sounds';
const dumpDir = process.argv[3] ?? 'tmp/acm';
const dumps = readdirSync(dumpDir).filter((n) => n.endsWith('.raw')).map((n) => readFileSync(join(dumpDir, n)));
let bad = 0;
for (const name of readdirSync(dir).filter((n) => n.endsWith('.wav')).sort()) {
  const mine = decodeWav(new Uint8Array(readFileSync(join(dir, name))));
  const bytes = Buffer.from(mine.samples.buffer, mine.samples.byteOffset, mine.samples.byteLength);
  let found = dumps.some((d) => d.indexOf(bytes) >= 0);
  let note = '';
  if (!found) {
    // which prefix matches?
    for (const d of dumps) {
      const at = d.indexOf(bytes.subarray(0, 2000));
      if (at < 0) continue;
      let n = 0;
      while (n < bytes.length && at + n < d.length && d[at + n] === bytes[n]) n++;
      note = ` (first ${n} of ${bytes.length} bytes match)`;
    }
    bad++;
  }
  console.log(`${found ? 'ok  ' : 'DIFF'} ${name.padEnd(24)} ${mine.samples.length} samples, ${mine.sampleRate} Hz${note}`);
}
process.exit(bad ? 1 : 0);
