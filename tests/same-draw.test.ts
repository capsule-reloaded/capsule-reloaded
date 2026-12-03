// Same draw (MatchSetup.sameDraw, and SAME DRAW of the original menus' two-player setup with the correction
// `sameDrawOption`): every field gets the same bugs, the same capsules and the same rewards, from random numbers of
// its own started from one seed at each round; everything else stays on the game's random numbers. Off: nothing
// changes (the replays of the recordings check that frame for frame).

import { afterEach, describe, expect, it } from 'vitest';
import type { CapsuleApp } from '../src/game/app.ts';
import { fixesFrom, LEGACY, ORIGINAL, RELOADED, type Fixes } from '../src/game/fixes.ts';
import { checkedSetup, STATE_MODERN, type MatchSetup } from '../src/game/modern.ts';
import { CAPSULE_NORMAL } from '../src/game/play/capsule.ts';
import { isRealCell, Playground } from '../src/game/play/playground.ts';
import { Rng } from '../src/engine/rng.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import { STATE_GAME } from '../src/game/state.ts';
import { frameHash } from '../tools/lib/node-host.ts';
import { Bots, modernApp } from '../tools/dev/modern-kit.ts';

/** The fields of the game state, left to right. */
function fieldsOf(app: CapsuleApp): Playground[] {
  const s = app.state as (TheGame & { fields?: Playground[] }) | null;
  if (!s || s.getId() !== STATE_GAME) return [];
  return s.fields ?? (s.players === 1 ? [s.pg[0]] : [s.pg[1], s.pg[0]]);
}

/** A field's bugs as they are placed: colour and cell of each, in grid order. */
function layout(pg: Playground): string {
  const out: string[] = [];
  pg.grid.forEach((c, i) => {
    if (isRealCell(c)) out.push(`${i}:${(c.id >>> 0).toString(16)}`);
  });
  return out.join(' ');
}

interface Recorded {
  /** per round (counted from 0) and field: the layout at the start of the round */
  layouts: Map<number, Map<Playground, string>>;
  /** per round and field: the normal capsules brought (colours and orientation as announced), in order */
  capsules: Map<number, Map<Playground, string[]>>;
  /** per round and field: the numbers drawn for its rewards (0 Bomber, 1 Flasher), in order */
  rewards: Map<number, Map<Playground, number[]>>;
  /** per round: whether its fields drew from their own numbers */
  own: Map<number, boolean[]>;
}

const originals = { init: Playground.prototype.init, spawnNext: Playground.prototype.spawnNext, int: Rng.prototype.int };
afterEach(() => {
  Playground.prototype.init = originals.init;
  Playground.prototype.spawnNext = originals.spawnNext;
  Rng.prototype.int = originals.int;
});

/** Notes what every field gets, round by round (a field's rounds are counted by its `init` calls). */
function record(): Recorded {
  const rec: Recorded = { layouts: new Map(), capsules: new Map(), rewards: new Map(), own: new Map() };
  const round = new Map<Playground, number>();
  const slot = <T>(m: Map<number, Map<Playground, T>>, pg: Playground, make: () => T): T => {
    const key = round.get(pg) ?? 0;
    let r = m.get(key);
    if (!r) m.set(key, (r = new Map()));
    let v = r.get(pg);
    if (v === undefined) r.set(pg, (v = make()));
    return v;
  };
  Playground.prototype.init = function (this: Playground, ...args: Parameters<Playground['init']>) {
    round.set(this, (round.get(this) ?? -1) + 1);
    const r = originals.init.apply(this, args);
    // (init brings the first capsule, noted by spawnNext; the layout is noted once the bugs are placed)
    slot(rec.layouts, this, () => '');
    rec.layouts.get(round.get(this)!)!.set(this, layout(this));
    const own = rec.own.get(round.get(this)!) ?? [];
    own.push(this.sameDraw);
    rec.own.set(round.get(this)!, own);
    return r;
  };
  // the rewards: every number drawn from a field's own reward sequence (a Bomber or a Flasher)
  const rewardOf = new Map<Rng, Playground>();
  Rng.prototype.int = function (this: Rng, lo: number, hi: number) {
    const v = originals.int.call(this, lo, hi);
    const pg = rewardOf.get(this);
    if (pg) slot(rec.rewards, pg, () => [] as number[]).push(v);
    return v;
  };
  Playground.prototype.spawnNext = function (this: Playground) {
    rewardOf.set(this.rewardDraws, this);
    const due = this.needSpawn === 1;
    // the capsule announced (a player's rotation keys may turn it as it comes in: rotationKeys)
    const announced = `${this.nextColorA}/${this.nextColorB}/${this.nextOrient}`;
    originals.spawnNext.call(this);
    if (!due) return;
    const c = this.capsule;
    if (c.type === CAPSULE_NORMAL) slot(rec.capsules, this, () => [] as string[]).push(announced);
  };
  return rec;
}

