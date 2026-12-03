// Three and four players (src/game/play/partyGame.ts): the same game from the same pads, the ends of a round
// (a field cleared, fields full, the last one left, draws), teasing capsules in turn, rounds to win, the wide
// picture, and texts that fit in every language.

import { describe, expect, it } from 'vitest';
import type { CapsuleApp } from '../src/game/app.ts';
import { ORIGINAL, RELOADED } from '../src/game/fixes.ts';
import { PAD, PARTY_H, PARTY_W, STATE_MODERN, type MatchSetup } from '../src/game/modern.ts';
import type { PartyGame } from '../src/game/play/partyGame.ts';
import { PG_COMPLETE, PG_OVER, PG_PLAYING, type Playground } from '../src/game/play/playground.ts';
import { WALL } from '../src/game/play/capsuleSprite.ts';
import { reloadedText } from '../src/game/play/reloadedTexts.ts';
import { frameHash } from '../tools/lib/node-host.ts';
import { Bots, modernApp, stepUntilResult } from '../tools/dev/modern-kit.ts';

const none = new Uint8Array(4);
const confirm = new Uint8Array([PAD.CONFIRM]);

function party(setup: Partial<MatchSetup> & { players: 3 | 4 }, fixes = RELOADED): { app: CapsuleApp; game: PartyGame; run: ReturnType<typeof modernApp> } {
  const run = modernApp({ fixes });
  run.app.startMatch({ mode: 0, levels: [1, 1, 1, 1], roundsToWin: 3, ...setup });
  return { app: run.app, game: run.app.state as PartyGame, run };
}

/** Steps (CONFIRM now and then) until every field plays. */
function toPlay(app: CapsuleApp, g: PartyGame): void {
  for (let i = 0; i < 900; i++) {
    if (!g.hasDialog() && g.fields.every((f) => f.state === PG_PLAYING)) return;
    app.stepPads(i % 15 === 5 ? confirm : none);
  }
  throw new Error('the round did not start');
}

function clear(f: Playground): void {
  f.blueCount = f.redCount = f.yellowCount = 0;
}

/** The field is full: a mark in its top row (as a capsule that rests in the hidden rows leaves). */
function fill(f: Playground): void {
  f.setCell(6, 0, WALL);
}

/** Steps until the round's panel is up; returns the frames. */
function toPanel(app: CapsuleApp, g: PartyGame, max = 60): number {
  let n = 0;
  while (n < max && !g.dlgDone && !g.dlgOver) {
    app.stepPads(none);
    n++;
  }
  return n;
}

