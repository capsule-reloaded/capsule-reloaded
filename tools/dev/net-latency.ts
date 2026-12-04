// How network matches of the real game feel on slow links: machines of the real game connected through the
// in-memory network of the tests (tests/net-harness.ts), each run by its own NetMatch, with latency, jitter and loss,
// played by pads that press as people do (taps, some held keys, drops). Per run it prints what a player would
// notice:
//   stalls      frames the game waited for the others (count, and time)
//   rollbacks   corrections (count per machine and minute, deepest in frames)
//   remote      frames of another player's field shown other than it really was, the largest error of its falling
//               capsule (pixels), and jumps (shown moves of that capsule that differ from its real move by > 4 px)
//   local       frames of this machine's own field shown other than it really was (capsule, cells, next capsule)
//   sound       sounds heard cut after a correction (SoundFollower: started late from their middle, or stopped),
//               per machine and minute; and sounds started whole, a little late
//   slowdowns   frames given back by the time sync, per machine and minute
//   desyncs     and whether every machine computed the same game (checksums of every confirmed frame)
//
//   node tools/dev/net-latency.ts [frames] [latencies...]       e.g. node tools/dev/net-latency.ts 2400 150 300
//   env NETLAT_MACHINES=2,3  NETLAT_JITTER=0.8  NETLAT_LOSS=0.02  NETLAT_PADS=human|bots

import { CapsuleApp } from '../../src/game/app.ts';
import { RELOADED } from '../../src/game/fixes.ts';
import { PAD, type Snapshot } from '../../src/game/modern.ts';
import type { Playground } from '../../src/game/play/playground.ts';
import { STEP_MS, type NetGame, type NetStart } from '../../src/net/netMatch.ts';
import type { Predict } from '../../src/net/rollback.ts';
import { connect, confirmedEverywhere, firstDifference, Hub, lcg, run, type Machine } from '../../tests/net-harness.ts';
import { loadAssets, RecordingHost } from '../lib/node-host.ts';
import { Bots } from './modern-kit.ts';
import { fieldsOf, type FieldView } from '../../src/game/netView.ts';

/** What a field shows: its falling capsule and its cells. */
interface FieldKey {
  x: number;
  y: number;
  o: number;
  colours: number;
  cells: number;
  next: number;
}


export function keyOf(f: Playground): FieldKey {
  let h = 0x811c9dc5;
  for (let i = 0; i < f.grid.length; i++) {
    const c = f.grid[i] as { id?: number } | null;
    h = Math.imul(h ^ (c === null ? 0 : (c.id ?? 1) + 7), 16777619);
  }
  const c = f.capsule;
  return { x: c.visible ? c.x : -999, y: c.visible ? c.y : -999, o: c.o, colours: c.colorMain * 7 + c.colorPartner, cells: h >>> 0, next: f.nextColorA * 7 + f.nextColorB };
}

function same(a: FieldKey, b: FieldKey): boolean {
  return a.x === b.x && a.y === b.y && a.o === b.o && a.colours === b.colours && a.cells === b.cells && a.next === b.next;
}

/** Pads as people press them: taps of a few frames with pauses between, now and then a held slide or a drop. */
/**
 * `lookFirst`: nobody presses CONFIRM in the first 100 to 190 frames (each player looks at the field first; GET READY
 * of a new match then closes after its bugs have appeared, which is when a late press would move the start).
 */
