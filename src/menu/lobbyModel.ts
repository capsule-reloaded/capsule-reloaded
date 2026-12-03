// The lobby of a network game (modern menus), after Boom Buds' (its src/menu/lobbyModel.ts). The host owns
// the line-up and the rules; every machine tells the host which players it brings (their controls stay
// local), the host puts them in order (its own players first, then each machine's in the order it joined) and
// sends the table to everyone. The host keeps the chat; another machine's wish to change the rules is a
// request in the chat, which the host grants with one click.
//
// Where Capsule differs from Boom Buds:
// - 1 to 4 players in all, on any number of machines (up to 4): no ten slots, no colours, no teams, no computer
//   players, no arenas or schemes. Players beyond the fourth wait (`view.waiting`) until a place is free.
// - Each player has a start level (1 to 20, the two-player game's handicap), chosen on the player's machine;
//   the host may change anybody's, which the player's machine is asked to take. Rules: rounds to win (1 to 5,
//   the original's range) and the same bugs and capsules for everyone (MatchSetup.sameDraw). No mode: it is for a single player, and a network game has two players or more.
// - Machines say whether they are ready; the host can start once every other machine is.
// - The chat's lines of "joined", "left" and "removed", and the requests, carry what happened rather than
//   English text: the menus word them in the player's language.
// - The start message carries the game's setup with the host's seed (src/net/netMatch.ts, NetStart).
//
// Messages on the control channel:
//   client -> host : mine {players:[{ctl, label, level}], ready}  |  chat-say {text}  |  chat-ask {change}
//   host -> all    : lobby {view}  |  start {start: NetStart}  |  chat {lines, reset?}
//   host -> one    : set-level {ctl, level}  |  kick {} (the machine is removed from the room, src/net/netSession.ts)

import type { NetSession } from '../net/netSession.ts';
import { READY_DELAY, type NetSetup, type NetSlot, type NetStart } from '../net/netMatch.ts';
import { LanBeacon, lanKeys } from '../net/lan.ts';
import { cpuNumber } from '../input/sets.ts';

/** players in a game at most (all machines together) */
export const MAX_PLAYERS = 4;
export const LEVEL_MIN = 1;
export const LEVEL_MAX = 20;
export const ROUNDS_MIN = 1;
export const ROUNDS_MAX = 5;

export interface LocalPlayer {
  /** the control set or gamepad it plays with (the menus' id; it only means something on its own machine) */
  ctl: string;
  /** how it plays, as its machine says it ("Keyboard: arrows", "Gamepad 2") */
  label: string;
  /** start level */
  level: number;
}

export interface LobbyPlayer {
  /** the machine it plays on */
  owner: number;
  ctl: string;
  label: string;
  /** the name in the game: the machine's, numbered when the machine brings several players */
  name: string;
  level: number;
}

export interface LobbyRules {
  roundsToWin: number;
  /** every field gets the same bugs and capsules (MatchSetup.sameDraw) */
  sameDraw: boolean;
  /** everybody starts at `level` (the players' own levels are kept for when this is off) */
  sameLevel?: boolean;
  /** the shared start level */
  level?: number;
}

/** Rules as received or asked for: values of the right kind (sameDraw off unless it is true). */
function cleanRules(r: Record<string, unknown>): LobbyRules {
  const out: LobbyRules = { roundsToWin: clampRounds(r.roundsToWin), sameDraw: r.sameDraw === true };
  if (r.sameLevel !== undefined) out.sameLevel = r.sameLevel === true;
  if (r.level !== undefined) out.level = clampLevel(r.level);
  return out;
}

export interface LobbyMachine {
  id: number;
  name: string;
  host: boolean;
  /** the host always is */
  ready: boolean;
  /** its players in the game */
  players: number;
}

export interface LobbyView {
  /** the players of the next match, left to right (at most four) */
  players: LobbyPlayer[];
  /** players who do not fit (more than four in all): they play when a place is free */
  waiting: LobbyPlayer[];
  machines: LobbyMachine[];
  rules: LobbyRules;
}

/** Something only the host may change, asked of it by another machine (a request in the chat). */
export interface LobbyChange {
  rules?: Partial<LobbyRules>;
}

