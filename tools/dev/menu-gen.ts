// Writes the reference scripts of the menus that are long sequences of "key, wait" steps, and the Settings.dat
// files that menu and scene scripts start from:
//
//   node tools/dev/menu-gen.ts
//
//   tools/ref/settings/menu-*.dat        (tables and values a script needs to find at start-up)
//   tools/ref/scripts/menu-tour-<language>.json, menu-played, menu-max, menu-silent, menu-exit, menu-repeat,
//   menu-name-*
//
// The other menu-* and scene-* scripts are written by hand. A script is recorded on the original with
// tools/ref/rig.py and replayed on the remake with tools/dev/replay.ts.
//
// The name-entry scripts play a game first. The remake can skip it: their "enterState" line (see
// tools/lib/enter-state.ts) is not made here but taken from the recording afterwards
// (node tools/dev/find-enter.ts <name>) and kept when the script is written again.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { S, Settings } from '../../src/game/settings.ts';
import { ROOT } from '../lib/node-host.ts';

type Step = (string | number | (string | number)[])[];

const scriptPath = (name: string) => join(ROOT, 'tools', 'ref', 'scripts', name + '.json');
const settingsPath = (name: string) => join(ROOT, 'tools', 'ref', 'settings', name + '.dat');

/** Writes a script: one line of the file per element of `lines`. `first` are steps before all others (peeks). */
function script(name: string, seed: number, settings: string, about: string, lines: Step[][], first: Step[] = []): void {
  let enter = '';
  try {
    const m = /\n  "enterState": \{[^\n]*\},/.exec(readFileSync(scriptPath(name), 'utf8'));
    if (m) enter = m[0];
  } catch {
    // a new script
  }
  const line = (l: Step[]) => '    ' + l.map((s) => JSON.stringify(s)).join(', ');
  const body = [...first.map((s) => '    ' + JSON.stringify(s).replace(/,/g, ', ')), ...lines.map(line)].join(',\n');
  writeFileSync(
    scriptPath(name),
    `{ "name": "${name}", "seed": ${seed}, "settings": "${settings}", "hookedKeys": true,${enter}\n  "about": "${about}",\n  "steps": [\n${body}\n  ] }\n`,
  );
}

/** A key press, then `wait` frames (45: long enough for a panel to close and the next one to open). */
const T = (key: string, wait = 45): Step[] => [['tap', key], ['wait', wait]];
const D = (n = 1): Step[] => Array.from({ length: n }, () => T('DOWN', 8)).flat();
const U = (n = 1): Step[] => Array.from({ length: n }, () => T('UP', 8)).flat();
const go = (shot: string): Step[] => [...T('RETURN'), ['shot', shot]];
const esc = (n = 1): Step[] => Array.from({ length: n }, () => T('ESCAPE')).flat();
const type = (text: string): Step[] => [['text', text], ['wait', 4]];
const C = (code: number): Step[] => [['char', code], ['wait', 3]];

// ============================================================================================ settings

function put(s: Settings, off: number, text: string): void {
  for (let i = 0; i < text.length; i++) s.bytes[off + i] = text.charCodeAt(i) & 0xff;
  s.bytes[off + text.length] = 0;
}

