// A network match: every machine runs the same game (src/game/modern.ts) from everybody's pads, one byte per
// player per frame, through the rollback session (src/net/rollback.ts). Local pads apply after a small input
// delay; the other machines' pads are predicted (the last one known, repeated) until they arrive, and a wrong
// prediction is corrected by going back to the snapshot before it and playing the frames again, muted.
//
// Slow links (Erwin, 3 December 2026: "super tolerant to ping ... People should not even notice"). In Capsule each
// player plays their own field, so:
// - this machine's field is always played at once, the others' pads predicted as far ahead as the slowest link
//   needs (`updateDelays`: up to 1.5 s); the game waits for the others only when they are really silent;
// - the other players' fields are shown from a view (src/game/netView.ts) that plays only the frames whose pads
//   every machine has, a steady number of frames behind (`playView`): a moment late, never corrected on screen;
// - each field draws from random numbers of its own (MatchSetup.ownDraws), so another player's late pad never
//   changes this machine's capsules;
// - a sound corrected after a late pad is started whole and a little late, never cut (src/engine/sound.ts,
//   followRules);
// - what another player's pad does to this machine's field shows a moment after it (GET READY and the round
//   panels close a third of a second after the presses, teasing capsules arrive and a decided round stops the
//   fields a third of a second later: MatchSetup.readyDelay, settleDelay), so it is known here before it shows;
// - the other players' sounds come from the view, when it shows what made them (followRules.quiet), and their
//   fields are smoothed between frames on fast screens as this machine's own (Playground.draw);
// - the time sync averages a second of messages and gives back one frame at most once a second (twice when far
//   ahead).
// tools/dev/net-latency.ts measures all of it; tests/net-latency.test.ts keeps it.
//
// What the menus do with it:
//   const m = new NetMatch(game, net, start);   // `start` from LobbyModel (host: lobby.start(), others: onStart)
//   m.onEvent = (e) => ...;                     // see NetMatchEvent
//   every display frame: m.update(dtMs, (slot) => padOf(slot));   then draw the game's picture
//   the game's ModernHooks.menuRequested(result): m.menuRequested(result) (the match decides when it is final)
//   when it has ended (event 'ended'): m.dispose(), then lobby.resume()
//
// Pause: the game's own pause panel is part of the simulation (the BACK bit), so it opens for everybody, and
// its "Exit to main menu" ends the match on every machine (menuRequested, at the same frame everywhere).
//
// Desync check: about once a second every machine sends a checksum of the state after a confirmed frame. On a
// mismatch every machine says so (event 'desync') and the host ends the match for everybody (event 'ended',
// reason 'desync'). A desync means a determinism bug; the game's state is a graph of objects (src/game/modern.ts,
// Snapshot) that is not turned into bytes, so it cannot be sent to repair the others.
//
// Who plays which player: the machine that brought it, until the host decides that machine is out of the match;
// from then on the host plays its players (their pads read 0) and every machine takes their pads from the host
// from the same frame (the 'takeover' message names it), the machine that is out included (its match ends,
// reason 'dropped'). A player's pads are only taken from the machine that plays it. The host decides that a
// machine is out when its own connection to it is lost, when another machine reports that it lost its link to
// it ('lost': two machines that cannot reach each other cannot play on together; the one reported first is
// out), or when it left the game window (its page hidden) for AWAY_TAKEOVER_MS of an unpaused match. A machine
// that lost a link and hears no decision from the host gives up after LOST_GIVE_UP_MS (reason 'dropped'). The
// others are told (event 'left'). The host leaving ends the match (as in Boom Buds: there is no host migration).

import { RollbackSession, MAX_PREDICTION, type RollbackGame, type InputMsg, type Predict } from './rollback.ts';
import { encodeInputMsg } from './mesh.ts';
import type { CtlMsg } from './netSession.ts';
import type { MatchSetup } from '../game/modern.ts';
import { CapsuleApp } from '../game/app.ts';
import { FieldView } from '../game/netView.ts';
import { followRules } from '../engine/sound.ts';

/** PAD.CONFIRM (src/game/modern.ts) */
const PAD_CONFIRM = 64;