/** A line of the lobby chat. */
export interface ChatLine {
  id: number;
  /** say: a message; ask: a change asked of the host; info: a machine came, left or was removed */
  kind: 'say' | 'ask' | 'info';
  /** the machine that said or asked it (for info lines: the machine it is about), and its name */
  from: number;
  name: string;
  /** say: the message */
  text: string;
  /** info: what happened */
  info?: 'joined' | 'left' | 'removed';
  /** ask: what is asked, and whether the host made the change */
  change?: LobbyChange;
  done?: boolean;
  /** Date.now() on the host */
  at: number;
}

/** players one machine may bring */
const MAX_LOCAL = MAX_PLAYERS;
/** lines the chat keeps, characters per message */
const CHAT_KEEP = 100;
const CHAT_CHARS = 200;
/** where the modern menus keep this machine's name and whether its games are listed on the home network */
export const NAME_KEY = 'capsule.modern.netName';
export const LAN_VISIBLE_KEY = 'capsule.modern.lanVisible';

function load(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private window: not kept */
  }
}

/** This machine's name in network games (as last chosen), or `fallback`. */
export function savedName(fallback: string): string {
  return cleanName(load(NAME_KEY) ?? '') || fallback;
}

export function saveName(name: string): void {
  const n = cleanName(name);
  if (n) store(NAME_KEY, n);
}

/** Whether games this machine hosts are listed on its home network (yes unless switched off). */
export function lanVisible(): boolean {
  return load(LAN_VISIBLE_KEY) !== '0';
}

/** A machine's name: one line, at most 20 characters. */
export function cleanName(name: string): string {
  return Array.from(name.replace(/\s+/g, ' ').trim()).slice(0, 20).join('');
}

/** One line of text, at most CHAT_CHARS characters (never half an emoji). */
function cleanText(text: string): string {
  return Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, CHAT_CHARS).join('');
}

export function clampLevel(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, n)) : LEVEL_MIN;
}

export function clampRounds(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(ROUNDS_MIN, Math.min(ROUNDS_MAX, n)) : 3;
}

/** A request as another machine sent it: only what it may ask for, with values of the right kind. */
function cleanChange(c: unknown): LobbyChange | null {
  if (!c || typeof c !== 'object') return null;
  const r = (c as Record<string, unknown>).rules as Record<string, unknown> | undefined;
  if (!r || typeof r !== 'object' || (r.roundsToWin === undefined && r.sameDraw === undefined && r.sameLevel === undefined && r.level === undefined)) return null;
  const rules: Partial<LobbyRules> = {};
  if (r.roundsToWin !== undefined) rules.roundsToWin = clampRounds(r.roundsToWin);
  if (r.sameDraw !== undefined) rules.sameDraw = r.sameDraw === true;
  if (r.sameLevel !== undefined) rules.sameLevel = r.sameLevel === true;
  if (r.level !== undefined) rules.level = clampLevel(r.level);
  return { rules };
}

function cleanPlayers(list: unknown): LocalPlayer[] {
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_LOCAL).map((p: Record<string, unknown>) => ({
    ctl: String(p?.ctl ?? '').slice(0, 40),
    label: String(p?.label ?? '').slice(0, 40),
    level: clampLevel(p?.level),
  }));
}

/** The host's table as received: the shape the menus draw, or null. */
function cleanView(v: unknown): LobbyView | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const player = (p: Record<string, unknown>): LobbyPlayer => ({
    owner: Number(p?.owner) || 0,
    ctl: String(p?.ctl ?? '').slice(0, 40),
    label: String(p?.label ?? '').slice(0, 40),
    name: String(p?.name ?? '').slice(0, 40),
    level: clampLevel(p?.level),
  });
  if (!Array.isArray(o.players) || !Array.isArray(o.machines)) return null;
  const machines: LobbyMachine[] = o.machines.slice(0, 16).map((m: Record<string, unknown>) => ({
    id: Number(m?.id) || 0,
    name: String(m?.name ?? '').slice(0, 40),
    host: !!m?.host,
    ready: !!m?.ready,
    players: Math.max(0, Math.min(MAX_PLAYERS, Number(m?.players) || 0)),
  }));
  const rules = (o.rules ?? {}) as Record<string, unknown>;
  return {
    players: o.players.slice(0, MAX_PLAYERS).map(player),
    waiting: Array.isArray(o.waiting) ? o.waiting.slice(0, 16).map(player) : [],
    machines,
    rules: cleanRules(rules),
  };
}

