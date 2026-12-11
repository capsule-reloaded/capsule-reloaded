// Development-only driver for the debuggable Capsule APK in an Android emulator (adapted from the Boom Buds TV
// app's). It refuses physical devices, attaches only to the app's own local WebView (Chrome DevTools protocol,
// through adb), and plays the TV remote and gamepads as real Linux input devices (AOSP's uinput tool), so their
// events travel through Android's InputReader, MainActivity and android/tv/tv.js exactly like a paired
// controller's.
// Usage: CAPSULE_QA_SERIAL=emulator-5556 node android/tests/emulator-smoke.cjs
'use strict';
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const serial = process.env.CAPSULE_QA_SERIAL || 'emulator-5556';
const basePackage = 'com.github.capsulereloaded';
const packageId = process.env.CAPSULE_QA_PACKAGE || basePackage + '.sideload';
const activity = `${packageId}/${basePackage}.MainActivity`;
const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'AppData', 'Local', 'Android', 'Sdk');
const adbPath = process.env.ADB || path.join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const port = Number(process.env.CAPSULE_QA_PORT || 9226);
const GAME_URL = 'https://appassets.androidplatform.net/assets/index.html';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function run(args, encoding) {
  if (!/^emulator-\d+$/.test(serial)) throw new Error('This test driver only permits Android emulator targets.');
  // (a busy emulator drops off the air for a moment now and then; installing on a cold one also takes its time)
  let failure = '';
  for (let attempt = 1; attempt <= 3; attempt++) {
    if (attempt > 1) {
      spawnSync(adbPath, ['-s', serial, 'wait-for-device'], { encoding: 'utf8', timeout: 60000, windowsHide: true });
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2000);
    }
    const result = spawnSync(adbPath, ['-s', serial, ...args], { encoding, timeout: 300000, windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
    if (!result.error && result.status === 0) return result.stdout;
    failure = result.error?.message || String(result.stderr || '') || String(result.stdout || '') || `adb ${args[0]} failed`;
  }
  throw new Error(failure);
}

/** adb on the emulator, its output as text */
const adb = (...args) => run(args, 'utf8').trim();

/** The emulator's screen as a PNG file (adb exec-out screencap -p: nothing is written on the device). */
function screenshot(file) {
  const png = run(['exec-out', 'screencap', '-p'], 'buffer');
  if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) throw new Error('screencap did not answer with a PNG');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, png);
  return file;
}

/** The activity in front, as Android names it (the line of `dumpsys activity activities`). */
function topActivity() {
  const dump = adb('shell', 'dumpsys', 'activity', 'activities');
  return (dump.match(/topResumedActivity=[^\n]*/) || dump.match(/mResumedActivity[^\n]*/) || dump.match(/ResumedActivity[^\n]*/) || [''])[0].trim();
}

/** The app's process id, or '' when it does not run. */
function pidOf() {
  try {
    return adb('shell', 'pidof', packageId).trim();
  } catch (_) {
    return ''; // (pidof fails when there is no such process)
  }
}

/** Linux key codes (input-event-codes.h) of the devices we create */
const LINUX = {
  DPAD_UP: 103, DPAD_DOWN: 108, DPAD_LEFT: 105, DPAD_RIGHT: 106, DPAD_CENTER: 353, BACK: 158,
  KEY_ESC: 1, KEY_ENTER: 28, KEY_Q: 16, KEY_E: 18, KEY_A: 30, KEY_S: 31, KEY_D: 32, KEY_F: 33, KEY_COMMA: 51, KEY_DOT: 52,
  BUTTON_A: 304, BUTTON_B: 305, BUTTON_X: 307, BUTTON_Y: 308, BUTTON_L1: 310, BUTTON_R1: 311, BUTTON_START: 315,
  BUTTON_SELECT: 314, BUTTON_MODE: 316, BUTTON_THUMBL: 317, BUTTON_THUMBR: 318,
};
/** Linux absolute axes (input-event-codes.h) */
const ABS = { X: 0, Y: 1, Z: 2, RZ: 5, GAS: 9, BRAKE: 10, HAT0X: 16, HAT0Y: 17 };

/**
 * Virtual input devices: a TV remote (d-pad, OK, Back), gamepads (buttons and d-pad) and a keyboard. They exist
 * while this process runs.
 */
