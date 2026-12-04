// What the network match tests share: machines connected through an in-memory network with latency, jitter
// and loss (inputs may be lost, control messages arrive in order), each running its own copy of a game
// through a NetMatch (src/net/netMatch.ts), on a virtual clock.

import { cpuNumber } from '../src/input/sets.ts';
import { NetMatch, READY_DELAY, STEP_MS, type MatchNet, type NetGame, type NetMatchEvent, type NetStart, type NetMatchOptions } from '../src/net/netMatch.ts';
import { decodeInputMsg } from '../src/net/mesh.ts';
import type { InputMsg } from '../src/net/rollback.ts';
import type { CtlMsg } from '../src/net/netSession.ts';

export interface Conditions {
  /** one-way delay (ms) */
  latency: number;
  /** extra delay, up to (ms) */
  jitter: number;
  /** share of input messages lost (0 to 1) */
  loss: number;
}

export function lcg(seed: number): () => number {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

interface Pkt {
  at: number;
  to: number;
  from: number;
  input?: ArrayBuffer;
  ctl?: CtlMsg;
}

export class Hub {
  now = 0;
  readonly nets = new Map<number, FakeNet>();
  /** names of every machine that was here */
  readonly names = new Map<number, string>();
  private queue: Pkt[] = [];
  private ctlAt = new Map<string, number>();
  readonly rnd: () => number;
  cond: Conditions;
  /** input messages sent / lost */
  sent = 0;
  lost = 0;

  constructor(cond: Conditions, seed = 1234) {
    this.cond = cond;
    this.rnd = lcg(seed);
  }

  private delay(): number {
    return this.cond.latency + this.rnd() * this.cond.jitter;
  }

  postInput(from: number, data: ArrayBuffer): void {
    for (const to of this.nets.keys()) {
      if (to === from || !this.nets.get(from)!.sees(to)) continue;
      this.sent++;
      if (this.rnd() < this.cond.loss) {
        this.lost++;
        continue;
      }
      this.queue.push({ at: this.now + this.delay(), to, from, input: data.slice(0) });
    }
  }

  postCtl(from: number, to: number, msg: CtlMsg): void {
    // reliable and ordered: never before the previous message between the same two machines
    const key = `${from}>${to}`;
    const at = Math.max(this.ctlAt.get(key) ?? 0, this.now + this.delay());
    this.ctlAt.set(key, at);
    this.queue.push({ at, to, from, ctl: JSON.parse(JSON.stringify(msg)) });
  }

  /** Deliver what is due. */
  deliver(): void {
    const due = this.queue.filter((q) => q.at <= this.now).sort((a, b) => a.at - b.at);
    if (!due.length) return;
    this.queue = this.queue.filter((q) => q.at > this.now);
    for (const q of due) {
      const net = this.nets.get(q.to);
      if (!net || !net.sees(q.from)) continue;
      if (q.input) {
        const m = decodeInputMsg(q.input);
        if (m && net.onInput) net.onInput(m, q.from);
      } else if (q.ctl) net.receiveCtl(q.from, q.ctl);
    }
  }

  /** The link between machines `a` and `b` breaks (each loses the other; both keep their other links). */
  cut(a: number, b: number): void {
    this.nets.get(a)?.memberGone(b);
    this.nets.get(b)?.memberGone(a);
  }

  /** Machine `id` leaves (its connection is gone for everybody). */
  leave(id: number): void {
    const gone = this.nets.get(id);
    this.nets.delete(id);
    for (const n of this.nets.values()) n.memberGone(id);
    if (gone) gone.left = true;
  }
}

export class FakeNet implements MatchNet {
  readonly myId: number;
  hostId: number;
  role: 'host' | 'client';
  members: { id: number; name: string; stale?: boolean; away?: boolean }[] = [];
  onInput: ((msg: InputMsg & { round: number }, from: number) => void) | null = null;
  hostLost = false;
  aborted = false;
  inMatch = false;
  paused = false;
  left = false;
  private ctl: { from: number; msg: CtlMsg }[] = [];
  private hub: Hub;
  readonly name: string;

  constructor(hub: Hub, id: number, hostId: number, name: string) {
    this.hub = hub;
    this.myId = id;
    this.hostId = hostId;
    this.role = id === hostId ? 'host' : 'client';
    this.name = name;
    hub.nets.set(id, this);
    hub.names.set(id, name);
  }

  sees(id: number): boolean {
    return this.members.some((m) => m.id === id);
  }

  memberGone(id: number): void {
    this.members = this.members.filter((m) => m.id !== id);
    if (id === this.hostId) this.hostLost = true;
  }

  receiveCtl(from: number, msg: CtlMsg): void {
    if (msg.t === 'abort' && from === this.hostId) this.aborted = true;
    else this.ctl.push({ from, msg });
  }

  sendInput(data: ArrayBuffer): void {
    if (!this.left) this.hub.postInput(this.myId, data);
  }

  broadcast(msg: CtlMsg): void {
    if (this.left) return;
    for (const m of this.members) this.hub.postCtl(this.myId, m.id, msg);
  }

  send(to: number, msg: CtlMsg): void {
    if (!this.left) this.hub.postCtl(this.myId, to, msg);
  }

  take(t: string): { from: number; msg: CtlMsg }[] {
    const out = this.ctl.filter((m) => m.msg.t === t);
    if (out.length) this.ctl = this.ctl.filter((m) => m.msg.t !== t);
    return out;
  }

  rtt(): number {
    return 2 * this.hub.cond.latency + this.hub.cond.jitter;
  }

  memberName(id: number): string {
    if (id === this.myId) return this.name;
    return this.members.find((m) => m.id === id)?.name ?? this.hub.names.get(id) ?? '?';
  }
}

export interface Machine<S> {
  net: FakeNet;
  game: NetGame<S>;
  match: NetMatch<S>;
  events: NetMatchEvent[];
  /** checksum after each frame, by tick (a frame played again replaces it) */
  sums: Map<number, number>;
  /** frames played again */
  replayed: number;
}

/**
 * `perMachine[i]` players on machine i (machine 0 hosts), left to right. `makeGame(start, i)` makes machine i's
 * game, started with the host's setup.
 */
export function connect<S>(
  hub: Hub,
  perMachine: number[],
  makeGame: (start: NetStart, i: number) => NetGame<S>,
  opts: (i: number) => NetMatchOptions<S> = () => ({}),
  levels?: number[],
  /** the controls of slot i, as the lobby names them (a bot: cpu<n>.<difficulty>); `pad<j>` by default */
  ctlOf?: (slot: number) => string | undefined,
  /** GET READY's wait after the last player (MatchSetup.readyDelay, as the lobby sets it); below 0: the original's */
  readyDelay = READY_DELAY,
  /** more of the setup (tools/dev/net-latency.ts: `settleDelay`) */
  extra: Partial<NetStart['setup']> = {},
): { machines: Machine<S>[]; start: NetStart } {
  const ids = perMachine.map((_, i) => 100 + i);
  const names = perMachine.map((_, i) => `M${i}`);
  const nets = ids.map((id, i) => new FakeNet(hub, id, ids[0], names[i]));
  for (const n of nets) n.members = nets.filter((x) => x !== n).map((x) => ({ id: x.myId, name: x.name }));
  const slots = perMachine.flatMap((k, i) => Array.from({ length: k }, (_, j) => ({ owner: ids[i], ctl: `pad${j}`, name: k > 1 ? `${names[i]} ${j + 1}` : names[i] })));
  slots.forEach((s, i) => (s.ctl = ctlOf?.(i) ?? s.ctl));
  const players = slots.length as 1 | 2 | 3 | 4;
  // (as the lobby starts network matches, LobbyModel.start: every field from its own random numbers; GET READY waits
  // for every player, the bots at once)
  const start: NetStart = { match: 1, setup: { players, mode: 0, levels: levels ?? slots.map(() => 5), roundsToWin: 3, seed: 0x5eed1234, ownDraws: players >= 2 }, slots };
  if (players >= 2 && readyDelay >= 0) {
    start.setup.readyDelay = readyDelay;
    start.setup.readyAuto = slots.reduce((bits, s, i) => (cpuNumber(s.ctl) ? bits | (1 << i) : bits), 0);
  }
  Object.assign(start.setup, extra);
  const machines = nets.map((net, i) => {
    const game = makeGame(start, i);
    const match = new NetMatch<S>(game, net, start, { now: () => hub.now, ...opts(i) });
    const m: Machine<S> = { net, game, match, events: [], sums: new Map(), replayed: 0 };
    match.onEvent = (e) => m.events.push(e);
    match.onFrame = (tick, replay) => {
      m.sums.set(tick, game.checksum() >>> 0);
      if (replay) m.replayed++;
    };
    return m;
  });
  return { machines, start };
}

/** Pads that change every few frames, as people press buttons (deterministic for a slot and a frame). */
export function scriptedPads(seed: number, frames: number, slots: number, mask = 0x7f): number[][] {
  const rnd = lcg(seed);
  const out: number[][] = [];
  for (let s = 0; s < slots; s++) {
    const row: number[] = [];
    let v = 0;
    for (let t = 0; t < frames + 200; t++) {
      if (rnd() < 0.1) v = Math.floor(rnd() * 256) & mask;
      row.push(v);
    }
    out.push(row);
  }
  return out;
}

export interface RunOptions {
  /** frames each machine plays */
  frames: number;
  /** the pad of `slot` when the machine is at frame `tick` */
  pad: (slot: number, tick: number) => number;
  /** machine i starts this many ms late */
  lateStart?: (i: number) => number;
  /** called before every step of the clock */
  before?: (now: number) => void;
  /** display frames are not regular: up to this many ms of extra time between two */
  displayJitter?: number;
}

/**
 * Run every machine on the virtual clock until each has played `frames` frames (or its match ended) and every
 * input up to there is confirmed everywhere.
 */
export function run<S>(hub: Hub, machines: Machine<S>[], o: RunOptions): void {
  const rnd = lcg(99);
  const last = machines.map(() => 0);
  const limit = o.frames * STEP_MS * 6 + 20_000;
  const live = () => machines.filter((m) => !m.net.left);
  for (; hub.now < limit; hub.now += 4) {
    o.before?.(hub.now);
    hub.deliver();
    let busy = false;
    machines.forEach((m, i) => {
      if (m.net.left) return;
      const at = o.lateStart?.(i) ?? 0;
      if (hub.now < at) {
        busy = true;
        return;
      }
      const due = last[i] + STEP_MS + (o.displayJitter ? rnd() * o.displayJitter : 0);
      if (hub.now < due && last[i] > 0) {
        busy = true;
        return;
      }
      const dt = last[i] > 0 ? hub.now - last[i] : STEP_MS;
      last[i] = hub.now;
      if (m.match.ended) return;
      if (m.match.tick >= o.frames) {
        m.match.rb.flush();
        m.match.rb.sync();
        return;
      }
      busy = true;
      m.match.update(dt, (slot) => o.pad(slot, m.match.tick));
    });
    const lm = live();
    const settled = lm.every((m) => m.match.ended || (m.match.tick >= o.frames && m.match.rb.confirmedTick() >= o.frames - 1));
    if (!busy && settled) break;
  }
  for (const m of live()) m.match.rb.sync();
}

/** Ticks up to which every machine (of `ms`) has confirmed every input. */
export function confirmedEverywhere<S>(ms: Machine<S>[]): number {
  return Math.min(...ms.map((m) => m.match.rb.confirmedTick()));
}

/** The first tick (up to `upTo`) at which two machines' checksums differ, or -1; also how many were compared. */
export function firstDifference<S>(ms: Machine<S>[], upTo: number, from = 0): { tick: number; compared: number } {
  let compared = 0;
  for (let t = from; t <= upTo; t++) {
    const ref = ms[0].sums.get(t);
    for (const m of ms.slice(1)) {
      const h = m.sums.get(t);
      if (ref === undefined || h === undefined || h !== ref) return { tick: t, compared };
    }
    compared++;
  }
  return { tick: -1, compared };
}
