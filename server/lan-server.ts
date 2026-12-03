// Local server (optional): serves the built game (dist/) to this computer and the others of its network, so
// that phones, tablets and televisions at home can play without internet, with a relay for the room handshake
// of network games (`attachSignaling`). Normally the game is played from its website and network games meet
// through public relays; no server is needed. Game traffic never goes through this server once the machines
// are connected.
//
//   npm run build && npm run lan [-- --open]     (port 8080, or the next free one; PORT=xxxx to choose)
//   npm start                                     (the same, building first when needed: tools/launch.ts)
//
// Pages served here meet through this server's relay (a meta tag `capsule-relay` in index.html; `?relay=public`
// in the address overrides it), and so find the games of the other devices at home by themselves. The relay:
// WebSocket on /signal; client -> {type:'sub'|'unsub', topic} | {type:'pub', topic, data};
// server -> {type:'msg', topic, data} (src/net/relay.ts, LocalRelay). Importing this file only gives
// `attachSignaling` (for a development server); running it starts the server.
// File names are matched case-sensitively, like GitHub Pages does.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { readFile, readdir, stat } from 'node:fs/promises';
import { join, extname, normalize, resolve, sep } from 'node:path';
import { networkInterfaces } from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, type WebSocket } from 'ws';

const FIRST_PORT = Number(process.env.PORT ?? 8080);
// (DIST: another folder to serve, relative to the project or absolute)
const ROOT = normalize(resolve(fileURLToPath(new URL('.', import.meta.url)), '..', process.env.DIST ?? 'dist'));
const OPEN = process.argv.includes('--open');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.txt': 'application/octet-stream',
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
  '.gz': 'application/octet-stream',
  '.bin': 'application/octet-stream',
  '.pal': 'application/octet-stream',
  '.webmanifest': 'application/manifest+json',
  '.map': 'application/json',
};

/** Does `path` (relative to ROOT, with forward slashes) exist with exactly this upper / lower case? */
async function exactCase(path: string): Promise<boolean> {
  let dir = ROOT;
  for (const part of path.split('/').filter(Boolean)) {
    try {
      if (!(await readdir(dir)).includes(part)) return false;
    } catch {
      return false;
    }
    dir = join(dir, part);
  }
  return true;
}

/**
 * The path of a request's address (`/a/b.js`, decoded), or null when the address is not one (`//`, `/%`, a NUL):
 * every request anything on the network sends must be answered, never crash the server.
 */
export function requestPath(raw: string | undefined): string | null {
  try {
    const url = new URL(raw ?? '/', 'http://x');
    const path = decodeURIComponent(url.pathname);
    return path.startsWith('/') && !path.includes('\0') ? path : null;
  } catch {
    return null;
  }
}

async function serveStatic(req: IncomingMessage, res: ServerResponse): Promise<void> {
  let path = requestPath(req.url);
  if (path === null) {
    res.writeHead(400, { 'Content-Type': 'text/plain' }).end('bad request');
    return;
  }
  if (path.endsWith('/')) path += 'index.html';
  const file = normalize(join(ROOT, path));
  if (!file.startsWith(ROOT + sep) && file !== ROOT) {
    res.writeHead(403).end();
    return;
  }
  try {
    const st = await stat(file);
    if (!st.isFile() || !(await exactCase(path))) throw new Error('not found');
    const isPage = path.endsWith('/index.html');
    // revalidation: the game data (tens of MB) is only sent again when it changed
    const lastModified = new Date(Math.floor(st.mtimeMs / 1000) * 1000).toUTCString();
    const since = req.headers['if-modified-since'];
    if (!isPage && since && Date.parse(since) >= Math.floor(st.mtimeMs / 1000) * 1000) {
      res.writeHead(304, { 'Last-Modified': lastModified }).end();
      return;
    }
    let data = await readFile(file);
    if (isPage) {
      // the pages of this server meet through its relay
      const html = data.toString('utf8').replace('</head>', '  <meta name="capsule-relay" content="local" />\n  </head>');
      data = Buffer.from(html, 'utf8');
    }
    res.writeHead(200, {
      'Content-Type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': data.length,
      'Last-Modified': lastModified,
      'Cache-Control': path.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
  }
}

function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(networkInterfaces())) {
    // (not the self-assigned 169.254.x.x addresses of disconnected adapters)
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) out.push(a.address);
  }
  return out;
}

function openBrowser(url: string): void {
  const [cmd, args] =
    process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: process.platform === 'win32' }).unref();
  } catch {
    /* no browser to open: the address is printed */
  }
}

// ------------------------------------------------------------------------------------- relay
//
// Limits: a frame larger than MAX_FRAME is refused before it is read (the socket closes), a socket follows at
// most MAX_TOPICS topics, and pages of other sites may not connect (Origin, see `originAllowed`). Room
// messages sent in clear (pages on plain http other than localhost, src/net/room.ts) carry their sender's id:
// the first socket that uses an id owns it, and messages with that id from any other socket (a forged `bye`,
// say) are dropped. What remains: an encrypted room message cannot be read here, so its `from` is not checked
// (the room code is its key, and only the room's machines have it); and the relay is plain WebSocket on the
// home network, as the pages are plain http: anybody on that network can read the room handshake. The game's
// own traffic goes over WebRTC, which is always encrypted.

/** largest relay frame (bytes): the room handshake's messages are a few kB */
export const MAX_FRAME = 64 * 1024;
/** topics one socket may follow at once (a page follows a handful) */
export const MAX_TOPICS = 32;

const topics = new Map<string, Set<WebSocket>>();
const followed = new Map<WebSocket, Set<string>>();
/** room machine id -> the socket that first sent a clear room message with it */
const idOwner = new Map<number, WebSocket>();