function writeSettings(): void {
  // the defaults, as the game writes them at its first exit: a later run
  writeFileSync(settingsPath('menu-default'), new Settings().save());

  // tables that have been played into
  const b = new Settings();
  const names = ['ERWIN', 'abcdefghijklmnopqrstuvwx', 'ABCDEFGHIJKLMNOPQRSTUVWXY', 'J\xc4NI \xc5 \xd6', 'A', 'W W W', 'CAPMAN', 'x', '0123456789', 'LAST'];
  const scores = [4000000000, 2147483647, 99999, 5000, 4321, 0, 1000, 12, 5, 1];
  const levels = [25, 20, 13, 9, 7, 3, 1, 1, 200, 0];
  for (let r = 0; r < 10; r++) {
    put(b, b.scoreNameOffset(r), names[r]);
    b.setU32(b.scoreOffset(r), scores[r]);
    b.setU8(b.scoreLevelOffset(r), levels[r]);
  }
  const times = [1, 9, 10, 999, 1000, 59999, 60000, 599990, 3599999, 6000000];
  for (let l = 1; l <= 20; l++) {
    for (let r = 0; r < 10; r++) {
      if (l % 3 === 0) continue; // every third level keeps its defaults
      put(b, b.timeNameOffset(l, r), names[(r + l) % 10]);
      b.setU32(b.timeOffset(l, r), times[r] + (l - 1) * 1234 + (r > 0 ? r : 0));
    }
  }
  b.setU32(b.timeOffset(5, 0), 0); // the loader makes 3600000 of a 0
  b.volume = 3300;
  b.startLevel = 7;
  b.p1Level = 3;
  b.p2Level = 18;
  b.mode = 1;
  b.roundsToWin = 1;
  const keys = [0x4b, 0x1e, 0x4d, 0x20, 0x56, 0x00, 0x1d, 0xff, 0xb8, 0x29];
  for (let a = 0; a < 5; a++) for (let p = 0; p < 2; p++) b.setKey(a, p, keys[a * 2 + p]);
  writeFileSync(settingsPath('menu-played'), b.save());

  // every slider at its maximum: start level 20, five rounds to win, volume 100
  const c = new Settings();
  c.startLevel = 20;
  c.p1Level = 20;
  c.p2Level = 20;
  c.roundsToWin = 5;
  c.volume = 10000;
  writeFileSync(settingsPath('menu-max'), c.save());

  // silent (volume 0: the sound system is not started)
  const d = new Settings();
  d.volume = 0;
  writeFileSync(settingsPath('menu-silent'), d.save());

  // best scores among which a score of 620 comes ninth
  const e = new Settings();
  const rankScores = [5000, 4000, 3000, 2000, 1000, 900, 800, 700, 100, 50];
  const rankNames = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN'];
  for (let r = 0; r < 10; r++) {
    for (let i = 0; i < 25; i++) e.bytes[e.scoreNameOffset(r) + i] = i < rankNames[r].length ? rankNames[r].charCodeAt(i) : 0;
    e.setU32(e.scoreOffset(r), rankScores[r]);
    e.setU8(e.scoreLevelOffset(r), 10 - r);
  }
  writeFileSync(settingsPath('menu-rank'), e.save());
}

// ========================================================================================== the scripts

function writeTours(): void {
  const langs: [string, number, number][] = [['en', 0, 4], ['fi', 1, 7], ['sv', 2, 8], ['de', 3, 5], ['fr', 4, 6], ['es', 5, 9], ['it', 6, 10]];
  for (const [code, k, seed] of langs) {
    script(`menu-tour-${code}`, seed, 'fresh', `Every screen of the menu tree once, in language ${k} of the list (first run: chosen on the language list).`, [
      [['wait', 215], ...D(k), ['shot', 'lang'], ...go('main')],
      [...go('players'), ...go('mode'), ...go('level'), ...esc(2)],
      [...D(), ...go('rounds'), ...go('levels'), ...esc(3)],
      [...D(), ...go('scores'), ...go('times'), ...D(3), ...go('leveltimes'), ...T('RETURN'), ...esc(2)],
      [...D(2), ...go('settings'), ...go('volume'), ...esc(), ...D(), ...go('controls'), ...esc()],
      [...D(2), ...go('languages'), ...esc(2)],
      [...D(3), ...go('about'), ...T('RETURN'), ['shot', 'end']],
    ]);
  }
}