/** The host's start message as received: a setup the game can play, or null. */
export function cleanStart(v: unknown): NetStart | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const setup = o.setup as Record<string, unknown> | undefined;
  const slots = o.slots;
  if (!setup || !Array.isArray(slots) || slots.length < 2 || slots.length > MAX_PLAYERS) return null;
  const n = slots.length;
  const levels = setup.levels;
  const match = Number(o.match);
  const seed = Number(setup.seed);
  if (Number(setup.players) !== n || !Array.isArray(levels) || levels.length !== n || !Number.isInteger(match) || match < 1) return null;
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return null;
  return {
    match,
    setup: { players: n as NetSetup['players'], mode: 0, levels: levels.map((l) => clampLevel(l)), roundsToWin: clampRounds(setup.roundsToWin),
      seed,
      ...(setup.sameDraw === true ? { sameDraw: true } : setup.ownDraws === true ? { ownDraws: true } : {}),
      ...(Number.isInteger(setup.readyDelay) ? { readyDelay: Math.max(0, Math.min(600, Number(setup.readyDelay))), readyAuto: (Number(setup.readyAuto) || 0) & ((1 << n) - 1) } : {}),
    },
    slots: slots.map((x: Record<string, unknown>) => ({ owner: Number(x?.owner) || 0, ctl: String(x?.ctl ?? '').slice(0, 40), name: String(x?.name ?? '').slice(0, 40) })),
  };
}

export interface LobbyOptions {
  /** the host's rules (from the last game); what is left out takes its default (3 rounds, sameDraw off) */
  rules?: Partial<LobbyRules>;
  /** whether a player's controls are there now (a gamepad may be unplugged); all are by default */
  isAvailable?: (ctl: string) => boolean;
  /** list the host's game on the home network (default: the saved choice, see lanVisible) */
  lanVisible?: boolean;
}

export class LobbyModel {
  readonly net: NetSession;
  view: LobbyView;
  onChange: () => void = () => {};
  /** clients: the host started the match */
  onStart: (start: NetStart) => void = () => {};
  /** the chat, oldest first (the host keeps it and sends it to newcomers) */
  chat: ChatLine[] = [];
  /** this machine is ready (clients; the host always is) */
  ready = false;
  private isAvailable: (ctl: string) => boolean;
  /** host: players of every machine (the host's own under its id), and which machines are ready */
  private wants = new Map<number, LocalPlayer[]>();
  private readies = new Map<number, boolean>();
  private timer: ReturnType<typeof setInterval>;
  private beacon: LanBeacon | null = null;
  private showOnLan: boolean;
  /** this machine's players who play (their controls are there) */
  private mine: LocalPlayer[] = [];
  /** this machine's players, also those whose controls are not there now (they come back with them) */
  private wanted: LocalPlayer[] = [];
  private chatSeq = 0;
  /** host: the matches started in this room */
  private matches = 0;
  /** host: the machines in the room at the last look, with their names (for "joined" and "left") */
  private present = new Map<number, string>();
  /** host: machines it removed (their departure is said differently) */
  private removed = new Set<number>();
  private known = '';
  private disposed = false;

  constructor(net: NetSession, players: LocalPlayer[], opts: LobbyOptions = {}) {
    this.net = net;
    this.isAvailable = opts.isAvailable ?? (() => true);
    this.showOnLan = opts.lanVisible ?? lanVisible();
    this.view = { players: [], waiting: [], machines: [], rules: cleanRules({ roundsToWin: 3, ...opts.rules }) };
    this.setWanted(players);
    // back in the room after a lost connection: the host needs this machine's players again
    net.onRejoined = () => this.tellHost();
    this.timer = setInterval(() => this.poll(), 80);
    if (net.role === 'host') void this.startBeacon();
  }

  get isHost(): boolean {
    return this.net.role === 'host';
  }

  private tellHost(): void {
    this.net.send(this.net.hostId, { t: 'mine', players: this.mine, ready: this.ready });
  }

  /** This machine's players who play. */
  private setMine(players: LocalPlayer[]): void {
    this.mine = players.slice(0, MAX_LOCAL);
    if (this.isHost) {
      this.wants.set(this.net.myId, this.mine);
      this.arrange();
    } else this.tellHost();
  }

