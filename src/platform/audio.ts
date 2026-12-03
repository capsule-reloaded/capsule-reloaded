// Makes the game's voices audible with Web Audio. The game decides everything (which voice plays, from where,
// looping or not, how loud, at which pitch: src/engine/sound.ts); this only follows. Volumes are DirectSound's
// hundredths of a decibel, as in the original: gain = 10 ^ (volume / 2000).

import type { SoundOutput } from '../engine/sound.ts';
import type { Pcm } from '../engine/wav.ts';

interface Playing {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/** What the game can tell about a voice, to start it again in the right place (after the page was hidden). */
export interface VoiceQuery {
  voiceCount(wave: number): number;
  isPlaying(wave: number, voice: number): boolean;
  isLooping(wave: number, voice: number): boolean;
  position(wave: number, voice: number): number;
  volume(wave: number, voice: number): number;
  frequency(wave: number, voice: number): number;
}

function gainOf(volume: number): number {
  return volume <= -10000 ? 0 : Math.pow(10, volume / 2000);
}

export class WebSound implements SoundOutput {
  ctx: AudioContext | null = null;
  private pcm: (Pcm | null)[] = [];
  private buffers: (AudioBuffer | null)[] = [];
  private playing = new Map<number, Playing>();
  /** nothing sounds while false (page hidden, or sound not allowed yet) */
  private live = false;

  /** The decoded sounds, by wave index. */
  setSounds(pcm: (Pcm | null)[]): void {
    this.pcm = pcm;
    this.buffers = pcm.map(() => null);
  }

  private key(wave: number, voice: number): number {
    return wave * 8 + voice;
  }

  private context(): AudioContext {
    if (!this.ctx) {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctx({ latencyHint: 'interactive' });
    }
    return this.ctx;
  }

  /** Open the audio device ahead of the first key press (it can take a moment). */
  prepare(): void {
    this.context();
  }

  /** A match is coming: sounds still being prepared should be ready now (the Android app's mixer; nothing here). */
  hurry(): void {}

  /** Browsers allow sound only after a key press, click or touch: call this from those. */
  unlock(): void {
    const ctx = this.context();
    if (ctx.state === 'suspended') void ctx.resume();
    this.live = true;
  }

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  private buffer(wave: number): AudioBuffer | null {
    let b = this.buffers[wave];
    if (b) return b;
    const p = this.pcm[wave];
    if (!p || !this.ctx || p.samples.length === 0) return null;
    b = this.ctx.createBuffer(1, p.samples.length, p.sampleRate);
    const ch = b.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = p.samples[i] / 32768;
    this.buffers[wave] = b;
    return b;
  }

  play(wave: number, voice: number, loop: boolean, fromByte: number, volume: number, frequency: number): void {
    this.stop(wave, voice);
    const ctx = this.ctx;
    if (!ctx || !this.live || ctx.state !== 'running') return;
    const buf = this.buffer(wave);
    if (!buf) return;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    src.playbackRate.value = frequency / buf.sampleRate;
    const gain = ctx.createGain();
    gain.gain.value = gainOf(volume);
    src.connect(gain).connect(ctx.destination);
    const k = this.key(wave, voice);
    const entry: Playing = { src, gain };
    src.onended = () => {
      if (this.playing.get(k) === entry) this.playing.delete(k);
    };
    const offset = Math.min(Math.max(0, fromByte / 2 / buf.sampleRate), Math.max(0, buf.duration - 0.001));
    src.start(0, offset);
    this.playing.set(k, entry);
  }

  stop(wave: number, voice: number): void {
    const k = this.key(wave, voice);
    const p = this.playing.get(k);
    if (!p) return;
    this.playing.delete(k);
    p.src.onended = null;
    try {
      p.src.stop();
    } catch {
      /* not started */
    }
    p.src.disconnect();
    p.gain.disconnect();
  }

  setVolume(wave: number, voice: number, volume: number): void {
    const p = this.playing.get(this.key(wave, voice));
    if (p) p.gain.gain.value = gainOf(volume);
  }

  setFrequency(wave: number, voice: number, frequency: number): void {
    const p = this.playing.get(this.key(wave, voice));
    if (p && p.src.buffer) p.src.playbackRate.value = frequency / p.src.buffer.sampleRate;
  }

  setLoop(wave: number, voice: number, loop: boolean): void {
    const p = this.playing.get(this.key(wave, voice));
    if (p) p.src.loop = loop;
  }

  /** Everything quiet (the page is hidden: the game's clock stands still meanwhile). */
  silence(): void {
    this.live = false;
    for (const k of [...this.playing.keys()]) this.stop(k >> 3, k & 7);
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  /** Sound again: start every voice the game considers playing, from where the game has it. */
  resume(q: VoiceQuery): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const go = () => {
      this.live = true;
      for (let w = 0; w < this.pcm.length; w++) {
        for (let v = 0; v < q.voiceCount(w); v++) {
          if (q.isPlaying(w, v)) this.play(w, v, q.isLooping(w, v), q.position(w, v), q.volume(w, v), q.frequency(w, v));
        }
      }
    };
    if (ctx.state === 'running') go();
    else void ctx.resume().then(go, () => {});
  }
}