function inputDevices() {
  const proc = spawn(adbPath, ['-s', serial, 'shell', 'uinput', '-'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  let diagnostic = '';
  proc.stdout.on('data', (c) => (diagnostic += c));
  proc.stderr.on('data', (c) => (diagnostic += c));
  const write = (command) => proc.stdin.write(JSON.stringify(command) + '\n');
  const add = (id, name, keys) =>
    write({ id, command: 'register', name, vid: 0x1209, pid: 0x4300 + id, bus: 'bluetooth', configuration: [{ type: 100, data: [1] }, { type: 101, data: keys.map((k) => LINUX[k]) }] });
  return {
    remote(id = 1) {
      add(id, 'Capsule QA Remote', ['DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT', 'DPAD_CENTER', 'BACK']);
    },
    /** a full keyboard (letters and arrows): Android gives its keys to the WebView, as a browser would get them */
    keyboard(id) {
      add(id, 'Capsule QA Keyboard', ['KEY_ESC', 'KEY_ENTER', 'KEY_Q', 'KEY_E', 'KEY_A', 'KEY_S', 'KEY_D', 'KEY_F', 'KEY_COMMA', 'KEY_DOT', 'DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT']);
    },
    /** a gamepad (its name is the gamepad's id in the page) */
    pad(id, name = `Capsule QA Pad ${id}`) {
      add(id, name, ['BUTTON_A', 'BUTTON_B', 'BUTTON_X', 'BUTTON_Y', 'BUTTON_L1', 'BUTTON_R1', 'BUTTON_START', 'DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT']);
    },
    /**
     * A gamepad as an Xbox Wireless Controller on Bluetooth shows up on Android (Microsoft's vendor and product
     * numbers, so that Android applies its own key layout for it; `pid` tells two of them apart, as a real pair's
     * Bluetooth addresses do): face buttons, bumpers, Start, View, Xbox; the d-pad
     * on the hat axes (not keys), two sticks (X / Y and Z / RZ) and two triggers (brake, gas).
     */
    xbox(id, name = 'Xbox Wireless Controller', pid = 0x0b13) {
      const stick = { value: 0, minimum: -32768, maximum: 32767, fuzz: 16, flat: 128, resolution: 0 };
      write({
        id, command: 'register', name, vid: 0x045e, pid, bus: 'bluetooth',
        configuration: [
          { type: 100, data: [1, 3] },
          { type: 101, data: ['BUTTON_A', 'BUTTON_B', 'BUTTON_X', 'BUTTON_Y', 'BUTTON_L1', 'BUTTON_R1', 'BUTTON_START', 'BUTTON_SELECT', 'BUTTON_MODE', 'BUTTON_THUMBL', 'BUTTON_THUMBR'].map((k) => LINUX[k]) },
          { type: 103, data: Object.values(ABS) },
        ],
        abs_info: [
          ...['X', 'Y', 'Z', 'RZ'].map((a) => ({ code: ABS[a], info: stick })),
          ...['GAS', 'BRAKE'].map((a) => ({ code: ABS[a], info: { value: 0, minimum: 0, maximum: 1023, fuzz: 0, flat: 0, resolution: 0 } })),
          ...['HAT0X', 'HAT0Y'].map((a) => ({ code: ABS[a], info: { value: 0, minimum: -1, maximum: 1, fuzz: 0, flat: 0, resolution: 0 } })),
        ],
      });
    },
    /**
     * A stand-in for the input devices Android TV boxes create for themselves (`virtual-search` on a Google TV
     * Streamer): a uinput device of that name with a search key and a gamepad button, which Android counts as a
     * gamepad. It is never a player's controller.
     */
    systemDevice(id, name = 'virtual-search') {
      write({ id, command: 'register', name, vid: 0x18d1, pid: 0x0200 + id, bus: 'virtual', configuration: [{ type: 100, data: [1] }, { type: 101, data: [217, LINUX.BUTTON_A] }] });
    },
    /** an absolute axis of a device (`axis`: a key of ABS) to `value`, then a sync */
    axis(id, axis, value) {
      if (ABS[axis] == null) throw new Error('Unknown test axis ' + axis);
      write({ id, command: 'inject', events: [3, ABS[axis], value, 0, 0, 0] });
    },
    /** a d-pad direction on the hat axes pressed for a moment ('up', 'down', 'left', 'right') */
    async hat(id, dir, holdMs = 60) {
      const [axis, v] = { up: ['HAT0Y', -1], down: ['HAT0Y', 1], left: ['HAT0X', -1], right: ['HAT0X', 1] }[dir];
      this.axis(id, axis, v);
      await sleep(holdMs);
      this.axis(id, axis, 0);
      await sleep(160);
    },
    /** press and let go */
    async key(id, code, holdMs = 40) {
      this.down(id, code);
      await sleep(holdMs);
      this.up(id, code);
      await sleep(160);
    },
    down(id, code) {
      if (LINUX[code] == null) throw new Error('Unknown test key ' + code);
      write({ id, command: 'inject', events: [1, LINUX[code], 1, 0, 0, 0] });
    },
    up(id, code) {
      write({ id, command: 'inject', events: [1, LINUX[code], 0, 0, 0, 0] });
    },
    close() {
      proc.stdin.end();
    },
    get diagnostic() {
      return diagnostic;
    },
  };
}

/** Attach to the app's WebView (the app must be running: `am start` it first). */
async function connect() {
  // The activity can be visible long before Chromium's debug socket is listening, especially after a cold start.
  let matches = [];
  let lastError;
  for (const deadline = Date.now() + 90000; Date.now() < deadline; ) {
    try {
      const pid = pidOf();
      if (!/^\d+$/.test(pid)) throw new Error('Launch the debuggable Capsule APK first.');
      adb('forward', `tcp:${port}`, `localabstract:webview_devtools_remote_${pid}`);
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(1500) })).json();
      matches = targets.filter((t) => t.url.startsWith(GAME_URL));
      if (matches.length) break;
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  if (matches.length !== 1) throw new Error('Expected exactly one app-owned local WebView target.' + (lastError ? ' ' + lastError.message : ''));
  const socket = new WebSocket(matches[0].webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let nextId = 0;
  const waiting = new Map();
  /** exceptions nobody caught in the page, and what it wrote with console.error */
  const errors = [];
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      const callback = waiting.get(message.id);
      waiting.delete(message.id);
      if (message.error) callback.reject(new Error(JSON.stringify(message.error)));
      else callback.resolve(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      const d = message.params.exceptionDetails;
      errors.push((d.exception && d.exception.description) || d.text || JSON.stringify(d));
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++nextId;
      const timeout = setTimeout(() => {
        waiting.delete(id);
        reject(new Error(`CDP timed out: ${method}`));
      }, 30000);
      waiting.set(id, { resolve: (v) => (clearTimeout(timeout), resolve(v)), reject: (e) => (clearTimeout(timeout), reject(e)) });
      socket.send(JSON.stringify({ id, method, params }));
    });
  await send('Runtime.enable');
  await send('Page.enable');
  /**
   * A reading of the page. It may be busy for a while (a fresh start loads the whole game on an emulator that
   * draws a few frames a second), and an answer that takes too long is asked for again rather than given up on.
   */
  async function evaluate(expression, tries = 3) {
    for (let attempt = 1; ; attempt++) {
      try {
        const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
        if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
      } catch (error) {
        if (attempt >= tries || !/timed out/.test(error.message)) throw error;
        await sleep(500);
      }
    }
  }
  /** what any packaged page can tell: the document, the TV adapter, the game's handle, its gamepads */
  const snapshot = () =>
    evaluate(`(()=>{const c=window.__capsule;let means=null;
      try{means=c&&typeof c.backMeans==='function'?c.backMeans():null;}catch(e){means='error: '+e.message;}
      return {ready:document.readyState,title:document.title,url:location.href,host:!!window.AndroidHost,
        adapter:!!(window.CapsuleAndroid&&window.CapsuleTv),game:!!c,backMeans:means,
        pads:navigator.getGamepads().filter(Boolean).map(p=>({id:p.id,index:p.index,mapping:p.mapping,
          pressed:p.buttons.map((b,i)=>b.pressed?i:-1).filter(i=>i>=0),axes:p.axes.slice()})),
        viewport:{width:innerWidth,height:innerHeight,dpr:devicePixelRatio}};})()`);
  /** Wait for something to be true of `read()` (default: of the snapshot); never a fixed sleep. */
  const waitFor = async (predicate, message, timeout = 15000, read = snapshot) => {
    const start = Date.now();
    let value;
    while (Date.now() - start < timeout) {
      value = await read();
      if (predicate(value)) return value;
      await sleep(150);
    }
    throw new Error(`${message}; last reading=${JSON.stringify(value)}`);
  };
  async function close() {
    socket.close();
    try {
      adb('forward', '--remove', `tcp:${port}`);
    } catch (_) {
      /* already gone */
    }
  }
  return { adb, evaluate, snapshot, waitFor, screenshot, close, errors, sleep };
}

module.exports = { connect, inputDevices, sleep, adb, screenshot, topActivity, pidOf, serial, packageId, activity };