  /** This machine's players, also those whose controls are not there now: those whose controls are there play. */
  setWanted(players: LocalPlayer[]): void {
    this.wanted = players.map((p) => ({ ...p, level: clampLevel(p.level) }));
    this.refreshMine(true);
  }

  /** Controls came or went: their players come and go (`force`: tell the host anyway). */
  refreshMine(force = false): void {
    const now = this.wanted.filter((p) => this.isAvailable(p.ctl));
    const same = now.length === this.mine.length && now.every((p, i) => p === this.mine[i]);
    if (force || !same) this.setMine(now);
  }

  get myPlayers(): LocalPlayer[] {
    return this.mine;
  }

  /** This machine's players whose controls are not there now. */
  get absent(): LocalPlayer[] {
    return this.wanted.filter((p) => !this.mine.includes(p));
  }

  /** A new start level for one of this machine's players. */
  setMyLevel(ctl: string, level: number): void {
    this.setWanted(this.wanted.map((p) => (p.ctl === ctl ? { ...p, level: clampLevel(level) } : p)));
  }

  /** Clients: this machine is ready to play (or not any more). */
  setReady(on: boolean): void {
    this.ready = on;
    if (!this.isHost) this.tellHost();
  }

  // ------------------------------------------------------------------------------------- host

  /** Host: a new start level for the player at `index` of view.players (another machine's player is asked to take it). */
  setLevel(index: number, level: number): void {
    const p = this.view.players[index];
    if (!this.isHost || !p) return;
    if (p.owner === this.net.myId) return this.setMyLevel(p.ctl, level);
    const list = this.wants.get(p.owner);
    const q = list?.find((x) => x.ctl === p.ctl);
    if (q) q.level = clampLevel(level);
    this.net.send(p.owner, { t: 'set-level', ctl: p.ctl, level: clampLevel(level) });
    this.arrange();
  }

  setRules(r: LobbyRules): void {
    if (!this.isHost) return;
    this.view.rules = cleanRules(r as unknown as Record<string, unknown>);
    this.arrange();
  }

  /** Host: rebuild the table and send it to everyone. */
  private arrange(): void {
    if (!this.isHost) return;
    const net = this.net;
    const machines = [net.myId, ...net.members.filter((m) => m.open).map((m) => m.id)];
    const players: LobbyPlayer[] = [];
    const waiting: LobbyPlayer[] = [];
    const list: LobbyMachine[] = [];
    for (const id of machines) {
      // bots (src/input/cpu.ts) are the host's only: it plays them and sends their pads as its own players' pads
      const own = (this.wants.get(id) ?? []).filter((p) => id === net.myId || !cpuNumber(p.ctl));
      const who = id === net.myId ? net.name : net.memberName(id);
      const people = own.filter((p) => !cpuNumber(p.ctl));
      let placed = 0;
      own.forEach((p) => {
        // (the same level for everyone: the players' own levels wait for when it is off)
        const level = this.view.rules.sameLevel ? (this.view.rules.level ?? 1) : p.level;
        const bot = cpuNumber(p.ctl);
        const name = bot ? `Bot ${bot}` : people.length > 1 ? `${who} ${people.indexOf(p) + 1}` : who;
        const entry: LobbyPlayer = { owner: id, ctl: p.ctl, label: p.label, level, name };
        if (players.length < MAX_PLAYERS) {
          players.push(entry);
          placed++;
        } else waiting.push(entry);
      });
      list.push({ id, name: who, host: id === net.myId, ready: id === net.myId || !!this.readies.get(id), players: placed });
    }
    this.view = { players, waiting, machines: list, rules: this.view.rules };
    net.broadcast({ t: 'lobby', view: this.view });
    this.beacon?.update({ players: players.length, rounds: this.view.rules.roundsToWin, host: net.name });
    this.onChange();
  }

  /** Host: why the match cannot start yet ('players': fewer than two; 'ready': somebody is not ready), or null. */
  check(): { why: 'players' } | { why: 'ready'; names: string[] } | null {
    if (this.view.players.length < 2) return { why: 'players' };
    const names = this.view.machines.filter((m) => !m.ready && m.players > 0).map((m) => m.name);
    if (names.length) return { why: 'ready', names };
    return null;
  }

