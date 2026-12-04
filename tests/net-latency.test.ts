// Network matches of the real game on slow links (tests/net-harness.ts, measured by tools/dev/net-latency.ts): up to
// 300 ms one way with jitter nobody should notice anything, and 600 ms must still play without waiting. Pads as
// people press them. What is checked, per machine:
//   - the game never waits for the others (no stall), and every machine computes the same game (checksums);
//   - the other players' fields are never shown other than they really were (they come from the view, which plays
//     confirmed frames only: src/game/netView.ts), and their capsules never jump;
//   - this machine's own field is corrected only where another player's pad acts on it (a teasing capsule, the end
//     of a round): own draws, so that a late pad cannot change its capsules, and GET READY waits for everybody,
//     then a moment, so that the start of a round is known everywhere before it comes;
//   - no sound is heard cut by a correction;
//   - the time sync gives back few frames.

import { describe, it, expect } from 'vitest';
import { humanPads, measure, measureStarts, peer, row } from '../tools/dev/net-latency.ts';
import { connect, Hub, run } from './net-harness.ts';
import { modernApp } from '../tools/dev/modern-kit.ts';
import { PAD, type Snapshot } from '../src/game/modern.ts';
import { TheGame } from '../src/game/play/theGame.ts';
import type { NetGame } from '../src/net/netMatch.ts';
import { RollbackSession, SNAP_EVERY, type RollbackGame } from '../src/net/rollback.ts';
import { followRules, silentOutput, soundOwner, SoundFollower, SoundWave, type SoundOutput } from '../src/engine/sound.ts';
import { fieldsOf } from '../src/game/netView.ts';

function check(machines: number, latency: number, frames: number): void {
  const r = measure(machines, latency, { frames, jitter: 0.8, loss: 0.03, pads: 'human' });
  console.log(row(r));
  expect(r.inSync, 'every machine computed the same game').toBe(true);
  expect(r.desyncs).toBe(0);
  expect(r.viewsLost, 'views of the other fields given up').toBe(0);
  expect(r.stalls, 'frames waited for the others').toBe(0);
  expect(r.remoteShown).toBeGreaterThan(frames * 0.8 * (machines - 1));
  expect(r.remoteWrong, 'frames of another field shown wrong').toBe(0);
  expect(r.remoteJumpsPerMin).toBe(0);
  // (a frame of another player's field shown twice now and then, when their pads come later than ever)
  expect(r.remoteFreezes / r.remoteShown).toBeLessThan(0.03);
  // (another player's pad acts on this field only a moment after it was pressed: known everywhere by then)
  // (teasing capsules and the end of a round a moment later, MatchSetup.settleDelay; round panels as GET READY)
  expect(r.localWrong / r.localShown, "frames of this machine's own field shown wrong").toBeLessThan(0.002);
  expect(r.soundPerMin, 'sounds heard cut, per minute').toBeLessThan(3);
  expect(r.gaveBackPerMin, 'frames given back by the time sync, per minute').toBeLessThan(15);
  expect(r.viewDelay).toBeLessThan((latency * 1.4) / (1000 / 60) + 8);
  // GET READY waits for every player, then a moment: the start of a round is known everywhere before it comes
  expect(r.starts).toBeGreaterThan(0);
  if (latency <= 300) expect(r.startEvents, "corrections of this machine's own field at the start of a round").toBe(0);
}

describe('network matches on slow links', () => {
  it('2 machines, 300 ms one way (180 to 420 ms), 3 % loss', () => check(2, 300, 1500));
  it('3 machines, 150 ms one way (90 to 210 ms), 3 % loss', () => check(3, 150, 1200));
  it('4 machines, 600 ms one way (360 to 840 ms), 3 % loss: no waiting', () => check(4, 600, 1200));
});