export function humanPads(slots: number, seed: number, lookFirst = false): (slot: number, tick: number) => number {
  const cache: number[][] = Array.from({ length: slots }, () => []);
  const rnds = Array.from({ length: slots }, (_, s) => lcg(seed * 977 + s * 131 + 1));
  const state = Array.from({ length: slots }, () => ({ left: 0, bits: 0, gap: 20 }));
  const confirmRnd = Array.from({ length: slots }, (_, s) => lcg(seed * 31 + s * 7 + 99));
  const confirmAt: number[][] = Array.from({ length: slots }, () => []);
  const look = confirmRnd.map((r) => 100 + Math.floor(r() * 90));
  const int = (r: () => number, a: number, b: number) => a + Math.floor(r() * (b - a + 1));
  const next = (s: number, t: number): number => {
    const r = rnds[s];
    const st = state[s];
    let b = 0;
    if (st.left > 0) {
      st.left--;
      b = st.bits;
      if (st.left === 0) st.gap = int(r, 3, 24);
    } else if (st.gap > 0) st.gap--;
    else {
      const k = r();
      if (k < 0.4) [st.bits, st.left] = [r() < 0.5 ? PAD.LEFT : PAD.RIGHT, int(r, 3, 7)];
      else if (k < 0.5) [st.bits, st.left] = [r() < 0.5 ? PAD.LEFT : PAD.RIGHT, int(r, 15, 40)];
      else if (k < 0.75) [st.bits, st.left] = [r() < 0.6 ? PAD.CW : PAD.CCW, int(r, 3, 6)];
      else [st.bits, st.left] = [PAD.DOWN, int(r, 8, 50)];
      b = st.bits;
    }
    // the round panels and GET READY close with a press of CONFIRM now and then: once every 1.5 s, each player at a
    // moment of their own (some faster, some slower)
    const k = Math.floor(t / 90);
    while (confirmAt[s].length <= k) confirmAt[s].push(5 + Math.floor(confirmRnd[s]() * 70));
    const at = confirmAt[s][k];
    if (t % 90 >= at && t % 90 < at + 3 && !(lookFirst && t < look[s])) b |= PAD.CONFIRM;
    return b;
  };
  return (slot, tick) => {
    const c = cache[slot];
    while (c.length <= tick) c.push(next(slot, c.length));
    return c[tick];
  };
}

export function botPads(slots: number, seed: number): (slot: number, tick: number) => number {
  const bots = Array.from({ length: slots }, (_, s) => new Bots(1, seed + s * 101, { confirmEvery: 45, dropChance: 2 }));
  const cache: number[][] = Array.from({ length: slots }, () => []);
  return (slot, tick) => {
    const c = cache[slot];
    while (c.length <= tick) c.push(bots[slot].next(c.length)[0]);
    return c[tick] & ~PAD.BACK;
  };
}

export interface Peer {
  app: CapsuleApp;
  host: RecordingHost;
  /** sound calls made by the follower after a correction: starts (late) and stops (cut) */
  /** sounds started late from their middle (heard cut at the start), and started late from the start */
  lateStarts: number;
  lateWhole: number;
  cuts: number;
  onMenu: (r: unknown) => void;
}

export function peer(start: NetStart, i: number): Peer {
  const host = new RecordingHost(1000 + i * 77);
  const p: Peer = { app: null as unknown as CapsuleApp, host, lateStarts: 0, lateWhole: 0, cuts: 0, onMenu: () => {} };
  let asked = 0;
  const app = new CapsuleApp(loadAssets(), host, { fixes: RELOADED, modern: { menuRequested: (r) => (asked++, p.onMenu(r)) } });
  host.app = app;
  let following = false;
  /** voices stopped by the follower in this call (a stop followed by a start of the same voice is a restart) */
  const stopped = new Set<string>();
  const play = host.sound.play;
  const stop = host.sound.stop;
  host.sound.play = (...a) => {
    if (following) {
      stopped.delete(`${a[0]}:${a[1]}`);
      if (a[3] > 0) p.lateStarts++;
      else p.lateWhole++;
      if (process.env.NETLAT_SOUNDS) console.log(`late start: wave ${a[0]} from byte ${a[3]} of ${app.sound[a[0]].size}`);
    }
    play(...a);
  };
  host.sound.stop = (...a) => {
    if (following) stopped.add(`${a[0]}:${a[1]}`);
    stop(...a);
  };
  const sync = app.syncSound.bind(app);
  app.syncSound = () => {
    following = true;
    try {
      sync();
    } finally {
      following = false;
      p.cuts += stopped.size;
      if (process.env.NETLAT_SOUNDS) for (const k of stopped) console.log(`cut: ${k}`);
      stopped.clear();
    }
  };
  app.skipIntro();
  const none = new Uint8Array(4);
  for (let k = 0; k < 1000 && asked === 0; k++) app.stepPads(none);
  app.startMatch(start.setup);
  p.app = app;
  return p;
}

export interface Measure {
  label: string;
  frames: number;
  machines: number;
  stalls: number;
  stallMs: number;
  rollbacksPerMin: number;
  maxRollback: number;
  remoteWrong: number;
  remoteShown: number;
  remoteMaxErr: number;
  remoteJumpsPerMin: number;
  remoteFreezes: number;
  localWrong: number;
  localShown: number;
  localNextWrong: number;
  localEvents: number;
  /** of those: frames and corrections in the 2 s after GET READY closed (the start of a round) */
  startWrong: number;
  startEvents: number;
  /** rounds started (GET READY closed), per machine */
  starts: number;
  soundPerMin: number;
  lateStartsPerMin: number;
  gaveBackPerMin: number;
  viewDelay: number;
  viewHolds: number;
  /** machines whose view of the other fields was given up (it disagreed with the game) */
  viewsLost: number;
  desyncs: number;
  inSync: boolean;
  msPerFrame: number;
}

