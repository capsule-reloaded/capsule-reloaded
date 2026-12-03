// The game's effects as 16-bit PCM .wav files, for the Android TV app's native mixer (SoundPool refuses the
// original files, which are IMA ADPCM). Each file is decoded by the game's own decoder (src/engine/wav.ts), so
// the samples are exactly the ones the page plays with Web Audio. The music tracks are left out: they always
// play with Web Audio (src/platform/androidSound.ts). Only the app gets these files (android/app/build.gradle);
// the website does not.
//
// Usage: node tools/build/pcm-sounds.ts <folder of the game's sounds> <output folder>
// (a missing sounds folder, as in a test page without the game, gives an empty output folder)

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeWav, type Pcm } from '../../src/engine/wav.ts';
import { SOUND_FILES } from '../../src/game/app.ts';
import { WEB_ONLY_SOUNDS } from '../../src/platform/androidSound.ts';

/** A 16-bit PCM WAVE file of these samples. */
export function pcmWav(pcm: Pcm): Uint8Array {
  const data = pcm.samples.length * 2;
  const out = new Uint8Array(44 + data);
  const v = new DataView(out.buffer);
  const tag = (o: number, s: string) => {
    for (let i = 0; i < 4; i++) out[o + i] = s.charCodeAt(i);
  };
  tag(0, 'RIFF');
  v.setUint32(4, 36 + data, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, pcm.channels, true);
  v.setUint32(24, pcm.sampleRate, true);
  v.setUint32(28, pcm.sampleRate * pcm.channels * 2, true);
  v.setUint16(32, pcm.channels * 2, true);
  v.setUint16(34, 16, true);
  tag(36, 'data');
  v.setUint32(40, data, true);
  for (let i = 0; i < pcm.samples.length; i++) v.setInt16(44 + i * 2, pcm.samples[i], true);
  return out;
}

/** The names of the sounds the native mixer may play (every sound of the game but the music). */
export function nativeSoundNames(): string[] {
  return SOUND_FILES.map(([name]) => name).filter((name) => !WEB_ONLY_SOUNDS.includes(name));
}

/** Write the PCM copies of the effects found in `from` into `to` (emptied first). Returns the names written. */
export function writePcmSounds(from: string, to: string): string[] {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  if (!existsSync(from)) return [];
  const present = new Set(readdirSync(from));
  const written: string[] = [];
  for (const name of nativeSoundNames()) {
    if (!present.has(name)) continue;
    writeFileSync(join(to, name), pcmWav(decodeWav(new Uint8Array(readFileSync(join(from, name))))));
    written.push(name);
  }
  return written;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [from, to] = process.argv.slice(2);
  if (!from || !to) {
    console.error('usage: node tools/build/pcm-sounds.ts <sounds folder> <output folder>');
    process.exit(2);
  }
  const written = writePcmSounds(resolve(from), resolve(to));
  console.log(written.length ? `${written.length} sounds as 16-bit PCM in ${resolve(to)}` : `no game sounds in ${resolve(from)}: nothing written`);
}
