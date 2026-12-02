// The debug APK on a Google TV emulator, whatever page it packages (the game, or the stand-in page of
// android/tests/standin). It checks the TV host itself, with a virtual TV remote and a virtual gamepad (real
// Linux input devices, so their events go through Android's input stack, MainActivity and tv.js):
//   1. the page loads in the WebView, from the APK, with the TV adapter (tv.js) and the app's bridge (AndroidHost);
//   2. the remote and the gamepad show up in navigator.getGamepads(), and a d-pad press of the remote is button
//      13 (d-pad down) of the "TV remote" gamepad, a d-pad press of the gamepad its own button 14;
//   3. a d-pad key sent with `adb shell input keyevent` reaches the page too (as a key event: see TESTING.md);
//   4. Back, from `adb shell input keyevent BACK` and from the remote, is a button of the "TV remote" gamepad (B,
//      or Start when the game says Back means pause) and the app stays in front, its process alive, the page too;
//   5. nothing threw in the page; a screenshot is taken (look at it: capturing is not checking).
// To be extended with the game's own screens when the game exists.
// Usage: CAPSULE_QA_SERIAL=emulator-5556 node android/tests/emulator-smoke.cjs [apk]
// Evidence (screenshots, emulator-smoke.json) goes to android/app/build/qa/<serial>/.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { connect, inputDevices, adb, screenshot, topActivity, pidOf, serial, packageId, activity } = require('./emulator-driver.cjs');

const apk = process.argv[2] || path.resolve(__dirname, '../app/build/outputs/apk/sideload/debug/app-sideload-debug.apk');
const output = path.resolve(__dirname, '../app/build/qa', serial);
const REMOTE = 1;
const PAD = 2;
const PAD_NAME = 'Capsule QA Pad ' + PAD;

/**
 * In the page: every button going down on any gamepad, as a game polling navigator.getGamepads() once a frame
 * sees it, and every key event the document receives. Read back with `window.__capsuleQa`.
 */
const OBSERVER = `(()=>{
  if (window.__capsuleQa) return true;
  const q = window.__capsuleQa = { frames: 0, edges: [], keys: [], down: {} };
  const tick = () => {
    q.frames++;
    for (const p of navigator.getGamepads()) {
      if (!p) continue;
      p.buttons.forEach((b, i) => {
        const k = p.id + '#' + i;
        if (b.pressed && !q.down[k]) q.edges.push({ pad: p.id, button: i, frame: q.frames });
        q.down[k] = b.pressed;
      });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  addEventListener('keydown', (e) => q.keys.push({ key: e.key, code: e.code, keyCode: e.keyCode }), true);
  return true;
})()`;

