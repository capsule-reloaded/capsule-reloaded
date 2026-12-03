// The game's sounds in the Android TV app: the short effects through Android's own mixer (SoundPool, in
// android/app/.../NativeAudio.java), because the WebView's audio output adds a noticeable delay on TVs; the rest
// through Web Audio, as on the website (WebSound, ./audio.ts).
//
// A voice goes to the native mixer only when it can play it exactly as Web Audio would: not the two music
// tracks (long; SoundPool is for short sounds), from the start of the sound (SoundPool cannot start elsewhere),
// at a rate SoundPool plays as asked (0.5 to 2 times the file's own), once the sound is loaded there. Anything
// else, as before, plays with Web Audio. Each voice remembers which side plays it, so that stopping it, its
// volume, its rate and its looping go to the same side. The sounds the native mixer plays are the page's own
// samples (src/engine/wav.ts), written as 16-bit PCM .wav files into the app only (tools/build/pcm-sounds.ts).
//
// Without window.AndroidHost (the website, the tests) the page uses WebSound itself: `pageSound()`.

import { SOUND_FILES } from '../game/app.ts';
import type { Pcm } from '../engine/wav.ts';
import { WebSound, type VoiceQuery } from './audio.ts';

/** where the app keeps the PCM copies of the effects (android/app/build.gradle, tools/build/pcm-sounds.ts) */
export const NATIVE_SOUNDS_DIR = 'native-sounds';
/** sounds that always play with Web Audio: the music (minutes long) */
export const WEB_ONLY_SOUNDS: readonly string[] = ['menumusic.wav', 'gamemusic.wav'];
/** playback rates the native mixer plays as asked (SoundPool clamps anything else) */
export const MIN_RATE = 0.5;
export const MAX_RATE = 2;

/** The native mixer's part of window.AndroidHost (android/app/.../MainActivity.java). */
export interface NativeMixer {
  /** a handle, or 0 when not started (not loaded, a rate out of range, no stream free) */
  playStream(path: string, volume: number, rate: number, loop: boolean): number;
  stopStream(handle: number): void;
  setStreamVolume(handle: number, volume: number): void;
  /** false: a rate out of range, nothing changed */
  setStreamRate(handle: number, rate: number): boolean;
  setStreamLoop(handle: number, loop: boolean): void;
  preloadSounds(json: string): void;
  hurrySounds(): void;
  noteWebSound(reason: string): void;
}

/** The app's mixer when the page runs in the Android TV app (one that knows streams), else null. */
export function nativeMixer(host: unknown): NativeMixer | null {
  const h = host as Partial<NativeMixer> | null | undefined;
  if (!h || typeof h.playStream !== 'function' || typeof h.stopStream !== 'function') return null;
  return h as NativeMixer;
}

/** The page's sound: the native mixer with Web Audio in the Android TV app, Web Audio alone elsewhere. */
export function pageSound(): WebSound {
  const host = typeof window === 'undefined' ? undefined : (window as unknown as { AndroidHost?: unknown }).AndroidHost;
  const mixer = nativeMixer(host);
  return mixer ? new AndroidSound(mixer) : new WebSound();
}

/** DirectSound's hundredths of a decibel as a gain, as WebSound computes it. */
export function gainOf(volume: number): number {
  return volume <= -10000 ? 0 : Math.pow(10, volume / 2000);
}

/** Why a voice plays with Web Audio ('' when the native mixer can play it). */
export type WebReason = '' | 'music' | 'offset' | 'rate' | 'missing';

interface NativeVoice {
  handle: number;
  loop: boolean;
  volume: number;
  frequency: number;
  /** play cursor (bytes) at `since` */
  pos: number;
  /** performance.now() of the last start or rate change */
  since: number;
}

export class AndroidSound extends WebSound {
  readonly mixer: NativeMixer;
  /** voices the native mixer plays, by wave * 8 + voice (as WebSound's keys) */
  private native = new Map<number, NativeVoice>();
  private rates: number[] = [];
  private sizes: number[] = [];
  /** as WebSound's own: false before the first key press and while the page is hidden */
  private nativeLive = false;
  private hurried = false;
  /** voices started by each side, and why the Web Audio ones were (for diagnostics and the tests) */
  readonly stats = { native: 0, web: { music: 0, offset: 0, rate: 0, missing: 0, notLoaded: 0, handedOver: 0 } };

  constructor(mixer: NativeMixer) {
    super();
    this.mixer = mixer;
  }

  /** The asset path of a wave's PCM copy in the app. */
  static pathOf(wave: number): string {
    return `${NATIVE_SOUNDS_DIR}/${SOUND_FILES[wave][0]}`;
  }

  override setSounds(pcm: (Pcm | null)[]): void {
    super.setSounds(pcm);
    this.rates = pcm.map((p) => (p ? p.sampleRate : 0));
    this.sizes = pcm.map((p) => (p ? p.samples.length * 2 : 0));
    // the effects load in the background while the intro shows (one at a time, so that it keeps its frame rate)
    const paths: string[] = [];
    for (let w = 0; w < pcm.length; w++) if (pcm[w] && this.reason(w, 0, this.rates[w]) === '') paths.push(AndroidSound.pathOf(w));
    try {
      this.mixer.preloadSounds(JSON.stringify(paths));
    } catch {
      /* the app went away: Web Audio plays everything */
    }
  }

  private voiceKey(wave: number, voice: number): number {
    return wave * 8 + voice;
  }

