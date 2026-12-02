// The game outside a browser: its data from public/data, a host that records what the game asks for, and a
// runner that plays a script (tools/lib/script.ts) frame by frame. Used by tools/dev/replay.ts and the tests.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { CapsuleApp, type AppOptions, type Assets, type Host } from '../../src/game/app.ts';
import type { SoundOutput } from '../../src/engine/sound.ts';
import type { Surface } from '../../src/engine/surface.ts';
import { enterState, type EnterState } from './enter-state.ts';
import { compileScript, type Compiled, type Script } from './script.ts';

export const ROOT = fileURLToPath(new URL('../..', import.meta.url));
export const DATA = join(ROOT, 'public', 'data');

interface Index {
  pictures: Record<string, string>;
  sounds: Record<string, string>;
  files: Record<string, string>;
}

let cached: Assets | null = null;

/** The game's files from public/data (made by tools/extract.py). `extra` adds or replaces files (Settings.dat...). */
export function loadAssets(extra: Record<string, Uint8Array> = {}): Assets {
  if (!cached) {
    const index = JSON.parse(readFileSync(join(DATA, 'index.json'), 'utf8')) as Index;
    const pictures: Assets['pictures'] = {};
    for (const [name, rel] of Object.entries(index.pictures)) {
      const png = PNG.sync.read(readFileSync(join(DATA, rel)));
      pictures[name] = { width: png.width, height: png.height, rgba: new Uint8Array(png.data) };
    }
    const sounds: Assets['sounds'] = {};
    for (const [name, rel] of Object.entries(index.sounds)) sounds[name] = new Uint8Array(readFileSync(join(DATA, rel)));
    const files: Assets['files'] = {};
    for (const [name, rel] of Object.entries(index.files)) files[name] = new Uint8Array(readFileSync(join(DATA, rel)));
    cached = { pictures, sounds, files };
  }
  return { pictures: cached.pictures, sounds: cached.sounds, files: { ...cached.files, ...extra } };
}

/** What the game did to its surroundings during a run. */
export class RecordingHost implements Host {
  seed: number;
  app: CapsuleApp | null = null;
  /** [frame, 'play' | 'stop', size of the sound in bytes, looping] in the reference rig's format */
  sounds: [number, string, number, number][] = [];
  saved: Record<string, Uint8Array> = {};
  quitAt = -1;
  /** how often the game seeded its random numbers: [frame, rand() calls so far] */
  reseeds: [number, number][] = [];
  sound: SoundOutput;

  constructor(seed = 1) {
    this.seed = seed;
    const frame = () => (this.app ? this.app.frameCount : -1);
    const size = (wave: number) => (this.app ? this.app.sound[wave].size : 0);
    this.sound = {
      play: (wave, _voice, loop) => void this.sounds.push([frame(), 'play', size(wave), loop ? 1 : 0]),
      stop: (wave) => void this.sounds.push([frame(), 'stop', size(wave), 0]),
      setVolume: () => {},
      setFrequency: () => {},
      setLoop: () => {},
    };
  }

  tickCount(): number {
    this.reseeds.push([this.app ? this.app.frameCount : -1, this.app ? this.app.rng.calls : 0]);
    return this.seed;
  }

  saveFile(name: string, data: Uint8Array): void {
    this.saved[name] = data.slice();
  }

  quit(): void {
    this.quitAt = this.app ? this.app.frameCount : -1;
  }
}

/** The fingerprint of a frame as the reference rig computes it: MD5 of the pixels as 4 bytes blue, green, red, 0. */
export function frameHash(surface: Surface): string {
  return createHash('md5').update(new Uint8Array(surface.pixels.buffer, surface.pixels.byteOffset, surface.pixels.byteLength)).digest('hex');
}

export function toPng(surface: Surface): Buffer {
  const png = new PNG({ width: surface.width, height: surface.height });
  const p = surface.pixels;
  for (let i = 0, j = 0; i < p.length; i++, j += 4) {
    png.data[j] = (p[i] >>> 16) & 0xff;
    png.data[j + 1] = (p[i] >>> 8) & 0xff;
    png.data[j + 2] = p[i] & 0xff;
    png.data[j + 3] = 255;
  }
  return PNG.sync.write(png);
}