describe('GET READY in network games (MatchSetup.readyDelay)', () => {
  const game = (app: { state: unknown }) => app.state as TheGame;
  /** A two-player match with GET READY waiting for everybody; returns the frame at which GET READY was gone. */
  function play(auto: number, press: (frame: number) => Uint8Array): number {
    const { app } = modernApp();
    app.startMatch({ players: 2, mode: 0, levels: [5, 5], roundsToWin: 3, seed: 9, ownDraws: true, readyDelay: 30, readyAuto: auto });
    for (let f = 0; f < 900; f++) {
      app.stepPads(press(f));
      if (game(app).dlgReady === null) return f;
    }
    return -1;
  }
  const at = (frame: number, ...players: number[]) => (f: number) => {
    const p = new Uint8Array(2);
    for (const q of players) if (f === frame) p[q] = PAD.CONFIRM;
    return p;
  };

  it('stays up until every player has pressed CONFIRM, then closes the same number of frames after the last press', () => {
    // player 1 alone: it waits
    expect(play(0, at(200, 0))).toBe(-1);
    const both = (f: number) => {
      const p = new Uint8Array(2);
      if (f === 200) p[0] = PAD.CONFIRM;
      if (f === 260) p[1] = PAD.CONFIRM;
      return p;
    };
    const a = play(0, both);
    // the last press one frame later: everything one frame later
    const b = play(0, (f) => both(f === 261 ? 260 : f === 260 ? -1 : f));
    expect(a).toBeGreaterThan(260 + 30);
    expect(b).toBe(a + 1);
  });

  it("the start of a match: nobody's own capsule is corrected, up to 450 ms one way with jitter (players who look at the field before they press)", () => {
    for (const latency of [300, 450]) {
      const r = measureStarts(2, latency, undefined, 8, 420);
      console.log(`2 machines, ${latency} ms: ${r.starts} starts, ${r.corrections} corrections`);
      expect(r.starts).toBe(8);
      expect(r.corrections, `corrections of the own field at the start, ${latency} ms`).toBe(0);
    }
  });

  it("the computer's players are ready at once", () => {
    expect(play(0b10, at(200, 0))).toBeGreaterThan(230);
  });

  it('a machine that leaves during GET READY: the host presses for its players, the others start', () => {
    const hub = new Hub({ latency: 60, jitter: 30, loss: 0.02 }, 77);
    const peers: ReturnType<typeof peer>[] = [];
    const { machines } = connect<Snapshot>(hub, [1, 1, 1], (st, i) => {
      const p = peer(st, i);
      peers.push(p);
      return p.app as NetGame<Snapshot>;
    });
    const pads = humanPads(3, 3);
    let started = -1;
    run(hub, machines, {
      frames: 900,
      pad: (s, t) => pads(s, t),
      before: (now) => {
        if (now === 400) hub.leave(machines[2].net.myId);
        if (started < 0 && game(peers[1].app).dlgReady === null && machines[1].match.tick > 60) started = machines[1].match.tick;
      },
    });
    expect(machines[0].match.ended).toBeNull();
    expect(started).toBeGreaterThan(0);
    expect(game(peers[0].app).dlgReady).toBeNull();
  });
});

describe('teasing capsules in network games (MatchSetup.settleDelay)', () => {
  it('arrive that many frames after they are sent; at once elsewhere', () => {
    for (const settle of [0, 40]) {
      const { app } = modernApp();
      app.startMatch({ players: 2, mode: 0, levels: [5, 5], roundsToWin: 3, seed: 9, ownDraws: true, readyDelay: 0, settleDelay: settle });
      const both = new Uint8Array([PAD.CONFIRM, PAD.CONFIRM]);
      const none = new Uint8Array(2);
      for (let f = 0; f < 400 && (app.state as TheGame).dlgReady; f++) app.stepPads(f % 2 ? none : both);
      expect((app.state as TheGame).dlgReady).toBeNull();
      const field = fieldsOf(app)[0];
      field.receiveTeasers(2);
      expect(field.pendingTeasers + field.teasersComing.length).toBe(2);
      let arrived = -1;
      for (let f = 0; f < 60 && arrived < 0; f++) {
        // (arrived: none on its way any more, and some there, or already used by a capsule)
        if (field.teasersComing.length === 0) arrived = f;
        app.stepPads(none);
      }
      expect(arrived).toBe(settle);
    }
  });
});

describe('a fast screen (pictures between frames) and the sounds of the other players', () => {
  /** Two machines; machine 0's pictures between frames made (or not) after every update. */
  function play(between: boolean) {
    const hub = new Hub({ latency: 90, jitter: 120, loss: 0.02 }, 4321);
    const peers: ReturnType<typeof peer>[] = [];
    const { machines } = connect<Snapshot>(hub, [1, 1], (st, i) => {
      const p = peer(st, i);
      peers.push(p);
      return p.app as NetGame<Snapshot>;
    });
    machines.forEach((m, i) => (peers[i].onMenu = (r) => m.match.menuRequested(r)));
    const heard = { view: 0, theirsFromGame: 0 };
    const out = peers[0].host.sound;
    const play = out.play;
    out.play = (...a) => {
      // the other player's sounds: only on the view's voices (4 and up)
      if (a[1] >= 4) heard.view++;
      else if (soundOwner.field === 1) heard.theirsFromGame++;
      play(...a);
    };
    const lifts = { mine: 0, theirs: 0 };
    const app = peers[0].app;
    const update = machines[0].match.update.bind(machines[0].match);
    machines[0].match.update = (dt, pad) => {
      const n = update(dt, pad);
      if (between && n > 0) {
        app.between.lifting = true;
        for (const a of [0.25, 0.5, 0.75]) {
          app.pictureBetween(a);
          // (the other player's field is the right one, from x = 414)
          for (const l of app.between.lifts) l.x >= 400 ? lifts.theirs++ : lifts.mine++;
        }
        app.between.lifting = false;
      }
      return n;
    };
    run(hub, machines, { frames: 1500, pad: humanPads(2, 5) });
    return { sums: machines.map((m) => [...m.sums.entries()].filter(([t]) => t < 1450)), lifts, heard };
  }

  it("the other player's field is smoothed and lifted as one's own; the game is the same whatever the screen", () => {
    const plain = play(false);
    const fast = play(true);
    expect(fast.sums).toEqual(plain.sums);
    expect(fast.lifts.mine).toBeGreaterThan(1000);
    expect(fast.lifts.theirs).toBeGreaterThan(fast.lifts.mine * 0.5);
    // the other player's sounds: from the view of their field, never from this machine's game
    expect(fast.heard.view).toBeGreaterThan(5);
    expect(fast.heard.theirsFromGame).toBe(0);
    expect(plain.heard).toEqual(fast.heard);
  });
});