  /** Whether the native mixer can play this exactly ('') or why not. */
  reason(wave: number, fromByte: number, frequency: number): WebReason {
    const name = SOUND_FILES[wave]?.[0];
    if (!name || !this.rates[wave]) return 'missing';
    if (WEB_ONLY_SOUNDS.includes(name)) return 'music';
    if (fromByte !== 0) return 'offset';
    const rate = frequency / this.rates[wave];
    if (!(rate >= MIN_RATE && rate <= MAX_RATE)) return 'rate';
    return '';
  }

  /** Which side plays this voice now: 'native', 'web' or null (silent). */
  sideOf(wave: number, voice: number): 'native' | 'web' | null {
    if (this.native.has(this.voiceKey(wave, voice))) return 'native';
    return (this as unknown as { playing: Map<number, unknown> }).playing.has(this.voiceKey(wave, voice)) ? 'web' : null;
  }

  private note(reason: string): void {
    try {
      this.mixer.noteWebSound(reason);
    } catch {
      /* diagnostics only */
    }
  }

  override play(wave: number, voice: number, loop: boolean, fromByte: number, volume: number, frequency: number): void {
    this.stop(wave, voice);
    // the same condition as WebSound's: silent before the first key press, and while the page is hidden
    if (this.nativeLive && this.unlocked) {
      const why = this.reason(wave, fromByte, frequency);
      if (why === '') {
        const rate = frequency / this.rates[wave];
        let handle = 0;
        try {
          handle = this.mixer.playStream(AndroidSound.pathOf(wave), gainOf(volume), rate, loop);
        } catch {
          handle = 0;
        }
        if (handle > 0) {
          this.native.set(this.voiceKey(wave, voice), { handle, loop, volume, frequency, pos: 0, since: performance.now() });
          this.stats.native++;
          return;
        }
        // needed but not loaded yet: load the rest at full speed (the app counts these as fallbacks)
        this.stats.web.notLoaded++;
        this.hurry();
      } else {
        this.stats.web[why]++;
        if (why !== 'missing') this.note(why);
      }
    }
    super.play(wave, voice, loop, fromByte, volume, frequency);
  }

  override stop(wave: number, voice: number): void {
    const k = this.voiceKey(wave, voice);
    const n = this.native.get(k);
    if (n) {
      this.native.delete(k);
      try {
        this.mixer.stopStream(n.handle);
      } catch {
        /* gone with the app */
      }
    }
    super.stop(wave, voice);
  }

  override setVolume(wave: number, voice: number, volume: number): void {
    const n = this.native.get(this.voiceKey(wave, voice));
    if (!n) return super.setVolume(wave, voice, volume);
    n.volume = volume;
    this.mixer.setStreamVolume(n.handle, gainOf(volume));
  }

  /** Where a native voice is now (bytes), from the time it has played at each rate; -1 once a single play ended. */
  private positionOf(wave: number, n: NativeVoice, now: number): number {
    const size = this.sizes[wave];
    let pos = n.pos + Math.floor(((now - n.since) / 1000) * n.frequency) * 2;
    if (n.loop) pos = size > 0 ? pos % size : 0;
    else if (pos >= size) pos = -1;
    return pos;
  }

  override setFrequency(wave: number, voice: number, frequency: number): void {
    const k = this.voiceKey(wave, voice);
    const n = this.native.get(k);
    if (!n) return super.setFrequency(wave, voice, frequency);
    const now = performance.now();
    const pos = this.positionOf(wave, n, now);
    const rate = frequency / this.rates[wave];
    if (rate >= MIN_RATE && rate <= MAX_RATE && this.mixer.setStreamRate(n.handle, rate)) {
      n.pos = Math.max(0, pos);
      n.since = now;
      n.frequency = frequency;
      return;
    }
    // A rate the native mixer would not play as asked (the game never asks for one: android/README.md, Sound):
    // Web Audio takes the voice over where it is.
    this.native.delete(k);
    this.mixer.stopStream(n.handle);
    this.stats.web.handedOver++;
    this.note('handedOver');
    if (pos >= 0) super.play(wave, voice, n.loop, pos, n.volume, frequency);
  }

  override setLoop(wave: number, voice: number, loop: boolean): void {
    const n = this.native.get(this.voiceKey(wave, voice));
    if (!n) return super.setLoop(wave, voice, loop);
    const now = performance.now();
    n.pos = Math.max(0, this.positionOf(wave, n, now));
    n.since = now;
    n.loop = loop;
    this.mixer.setStreamLoop(n.handle, loop);
  }

  /** A match is coming (or a sound was needed before it was loaded): load the rest at full speed. */
  override hurry(): void {
    if (this.hurried) return;
    this.hurried = true;
    try {
      this.mixer.hurrySounds();
    } catch {
      /* the app went away */
    }
  }

  override unlock(): void {
    super.unlock();
    this.nativeLive = true;
    // (no hurry here: the menus keep decoding one sound at a time, which leaves a TV's cores to them; the page
    // hurries when a match starts, and a sound needed before it is loaded hurries too)
  }

  override silence(): void {
    this.nativeLive = false;
    for (const [k, n] of [...this.native]) {
      this.native.delete(k);
      try {
        this.mixer.stopStream(n.handle);
      } catch {
        /* gone with the app */
      }
    }
    super.silence();
  }

  override resume(q: VoiceQuery): void {
    // WebSound starts every voice the game considers playing through this.play: from the start of its sound
    // the native mixer takes it, from anywhere else Web Audio
    this.nativeLive = true;
    super.resume(q);
  }
}