/** Plays a match of bots (and `poke`), noting what every field gets. */
function playMatch(fixes: Fixes, setup: MatchSetup, frames: number, poke?: (f: number, fields: Playground[]) => void): { app: CapsuleApp; rec: Recorded } {
  const { app } = modernApp({ fixes });
  const rec = record();
  app.startMatch(setup);
  const bots = new Bots(setup.players, 77 + setup.players, { confirmEvery: 40 });
  for (let f = 0; f < frames && app.state?.getId() !== STATE_MODERN; f++) {
    const fields = fieldsOf(app);
    poke?.(f, fields);
    app.stepPads(bots.next(f));
  }
  return { app, rec };
}

/** Every field of every round got the same: the same layout, and the same capsules and rewards as far as each got. */
function expectSame(rec: Recorded, players: number, minCapsules: number): void {
  let rounds = 0;
  for (const [r, fields] of rec.layouts) {
    expect(rec.own.get(r), 'the fields draw from their own numbers').toEqual(new Array(players).fill(true));
    const list = [...fields.values()];
    expect(list.length).toBe(players);
    for (const l of list) expect(l).toBe(list[0]);
    expect(list[0].length).toBeGreaterThan(0);
    rounds++;
  }
  expect(rounds).toBeGreaterThan(1);
  let capsules = 0;
  for (const fields of rec.capsules.values()) {
    // (a round the test ended early may have reached some fields only)
    const seqs = [...fields.values()];
    if (seqs.length < 2) continue;
    const n = Math.min(...seqs.map((s) => s.length));
    for (const s of seqs) expect(s.slice(0, n)).toEqual(seqs[0].slice(0, n));
    capsules += n;
  }
  expect(capsules).toBeGreaterThanOrEqual(minCapsules);
  let rewards = 0;
  for (const fields of rec.rewards.values()) {
    const seqs = [...fields.values()];
    if (seqs.length < 2) continue;
    const n = Math.min(...seqs.map((s) => s.length));
    for (const s of seqs) expect(s.slice(0, n)).toEqual(seqs[0].slice(0, n));
    rewards += n;
  }
  expect(rewards).toBeGreaterThan(0);
}

describe('same draw: the switch and the setup', () => {
  it('sameDrawOption is on in Reloaded only', () => {
    expect(ORIGINAL.sameDrawOption).toBe(false);
    expect(LEGACY.sameDrawOption).toBe(false);
    expect(RELOADED.sameDrawOption).toBe(true);
  });

  it('is kept by checkedSetup for 2 to 4 players only', () => {
    expect(checkedSetup({ players: 2, mode: 0, levels: [1, 1], roundsToWin: 2, sameDraw: true }).sameDraw).toBe(true);
    expect(checkedSetup({ players: 1, mode: 0, levels: [1], roundsToWin: 2, sameDraw: true }).sameDraw).toBeUndefined();
    expect(checkedSetup({ players: 3, mode: 0, levels: [1, 1, 1], roundsToWin: 2 }).sameDraw).toBeUndefined();
  });
});

describe('same draw on: every field gets the same bugs, capsules and rewards', () => {
  for (const [name, fixes] of [
    ['Reloaded', RELOADED],
    ['all corrections off', ORIGINAL],
  ] as const) {
    for (const players of [2, 3, 4] as const) {
      it(`${players} players, ${name}: several rounds, teasing capsules and rewards on some fields only`, () => {
        const level = players === 2 ? 4 : 6;
        const setup: MatchSetup = { players, mode: 0, levels: new Array(players).fill(level), roundsToWin: 3, seed: 500 + players, sameDraw: true };
        const { rec } = playMatch(fixes, setup, 9000, (f, fields) => {
          if (fields.length < 2) return;
          // one field gets teasing capsules, another earns rewards: the others' capsules stay the same
          if (f % 700 === 300) fields[0].pendingTeasers += 2;
          if (f % 500 === 200) fields[0].killCounter = 4;
          if (f % 600 === 350) for (const pg of fields.slice(1)) pg.killCounter = 3;
          // a field cleared now and then: the round ends, the next one draws again
          if (f % 1800 === 1500) {
            const pg = fields[Math.floor(f / 1800) % players];
            pg.blueCount = pg.redCount = pg.yellowCount = 0;
          }
        });
        expectSame(rec, players, 25);
      });
    }
  }

  it('two players with different start levels (a handicap): other bugs, the same capsules', () => {
    const { rec } = playMatch(RELOADED, { players: 2, mode: 0, levels: [3, 8], roundsToWin: 2, sameDraw: true }, 4000);
    let compared = 0;
    for (const fields of rec.capsules.values()) {
      const seqs = [...fields.values()];
      expect(seqs.length).toBe(2);
      const n = Math.min(...seqs.map((x) => x.length));
      expect(seqs[0].slice(0, n)).toEqual(seqs[1].slice(0, n));
      compared += n;
    }
    expect(compared).toBeGreaterThan(10);
    for (const fields of rec.layouts.values()) {
      const [a, b] = [...fields.values()];
      expect(a).not.toBe(b);
    }
  });

  // (a seed, as network games have: the test host gives the game the same clock at every round, so a local game here would deal every round alike)
  it('each round draws again: rounds get other bugs and capsules', () => {
    const { rec } = playMatch(RELOADED, { players: 2, mode: 0, levels: [5, 5], roundsToWin: 3, seed: 77, sameDraw: true }, 9000, (f, fields) => {
      if (fields.length && f % 1500 === 1000) fields[0].blueCount = fields[0].redCount = fields[0].yellowCount = 0;
    });
    const firsts = [...rec.layouts.values()].map((m) => [...m.values()][0]);
    expect(firsts.length).toBeGreaterThan(1);
    expect(new Set(firsts).size).toBe(firsts.length);
  });

  it('the same setup and pads give the same match (network games): the same checksums and pictures', () => {
    const setup: MatchSetup = { players: 3, mode: 0, levels: [5, 5, 5], roundsToWin: 2, seed: 1234, sameDraw: true };
    const a = modernApp().app;
    const b = modernApp().app;
    a.startMatch(setup);
    b.startMatch(setup);
    const bots = new Bots(3, 5);
    for (let f = 0; f < 3000 && a.state?.getId() === STATE_GAME; f++) {
      const p = bots.next(f);
      a.stepPads(p);
      b.stepPads(p);
      expect(a.checksum()).toBe(b.checksum());
      if (f % 50 === 0) expect(frameHash(a.backBuffer)).toBe(frameHash(b.backBuffer));
    }
  });
});

