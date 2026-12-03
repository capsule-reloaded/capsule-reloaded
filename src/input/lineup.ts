// The last line-up of the Local Game screen and its choices, kept in the browser's storage
// (capsule.modern.lineup) for the next game and the next visit. Players whose device is not here wait in it and
// come back with their device. The game's own Settings.dat is not used for any of this.

import { MAX_PLAYERS } from './bits.ts';

export interface Lineup {
  /** control set ids, left to right (also those whose device is not here now) */
  players: string[];
  /** the start level of everybody (one player: theirs; two or more: of those who have no level of their own) */
  level: number;
  /** two or more players: everybody starts at `level` (else a player may have a level of their own, `levels`) */
  sameLevel: boolean;
  /** start levels players chose for themselves, by control set id (used when `sameLevel` is off) */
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
  const out: Lineup = { players: [], level: 1, sameLevel: true, levels: {}, mode: 0, rounds: 3, sameDraw: false };
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<Lineup> | null;
    if (v && typeof v === 'object') {
      if (Array.isArray(v.players)) out.players = v.players.filter((x): x is string => typeof x === 'string').slice(0, 8);
      if (v.levels && typeof v.levels === 'object') for (const [k, l] of Object.entries(v.levels)) out.levels[k] = clamp(l, 1, LEVEL_MAX, 1);
      out.mode = clamp(v.mode, 0, 1, 0);
      out.rounds = clamp(v.rounds, 1, ROUNDS_MAX, 3);
      out.played = v.played === true;
      out.sameDraw = v.sameDraw === true;
      if (v.level !== undefined) {
        out.level = clamp(v.level, 1, LEVEL_MAX, 1);
        out.sameLevel = v.sameLevel !== false;
      } else migrateLevels(out);
    }
  } catch {
    /* nothing kept */
  }
  return out;
}

/**
 * A line-up kept before the shared level existed had a level per player only: the same level for everyone if they
 * all had the same one (the first player's otherwise, the others keeping theirs).
 */
function migrateLevels(l: Lineup): void {
  const own = l.players.map((id) => l.levels[id]).filter((v): v is number => v !== undefined);
  l.level = own[0] ?? 1;
  l.sameLevel = own.every((v) => v === l.level);
  for (const [id, v] of Object.entries(l.levels)) if (l.sameLevel || v === l.level) delete l.levels[id];
}

/** The start level of player `id` in a game of `players` players. */
export function levelOf(l: Lineup, id: string, players: number): number {
  if (players <= 1 || l.sameLevel) return l.level;
  return l.levels[id] ?? l.level;
}

export function saveLineup(l: Lineup): void {
  try {
    localStorage.setItem(STORE, JSON.stringify({ ...l, players: l.players.slice(0, MAX_PLAYERS * 2) }));
  } catch {
    /* no storage */
  }
}
