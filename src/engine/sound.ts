// The original's sound objects as the game sees them (spec: engine-input-sound, sections 8 to 11):
// 23 waves, each with one voice (two for the tick), played, stopped, restarted and asked "are you still
// playing?".
//
// The game's logic depends on those answers (the music restarts at a random moment once it has ended, drawing
// from the same random numbers as the game), so the voices here are a model driven by the game's own clock:
// a voice of N bytes started at tick T plays until T + N / (frequency x 2 bytes). That makes a game
// reproducible from its inputs. Making the voices audible is the host's job (SoundOutput); nothing is read
// back from it.

import type { Pcm } from './wav.ts';

/** The host's side: what to make audible. Volumes are hundredths of a decibel (0 = full, -10000 = silent). */
export interface SoundOutput {
  /** Start `voice` of `wave` at `fromByte` of its 16-bit mono data (2 bytes per sample), looping or not. */
  play(wave: number, voice: number, loop: boolean, fromByte: number, volume: number, frequency: number): void;
  stop(wave: number, voice: number): void;
  setVolume(wave: number, voice: number, volume: number): void;
  setFrequency(wave: number, voice: number, frequency: number): void;
  setLoop(wave: number, voice: number, loop: boolean): void;
}

export const silentOutput: SoundOutput = {
  play() {},
  stop() {},
  setVolume() {},
  setFrequency() {},
  setLoop() {},
};

export interface SoundClock {
  /** current tick of the game clock */
  ticks(): number;
  /** ticks per second */
  frequency: number;
}

interface Voice {
  playing: boolean;
  loop: boolean;
  startTick: number;
  /** play cursor (bytes) at `startTick` */
  startPos: number;
  frequency: number;
  volume: number;
}

/** CDieselSoundWave: one loaded sound and its voices. */
export class SoundWave {
  readonly index: number;
  /** size of the decoded sound in bytes (16-bit mono: 2 bytes per sample) */
  size = 0;
  baseFrequency = 22050;
  private voices: Voice[] = [];
  private clock: SoundClock;
  private out: () => SoundOutput;

  constructor(index: number, clock: SoundClock, out: () => SoundOutput) {
    this.index = index;
    this.clock = clock;
    this.out = out;
  }

  /** Load: `extraVoices` duplicates on top of the first voice. */
  load(pcm: Pcm, extraVoices: number): void {
    this.size = pcm.samples.length * 2;
    this.baseFrequency = pcm.sampleRate;
    this.voices = [];
    for (let i = 0; i <= extraVoices; i++) {
      this.voices.push({ playing: false, loop: false, startTick: 0, startPos: 0, frequency: pcm.sampleRate, volume: 0 });
    }
  }

  /** ReleaseVoices */
  releaseVoices(): void {
    for (let i = 0; i < this.voices.length; i++) if (this.voices[i].playing) this.out().stop(this.index, i);
    this.voices = [];
    this.size = 0;
  }

  get voiceCount(): number {
    return this.voices.length;
  }

  private pos(v: Voice): number {
    if (!v.playing) return v.startPos;
    const bytes = v.startPos + Math.floor(((this.clock.ticks() - v.startTick) * v.frequency * 2) / this.clock.frequency);
    return v.loop ? bytes % this.size : bytes;
  }

  /** A voice that ran past its end has stopped by itself, its cursor back at 0. */
  private settle(v: Voice): void {
    if (v.playing && !v.loop && this.pos(v) >= this.size) {
      v.playing = false;
      v.startPos = 0;
    }
  }

  private voicePlay(i: number, loop: boolean): number {
    const v = this.voices[i];
    this.settle(v);
    if (!v.playing) {
      v.playing = true;
      v.startTick = this.clock.ticks();
      v.loop = loop;
      this.out().play(this.index, i, loop, v.startPos, v.volume, v.frequency);
    } else if (v.loop !== loop) {
      // DirectSound: Play on a playing buffer only updates the looping flag
      v.startPos = this.pos(v);
      v.startTick = this.clock.ticks();
      v.loop = loop;
      this.out().setLoop(this.index, i, loop);
    }
    return 1;
  }

  private voiceStop(i: number): void {
    const v = this.voices[i];
    this.settle(v);
    if (v.playing) {
      v.startPos = this.pos(v) % this.size;
      v.playing = false;
      this.out().stop(this.index, i);
    }
  }

  /** slot 1 `Play(loop, index, flags)`: starts the voice unless it is already playing. */
  play(loop: number, index: number, _flags = 0): number {
    if (index >= this.voices.length) return 2;
    return this.voicePlay(index, loop !== 0);
  }

  /** slot 2: stop and rewind. */
  stop(index: number): number {
    if (index >= this.voices.length) return 2;
    this.voiceStop(index);
    return this.setPosition(0, index);
  }

  /** slot 3: stop, position kept. */
  pause(index: number): number {
    if (index >= this.voices.length) return 2;
    this.voiceStop(index);
    return 1;
  }

  /** slot 4 */
  isPlaying(index: number): number {
    if (index >= this.voices.length) return 0;
    const v = this.voices[index];
    this.settle(v);
    return v.playing ? 1 : 0;
  }

  /** Whether a playing voice loops (for a host that has to start its sound again, e.g. after a pause). */
  isLooping(index: number): boolean {
    return index < this.voices.length && this.voices[index].playing && this.voices[index].loop;
  }

  /** slot 5 */
  setPosition(bytes: number, index: number): number {
    if (index >= this.voices.length) return 2;
    const v = this.voices[index];
    this.settle(v);
    v.startPos = bytes;
    v.startTick = this.clock.ticks();
    if (v.playing) this.out().play(this.index, index, v.loop, bytes, v.volume, v.frequency);
    return 1;
  }

  /** slot 6: play cursor in bytes. */
  getPosition(index: number): number {
    if (index >= this.voices.length) return 3;
    const v = this.voices[index];
    this.settle(v);
    return this.pos(v) % this.size;
  }

  /** slot 9 `Replay(loop, index, flags)`: cut the voice and start it again from the beginning. */
  replay(loop: number, index: number, _flags = 0): number {
    if (index >= this.voices.length) return 2;
    this.stop(index);
    return this.voicePlay(index, loop !== 0);
  }

  /** slot 11 */
  getSize(): number {
    return this.size;
  }

  /** slot 14: hundredths of a decibel, clamped to [-10000, 0]. */
  setVolume(volume: number, index: number): number {
    if (index >= this.voices.length) return 2;
    const v = this.voices[index];
    v.volume = Math.max(-10000, Math.min(0, volume | 0));
    this.out().setVolume(this.index, index, v.volume);
    return 1;
  }

  /** slot 15: hertz, clamped to [100, 100000]. */
  setFrequency(hz: number, index: number): number {
    if (index >= this.voices.length) return 2;
    const v = this.voices[index];
    this.settle(v);
    v.startPos = this.pos(v);
    v.startTick = this.clock.ticks();
    v.frequency = Math.max(100, Math.min(100000, hz >>> 0));
    this.out().setFrequency(this.index, index, v.frequency);
    return 1;
  }

  /** slot 17 */
  getVolume(index: number): number {
    return index < this.voices.length ? this.voices[index].volume : 0;
  }

  /** slot 18 */
  getFrequency(index: number): number {
    return index < this.voices.length ? this.voices[index].frequency : 0;
  }
}