function unsubscribeAll(ws: WebSocket): void {
  for (const t of followed.get(ws) ?? []) {
    const set = topics.get(t);
    set?.delete(ws);
    if (set && !set.size) topics.delete(t);
  }
  followed.delete(ws);
  for (const [id, owner] of idOwner) if (owner === ws) idOwner.delete(id);
}

/** The sender id of a room message sent in clear (byte 0, then JSON), or 0 (encrypted, or not a room message). */
function clearSender(data: string): number {
  try {
    const bin = Buffer.from(data, 'base64');
    if (bin[0] !== 0) return 0;
    const from = Number((JSON.parse(bin.subarray(1).toString('utf8')) as { from?: unknown }).from);
    return Number.isSafeInteger(from) && from > 0 ? from : 0;
  } catch {
    return 0;
  }
}

function onRelayMessage(ws: WebSocket, raw: string): void {
  let m: { type?: string; topic?: unknown; data?: unknown };
  try {
    m = JSON.parse(raw);
  } catch {
    return;
  }
  if (!m || typeof m !== 'object') return;
  const topic = typeof m.topic === 'string' ? m.topic.slice(0, 200) : '';
  if (!topic) return;
  if (m.type === 'sub') {
    let mine = followed.get(ws);
    if (!mine) followed.set(ws, (mine = new Set()));
    if (!mine.has(topic) && mine.size >= MAX_TOPICS) return;
    mine.add(topic);
    let set = topics.get(topic);
    if (!set) {
      set = new Set();
      topics.set(topic, set);
    }
    set.add(ws);
  } else if (m.type === 'unsub') {
    followed.get(ws)?.delete(topic);
    const set = topics.get(topic);
    set?.delete(ws);
    if (set && !set.size) topics.delete(topic);
  } else if (m.type === 'pub' && typeof m.data === 'string' && m.data.length < MAX_FRAME) {
    const from = clearSender(m.data);
    if (from) {
      const owner = idOwner.get(from);
      if (owner && owner !== ws) return; // another socket speaks for this machine: dropped
      if (!owner) idOwner.set(from, ws);
    }
    const out = JSON.stringify({ type: 'msg', topic, data: m.data });
    for (const peer of topics.get(topic) ?? []) if (peer.readyState === peer.OPEN) peer.send(out);
  }
}

/**
 * May a page from `origin` use the relay of a server reached as `host` (the request's Host header)? Its own pages
 * (the same host and port: the LAN server's, or the development server's), and clients that send no Origin (not
 * a browser page: tests, tools). Otherwise a page of any site could use the relay of a machine of the home
 * network.
 */
export function originAllowed(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  try {
    return !!host && new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

/**
 * Accept relay WebSocket connections on `path` of an existing HTTP server (this one, or a development
 * server's). Other upgrade requests (e.g. Vite's hot reload socket) are left to their own handlers, unless
 * `ownsUpgrades` (the LAN server, which has no other): then they are refused.
 */
export function attachSignaling(server: Server, path = '/signal', ownsUpgrades = false): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_FRAME });
  server.on('upgrade', (req, socket, head) => {
    const refuse = (status: string) => {
      socket.on('error', () => socket.destroy());
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    };
    const pathname = requestPath(req.url);
    if (pathname !== path) {
      if (ownsUpgrades) refuse(pathname === null ? '400 Bad Request' : '404 Not Found');
      return;
    }
    if (!originAllowed(req.headers.origin, req.headers.host)) return refuse('403 Forbidden');
    try {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    } catch {
      socket.destroy();
    }
  });
  wss.on('error', () => {});
  wss.on('connection', (ws: WebSocket) => {
    // a malformed or oversized frame is an error of that socket only: ws closes it (1002, 1009), the server goes on
    ws.on('error', () => {});
    ws.on('message', (data) => {
      try {
        onRelayMessage(ws, data.toString());
      } catch {
        /* nothing a client sends may stop the relay */
      }
    });
    ws.on('close', () => unsubscribeAll(ws));
  });
  return wss;
}

// ------------------------------------------------------------------------------------- server

function main(): void {
  const server = createServer((req, res) => {
    serveStatic(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  // (a request Node cannot parse is answered 400, never a crash)
  server.on('clientError', (_e, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    else socket.destroy();
  });
  attachSignaling(server, '/signal', true);

  let port = FIRST_PORT;
  server.on('error', (e: NodeJS.ErrnoException) => {
    // the port is taken (another server, or Capsule Reloaded already running): try the next ones
    if (e.code === 'EADDRINUSE' && !process.env.PORT && port < FIRST_PORT + 20) server.listen(++port);
    else {
      console.error(`Cannot start the server: ${e.message}`);
      process.exit(1);
    }
  });
  server.on('listening', () => {
    const local = `http://localhost:${port}/`;
    console.log('');
    console.log('  Capsule Reloaded is running');
    console.log('');
    console.log(`  On this computer:   ${local}`);
    for (const ip of lanAddresses()) console.log(`  Other devices:      http://${ip}:${port}/`);
    console.log('');
    console.log('  Network games meet through this computer, so they work without internet too.');
    console.log('  Keep this window open while you play; close it or press Ctrl+C to stop.');
    console.log(`  (serving ${ROOT})`);
    console.log('');
    if (OPEN) openBrowser(local);
  });
  server.listen(port);
}

// run as a program (node server/lan-server.ts), not imported (Windows paths: any case of letters)
const self = fileURLToPath(import.meta.url);
const run = process.argv[1] ? resolve(process.argv[1]) : '';
if (process.platform === 'win32' ? run.toLowerCase() === self.toLowerCase() : run === self) main();
