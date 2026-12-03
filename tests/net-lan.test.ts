// The LAN server (server/lan-server.ts): its relay for the room handshake (/signal), rooms and the games on the
// home network found through it, and the pages it serves pointing at it (meta tag capsule-relay).

import { describe, it, expect, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { attachSignaling } from '../server/lan-server.ts';
import { LocalRelay } from '../src/net/relay.ts';
import { RoomSignaling } from '../src/net/room.ts';
import { LanBeacon, LanScanner, lanKeys } from '../src/net/lan.ts';
import { ROOT } from '../tools/lib/node-host.ts';

const settle = (ms = 60) => new Promise((r) => setTimeout(r, ms));

async function relayServer(): Promise<{ server: Server; url: string }> {
  const server = createServer((_req, res) => res.writeHead(404).end());
  attachSignaling(server);
  await new Promise<void>((res) => server.listen(0, '127.0.0.1', res));
  const port = (server.address() as { port: number }).port;
  return { server, url: `ws://127.0.0.1:${port}/signal` };
}

const servers: Server[] = [];
afterAll(() => {
  for (const s of servers) s.close();
});

describe('LAN relay', () => {
  it('relays messages to the subscribers of a topic, and nobody else', async () => {
    const { server, url } = await relayServer();
    servers.push(server);
    const a = new LocalRelay(url);
    const b = new LocalRelay(url);
    await a.start();
    await b.start();
    expect(a.local).toBe(true);
    const got: string[] = [];
    b.subscribe('t1', (d) => got.push(`t1:${Array.from(d).join(',')}`));
    b.subscribe('t2', (d) => got.push(`t2:${Array.from(d).join(',')}`));
    await settle();
    a.publish('t1', new Uint8Array([1, 2, 3]));
    a.publish('t3', new Uint8Array([9]));
    await settle();
    expect(got).toEqual(['t1:1,2,3']);
    a.close();
    b.close();
  });

  it('carries the room handshake (no encryption on a local relay) and the games of the home network', async () => {
    const { server, url } = await relayServer();
    servers.push(server);
    const relays = [new LocalRelay(url), new LocalRelay(url), new LocalRelay(url)];
    for (const r of relays) await r.start();
    const host = new RoomSignaling(relays[0], 'Host');
    const code = await host.create();
    const guest = new RoomSignaling(relays[1], 'Guest');
    const r = await guest.join(code);
    expect(r.ok && r.hostId).toBe(host.id);
    // games on the home network: every client of a local relay meets on the key "local"
    expect(await lanKeys(relays[2])).toEqual(['local']);
    const scanner = new LanScanner(relays[2], ['local']);
    await settle();
    const beacon = new LanBeacon(relays[0], ['local'], { code, host: 'Host', players: 2, max: 4, rounds: 3 });
    beacon.start();
    await settle(150);
    expect(scanner.list().map((g) => [g.code, g.host, g.players, g.max, g.rounds])).toEqual([[code, 'Host', 2, 4, 3]]);
    beacon.stop();
    await settle(150);
    expect(scanner.list()).toEqual([]);
    scanner.stop();
    host.close();
    guest.close();
    for (const x of relays) x.close();
  });
});

describe('LAN server', () => {
  it('serves the game with the relay tag on its pages and the relay on /signal', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'capsule-lan-'));
    try {
      writeFileSync(join(dist, 'index.html'), '<!doctype html><html><head><title>t</title></head><body></body></html>');
      writeFileSync(join(dist, 'a.js'), 'x');
      const port = 5192;
      const child = spawn(process.execPath, [join(ROOT, 'server', 'lan-server.ts')], { env: { ...process.env, PORT: String(port), DIST: dist }, stdio: 'pipe' });
      try {
        await new Promise<void>((res, rej) => {
          const t = setTimeout(() => rej(new Error('server did not start')), 10_000);
          child.stdout.on('data', (d) => {
            if (String(d).includes('is running')) {
              clearTimeout(t);
              res();
            }
          });
          child.on('exit', (c) => rej(new Error(`server exited (${c})`)));
        });
        const page = await (await fetch(`http://127.0.0.1:${port}/`)).text();
        expect(page).toContain('<meta name="capsule-relay" content="local" />');
        expect(await (await fetch(`http://127.0.0.1:${port}/a.js`)).text()).toBe('x');
        const relay = new LocalRelay(`ws://127.0.0.1:${port}/signal`);
        await relay.start();
        const got: number[] = [];
        relay.subscribe('x', (d) => got.push(d[0]));
        await settle();
        relay.publish('x', new Uint8Array([7]));
        await settle();
        expect(got).toEqual([7]);
        relay.close();
      } finally {
        child.kill();
      }
    } finally {
      rmSync(dist, { recursive: true, force: true });
    }
  });
});
