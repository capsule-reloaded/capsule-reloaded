// The corrected translations (switch `translations`, src/game/translations.ts): with the switch off every
// language file is read as the original reads it; with it on, the corrections replace their strings, use only
// letters of the game's font, and every text of the seven languages fits where the game draws it.

import { describe, expect, it } from 'vitest';
import type { CapsuleApp } from '../src/game/app.ts';
import { fixesFrom, LEGACY, ORIGINAL, RELOADED } from '../src/game/fixes.ts';
import { parseLines } from '../src/game/language.ts';
import { CapsuleMenu } from '../src/game/menu/capsuleMenu.ts';
import { reloadedText } from '../src/game/play/reloadedTexts.ts';
import type { TheGame } from '../src/game/play/theGame.ts';
import { LANGUAGE_NAMES, OWNERS_NOTE, ROUND_COMPLETE, roundCompleteText, TRANSLATIONS } from '../src/game/translations.ts';
import { startSession } from '../tools/lib/node-host.ts';

const LANGUAGES = [0, 1, 2, 3, 4, 5, 6];

/** The application with its data loaded and the corrections `fixes` on. */
function appWith(fixes: string): CapsuleApp {
  const { app } = startSession({ name: 'translations', seed: 1, settings: 'tools/ref/settings/menu-default.dat', steps: [['wait', 100000]] }, { fixes: fixesFrom(fixes) });
  app.loadAll();
  return app;
}

/** The strings of language `n` as its file has them. */
function fileStrings(app: CapsuleApp, n: number): string[] {
  return parseLines(app.assets.files[`Languages/language${n}.txt`]).map((s) => s.split('|').join('\n'));
}

describe('translations: the original translations corrected', () => {
  it('is on in the 2008 mode and in Reloaded, off for the recordings of the original', () => {
    expect(ORIGINAL.translations).toBe(false);
    expect(LEGACY.translations).toBe(true);
    expect(RELOADED.translations).toBe(true);
  });

  it('switch off: every string and every language name as the files have them', () => {
    const app = appWith('none');
    expect(app.language.names).toEqual(parseLines(app.assets.files['Languages/lang.txt']));
    for (const n of LANGUAGES) {
      app.language.loadStrings(n);
      expect(app.language.strings).toEqual(fileStrings(app, n));
    }
  });

  it('switch on: the corrections replace their strings, every other string stays, Finnish and English are not changed', () => {
    const app = appWith('translations');
    expect(TRANSLATIONS[0]).toBeUndefined();
    expect(TRANSLATIONS[1]).toBeUndefined();
    const names = parseLines(app.assets.files['Languages/lang.txt']);
    expect(app.language.names).toEqual(names.map((name, i) => LANGUAGE_NAMES[i] ?? name));
    expect(app.language.getLanguageName(5)).toBe('ESPAÑOL');
    let replaced = 0;
    for (const n of LANGUAGES) {
      app.language.setLanguage(n);
      const file = fileStrings(app, n);
      expect(app.language.strings.length).toBe(file.length);
      for (let i = 0; i < file.length; i++) {
        const corrected = TRANSLATIONS[n]?.[i];
        expect(app.language.get(i), `language ${n}, string ${i}`).toBe(corrected ?? file[i]);
        if (corrected !== undefined) {
          expect(corrected, `language ${n}, string ${i}: a correction that changes nothing`).not.toBe(file[i]);
          replaced++;
        }
      }
    }
    expect(replaced).toBe(Object.values(TRANSLATIONS).reduce((sum, t) => sum + Object.keys(t).length, 0));
  });

  it('writes the corrections in capitals, with letters the font has (no ¡ or ¿: the Spanish texts have no exclamation marks)', () => {
    const app = appWith('translations,centredTexts');
    const texts = [
      ...Object.values(TRANSLATIONS).flatMap((t) => Object.values(t)),
      ...Object.values(LANGUAGE_NAMES),
      ...Object.values(ROUND_COMPLETE),
      ...LANGUAGES.map((n) => reloadedText('DRAW', n)),
    ];
    for (const text of texts) {
      expect(text, text).toBe(text.toUpperCase().replace('{N}', '{n}'));
      for (const ch of text.replace(/\{n\}/g, '').replace(/ /g, '')) {
        expect(ch.charCodeAt(0), `"${ch}" of "${text}"`).toBeLessThan(256);
        // `seen`: the first and one past the last column with a pixel of the character's glyph ([0, 0]: none)
        expect(app.font.seen[ch.charCodeAt(0)][1], `"${ch}" of "${text}" has no glyph in font.gif`).toBeGreaterThan(0);
      }
    }
    for (const t of Object.values(TRANSLATIONS[5])) expect(t).not.toMatch(/[!¡?¿]/);
  });

  it('ROUND n COMPLETE agrees with the feminine words for round in French and Spanish', () => {
    expect(roundCompleteText(4, 3)).toBe('MANCHE 3 ACHEVÉE');
    expect(roundCompleteText(5, 12)).toBe('RONDA 12 COMPLETADA');
    for (const n of [0, 1, 2, 3, 6]) expect(roundCompleteText(n, 3)).toBeUndefined();
  });

  it('shows it in the dialog at the end of a two-player round, and the original line with the switch off', () => {
    const lines = (fixes: string, language: number): string[] => {
      const s = startSession(
        { name: 'translations', seed: 5, steps: [], enterGame: { frame: 443, players: 2, mode: 0, startLevel: 1, p1Level: 1, p2Level: 1, roundsToWin: 3 } },
        { fixes: fixesFrom(fixes) },
      );
      s.app.language.setLanguage(language);
      const game = s.app.state as unknown as TheGame & { winsP1: number; winsP2: number; roundWinner: number };
      game.winsP1 = 1;
      game.winsP2 = 1;
      game.roundWinner = 1;
      const drawn: string[] = [];
      const original = CapsuleMenu.prototype.drawLineTop;
      CapsuleMenu.prototype.drawLineTop = function (this: CapsuleMenu, str: string, x: number, row: number, fill = 0) {
        drawn.push(str);
        original.call(this, str, x, row, fill);
      };
      try {
        game.showLevelComplete();
      } finally {
        CapsuleMenu.prototype.drawLineTop = original;
      }
      return drawn;
    };
    expect(lines('none', 4)).toEqual(['PARTIE 2 ACHEVÉ', 'FÉLICITATIONS 2', '1 - GAGNE - 1']);
    expect(lines('translations', 4)).toEqual(['MANCHE 2 ACHEVÉE', 'FÉLICITATIONS JOUEUR 2', '1 - VICTOIRES - 1']);
    expect(lines('translations', 5)).toEqual(['RONDA 2 COMPLETADA', 'FELICITACIONES JUGADOR 2', '1 - TRIUNFOS - 1']);
    expect(lines('translations', 6)).toEqual(['ROUND 2 COMPLETATO', 'CONGRATULAZIONI GIOCATORE 2', '1 - VITTORIE - 1']);
  });
});

