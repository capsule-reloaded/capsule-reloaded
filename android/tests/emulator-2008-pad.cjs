// The 2008 mode's menus (the classic pages, ?classic and ?2008) played with an Xbox controller as it shows up on
// Android: its d-pad on the hat axes, its left stick, A to choose and B to go back. Also with a second controller
// and the TV remote connected, and a device of the box's own (`virtual-search`), as on a real TV. Erwin found the menus could not be moved in with Xbox controllers
// on a Google TV Streamer (5 December 2026).
// Usage: CAPSULE_QA_SERIAL=emulator-5556 node android/tests/emulator-2008-pad.cjs [apk]
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { connect, inputDevices, adb, serial, packageId, activity, sleep } = require('./emulator-driver.cjs');

const apk = process.argv[2] || path.resolve(__dirname, '../app/build/outputs/apk/sideload/debug/app-sideload-debug.apk');
const REMOTE = 1;
const XBOX = 2;
const XBOX2 = 3;
const SYSTEM = 4;

const STATE = `(()=>{const c=window.__capsule;if(!c||!c.game)return {loaded:false};const g=c.game,s=g.state;
  return {loaded:true,url:location.search,id:s?s.id:0,screen:s&&s.screen||0,menu:s&&s.menu?s.menu.state:-1,sel:s&&s.menu?s.menu.sel:-1,fade:g.fadeState,
    pads:navigator.getGamepads().filter(Boolean).map(p=>p.id),joy:g.joystick.map(j=>[j.connected,j.device.lY])};})()`;

async function main() {
  assert.ok(fs.existsSync(apk), 'APK not found (build it first, see android/TESTING.md): ' + apk);
  adb('install', '-r', apk);
  adb('shell', 'pm', 'clear', packageId);
  const input = inputDevices();
  // (the box's own devices exist before any controller is paired)
  input.systemDevice(SYSTEM);
  await sleep(500);
  input.remote(REMOTE);
  input.xbox(XBOX);
  input.xbox(XBOX2);
  adb('shell', 'am', 'start', '-W', '-n', activity);
  let app = await connect();
  const state = () => app.evaluate(STATE);
  const until = (predicate, message, timeout = 60000) => app.waitFor(predicate, message, timeout, state);
  try {
    await app.waitFor((s) => s.game, 'Expected the game', 120000);
    // the 2008 mode, as Options > Play in 2008 mode leads to it
    await app.evaluate(`location.href='index.html?classic'`).catch(() => {});
    await sleep(1500);
    await app.close();
    app = await connect();
    const menuOpen = (screen) => (s) => s.loaded && s.id === 1 && s.screen === screen && s.menu === 0 && s.fade === 0;
    // the intro: A skips it
    for (let i = 0; i < 10; i++) {
      const s = await state();
      if (s.loaded && s.id === 1) break;
      await input.key(XBOX, 'BUTTON_A');
      await sleep(500);
    }
    let s = await until(menuOpen(1), 'Expected the main menu of the 2008 mode', 60000);
    console.log('main menu', JSON.stringify(s));
    const sel0 = s.sel;
    await input.hat(XBOX, 'down');
    s = await until((x) => x.sel !== sel0, 'Expected the first Xbox controller\'s d-pad down to move the cursor', 10000);
    console.log('ok  d-pad down moves the cursor', sel0, '->', s.sel);
    const sel1 = s.sel;
    input.axis(XBOX, 'Y', 30000);
    await sleep(80);
    input.axis(XBOX, 'Y', 0);
    s = await until((x) => x.sel !== sel1, 'Expected the left stick down to move the cursor', 10000);
    console.log('ok  stick down moves the cursor', sel1, '->', s.sel);
    const sel2 = s.sel;
    await input.hat(XBOX2, 'up');
    s = await until((x) => x.sel !== sel2, 'Expected the second Xbox controller\'s d-pad to move the cursor', 10000);
    console.log('ok  the second controller moves the cursor', sel2, '->', s.sel);
    // back to the first item (START GAME), A opens it, B comes back
    for (let i = 0; i < 8 && (await state()).sel !== 0; i++) await input.hat(XBOX, 'up');
    await input.key(XBOX, 'BUTTON_A');
    s = await until((x) => x.loaded && x.id === 1 && x.screen !== 1, 'Expected A to open START GAME', 20000);
    console.log('ok  A chooses', JSON.stringify(s));
    await until(menuOpen(s.screen), 'Expected the screen to open');
    await input.key(XBOX, 'BUTTON_B');
    await until(menuOpen(1), 'Expected B to come back to the main menu', 20000);
    console.log('ok  B goes back');
    assert.ok(!s.pads.some((id) => /virtual/i.test(id)), "the box's own devices are no controllers: " + JSON.stringify(s.pads));
    assert.deepEqual(app.errors, []);
    console.log('PASS');
  } finally {
    input.close();
    await app.close();
  }
}

main().catch((e) => {
  console.error('FAIL', e.message);
  process.exit(1);
});
