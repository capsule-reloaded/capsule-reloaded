// The lobby of a network game (src/menu/lobbyModel.ts): the host's table of players (4 at most, left to
// right), start levels, rounds, ready states, the chat, and the start message every machine starts from.

import { describe, it, expect } from 'vitest';
import { LobbyModel, type LocalPlayer } from '../src/menu/lobbyModel.ts';
import type { NetSession, CtlMsg } from '../src/net/netSession.ts';
import type { NetStart } from '../src/net/netMatch.ts';
import { MemoryRelay } from '../src/net/relay.ts';

const wait = (ms = 400) => new Promise((r) => setTimeout(r, ms));

class Room {
  nets: LobbyNet[] = [];
}

/** What the lobby uses of a NetSession, in memory. */
class LobbyNet {
  role: 'host' | 'client';
  myId: number;
  hostId: number;
  name: string;
  members: { id: number; name: string; open: boolean; stale?: boolean }[] = [];
  aborted = false;
  open = true;
  onRejoined: (() => void) | null = null;
  relay = new MemoryRelay();
  code = 'ABCDEF';
  kicked: number[] = [];
  private ctl: { from: number; msg: CtlMsg }[] = [];
  private room: Room;

  constructor(room: Room, id: number, hostId: number, name: string) {
    this.room = room;
    this.myId = id;
    this.hostId = hostId;
    this.role = id === hostId ? 'host' : 'client';
    this.name = name;
    for (const n of room.nets) {
      n.members.push({ id, name, open: true });
      this.members.push({ id: n.myId, name: n.name, open: true });
    }
    room.nets.push(this);
  }

  leave(): void {
    this.room.nets = this.room.nets.filter((n) => n !== this);
    for (const n of this.room.nets) n.members = n.members.filter((m) => m.id !== this.myId);
  }

  send(to: number, msg: CtlMsg): void {
    const n = this.room.nets.find((x) => x.myId === to);
    const copy = JSON.parse(JSON.stringify(msg));
    if (n) setTimeout(() => n.ctl.push({ from: this.myId, msg: copy }), 5);
  }

  broadcast(msg: CtlMsg): void {
    for (const m of this.members) this.send(m.id, msg);
  }

  take(t: string): { from: number; msg: CtlMsg }[] {
    const out = this.ctl.filter((m) => m.msg.t === t);
    if (out.length) this.ctl = this.ctl.filter((m) => m.msg.t !== t);
    return out;
  }

  memberName(id: number): string {
    if (id === this.myId) return this.name;
    return this.members.find((m) => m.id === id)?.name ?? '?';
  }

  setOpen(open: boolean): void {
    this.open = open;
  }

  kick(id: number): void {
    this.kicked.push(id);
  }
}

const p = (ctl: string, level = 1): LocalPlayer => ({ ctl, label: ctl, level });
const asNet = (n: LobbyNet) => n as unknown as NetSession;