/** What the match needs of the game (CapsuleApp with its modern hooks, src/game/modern.ts). */
export interface NetGame<S = unknown> {
  /** one frame (1/60 s) with these pads, one byte per player, left to right */
  stepPads(pads: Uint8Array): void;
  /** `recycle`: a snapshot no longer needed, whose memory may be reused */
  saveState(recycle?: S): S;
  loadState(s: S): void;
  checksum(): number;
  /** while frames are played again: no sound reaches the speakers */
  muted: boolean;
  /** after frames played muted: what is heard follows the game again (CapsuleApp.syncSound) */
  syncSound?(): void;
}

/** The game's setup (src/game/modern.ts); network games always set the seed. */
export type NetSetup = MatchSetup & { seed: number };

/** One player of the match: the machine it plays on, its controls there, its name (left to right). */
export interface NetSlot {
  owner: number;
  ctl: string;
  name: string;
}

/** What the host sends when the match starts (src/menu/lobbyModel.ts). */
export interface NetStart {
  /** the n-th match in this room (the input messages carry it, so a late input of the last match is ignored) */
  match: number;
  setup: NetSetup;
  slots: NetSlot[];
}

/** What the match needs of the network session (src/net/netSession.ts; the tests have their own). */
export interface MatchNet {
  readonly myId: number;
  readonly hostId: number;
  readonly role: 'host' | 'client';
  /** `away`: its page is hidden (it left the game window) */
  readonly members: readonly { id: number; name: string; stale?: boolean; away?: boolean }[];
  /** `from`: the machine that sent it */
  onInput: ((msg: InputMsg & { round: number }, from: number) => void) | null;
  hostLost: boolean;
  aborted: boolean;
  inMatch: boolean;
  paused: boolean;
  sendInput(data: ArrayBuffer): void;
  broadcast(msg: CtlMsg): void;
  send(to: number, msg: CtlMsg): void;
  take(t: string): { from: number; msg: CtlMsg }[];
  rtt(id: number): number;
  memberName(id: number): string;
}

export type EndReason =
  /** the game went back to its menu: the match is over, or "Exit to main menu" in the pause panel */
  | 'menu'
  /** the host left, or its connection was lost */
  | 'host-left'
  /** the host stopped the match (NetMatch.abort) */
  | 'aborted'
  /** the machines did not agree on the game any more */
  | 'desync'
  /** the host gave this machine's players to the others' game (a lost link, or it left the game window) */
  | 'dropped';

export type NetMatchEvent =
  /** this machine's game and another's differ at `tick` (show "out of sync") */
  | { type: 'desync'; tick: number; machine: string }
  /** a machine is out of the match: its players (`slots`) stand still from now on */
  | { type: 'left'; id: number; name: string; slots: number[] }
  /**
   * the game waits for these machines (nothing heard for a moment); `away`: those of them that left the game
   * window (their page is hidden); an empty list: it goes on
   */
  | { type: 'waiting'; names: string[]; away: string[] }
  /** the match is over; `result` is what the game handed to menuRequested (reason 'menu') */
  | { type: 'ended'; reason: EndReason; result?: unknown };

/** One frame at 60 Hz. */
export const STEP_MS = 1000 / 60;
/** frames between two checksums */
export const HASH_EVERY = 60;
/** frames played at most per update (the page was busy): beyond that, the game runs late and catches up */
const MAX_STEPS = 4;
/** how long a machine keeps sending its last inputs after the end, so that the others reach the end too (ms) */
const LINGER_MS = 3000;
/** stalled this long (ms) before the menus are told who everybody waits for */
const WAIT_NOTE_MS = 500;
/** host: a machine whose page is hidden this long during an unpaused match is out of it (ms) */
export const AWAY_TAKEOVER_MS = 10_000;
/** a machine that lost its link to another one tells the host again this often (ms) ... */
export const LOST_REPORT_MS = 2_000;
/** ... and gives up after this long without the host's decision (ms) */
export const LOST_GIVE_UP_MS = 15_000;
/** a takeover further back than this cannot be followed (the snapshots kept for going back, src/net/rollback.ts) */
const TAKEOVER_BACK = 120;
/**
 * Frames the game plays at most ahead of the others' pads before it waits for them, on a fast link; slower links
 * get more (`updateDelays`), up to MAX_PREDICTION (1.5 s).
 */