/**
 * `enterGame` of a script (the remake only): skip the menus and start at the frame where the original
 * created the game state (the frame of the first seeding at a level start, `reseeds` in meta.json).
 */
export interface EnterGame {
  frame: number;
  players?: number;
  mode?: number;
  startLevel?: number;
  p1Level?: number;
  p2Level?: number;
  roundsToWin?: number;
  /**
   * For a game that follows an earlier game of the same run (after the level 20 interlude): the score carried
   * over, and how many particles the application's emitter had sent out before (its 500 places are used in
   * turn, and where a burst wraps around decides which of two overlapping particles is drawn on top).
   */
  score?: number;
  particles?: number;
}

export interface Session {
  app: CapsuleApp;
  host: RecordingHost;
  compiled: Compiled;
  /** Run one frame of the script: its key changes and messages, then the game's frame. False after the last. */
  step(): boolean;
  /** index of the frame that step() produced last (-1 before the first) */
  frame: number;
}

/**
 * A game set up as the reference rig sets up the original for `script`: same seed, same first-run or stored
 * settings.
 */
export function startSession(
  script: Script,
  options: AppOptions = {},
  files: Record<string, Uint8Array> = {},
  /** the original's seedings [frame, rand() calls so far] (meta.json), to keep the rand() count comparable after a jump */
  refReseeds: [number, number][] = [],
): Session {
  const extra: Record<string, Uint8Array> = { ...files };
  const settings = script.settings ?? 'fresh';
  if (settings !== 'fresh' && settings !== 'keep' && !extra['Settings.dat']) extra['Settings.dat'] = new Uint8Array(readFileSync(join(ROOT, settings)));
  const host = new RecordingHost(Number(script.seed ?? 1));
  const app = new CapsuleApp(loadAssets(extra), host, options);
  host.app = app;
  const compiled = compileScript(script);
  let first = -1;
  const jump = script.enterGame as EnterGame | undefined;
  if (jump) {
    // Jump straight to the frame in which the original, after its menus, created the game state: what the
    // end of that frame's fade-out does (CCapsuleApp::UpdateFade), with the settings the menus had written.
    app.loadAll();
    const st = app.settings;
    st.players = jump.players ?? 1;
    st.mode = jump.mode ?? 0;
    st.startLevel = jump.startLevel ?? 1;
    st.p1Level = jump.p1Level ?? 1;
    st.p2Level = jump.p2Level ?? 1;
    st.roundsToWin = jump.roundsToWin ?? 3;
    const o = app.options;
    app.ticks = o.startTicks + o.ticksPerFrame * (jump.frame + 1);
    (app as unknown as { lastTicks: number }).lastTicks = app.ticks;
    app.nowMs = Math.round(app.ticks / (o.frequency / 1000));
    app.frameCount = jump.frame;
    app.backBuffer.fill(0, null);
    app.pendingScore = jump.score ?? 0;
    if (jump.particles) app.particles.next = jump.particles % app.particles.capacity;
    const before = host.reseeds.length;
    app.startGame();
    app.startFadeIn(3.0);
    const ref = refReseeds.find((r) => r[0] === jump.frame);
    if (ref && host.reseeds.length > before) app.rng.calls += ref[1] - host.reseeds[before][1];
    // the last statement of that frame: the game's music draw
    if (app.sound[22].isPlaying(0) === 0 && app.rng.int(0, 3500) === 0) app.sound[22].play(0, 0, 0);
    app.frameCount = jump.frame + 1;
    first = jump.frame;
  }
  // `enterState` of a script: start where the original, after a game, created the menu or a scene
  const enter = script.enterState as EnterState | undefined;
  if (enter && !jump) first = enterState(app, host.seed, compiled, enter);
  const session: Session = {
    app,
    host,
    compiled,
    frame: first,
    step() {
      const f = session.frame + 1;
      if (f > compiled.last) return false;
      const cheat = compiled.cheats.get(f);
      if (cheat !== undefined) app.cheatsOn = cheat;
      for (const [code, down] of compiled.keys.get(f) ?? []) app.keyboard.device[code] = down ? 0x80 : 0;
      for (const [kind, code] of compiled.msgs.get(f) ?? []) {
        if (kind === 0) app.onKeyDown(code);
        else app.onChar(code);
      }
      app.frame();
      session.frame = f;
      return true;
    },
  };
  return session;
}