describe('translations: every text of the seven languages fits where it is drawn', () => {
  type Texts = (t: (i: number) => string, n: number) => string[];
  const ids =
    (...list: number[]): Texts =>
    (t) =>
      list.map(t);
  /**
   * Texts centred on a panel `width` pixels wide (its border 24 pixels), `plus3` for the game's DrawTextCentered,
   * which adds 3 pixels: what is seen of each text must stay inside the border, centred the original's
   * way (the 2008 mode) and with `centredTexts` (Reloaded).
   */
  const CENTRED: [string, number, boolean, Texts][] = [
    ['the boxes of one player (NEXT, SCORE, LEVEL, SPEED)', 170, true, ids(0, 1, 2, 3, 4, 5, 38, 39, 40)],
    ['the NEXT boxes of two players', 150, true, ids(0)],
    [
      'the dialogs (GET READY, GAME OVER, LEVEL COMPLETE, the pause menu)',
      350,
      false,
      (t, n) => [
        t(7), t(9), t(11), t(12), t(45), t(16), t(20), t(22),
        `${t(8)} 2`, `3 ${t(10)} 3`, `${t(39)} 25`, `${t(39)} 25 ${t(66)}`, roundCompleteText(n, 9) ?? `${t(67)} 9 ${t(66)}`,
        `${t(67)} 9`, `20 - ${t(39)} - 20`, reloadedText('DRAW', n),
      ],
    ],
    ['the menus (their hints and titles)', 552, false, (t) => [...[16, 17, 18, 19, 20, 21, 22, 23, 49, 64].map(t), `${t(63)}: 2.0`]],
    ['the ABOUT screen, who Capsule Reloaded is made for', 552, false, (_t, n) => [...(OWNERS_NOTE[n] ?? OWNERS_NOTE[0])]],
    ['the tables of best scores and times, and the name entry', 580, false, (t) => [t(41), `${t(43)} 20`, t(45), t(46), t(20), t(17), t(19)]],
    ['the controls and the best times', 648, false, ids(48, 42, 16, 17)],
  ];
  /**
   * Texts drawn from x up to the next thing on their line, 2 pixels clear of it (8 before a number, 10 before a
   * two-player value): [where, room in pixels, texts]
   */
  const FROM_LEFT: [string, number, Texts][] = [
    ['the labels of the two-player panels (x 25; the value at x 135)', 100, ids(3, 6, 38, 40)],
    // as far from the border as the original's widest (TILLBAKA TILL SPELET, POISTU PÄÄVALIKKOON)
    ['the items of the pause menu (x 80; the border at 326)', 220, ids(13, 14, 15)],
    ['the items of the menus (x 80; the border at 528)', 446, (t) => [...[24, 41, 26, 27, 28, 29, 30, 31, 32, 47, 48, 49].map(t)]],
    ['the keys of the controls screen (x 55; the key names at x 400)', 337, ids(53, 54, 55, 56, 57, 58, 59, 60, 61, 62)],
    ['the NAME column of the tables (x 55; SCORE at x 380)', 317, ids(37)],
    ['the SCORE column of the tables (x 380; LEVEL at x 480)', 98, ids(38)],
    ['the LEVEL column of the tables (x 480; the border at 556)', 74, ids(39)],
    ['the TIME column of the tables of a level (x 380; the border at 556)', 174, ids(40)],
    ['the LEVEL column of the best times (x 55; NAME at x 125)', 68, ids(39)],
    ['the NAME column of the best times (x 125; TIME at x 400)', 267, ids(37)],
  ];
  /** The labels of the sliders: centred on the 552-pixel panel, clear of the border and of the slider's number at x 480. */
  const SLIDER_LABELS = [33, 34, 35, 36, 51, 52];

  it('fits every text of the seven languages, with the corrections', () => {
    const app = appWith('translations,centredTexts');
    const font = app.font;
    const problems: string[] = [];
    for (const n of LANGUAGES) {
      app.language.loadStrings(n);
      const t = (i: number) => app.language.get(i);
      for (const [where, width, plus3, texts] of CENTRED) {
        for (const str of texts(t, n)) {
          const [a, b] = font.seenSpan(str);
          const original = (width >> 1) - (font.textWidth(str) >> 1) + (plus3 ? 3 : 0);
          const centred = (width >> 1) - ((a + b) >> 1);
          for (const x of [original, centred]) if (x + a < 24 || x + b > width - 24) problems.push(`language ${n}, ${where}: "${str}" from ${x + a} to ${x + b}`);
        }
      }
      for (const [where, room, texts] of FROM_LEFT) {
        for (const str of texts(t, n)) {
          const [, b] = font.seenSpan(str);
          if (b > room) problems.push(`language ${n}, ${where}: "${str}" is ${b} pixels, ${room} at most`);
        }
      }
      for (const name of app.language.names) if (font.seenSpan(name)[1] > 448) problems.push(`language name "${name}"`);
      for (const i of SLIDER_LABELS) {
        const str = t(i);
        const [a, b] = font.seenSpan(str);
        for (const x of [276 - (font.textWidth(str) >> 1), 276 - ((a + b) >> 1)]) if (x + a < 34 || x + b > 470) problems.push(`language ${n}, slider label "${str}" from ${x + a} to ${x + b}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('the original has texts that do not fit: French, Italian and Spanish texts cross the border of their box, the Italian DROP runs under its key name', () => {
    const app = appWith('centredTexts');
    const font = app.font;
    const seen = (n: number, i: number) => {
      app.language.loadStrings(n);
      return font.seenSpan(app.language.get(i))[1];
    };
    // the inside of a one-player box is 122 pixels wide
    expect(seen(4, 1)).toBeGreaterThan(122); // MEILLEUR SCORE
    expect(seen(4, 4)).toBeGreaterThan(122); // VITESSE SUIVANTE
    expect(seen(6, 4)).toBeGreaterThan(122); // VELOCITÀ SEGUENTE
    expect(seen(5, 1)).toBeGreaterThan(122); // La mejor cuenta
    expect(seen(6, 55)).toBeGreaterThan(345); // GIOCATORE 1, GOCCIA PIÙ VELOCEMENTE:
  });
});