export const MIN_PREDICTION = 20;
/** the view of the other fields (`playView`) stays this many frames more behind the game than it has to */
const VIEW_MARGIN = 2;
/**
 * Network games: frames between the last player's press on GET READY and its end (MatchSetup.readyDelay). Every
 * machine must hear of that press before play starts (this, and the panel's closing of 18 frames), or its own
 * capsule starts late and jumps. Measured (tools/dev/net-latency.ts with NETLAT_STARTS, 15 starts each, one-way
 * delays spread from 60 to 140 %): without it 3 starts of 15 corrected at 300 ms and 15 of 15 at 600 ms; with 10
 * frames none up to 450 ms and 8 of 15 at 600 ms; with 20 frames none, also at 600 ms. No countdown: a third of a
 * second is too short to show one.
 */
export const READY_DELAY = 20;
/** frames ahead of the slowest machine (averaged) from which the time sync gives frames back */
const SYNC_AHEAD = 2.5;

/**
 * The other players' fields shown from a copy of the game that plays only the frames whose pads every machine has
 * (src/game/netView.ts, FieldView): a moment late, never corrected.
 */
export interface NetView {
  /** frames played (the next one to play) */
  readonly tick: number;
  /** play the next frame with everybody's pads */
  step(pads: Uint8Array): void;
  /** the game's picture takes the other players' fields from the view (or draws them itself) */
  show(on: boolean): void;
  checksum(): number;
  dispose(): void;
}

/** The view of the real game (CapsuleApp); none for another game. */
export function gameView(game: NetGame<unknown>, start: NetStart, remote: number[]): NetView | null {
  if (!(game instanceof CapsuleApp) || remote.length === 0 || !game.match) return null;
  return new FieldView(game, start.setup, remote);
}

export interface NetMatchOptions<S> {
  /** frames between a local pad and the frame it applies to (default 1) */
  inputDelay?: number;
  /** the other players' fields from confirmed frames only (default: `gameView`; false: none) */
  view?: false | ((game: NetGame<S>, start: NetStart, remote: number[]) => NetView | null);
  /** how the other machines' pads are predicted until they arrive (default: the last one repeated) */
  predict?: Predict | null;
  /** whether the game's pause panel is open (machines are then given more time before they count as gone) */
  paused?: () => boolean;
  /** the clock (ms), for tests */
  now?: () => number;
}

