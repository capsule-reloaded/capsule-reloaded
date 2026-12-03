// The LAN server (server/lan-server.ts): its relay for the room handshake (/signal), rooms and the games on the
// home network found through it, and the pages it serves pointing at it (meta tag capsule-relay).

import { describe, it, expect, afterAll } from 'vitest';
import { createServer, type Server } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect as netConnect } from 'node:net';
import { WebSocket as WsClient } from 'ws';
import { attachSignaling, MAX_FRAME, MAX_TOPICS, originAllowed, requestPath } from '../server/lan-server.ts';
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
        // addresses that are not ones: 400, and the server goes on (one used to stop it)
        expect((await fetch(`http://127.0.0.1:${port}/%`)).status).toBe(400);
        const raw = await new Promise<string>((res) => {
          let text = '';
          const s = netConnect(port, '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
          s.on('data', (d) => (text += String(d)));
          s.on('close', () => res(text));
        });
        expect(raw.startsWith('HTTP/1.1 400')).toBe(true);
        const up = await new Promise<string>((res) => {
          let text = '';
          const s = netConnect(port, '127.0.0.1', () => s.write('GET /%zz HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n'));
          s.on('data', (d) => (text += String(d)));
          s.on('close', () => res(text));
          s.on('error', () => res(text));
        });
        expect(up.startsWith('HTTP/1.1 400')).toBe(true);
        expect(child.exitCode).toBeNull();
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

describe('LAN relay: what it refuses, and nothing a client sends stops it', () => {
  const clear = (m: Record<string, unknown>) => {
    const body = new TextEncoder().encode(JSON.stringify(m));
    const out = new Uint8Array(body.length + 1);
    out.set(body, 1);
    return out;
  };

  it('pages of other sites, broken frames, frames too large, bad addresses: refused, the relay goes on', async () => {
    const { server, url } = await relayServer();
    servers.push(server);
    const port = (server.address() as { port: number }).port;
    // another site's page
    const foreign = new WsClient(url, { origin: 'http://elsewhere.example' });
    const refused = await new Promise<boolean>((res) => {
      foreign.on('open', () => res(false));
      foreign.on('error', () => res(true));
    });
    expect(refused).toBe(true);
    // its own pages may
    const own = new WsClient(url, { origin: `http://127.0.0.1:${port}` });
    await new Promise<void>((res, rej) => {
      own.on('open', () => res());
      own.on('error', rej);
    });
    own.close();
    // a frame with an opcode that does not exist (raw bytes after the handshake)
    await new Promise<void>((res) => {
      const s = netConnect(port, '127.0.0.1', () => {
        s.write(`GET /signal HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
      });
      s.once('data', () => s.write(Buffer.from([0x8f, 0x80, 1, 2, 3, 4])));
      s.on('close', () => res());
      s.on('error', () => res());
    });
    // an address that is not one (`//`), on the upgrade path
    await new Promise<void>((res) => {
      const s = netConnect(port, '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n'));
      setTimeout(() => {
        s.destroy();
        res();
      }, 150);
      s.on('error', () => res());
    });
    // a frame larger than the relay takes: that socket closes
    const big = new WsClient(url);
    await new Promise<void>((res) => big.on('open', () => res()));
    const code = await new Promise<number>((res) => {
      big.on('close', (c) => res(c));
      big.on('error', () => {});
      big.send('x'.repeat(MAX_FRAME + 10));
    });
    expect(code).toBe(1009);
    // still relaying
    const a = new LocalRelay(url);
    const b = new LocalRelay(url);
    await a.start();
    await b.start();
    const got: number[] = [];
    b.subscribe('t', (d) => got.push(d[0]));
    await settle();
    a.publish('t', new Uint8Array([5]));
    await settle();
    expect(got).toEqual([5]);
    a.close();
    b.close();
  });

  it('a socket follows a bounded number of topics; a machine id belongs to the socket that used it first', async () => {
    const { server, url } = await relayServer();
    servers.push(server);
    const a = new LocalRelay(url);
    const b = new LocalRelay(url);
    const c = new LocalRelay(url);
    for (const r of [a, b, c]) await r.start();
    const got: string[] = [];
    for (let i = 0; i < MAX_TOPICS + 8; i++) c.subscribe(`t${i}`, () => got.push(`t${i}`));
    await settle();
    a.publish('t0', new Uint8Array([1]));
    a.publish(`t${MAX_TOPICS + 4}`, new Uint8Array([1]));
    await settle();
    expect(got).toEqual(['t0']);
    // room messages in clear: b cannot speak for a's machine (a forged goodbye, say)
    const room: string[] = [];
    c.subscribe('t1', (d) => room.push(JSON.parse(new TextDecoder().decode(d.subarray(1))).t));
    await settle();
    a.publish('t1', clear({ v: 1, mid: 'm1', from: 77, t: 'hello' }));
    await settle();
    b.publish('t1', clear({ v: 1, mid: 'm2', from: 77, t: 'bye' }));
    b.publish('t1', clear({ v: 1, mid: 'm3', from: 78, t: 'hello' }));
    await settle();
    expect(room).toEqual(['hello', 'hello']);
    for (const r of [a, b, c]) r.close();
  });

  it('answers addresses that are not ones with 400', () => {
    expect(requestPath('/a/b.js')).toBe('/a/b.js');
    expect(requestPath('/%')).toBeNull();
    expect(requestPath('//')).toBeNull();
    expect(requestPath('/%00')).toBeNull();
    expect(originAllowed(undefined, 'x:1')).toBe(true);
    expect(originAllowed('http://x:1', 'X:1')).toBe(true);
    expect(originAllowed('http://y:1', 'x:1')).toBe(false);
    expect(originAllowed('null', 'x:1')).toBe(false);
  });
});
