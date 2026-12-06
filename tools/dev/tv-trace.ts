// Frame times and long tasks of the TV app, on the emulator or on a real TV box (the debug APK: its WebView can be
// debugged), through adb and the Chrome DevTools protocol. Nothing is pressed: the phases are driven through the
// page's own handle (window.__capsule), so a real device needs no controller for it.
//
//   node tools/dev/tv-trace.ts [--serial S] [--phases startup,home,level,end] [--throttle 4] [--trace] [--out DIR]
//
//   launch   the app stopped and started as from the TV's home screen (am start -W): Android's launch time, then
//            the page's marks (game files, first frame) and the long tasks it had, read once it can be attached to
//            (not in the default phases: it restarts the app; give it alone or first)
//   startup  the page loaded again (Page.reload, the same work as a launch but the WebView's own start-up): the
//            time to the game's files, to its first frame and to the menus; long tasks and frames on the way
//   home     the main menu with its live background, 10 s (the demo starts only after 30 s without input)
//   level    a two-player match of two bots (Hardest, start level 1, two rounds to win), 15 s of play
//   end      the same match played on to its end and the result screen: the time from the last round's panel to
//            the result screen, and every long task in between (bots confirm the panels: ~1 s of that is theirs)
//
// --throttle N: Emulation.setCPUThrottlingRate (the emulator on a laptop is quicker than a TV box's SoC; 4 to 6 is
// near a Google TV Streamer). Leave it out on a real device. --trace: also a Chrome trace of each phase
// (<out>/<phase>.trace.json, opens in the DevTools Performance panel). Default serial: the only device adb sees,
// else emulator-5556; default package: the debug APK's (CAPSULE_QA_PACKAGE to change it). Writes
// <out>/summary.json (default tmp/tv-trace/<serial>/) and prints a table.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name: string, def = ''): string => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? (args[i + 1] ?? '') : def;
};
const flag = (name: string) => args.includes('--' + name);