export class NetMatch<S = unknown> {
  readonly game: NetGame<S>;
  readonly net: MatchNet;
  readonly start: NetStart;
  readonly rb: RollbackSession<S>;
  /** the slots this machine plays (left to right) */
  readonly localSlots: number[];
  onEvent: (e: NetMatchEvent) => void = () => {};
  /** after every frame the game played (`replay`: again, after a late pad), for tests and a debug overlay */
  onFrame: ((tick: number, replay: boolean) => void) | null = null;
  /** why the match ended (null while it runs) */
  ended: EndReason | null = null;
  /** what the game handed to menuRequested, once the end is final */
  result: unknown = undefined;
  /** desyncs seen (statistics) */
  desyncs = 0;
  /** frames given back by the time sync (statistics) */
  gaveBack = 0;
  /** the other players' fields, from confirmed frames only (null: drawn live) */
  view: NetView | null = null;
  /** frames the view is behind the game (it follows the largest wait for the others' pads of the last moments) */
  private viewDelay = 1;
  private viewCalm = 0;
  /** frames the view could not play when it was due (statistics: another player's field stood still a frame) */
  viewHolds = 0;
  private pausedFn: (() => boolean) | undefined;
  private now: () => number;
  private acc = 0;
  /** the tick being simulated (inside the game's step) */
  private simTick = -1;
  /** the earliest frame at which the game asked for its menu (null: not, or undone by a rollback) */
  private requested: { tick: number; result: unknown } | null = null;
  /** this machine's checksums by tick (rewritten when frames are played again) */
  private sums = new Map<number, number>();
  /** checksums of the other machines: tick -> machine -> checksum */
  private theirs = new Map<number, Map<number, number>>();
  private nextHash = HASH_EVERY - 1;
  /** the machine each player's pads are taken from (the host, once it took the player over) */
  private owners: number[];
  /** machines out of the match (told as 'left') */
  private out = new Set<number>();
  /** clients: machines this one lost its link to, waiting for the host's decision (first seen, last report) */
  private lost = new Map<number, { since: number; told: number }>();
  /** host: since when each machine's page has been hidden */
  private awaySince = new Map<number, number>();
  private delaysAt = -Infinity;
  private gaveBackAt = -Infinity;
  private stalledSince = -1;
  private waitingKey = '';
  private waitingNames: string[] = [];
  private lingerUntil = 0;
  private lingerTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(game: NetGame<S>, net: MatchNet, start: NetStart, opts: NetMatchOptions<S> = {}) {
    this.game = game;
    this.net = net;
    // (GET READY waits for every player, the bots at once: MatchSetup.readyDelay and readyAuto, set by the host in
    // the start every machine has, LobbyModel.start)
    this.start = start;
    this.pausedFn = opts.paused;
    this.now = opts.now ?? (() => performance.now());
    const n = start.slots.length;
    this.owners = start.slots.map((s) => s.owner);
    this.localSlots = start.slots.flatMap((s, i) => (s.owner === net.myId ? [i] : []));
    const adapter: RollbackGame<S> = {
      saveState: (r) => game.saveState(r),
      loadState: (s) => game.loadState(s),
      step: (inputs, tick, replay) => this.simulate(inputs, tick, replay),
      checksum: () => game.checksum(),
    };
    const delay = opts.inputDelay ?? 1;
    this.rb = new RollbackSession<S>(adapter, n, this.localSlots, delay, Math.min(delay, 1));
    if (opts.predict) this.rb.predict = opts.predict;
    const remote = start.slots.flatMap((s, i) => (s.owner !== net.myId ? [i] : []));
    if (opts.view !== false) {
      try {
        this.view = (opts.view ?? gameView)(game, start, remote);
      } catch (e) {
        // (the fields are then drawn live, as without a view)
        console.error('network match: no view of the other fields', e);
        this.view = null;
      }
      this.view?.show(true);
    }
    const round = start.match & 0xff;
    this.rb.send = (msg) => net.sendInput(encodeInputMsg({ ...msg, round }));
    // a player's pads only from the machine that plays it (late pads of a machine taken over are ignored)
    net.onInput = (m, from) => {
      if (m.round === round && Number.isInteger(m.player) && m.player >= 0 && m.player < n && from === this.owners[m.player]) this.rb.receive(m);
    };
    net.inMatch = true;
    net.paused = false;
    if (!this.isHost) net.aborted = false;
    // sounds corrected after a late pad: whole and a little late, never cut (src/engine/sound.ts)
    followRules.gentle = true;
    // the other players' sounds come from the view of their fields, when it shows what made them
    const theirs = new Set(remote);
    this.theirSounds = (owner) => theirs.has(owner);
    this.soundRules();
    // machines that left between the start message and now
    this.checkMembers();
  }

  get isHost(): boolean {
    return this.net.role === 'host';
  }

  /** The tick to simulate next (frames played so far). */
  get tick(): number {
    return this.rb.tick;
  }

  /** Statistics (tests, a debug overlay). */
  stats(): {
    tick: number;
    confirmed: number;
    rollbacks: number;
    rolledBackTicks: number;
    maxRollback: number;
    stalls: number;
    desyncs: number;
    gaveBack: number;
    viewTick: number;
    viewHolds: number;
  } {
    const rb = this.rb;
    return {
      tick: rb.tick,
      confirmed: rb.confirmedTick(),
      rollbacks: rb.rollbacks,
      rolledBackTicks: rb.rolledBackTicks,
      maxRollback: rb.maxRollback,
      stalls: rb.stalls,
      desyncs: this.desyncs,
      gaveBack: this.gaveBack,
      viewTick: this.view ? this.view.tick : -1,
      viewHolds: this.viewHolds,
    };
  }

  /** The names of the machines everybody waits for (none while the game runs). */
  waitingFor(): string[] {
    return this.waitingNames.slice();
  }

  /** The machine whose pads player `slot` plays with now. */
  ownerOf(slot: number): number {
    return this.owners[slot];
  }

  // ------------------------------------------------------------------------------------- the game

  /** frames were played muted since the sound last followed the game */
  private soundBehind = false;

  private simulate(inputs: Uint8Array, tick: number, replay: boolean): void {
    if (replay) this.soundBehind = true;
    else this.catchUpSound();
    // a request of the menu at this frame or later was predicted: the frames are played again, it comes again if it is real
    if (this.requested && this.requested.tick >= tick) this.requested = null;
    this.simTick = tick;
    const was = this.game.muted;
    this.game.muted = was || replay;
    try {
      this.game.stepPads(inputs);
    } finally {
      this.game.muted = was;
      this.simTick = -1;
    }
    if (tick % HASH_EVERY === HASH_EVERY - 1) this.sums.set(tick, this.game.checksum() >>> 0);
    this.onFrame?.(tick, replay);
  }