describe('LobbyModel', () => {
  it('puts the players in order, four at most, with their levels; starts everybody with the same setup', async () => {
    const room = new Room();
    const hn = new LobbyNet(room, 1, 1, 'Ann');
    const host = new LobbyModel(asNet(hn), [p('keys-right', 4)], { lanVisible: false, rules: { roundsToWin: 2 } });
    const an = new LobbyNet(room, 2, 1, 'Bob');
    const a = new LobbyModel(asNet(an), [p('pad0', 7), p('keys-left', 2)], { lanVisible: false });
    const bn = new LobbyNet(room, 3, 1, 'Cy');
    const b = new LobbyModel(asNet(bn), [p('pad0'), p('pad1')], { lanVisible: false });
    await wait();
    const names = (m: LobbyModel) => m.view.players.map((x) => `${x.name}:${x.level}`);
    expect(names(host)).toEqual(['Ann:4', 'Bob 1:7', 'Bob 2:2', 'Cy 1:1']);
    expect(host.view.waiting.map((x) => x.name)).toEqual(['Cy 2']);
    expect(names(a)).toEqual(names(host));
    expect(names(b)).toEqual(names(host));
    expect(b.view.rules.roundsToWin).toBe(2);
    // the clients are not ready yet
    expect(host.check()).toEqual({ why: 'ready', names: ['Bob', 'Cy'] });
    a.setReady(true);
    b.setReady(true);
    // a player changes their level; the host changes another one's (its machine takes it)
    a.setMyLevel('keys-left', 30);
    host.setLevel(3, 9);
    await wait();
    expect(names(b)).toEqual(['Ann:4', 'Bob 1:7', 'Bob 2:20', 'Cy 1:9']);
    expect(b.myPlayers[0].level).toBe(9);
    expect(host.check()).toBeNull();
    // the start: one setup for everybody
    let got: NetStart | null = null;
    a.onStart = (s) => (got = s);
    const start = host.start();
    await wait();
    expect(got).toEqual(start);
    expect(hn.open).toBe(false);
    expect(start.match).toBe(1);
    expect(start.setup).toMatchObject({ players: 4, mode: 0, levels: [4, 7, 20, 9], roundsToWin: 2 });
    expect(Number.isInteger(start.setup.seed)).toBe(true);
    expect(start.slots.map((s) => [s.owner, s.ctl])).toEqual([[1, 'keys-right'], [2, 'pad0'], [2, 'keys-left'], [3, 'pad0']]);
    // back in the lobby; a machine leaves: the waiting player gets its place
    host.resume();
    an.leave();
    await wait();
    expect(names(host)).toEqual(['Ann:4', 'Cy 1:9', 'Cy 2:1']);
    expect(host.chat.map((l) => [l.kind, l.info, l.name])).toEqual([
      ['info', 'joined', 'Bob'],
      ['info', 'joined', 'Cy'],
      ['info', 'left', 'Bob'],
    ]);
    for (const m of [host, a, b]) m.dispose();
  });

  it('a request in the chat changes the rounds once the host grants it', async () => {
    const room = new Room();
    const host = new LobbyModel(asNet(new LobbyNet(room, 1, 1, 'Ann')), [p('k')], { lanVisible: false });
    const a = new LobbyModel(asNet(new LobbyNet(room, 2, 1, 'Bob')), [p('k')], { lanVisible: false });
    a.say('  hello   there ');
    a.ask({ rules: { roundsToWin: 9 } });
    await wait();
    const ask = host.chat.find((l) => l.kind === 'ask')!;
    expect(ask.change).toEqual({ rules: { roundsToWin: 5 } });
    expect(host.chat.find((l) => l.kind === 'say')?.text).toBe('hello there');
    expect(host.check()).toEqual({ why: 'ready', names: ['Bob'] });
    host.grant(ask.id);
    await wait();
    expect(a.view.rules.roundsToWin).toBe(5);
    expect(a.chat.find((l) => l.id === ask.id)?.done).toBe(true);
    host.dispose();
    a.dispose();
  });

  it('same bugs and capsules for everyone: a rule of the host, on every machine and in the start message', async () => {
    const room = new Room();
    const hn = new LobbyNet(room, 1, 1, 'Ann');
    const host = new LobbyModel(asNet(hn), [p('k', 3)], { lanVisible: false, rules: { sameDraw: true } });
    const a = new LobbyModel(asNet(new LobbyNet(room, 2, 1, 'Bob')), [p('k', 5)], { lanVisible: false });
    await wait();
    expect(host.view.rules).toEqual({ roundsToWin: 3, sameDraw: true });
    expect(a.view.rules.sameDraw).toBe(true);
    let got: NetStart | null = null;
    a.onStart = (s) => (got = s);
    a.setReady(true);
    await wait();
    const start = host.start();
    await wait();
    expect(start.setup.sameDraw).toBe(true);
    expect(got).toEqual(start);
    // back in the lobby, the host turns it off: the next start says nothing of it (off)
    host.resume();
    host.setRules({ ...host.view.rules, sameDraw: false });
    await wait();
    expect(a.view.rules.sameDraw).toBe(false);
    const next = host.start();
    await wait();
    expect(next.setup.sameDraw).toBeUndefined();
    expect((got as NetStart | null)?.setup.sameDraw).toBeUndefined();
    // another machine asks for it in the chat; the host grants it (rounds unchanged)
    host.resume();
    a.ask({ rules: { sameDraw: true } });
    await wait();
    const ask = host.chat.find((l) => l.kind === 'ask')!;
    expect(ask.change).toEqual({ rules: { sameDraw: true } });
    host.grant(ask.id);
    await wait();
    expect(a.view.rules).toEqual({ roundsToWin: 3, sameDraw: true });
    host.dispose();
    a.dispose();
  });

  it('needs two players', async () => {
    const room = new Room();
    const host = new LobbyModel(asNet(new LobbyNet(room, 1, 1, 'Ann')), [p('k')], { lanVisible: false });
    await wait(100);
    expect(host.check()).toEqual({ why: 'players' });
    host.dispose();
  });

  it('takes what only the host may send from the host only', async () => {
    const room = new Room();
    const hn = new LobbyNet(room, 1, 1, 'Ann');
    const host = new LobbyModel(asNet(hn), [p('k', 3)], { lanVisible: false });
    const an = new LobbyNet(room, 2, 1, 'Bob');
    const a = new LobbyModel(asNet(an), [p('k')], { lanVisible: false });
    const bn = new LobbyNet(room, 3, 1, 'Cy');
    const b = new LobbyModel(asNet(bn), [p('k')], { lanVisible: false });
    await wait();
    const before = JSON.stringify(a.view);
    let started = false;
    a.onStart = () => (started = true);
    // Cy is not the host: its table, chat lines and start message are not taken
    bn.broadcast({ t: 'lobby', view: { players: [], waiting: [], machines: [], rules: { roundsToWin: 5 } } });
    bn.broadcast({ t: 'chat', lines: [{ id: 99, kind: 'say', from: 1, name: 'Ann', text: 'forged', at: 0 }], reset: true });
    bn.broadcast({ t: 'start', start: { match: 1, setup: { players: 2, mode: 0, levels: [1, 1], roundsToWin: 1, seed: 1 }, slots: [] } });
    bn.send(2, { t: 'set-level', ctl: 'k', level: 20 });
    await wait();
    expect(JSON.stringify(a.view)).toBe(before);
    expect(a.chat.some((l) => l.text === 'forged')).toBe(false);
    expect(a.chat.length).toBeGreaterThan(0);
    expect(started).toBe(false);
    expect(a.myPlayers[0].level).toBe(1);
    // a start message of the host that the game cannot play is refused too
    hn.broadcast({ t: 'start', start: { match: 1, setup: { players: 3, mode: 0, levels: [1, 1], roundsToWin: 1, seed: 1 }, slots: [{ owner: 1 }, { owner: 2 }] } });
    await wait();
    expect(started).toBe(false);
    for (const m of [host, a, b]) m.dispose();
  });

  it('is not listed on the home network when that is switched off while it gets ready to be', async () => {
    class HomeRelay extends MemoryRelay {
      readonly local = true;
    }
    for (const off of [false, true]) {
      const room = new Room();
      const hn = new LobbyNet(room, 1, 1, 'Ann');
      hn.relay = new HomeRelay();
      const host = new LobbyModel(asNet(hn), [p('k')], { lanVisible: true });
      // (the address keys are being looked up: switched off meanwhile)
      if (off) host.setLanVisible(false);
      await wait(50);
      expect((host as unknown as { beacon: unknown }).beacon !== null).toBe(!off);
      host.dispose();
    }
  });
});