function writeScreens(): void {
  script('menu-played', 17, 'tools/ref/settings/menu-played.dat',
    'A later run (Settings.dat exists: the main menu comes first) with changed tables: best scores with long, short, lower-case and accented names, an empty row, scores above 2^31; best times of several levels; the stored values on the mode, level, rounds and volume screens; key names of unusual codes.', [
    [['wait', 184], ['every', 1, 'first', 24], ['wait', 7], ['shot', 'main']],
    [...D(), ...go('scores'), ...go('times'), ...go('level-1'), ...T('RETURN'), ...D(2), ...go('level-3'), ...T('RETURN'), ...D(4), ...go('level-5'), ...T('RETURN'), ...U(), ...go('level-20'), ...esc(3)],
    [...go('players'), ...go('mode'), ...go('level'), ...esc(2), ...D(), ...go('rounds'), ...go('levels'), ...esc(3)],
    [...D(2), ...go('settings'), ...go('volume'), ...esc(), ...D(), ...go('controls'), ...esc(2), ['shot', 'end']],
  ]);

  script('menu-max', 18, 'tools/ref/settings/menu-max.dat',
    'SETTINGS (three items, the cursor wraps over three) and LANGUAGES from there; the sliders at their maximum values; volume 100.', [
    [['wait', 215], ['shot', 'main'], ...D(2), ...go('settings'), ...D(3), ...U(), ['shot', 'settings-wrap'], ...go('languages'), ...esc()],
    [...go('volume'), ['down', 'RIGHT'], ['wait', 10], ['up', 'RIGHT'], ['down', 'LEFT'], ['wait', 30], ['up', 'LEFT'], ['wait', 5], ['shot', 'volume-85'], ...T('RETURN'), ...esc()],
    [...go('players'), ...go('mode'), ...go('level'), ['down', 'RIGHT'], ['wait', 10], ['up', 'RIGHT'], ['wait', 5], ['shot', 'level-20'], ...esc(2)],
    [...D(), ...go('rounds'), ...go('levels'), ...T('DOWN', 10), ['down', 'LEFT'], ['wait', 20], ['up', 'LEFT'], ['wait', 5], ['shot', 'levels-p2'], ...esc(3), ['shot', 'end']],
  ]);

  script('menu-silent', 19, 'tools/ref/settings/menu-silent.dat',
    'Volume 0 in Settings.dat: the sound system is off until the SOUND VOLUME screen starts it; the slider from 0 up, Enter, the menu with sound; then down to 0 again and Enter (sound off), and Esc from the volume screen after it was started once more.', [
    [['wait', 215], ['shot', 'main'], ...D(2), ...go('settings'), ...go('volume-0'), ['down', 'RIGHT'], ['wait', 60], ['up', 'RIGHT'], ['wait', 5], ['shot', 'volume-up'], ...T('RETURN')],
    [...D(), ...U(), ...go('volume-again'), ['down', 'LEFT'], ['wait', 70], ['up', 'LEFT'], ['wait', 5], ['shot', 'volume-down'], ...T('RETURN'), ...D(), ...U()],
    [...go('volume-third'), ...esc(), ...D(), ...esc(), ...D(), ['wait', 30], ['shot', 'end']],
  ]);

  script('menu-exit', 21, 'tools/ref/settings/menu-default.dat',
    'A later run with default settings: EXIT GAME, the fade to black, up to the frame before the one in which the game quits (frame 262: black; the rig cannot finish a recording once the game has gone).', [
    [['wait', 215], ['shot', 'main'], ...U(), ['tap', 'RETURN'], ['every', 1, 'exit', 30], ['shot', 'end']],
  ]);

  script('menu-repeat', 23, 'tools/ref/settings/menu-default.dat',
    'Held keys (the key-down messages Windows repeats): Enter held on the main menu for 20 frames runs through three screens to the level slider (one more frame would start the game); Esc held for 40 frames runs all the way back; Down held on the main menu.', [
    [['wait', 215], ['shot', 'main'], ['repeat', 'RETURN', 20], ['every', 2, 'enter', 30], ['shot', 'after-enter']],
    [['repeat', 'ESCAPE', 40], ['every', 2, 'esc', 30], ['shot', 'after-esc'], ['repeat', 'DOWN', 23], ['wait', 30], ['shot', 'after-down']],
    [['repeat', 'RETURN', 2], ['wait', 45], ['repeat', 'UP', 3], ['repeat', 'RETURN', 3], ['wait', 60], ['shot', 'end']],
  ]);
}