describe('same draw off: the game as before', () => {
  it('the fields draw from the game\'s random numbers and get other bugs', () => {
    for (const setup of [
      { players: 2, mode: 0, levels: [5, 5], roundsToWin: 2 },
      { players: 4, mode: 0, levels: [5, 5, 5, 5], roundsToWin: 2, sameDraw: false },
    ] as MatchSetup[]) {
      const { app, rec } = playMatch(RELOADED, setup, 300);
      for (const pg of fieldsOf(app)) expect(pg.sameDraw).toBe(false);
      const list = [...rec.layouts.get(0)!.values()];
      expect(list.length).toBe(setup.players);
      expect(new Set(list).size).toBe(setup.players);
    }
  });

  it('a match asked without it, and one asked with it off, are the same frame for frame', () => {
    const base: MatchSetup = { players: 2, mode: 0, levels: [4, 6], roundsToWin: 2, seed: 99 };
    const a = modernApp().app;
    const b = modernApp().app;
    a.startMatch(base);
    b.startMatch({ ...base, sameDraw: false });
    const bots = new Bots(2, 3);
    for (let f = 0; f < 2000; f++) {
      const p = bots.next(f);
      a.stepPads(p);
      b.stepPads(p);
      expect(b.checksum()).toBe(a.checksum());
    }
  });

  it('one player: never on', () => {
    const { app } = modernApp();
    app.startMatch({ players: 1, mode: 0, levels: [3], roundsToWin: 2, sameDraw: true });
    app.stepPads(new Uint8Array(4));
    expect(app.sameDrawOn()).toBe(false);
    expect(fieldsOf(app)[0].sameDraw).toBe(false);
  });
});

describe('same draw: the original menus\' two-player game (sameDrawOption)', () => {
  /** A classic app (no modern hooks), the settings of a two-player game written, then the game started. */
  function classicGame(fixes: string, sameDraw: boolean): CapsuleApp {
    const { app } = modernApp({ fixes: fixesFrom(fixes) });
    app.modern = null;
    app.match = null;
    const st = app.settings;
    st.players = 2;
    st.p1Level = 6;
    st.p2Level = 6;
    st.roundsToWin = 2;
    st.sameDraw = sameDraw;
    app.startGame();
    return app;
  }

  it('SAME DRAW on and the switch on: both fields get the same bugs and capsules', () => {
    const app = classicGame('reloaded', true);
    expect(app.sameDrawOn()).toBe(true);
    const [a, b] = fieldsOf(app);
    expect(a.sameDraw && b.sameDraw).toBe(true);
    expect(layout(a)).toBe(layout(b));
    expect([a.nextColorA, a.nextColorB, a.nextOrient]).toEqual([b.nextColorA, b.nextColorB, b.nextOrient]);
  });

  it('the switch off (the 2008 mode, the recordings): SAME DRAW is not read', () => {
    for (const fixes of ['legacy', 'none']) {
      const app = classicGame(fixes, true);
      expect(app.sameDrawOn()).toBe(false);
      const [a, b] = fieldsOf(app);
      expect(a.sameDraw || b.sameDraw).toBe(false);
      expect(layout(a)).not.toBe(layout(b));
    }
  });

  it('SAME DRAW off: as before', () => {
    const app = classicGame('reloaded', false);
    expect(app.sameDrawOn()).toBe(false);
  });
});