export function measure(machines: number, latency: number, opts: { frames: number; jitter: number; loss: number; pads: 'human' | 'bots'; seed?: number; predict?: Predict; noView?: boolean; readyDelay?: number; lookFirst?: boolean; settleDelay?: number }): Measure {
  const lat = latency * (1 - opts.jitter / 2);
  const jit = latency * opts.jitter;
  const hub = new Hub({ latency: lat, jitter: jit, loss: opts.loss }, 4321 + (opts.seed ?? 0));
  const peers: Peer[] = [];
  const levels = Array.from({ length: machines }, (_, i) => 6 + 2 * i);
  const { machines: ms } = connect<Snapshot>(
    hub,
    Array(machines).fill(1),
    (st, i) => {
      const p = peer(st, i);
      peers.push(p);
      return p.app as NetGame<Snapshot>;
    },
    () => ({
      ...(opts.predict ? { predict: opts.predict } : {}),
      ...(opts.noView ? { view: false as const } : {}),
    }),
    levels,
    undefined,
    opts.readyDelay,
    opts.settleDelay !== undefined ? { settleDelay: opts.settleDelay } : {},
  );
  ms.forEach((m, i) => (peers[i].onMenu = (r) => m.match.menuRequested(r)));
  const pads = opts.pads === 'human' ? humanPads(machines, 5 + (opts.seed ?? 0), opts.lookFirst) : botPads(machines, 17 + (opts.seed ?? 0));
  // per machine: truth by tick (the last frame played for that tick), and what was shown
  const truth = ms.map(() => new Map<number, FieldKey[]>());
  /** GET READY was up after that tick (as finally played) */
  const readyAt = ms.map(() => new Map<number, boolean>());
  /** a frame within 2 s after GET READY closed (as finally played): the start of a round */
  const atStart = (i: number, t: number) => {
    for (let k = t; k >= 1 && k > t - 120; k--) if (readyAt[i].get(k - 1) && !readyAt[i].get(k)) return true;
    return false;
  };
  type Shown = { tick: number; keys: FieldKey[]; remote?: { tick: number; keys: FieldKey[] } };
  const shown = ms.map(() => [] as Shown[]);
  const live = ms.map(() => null as { tick: number; keys: FieldKey[] } | null);
  ms.forEach((m, i) => {
    const app = peers[i].app;
    const was = m.match.onFrame!;
    m.match.onFrame = (tick, replay) => {
      was(tick, replay);
      const keys = fieldsOf(app).map(keyOf);
      truth[i].set(tick, keys);
      readyAt[i].set(tick, !!(app.state as { dlgReady?: unknown } | null)?.dlgReady);
      if (!replay) live[i] = { tick, keys };
    };
    const update = m.match.update.bind(m.match);
    m.match.update = (dt, pad) => {
      live[i] = null;
      const n = update(dt, pad);
      const v = live[i] as { tick: number; keys: FieldKey[] } | null;
      if (v) {
        // the other players' fields from the match's view of them, when it has one
        const view = m.match.view as FieldView | null;
        if (view && view.tick > 0) shown[i].push({ tick: v.tick, keys: v.keys, remote: { tick: view.tick - 1, keys: fieldsOf(view.app).map(keyOf) } });
        else shown[i].push(v);
      }
      return n;
    };
  });
  const t0 = performance.now();
  run(hub, ms, { frames: opts.frames, pad: pads, lateStart: (i) => i * 40, displayJitter: 4 });
  const elapsed = performance.now() - t0;
  // (a match that ended, won by somebody: up to its last frame played)
  const upTo = Math.min(confirmedEverywhere(ms), opts.frames - 1, ...ms.map((m) => (m.match.ended ? m.match.tick - 1 : Infinity)));
  const d = firstDifference(ms, upTo);
  if (process.env.NETLAT_DEBUG) console.log(`first difference ${d.tick}, compared ${d.compared}, up to ${upTo}, ended ${ms.map((m) => `${m.match.ended}@${m.match.tick}`).join(' ')}`);
  const minutes = opts.frames / 3600;
  const out: Measure = {
    label: `${machines} machines, ${latency} ms`,
    frames: opts.frames,
    machines,
    stalls: 0,
    stallMs: 0,
    rollbacksPerMin: 0,
    maxRollback: 0,
    remoteWrong: 0,
    remoteShown: 0,
    remoteMaxErr: 0,
    remoteJumpsPerMin: 0,
    remoteFreezes: 0,
    localWrong: 0,
    localShown: 0,
    localNextWrong: 0,
    localEvents: 0,
    startWrong: 0,
    startEvents: 0,
    starts: 0,
    soundPerMin: 0,
    lateStartsPerMin: 0,
    gaveBackPerMin: 0,
    viewDelay: 0,
    viewHolds: 0,
    viewsLost: 0,
    desyncs: 0,
    inSync: d.tick === -1 && d.compared === upTo + 1,
    msPerFrame: elapsed / (opts.frames * machines),
  };
  let jumps = 0;
  ms.forEach((m, i) => {
    const st = m.match.stats();
    out.stalls += st.stalls;
    out.rollbacksPerMin += st.rollbacks / minutes / machines;
    out.maxRollback = Math.max(out.maxRollback, st.maxRollback);
    out.desyncs += st.desyncs;
    out.soundPerMin += (peers[i].lateStarts + peers[i].cuts) / minutes / machines;
    out.lateStartsPerMin += peers[i].lateWhole / minutes / machines;
    out.gaveBackPerMin += st.gaveBack / minutes / machines;
    out.viewDelay = Math.max(out.viewDelay, st.viewTick >= 0 ? st.tick - st.viewTick : 0);
    out.viewHolds += st.viewHolds / machines;
    for (let t = 1; t <= upTo; t++) if (readyAt[i].get(t - 1) && !readyAt[i].get(t)) out.starts += 1 / machines;
    if (machines > 1 && !opts.noView && m.match.ended === null && m.match.view === null) out.viewsLost++;
    const list = shown[i];
    let prev: Shown | null = null;
    let localRight = true;
    for (const e of list) {
      if (e.tick > upTo) break;
      const real = truth[i].get(e.tick);
      if (!real) continue;
      for (let f = 0; f < e.keys.length; f++) {
        const local = f === i;
        const sk = !local && e.remote ? e.remote.keys[f] : e.keys[f];
        const stick = !local && e.remote ? e.remote.tick : e.tick;
        const rk = truth[i].get(stick)?.[f];
        if (!sk || !rk) continue;
        if (local) {
          out.localShown++;
          if (!same(sk, rk)) {
            out.localWrong++;
            if (atStart(i, e.tick)) out.startWrong++;
            if (localRight) {
              out.localEvents++;
              if (atStart(i, e.tick)) out.startEvents++;
              if (process.env.NETLAT_LOCAL) console.log(`local field ${f} of machine ${i} at frame ${e.tick}: shown ${JSON.stringify(sk)}, really ${JSON.stringify(rk)}`);
            }
            localRight = false;
          } else localRight = true;
          if (sk.next !== rk.next) out.localNextWrong++;
          continue;
        }
        out.remoteShown++;
        if (!same(sk, rk)) out.remoteWrong++;
        if (sk.x > -999 && rk.x > -999 && sk.colours === rk.colours) out.remoteMaxErr = Math.max(out.remoteMaxErr, Math.abs(sk.x - rk.x), Math.abs(sk.y - rk.y));
        if (prev) {
          const pk = !local && prev.remote ? prev.remote.keys[f] : prev.keys[f];
          const ptick = !local && prev.remote ? prev.remote.tick : prev.tick;
          const pr = truth[i].get(ptick)?.[f];
          if (pk && pr && pk.x > -999 && sk.x > -999 && pr.x > -999 && rk.x > -999) {
            const dx = sk.x - pk.x - (rk.x - pr.x);
            const dy = sk.y - pk.y - (rk.y - pr.y);
            if (Math.abs(dx) > 4 || Math.abs(dy) > 4) jumps++;
          }
          if (ptick === stick) out.remoteFreezes++;
        }
      }
      prev = e;
    }
  });
  out.stallMs = Math.round((out.stalls * STEP_MS) / machines);
  out.stalls = Math.round(out.stalls / machines);
  out.remoteJumpsPerMin = jumps / minutes / machines;
  return out;
}

