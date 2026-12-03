// The last line-up of the Local Game screen and its choices, kept in the browser's storage
// (capsule.modern.lineup) for the next game and the next visit. Players whose device is not here wait in it and
// come back with their device. The game's own Settings.dat is not used for any of this.

import { MAX_PLAYERS } from './bits.ts';

export interface Lineup {
  /** control set ids, left to right (also those whose device is not here now) */
  players: string[];
  /** start level of each player, by control set id */
  levels: Record<string, number>;
  /** one player: 0 NORMAL, 1 TIME CHALLENGE */
  mode: number;
  /** two or more players */
  rounds: number;
  /** two or more players: the same bugs and capsules for everyone (MatchSetup.sameDraw) */
  sameDraw: boolean;
  /** a game was started with this line-up (Play again offers it) */
  played?: boolean;
}

const STORE = 'capsule.modern.lineup';

export const LEVEL_MAX = 20;
export const ROUNDS_MAX = 5;

const clamp = (v: unknown, lo: number, hi: number, d: number) => (Number.isInteger(v) ? Math.max(lo, Math.min(hi, v as number)) : d);

export function loadLineup(): Lineup {
  const out: Lineup = { players: [], levels: {}, mode: 0, rounds: 3, sameDraw: false };
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<Lineup> | null;
    if (v && typeof v === 'object') {
      if (Array.isArray(v.players)) out.players = v.players.filter((x): x is string => typeof x === 'string').slice(0, 8);
      if (v.levels && typeof v.levels === 'object') for (const [k, l] of Object.entries(v.levels)) out.levels[k] = clamp(l, 1, LEVEL_MAX, 1);
      out.mode = clamp(v.mode, 0, 1, 0);
      out.rounds = clamp(v.rounds, 1, ROUNDS_MAX, 3);
      out.played = v.played === true;
      out.sameDraw = v.sameDraw === true;
    }
  } catch {
    /* nothing kept */
  }
  return out;
}

export function saveLineup(l: Lineup): void {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...l, players: l.players.slice(0, MAX_PLAYERS * 2) }));
  } catch {
    /* no storage */
  }
}
