// The daily challenge: once a day (a UTC day, the same everywhere at once) everybody gets the same game, a level of
// TIME CHALLENGE whose bugs and capsules come from the day alone (a match with a seed and same draw, see
// MatchSetup.sameDraw in src/game/modern.ts). One level against the clock is short, easy to try again, and its
// result is one number that compares across the world without a server: "level 7 cleared in 1:42.37".
// The device keeps today's best time, the attempts and a streak of days played (capsule.modern.daily); nothing
// goes to Settings.dat, so the game's own best times stay those of the game's own TIME CHALLENGE.

import type { MatchSetup } from '../game/modern.ts';

/** The levels a day can draw: long enough to be a game (1 to 4 minutes), short enough to try again at once. */
const LEVEL_MIN = 4;
const LEVEL_MAX = 12;

/** Where the game is played: the end of the line shared. */
export const SITE = 'capsule-reloaded.github.io';

const DAY_MS = 86400000;
const STORE = 'capsule.modern.daily';

export interface Daily {
  /** days since 1 January 1970, UTC */
  day: number;
  /** the start level of the day */
  level: number;
  /** the match's seed: the day's bugs and capsules */
  seed: number;
}

/** A number mixed from another (the same on every machine: integer arithmetic only). */
function mix(x: number): number {
  x = (x ^ 0x43617073) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
  x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
  return (x ^ (x >>> 16)) >>> 0;
}

/** The challenge of the UTC day of `now`. */
export function dailyOf(now: Date = new Date()): Daily {
  const day = Math.floor(now.getTime() / DAY_MS);
  const seed = mix(day);
  const level = LEVEL_MIN + (mix(seed) % (LEVEL_MAX - LEVEL_MIN + 1));
  return { day, level, seed };
}

/** The match of a day: one player, TIME CHALLENGE at the day's level, the day's bugs and capsules. */
export function dailySetup(d: Daily): MatchSetup {
  return { players: 1, mode: 1, levels: [d.level], roundsToWin: 3, seed: d.seed, sameDraw: true };
}

/** Milliseconds until the next day's challenge. */
export function msToNext(now: Date = new Date()): number {
  return DAY_MS - (now.getTime() % DAY_MS);
}

/** What this device remembers. */
export interface DailyRecord {
  /** the day `best` and `attempts` are of */
  day: number;
  /** today's best time in milliseconds, 0 for none yet */
  best: number;
  attempts: number;
  /** the last day played, and the days in a row up to it */
  lastDay: number;
  streak: number;
  /** the controls the challenge is played with (a control set id), '' for the first player of the line-up */
  ctl: string;
}

const EMPTY: DailyRecord = { day: -1, best: 0, attempts: 0, lastDay: -10, streak: 0, ctl: '' };

const int = (v: unknown, d: number) => (Number.isInteger(v) ? (v as number) : d);

export function loadDaily(): DailyRecord {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<DailyRecord> | null;
    if (!v || typeof v !== 'object') return { ...EMPTY };
    return {
      day: int(v.day, -1),
      best: Math.max(0, int(v.best, 0)),
      attempts: Math.max(0, int(v.attempts, 0)),
      lastDay: int(v.lastDay, -10),
      streak: Math.max(0, int(v.streak, 0)),
      ctl: typeof v.ctl === 'string' ? v.ctl.slice(0, 40) : '',
    };
  } catch {
    return { ...EMPTY };
  }
}

function saveDaily(r: DailyRecord): void {
  try {
    localStorage.setItem(STORE, JSON.stringify(r));
  } catch {
    /* no storage: the challenge still plays */
  }
}

/** The record as it reads on `d`: another day's best and attempts are gone, a streak broken by a missed day is 0. */
export function dailyView(d: Daily, r: DailyRecord = loadDaily()): DailyRecord {
  const today = r.day === d.day;
  const alive = r.lastDay === d.day || r.lastDay === d.day - 1;
  return { ...r, day: d.day, best: today ? r.best : 0, attempts: today ? r.attempts : 0, streak: alive ? r.streak : 0 };
}

/** An attempt starts: counted, and today joins the streak. */
export function dailyStarted(d: Daily): DailyRecord {
  const r = dailyView(d);
  r.attempts++;
  if (r.lastDay !== d.day) r.streak = r.lastDay === d.day - 1 ? r.streak + 1 : 1;
  r.lastDay = d.day;
  saveDaily(r);
  return r;
}

/** An attempt ends: `ms` the time of a cleared level, 0 for none. Whether it is today's best. */
export function dailyEnded(d: Daily, ms: number): { record: DailyRecord; newBest: boolean } {
  const r = dailyView(d);
  const newBest = ms > 0 && (r.best === 0 || ms < r.best);
  if (newBest) r.best = ms;
  saveDaily(r);
  return { record: r, newBest };
}

/** The controls chosen for the challenge. */
export function setDailyControls(ctl: string): void {
  const r = loadDaily();
  r.ctl = ctl;
  saveDaily(r);
}

/** A time as the game shows it: minutes, seconds and hundredths (1:42.37). */
export function clock(ms: number): string {
  const t = Math.max(0, Math.round(ms / 10));
  const m = Math.floor(t / 6000);
  const s = Math.floor(t / 100) % 60;
  return `${m}:${String(s).padStart(2, '0')}.${String(t % 100).padStart(2, '0')}`;
}

/** The day as people write it in `lang` (a BCP 47 tag): "3 Dec 2026", "3. Dez. 2026". */
export function dayLabel(d: Daily, lang: string, long = false): string {
  const date = new Date(d.day * DAY_MS);
  try {
    return new Intl.DateTimeFormat(lang, long ? { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' } : { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