  /** The game's ModernHooks.menuRequested: the match ends once every pad up to that frame is known. */
  menuRequested(result: unknown): void {
    if (this.simTick < 0 || this.ended) return;
    if (!this.requested) this.requested = { tick: this.simTick, result };
  }

  // ------------------------------------------------------------------------------------- frames

  /**
   * Once per display frame: `dtMs` since the last call, `pad(slot)` the pad byte of each of this machine's
   * players. Plays the frames that are due (60 a second), then corrects the picture if a late pad changed it.
   * Returns the number of frames played.
   */
  update(dtMs: number, pad: (slot: number) => number): number {
    if (this.ended) {
      this.rb.flush();
      return 0;
    }
    this.soundRules();
    this.poll();
    if (this.ended) return 0;
    const rb = this.rb;
    const now = this.now();
    this.acc += Math.max(0, Math.min(dtMs, 250));
    // time sync: while this machine runs ahead of the slowest one (beyond what the network delay explains, averaged
    // over a second of its messages), it gives back one frame, at most once a second, twice when far ahead: a frame
    // shown twice now and then is not seen, and the others' pads arrive in time all the same (they are predicted)
    if (now - this.delaysAt > 1000) this.updateDelays();
    const adv = rb.smoothAdvantage();
    if (adv > SYNC_AHEAD && now - this.gaveBackAt > (adv > 2 * SYNC_AHEAD ? 500 : 1000)) {
      this.acc -= STEP_MS;
      this.gaveBackAt = now;
      this.gaveBack++;
    }
    let steps = 0;
    while (this.acc >= STEP_MS && steps < MAX_STEPS && !this.ended) {
      if (!this.advance(pad)) {
        this.acc = Math.min(this.acc, STEP_MS);
        break;
      }
      this.acc -= STEP_MS;
      steps++;
    }
    if (steps >= MAX_STEPS) this.acc = Math.min(this.acc, STEP_MS);
    this.afterFrames(steps);
    return steps;
  }

  /** Play one frame now (tests and tools that keep their own clock); false when it waits for the others. */
  step(pad: (slot: number) => number): boolean {
    if (this.ended) {
      this.rb.flush();
      return false;
    }
    this.soundRules();
    this.poll();
    if (this.ended) return false;
    const ok = this.advance(pad);
    this.afterFrames(ok ? 1 : 0);
    return ok;
  }

  private advance(pad: (slot: number) => number): boolean {
    // (the players this machine took over stand still; on GET READY they press CONFIRM, so that it does not wait for
    // them: every machine gets these pads from this one, as any others)
    const me = this.net.myId;
    const ready = this.waitsForReady();
    const ok = this.rb.advance((p) =>
      this.start.slots[p]?.owner === me ? pad(p) & 0xff : this.owners[p] === me && ready && (this.rb.tick & 1) === 0 ? PAD_CONFIRM : 0,
    );
    const now = this.now();
    if (ok) {
      if (this.stalledSince >= 0) {
        this.stalledSince = -1;
        this.setWaiting([], []);
      }
    } else {
      if (this.stalledSince < 0) this.stalledSince = now;
      else if (now - this.stalledSince > WAIT_NOTE_MS) this.setWaiting(...this.late());
    }
    return ok;
  }

  /** The game shows GET READY (as this machine has it now). */
  private waitsForReady(): boolean {
    const s = this.game instanceof CapsuleApp ? (this.game.state as { dlgReady?: unknown } | null) : null;
    return !!s && !!s.dlgReady;
  }

  private catchUpSound(): void {
    if (!this.soundBehind) return;
    this.soundBehind = false;
    this.game.syncSound?.();
  }

  private afterFrames(steps: number): void {
    this.rb.sync();
    this.catchUpSound();
    this.checkSums();
    this.checkEnd();
    if (!this.ended) this.playView(steps);
    if (this.pausedFn) this.net.paused = this.pausedFn();
  }

  private viewPads = new Uint8Array(0);

