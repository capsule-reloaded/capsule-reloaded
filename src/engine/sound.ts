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

/**
 * Whose sound starts now: the player (left to right) whose field is playing its frame, -1 for the rest (music,
 * panels). The game sets it around each field's frame (Playground.update); a voice keeps it as `owner` from its
 * start. Only what is heard uses it (network games: the other players' sounds come from the view of their fields,
 * src/game/netView.ts); the game's rules never read it.
 */
export const soundOwner = { field: -1 };

/** A voice of the model (SoundWave.voiceState). */
export interface Voice {
  /** `soundOwner.field` when it last started */
  owner: number;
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
      this.voices.push({ owner: -1, playing: false, loop: false, startTick: 0, startPos: 0, frequency: pcm.sampleRate, volume: 0 });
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
      v.owner = soundOwner.field;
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

  /**
   * The model of voice `index` as it stands, without settling it (a voice that ran past its end still says
   * `playing` until the next call that asks); null when there is no such voice. For checksums and for
   * `SoundFollower`; never changed by the caller.
   */
  voiceState(index: number): Readonly<Voice> | null {
    return index < this.voices.length ? this.voices[index] : null;
  }

  /**
   * Where the play cursor of voice `index` is now (bytes) if it plays, -1 if it does not (also when it has run past
   * its end). Reads the model without settling it: the game settles a voice only when it asks, and settling it at
   * another moment would change what the game does later.
   */
  playingAt(index: number): number {
    if (index >= this.voices.length) return -1;
    const v = this.voices[index];
    if (!v.playing) return -1;
    const p = this.pos(v);
    if (!v.loop && p >= this.size) return -1;
    return p % Math.max(1, this.size);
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

/**
 * How `SoundFollower.follow` treats sounds that are not music while a network match runs (src/net/netMatch.ts sets
 * `gentle`). There a correction comes from another player's pad that arrived late: the sound it makes was not
 * started when it should have been, and a sound predicted for that player may not have happened. Started where
 * the model is, the sound would be heard cut at its start; stopped, cut at its end. Gently: a sound the model
 * started up to `wholeMs` ago is started whole, a little late, and an older one not at all; a sound the output
 * plays and the model does not plays on to its end; two starts of the same sound up to `sameMs` apart count as
 * one. Music (looping voices) always follows the model exactly. What the game computes is not changed.
 */
export const followRules = {
  gentle: false,
  wholeMs: 250,
  sameMs: 120,
  /**
   * With `gentle`: the players whose sounds are not heard from here (the other machines' players, whose sounds
   * the view of their fields plays when it shows what made them, src/game/netView.ts); null: everybody's.
   */
  quiet: null as ((owner: number) => boolean) | null,
};

/** The owner's sounds are not heard from the follower (`followRules.quiet`). */
function isQuiet(owner: number): boolean {
  return followRules.gentle && owner >= 0 && followRules.quiet !== null && followRules.quiet(owner);
}

/**
 * A SoundOutput between the model and the host's output that remembers what each voice was last told (modern
 * pages only, src/game/modern.ts). While the game is re-simulated with the sound muted (network rollback), the
 * model runs on and the output hears nothing; `follow` then makes the output match the model: voices the model
 * plays and the output does not are started where the model is, voices the output plays and the model does not
 * are stopped, a voice started again in between is started again.
 */
/** What a voice of the output was told (`quiet`: it plays in the model, unheard: `followRules.quiet`). */
interface Told {
  playing: boolean;
  loop: boolean;
  tick: number;
  from: number;
  frequency: number;
  volume: number;
  quiet: boolean;
}

export class SoundFollower implements SoundOutput {
  private readonly target: () => SoundOutput;
  private readonly clock: SoundClock;
  /** per wave, per voice: what the output was told */
  private told: (Told | undefined)[][] = [];

  constructor(target: () => SoundOutput, clock: SoundClock) {
    this.target = target;
    this.clock = clock;
  }

  private voice(wave: number, voice: number) {
    const w = (this.told[wave] ??= []);
    return (w[voice] ??= { playing: false, loop: false, tick: 0, from: 0, frequency: 22050, volume: 0, quiet: false });
  }

  play(wave: number, voice: number, loop: boolean, fromByte: number, volume: number, frequency: number): void {
    // (a sound of another machine's player: the view of their field plays it, src/game/netView.ts)
    const quiet = !loop && isQuiet(soundOwner.field);
    Object.assign(this.voice(wave, voice), { playing: true, loop, tick: this.clock.ticks(), from: fromByte, frequency, volume, quiet });
    if (!quiet) this.target().play(wave, voice, loop, fromByte, volume, frequency);
  }

  stop(wave: number, voice: number): void {
    const t = this.voice(wave, voice);
    t.playing = false;
    if (t.quiet) t.quiet = false;
    else this.target().stop(wave, voice);
  }

  setVolume(wave: number, voice: number, volume: number): void {
    const t = this.voice(wave, voice);
    t.volume = volume;
    if (!t.quiet) this.target().setVolume(wave, voice, volume);
  }

  setFrequency(wave: number, voice: number, frequency: number): void {
    const t = this.voice(wave, voice);
    if (t.playing) {
      t.from += Math.floor(((this.clock.ticks() - t.tick) * t.frequency * 2) / this.clock.frequency);
      t.tick = this.clock.ticks();
    }
    t.frequency = frequency;
    if (!t.quiet) this.target().setFrequency(wave, voice, frequency);
  }

  setLoop(wave: number, voice: number, loop: boolean): void {
    const t = this.voice(wave, voice);
    if (t.playing) {
      t.from += Math.floor(((this.clock.ticks() - t.tick) * t.frequency * 2) / this.clock.frequency);
      t.tick = this.clock.ticks();
    }
    t.loop = loop;
    if (!t.quiet) this.target().setLoop(wave, voice, loop);
  }

  /**
   * Make the output follow the model of `waves`: after a muted re-simulation, or after a snapshot was loaded.
   * `slack`: bytes of play cursor two starts of the same sound may differ by and still count as one.
   */
  follow(waves: readonly SoundWave[], slack = 2048): void {
    const out = this.target();
    for (const w of waves) {
      for (let i = 0; i < w.voiceCount; i++) {
        const t = this.voice(w.index, i);
        const at = w.playingAt(i);
        const m = w.voiceState(i)!;
        let toldAt = -1;
        if (t.playing) {
          const bytes = t.from + Math.floor(((this.clock.ticks() - t.tick) * t.frequency * 2) / this.clock.frequency);
          if (t.loop) toldAt = w.size > 0 ? bytes % w.size : 0;
          else if (bytes < w.size) toldAt = bytes;
          else t.playing = false; // it has ended by itself
        }
        if (!m.loop && isQuiet(m.owner)) {
          // another machine's player's sound: unheard from here (a sound heard on this voice plays to its end)
          Object.assign(t, { playing: at >= 0, quiet: true, loop: false, from: Math.max(0, at), tick: this.clock.ticks(), frequency: m.frequency, volume: m.volume });
          continue;
        }
        if (t.quiet) {
          // the voice was another player's sound, unheard: the output plays nothing there
          t.quiet = false;
          t.playing = false;
          toldAt = -1;
        }
        if (followRules.gentle && !m.loop && !t.loop) this.gently(w, i, t, at, toldAt, m, slack);
        else if (at < 0) {
          if (t.playing) this.stop(w.index, i);
        } else if (!t.playing || t.loop !== m.loop || Math.abs(toldAt - at) > slack) {
          if (t.playing) this.stop(w.index, i);
          this.play(w.index, i, m.loop, at, m.volume, m.frequency);
        }
        if (t.volume !== m.volume) this.setVolume(w.index, i, m.volume);
        if (t.frequency !== m.frequency) this.setFrequency(w.index, i, m.frequency);
      }
    }
    void out;
  }

  /** `follow` for a sound that is not music, `followRules.gentle`. */
  private gently(
    w: SoundWave,
    i: number,
    t: Told,
    at: number,
    toldAt: number,
    m: { volume: number; frequency: number },
    slack: number,
  ): void {
    if (at < 0) {
      // (the output plays it to its end)
      t.playing = false;
      return;
    }
    const perMs = (m.frequency * 2) / 1000;
    if (t.playing) {
      if (Math.abs(toldAt - at) <= Math.max(slack, followRules.sameMs * perMs) || at > toldAt) {
        // one start of the sound, or the output started it after the model: it plays on (where the model is now)
        t.from = at;
        t.tick = this.clock.ticks();
        return;
      }
    }
    if (at <= followRules.wholeMs * perMs) {
      if (t.playing) this.stop(w.index, i);
      this.play(w.index, i, false, 0, m.volume, m.frequency);
    } else Object.assign(t, { playing: true, loop: false, frequency: m.frequency, volume: m.volume });
    // the output's start counts as the model's (it ends when the model's ends)
    t.from = at;
    t.tick = this.clock.ticks();
  }
}
