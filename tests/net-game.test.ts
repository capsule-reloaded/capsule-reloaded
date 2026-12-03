// Network matches of the real game: two, three and four CapsuleApp instances in Node (the game's data loaded as
// the replay tests load it), each driven by its own NetMatch (src/net/netMatch.ts), connected through an
// in-memory network with latency, jitter and loss (tests/net-harness.ts). Every machine must have the same
// checksum at every frame once the inputs are confirmed; frames played again are muted.

import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { CapsuleApp } from '../src/game/app.ts';
import { RELOADED } from '../src/game/fixes.ts';
import { PAD, type MatchResult, type Snapshot } from '../src/game/modern.ts';
import type { NetGame, NetStart } from '../src/net/netMatch.ts';
import { loadAssets, RecordingHost, ROOT } from '../tools/lib/node-host.ts';
import { Bots } from '../tools/dev/modern-kit.ts';
import { connect, confirmedEverywhere, firstDifference, Hub, run, type Machine } from './net-harness.ts';

/**
 * 3 and 4 players need the core's party state (src/game/play/partyGame.ts, phase 2 piece B). TODO: when it is
 * there these tests run by themselves; until then they are skipped.
 */
const PARTY = existsSync(join(ROOT, 'src', 'game', 'play', 'partyGame.ts'));

interface Peer {
  app: CapsuleApp;
  host: RecordingHost;
  results: MatchResult[];
  /** sounds that reached the output while the app was muted */
  mutedSounds: number;
  onMenu: (r: MatchResult) => void;
}

/** A modern app past its intro, then started with the host's setup (as the menus do when the match starts). */
function peer(start: NetStart, i: number): Peer {
  // each machine has its own clock: the seed of the setup must be all that matters
  const host = new RecordingHost(1000 + i * 77);
  const p: Peer = { app: null as unknown as CapsuleApp, host, results: [], mutedSounds: 0, onMenu: () => {} };
  const app = new CapsuleApp(loadAssets(), host, {
    fixes: RELOADED,
    modern: {
      menuRequested: (r) => {
        p.results.push(r);
        p.onMenu(r);
      },
    },
  });
  host.app = app;
  const play = host.sound.play;
  host.sound.play = (...a) => {
    if (app.muted) p.mutedSounds++;
    play(...a);
  };
  app.skipIntro();
  const none = new Uint8Array(4);
  for (let k = 0; k < 1000 && p.results.length === 0; k++) app.stepPads(none);
  app.startMatch(start.setup);
  p.app = app;
  return p;
}

function setupGame(perMachine: number[], cond: { latency: number; jitter: number; loss: number }, levels: number[]) {
  const hub = new Hub(cond, 4321);
  const peers: Peer[] = [];
  const { machines, start } = connect<Snapshot>(
    hub,
    perMachine,
    (st, i) => {
      const p = peer(st, i);
      peers.push(p);
      return p.app as NetGame<Snapshot>;
    },
    () => ({}),
    levels,
  );
  machines.forEach((m, i) => (peers[i].onMenu = (r) => m.match.menuRequested(r)));
  return { hub, machines, peers, start };
}

/** Pads of the scripted players: each slot its own bot, the same stream whatever machine plays it. */
function botPads(slots: number, seed: number): (slot: number, tick: number) => number {
  const bots = Array.from({ length: slots }, (_, s) => new Bots(1, seed + s * 101, { confirmEvery: 45, dropChance: 2 }));
  const cache: number[][] = Array.from({ length: slots }, () => []);
  return (slot, tick) => {
    const c = cache[slot];
    while (c.length <= tick) c.push(bots[slot].next(c.length)[0]);
    return c[tick] & ~PAD.BACK;
  };
}