  /** Host: start the match on every machine; returns what this machine starts it with. */
  start(): NetStart {
    const v = this.view;
    const seed = crypto.getRandomValues(new Uint32Array(1))[0];
    const setup: NetSetup = {
      players: v.players.length as NetSetup['players'],
      mode: 0,
      levels: v.players.map((p) => p.level),
      roundsToWin: v.rules.roundsToWin,
      seed,
    };
    // the same bugs and capsules for everyone: part of the start message, so every machine plays the same game;
    // otherwise every field draws from random numbers of its own (MatchSetup.ownDraws), so that a player's pads
    // arriving late never change another player's capsules
    if (v.rules.sameDraw) setup.sameDraw = true;
    else setup.ownDraws = true;
    // GET READY waits for every player (a rule of network games, MatchSetup.readyDelay); the bots are ready at once
    setup.readyDelay = READY_DELAY;
    setup.readyAuto = v.players.reduce((bits, p, i) => (cpuNumber(p.ctl) ? bits | (1 << i) : bits), 0);
    const slots: NetSlot[] = v.players.map((p) => ({ owner: p.owner, ctl: p.ctl, name: p.name }));
    const start: NetStart = { match: ++this.matches, setup, slots };
    this.net.setOpen(false);
    this.beacon?.stop();
    this.net.aborted = false;
    this.net.broadcast({ t: 'start', start });
    return start;
  }

  /** Back in the lobby after a match (controls may have come and gone meanwhile: nobody listened). */
  resume(): void {
    this.net.aborted = false;
    if (this.isHost) {
      this.net.setOpen(true);
      if (this.showOnLan) this.beacon?.start();
    }
    // (the host arranges the table again; the others tell the host their players)
    this.refreshMine(true);
  }

  private async startBeacon(): Promise<void> {
    if (!this.showOnLan) return;
    const keys = await lanKeys(this.net.relay);
    // (the choice may have changed while the keys were looked up, the lobby closed or a match started)
    if (!this.showOnLan || this.disposed || !this.net.open) return;
    if (!keys.length || !this.isHost || !this.net.code || this.beacon) return;
    this.beacon = new LanBeacon(this.net.relay, keys, {
      code: this.net.code,
      host: this.net.name,
      players: this.view.players.length,
      max: MAX_PLAYERS,
      rounds: this.view.rules.roundsToWin,
    });
    this.beacon.start();
  }

  /** Whether the host's game is listed on the home network (the choice is kept). */
  get lanVisible(): boolean {
    return this.showOnLan;
  }

  setLanVisible(on: boolean): void {
    this.showOnLan = on;
    store(LAN_VISIBLE_KEY, on ? '1' : '0');
    if (!this.isHost) return;
    if (on && !this.beacon) void this.startBeacon();
    else if (on) this.beacon?.start();
    else this.beacon?.stop();
  }

  // ------------------------------------------------------------------------------------- chat

  /** Say something to everybody in the room. */
  say(text: string): void {
    const t = cleanText(text);
    if (!t) return;
    if (this.isHost) this.post({ kind: 'say', from: this.net.myId, name: this.net.name, text: t });
    else this.net.send(this.net.hostId, { t: 'chat-say', text: t });
  }

  /** Not the host: ask it for a change, which everybody sees in the chat. */
  ask(change: LobbyChange): void {
    this.net.send(this.net.hostId, { t: 'chat-ask', change });
  }

  /** Host: make the change that a request of the chat asks for. */
  grant(id: number): void {
    const line = this.chat.find((l) => l.id === id);
    if (!this.isHost || !line || line.kind !== 'ask' || line.done || !line.change) return;
    if (line.change.rules) this.setRules({ ...this.view.rules, ...line.change.rules });
    this.update({ ...line, done: true });
  }

  /** Host: remove a machine from the room (and so its players). */
  kick(id: number): void {
    if (!this.isHost || !this.present.has(id)) return;
    this.removed.add(id);
    this.post({ kind: 'info', info: 'removed', from: id, name: this.net.memberName(id), text: '' });
    this.net.kick(id);
  }

  /** Host: a new line, for everybody. */
  private post(l: Omit<ChatLine, 'id' | 'at'>): void {
    const line: ChatLine = { ...l, id: ++this.chatSeq, at: Date.now() };
    this.chat.push(line);
    if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
    this.net.broadcast({ t: 'chat', lines: [line] });
    this.onChange();
  }