function writeNameEntries(): void {
  // the ring position of the particle emitter with every shot: "enterState" needs it
  const peek: Step[] = [['peek', 'particleNext', ['app', 7304], 4]];
  const defaults = 'tools/ref/settings/menu-default.dat';

  // A TIME CHALLENGE game of level 1 from the main menu, ended at once with the cheat key (the flag is on for
  // that key press only: the menu throws away the result of a game with the flag on). `modeDown` moves the
  // cursor from NORMAL to TIME CHALLENGE on the mode screen.
  const timeGame = (modeDown: boolean, tag: string): Step[] => [
    ...T('RETURN'), ...T('RETURN'), ...(modeDown ? D() : []), ...T('RETURN'), ['tap', 'RETURN'],
    ['wait', 100], ['tap', 'RETURN'], ['wait', 65], ['cheats', 1], ['tap', '1'], ['wait', 1], ['cheats', 0], ['wait', 200], ['shot', 'done' + tag], ['tap', 'RETURN'],
    ['every', 1, 'out' + tag, 40], ['wait', 20], ['shot', 'entry' + tag],
  ];

  script('menu-name-cheat', 39, defaults,
    'A TIME CHALLENGE level completed with the cheat flag left on: the menu throws the result away (no name entry, the main menu) and CHEATS ON stays on the screen; the best times of level 1 are unchanged.', [
    [['wait', 215], ...timeGame(true, '').filter((s) => !(s[0] === 'cheats' && s[1] === 0))],
    [...D(), ...T('RETURN'), ...T('RETURN'), ...T('RETURN'), ['shot', 'level-1'], ...esc(3), ['shot', 'end']],
  ], peek);

  script('menu-name-time', 34, defaults,
    'Name entry after a TIME CHALLENGE level (completed with the cheat key): typing, Backspace, more than 25 characters, Up / Down, Enter; then the name in the best times of level 1.', [
    [['wait', 215], ...timeGame(true, '')],
    [...type('Erwin M'), ['shot', 'typed'], ...T('BACK', 3), ...T('BACK', 3), ['shot', 'erased'], ...type(' the 1st of 25 characters and more'), ['shot', 'full'], ...T('UP', 5), ...T('DOWN', 5)],
    [['tap', 'RETURN'], ['every', 1, 'accept', 30], ['wait', 20], ['shot', 'main']],
    [...D(), ...T('RETURN'), ...T('RETURN'), ['shot', 'times'], ...T('RETURN'), ['shot', 'level-1'], ...esc(3), ['shot', 'end']],
  ], peek);

  script('menu-name-esc', 35, defaults,
    'Name entry left with Esc after typing: the row keeps NAMELESS (in the table of best times afterwards).', [
    [['wait', 215], ...timeGame(true, '')],
    [...type('gone'), ['shot', 'typed'], ['tap', 'ESCAPE'], ['every', 1, 'cancel', 30], ['wait', 20], ['shot', 'main']],
    [...D(), ...T('RETURN'), ...T('RETURN'), ...T('RETURN'), ['shot', 'level-1'], ...esc(3), ['shot', 'end']],
  ], peek);

  script('menu-name-again', 36, defaults,
    'Two TIME CHALLENGE games in one run: the second name entry starts with the name typed at the first; Enter at once keeps it; the table of level 1 then has both rows.', [
    [['wait', 215], ...timeGame(true, '-1'), ...type('AB'), ...T('RETURN'), ['shot', 'main-1']],
    [...timeGame(false, '-2'), ['shot', 'prefilled'], ...T('BACK', 3), ...type('c d'), ['shot', 'typed'], ['tap', 'RETURN'], ['every', 1, 'accept', 30], ['wait', 20]],
    [...D(), ...T('RETURN'), ...T('RETURN'), ...T('RETURN'), ['shot', 'level-1'], ...esc(3), ['shot', 'end']],
  ], peek);

  // NORMAL mode: the game of the script game-over-b (played by the game area's planner: 620 points, then game
  // over), up to its Esc on the GAME OVER panel; then the name entry
  const over = JSON.parse(readFileSync(scriptPath('game-over-b'), 'utf8')) as { seed: number; settings: string; steps: Step[] };
  const cut = over.steps.findLastIndex((s) => s[0] === 'tap' && s[1] === 'ESCAPE');
  const game = over.steps.slice(0, cut + 1).filter((s) => s[0] !== 'peek' && s[0] !== 'shot');
  const chunks: Step[][] = [];
  for (let i = 0; i < game.length; i += 14) chunks.push(game.slice(i, i + 14));
  const afterwards: Step[][] = [[...D(), ...T('RETURN'), ['shot', 'scores'], ...esc(), ['shot', 'end']]];
  const entry = (typing: Step[]): Step[] => [['every', 1, 'out', 45], ['wait', 15], ['shot', 'entry'], ...typing, ['shot', 'typed'], ['tap', 'RETURN'], ['every', 1, 'accept', 30], ['wait', 20], ['shot', 'main']];

  script('menu-name-score', over.seed, over.settings,
    'Name entry after a NORMAL game (the game of game-over-b: 620 points, game over, Esc): the new row among the best scores, typing, Enter; the best scores afterwards.',
    [...chunks, entry(type('Jani')), ...afterwards], peek);

  script('menu-name-long', over.seed, over.settings,
    'Name entry after the same NORMAL game with a name of 25 characters: its terminating zero lands in the next row, whose name disappears from the best scores.',
    [...chunks, entry(type('ABCDEFGHIJKLMNOPQRSTUVWXYZ')), ...afterwards], peek);

  script('menu-name-rank', over.seed, 'tools/ref/settings/menu-rank.dat',
    'Name entry after the same NORMAL game with a table in which 620 points come ninth: the rows below move down, the entry line is on the ninth row; characters that are not letters (accented ones, a tab, 254, 255), Backspace on an empty text, Enter; the best scores afterwards.',
    [...chunks, entry([...T('BACK', 3), ...C(74), ...C(196), ...C(9), ...C(214), ...C(255), ...C(254), ...C(33), ...C(161)]), ...afterwards], peek);
}

writeSettings();
writeTours();
writeScreens();
writeNameEntries();
console.log('written: tools/ref/settings/menu-*.dat and the generated menu scripts');