function check(machines: Machine<Snapshot>[], peers: Peer[], frames: number, label: string): void {
  const upTo = Math.min(confirmedEverywhere(machines), frames - 1);
  const d = firstDifference(machines, upTo);
  expect(d.tick, `${label}: first frame that differs`).toBe(-1);
  expect(d.compared).toBe(upTo + 1);
  expect(upTo).toBe(frames - 1);
  for (const [i, m] of machines.entries()) {
    expect(m.match.desyncs, `${label}: machine ${i} desyncs`).toBe(0);
    expect(peers[i].mutedSounds, `${label}: machine ${i} sounds while muted`).toBe(0);
  }
  const s = machines.map((m) => m.match.stats());
  console.log(
    `${label}: ${frames} frames, checksums equal on ${d.compared} frames; per machine rollbacks ${s.map((x) => x.rollbacks).join('/')}, frames played again ${s.map((x) => x.rolledBackTicks).join('/')}, deepest ${s.map((x) => x.maxRollback).join('/')}, stalls ${s.map((x) => x.stalls).join('/')}`,
  );
}

describe('network matches of the real game', () => {
  it('2 players on 2 machines', () => {
    const frames = 1500;
    const { hub, machines, peers } = setupGame([1, 1], { latency: 60, jitter: 30, loss: 0.05 }, [8, 12]);
    const pads = botPads(2, 17);
    run(hub, machines, { frames, pad: pads, lateStart: (i) => i * 70, displayJitter: 5 });
    check(machines, peers, frames, '2 players, 2 machines (60 ms + 30 ms jitter, 5 % loss)');
    expect(machines.some((m) => m.match.rb.rollbacks > 0)).toBe(true);
    expect(peers[0].app.backBuffer.width).toBe(800);
  });

  it('2 players on 3 machines (the third one watches)', () => {
    const frames = 900;
    const { hub, machines, peers } = setupGame([1, 1, 0], { latency: 80, jitter: 40, loss: 0.1 }, [10, 10]);
    run(hub, machines, { frames, pad: botPads(2, 23), lateStart: (i) => i * 30 });
    check(machines, peers, frames, '2 players, 3 machines, one watching (80 ms + 40 ms, 10 %)');
  });

  it.skipIf(!PARTY)('3 players on 3 machines', () => {
    const frames = 900;
    const { hub, machines, peers } = setupGame([1, 1, 1], { latency: 80, jitter: 40, loss: 0.1 }, [5, 5, 5]);
    run(hub, machines, { frames, pad: botPads(3, 5), lateStart: (i) => i * 30 });
    check(machines, peers, frames, '3 players, 3 machines (80 ms + 40 ms, 10 %)');
  });

  it.skipIf(!PARTY)('4 players on 3 machines (2 + 1 + 1)', () => {
    const frames = 900;
    const { hub, machines, peers } = setupGame([2, 1, 1], { latency: 50, jitter: 30, loss: 0.05 }, [3, 6, 9, 12]);
    run(hub, machines, { frames, pad: botPads(4, 9) });
    check(machines, peers, frames, '4 players, 3 machines (50 ms + 30 ms, 5 %)');
    expect(peers[0].app.backBuffer.width).toBe(1440);
  });

  it('"Exit to main menu" in the pause panel ends the match on every machine at the same frame', () => {
    const frames = 1200;
    const { hub, machines, peers } = setupGame([1, 1], { latency: 50, jitter: 20, loss: 0.05 }, [5, 5]);
    const bots = botPads(2, 3);
    // player 2 opens the pause panel at frame 400 (BACK), goes down to EXIT TO MAIN MENU and confirms
    const pad = (slot: number, t: number) => {
      if (slot === 1 && t >= 400 && t < 700) {
        const k = t - 400;
        if (k < 3) return PAD.BACK;
        if (k >= 60 && k < 63) return PAD.DOWN;
        if (k >= 90 && k < 93) return PAD.DOWN;
        if (k >= 120 && k < 123) return PAD.CONFIRM;
        return 0;
      }
      return bots(slot, t);
    };
    run(hub, machines, { frames, pad });
    for (const [i, m] of machines.entries()) {
      expect(m.match.ended, `machine ${i}`).toBe('menu');
      expect((m.match.result as MatchResult).reason).toBe('exit');
    }
    expect(peers[0].results.at(-1)).toEqual(peers[1].results.at(-1));
    // both stopped at the same frame
    const ends = machines.map((m) => [...m.sums.keys()].filter((t) => t <= m.match.rb.confirmedTick()));
    expect(firstDifference(machines, Math.min(...ends.map((e) => e.length - 1))).tick).toBe(-1);
  });
});