/**
 * The start of a match, many times: `runs` matches of `frames` frames (GET READY, then play), other seeds each
 * time. Corrections of each machine's own field in the 2 s after GET READY closed, and the frames shown wrong.
 */
export function measureStarts(machines: number, latency: number, readyDelay: number | undefined, runs = 20, frames = 330): { starts: number; corrections: number; frames: number } {
  const out = { starts: 0, corrections: 0, frames: 0 };
  for (let k = 0; k < runs; k++) {
    const r = measure(machines, latency, { frames, jitter: 0.8, loss: 0.02, pads: 'human', seed: 1000 + k, readyDelay, lookFirst: true });
    out.starts += r.starts;
    out.corrections += r.startEvents;
    out.frames += r.startWrong;
  }
  return out;
}

function pct(a: number, b: number): string {
  return b ? `${((100 * a) / b).toFixed(1)} %` : '-';
}

export function row(r: Measure): string {
  return [
    r.label.padEnd(22),
    `stalls ${r.stalls} (${r.stallMs} ms)`.padEnd(20),
    `rb/min ${r.rollbacksPerMin.toFixed(0)} deepest ${r.maxRollback}`.padEnd(24),
    `remote wrong ${pct(r.remoteWrong, r.remoteShown)} maxErr ${r.remoteMaxErr.toFixed(0)}px jumps/min ${r.remoteJumpsPerMin.toFixed(1)} frozen ${pct(r.remoteFreezes, r.remoteShown)}`.padEnd(70),
    `local wrong ${pct(r.localWrong, r.localShown)} (next ${pct(r.localNextWrong, r.localShown)}) ${((r.localEvents / r.frames) * 3600 / r.machines).toFixed(1)}/min`.padEnd(40),
    `start: ${r.startEvents} corrections ${r.startWrong} frames, ${r.starts} starts`.padEnd(36),
    `sound/min ${r.soundPerMin.toFixed(1)} (+ whole late ${r.lateStartsPerMin.toFixed(1)})`.padEnd(26),
    `view delay ${r.viewDelay} holds ${r.viewHolds.toFixed(0)}`.padEnd(24),
    `slowdowns/min ${r.gaveBackPerMin.toFixed(1)}`.padEnd(20),
    `desyncs ${r.desyncs} ${r.inSync ? 'same' : 'DIFFERENT'}`,
    `${r.msPerFrame.toFixed(2)} ms/frame`,
  ].join(' | ');
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/').replace(/^\//, '')}` || process.argv[1]?.endsWith('net-latency.ts')) {
  const args = process.argv.slice(2).map(Number);
  const frames = args[0] || 2400;
  const lats = args.slice(1).length ? args.slice(1) : [50, 150, 300, 600];
  const machinesList = (process.env.NETLAT_MACHINES ?? '2,3,4').split(',').map(Number);
  const jitter = Number(process.env.NETLAT_JITTER ?? 0.8);
  const loss = Number(process.env.NETLAT_LOSS ?? 0.02);
  const pads = (process.env.NETLAT_PADS ?? 'human') as 'human' | 'bots';
  console.log(`${frames} frames, jitter ${jitter * 100} % of the latency (one way ${100 - jitter * 50} % to ${100 + jitter * 50} %), loss ${loss * 100} %, pads ${pads}`);
  const predicts: Record<string, Predict> = {
    taps: (last) => last & (PAD.LEFT | PAD.RIGHT | PAD.DOWN),
    zero: () => 0,
  };
  const predict = predicts[process.env.NETLAT_PREDICT ?? ''];
  const noView = process.env.NETLAT_VIEW === '0';
  const readyDelay = process.env.NETLAT_READY !== undefined ? Number(process.env.NETLAT_READY) : undefined;
  const settleDelay = process.env.NETLAT_SETTLE !== undefined ? Number(process.env.NETLAT_SETTLE) : undefined;
  if (process.env.NETLAT_STARTS) {
    // node tools/dev/net-latency.ts 330 150 300 600 with NETLAT_STARTS=20 (runs) and NETLAT_READY (frames; -1: as the original)
    for (const n of machinesList) {
      for (const l of lats) {
        const r = measureStarts(n, l, readyDelay, Number(process.env.NETLAT_STARTS), frames);
        console.log(`${n} machines, ${l} ms, GET READY ${readyDelay ?? 'default'}: ${r.starts.toFixed(0)} starts, ${r.corrections} corrections of the own field, ${r.frames} frames shown wrong`);
      }
    }
  } else for (const n of machinesList) for (const l of lats) console.log(row(measure(n, l, { frames, jitter, loss, pads, predict, noView, readyDelay, settleDelay })));
}