  /**
   * The view plays as many frames as the game did (`steps`), from the pads every machine has, a steady number of
   * frames behind the game: the largest wait for the others' pads lately, so that it rarely has to wait itself.
   * Late, it plays one frame more (more only when far behind: after a wait for the others).
   */
  private playView(steps: number): void {
    const v = this.view;
    if (!v) return;
    const rb = this.rb;
    const conf = rb.confirmedTick();
    const wait = Math.max(0, rb.tick - (conf + 1));
    if (wait + VIEW_MARGIN > this.viewDelay) {
      this.viewDelay = wait + VIEW_MARGIN;
      this.viewCalm = 0;
    } else if (wait + VIEW_MARGIN + 1 < this.viewDelay && (this.viewCalm += steps) >= 60) {
      this.viewDelay--;
      this.viewCalm = 0;
    }
    const late = rb.tick - this.viewDelay - v.tick;
    let n = Math.min(late, steps + (late > steps + 2 ? 1 : 0));
    if (late > steps + 30) n = Math.min(late, 8);
    if (n < steps && v.tick > 0) this.viewHolds += steps - Math.max(0, n);
    if (this.viewPads.length !== rb.players) this.viewPads = new Uint8Array(rb.players);
    for (let k = 0; k < n; k++) {
      const t = v.tick;
      const pads = rb.confirmedInputs(t, this.viewPads);
      if (!pads) {
        this.viewHolds += n - k;
        break;
      }
      v.step(pads);
      // the view and the game must agree (a fault there would show wrong fields: they are then drawn live)
      if (t % HASH_EVERY === HASH_EVERY - 1) {
        const h = this.sums.get(t);
        if (h !== undefined && t <= conf && h !== v.checksum() >>> 0) {
          console.error(`network match: the view of the other fields differs from the game at frame ${t}`);
          this.dropView();
          return;
        }
      }
    }
    v.show(true);
  }

  private dropView(): void {
    this.view?.dispose();
    this.view = null;
    followRules.quiet = null;
  }

  private theirSounds: (owner: number) => boolean = () => false;

  /**
   * How what is heard follows the game (src/engine/sound.ts, followRules): set again before this match plays,
   * as the rules are the page's (tests run several matches in one page).
   */
  private soundRules(): void {
    followRules.gentle = true;
    followRules.quiet = this.view ? this.theirSounds : null;
  }

  /** The one-way delay to each other machine (half the round trip measured by the pings). */
  private updateDelays(): void {
    this.delaysAt = this.now();
    const rb = this.rb;
    let worst = 0;
    for (let p = 0; p < rb.players; p++) {
      if (rb.local.has(p)) continue;
      const rtt = this.net.rtt(this.start.slots[p].owner);
      // (a round trip measured now and then: the delay follows it smoothly)
      const d = rtt / 2 / STEP_MS;
      rb.delayTicks[p] = rb.delayTicks[p] > 0 && d > 0 ? rb.delayTicks[p] + (d - rb.delayTicks[p]) * 0.3 : d;
      worst = Math.max(worst, rtt);
    }
    // how far the game may play ahead of the others' pads before it waits for them: the slowest link with room
    // for its jitter. The highest round trip of the last moments counts (it falls by 2 % a second).
    this.rttHigh = Math.max(worst, this.rttHigh * 0.98);
    rb.maxPrediction = Math.max(MIN_PREDICTION, Math.min(MAX_PREDICTION, Math.ceil(((this.rttHigh / 2) * 1.5) / STEP_MS) + 12));
  }

  /** the highest round trip to another machine lately (ms) */
  private rttHigh = 0;

  /** The machines nothing was heard from for a moment (or all the others), and those of them that left the game window. */
  private late(): [string[], string[]] {
    const owners = new Set(this.owners.filter((o) => o !== this.net.myId && !this.out.has(o)));
    const stale = this.net.members.filter((m) => owners.has(m.id) && (m.stale || m.away));
    const names = stale.length ? stale.map((m) => m.name) : [...owners].map((o) => this.net.memberName(o));
    return [names, stale.filter((m) => m.away).map((m) => m.name)];
  }

  private setWaiting(names: string[], away: string[]): void {
    const key = names.join('\n') + '\t' + away.join('\n');
    if (key === this.waitingKey) return;
    this.waitingKey = key;
    this.waitingNames = names;
    this.onEvent({ type: 'waiting', names, away });
  }

  // ------------------------------------------------------------------------------------- the end

  private checkEnd(): void {
    if (this.ended || !this.requested) return;
    if (this.requested.tick <= this.rb.confirmedTick()) this.finish('menu', this.requested.result);
  }