const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const adbPath = process.env.ADB || path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const pkg = process.env.CAPSULE_QA_PACKAGE || 'com.github.capsulereloaded.sideload';
const GAME_URL = 'https://appassets.androidplatform.net/assets/index.html';
const port = Number(opt('port', '9227'));
const phases = opt('phases', 'startup,home,level,end').split(',').filter(Boolean);
const throttle = Number(opt('throttle', '1')) || 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function adbRaw(a: string[]): string {
  const r = spawnSync(adbPath, a, { encoding: 'utf8', timeout: 60000, windowsHide: true });
  if (r.status !== 0) throw new Error(`adb ${a.join(' ')}: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}

function pickSerial(): string {
  const s = opt('serial');
  if (s) return s;
  const list = adbRaw(['devices']).split('\n').slice(1).map((l) => l.split('\t')).filter((p) => p[1] === 'device').map((p) => p[0]);
  return list.length === 1 ? list[0] : 'emulator-5556';
}
const serial = pickSerial();
const adb = (...a: string[]) => adbRaw(['-s', serial, ...a]);
const out = opt('out', path.join('tmp', 'tv-trace', serial.replace(/[^\w.-]/g, '_')));
fs.mkdirSync(out, { recursive: true });

// ------------------------------------------------------------------------------------------ the probe

/** Put in the page before its own scripts (and again by hand when attaching late): frames, long tasks, marks. */
const PROBE = `(()=>{if(window.__tvTrace)return;const t={frames:[],long:[],loaf:[]};let last=0;
const raf=(now)=>{if(last)t.frames.push(Math.round(now*10)/10);last=now;if(t.frames.length>40000)t.frames.splice(0,20000);requestAnimationFrame(raf);};
requestAnimationFrame(raf);
try{new PerformanceObserver((l)=>{for(const e of l.getEntries())t.long.push([Math.round(e.startTime),Math.round(e.duration)]);}).observe({type:'longtask',buffered:true});}catch(e){}
try{new PerformanceObserver((l)=>{for(const e of l.getEntries())t.loaf.push({start:Math.round(e.startTime),dur:Math.round(e.duration),block:Math.round(e.blockingDuration||0),
scripts:(e.scripts||[]).slice().sort((a,b)=>b.duration-a.duration).slice(0,4).map((s)=>((s.sourceURL||'').split('/').pop()+' '+(s.sourceFunctionName||s.invoker||'')+' '+Math.round(s.duration)+'ms'))});}).observe({type:'long-animation-frame',buffered:true});}catch(e){}
window.__tvTrace=t;})()`;

// ------------------------------------------------------------------------------------------ DevTools

interface Cdp {
  send(method: string, params?: object): Promise<any>;
  eval<T = any>(expr: string): Promise<T>;
  on(method: string, fn: (p: any) => void): void;
  close(): void;
}

async function attach(): Promise<Cdp> {
  let ws = '';
  for (const until = Date.now() + 90000; Date.now() < until && !ws; ) {
    try {
      const pid = adb('shell', 'pidof', pkg);
      adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`);
      const targets = (await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(2000) })).json()) as { url: string; webSocketDebuggerUrl: string }[];
      ws = targets.find((t) => t.url.startsWith(GAME_URL))?.webSocketDebuggerUrl ?? '';
    } catch {
      /* not up yet */
    }
    if (!ws) await sleep(300);
  }
  if (!ws) throw new Error(`no WebView of ${pkg} to attach to on ${serial} (the debug APK, started?)`);
  const sock = new WebSocket(ws);
  await new Promise((res, rej) => {
    sock.addEventListener('open', res, { once: true });
    sock.addEventListener('error', rej, { once: true });
  });
  let id = 0;
  const waiting = new Map<number, (m: any) => void>();
  const listeners = new Map<string, ((p: any) => void)[]>();
  sock.addEventListener('message', (ev) => {
    const m = JSON.parse(String(ev.data));
    if (m.id && waiting.has(m.id)) {
      waiting.get(m.id)!(m);
      waiting.delete(m.id);
    } else if (m.method) for (const fn of listeners.get(m.method) ?? []) fn(m.params);
  });
  const send = (method: string, params: object = {}) =>
    new Promise<any>((res, rej) => {
      const n = ++id;
      const t = setTimeout(() => (waiting.delete(n), rej(new Error('CDP timed out: ' + method))), 120000);
      waiting.set(n, (m) => (clearTimeout(t), m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result)));
      sock.send(JSON.stringify({ id: n, method, params }));
    });
  return {
    send,
    async eval(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
      return r.result.value;
    },
    on(method, fn) {
      listeners.set(method, [...(listeners.get(method) ?? []), fn]);
    },
    close() {
      sock.close();
      try {
        adb('forward', '--remove', `tcp:${port}`);
      } catch {
        /* gone */
      }
    },
  };
}

/** A Chrome trace of what runs while `during` does (--trace only). */
async function traced<T>(cdp: Cdp, name: string, during: () => Promise<T>): Promise<T> {
  if (!flag('trace')) return during();
  const chunks: object[] = [];
  cdp.on('Tracing.dataCollected', (p) => chunks.push(...p.value));
  const done = new Promise<void>((res) => cdp.on('Tracing.tracingComplete', () => res()));
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.frame,v8.execute,blink.user_timing,latencyInfo,toplevel', transferMode: 'ReportEvents' });
  try {
    return await during();
  } finally {
    await cdp.send('Tracing.end');
    await done;
    fs.writeFileSync(path.join(out, `${name}.trace.json`), JSON.stringify({ traceEvents: chunks }));
  }
}

// ------------------------------------------------------------------------------------------ numbers

interface Window {
  ms: number;
  frames: number;
  fps: number;
  frameP50: number;
  frameP95: number;
  frameP99: number;
  frameMax: number;
  /** refreshes that took more than 1.5 of the screen's usual time (a frame missed) */
  missed: number;
  longTasks: number;
  longTotalMs: number;
  longMaxMs: number;
  topScripts: string[];
}

