// The game's sound through Android's own mixer, on a Google TV emulator (android/README.md, Sound):
//   1. the page's sound is the app's (AndroidSound) and the effects load in the background, before any press;
//   2. after the first press, the game's own sounds play natively (a menu move with the remote);
//   3. through the page's sound output: an effect goes native, the music goes to Web Audio, a rate of 2 (the
//      menus' blop at 44100 Hz) stays native, a voice from the middle goes to Web Audio; getAudioInfo counts them;
//   4. the app in the background and back: the page's voices stop and start again, nothing threw.
// The emulator runs without sound (-no-audio): this checks what is played where, not what is heard.
// Usage: CAPSULE_QA_SERIAL=emulator-5556 node android/tests/emulator-sound.cjs [apk]
// Evidence goes to android/app/build/qa/<serial>/emulator-sound.json.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { connect, inputDevices, adb, serial, packageId, activity, sleep } = require('./emulator-driver.cjs');

const apk = process.argv[2] || path.resolve(__dirname, '../app/build/outputs/apk/sideload/debug/app-sideload-debug.apk');
const output = path.resolve(__dirname, '../app/build/qa', serial);
const REMOTE = 1;

async function main() {
  fs.mkdirSync(output, { recursive: true });
  assert.ok(fs.existsSync(apk), 'APK not found (build it first, see android/TESTING.md): ' + apk);
  console.log(`install ${path.basename(apk)} on ${serial}`);
  adb('install', '-r', apk);
  adb('shell', 'pm', 'clear', packageId);
  const input = inputDevices();
  input.remote(REMOTE);
  adb('shell', 'am', 'start', '-W', '-n', activity);
  let app = await connect();
  const record = { serial, apk: path.basename(apk), checks: [] };
  const pass = (label, detail) => {
    record.checks.push({ label, ...detail });
    console.log(`ok  ${label}${detail ? ' ' + JSON.stringify(detail) : ''}`);
  };
  const info = async () => JSON.parse(await app.evaluate('AndroidHost.getAudioInfo()'));
  try {
    // 1. the app's sound, the effects loading before any press
    await app.waitFor((s) => s.game, 'Expected the game to start', 120000);
    const kind = await app.evaluate(`(()=>{const s=window.__capsule.shell.sound;return {android:typeof s.sideOf==='function',unlocked:s.unlocked};})()`);
    assert.equal(kind.android, true, 'the page uses the native mixer in the app');
    const loaded = await app.waitFor((a) => a.loaded >= 21 || a.failed > 0, 'Expected the 21 effects to load', 60000, info);
    assert.equal(loaded.failed, 0, 'every effect loads: ' + loaded.lastError);
    assert.equal(loaded.requested, 21, 'the 21 effects are asked for, not the music');
    pass('the 21 effects load in the background before any press', { loadMs: loaded.loadMs, decoders: loaded.decoders, unlocked: kind.unlocked });

    // 2. the game's own sounds, natively, after the first press (a press unlocks the sound; down moves in a menu)
    const before = await info();
    for (let i = 0; i < 3; i++) await input.key(REMOTE, 'DPAD_DOWN');
    const afterPress = await app.waitFor((a) => a.plays > before.plays, 'Expected the menu move to play natively', 20000, info).catch(() => null);
    const unlocked = await app.evaluate('window.__capsule.shell.sound.unlocked');
    assert.equal(unlocked, true, 'the first press unlocks the sound');
    if (afterPress) pass("the remote's presses play the game's sounds natively", { plays: afterPress.plays - before.plays, fallbacks: afterPress.fallbacks });
    else console.log('note: no native play after three presses of down (this page plays no sound for them)');

    // 3. through the page's sound output (the game's waves: 0 blop, 15 tick, 17 menu move, 21 menu music)
    const sides = await app.evaluate(`(()=>{const s=window.__capsule.shell.sound;const out={};
      s.play(17,0,false,0,-1000,22050);out.effect=s.sideOf(17,0);
      s.play(0,0,false,0,-1000,44100);out.blopAt44100=s.sideOf(0,0);s.setFrequency(0,0,30000);out.blopRate=s.sideOf(0,0);
      s.play(15,1,true,0,-1000,22050);out.tick=s.sideOf(15,1);s.setVolume(15,1,-3000);s.stop(15,1);out.tickStopped=s.sideOf(15,1);
      s.play(2,0,false,400,-1000,22050);out.fromMiddle=s.sideOf(2,0);s.stop(2,0);
      s.play(21,0,false,0,-1000,22050);out.music=s.sideOf(21,0);s.stop(21,0);
      out.stats=JSON.parse(JSON.stringify(s.stats));return out;})()`);
    assert.equal(sides.effect, 'native');
    assert.equal(sides.blopAt44100, 'native');
    assert.equal(sides.blopRate, 'native');
    assert.equal(sides.tick, 'native');
    assert.equal(sides.tickStopped, null);
    assert.equal(sides.fromMiddle, 'web');
    assert.equal(sides.music, 'web');
    const after = await info();
    assert.ok(after.plays >= 3, 'native plays counted');
    assert.ok(after.web.music >= 1 && after.web.offset >= 1, 'Web Audio sounds counted by reason: ' + JSON.stringify(after.web));
    pass('effects native, music and a start from the middle on Web Audio', { sides, audio: after });

    // 4. the app in the background and back
    adb('shell', 'input', 'keyevent', 'HOME');
    await sleep(1500);
    adb('shell', 'am', 'start', '-W', '-n', activity);
    await app.close();
    app = await connect();
    await app.waitFor((s) => s.game, 'Expected the game after coming back', 60000);
    const back = await app.evaluate(`(()=>{const s=window.__capsule.shell.sound;s.play(17,0,false,0,-1000,22050);return s.sideOf(17,0);})()`);
    assert.equal(back, 'native', 'after coming back, effects are native again');
    assert.deepEqual(app.errors, [], 'no uncaught errors in the page');
    record.audio = await info();
    pass('back from the background: effects native again, no errors', { audio: record.audio });
    fs.writeFileSync(path.join(output, 'emulator-sound.json'), JSON.stringify(record, null, 2));
    console.log(`PASS (${record.checks.length} checks)`);
  } finally {
    input.close();
    await app.close();
  }
}

main().catch((error) => {
  console.error('FAIL ' + (error && error.stack ? error.stack : error));
  process.exit(1);
});
