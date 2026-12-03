// The Android TV app's sound (src/platform/androidSound.ts): every voice the game starts sounds as it does with
// Web Audio alone, whichever side plays it. The game's own SoundOutput calls are recorded in scripted games
// (menus into a one-player game, menus into a two-player game, the volume screen's rising blop, the tick of one
// and two fields, a pause, bombs), then given both to WebSound alone (the website) and to AndroidSound with a
// stand-in for the app's mixer. After every call, each voice must be in the same state in both: playing or
// not, from the same byte, at the same rate, looping or not, at the same gain, started by the same call.
// Also: the PCM copies made for the app hold exactly the samples the page decodes.

import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SoundOutput } from '../src/engine/sound.ts';
import { decodeWav, type Pcm } from '../src/engine/wav.ts';
import { SOUND_FILES } from '../src/game/app.ts';
import { RELOADED } from '../src/game/fixes.ts';
import { WebSound, type VoiceQuery } from '../src/platform/audio.ts';
import { AndroidSound, gainOf, nativeMixer, NATIVE_SOUNDS_DIR, pageSound, type NativeMixer } from '../src/platform/androidSound.ts';
import { loadScript } from '../tools/lib/compare.ts';
import { DATA, loadAssets, startSession } from '../tools/lib/node-host.ts';
import { nativeSoundNames, writePcmSounds } from '../tools/build/pcm-sounds.ts';

// ------------------------------------------------------------------------------ a Web Audio stand-in

interface FakeSource {
  buffer: { sampleRate: number; duration: number; length: number } | null;
  loop: boolean;
  playbackRate: { value: number };
  gain: { gain: { value: number } } | null;
  offset: number;
  serial: number;
  stopped: boolean;
}

let serial = 0;

class FakeContext {
  state: 'running' | 'suspended' = 'suspended';
  destination = {};
  createBuffer(_channels: number, length: number, sampleRate: number) {
    return { sampleRate, length, duration: length / sampleRate, getChannelData: () => new Float32Array(length) };
  }
  createBufferSource(): FakeSource & Record<string, unknown> {
    const src = {
      buffer: null,
      loop: false,
      playbackRate: { value: 1 },
      gain: null as FakeSource['gain'],
      offset: -1,
      serial: 0,
      stopped: false,
      onended: null,
      connect(g: { gain: { value: number } }) {
        src.gain = g;
        return g;
      },
      start(_when: number, offset: number) {
        src.offset = offset;
        src.serial = serial;
      },
      stop() {
        src.stopped = true;
      },
      disconnect() {},
    };
    return src;
  }
  createGain() {
    return { gain: { value: 1 }, connect: (d: unknown) => d, disconnect() {} };
  }
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    // (a real context changes its state later; a quick hide and show finds it still running)
    return Promise.resolve();
  }
}

// ------------------------------------------------------------------------- the app's mixer stand-in

interface FakeStream {
  path: string;
  gain: number;
  rate: number;
  loop: boolean;
  serial: number;
  stopped: boolean;
}

class FakeMixer implements NativeMixer {
  streams = new Map<number, FakeStream>();
  loaded = new Set<string>();
  preloaded: string[] = [];
  hurried = 0;
  notes: string[] = [];
  next = 1;
  playStream(path: string, volume: number, rate: number, loop: boolean): number {
    if (!this.loaded.has(path) || !(rate >= 0.5 && rate <= 2)) return 0;
    const h = this.next++;
    this.streams.set(h, { path, gain: volume, rate, loop, serial, stopped: false });
    return h;
  }
  stopStream(h: number) {
    const s = this.streams.get(h);
    if (s) s.stopped = true;
  }
  setStreamVolume(h: number, v: number) {
    const s = this.streams.get(h);
    if (s && !s.stopped) s.gain = v;
  }
  setStreamRate(h: number, r: number) {
    if (!(r >= 0.5 && r <= 2)) return false;
    const s = this.streams.get(h);
    if (s && !s.stopped) s.rate = r;
    return true;
  }
  setStreamLoop(h: number, loop: boolean) {
    const s = this.streams.get(h);
    if (s && !s.stopped) s.loop = loop;
  }
  preloadSounds(json: string) {
    this.preloaded.push(...(JSON.parse(json) as string[]));
  }
  hurrySounds() {
    this.hurried++;
  }
  noteWebSound(reason: string) {
    this.notes.push(reason);
  }
}

// ------------------------------------------------------------------------------------------ helpers

type Call = [keyof SoundOutput, ...(number | boolean)[]];