  /** Host: a line changed (a request updated or granted). */
  private update(line: ChatLine): void {
    const i = this.chat.findIndex((l) => l.id === line.id);
    if (i < 0) return;
    this.chat[i] = line;
    this.net.broadcast({ t: 'chat', lines: [line] });
    this.onChange();
  }

  /** Host: a machine asked for a change (the same request again within 5 s updates its line). */
  private asked(from: number, raw: unknown): void {
    const c = cleanChange(raw);
    if (!c) return;
    const last = this.chat[this.chat.length - 1];
    if (last?.kind === 'ask' && !last.done && last.from === from && Date.now() - last.at < 5000) {
      this.update({ ...last, change: c, at: Date.now() });
    } else this.post({ kind: 'ask', from, name: this.net.memberName(from), text: '', change: c });
  }

  /** Host: say who came and who left; a newcomer gets the chat so far. */
  private membersChanged(ids: Set<number>): void {
    const net = this.net;
    for (const id of ids) {
      if (this.present.has(id)) continue;
      const name = net.memberName(id);
      this.present.set(id, name);
      net.send(id, { t: 'chat', lines: this.chat, reset: true });
      this.post({ kind: 'info', info: 'joined', from: id, name, text: '' });
    }
    for (const [id, name] of [...this.present]) {
      if (ids.has(id)) continue;
      this.present.delete(id);
      this.readies.delete(id);
      if (!this.removed.delete(id)) this.post({ kind: 'info', info: 'left', from: id, name, text: '' });
    }
  }

  // ------------------------------------------------------------------------------------- messages

  private poll(): void {
    const net = this.net;
    if (this.isHost) {
      let changed = false;
      for (const { from, msg } of net.take('mine')) {
        this.wants.set(from, cleanPlayers(msg.players));
        this.readies.set(from, !!msg.ready);
        changed = true;
      }
      for (const { from, msg } of net.take('chat-say')) {
        const t = cleanText(String(msg.text ?? ''));
        if (t) this.post({ kind: 'say', from, name: net.memberName(from), text: t });
      }
      for (const { from, msg } of net.take('chat-ask')) this.asked(from, msg.change);
      // (what only the host sends: another machine sending it is ignored)
      for (const t of ['lobby', 'start', 'chat', 'set-level']) net.take(t);
      // machines that left lose their players; newcomers get the current table
      const ids = new Set(net.members.filter((m) => m.open).map((m) => m.id));
      for (const id of [...this.wants.keys()]) {
        if (id !== net.myId && !ids.has(id)) {
          this.wants.delete(id);
          changed = true;
        }
      }
      const sig = [...ids].sort().join(',');
      if (sig !== this.known) {
        this.known = sig;
        changed = true;
        this.membersChanged(ids);
      }
      if (changed) this.arrange();
    } else {
      // what only the host may send is only taken from the host (another machine cannot rewrite the table, the
      // chat or start a match); what only clients send is dropped
      const host = net.hostId;
      const lobby = net.take('lobby').filter((x) => x.from === host);
      if (lobby.length) {
        const v = cleanView(lobby[lobby.length - 1].msg.view);
        if (v) {
          this.view = v;
          this.onChange();
        }
      }
      for (const { from, msg } of net.take('set-level')) {
        if (from === host) this.setMyLevel(String(msg.ctl), Number(msg.level));
      }
      net.take('mine');
      net.take('chat-say');
      net.take('chat-ask');
      for (const { msg } of net.take('chat').filter((x) => x.from === host)) {
        if (msg.reset) this.chat = [];
        for (const l of (msg.lines as ChatLine[] | undefined) ?? []) {
          const i = this.chat.findIndex((x) => x.id === l.id);
          if (i >= 0) this.chat[i] = l;
          else this.chat.push(l);
        }
        if (this.chat.length > CHAT_KEEP) this.chat.splice(0, this.chat.length - CHAT_KEEP);
        this.onChange();
      }
      const start = net.take('start').filter((x) => x.from === host);
      if (start.length) {
        const s = cleanStart(start[start.length - 1].msg.start);
        if (s) this.onStart(s);
      }
      // the member list (pings, names) changes the display too
      const sig = net.members.map((m) => `${m.id}:${m.open}:${!!m.stale}`).join(',');
      if (sig !== this.known) {
        this.known = sig;
        this.onChange();
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    clearInterval(this.timer);
    this.net.onRejoined = null;
    this.beacon?.stop();
    this.beacon = null;
  }
}
