// The debug APK built from the stand-in page (android/tests/standin) on a Google TV emulator: what the TV host
// promises the game, checked without the game. Run emulator-smoke.cjs first (it installs the APK); this one starts
// the installed app again and checks, with a virtual remote, gamepad and keyboard:
//   - the remote's OK is A; the gamepad's A, B and Start are buttons 0, 1 and 9;
//   - the first controller press calls window.__capsule.app.audio.unlock(), once;
//   - Back is B while window.__capsule.backMeans() says 'back', and Start while it says 'pause';
//   - a keyboard's keys are key events of the page, not a gamepad;
//   - the native mixer (AndroidHost.preloadSounds / playSound, Android's SoundPool) decodes a 16-bit PCM .wav
//     packaged in the APK;
//   - while window.__capsule does not exist (a page that failed to start), Back leaves the app.
// Usage: CAPSULE_QA_SERIAL=emulator-5556 node android/tests/emulator-standin.cjs
'use strict';
const assert = require('node:assert/strict');
const { connect, inputDevices, adb, topActivity, serial, packageId, activity } = require('./emulator-driver.cjs');

const REMOTE = 1;
const PAD = 2;
const KEYBOARD = 3;
const PAD_NAME = 'Capsule QA Pad ' + PAD;

async function main() {
  adb('shell', 'am', 'force-stop', packageId);
  const input = inputDevices();
  input.remote(REMOTE);
  input.pad(PAD);
  input.keyboard(KEYBOARD);
  adb('shell', 'am', 'start', '-W', '-n', activity);
  const app = await connect();
  const ok = (label, detail) => console.log(`ok  ${label}${detail ? ' ' + JSON.stringify(detail) : ''}`);
  const standin = () => app.evaluate('(()=>{const s=window.__capsule&&window.__capsule.standin;return s?{frames:s.frames,unlocks:s.unlocks,presses:s.presses.slice(),keys:s.keys.slice()}:null;})()');
  /** `press` until the stand-in page has seen `seen` among what came after it (a slow emulator can miss a tap) */
  const pressUntil = async (press, seen, message) => {
    for (let attempt = 1; ; attempt++) {
      const mark = await standin();
      await press();
      const fresh = (s) => ({ presses: s.presses.slice(mark.presses.length), keys: s.keys.slice(mark.keys.length) });
      try {
        return fresh(await app.waitFor((s) => seen(fresh(s)), message, 10000, standin));
      } catch (error) {
        if (attempt >= 3) throw error;
      }
    }
  };
  const pressed = (pad, button) => (d) => d.presses.some((p) => p.pad === pad && p.button === button);
  try {
    const page = await app.waitFor((s) => s.ready === 'complete' && s.host && s.adapter, 'Expected the packaged page', 60000);
    assert.equal(page.title, 'Capsule stand-in', 'this test needs the APK built from android/tests/standin (see android/TESTING.md)');
    await app.waitFor((s) => s.pads.some((p) => p.id === 'TV remote') && s.pads.some((p) => p.id === PAD_NAME), 'Expected the remote and the gamepad', 30000);
    assert.equal((await standin()).unlocks, 0, 'no sound unlocked before a press');

    await pressUntil(() => input.key(REMOTE, 'DPAD_CENTER'), pressed('TV remote', 0), "Expected the remote's OK as A");
    assert.equal((await standin()).unlocks, 1, 'the first press unlocks the sound');
    ok("the remote's OK is A, and the first press unlocked the game's sound");
    for (const [key, button] of [['BUTTON_A', 0], ['BUTTON_B', 1], ['BUTTON_START', 9], ['DPAD_UP', 12]]) {
      await pressUntil(() => input.key(PAD, key), pressed(PAD_NAME, button), `Expected the gamepad's ${key} as button ${button}`);
    }
    assert.equal((await standin()).unlocks, 1, 'the sound is unlocked once');
    ok('the gamepad: A = 0, B = 1, Start = 9, d-pad up = 12');

    await pressUntil(() => input.key(REMOTE, 'BACK'), pressed('TV remote', 1), 'Expected Back as B in the menus');
    await app.evaluate("window.__capsule.standin.backMeans='pause'");
    await pressUntil(() => input.key(REMOTE, 'BACK'), pressed('TV remote', 9), 'Expected Back as Start during play');
    await app.evaluate("window.__capsule.standin.backMeans='back'");
    assert.ok(topActivity().includes(packageId), 'the app is still in front');
    ok("Back is B when the game says 'back', Start when it says 'pause'");

    const typed = await pressUntil(() => input.key(KEYBOARD, 'KEY_S'), (d) => d.keys.some((k) => k.type === 'keydown' && k.key === 's'), "Expected the keyboard's S as a key event");
    const arrow = await pressUntil(() => input.key(KEYBOARD, 'DPAD_LEFT'), (d) => d.keys.some((k) => k.type === 'keydown' && k.key === 'ArrowLeft'), "Expected the keyboard's left arrow as a key event");
    assert.ok(!typed.presses.length && !arrow.presses.length, 'a keyboard is not a gamepad');
    ok("a keyboard's keys are key events", { s: typed.keys.find((k) => k.key === 's'), left: arrow.keys.find((k) => k.key === 'ArrowLeft') });

    // the native mixer: preloading decodes the packaged file; nothing is played (volume 0 is deliberately silent)
    const audio = async () => JSON.parse(await app.evaluate('AndroidHost.getAudioInfo()'));
    assert.equal(await app.evaluate("AndroidHost.playSound('sound/pcm16.wav', 0)"), false, 'not loaded yet: the page would play it itself');
    await app.evaluate(`AndroidHost.preloadSounds(JSON.stringify(['sound/pcm16.wav']))`);
    const loaded = await app.waitFor((a) => a.loaded >= 1 || a.failed >= 1, 'Expected SoundPool to answer for sound/pcm16.wav', 30000, audio);
    assert.equal(loaded.failed, 0, 'SoundPool decodes a 16-bit PCM .wav: ' + JSON.stringify(loaded));
    assert.equal(await app.evaluate("AndroidHost.playSound('sound/pcm16.wav', 0)"), true, 'loaded: the native mixer takes it');
    ok('SoundPool decoded sound/pcm16.wav (16-bit PCM, mono, 22050 Hz)', loaded);

    assert.deepEqual(app.errors, [], 'no uncaught errors in the page');

    // a page without the game's handle (it failed to start): Back leaves the app
    await app.evaluate('delete window.__capsule');
    await input.key(REMOTE, 'BACK');
    for (const deadline = Date.now() + 20000; topActivity().includes(packageId); ) {
      assert.ok(Date.now() < deadline, 'Back leaves the app when the page has no game: ' + topActivity());
      await app.sleep(300);
    }
    ok('without window.__capsule, Back leaves the app', { top: topActivity() });
    console.log(`PASS on ${serial}`);
  } finally {
    input.close();
    await app.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
