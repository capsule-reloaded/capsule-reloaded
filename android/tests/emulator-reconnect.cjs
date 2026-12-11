// Two Xbox controllers that go away and come back under new Android device ids keep their gamepads and places,
// and so their players. Erwin, 10 December 2026, a Google TV Streamer: after the box had slept, his two
// controllers still moved the menus, but the game no longer answered them, and A held in the lobby added
// "Xbox controller 3". Android gives a controller a new device id at every reconnection; the app, frozen in the
// background while the box slept, may also never hear of the removal. Both are played here, on the emulator:
//   1. both controllers removed and added again (the second one first) while the app is in front;
//   2. the app in the background and frozen (`am freeze`, as Android does to a cached app) while both are
//      removed and added again, then brought back to the front.
// After each, a button held on each controller (the second one first) must show on the gamepad it had, with no
// third gamepad.
// Usage: CAPSULE_QA_SERIAL=emulator-5556 node android/tests/emulator-reconnect.cjs [apk]
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { connect, inputDevices, adb, packageId, activity, sleep, pidOf } = require('./emulator-driver.cjs');

const apk = process.argv[2] || path.resolve(__dirname, '../app/build/outputs/apk/sideload/debug/app-sideload-debug.apk');
const REMOTE = 1;
const A = 2;
const B = 3;
const PID = { [A]: 0x0b13, [B]: 0x0b12 };

const PADS = `navigator.getGamepads().map((p)=>p&&{index:p.index,id:p.id,pressed:p.buttons.map((b,i)=>b.pressed?i:-1).filter((i)=>i>=0)})`;

/** Hold `button` on controller `id`: the gamepad that shows it pressed (its index), and how many gamepads there are. */
async function whichPad(app, input, id, button = 'BUTTON_Y') {
  input.down(id, button);
  try {
    let pads = [];
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      pads = (await app.evaluate(PADS)) || [];
      const held = pads.filter((p) => p && p.id !== 'TV remote' && p.pressed.includes(3));
      if (held.length === 1) return { index: held[0].index, controllers: pads.filter((p) => p && p.id !== 'TV remote').length };
    }
    throw new Error(`controller ${id}: no single gamepad shows its button held: ${JSON.stringify(pads)}`);
  } finally {
    input.up(id, button);
    await sleep(300);
  }
}

function controllers(input, order) {
  input.remote(REMOTE);
  for (const id of order) input.xbox(id, 'Xbox Wireless Controller', PID[id]);
}

async function main() {
  assert.ok(fs.existsSync(apk), 'APK not found (build it first, see android/TESTING.md): ' + apk);
  adb('install', '-r', apk);
  adb('shell', 'pm', 'clear', packageId);
  let input = inputDevices();
  controllers(input, [A, B]);
  await sleep(800);
  adb('shell', 'am', 'start', '-W', '-n', activity);
  let app = await connect();
  let failed = 0;
  const check = (label, got, want) => {
    const ok = got.index === want.index && got.controllers === 2;
    if (!ok) failed++;
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: gamepad ${got.index} of ${got.controllers} (was ${want.index} of 2)`);
  };
  try {
    await app.waitFor((s) => s.game, 'Expected the game', 120000);
    const a0 = await whichPad(app, input, A);
    const b0 = await whichPad(app, input, B);
    console.log('at first: controller A is gamepad', a0.index, '- controller B is gamepad', b0.index);
    assert.notEqual(a0.index, b0.index);

    // 1. removed and back (new device ids), B first, the app in front
    input.close();
    await sleep(1500);
    input = inputDevices();
    controllers(input, [B, A]);
    await sleep(1500);
    check('1. back in front, controller B', await whichPad(app, input, B), b0);
    check('1. back in front, controller A', await whichPad(app, input, A), a0);

    // 2. the same while the app is in the background and frozen
    await app.close();
    adb('shell', 'input', 'keyevent', 'HOME');
    await sleep(2000);
    const pid = pidOf();
    adb('shell', 'am', 'freeze', '--sticky', pid);
    input.close();
    await sleep(1500);
    input = inputDevices();
    controllers(input, [B, A]);
    await sleep(1500);
    adb('shell', 'am', 'unfreeze', '--sticky', pid);
    adb('shell', 'am', 'start', '-W', '-n', activity);
    await sleep(2000);
    app = await connect();
    check('2. back after a freeze, controller B', await whichPad(app, input, B), b0);
    check('2. back after a freeze, controller A', await whichPad(app, input, A), a0);
  } finally {
    await app.close().catch(() => {});
    input.close();
  }
  if (failed) {
    console.log(`${failed} check(s) failed`);
    process.exitCode = 1;
  } else console.log('all checks passed');
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
