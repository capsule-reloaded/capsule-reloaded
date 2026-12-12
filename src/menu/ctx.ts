// What every screen of the modern menus can reach: the game, the menu shell and a few helpers.

import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { CapsuleApp } from '../game/app.ts';
import type { MenuArt } from './art.ts';
import type { StringKey } from './strings.ts';
import type { ControlPrefs, ControlSet } from '../input/sets.ts';
import type { PadReader } from '../input/players.ts';
import type { MatchResult } from '../game/modern.ts';
import type { JoinHook } from './nav.ts';
import type { OnlineState } from './online.tsx';
import type { Daily, DailyRecord } from './daily.ts';

export type ScreenId = 'home' | 'local' | 'online' | 'lobby' | 'controls' | 'options' | 'howto' | 'scores' | 'result' | 'daily' | 'pause' | 'demo';

/** What the players chose: the shell starts it. */
export interface LocalStart {
  /** control set of each player, left to right */
  players: string[];
  mode: 0 | 1;
  levels: number[];
  roundsToWin: number;
  /** two or more players: the same bugs and capsules for everyone */
  sameDraw: boolean;
  /** the daily challenge (src/menu/daily.ts): its match instead of the choices above */
  daily?: Daily;
}

/** How a daily challenge went, as its result screen shows it. */
export interface DailyOutcome {
  daily: Daily;
  /** the time of the level cleared, 0 for none */
  ms: number;
  newBest: boolean;
  record: DailyRecord;
}

/** A local match as its pause menu sees it (src/menu/pause.tsx). */
export interface PauseHost {
  /** the players, left to right: their controls */
  players(): (ControlSet | null)[];
  resume(): void;
  /** the same match from its start */
  restart(): void;
  /** the match ends here, back to the menus */
  leave(): void;
}

/** The end of a match as the menus show it. */
export interface ShownResult {
  players: number;
  /** player index of the winner, -1 none (a draw, or one player alone) */
  winner: number;
  /** per player: score (one player) or rounds won */
  scores: number[];
  rounds: number[];
  /** one player: the level reached, and the mode */
  level: number;
  mode: number;
  names: string[];
  /** what the game said (for its best-score tables) */
  raw: MatchResult;
  /** its best score or time has been written (or declined) */
  recorded?: boolean;
  /** a daily challenge: how it went (no name entry: the day's results stay on the device) */
  daily?: DailyOutcome;
}

export type DeviceKind = 'keys' | 'pad' | 'remote' | 'touch';

export interface MenuContext {
  app: CapsuleApp;
  art: MenuArt;
  prefs: ControlPrefs;
  reader: PadReader;
  /** the language of the game (0..6) */
  lang: number;
  t(key: StringKey, fill?: Record<string, string | number>): string;
  /** a text of the game itself (its language files, as corrected): words the menus share with the game */
  game(index: number): string;
  /** how a control set is called here */
  setName(set: ControlSet | null): string;
  go(screen: ScreenId): void;
  back(): void;
  startLocal(s: LocalStart): void;
  toast(text: string, bad?: boolean): void;
  /** a menu sound of the game: 'move' (menumove.wav), 'ok' (menusel.wav), 'no' (error.wav) */
  sound(kind: 'move' | 'ok' | 'no'): void;
  /** the game's menu music, now */
  playMusic(): void;
  setJoinHook(h: JoinHook | null): void;
  /** the screen's own Start (a gamepad's Start button), or null */
  setStartAction(f: (() => void) | null): void;
  /**
   * the screen's own Back (its top bar's Back button, which then also answers Escape, a gamepad's B and the TV
   * remote's Back), or null for the menus' own (the screen before); with `ifCurrent`, only if that one is set
   * now (a screen that goes clears its own only)
   */
  setBackAction(f: (() => void) | null, ifCurrent?: () => void): void;
  device: DeviceKind;
  touchScreen: boolean;
  /** a finger has touched the menus during this visit (what a device says of its screen does not count) */
  touched: boolean;
  keyboards: boolean;
  result: ShownResult | null;
  /** the online session and lobby, kept while the menus come and go */
  online: OnlineState;
  /** the local match being played, while its pause menu is open */
  pause: PauseHost | null;
  redraw(): void;
}

export const Ctx = createContext<MenuContext>(null as unknown as MenuContext);
export const useMenu = (): MenuContext => useContext(Ctx);

/** Colour of each player (the bugs: red, yellow, blue; then green), for cards and markers. */
export const PLAYER_COLOURS = ['#ff4a4a', '#ffd23a', '#3aa0ff', '#4ee07a'];
/** The bug of each player's colour (art.bugs index), the fourth a blue one turned green by the card. */
export const PLAYER_BUGS = [0, 1, 2, 2];

/** The names of the bots' difficulties (src/input/cpu.ts), 0 Easy to 3 Hardest. */
export const DIFFICULTY_NAMES: StringKey[] = ['easy', 'medium', 'hard', 'hardest'];
