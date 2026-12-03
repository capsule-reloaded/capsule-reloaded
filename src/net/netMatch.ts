// A network match: every machine runs the same game (src/game/modern.ts) from everybody's pads, one byte per
// player per frame, through the rollback session (src/net/rollback.ts). Local pads apply after a small input
// delay; the other machines' pads are predicted (the last one known, repeated) until they arrive, and a wrong
// prediction is corrected by going back to the snapshot before it and playing the frames again, muted.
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
// mismatch every machine says so (event 'desync') and the host's state wins: when the game can turn its state
// into bytes (`codec`), the host sends it and every machine takes it and plays on from there (event 'resync');
// otherwise, or after a third desync in the same match, or when a machine cannot take it, the host ends the
// match for everybody (event 'ended', reason 'desync'). A desync means a determinism bug: playing on from the
// host's state keeps the match alive, ending it is the honest answer when that does not work.
//
// A machine that leaves: its players stand still (their pads read 0 from then on; the host plays them) and the
// others are told (event 'left'). The host leaving ends the match (as in Boom Buds: there is no host migration).

import { RollbackSession, type RollbackGame, type InputMsg } from './rollback.ts';
import { encodeInputMsg } from './mesh.ts';
import type { CtlMsg } from './netSession.ts';
import type { MatchSetup } from '../game/modern.ts';

/** What the match needs of the game (CapsuleApp with its modern hooks, src/game/modern.ts). */
export interface NetGame<S = unknown> {
  /** one frame (1/60 s) with these pads, one byte per player, left to right */
  stepPads(pads: Uint8Array): void;
  saveState(): S;
  loadState(s: S): void;
  checksum(): number;
  /** while frames are played again: no sound reaches the speakers */
  muted: boolean;
  /** after frames played muted: what is heard follows the game again (CapsuleApp.syncSound) */
  syncSound?(): void;
}

