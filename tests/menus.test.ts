// The menus against the original: every frame of every menu-* recording (ref/<name>/meta.json, made by the
// reference rig from tools/ref/scripts/<name>.json) must have the same fingerprint in the remake, and the count
// of rand() calls must stay in step. The seven menu-tour-* scripts are in menus-tour.test.ts, the scenes in
// scenes.test.ts (separate files run side by side).
//
// Scripts that pass through a game start, in the remake, at the frame in which the original created the menu
// again (their "enterState", see tools/lib/enter-state.ts): what the game left behind is given by the script.
// That keeps the tests short. With the environment variable CAPSULE_FULL=1 these scripts are played from their
// first frame instead, through the game, and every frame of the recording is compared.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { compareWithRecording, loadRecording, loadScript } from '../tools/lib/compare.ts';
import { ROOT, startSession } from '../tools/lib/node-host.ts';

const FULL = process.env.CAPSULE_FULL === '1';

/** script name -> number of frames of the recording that the remake plays and compares */
const SCRIPTS: Record<string, number> = {
  'menu-languages': 823,
  'menu-start1p': 1305,
  'menu-start2p': 1375,
  'menu-scores': 922,
  'menu-volume': 1272,
  'menu-controls': 1046,
  'menu-misc': 1458,
  'menu-played': 1694,
  'menu-max': 1161,
  'menu-silent': 860,
  'menu-repeat': 564,
  'menu-exit': 262,
  'menu-after-game': 102,
  'menu-name-time': 581,
  'menu-name-esc': 401,
  'menu-name-again': 403,
  'menu-name-score': 209,
  'menu-name-long': 297,
  'menu-name-rank': 219,
  'menu-name-cheat': 328,
};

for (const [name, frames] of Object.entries(SCRIPTS)) {
  it(`${name}: every frame as in the original`, () => {
    const r = compareWithRecording(name, FULL);
    expect(r.compared).toBe(FULL ? loadRecording(name)!.hashes.length : frames);
    expect(r.different).toEqual([]);
    expect(r.randOutOfStep).toBe(-1);
  });
}

/** The settings bytes +0x0c..0x17 of the original at the last shot of a hand-over script (its "settings" peek). */
function lastPeek(name: string): number[] {
  const rec = loadRecording(name) as unknown as { frames: Record<string, { frame: number; peeks: Record<string, number[]> }> };
  const shots = Object.values(rec.frames).sort((a, b) => a.frame - b.frame);
  return shots[shots.length - 1].peeks.settings;
}

for (const name of ['menu-start1p', 'menu-start2p']) {
  it(`${name}: hands the game the settings the original hands over`, () => {
    const s = startSession(loadScript(name));
    while (s.step());
    // start level, the two players' levels, (padding), mode, players, rounds to win
    const mine = Array.from(s.app.settings.bytes.subarray(0x0c, 0x18));
    const original = lastPeek(name);
    for (const i of [0, 1, 2, 4, 5, 6, 7, 8, 9]) expect(mine[i], `settings byte +0x${(0x0c + i).toString(16)}`).toBe(original[i]);
  });
}

/**
 * The files the original wrote while a script was recorded, kept in ref/<name>/saved/ (copied from the rig's run
 * folder tmp/run/<name>-<pid> after the recording): Settings.dat as saved after a confirmed name and at exit,
 * lang.cfg as saved when a language is chosen. The remake must write the same bytes.
 */
function originalFile(name: string, file: string): number[] {
  return Array.from(readFileSync(join(ROOT, 'ref', name, 'saved', file)));
}

for (const name of ['menu-name-time', 'menu-name-long', 'menu-name-score', 'menu-name-again', 'menu-name-rank']) {
  it(`${name}: saves the same Settings.dat as the original when the name is confirmed`, () => {
    const s = startSession(loadScript(name));
    while (s.step());
    expect(Array.from(s.host.saved['Settings.dat'])).toEqual(originalFile(name, 'Settings.dat'));
  });
}

it('menu-name-esc: saves nothing when the name entry is left with Esc', () => {
  const s = startSession(loadScript('menu-name-esc'));
  while (s.step());
  expect(Object.keys(s.host.saved)).toEqual([]);
});

it('menu-exit: quits in the frame after the recording ends, and saves the same Settings.dat as the original', () => {
  const s = startSession(loadScript('menu-exit'));
  while (s.step());
  expect(s.host.quitAt).toBe(-1);
  s.app.frame();
  expect(s.host.quitAt).toBe(262);
  expect(Array.from(s.host.saved['Settings.dat'])).toEqual(originalFile('menu-exit', 'Settings.dat'));
});

for (const code of ['de', 'it']) {
  it(`menu-tour-${code}: saves the same lang.cfg as the original when the language is chosen, and no Settings.dat`, () => {
    const s = startSession(loadScript(`menu-tour-${code}`));
    while (s.frame < 320 && s.step());
    expect(Array.from(s.host.saved['Languages/lang.cfg'])).toEqual(originalFile(`menu-tour-${code}`, 'lang.cfg'));
    expect(s.host.saved['Settings.dat']).toBeUndefined();
  });
}