class Recorder implements SoundOutput {
  calls: Call[] = [];
  play(wave: number, voice: number, loop: boolean, fromByte: number, volume: number, frequency: number) {
    this.calls.push(['play', wave, voice, loop, fromByte, volume, frequency]);
  }
  stop(wave: number, voice: number) {
    this.calls.push(['stop', wave, voice]);
  }
  setVolume(wave: number, voice: number, volume: number) {
    this.calls.push(['setVolume', wave, voice, volume]);
  }
  setFrequency(wave: number, voice: number, frequency: number) {
    this.calls.push(['setFrequency', wave, voice, frequency]);
  }
  setLoop(wave: number, voice: number, loop: boolean) {
    this.calls.push(['setLoop', wave, voice, loop]);
  }
}

let pcm: (Pcm | null)[] = [];

beforeAll(() => {
  (globalThis as unknown as { window: unknown }).window = { AudioContext: FakeContext };
  const assets = loadAssets();
  pcm = SOUND_FILES.map(([name]) => (assets.sounds[name] ? decodeWav(assets.sounds[name]) : null));
});

afterAll(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

/** What a voice sounds like: '-' when silent, else where it started from, rate, loop, gain, and which call. */
function stateOfWeb(out: WebSound, wave: number, voice: number): string {
  const playing = (out as unknown as { playing: Map<number, { src: FakeSource; gain: { gain: { value: number } } }> }).playing;
  const p = playing.get(wave * 8 + voice);
  if (!p) return '-';
  const bytes = Math.round(p.src.offset * p.src.buffer!.sampleRate) * 2;
  return `${bytes} ${p.src.playbackRate.value.toFixed(6)} ${p.src.loop} ${p.gain.gain.value.toFixed(6)} #${p.src.serial}`;
}

function stateOfAndroid(out: AndroidSound, mixer: FakeMixer, wave: number, voice: number): string {
  const native = (out as unknown as { native: Map<number, { handle: number }> }).native.get(wave * 8 + voice);
  if (!native) return stateOfWeb(out, wave, voice);
  const s = mixer.streams.get(native.handle)!;
  expect(s.stopped).toBe(false);
  expect(s.path).toBe(`${NATIVE_SOUNDS_DIR}/${SOUND_FILES[wave][0]}`);
  return `0 ${s.rate.toFixed(6)} ${s.loop} ${s.gain.toFixed(6)} #${s.serial}`;
}

function apply(out: SoundOutput, c: Call): void {
  const [name, ...args] = c;
  (out[name] as (...a: (number | boolean)[]) => void).apply(out, args);
}

interface Run {
  calls: Call[];
  /** call index after which the page was hidden and shown again, with the game's voices at that moment */
  hides: Map<number, VoiceQuery>;
}

/** The SoundOutput calls the game makes playing script `name` (from its start or its short cut into a game). */
function record(name: string, reloaded: boolean, hideEvery = 0): Run {
  const s = startSession(loadScript(name), reloaded ? { fixes: RELOADED } : {});
  const rec = new Recorder();
  s.host.sound = rec;
  const hides = new Map<number, VoiceQuery>();
  let frames = 0;
  while (s.step()) {
    frames++;
    if (hideEvery && frames % hideEvery === 0) {
      // the page hidden and shown again: the voices the game has playing now, frozen for the replay
      const app = s.app;
      const snap = app.sound.map((w) =>
        Array.from({ length: w.voiceCount }, (_, v) => ({ playing: w.isPlaying(v) === 1, loop: w.isLooping(v), pos: w.getPosition(v), volume: w.getVolume(v), frequency: w.getFrequency(v) })),
      );
      hides.set(rec.calls.length, {
        voiceCount: (w) => snap[w]?.length ?? 0,
        isPlaying: (w, v) => snap[w][v].playing,
        isLooping: (w, v) => snap[w][v].loop,
        position: (w, v) => snap[w][v].pos,
        volume: (w, v) => snap[w][v].volume,
        frequency: (w, v) => snap[w][v].frequency,
      });
    }
  }
  return { calls: rec.calls, hides };
}

interface Outcome {
  /** wave name -> [voices started natively, voices started with Web Audio] */
  byWave: Record<string, [number, number]>;
  stats: AndroidSound['stats'];
  notes: string[];
  maxNative: number;
}

/** Give the calls to WebSound and to AndroidSound side by side and compare every voice after every call. */
function replay(run: Run, loaded: (path: string) => boolean = () => true): Outcome {
  serial = 0;
  const web = new WebSound();
  const mixer = new FakeMixer();
  const android = new AndroidSound(mixer);
  web.setSounds(pcm);
  android.setSounds(pcm);
  for (const p of mixer.preloaded) if (loaded(p)) mixer.loaded.add(p);
  web.unlock();
  android.unlock();
  const byWave: Record<string, [number, number]> = {};
  let maxNative = 0;
  const compare = (where: string) => {
    let native = 0;
    for (let w = 0; w < SOUND_FILES.length; w++) {
      for (let v = 0; v < 2; v++) {
        const a = stateOfWeb(web, w, v);
        const b = stateOfAndroid(android, mixer, w, v);
        if (a !== b) throw new Error(`${where}: ${SOUND_FILES[w][0]} voice ${v} is "${a}" with Web Audio alone, "${b}" in the app`);
        if (android.sideOf(w, v) === 'native') native++;
      }
    }
    maxNative = Math.max(maxNative, native);
  };
  run.calls.forEach((c, i) => {
    serial = i + 1;
    apply(web, c);
    apply(android, c);
    if (c[0] === 'play') {
      const w = c[1] as number;
      const side = android.sideOf(w, c[2] as number);
      const name = SOUND_FILES[w][0];
      byWave[name] ??= [0, 0];
      if (side === 'native') byWave[name][0]++;
      else if (side === 'web') byWave[name][1]++;
    }
    compare(`call ${i} ${JSON.stringify(c)}`);
    const q = run.hides.get(i + 1);
    if (q) {
      web.silence();
      android.silence();
      compare(`hidden after call ${i}`);
      serial = i + 1.5;
      web.resume(q);
      android.resume(q);
      compare(`shown after call ${i}`);
    }
  });
  return { byWave, stats: android.stats, notes: mixer.notes, maxNative };
}

const MUSIC = new Set(['menumusic.wav', 'gamemusic.wav']);

// ----------------------------------------------------------------------------------------- the tests

describe('Android TV sound: the native mixer plays what Web Audio would', () => {
  const runs: [string, boolean][] = [
    ['menu-start1p', false],
    ['menu-start2p', false],
    ['menu-start1p', true],
    ['menu-start2p', true],
    ['menu-volume', false],
    ['menu-volume', true],
    ['game-time-a', false],
    ['game-2p-tick', false],
    ['game-pause-tick', true],
    ['game-pause-2p', true],
    ['game-bomber-a', false],
  ];
  const total: Record<string, [number, number]> = {};
  for (const [name, reloaded] of runs) {
    it(`${name}${reloaded ? ' (RELOADED)' : ''}: same voices; only the music on Web Audio`, () => {
      const run = record(name, reloaded);
      expect(run.calls.length).toBeGreaterThan(0);
      const o = replay(run);
      for (const [wave, [n, w]] of Object.entries(o.byWave)) {
        total[wave] ??= [0, 0];
        total[wave][0] += n;
        total[wave][1] += w;
        if (MUSIC.has(wave)) expect(n, wave).toBe(0);
        else expect(w, `${wave} started with Web Audio`).toBe(0);
      }
      expect(o.stats.web.offset + o.stats.web.rate + o.stats.web.handedOver + o.stats.web.notLoaded).toBe(0);
      expect(o.notes.every((r) => r === 'music')).toBe(true);
      // SoundPool: 16 streams per pool, never needed all at once
      expect(o.maxNative).toBeLessThanOrEqual(16);
    }, 120_000);
  }

  it('every effect of these games went native, the music never', () => {
    for (const name of ['blop.wav', 'drop.wav', 'turn.wav', 'tick.wav', 'menumove.wav', 'menusel.wav', 'bug_die.wav']) {
      expect(total[name]?.[0] ?? 0, name).toBeGreaterThan(0);
    }
    for (const name of MUSIC) expect(total[name]?.[0] ?? 0).toBe(0);
  });

  it('the page hidden and shown in play: voices start again where the game has them, on either side', () => {
    const run = record('game-2p-tick', false, 13);
    expect(run.hides.size).toBeGreaterThan(5);
    const o = replay(run);
    expect(o.stats.native).toBeGreaterThan(0);
    // voices caught in the middle (the looping tick, longer effects): Web Audio takes them from there
    expect(o.stats.web.offset).toBeGreaterThan(0);
  }, 120_000);

  it('a sound not loaded yet plays with Web Audio, and the rest is loaded at once', () => {
    const run = record('menu-start1p', false);
    const o = replay(run, (p) => !p.endsWith('/menumove.wav'));
    expect(o.byWave['menumove.wav'][0]).toBe(0);
    expect(o.byWave['menumove.wav'][1]).toBeGreaterThan(0);
    expect(o.stats.web.notLoaded).toBeGreaterThan(0);
  }, 120_000);
});

describe('Android TV sound: details', () => {
  function fresh() {
    serial = 1;
    const mixer = new FakeMixer();
    const out = new AndroidSound(mixer);
    out.setSounds(pcm);
    for (const p of mixer.preloaded) mixer.loaded.add(p);
    out.unlock();
    return { mixer, out };
  }

  it('preloads every effect and no music; hurries when a match starts, not at the first key press', () => {
    const mixer = new FakeMixer();
    const out = new AndroidSound(mixer);
    out.setSounds(pcm);
    expect(mixer.preloaded).toEqual(nativeSoundNames().map((n) => `${NATIVE_SOUNDS_DIR}/${n}`));
    expect(mixer.preloaded.some((p) => p.includes('music'))).toBe(false);
    expect(mixer.hurried).toBe(0);
    out.unlock();
    out.unlock();
    expect(mixer.hurried).toBe(0);
    out.hurry();
    out.hurry();
    expect(mixer.hurried).toBe(1);
  });

  it('volumes are DirectSound hundredths of a decibel, as with Web Audio', () => {
    const { mixer, out } = fresh();
    out.play(0, 0, false, 0, -2000, 22050);
    const s = [...mixer.streams.values()][0];
    expect(s.gain).toBeCloseTo(0.1, 12);
    out.setVolume(0, 0, -10000);
    expect(s.gain).toBe(0);
    expect(gainOf(0)).toBe(1);
  });

  it('BLOP from 22050 to 44100 Hz stays native; a rate out of range moves the voice to Web Audio where it is', () => {
    const { mixer, out } = fresh();
    out.play(15, 0, true, 0, 0, 22050); // the tick, looping
    expect(out.sideOf(15, 0)).toBe('native');
    out.setFrequency(15, 0, 44100);
    expect(out.sideOf(15, 0)).toBe('native');
    expect([...mixer.streams.values()][0].rate).toBe(2);
    out.setFrequency(15, 0, 44101);
    expect(out.sideOf(15, 0)).toBe('web');
    expect([...mixer.streams.values()][0].stopped).toBe(true);
    expect(out.stats.web.handedOver).toBe(1);
    // a voice started at a rate out of range, or from the middle, is Web Audio's from the start
    out.play(0, 0, false, 0, 0, 10000);
    expect(out.sideOf(0, 0)).toBe('web');
    out.play(1, 0, false, 200, 0, 22050);
    expect(out.sideOf(1, 0)).toBe('web');
    expect(mixer.notes).toEqual(['handedOver', 'rate', 'offset']);
  });

  it('nothing sounds before the first key press nor while the page is hidden, on either side', () => {
    const mixer = new FakeMixer();
    const out = new AndroidSound(mixer);
    out.setSounds(pcm);
    for (const p of mixer.preloaded) mixer.loaded.add(p);
    out.prepare();
    out.play(0, 0, false, 0, 0, 22050);
    expect(out.sideOf(0, 0)).toBe(null);
    out.unlock();
    out.play(0, 0, false, 0, 0, 22050);
    out.play(15, 1, true, 0, 0, 22050);
    expect(out.sideOf(0, 0)).toBe('native');
    out.silence();
    expect([...mixer.streams.values()].every((s) => s.stopped)).toBe(true);
    out.play(2, 0, false, 0, 0, 22050);
    expect(out.sideOf(2, 0)).toBe(null);
    expect(mixer.streams.size).toBe(2);
  });

  it('the website and the tests: WebSound itself', () => {
    expect(pageSound().constructor).toBe(WebSound);
    expect(nativeMixer(undefined)).toBe(null);
    // an app without streams (an older AndroidHost): Web Audio
    expect(nativeMixer({ playSound: () => true })).toBe(null);
  });
});

describe('the PCM copies of the effects for the app', () => {
  it('hold exactly the samples the page decodes, and leave the music out', () => {
    const dir = mkdtempSync(join(tmpdir(), 'capsule-pcm-'));
    try {
      const written = writePcmSounds(join(DATA, 'sounds'), dir);
      expect(written.sort()).toEqual(nativeSoundNames().sort());
      expect(readdirSync(dir).sort()).toEqual(written.sort());
      for (const name of written) {
        const file = new Uint8Array(readFileSync(join(dir, name)));
        expect(new DataView(file.buffer).getUint16(20, true), name).toBe(1); // PCM
        const mine = decodeWav(file);
        const original = decodeWav(new Uint8Array(readFileSync(join(DATA, 'sounds', name))));
        expect(mine.sampleRate).toBe(original.sampleRate);
        expect(mine.channels).toBe(1);
        const bytes = (a: Int16Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
        expect(bytes(mine.samples).equals(bytes(original.samples)), name).toBe(true);
        // SoundPool keeps up to 1 MB of decoded sound per file
        expect(file.length).toBeLessThan(1 << 20);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