function windowOf(t: { frames: number[]; long: number[][]; loaf: { start: number; dur: number; scripts: string[] }[] }, a: number, b: number): Window {
  const f = t.frames.filter((x) => x >= a && x <= b);
  const d: number[] = [];
  for (let i = 1; i < f.length; i++) d.push(f[i] - f[i - 1]);
  const s = d.slice().sort((x, y) => x - y);
  const q = (p: number) => (s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0);
  const usual = q(0.5);
  const long = t.long.filter(([st]) => st >= a && st <= b);
  const counts = new Map<string, number>();
  for (const l of t.loaf.filter((x) => x.start >= a && x.start <= b)) for (const sc of l.scripts) {
    const key = sc.replace(/ \d+ms$/, '');
    counts.set(key, (counts.get(key) ?? 0) + Number(/ (\d+)ms$/.exec(sc)?.[1] ?? 0));
  }
  return {
    ms: Math.round(b - a),
    frames: f.length,
    fps: d.length ? Math.round((d.length * 10000) / (f[f.length - 1] - f[0])) / 10 : 0,
    frameP50: usual,
    frameP95: q(0.95),
    frameP99: q(0.99),
    frameMax: s.length ? s[s.length - 1] : 0,
    missed: d.filter((x) => x > usual * 1.5).length,
    longTasks: long.length,
    longTotalMs: long.reduce((x, l) => x + l[1], 0),
    longMaxMs: long.reduce((x, l) => Math.max(x, l[1]), 0),
    topScripts: [...counts].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([k, v]) => `${k} ${v}ms`),
  };
}

const getTrace = (cdp: Cdp) => cdp.eval<{ frames: number[]; long: number[][]; loaf: { start: number; dur: number; scripts: string[] }[] }>('window.__tvTrace');
const now = (cdp: Cdp) => cdp.eval<number>('performance.now()');

async function waitFor(cdp: Cdp, expr: string, ms: number, what: string): Promise<number> {
  const start = Date.now();
  for (;;) {
    try {
      if (await cdp.eval<boolean>(expr)) return now(cdp);
    } catch {
      /* the page is reloading */
    }
    if (Date.now() - start > ms) throw new Error('timed out waiting for ' + what);
    await sleep(200);
  }
}

// ------------------------------------------------------------------------------------------ phases

const summary: Record<string, unknown> = { serial, package: pkg, throttle, date: new Date().toISOString() };