  private finish(reason: EndReason, result?: unknown): void {
    if (this.ended) return;
    this.dropView();
    followRules.gentle = false;
    followRules.quiet = null;
    this.ended = reason;
    this.result = result;
    this.net.inMatch = false;
    this.net.paused = false;
    this.setWaiting([], []);
    this.onEvent({ type: 'ended', reason, result });
  }

  /** Host: stop the match for everybody (back to the lobby). */
  abort(): void {
    if (!this.isHost || this.ended) return;
    this.net.broadcast({ t: 'abort' });
    this.finish('aborted');
  }

  /** Host: end the match for everybody, for `reason`. */
  private endForAll(reason: EndReason): void {
    this.net.broadcast({ t: 'net-end', m: this.start.match, reason });
    this.finish(reason);
  }

  // ------------------------------------------------------------------------------------- messages

  private poll(): void {
    const net = this.net;
    const m = this.start.match;
    const host = net.hostId;
    if (!this.isHost) {
      if (net.hostLost) return this.finish('host-left');
      if (net.aborted) return this.finish('aborted');
      // (the host's messages only: another machine cannot end the match or take players over)
      for (const { from, msg } of net.take('net-end')) {
        if (from !== host || Number(msg.m) !== m) continue;
        const r = String(msg.reason);
        return this.finish(r === 'menu' || r === 'aborted' || r === 'desync' ? r : 'desync');
      }
      for (const { from, msg } of net.take('takeover')) {
        if (from !== host || Number(msg.m) !== m) continue;
        this.takenOver(Number(msg.p), Number(msg.from));
        if (this.ended) return;
      }
    } else {
      for (const { from, msg } of net.take('lost')) {
        const id = Number(msg.id);
        // a machine of the match lost its link to another one: that one is out (the first reported)
        if (Number(msg.m) !== m || !this.plays(from) || !this.plays(id) || id === net.myId) continue;
        console.warn(`network match: ${net.memberName(from)} lost its link to ${net.memberName(id)}`);
        this.dropMachine(id);
      }
    }
    for (const { from, msg } of net.take('sum')) {
      if (Number(msg.m) !== m || !this.plays(from)) continue;
      const t = Number(msg.tick);
      if (!Number.isInteger(t) || t < 0 || t % HASH_EVERY !== HASH_EVERY - 1) continue;
      let map = this.theirs.get(t);
      if (!map) this.theirs.set(t, (map = new Map()));
      map.set(from, Number(msg.h) >>> 0);
    }
    this.checkMembers();
  }

  /** Machine `id` plays in this match and is not out of it (this machine included). */
  private plays(id: number): boolean {
    return !this.out.has(id) && this.start.slots.some((s) => s.owner === id);
  }

  /** The slots machine `id` brought. */
  private slotsOf(id: number): number[] {
    return this.start.slots.flatMap((x, i) => (x.owner === id ? [i] : []));
  }

  /** Machine `id` is out of the match: the others are told (event 'left'). */
  private tellOut(id: number): void {
    if (this.out.has(id)) return;
    this.out.add(id);
    this.lost.delete(id);
    this.awaySince.delete(id);
    const slots = this.slotsOf(id);
    const name = this.net.memberName(id);
    this.onEvent({ type: 'left', id, name: name === '?' ? this.start.slots[slots[0]].name : name, slots });
  }

  /** Host: machine `id` is out; this machine plays its players from now on and tells everybody from which frame. */
  private dropMachine(id: number): void {
    if (!this.isHost || id === this.net.myId || !this.plays(id)) return;
    this.tellOut(id);
    for (const p of this.slotsOf(id)) {
      const from = this.rb.takeOver(p);
      this.owners[p] = this.net.myId;
      this.net.broadcast({ t: 'takeover', m: this.start.match, p, from });
    }
  }

  /** Clients: the host plays player `p` from frame `from` on. */
  private takenOver(p: number, from: number): void {
    const net = this.net;
    if (!Number.isInteger(p) || p < 0 || p >= this.owners.length || !Number.isInteger(from) || from < 0) return;
    const was = this.owners[p];
    if (was === net.hostId) return;
    if (was === net.myId) {
      // this machine is out of the match (the others could not reach it, or its page was hidden too long)
      return this.finish('dropped');
    }
    if (from < this.rb.tick - TAKEOVER_BACK) {
      // further back than this machine can go: it cannot follow the others any more
      console.error(`network match: a takeover from frame ${from} at frame ${this.rb.tick}`);
      return this.finish('desync');
    }
    this.rb.forceFrom(p, from);
    // (the view played frames with pads that change now: the fields are drawn live from here)
    if (this.view && from < this.view.tick) this.dropView();
    this.owners[p] = net.hostId;
    this.tellOut(was);
  }