async function main() {
  fs.mkdirSync(output, { recursive: true });
  assert.ok(fs.existsSync(apk), 'APK not found (build it first, see android/TESTING.md): ' + apk);
  console.log(`install ${path.basename(apk)} on ${serial}`);
  adb('install', '-r', apk);
  adb('shell', 'pm', 'clear', packageId);
  const input = inputDevices();
  input.remote(REMOTE);
  input.pad(PAD);
  adb('shell', 'am', 'start', '-W', '-n', activity);
  const app = await connect();
  const record = { serial, apk: path.basename(apk), checks: [] };
  const pass = (label, detail) => {
    record.checks.push({ label, ...detail });
    console.log(`ok  ${label}${detail ? ' ' + JSON.stringify(detail) : ''}`);
  };
  const qa = () => app.evaluate('({frames:__capsuleQa.frames,edges:__capsuleQa.edges.slice(),keys:__capsuleQa.keys.slice()})');
  /** what the observer has seen since `mark` (a reading of qa()) */
  const since = (now, mark) => ({ edges: now.edges.slice(mark.edges.length), keys: now.keys.slice(mark.keys.length) });
  /**
   * Do `press` until the page has seen `seen` happen after it. This emulator draws a few frames a second and now
   * and then falls seconds behind: a press is waited for, and made again if the page never saw it.
   */
  const pressUntil = async (press, seen, message, timeout = 10000) => {
    for (let attempt = 1; ; attempt++) {
      const mark = await qa();
      await press();
      try {
        const now = await app.waitFor((q) => seen(since(q, mark)), message, timeout, qa);
        return since(now, mark);
      } catch (error) {
        if (attempt >= 3) throw error;
      }
    }
  };
  try {
    // 1. the page, from the APK, with the adapter and the bridge
    const page = await app.waitFor((s) => s.ready === 'complete' && s.host && s.adapter, 'Expected the packaged page with tv.js and AndroidHost', 60000);
    assert.ok(page.url.startsWith('https://appassets.androidplatform.net/assets/index.html'), page.url);
    const display = JSON.parse(await app.evaluate('AndroidHost.getDisplayInfo()'));
    pass('the page loads in the WebView', { title: page.title, game: page.game, backMeans: page.backMeans, viewport: page.viewport, display });
    await app.evaluate(OBSERVER);
    await app.waitFor((q) => q.frames > 2, 'Expected the page to draw frames', 30000, qa);

    // 2. the remote and the gamepad are gamepads of the page
    const withPads = await app.waitFor((s) => s.pads.some((p) => p.id === 'TV remote') && s.pads.some((p) => p.id === PAD_NAME),
      'Expected the TV remote and the test gamepad in navigator.getGamepads()', 30000);
    assert.ok(withPads.pads.every((p) => p.mapping === 'standard'), 'standard mapping: ' + JSON.stringify(withPads.pads));
    const devices = JSON.parse(await app.evaluate('AndroidHost.getDevices()'));
    pass('the remote and the gamepad are gamepads', { pads: withPads.pads.map((p) => `${p.index}: ${p.id}`), bridged: devices.filter((d) => d.bridged).map((d) => `${d.name}${d.remote ? ' (remote)' : ''}`) });

    await pressUntil(() => input.key(REMOTE, 'DPAD_DOWN'), (d) => d.edges.some((e) => e.pad === 'TV remote' && e.button === 13),
      "Expected the remote's d-pad down as button 13 of the TV remote gamepad");
    pass("the remote's d-pad is the TV remote gamepad's d-pad", { button: 13 });
    // (only directions here: OK and A would choose something in whatever screen the game shows)
    await pressUntil(() => input.key(PAD, 'DPAD_LEFT'), (d) => d.edges.some((e) => e.pad === PAD_NAME && e.button === 14),
      "Expected the gamepad's d-pad left as its button 14");
    pass("the gamepad's d-pad is its own", { pad: PAD_NAME, button: 14 });

    // 3. `adb shell input keyevent`: Android sends such a key from its built-in virtual keyboard, which is a
    // keyboard to the app, so the page gets a key event (ArrowDown) as from any keyboard, not a gamepad button
    const injected = await pressUntil(async () => adb('shell', 'input', 'keyevent', 'DPAD_DOWN'),
      (d) => d.keys.some((k) => k.key === 'ArrowDown') || d.edges.some((e) => e.button === 13),
      'Expected `adb shell input keyevent DPAD_DOWN` to reach the page');
    pass('a d-pad key from `adb shell input keyevent` reaches the page', {
      as: injected.keys.some((k) => k.key === 'ArrowDown') ? 'key event ArrowDown' : 'gamepad button 13 of ' + injected.edges.find((e) => e.button === 13).pad,
    });

    // 4. Back never closes the app by itself: it is a button of the TV remote gamepad, for the game to act on
    const pid = pidOf();
    const backButton = () => app.snapshot().then((s) => (s.backMeans === 'pause' ? 9 : 1));
    for (const [how, press] of [['adb shell input keyevent BACK', async () => adb('shell', 'input', 'keyevent', 'BACK')], ["the remote's Back key", () => input.key(REMOTE, 'BACK')]]) {
      const expected = await backButton();
      const seen = await pressUntil(press, (d) => d.edges.some((e) => e.pad === 'TV remote' && (e.button === 1 || e.button === 9)), `Expected Back (${how}) as a button of the TV remote gamepad`);
      const button = seen.edges.find((e) => e.pad === 'TV remote' && (e.button === 1 || e.button === 9)).button;
      assert.equal(button, expected, `Back is ${expected === 9 ? 'Start (the game says pause)' : 'B'}`);
      // the page answers, the app is in front, the same process runs
      const after = await app.waitFor((s) => s.ready === 'complete', 'Expected the page to be alive after Back', 15000);
      const top = topActivity();
      assert.ok(top.includes(packageId), `the app stays in front after Back (${how}): ${top}`);
      assert.equal(pidOf(), pid, 'the same process runs after Back');
      pass(`Back does not close the app (${how})`, { button, backMeans: after.backMeans, top });
    }

    // 5. no page errors, and a picture to look at
    assert.deepEqual(app.errors, [], 'no uncaught errors in the page');
    pass('no uncaught errors in the page');
    record.screenshot = screenshot(path.join(output, 'smoke.png'));
    record.final = await app.snapshot();
    record.audio = JSON.parse(await app.evaluate('AndroidHost.getAudioInfo()'));
    fs.writeFileSync(path.join(output, 'emulator-smoke.json'), JSON.stringify(record, null, 2));
    console.log(`PASS (${record.checks.length} checks). Now look at ${record.screenshot}`);
  } catch (error) {
    try {
      screenshot(path.join(output, 'smoke-failure.png'));
    } catch (_) {
      /* the first error is the one to report */
    }
    throw error;
  } finally {
    input.close();
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