async function main(): Promise<void> {
  if (!adb('shell', 'pidof', pkg).length) {
    adb('shell', 'am', 'start', '-W', '-n', `${pkg}/com.github.capsulereloaded.MainActivity`);
  }
  if (phases.includes('launch')) {
    adb('shell', 'am', 'force-stop', pkg);
    await sleep(1500);
    const started = adb('shell', 'am', 'start', '-W', '-n', `${pkg}/com.github.capsulereloaded.MainActivity`);
    const total = Number(/TotalTime: (\d+)/.exec(started)?.[1] ?? NaN);
    const c = await attach();
    await c.send('Runtime.enable');
    await c.eval(PROBE);
    const menusAt = await waitFor(c, `!!(window.__capsule&&window.__capsule.page&&window.__capsule.page.phase!=='intro')||!!(window.__capsule&&!window.__capsule.page&&window.__capsule.game.state)`, 300000, 'the menus');
    const marks = await c.eval<Record<string, number>>(`Object.fromEntries(performance.getEntriesByType('mark').filter(m=>m.name.startsWith('capsule:')).map(m=>[m.name,Math.round(m.startTime)]))`);
    // (the probe again: the page may have loaded after the first; its observers read the long tasks kept so far)
    await c.eval(PROBE);
    await sleep(300);
    const t = await getTrace(c);
    summary.launch = { androidTotalTimeMs: total, marks: { ...marks, 'menus or game seen': Math.round(menusAt) }, longTasks: t.long.length, longTotalMs: t.long.reduce((a, l) => a + l[1], 0), longMaxMs: t.long.reduce((a, l) => Math.max(a, l[1]), 0) };
    console.log('launch:', JSON.stringify(summary.launch));
    c.close();
  }
  const model = adb('shell', 'getprop', 'ro.product.model');
  summary.device = model;
  summary.display = adb('shell', 'dumpsys', 'display').match(/mActiveMode[^\n]*|mDisplayModeSpecs[^\n]*/g)?.slice(0, 2);
  let cdp = await attach();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle });
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: PROBE });
  summary.viewport = await cdp.eval('({w:innerWidth,h:innerHeight,dpr:devicePixelRatio,ua:navigator.userAgent})');

  if (phases.includes('startup')) {
    let menusAt = 0;
    await traced(cdp, 'startup', async () => {
      await cdp.send('Page.reload', { ignoreCache: true });
      await sleep(500);
      menusAt = await waitFor(cdp, `!!(window.__capsule&&window.__capsule.page&&window.__capsule.page.phase==='menus')||!!(window.__capsule&&!window.__capsule.page&&window.__capsule.game.state)`, 300000, 'the menus');
      // the intro plays first: skip it as a key would (the timeline still shows it)
    });
    const marks = await cdp.eval<Record<string, number>>(`Object.fromEntries(performance.getEntriesByType('mark').filter(m=>m.name.startsWith('capsule:')).map(m=>[m.name,Math.round(m.startTime)]))`);
    const t = await getTrace(cdp);
    const end = await now(cdp);
    summary.startup = { marks: { ...marks, 'menus or game seen': Math.round(menusAt) }, ...windowOf(t, 0, end) };
  } else await cdp.eval(PROBE);

  if (phases.includes('home')) {
    // the menus open (the intro skipped by the handle, as a key would)
    await cdp.eval(`(()=>{const c=window.__capsule;if(c.page&&c.page.phase==='intro')c.game.skipIntro();})()`);
    await waitFor(cdp, `window.__capsule.page?window.__capsule.page.phase==='menus':true`, 120000, 'the menus');
    await sleep(1500);
    const a = await now(cdp);
    await traced(cdp, 'home', () => sleep(10000));
    const b = await now(cdp);
    summary.home = windowOf(await getTrace(cdp), a, b);
  }

  const startMatch = `(()=>{const p=window.__capsule.page;if(!p)return false;p.lastInput=performance.now();
    p.startLocal({players:['cpu1.3','cpu2.3'],mode:0,levels:[1,1],roundsToWin:2,sameDraw:false});return true;})()`;
  if (phases.includes('level') || phases.includes('end')) {
    if (!(await cdp.eval<boolean>(startMatch))) throw new Error('the level and end phases need the modern page');
    await waitFor(cdp, `window.__capsule.game.state&&window.__capsule.game.state.getId()===2`, 60000, 'the match');
  }
  if (phases.includes('level')) {
    await sleep(3000);
    // (the TV app's adapter: how often it asks the app for its events, and what each call costs, android/tv/tv.js)
    await cdp.eval(`(()=>{const P=window.CapsuleAndroid&&window.CapsuleAndroid.pads;if(!P||!P.pull)return;const o=P.pull;const st=window.__pullStats={n:0,ms:0,f0:P.frame};
      P.pull=()=>{const t=performance.now();st.n++;o();st.ms+=performance.now()-t;};})()`);
    const a = await now(cdp);
    await traced(cdp, 'level', () => sleep(15000));
    const b = await now(cdp);
    summary.level = windowOf(await getTrace(cdp), a, b);
    summary.adapterPulls = await cdp.eval(`(()=>{const st=window.__pullStats,P=window.CapsuleAndroid&&window.CapsuleAndroid.pads;if(!st)return null;const f=P.frame-st.f0;
      return {perDisplayFrame:+(st.n/f).toFixed(2),msPerCall:+(st.ms/Math.max(1,st.n)).toFixed(2),msPerDisplayFrame:+(st.ms/f).toFixed(2)};})()`);
  }
  if (phases.includes('end')) {
    // watch the match from here: when its round is decided (a dialog of the game is up), when the result screen shows
    const a = await now(cdp);
    const states: [number, string][] = [];
    let decided = 0;
    let shown = 0;
    await traced(cdp, 'end', async () => {
      for (const until = Date.now() + 600000; Date.now() < until; ) {
        const s = await cdp.eval<[number, string]>(`(()=>{const c=window.__capsule,g=c.game,st=g.state,p=c.page;
          return [performance.now(),(p?p.phase:'')+'/'+(st?st.getId()+':'+st.acceptsJoyNav():'-')+'/'+(p&&p.menus&&p.menus.isOpen?p.menus.screen:'')];})()`);
        if (!states.length || states[states.length - 1][1] !== s[1]) states.push([Math.round(s[0]), s[1]]);
        // (the last time a dialog of the game came up: the round's panel; GET READY came before)
        const prev = states.length > 1 ? states[states.length - 2][1] : '';
        if (/\/2:[1-9]/.test(s[1]) && !/\/2:[1-9]/.test(prev) && states[states.length - 1][0] === Math.round(s[0])) decided = s[0];
        if (/^menus\//.test(s[1])) {
          shown = s[0];
          break;
        }
        await sleep(100);
      }
      await sleep(2000);
    });
    const t = await getTrace(cdp);
    summary.end = {
      states,
      decidedToResultMs: decided && shown ? Math.round(shown - decided) : null,
      play: windowOf(t, a, decided || a),
      transition: windowOf(t, decided || a, (shown || (await now(cdp))) + 2000),
      longest: t.loaf.filter((l) => l.start >= (decided || a)).sort((x, y) => y.dur - x.dur).slice(0, 5),
    };
  }
  if (throttle > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  cdp.close();
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2));
  const rows = Object.entries(summary).filter(([, v]) => v && typeof v === 'object' && 'frames' in (v as object || {})) as [string, Window][];
  const end = summary.end as { transition: Window; decidedToResultMs: number } | undefined;
  if (end) rows.push(['end (decided..result)', end.transition]);
  console.log(`${model} (${serial}), CPU throttle ${throttle}x, viewport ${JSON.stringify(summary.viewport)}`);
  if (summary.startup) console.log('startup marks (ms from navigation):', JSON.stringify((summary.startup as { marks: object }).marks));
  if (end) console.log('round decided -> result screen:', end.decidedToResultMs, 'ms');
  if (summary.adapterPulls) console.log('TV adapter, events fetched from the app during the level:', JSON.stringify(summary.adapterPulls));
  console.log('phase'.padEnd(24), 'ms'.padStart(7), 'fps'.padStart(6), 'p50'.padStart(6), 'p95'.padStart(6), 'p99'.padStart(6), 'max'.padStart(7), 'missed'.padStart(7), 'long'.padStart(5), 'longMs'.padStart(7), 'maxLong'.padStart(8));
  for (const [k, w] of rows) {
    console.log(k.padEnd(24), String(w.ms).padStart(7), String(w.fps).padStart(6), w.frameP50.toFixed(1).padStart(6), w.frameP95.toFixed(1).padStart(6), w.frameP99.toFixed(1).padStart(6), w.frameMax.toFixed(0).padStart(7), String(w.missed).padStart(7), String(w.longTasks).padStart(5), String(w.longTotalMs).padStart(7), String(w.longMaxMs).padStart(8));
    if (w.topScripts.length) console.log(''.padEnd(24), 'top scripts:', w.topScripts.join(' | '));
  }
  console.log('written', path.join(out, 'summary.json'));
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
