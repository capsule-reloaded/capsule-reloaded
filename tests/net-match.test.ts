// Network matches (src/net/netMatch.ts) on a stand-in game that has what the real one has for the network:
// pads in, a state to save and restore, a checksum, a pause panel opened by BACK that is part of the game, and
// "Exit to main menu" in it (CONFIRM while paused). Machines connected through an in-memory network with
// latency, jitter and loss (tests/net-harness.ts).

import { describe, it, expect } from 'vitest';
import type { NetGame, StateCodec } from '../src/net/netMatch.ts';
import { connect, confirmedEverywhere, firstDifference, Hub, run, scriptedPads, type Machine } from './net-harness.ts';

const BACK = 128;
const CONFIRM = 64;

class FakeGame implements NetGame<Int32Array> {
  // 0 frame, 1 paused, 2 ended, 3 previous pads (a byte each), 4-7 positions, 8 mix, 9 random
  s = new Int32Array(10);
  muted = false;
  sounds = 0;
  mutedSteps = 0;
  onMenu: (result: unknown) => void = () => {};
  /** a fault on this machine: the state goes wrong at that frame (as a nondeterministic game would) */
  corruptAt = -1;

  constructor(seed: number) {
    this.s[9] = seed | 0;
  }

  stepPads(pads: Uint8Array): void {
    const s = this.s;
    if (this.muted) this.mutedSteps++;
    const prev = s[3];
    let packed = 0;
    for (let p = 0; p < pads.length; p++) packed |= pads[p] << (8 * p);
    const edge = (p: number, bit: number) => (pads[p] & bit) !== 0 && ((prev >>> (8 * p)) & bit) === 0;
    s[3] = packed;
    s[0]++;
    if (s[2]) return;
    for (let p = 0; p < pads.length; p++) if (edge(p, BACK)) s[1] ^= 1;
    if (s[1]) {
      for (let p = 0; p < pads.length; p++) {
        if (edge(p, CONFIRM)) {
          s[2] = 1;
          let best = 0;
          for (let q = 1; q < pads.length; q++) if (s[4 + q] > s[4 + best]) best = q;
          this.onMenu({ winner: best, frame: s[0] });
          return;
        }
      }
      return;
    }
    for (let p = 0; p < pads.length; p++) {
      const v = pads[p];
      s[4 + p] += (v & 1) - ((v >> 1) & 1) + ((v >> 2) & 1) * 3 + ((v >> 3) & 1) * 5;
      if (!this.muted && v & 16) this.sounds++;
    }
    s[9] = (Math.imul(s[9], 1664525) + 1013904223) | 0;
    s[8] = Math.imul(s[8] ^ s[9] ^ s[4] ^ (s[5] << 3) ^ (s[6] << 7) ^ (s[7] << 11), 16777619);
    if (s[0] === this.corruptAt) s[8] ^= 1;
  }

  saveState(): Int32Array {
    return this.s.slice();
  }

  loadState(v: Int32Array): void {
    this.s.set(v);
  }

  checksum(): number {
    let h = 2166136261;
    for (const v of this.s) h = Math.imul(h ^ v, 16777619);
    return h >>> 0;
  }
}

const codec: StateCodec<Int32Array> = {
  encode: (s) => new Uint8Array(s.buffer.slice(s.byteOffset, s.byteOffset + s.byteLength)),
  decode: (b) => new Int32Array(b.slice().buffer),
};

function setup(perMachine: number[], cond: { latency: number; jitter: number; loss: number }, withCodec = true, seed = 1234) {
  const hub = new Hub(cond, seed);
  const { machines, start } = connect<Int32Array>(hub, perMachine, (st) => new FakeGame(st.setup.seed), () => (withCodec ? { codec } : {}));
  for (const m of machines) (m.game as FakeGame).onMenu = (r) => m.match.menuRequested(r);
  return { hub, machines, start, game: (m: Machine<Int32Array>) => m.game as FakeGame };
}

