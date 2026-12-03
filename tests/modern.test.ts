// The game as the modern pages run it (src/game/modern.ts): the intro hands over to the modern menus, matches
// are started with their own choices and driven by pads, the settings are not written, the results come back, the
// menus' helpers write what the original's menus write.

import { describe, expect, it } from 'vitest';
import { CapsuleApp } from '../src/game/app.ts';
import { RELOADED } from '../src/game/fixes.ts';
import { PAD, PAD_SCAN, STATE_MODERN, type MatchResult } from '../src/game/modern.ts';
import { STATE_GAME } from '../src/game/state.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import { PG_PLAYING } from '../src/game/play/playground.ts';
import { Settings } from '../src/game/settings.ts';
import { loadAssets, RecordingHost } from '../tools/lib/node-host.ts';
import { Bots, modernApp, stepUntilResult } from '../tools/dev/modern-kit.ts';

const none = new Uint8Array(4);

function pads(...b: number[]): Uint8Array {
  const p = new Uint8Array(4);
  p.set(b);
  return p;
}

/** Steps with nothing pressed until the game's fields play (GET READY closed by a CONFIRM). */
function toPlay(app: CapsuleApp): void {
  for (let i = 0; i < 600; i++) {
    const g = app.state as TheGame;
    if (g.getId() === STATE_GAME && !g.hasDialog() && g.pg[0].state === PG_PLAYING) return;
    app.stepPads(i % 20 === 10 ? pads(PAD.CONFIRM) : none);
  }
  throw new Error('the game did not start');
}