  /**
   * Machines that left: the host takes their players over (and those whose page stayed hidden too long); the
   * others report a lost link to the host, which decides. The host leaving ends the match.
   */
  private checkMembers(): void {
    const net = this.net;
    const now = this.now();
    const here = new Map(net.members.map((x) => [x.id, x]));
    const paused = this.pausedFn ? this.pausedFn() : net.paused;
    for (const id of new Set(this.owners)) {
      if (id === net.myId || this.out.has(id)) continue;
      const member = here.get(id);
      if (!member) {
        if (id === net.hostId) return this.finish('host-left');
        if (this.isHost) {
          this.dropMachine(id);
          continue;
        }
        const l = this.lost.get(id);
        if (!l) {
          this.lost.set(id, { since: now, told: now });
          net.send(net.hostId, { t: 'lost', m: this.start.match, id });
        } else if (now - l.since > LOST_GIVE_UP_MS) {
          console.error(`network match: no decision of the host about ${net.memberName(id)}`);
          return this.finish('dropped');
        } else if (now - l.told > LOST_REPORT_MS) {
          l.told = now;
          net.send(net.hostId, { t: 'lost', m: this.start.match, id });
        }
        continue;
      }
      if (!this.isHost) continue;
      if (!member.away || paused) {
        this.awaySince.delete(id);
        continue;
      }
      const since = this.awaySince.get(id);
      if (since === undefined) this.awaySince.set(id, now);
      else if (now - since > AWAY_TAKEOVER_MS) this.dropMachine(id);
    }
  }

  // ------------------------------------------------------------------------------------- desync check

  private checkSums(): void {
    const net = this.net;
    const c = this.rb.confirmedTick();
    while (this.nextHash <= c) {
      const t = this.nextHash;
      this.nextHash += HASH_EVERY;
      const h = this.sums.get(t);
      if (h === undefined) continue;
      net.broadcast({ t: 'sum', m: this.start.match, tick: t, h });
    }
    // compare what both sides have; forget what is old
    for (const [t, map] of this.theirs) {
      const mine = this.sums.get(t);
      if (t > c || mine === undefined) {
        if (t < c - 20 * HASH_EVERY) this.theirs.delete(t);
        continue;
      }
      this.theirs.delete(t);
      for (const [from, h] of map) {
        if (h === mine) continue;
        // clients only compare with the host (the host compares with everybody and decides)
        if (!this.isHost && from !== net.hostId) continue;
        this.desynced(t, from);
        return;
      }
    }
    for (const t of this.sums.keys()) if (t < c - 20 * HASH_EVERY) this.sums.delete(t);
  }

  /** Both sides see it; the host ends the match for everybody. */
  private desynced(tick: number, from: number): void {
    this.desyncs++;
    console.error(`network match ${this.start.match}: out of sync at frame ${tick} with ${this.net.memberName(from)}`);
    this.onEvent({ type: 'desync', tick, machine: this.net.memberName(from) });
    if (this.isHost) this.endForAll('desync');
  }

  // ------------------------------------------------------------------------------------- leaving

  /**
   * The match is left behind (ended, or this machine leaves the room). After an end, this machine's last
   * inputs keep going out for a moment, so that every machine reaches the end too.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.dropView();
    followRules.gentle = false;
    followRules.quiet = null;
    if (!this.ended) {
      this.net.inMatch = false;
      this.net.paused = false;
    }
    const round = this.start.match & 0xff;
    const mine = this.net.onInput;
    const detach = () => {
      if (this.lingerTimer) clearInterval(this.lingerTimer);
      this.lingerTimer = null;
      if (this.net.onInput === mine) this.net.onInput = null;
    };
    if (this.ended && this.ended !== 'host-left' && typeof setInterval === 'function') {
      this.lingerUntil = this.now() + LINGER_MS;
      this.lingerTimer = setInterval(() => {
        // a new match took the input channel, every machine has our inputs, or it is time
        const acked = this.rb.remoteAcked();
        if (this.net.onInput !== mine || acked >= this.rb.tick - 1 || this.now() > this.lingerUntil) return detach();
        this.rb.flush();
      }, 100);
    } else detach();
  }
}
