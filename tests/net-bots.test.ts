// Bots in network matches: the host plays them (src/menu/modernPage.ts) and sends their pads as its own players'
// pads, computed from the game as the host has it when each frame's local pads are taken; every machine then plays
// the same game (the same checksums at every confirmed frame), with latency, jitter and loss (tests/net-harness.ts).

import { describe, it, expect } from 'vitest';
import { CapsuleApp } from '../src/game/app.ts';
import { RELOADED } from '../src/game/fixes.ts';
import { PAD, type MatchResult, type Snapshot } from '../src/game/modern.ts';
import type { NetGame, NetStart } from '../src/net/netMatch.ts';
import { CpuPlayer } from '../src/input/cpu.ts';
import { loadAssets, RecordingHost } from '../tools/lib/node-host.ts';
import { Bots } from '../tools/dev/modern-kit.ts';
import { connect, confirmedEverywhere, firstDifference, Hub, run } from './net-harness.ts';

/** A modern app past its intro, started with the host's setup (each machine with a clock of its own). */
function peer(start: NetStart, i: number, onMenu: (r: MatchResult) => void): CapsuleApp {
  const host = new RecordingHost(500 + i * 31);
  const app = new CapsuleApp(loadAssets(), host, { fixes: RELOADED, modern: { menuRequested: (r) => onMenu(r) } });
  host.app = app;
  app.skipIntro();
  const none = new Uint8Array(4);
  for (let k = 0; k < 1000 && app.state?.getId() !== 7; k++) app.stepPads(none);
  app.startMatch(start.setup);
  return app;
}

/**
 * `perMachine` players per machine (machine 0 hosts); the host's last player is a bot, the others press as the
 * scripted players of the other network tests.
 */
function botMatch(perMachine: number[], frames: number, cond: { latency: number; jitter: number; loss: number }) {
  const hub = new Hub(cond, 777);
  const apps: CapsuleApp[] = [];
  const menus: ((r: MatchResult) => void)[] = [];
  const { machines } = connect<Snapshot>(
    hub,
    perMachine,
    (st, i) => {
      const app = peer(st, i, (r) => menus[i]?.(r));
      apps.push(app);
      return app as NetGame<Snapshot>;
    },
    () => ({}),
    perMachine.flatMap((k) => new Array(k).fill(4)),
    // (a bot's controls as the lobby names them: GET READY does not wait for it, src/net/netMatch.ts)
    (slot) => (slot === perMachine[0] - 1 ? 'cpu1.3' : undefined),
  );
  machines.forEach((m, i) => (menus[i] = (r) => m.match.menuRequested(r)));
  const botSlot = perMachine[0] - 1;
  const bot = new CpuPlayer(3, 4242);
  const people = Array.from({ length: perMachine.reduce((a, b) => a + b) }, (_, s) => new Bots(1, 31 + s * 101, { confirmEvery: 45, dropChance: 2 }));
  const cache: number[][] = people.map(() => []);
  let botPresses = 0;
  run(hub, machines, {
    frames,
    pad: (slot, tick) => {
      if (slot === botSlot) {
        // (only the host asks for this slot: the bot reads the host's game as it is now)
        const v = bot.next(apps[0], slot);
        if (v) botPresses++;
        return v;
      }
      const c = cache[slot];
      while (c.length <= tick) c.push(people[slot].next(c.length)[0]);
      return c[tick] & ~PAD.BACK;
    },
    lateStart: (i) => i * 40,
  });
  const upTo = Math.min(confirmedEverywhere(machines), frames - 1);
  const d = firstDifference(machines, upTo);
  return { machines, d, upTo, botPresses };
}

describe('bots in network matches', () => {
  it('2 machines, the host with a person and a bot: the same game everywhere', () => {
    const r = botMatch([2, 1], 900, { latency: 60, jitter: 30, loss: 0.05 });
    expect(r.d.tick).toBe(-1);
    expect(r.upTo).toBe(899);
    expect(r.botPresses).toBeGreaterThan(20);
    for (const m of r.machines) expect(m.match.desyncs).toBe(0);
  });

  it('3 machines (2 + 1 + 1), the host with a bot: the same game everywhere', () => {
    const r = botMatch([2, 1, 1], 900, { latency: 80, jitter: 40, loss: 0.1 });
    expect(r.d.tick).toBe(-1);
    expect(r.upTo).toBe(899);
    expect(r.botPresses).toBeGreaterThan(20);
    for (const m of r.machines) expect(m.match.desyncs).toBe(0);
  });
});