describe('the modern pages: hooks', () => {
  it('the intro hands over to the modern menus: idle, black, 800 x 600; a pad press skips it', () => {
    const slow = modernApp({ skipIntro: false });
    expect(slow.results).toHaveLength(1);
    expect(slow.results[0].reason).toBe('intro');
    expect(slow.app.state?.getId()).toBe(STATE_MODERN);
    const fast = modernApp();
    expect(fast.app.frameCount).toBeLessThan(slow.app.frameCount - 60);
    // a CONFIRM edge skips it as app.skipIntro() does
    const run = new CapsuleApp(loadAssets(), new RecordingHost(1), { fixes: RELOADED, modern: { menuRequested: () => {} } });
    run.stepPads(pads(PAD.CONFIRM));
    let n = 1;
    while (run.state?.getId() !== STATE_MODERN && n < 1000) {
      run.stepPads(pads(PAD.CONFIRM));
      n++;
    }
    expect(n).toBe(fast.app.frameCount);
    // idle frames: black, the original's size
    for (let i = 0; i < 30; i++) fast.app.stepPads(pads(PAD.CONFIRM * (i & 1)));
    expect(fast.app.backBuffer.width).toBe(800);
    expect(fast.app.backBuffer.height).toBe(600);
    expect(fast.app.backBuffer.pixels.every((p) => p === 0)).toBe(true);
    expect(fast.results).toHaveLength(1);
  });

  it('a two-player match: pads move each player\'s field, the settings stay unwritten, the result comes back', () => {
    const run = modernApp();
    const { app, host } = run;
    const before = app.settings.bytes.slice();
    app.startMatch({ players: 2, mode: 0, levels: [4, 7], roundsToWin: 2 });
    toPlay(app);
    const g = app.state as TheGame;
    // player 0 is the left field (pg[1], the original's player 1), player 1 the right one (pg[0])
    expect(g.level2).toBe(4);
    expect(g.level).toBe(7);
    expect(g.pg[1].capsule.key).toEqual([PAD_SCAN, PAD_SCAN + 1, PAD_SCAN + 2, PAD_SCAN + 3, PAD_SCAN + 4]);
    expect(g.pg[0].capsule.key[0]).toBe(PAD_SCAN + 5);
    expect(g.pg[0].joystick).toBe(null);
    const x0 = g.pg[1].capsule.x;
    const x1 = g.pg[0].capsule.x;
    for (let i = 0; i < 6; i++) app.stepPads(pads(PAD.LEFT, 0));
    expect(g.pg[1].capsule.x).toBeLessThan(x0);
    expect(g.pg[0].capsule.x).toBe(x1);
    for (let i = 0; i < 6; i++) app.stepPads(pads(0, PAD.RIGHT));
    expect(g.pg[0].capsule.x).toBeGreaterThan(x1);
    // BACK pauses, for everybody
    app.stepPads(pads(0, PAD.BACK));
    expect(g.dlgPause).not.toBe(null);
    expect(app.paused()).toBe(true);
    app.stepPads(none);
    for (let i = 0; i < 40; i++) app.stepPads(none);
    // CONFIRM on RETURN TO GAME
    app.stepPads(pads(PAD.CONFIRM));
    for (let i = 0; i < 40; i++) app.stepPads(none);
    expect(g.dlgPause).toBe(null);
    expect(app.paused()).toBe(false);
    // play it out
    const bots = new Bots(2, 11);
    stepUntilResult(run, 60 * 60 * 30, (f) => bots.next(f));
    const r = run.results.at(-1)!;
    expect(r.reason).toBe('end');
    expect(r.setup).toEqual({ players: 2, mode: 0, levels: [4, 7], roundsToWin: 2 });
    expect(Math.max(...r.wins)).toBe(2);
    expect(r.wins[r.winner]).toBe(2);
    expect(app.state?.getId()).toBe(STATE_MODERN);
    expect(host.saved['Settings.dat']).toBeUndefined();
    expect(app.settings.bytes).toEqual(before);
  });

  it('EXIT TO MAIN MENU and EXIT GAME of the pause panel go back to the modern menus', () => {
    for (const [downs, reason] of [
      [1, 'exit'],
      [2, 'quit'],
    ] as const) {
      const run = modernApp();
      run.app.startMatch({ players: 1, mode: 0, levels: [1], roundsToWin: 3 });
      toPlay(run.app);
      run.app.stepPads(pads(PAD.BACK));
      for (let i = 0; i < 30; i++) run.app.stepPads(none);
      for (let k = 0; k < downs; k++) {
        run.app.stepPads(pads(PAD.DOWN));
        run.app.stepPads(none);
      }
      run.app.stepPads(pads(PAD.CONFIRM));
      stepUntilResult(run, 300);
      expect(run.results.at(-1)!.reason).toBe(reason);
      expect(run.app.quitRequested).toBe(false);
      expect(run.app.state?.getId()).toBe(STATE_MODERN);
    }
  });

  it('one player: the score comes back and goes into the best scores as the original\'s name entry writes it', () => {
    const run = modernApp();
    const { app, host } = run;
    // a score above the 10th row, and the same written by the original's menu
    const result: MatchResult = { reason: 'end', setup: { players: 1, mode: 0, levels: [3], roundsToWin: 3 }, score: 650, level: 4, reached: 4, wins: [], winner: -1 };
    expect(app.bestRank(result)).toBe(4);
    const st = new Settings();
    st.bytes.set(app.settings.bytes);
    expect(app.recordBest(result, 'ERWIN')).toBe(4);
    expect(app.bestScores().map((b) => b.score)).toEqual([1000, 900, 800, 700, 650, 600, 500, 400, 300, 200]);
    expect(app.bestScores()[4]).toEqual({ name: 'ERWIN', score: 650, level: 4 });
    expect(app.bestScores()[5].name).toBe('CAPMAN');
    expect(app.lastNameTyped()).toBe('ERWIN');
    expect(host.saved['Settings.dat']).toBeDefined();
    // a time challenge time: lower is better; no name: the original's placeholder
    const t: MatchResult = { ...result, setup: { ...result.setup!, mode: 1 }, score: 61234, level: 2 };
    expect(app.recordBest(t, null)).toBe(0);
    expect(app.bestTimes(2)[0]).toEqual({ name: app.text(0x2c), ms: 61234 });
    expect(app.bestTimes(2)[1].ms).toBe(3600000);
    // nothing for a game left by the pause panel, nor for a two-player match
    expect(app.bestRank({ ...result, setup: { ...result.setup!, players: 2 } })).toBe(-1);
    expect(app.bestRank({ ...result, level: 0 })).toBe(-1);
  });

  it('a one-player game ends with its score and level, the interlude after level 20 included', () => {
    const run = modernApp();
    run.app.startMatch({ players: 1, mode: 0, levels: [20], roundsToWin: 3 });
    toPlay(run.app);
    const g = run.app.state as TheGame;
    g.pg[0].score = 12345;
    // the level is cleared (as the cheat key 1 of the original does)
    g.pg[0].blueCount = g.pg[0].redCount = g.pg[0].yellowCount = 0;
    for (let i = 0; i < 120 && !g.dlgDone; i++) run.app.stepPads(none);
    expect(g.dlgDone).not.toBe(null);
    // the interlude, then level 21 with the score carried over
    let n = 0;
    while (n < 3000 && !((run.app.state as TheGame).level === 21 && run.app.state?.getId() === STATE_GAME)) {
      run.app.stepPads(n % 30 === 0 ? pads(PAD.CONFIRM) : none);
      n++;
    }
    const g21 = run.app.state as TheGame;
    expect(g21.level).toBe(21);
    expect(g21.pg[0].score).toBe(12345);
    expect(run.app.settings.startLevel).toBe(1);
    expect(run.results).toHaveLength(1);
  });

  it('volumes and language as the original\'s menus set them', () => {
    const run = modernApp();
    const { app, host } = run;
    app.setVolumes(30, 70);
    expect(app.settings.volume).toBe(3000);
    expect(app.settings.musicVolume).toBe(7000);
    expect(app.volumes()).toEqual({ effects: 30, music: 70 });
    expect(host.saved['Settings.dat']).toEqual(app.settings.save());
    app.setVolumes(0, 0);
    expect(app.soundStarted).toBe(false);
    app.setVolumes(10, 0);
    expect(app.soundStarted).toBe(true);
    expect(app.setLanguage(4)).toBe(true);
    expect(app.languageIndex()).toBe(4);
    expect(host.saved['Languages/lang.cfg']).toEqual(new Uint8Array([4, 0, 0, 0]));
    expect(app.languageNames()).toHaveLength(7);
    expect(app.setLanguage(9)).toBe(false);
  });

  it('the menu music while idle: off by default, on at once when asked', () => {
    const run = modernApp();
    const m = run.app.sound[21];
    for (let i = 0; i < 10; i++) run.app.stepPads(none);
    expect(m.isPlaying(0)).toBe(0);
    run.app.setMenuMusic(true, true);
    expect(m.isPlaying(0)).toBe(1);
    run.app.setMenuMusic(false);
    expect(m.isPlaying(0)).toBe(0);
  });

  it('the same seed and pads give the same game on two machines, whatever came before', () => {
    const a = modernApp();
    const b = modernApp();
    // b has idled longer, with the menu music on; a has its sound off
    b.app.setMenuMusic(true, true);
    a.app.setVolumes(0, 0);
    for (let i = 0; i < 777; i++) b.app.stepPads(none);
    const setup = { players: 2, mode: 0, levels: [5, 5], roundsToWin: 3, seed: 424242 } as const;
    a.app.startMatch(setup);
    b.app.startMatch(setup);
    const ba = new Bots(2, 5);
    const bb = new Bots(2, 5);
    for (let f = 0; f < 3000; f++) {
      a.app.stepPads(ba.next(f));
      b.app.stepPads(bb.next(f));
      if (a.app.checksum() !== b.app.checksum()) throw new Error(`apart at frame ${f}`);
    }
    expect(a.app.checksum()).toBe(b.app.checksum());
  });

  it('rollbacks with muted frames and syncSound calls do not change the game', () => {
    const a = modernApp();
    const b = modernApp();
    const setup = { players: 2, mode: 0, levels: [6, 6], roundsToWin: 9, seed: 77 } as const;
    a.app.startMatch(setup);
    b.app.startMatch(setup);
    const ba = new Bots(2, 8);
    const bb = new Bots(2, 8);
    const wrong = new Uint8Array([PAD.RIGHT | PAD.DOWN, PAD.CW]);
    for (let f = 0; f < 4000; f++) {
      const p = ba.next(f).slice();
      a.app.stepPads(p);
      if (f % 7 === 3) {
        // b: a mistaken prediction for 4 frames, rolled back and played again unheard, then heard again
        const s = b.app.saveState();
        b.app.syncSound();
        for (let k = 0; k < 4; k++) b.app.stepPads(wrong);
        b.app.loadState(s);
        b.app.syncSound();
        b.app.muted = true;
        b.app.stepPads(bb.next(f));
        b.app.muted = false;
        b.app.syncSound();
      } else {
        b.app.stepPads(bb.next(f));
        if (f % 3 === 0) b.app.syncSound();
      }
      if (a.app.checksum() !== b.app.checksum()) throw new Error(`apart at frame ${f}`);
    }
  });

  it('muted: the voices run, nothing reaches the output; syncSound starts what plays', () => {
    const run = modernApp();
    const heard = run.host.sounds.length;
    run.app.muted = true;
    run.app.setMenuMusic(true, true);
    expect(run.app.sound[21].isPlaying(0)).toBe(1);
    expect(run.host.sounds.length).toBe(heard);
    run.app.muted = false;
    run.app.syncSound();
    expect(run.host.sounds.length).toBe(heard + 1);
    expect(run.host.sounds.at(-1)![1]).toBe('play');
    run.app.syncSound();
    expect(run.host.sounds.length).toBe(heard + 1);
  });
});