function expectInSync(ms: Machine<Int32Array>[], frames: number): number {
  const upTo = Math.min(confirmedEverywhere(ms), frames - 1);
  const d = firstDifference(ms, upTo);
  expect(d.tick).toBe(-1);
  expect(d.compared).toBe(upTo + 1);
  return d.compared;
}

describe('NetMatch on a stand-in game', () => {
  it('2 machines: the same game everywhere, every frame, with latency, jitter and loss', () => {
    const { hub, machines } = setup([1, 1], { latency: 60, jitter: 30, loss: 0.05 });
    const pads = scriptedPads(7, 1500, 2, 0x3f);
    run(hub, machines, { frames: 1200, pad: (s, t) => pads[s][t], lateStart: (i) => i * 90, displayJitter: 6 });
    expect(expectInSync(machines, 1200)).toBe(1200);
    for (const m of machines) {
      expect(m.match.ended).toBeNull();
      expect(m.match.desyncs).toBe(0);
      expect(m.match.rb.rollbacks).toBeGreaterThan(0);
      // frames played again are muted, and only those
      expect((m.game as FakeGame).mutedSteps).toBe(m.replayed);
      expect(m.match.rb.rolledBackTicks).toBe(m.replayed);
    }
  });

  it('4 players on 3 machines (2 + 1 + 1), worse network', () => {
    const { hub, machines } = setup([2, 1, 1], { latency: 90, jitter: 50, loss: 0.15 });
    const pads = scriptedPads(11, 1500, 4, 0x3f);
    run(hub, machines, { frames: 1200, pad: (s, t) => pads[s][t], lateStart: (i) => i * 40, displayJitter: 8 });
    expectInSync(machines, 1200);
    for (const m of machines) expect(m.match.desyncs).toBe(0);
  });

  it('4 machines of one player each', () => {
    const { hub, machines } = setup([1, 1, 1, 1], { latency: 40, jitter: 20, loss: 0.05 });
    const pads = scriptedPads(3, 1000, 4, 0x3f);
    run(hub, machines, { frames: 900, pad: (s, t) => pads[s][t] });
    expectInSync(machines, 900);
  });

  it('pause and "Exit to main menu" (part of the game) end the match everywhere at the same frame', () => {
    const { hub, machines } = setup([1, 1, 1], { latency: 70, jitter: 30, loss: 0.1 });
    const pads = scriptedPads(5, 1200, 3, 0x3f);
    // machine 2's player presses BACK at frame 300 (the pause panel opens for everybody), then CONFIRM
    const pad = (s: number, t: number) => (s === 2 && t >= 300 && t < 310 ? BACK : s === 2 && t >= 400 && t < 405 ? CONFIRM : pads[s][t]);
    run(hub, machines, { frames: 1000, pad });
    const results = machines.map((m) => m.match.result as { winner: number; frame: number });
    for (const m of machines) {
      expect(m.match.ended).toBe('menu');
      expect(m.events.filter((e) => e.type === 'ended')).toHaveLength(1);
      expect(m.net.inMatch).toBe(false);
    }
    expect(results[0].frame).toBeGreaterThan(400);
    for (const r of results) expect(r).toEqual(results[0]);
  });

  it('a desync is seen on both sides and the host state wins: everybody plays on from it', () => {
    const { hub, machines, game } = setup([1, 1], { latency: 50, jitter: 20, loss: 0.05 });
    game(machines[1]).corruptAt = 200;
    const pads = scriptedPads(9, 1000, 2, 0x3f);
    run(hub, machines, { frames: 900, pad: (s, t) => pads[s][t] });
    for (const m of machines) {
      expect(m.match.ended).toBeNull();
      expect(m.events.some((e) => e.type === 'desync')).toBe(true);
      expect(m.events.filter((e) => e.type === 'resync')).toHaveLength(1);
      expect(m.match.resyncs).toBe(1);
    }
    // from the frame the host's state was taken, the games agree again
    const at = (machines[0].events.find((e) => e.type === 'resync') as { tick: number }).tick;
    const d = firstDifference(machines, Math.min(confirmedEverywhere(machines), 899), at);
    expect(d.tick).toBe(-1);
    expect(machines[0].game.checksum()).toBe(machines[1].game.checksum());
  });

  it('without a way to send the state, a desync ends the match for everybody', () => {
    const { hub, machines, game } = setup([1, 1, 1], { latency: 50, jitter: 20, loss: 0.05 }, false);
    game(machines[2]).corruptAt = 150;
    const pads = scriptedPads(9, 1000, 3, 0x3f);
    run(hub, machines, { frames: 900, pad: (s, t) => pads[s][t] });
    for (const m of machines) expect(m.match.ended).toBe('desync');
    expect(machines[2].events.some((e) => e.type === 'desync')).toBe(true);
  });

  it('a machine that leaves: its players stand still, the others are told and stay in step', () => {
    const { hub, machines } = setup([1, 1, 1], { latency: 50, jitter: 20, loss: 0.05 });
    const pads = scriptedPads(13, 1300, 3, 0x3f);
    run(hub, machines, { frames: 1100, pad: (s, t) => pads[s][t], before: (now) => now === 6000 && hub.leave(machines[2].net.myId) });
    const rest = machines.slice(0, 2);
    for (const m of rest) {
      expect(m.match.ended).toBeNull();
      const left = m.events.find((e) => e.type === 'left');
      expect(left).toEqual({ type: 'left', id: machines[2].net.myId, name: 'M2', slots: [2] });
    }
    expectInSync(rest, 1100);
    // the player of the machine that left stopped moving: its pad reads 0 at the end on both
    const g0 = machines[0].game as FakeGame;
    const g1 = machines[1].game as FakeGame;
    expect((g0.s[3] >>> 16) & 0xff).toBe(0);
    expect(g0.s[6]).toBe(g1.s[6]);
  });

  it('the host leaving ends the match for the others; the host can also stop it', () => {
    {
      const { hub, machines } = setup([1, 1, 1], { latency: 40, jitter: 10, loss: 0 });
      const pads = scriptedPads(2, 800, 3, 0x3f);
      run(hub, machines, { frames: 600, pad: (s, t) => pads[s][t], before: (now) => now === 4000 && hub.leave(machines[0].net.myId) });
      for (const m of machines.slice(1)) expect(m.match.ended).toBe('host-left');
    }
    {
      const { hub, machines } = setup([1, 2], { latency: 40, jitter: 10, loss: 0 });
      const pads = scriptedPads(2, 800, 3, 0x3f);
      run(hub, machines, { frames: 600, pad: (s, t) => pads[s][t], before: (now) => now === 4000 && machines[0].match.abort() });
      for (const m of machines) expect(m.match.ended).toBe('aborted');
    }
  });

  it('says who everybody waits for when a machine falls silent', () => {
    const { hub, machines } = setup([1, 1], { latency: 30, jitter: 0, loss: 0 });
    const pads = scriptedPads(2, 800, 2, 0x3f);
    // machine 1's page stops for 2 s (a busy phone): it does not play, send or hear anything
    let frozen = false;
    const real = machines[1].match.update.bind(machines[1].match);
    machines[1].match.update = (dt, pad) => (frozen ? 0 : real(dt, pad));
    run(hub, machines, { frames: 600, pad: (s, t) => pads[s][t], before: (now) => (frozen = now >= 3000 && now < 5000) });
    const waits = machines[0].events.filter((e) => e.type === 'waiting');
    expect(waits[0]).toEqual({ type: 'waiting', names: ['M1'] });
    expect(waits[waits.length - 1]).toEqual({ type: 'waiting', names: [] });
    expectInSync(machines, 600);
  });
});