/** The game's state as bytes, for the host's state after a desync (optional). */
export interface StateCodec<S> {
  encode(s: S): Uint8Array;
  decode(b: Uint8Array): S;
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
  readonly members: readonly { id: number; name: string; stale?: boolean }[];
  onInput: ((msg: InputMsg & { round: number }) => void) | null;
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
  /** the machines did not agree on the game any more and the host's state could not be taken */
  | 'desync';

export type NetMatchEvent =
  /** this machine's game and another's differ at `tick` (show "out of sync") */
  | { type: 'desync'; tick: number; machine: string }
  /** every machine took the host's state of tick `tick` and plays on (the "out of sync" note can go) */
  | { type: 'resync'; tick: number }
  /** a machine left: its players (`slots`) stand still from now on */
  | { type: 'left'; id: number; name: string; slots: number[] }
  /** the game waits for these machines (nothing heard for a moment); an empty list: it goes on */
  | { type: 'waiting'; names: string[] }
  /** the match is over; `result` is what the game handed to menuRequested (reason 'menu') */
  | { type: 'ended'; reason: EndReason; result?: unknown };

/** One frame at 60 Hz. */
export const STEP_MS = 1000 / 60;
/** frames between two checksums */
export const HASH_EVERY = 60;
/** frames played at most per update (the page was busy): beyond that, the game runs late and catches up */
const MAX_STEPS = 4;
/** desyncs answered by the host's state in one match; the next one ends it */
const MAX_RESYNCS = 2;
/** how long a machine keeps sending its last inputs after the end, so that the others reach the end too (ms) */
const LINGER_MS = 3000;
/** the host's state is sent over the reliable channel: larger ones end the match instead */
const MAX_STATE_CHARS = 200_000;
/** stalled this long (ms) before the menus are told who everybody waits for */
const WAIT_NOTE_MS = 500;

function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export interface NetMatchOptions<S> {
  /** frames between a local pad and the frame it applies to (default 1) */
  inputDelay?: number;
  codec?: StateCodec<S>;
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
  /** times the host's state was taken */
  resyncs = 0;
  private codec: StateCodec<S> | undefined;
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
  /** desync answers so far (every machine counts the host's resync messages) */
  private epoch = 0;
  private gone = new Set<number>();
  private delaysAt = -Infinity;
  private gaveBackAt = -Infinity;
  private stalledSince = -1;
  private waitingNames = '';
  private lingerUntil = 0;
  private lingerTimer: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  constructor(game: NetGame<S>, net: MatchNet, start: NetStart, opts: NetMatchOptions<S> = {}) {
    this.game = game;
    this.net = net;
    this.start = start;
    this.codec = opts.codec;
    this.pausedFn = opts.paused;
    this.now = opts.now ?? (() => performance.now());
    const n = start.slots.length;
    this.localSlots = start.slots.flatMap((s, i) => (s.owner === net.myId ? [i] : []));
    const adapter: RollbackGame<S> = {
      saveState: () => game.saveState(),
      loadState: (s) => game.loadState(s),
      step: (inputs, tick, replay) => this.simulate(inputs, tick, replay),
      checksum: () => game.checksum(),
    };
    const delay = opts.inputDelay ?? 1;
    this.rb = new RollbackSession<S>(adapter, n, this.localSlots, delay, Math.min(delay, 1));
    const round = start.match & 0xff;
    this.rb.send = (msg) => net.sendInput(encodeInputMsg({ ...msg, round }));
    net.onInput = (m) => {
      if (m.round === round) this.rb.receive(m);
    };
    net.inMatch = true;
    net.paused = false;
    if (!this.isHost) net.aborted = false;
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
  stats(): { tick: number; confirmed: number; rollbacks: number; rolledBackTicks: number; maxRollback: number; stalls: number; desyncs: number; resyncs: number } {
    const rb = this.rb;
    return { tick: rb.tick, confirmed: rb.confirmedTick(), rollbacks: rb.rollbacks, rolledBackTicks: rb.rolledBackTicks, maxRollback: rb.maxRollback, stalls: rb.stalls, desyncs: this.desyncs, resyncs: this.resyncs };
  }

  /** The names of the machines everybody waits for (none while the game runs). */
  waitingFor(): string[] {
    return this.waitingNames ? this.waitingNames.split('\n') : [];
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
    this.poll();
    if (this.ended) return 0;
    const rb = this.rb;
    const now = this.now();
    this.acc += Math.max(0, Math.min(dtMs, 250));
    // time sync: while this machine runs ahead of the slowest one (beyond what the network delay explains), it
    // gives back one frame at most ten times a second (a gentle slowdown)
    if (now - this.delaysAt > 1000) this.updateDelays();
    if (rb.frameAdvantage() > 1.5 && now - this.gaveBackAt > 100) {
      this.acc -= STEP_MS;
      this.gaveBackAt = now;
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
    this.afterFrames();
    return steps;
  }

  /** Play one frame now (tests and tools that keep their own clock); false when it waits for the others. */
  step(pad: (slot: number) => number): boolean {
    if (this.ended) {
      this.rb.flush();
      return false;
    }
    this.poll();
    if (this.ended) return false;
    const ok = this.advance(pad);
    this.afterFrames();
    return ok;
  }

  private advance(pad: (slot: number) => number): boolean {
    const ok = this.rb.advance((p) => (this.gone.has(this.start.slots[p]?.owner) ? 0 : pad(p) & 0xff));
    const now = this.now();
    if (ok) {
      if (this.stalledSince >= 0) {
        this.stalledSince = -1;
        this.setWaiting([]);
      }
    } else {
      if (this.stalledSince < 0) this.stalledSince = now;
      else if (now - this.stalledSince > WAIT_NOTE_MS) this.setWaiting(this.late());
    }
    return ok;
  }

  private catchUpSound(): void {
    if (!this.soundBehind) return;
    this.soundBehind = false;
    this.game.syncSound?.();
  }

  private afterFrames(): void {
    this.rb.sync();
    this.catchUpSound();
    this.checkSums();
    this.checkEnd();
    if (this.pausedFn) this.net.paused = this.pausedFn();
  }

  /** The one-way delay to each other machine (half the round trip measured by the pings). */
  private updateDelays(): void {
    this.delaysAt = this.now();
    const rb = this.rb;
    for (let p = 0; p < rb.players; p++) {
      if (rb.local.has(p)) continue;
      rb.delayTicks[p] = this.net.rtt(this.start.slots[p].owner) / 2 / STEP_MS;
    }
  }

  /** The machines nothing was heard from for a moment, or all the others. */
  private late(): string[] {
    const owners = new Set(this.start.slots.map((s) => s.owner).filter((o) => o !== this.net.myId && !this.gone.has(o)));
    const stale = this.net.members.filter((m) => owners.has(m.id) && m.stale).map((m) => m.name);
    return stale.length ? stale : [...owners].map((o) => this.net.memberName(o));
  }

  private setWaiting(names: string[]): void {
    const key = names.join('\n');
    if (key === this.waitingNames) return;
    this.waitingNames = key;
    this.onEvent({ type: 'waiting', names });
  }

  // ------------------------------------------------------------------------------------- the end

  private checkEnd(): void {
    if (this.ended || !this.requested) return;
    if (this.requested.tick <= this.rb.confirmedTick()) this.finish('menu', this.requested.result);
  }

  private finish(reason: EndReason, result?: unknown): void {
    if (this.ended) return;
    this.ended = reason;
    this.result = result;
    this.net.inMatch = false;
    this.net.paused = false;
    this.setWaiting([]);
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
    if (!this.isHost) {
      if (net.hostLost) return this.finish('host-left');
      if (net.aborted) return this.finish('aborted');
      for (const { msg } of net.take('net-end')) {
        if (Number(msg.m) !== m) continue;
        const r = String(msg.reason);
        return this.finish(r === 'menu' || r === 'aborted' || r === 'desync' ? r : 'desync');
      }
      for (const { msg } of net.take('takeover')) {
        if (Number(msg.m) === m) this.rb.forceFrom(Number(msg.p), Number(msg.from));
      }
      for (const { from, msg } of net.take('resync')) {
        if (from === net.hostId && Number(msg.m) === m) this.takeHostState(Number(msg.tick), Number(msg.epoch), String(msg.state ?? ''));
      }
    } else {
      for (const { from, msg } of net.take('resync-failed')) {
        if (Number(msg.m) === m && Number(msg.epoch) === this.epoch) {
          console.error(`network match: ${net.memberName(from)} could not take the host's state`);
          return this.endForAll('desync');
        }
      }
    }
    for (const { from, msg } of net.take('sum')) {
      if (Number(msg.m) !== m || Number(msg.epoch) !== this.epoch) continue;
      const t = Number(msg.tick);
      let map = this.theirs.get(t);
      if (!map) this.theirs.set(t, (map = new Map()));
      map.set(from, Number(msg.h) >>> 0);
    }
    this.checkMembers();
  }

  /** Machines that left: their players stand still, the others are told; the host leaving ends the match. */
  private checkMembers(): void {
    const net = this.net;
    const here = new Set(net.members.map((x) => x.id));
    for (const s of this.start.slots) {
      const id = s.owner;
      if (id === net.myId || this.gone.has(id) || here.has(id)) continue;
      this.gone.add(id);
      const slots = this.start.slots.flatMap((x, i) => (x.owner === id ? [i] : []));
      const name = net.memberName(id);
      this.onEvent({ type: 'left', id, name: name === '?' ? s.name : name, slots });
      if (id === net.hostId) return this.finish('host-left');
      if (this.isHost) {
        for (const p of slots) {
          const from = this.rb.takeOver(p);
          net.broadcast({ t: 'takeover', m: this.start.match, p, from });
        }
      }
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
      net.broadcast({ t: 'sum', m: this.start.match, epoch: this.epoch, tick: t, h });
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

  private desynced(tick: number, from: number): void {
    this.desyncs++;
    console.error(`network match ${this.start.match}: out of sync at frame ${tick} with ${this.net.memberName(from)}`);
    this.onEvent({ type: 'desync', tick, machine: this.net.memberName(from) });
    if (!this.isHost) return; // the host decides (it sees the same mismatch)
    this.sendHostState();
  }

  /** Host: everybody takes this machine's state at its last confirmed frame, or the match ends. */
  private sendHostState(): void {
    const rb = this.rb;
    const t = rb.confirmedTick() + 1;
    const snap = t === rb.tick ? this.game.saveState() : rb.snapshotAfter(t - 1);
    if (!this.codec || this.resyncs >= MAX_RESYNCS || snap === undefined) return this.endForAll('desync');
    const state = toBase64(this.codec.encode(snap));
    if (state.length > MAX_STATE_CHARS) return this.endForAll('desync');
    this.epoch++;
    this.resyncs++;
    this.afterResync(t);
    this.net.broadcast({ t: 'resync', m: this.start.match, epoch: this.epoch, tick: t, state });
    this.onEvent({ type: 'resync', tick: t });
  }

  /** Clients: the host's state at the start of frame `tick`. */
  private takeHostState(tick: number, epoch: number, state: string): void {
    if (!this.codec || epoch <= this.epoch) return;
    let ok = false;
    try {
      ok = this.rb.rebase(tick, this.codec.decode(fromBase64(state)));
    } catch {
      ok = false;
    }
    this.epoch = epoch;
    if (!ok) {
      this.net.send(this.net.hostId, { t: 'resync-failed', m: this.start.match, epoch });
      return;
    }
    this.resyncs++;
    this.afterResync(tick);
    this.rb.sync();
    this.onEvent({ type: 'resync', tick });
  }

  /** Checksums start again after the host's state, in the new epoch. */
  private afterResync(tick: number): void {
    this.theirs.clear();
    const first = Math.ceil((tick + 1) / HASH_EVERY) * HASH_EVERY + HASH_EVERY - 1;
    this.nextHash = Math.max(this.nextHash, first);
  }

  // ------------------------------------------------------------------------------------- leaving

  /**
   * The match is left behind (ended, or this machine leaves the room). After an end, this machine's last
   * inputs keep going out for a moment, so that every machine reaches the end too.
   */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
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