describe('3 and 4 players', () => {
  it('the same pads give the same game, frame for frame (3 and 4 players)', () => {
    for (const players of [3, 4] as const) {
      const a = party({ players, levels: [2, 4, 6, 8], seed: 99 });
      const b = party({ players, levels: [2, 4, 6, 8], seed: 99 });
      const ba = new Bots(players, 4);
      const bb = new Bots(players, 4);
      for (let f = 0; f < 2500; f++) {
        a.app.stepPads(ba.next(f));
        b.app.stepPads(bb.next(f));
        if (a.app.checksum() !== b.app.checksum()) throw new Error(`${players} players: apart at frame ${f}`);
      }
      expect(frameHash(a.app.backBuffer)).toBe(frameHash(b.app.backBuffer));
    }
  });

  it('the picture is 1440 x 810 during the match, 800 x 600 before and after', () => {
    const { app, game, run } = party({ players: 4, roundsToWin: 1 });
    expect(app.backBuffer.width).toBe(PARTY_W);
    expect(app.backBuffer.height).toBe(PARTY_H);
    toPlay(app, game);
    clear(game.fields[2]);
    toPanel(app, game);
    expect(game.dlgOver).not.toBe(null);
    stepUntilResult(run, 600, (f) => (f % 20 === 10 ? confirm : none));
    expect(app.state?.getId()).toBe(STATE_MODERN);
    expect(app.backBuffer.width).toBe(800);
    expect(app.backBuffer.height).toBe(600);
    expect(run.results.at(-1)!.winner).toBe(2);
    expect(run.results.at(-1)!.wins).toEqual([0, 0, 1, 0]);
  });

  it('a field cleared wins the round, after the six frames the others have', () => {
    const { app, game } = party({ players: 3 });
    toPlay(app, game);
    clear(game.fields[1]);
    app.stepPads(none);
    expect(game.endedAs).toEqual([0, PG_COMPLETE, 0]);
    expect(game.dlgDone).toBe(null);
    const n = toPanel(app, game);
    expect(n).toBe(6);
    expect(game.wins).toEqual([0, 1, 0]);
    expect(game.roundWinner).toBe(1);
    // the others stand still
    expect(game.fields[0].state).toBe(PG_OVER);
    // the next round, one level higher
    for (let i = 0; i < 200 && game.dlgDone; i++) app.stepPads(i % 15 === 5 ? confirm : none);
    expect(game.levels).toEqual([2, 2, 2]);
    expect(game.endedAs).toEqual([0, 0, 0]);
  });

  it('full fields are out; the last one left wins the round', () => {
    const { app, game } = party({ players: 4 });
    toPlay(app, game);
    fill(game.fields[0]);
    for (let i = 0; i < 30; i++) app.stepPads(none);
    expect(game.endedAs).toEqual([PG_OVER, 0, 0, 0]);
    expect(game.dlgDone).toBe(null);
    // an out field does not pause and stands still; the others play on
    expect(game.fields[1].state).toBe(PG_PLAYING);
    fill(game.fields[3]);
    for (let i = 0; i < 30; i++) app.stepPads(none);
    expect(game.dlgDone).toBe(null);
    fill(game.fields[1]);
    app.stepPads(none);
    expect(toPanel(app, game)).toBe(6);
    expect(game.wins).toEqual([0, 0, 1, 0]);
  });

  it('ends that come together: two fields cleared is a draw, played again at the same levels', () => {
    const { app, game } = party({ players: 4, levels: [3, 4, 5, 6] });
    toPlay(app, game);
    clear(game.fields[0]);
    app.stepPads(none);
    app.stepPads(none);
    // within the six frames
    clear(game.fields[3]);
    toPanel(app, game);
    expect(game.roundDrawn).toBe(true);
    expect(game.wins).toEqual([0, 0, 0, 0]);
    for (let i = 0; i < 200 && game.dlgDone; i++) app.stepPads(i % 15 === 5 ? confirm : none);
    expect(game.levels).toEqual([3, 4, 5, 6]);
    expect(game.roundDrawn).toBe(false);
  });

  it('ends that come together: the last two fields full together is a draw; one cleared and one full, the cleared one wins', () => {
    {
      const { app, game } = party({ players: 3 });
      toPlay(app, game);
      fill(game.fields[0]);
      for (let i = 0; i < 20; i++) app.stepPads(none);
      fill(game.fields[1]);
      fill(game.fields[2]);
      app.stepPads(none);
      toPanel(app, game);
      expect(game.roundDrawn).toBe(true);
    }
    {
      const { app, game } = party({ players: 3 });
      toPlay(app, game);
      fill(game.fields[0]);
      for (let i = 0; i < 20; i++) app.stepPads(none);
      // field 1 full leaves field 2 alone; field 2 clears within the six frames: it wins (as with two players)
      fill(game.fields[1]);
      app.stepPads(none);
      clear(game.fields[1]);
      clear(game.fields[2]);
      toPanel(app, game);
      expect(game.roundDrawn).toBe(false);
      expect(game.wins).toEqual([0, 0, 1]);
    }
  });

  it('without drawnRounds the first end that decides, in field order, decides', () => {
    const { app, game } = party({ players: 3 }, { ...RELOADED, drawnRounds: false });
    toPlay(app, game);
    clear(game.fields[2]);
    clear(game.fields[1]);
    app.stepPads(none);
    expect(game.dlgDone ?? game.dlgOver).not.toBe(null);
    expect(game.wins).toEqual([0, 1, 0]);
  });

  it('teasing capsules go to the next opponent still playing, each combo to the one after', () => {
    for (const fixes of [RELOADED, ORIGINAL]) {
      const { app, game } = party({ players: 4 }, fixes);
      toPlay(app, game);
      const f = game.fields;
      const teasers = () => f.map((x) => x.pendingTeasers);
      // player 3 kills 5 bugs with one capsule: 3 teasing capsules for player 4
      f[2].killCounter = 5;
      app.stepPads(none);
      expect(teasers()).toEqual([0, 0, 0, 3]);
      // the combo ends (its next capsule), the next combo goes to player 1, then 2, then 4 again
      f[2].killCounter = 0;
      app.stepPads(none);
      for (const x of f) x.pendingTeasers = 0;
      f[2].killCounter = 3;
      app.stepPads(none);
      expect(teasers()).toEqual([1, 0, 0, 0]);
      f[2].killCounter = 0;
      app.stepPads(none);
      for (const x of f) x.pendingTeasers = 0;
      // player 2 is out: skipped
      fill(f[1]);
      for (let i = 0; i < 3; i++) app.stepPads(none);
      f[2].killCounter = 4;
      app.stepPads(none);
      expect(teasers()).toEqual([0, 0, 0, 2]);
      if (fixes === RELOADED) {
        // `teasingOnce`: the same combo going on sends only what is new, to the same player
        f[2].killCounter = 6;
        app.stepPads(none);
        expect(teasers()).toEqual([0, 0, 0, 4]);
      }
    }
  });

  it('a match of random play ends with a winner who has the rounds to win', () => {
    const { run } = party({ players: 3, roundsToWin: 2, levels: [6, 6, 6] });
    const bots = new Bots(3, 31);
    stepUntilResult(run, 60 * 60 * 30, (f) => bots.next(f));
    const r = run.results.at(-1)!;
    expect(r.reason).toBe('end');
    expect(r.wins[r.winner]).toBe(2);
    expect(r.setup!.players).toBe(3);
  });

  it('BACK pauses every field still in the round; EXIT TO MAIN MENU ends the match', () => {
    const { app, game, run } = party({ players: 3 });
    toPlay(app, game);
    fill(game.fields[1]);
    for (let i = 0; i < 5; i++) app.stepPads(none);
    app.stepPads(new Uint8Array([0, 0, PAD.BACK]));
    expect(game.dlgPause).not.toBe(null);
    expect(game.fields.map((f) => f.stars !== null)).toEqual([true, false, true]);
    for (let i = 0; i < 30; i++) app.stepPads(none);
    app.stepPads(new Uint8Array([PAD.DOWN]));
    app.stepPads(none);
    app.stepPads(new Uint8Array([0, PAD.CONFIRM]));
    stepUntilResult(run, 300);
    expect(run.results.at(-1)!.reason).toBe('exit');
  });

  it('every text fits where it is drawn, in all 7 languages', () => {
    const { app, game } = party({ players: 4 });
    const font = app.font;
    for (let lang = 0; lang < 7; lang++) {
      app.setLanguage(lang);
      const t = (i: number) => app.text(i);
      for (const s of [reloadedText('PLAYER', lang) + ' 4', reloadedText('PLAYER_WINS', lang).replace('#', '4'), t(0x0a)]) {
        for (const ch of s) if (ch !== " ") expect(font.hasGlyph(ch.charCodeAt(0)), `${ch} of ${s}`).toBe(true);
      }
      // top panel: name and rounds won in 166 pixels, NEXT in 98
      expect(font.textWidth(reloadedText('PLAYER', lang) + ' 4')).toBeLessThanOrEqual(166);
      expect(font.textWidth(t(0x0a).replace(/^[\s-]+|[\s-]+$/g, '') + ' 9')).toBeLessThanOrEqual(166);
      expect(font.textWidth(t(0x00))).toBeLessThanOrEqual(122);
      // bottom panel: label from x + 30, value up to 8 digits ending at x + 306
      for (const i of [0x26, 0x06, 0x03, 0x28]) expect(font.textWidth(t(i)) + font.textWidth('00000000')).toBeLessThanOrEqual(306 - 30 - 8);
      // GAME OVER in its panel (192 inside), the round panel within 800
      expect(font.textWidth(t(0x07))).toBeLessThanOrEqual(192);
      expect(font.textWidth(reloadedText('PLAYER_WINS', lang)) + 80).toBeLessThanOrEqual(800);
    }
    expect(game.fields).toHaveLength(4);
  });
});