describe('rollback session', () => {
  /** A game whose state is the sum of its inputs, weighted by tick (a wrong input anywhere shows). */
  class Sum implements RollbackGame<number[]> {
    s = [0, 0];
    saves = 0;
    steps = 0;
    saveState(): number[] {
      this.saves++;
      return this.s.slice();
    }
    loadState(v: number[]): void {
      this.s = v.slice();
    }
    step(inputs: Uint8Array, tick: number): void {
      this.steps++;
      for (const v of inputs) this.s[0] = (this.s[0] * 31 + v * (tick + 1)) | 0;
      this.s[1]++;
    }
    checksum(): number {
      return this.s[0] >>> 0;
    }
  }

  it('a snapshot every SNAP_EVERY ticks; a late input deep in the past plays the right frames again', () => {
    const g = new Sum();
    const s = new RollbackSession(g, 2, [0], 1);
    s.maxPrediction = 80;
    for (let t = 0; t < 60; t++) s.advance(() => t & 3);
    // (the constructor's snapshot, then one every SNAP_EVERY ticks)
    expect(g.saves).toBe(1 + Math.floor(60 / SNAP_EVERY));
    // player 1's inputs arrive, all of them at once: 2 from tick 7 on
    s.receive({ player: 1, tick: 0, inputs: Array.from({ length: 60 }, (_, t) => (t >= 7 ? 2 : 0)), ack: 59, now: 59 });
    s.sync();
    const ref = new Sum();
    for (let t = 0; t < 60; t++) ref.step(new Uint8Array([t === 0 ? 0 : (t - 1) & 3, t >= 7 ? 2 : 0]), t);
    expect(g.checksum()).toBe(ref.checksum());
    // back to the snapshot at or before tick 7
    expect(s.maxRollback).toBe(60 - (7 - (7 % SNAP_EVERY)));
    expect(s.confirmedInputs(30)).toEqual(new Uint8Array([29 & 3, 2]));
    expect(s.confirmedInputs(60)).toBeNull();
  });

  it('a prediction of its own for the remote pads', () => {
    const g = new Sum();
    const s = new RollbackSession(g, 2, [0], 1);
    const asked: number[] = [];
    s.predict = (last, lastTick, t) => {
      asked.push(t - lastTick);
      return last & 1;
    };
    s.receive({ player: 1, tick: 0, inputs: [3, 3, 3], ack: 0, now: 2 });
    for (let t = 0; t < 6; t++) s.advance(() => 0);
    expect(s.usedInputs(4)).toEqual([0, 1]);
    expect(asked.length).toBeGreaterThan(0);
  });
});

describe('sounds after a correction, in a network match (followRules.gentle)', () => {
  function setup(): { follower: SoundFollower; wave: SoundWave; heard: string[]; clock: { t: number } } {
    const heard: string[] = [];
    const out: SoundOutput = {
      play: (w, v, loop, from) => void heard.push(`play ${w}:${v} from ${from}`),
      stop: (w, v) => void heard.push(`stop ${w}:${v}`),
      setVolume: () => {},
      setFrequency: () => {},
      setLoop: () => {},
    };
    const clock = { t: 0 };
    const sc = { ticks: () => clock.t, frequency: 6000 };
    const follower = new SoundFollower(() => out, sc);
    // a 0.5 s sound at 22050 Hz (2 bytes a sample)
    const wave = new SoundWave(0, sc, () => silentOutput);
    wave.load({ samples: new Int16Array(11025), sampleRate: 22050, channels: 1 }, 0);
    return { follower, wave, heard, clock };
  }

  it('a sound the model started a moment ago is started whole; a predicted one plays to its end', () => {
    const was = followRules.gentle;
    followRules.gentle = true;
    try {
      const { follower, wave, heard, clock } = setup();
      // the model started it 100 ms ago (frames played again, muted): whole, from its start
      wave.play(0, 0);
      clock.t += 600;
      follower.follow([wave]);
      expect(heard).toEqual(['play 0:0 from 0']);
      // once more: nothing new (it plays)
      follower.follow([wave]);
      expect(heard).toHaveLength(1);
      // a correction says it never happened: it is not cut
      wave.stop(0);
      follower.follow([wave]);
      expect(heard).toHaveLength(1);
      // a sound the model started 400 ms ago: too late to be heard whole, not heard at all
      wave.play(0, 0);
      clock.t += 2400;
      follower.follow([wave]);
      expect(heard).toHaveLength(1);
    } finally {
      followRules.gentle = was;
    }
  });
});
