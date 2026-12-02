// The game itself in the TV app on a Google TV emulator, played with a virtual TV remote and a virtual gamepad
// (real Linux input devices: their events go through Android, MainActivity and tv.js to the game's joysticks):
//   1. the game starts and reaches its first menu (the main menu in the TV's language, or the language list);
//      no touch buttons on a TV;
//   2. the remote alone goes through the menus into a one-player game (OK accepts each screen);
//   3. in play the remote moves the capsule, the gamepad's A turns it (with one player they share joystick 1),
//      Back pauses, Back again resumes;
//   4. the pause menu leaves to the main menu, and a two-player game is started with the gamepad: both fields
//      play, the gamepad (player 1) moves the left field's capsule and the remote the right field's;
//   5. frames per second, sound unlocked by the first press, no page errors; screenshots to look at.
// The emulator draws a few frames a second: every step waits for the game's own state, never for a time.
// Usage: CAPSULE_QA_SERIAL=emulator-5556 node android/tests/emulator-game.cjs [apk]
// Evidence goes to android/app/build/qa/<serial>/ (game-*.png, emulator-game.json).
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { connect, inputDevices, adb, screenshot, serial, packageId, activity } = require('./emulator-driver.cjs');

const apk = process.argv[2] || path.resolve(__dirname, '../app/build/outputs/apk/sideload/debug/app-sideload-debug.apk');
const output = path.resolve(__dirname, '../app/build/qa', serial);
const REMOTE = 1;
const PAD = 2;

/** What the game is doing, read from the page. */
const STATE = `(()=>{const c=window.__capsule;if(!c||!c.game)return {loaded:false};const g=c.game,s=g.state;
  const pg=s&&s.pg?s.pg.map(p=>({state:p.state,x:p.capsule.x,y:p.capsule.y,orient:p.capsule.o,active:p.capsule.active})):[];
  return {loaded:true,frames:g.frameCount,id:s?s.id:0,screen:s&&s.screen||0,menu:s&&s.menu?s.menu.state:-1,sel:s&&s.menu?s.menu.sel:-1,
    players:s&&s.players||0,pg,paused:!!(s&&s.dlgPause),ready:!!(s&&s.dlgReady),back:c.backMeans(),
    touch:!!(c.shell.touch&&c.shell.touch.visible),sound:c.shell.sound.unlocked,fade:g.fadeState};})()`;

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
  const state = () => app.evaluate(STATE);
  const until = (predicate, message, timeout = 60000) => app.waitFor(predicate, message, timeout, state);
  /** Press until the game has reacted (a press can be lost on an emulator that is seconds behind). */
  const pressUntil = async (press, predicate, message, timeout = 20000) => {
    for (let attempt = 1; ; attempt++) {
      await press();
      try {
        return await until(predicate, message, timeout);
      } catch (error) {
        if (attempt >= 3) throw error;
      }
    }
  };
  const menuOpen = (screen) => (s) => s.loaded && s.id === 1 && s.screen === screen && s.menu === 0 && s.fade === 0;
  try {
    // 1. first run: the main menu, in the TV's language when the game has it (correction `browserLanguage`; the
    // emulator is in English), the language list otherwise
    const first = await until((s) => menuOpen(1)(s) || menuOpen(15)(s), 'Expected the first run to reach the main menu or the language list', 120000);
    assert.equal(first.touch, false, 'no on-screen buttons on a TV');
    pass('the game starts and shows its first menu', { frames: first.frames, screen: first.screen === 1 ? 'main menu' : 'language list' });

    // 2. the remote's OK through the menus: (the language,) START GAME, 1 PLAYER, NORMAL, level 1
    const steps = [[1, 2], [2, 3], [3, 4]];
    if (first.screen === 15) steps.unshift([15, 1]);
    for (const [from, to] of steps) {
      await pressUntil(() => input.key(REMOTE, 'DPAD_CENTER'), (s) => s.loaded && s.id === 1 && s.screen === to, `Expected OK on screen ${from} to lead to screen ${to}`);
      await until(menuOpen(to), `Expected screen ${to} to open`);
    }
    await pressUntil(() => input.key(REMOTE, 'DPAD_CENTER'), (s) => s.id === 2, 'Expected OK on the level screen to start the game', 40000);
    await until((s) => s.id === 2 && s.fade === 0 && s.ready, 'Expected GET READY');
    record.shotReady = screenshot(path.join(output, 'game-ready.png'));
    const sound = (await state()).sound;
    pass('the remote goes through the menus into a game', { soundUnlocked: sound });

    // 3. play: OK starts, the remote moves, the gamepad turns, Back pauses and resumes
    await pressUntil(() => input.key(REMOTE, 'DPAD_CENTER'), (s) => s.id === 2 && s.pg[0].state === 0 && s.pg[0].active === 1, 'Expected OK on GET READY to start play', 30000);
    const start = await until((s) => s.pg[0].state === 0 && s.pg[0].active === 1 && s.pg[0].y > -20, 'Expected a falling capsule');
    assert.equal(start.back, 'pause', 'in play, Back means pause');
    const left = await pressUntil(() => input.key(REMOTE, 'DPAD_LEFT', 400), (s) => s.pg[0].x < start.pg[0].x || s.pg[0].y < start.pg[0].y, "Expected the remote's left to move the capsule");
    pass('the remote moves the capsule', { from: start.pg[0].x, to: left.pg[0].x });
    const before = await state();
    const turned = await pressUntil(() => input.key(PAD, 'BUTTON_A', 120), (s) => s.pg[0].orient !== before.pg[0].orient || s.pg[0].y < before.pg[0].y, "Expected the gamepad's A to turn the capsule");
    pass("the gamepad's A turns the capsule", { from: before.pg[0].orient, to: turned.pg[0].orient });
    await pressUntil(() => input.key(REMOTE, 'BACK'), (s) => s.paused, 'Expected Back to pause the game');
    record.shotPause = screenshot(path.join(output, 'game-pause.png'));
    const paused = await until((s) => s.paused && s.pg[0].state === 1, 'Expected the field to be paused');
    assert.equal(paused.back, 'back', 'with the pause menu up, Back means back');
    pass('Back pauses the game');

    // 4. the pause menu: down, OK = EXIT TO MAIN MENU
    await until((s) => s.paused, 'pause menu');
    await input.key(REMOTE, 'DPAD_DOWN');
    await pressUntil(() => input.key(REMOTE, 'DPAD_CENTER'), (s) => s.id === 1, 'Expected the pause menu to leave to the main menu', 40000);
    // the main menu (in the 2008 mode a first run shows the language list again after every game, as the
    // original does: then A on it leads to the main menu)
    const back = await until((s) => s.id === 1 && s.menu === 0 && s.fade === 0, 'Expected a menu after the game');
    if (back.screen === 15) {
      await pressUntil(() => input.key(PAD, 'BUTTON_A'), (s) => s.id === 1 && s.screen === 1, 'Expected A on the language list to lead to the main menu');
      await until(menuOpen(1), 'Expected the main menu');
    }
    pass('the pause menu leaves to the menus');
    // two players with the gamepad: START GAME, down to 2 PLAYERS, rounds, levels
    await pressUntil(() => input.key(PAD, 'BUTTON_A'), (s) => s.id === 1 && s.screen === 2, 'Expected A on START GAME');
    await until(menuOpen(2), 'players screen');
    await pressUntil(() => input.key(PAD, 'DPAD_DOWN'), (s) => s.sel === 1, 'Expected down to select 2 PLAYERS');
    await pressUntil(() => input.key(PAD, 'BUTTON_A'), (s) => s.id === 1 && s.screen === 6, 'Expected A on 2 PLAYERS to lead to ROUNDS TO WIN');
    await until(menuOpen(6), 'rounds screen');
    await pressUntil(() => input.key(PAD, 'BUTTON_A'), (s) => s.id === 1 && s.screen === 5, 'Expected A on the rounds screen to lead to the level screen');
    await until(menuOpen(5), 'levels screen');
    await pressUntil(() => input.key(PAD, 'BUTTON_A'), (s) => s.id === 2, 'Expected A on the level screen to start the game', 40000);
    const two = await until((s) => s.id === 2 && s.fade === 0 && s.players === 2, 'Expected a two-player game');
    await pressUntil(() => input.key(PAD, 'BUTTON_A'), (s) => s.id === 2 && s.pg[0].state === 0 && s.pg[1].state === 0, 'Expected A on GET READY to start both fields', 40000);
    await until((s) => s.pg[0].active === 1 && s.pg[1].active === 1, 'Expected capsules in both fields');
    record.shotTwo = screenshot(path.join(output, 'game-two-players.png'));
    pass('a two-player game runs', { players: two.players });

    // the gamepad is player 1 and plays the left field (pg[1]); the remote is the other player's controller
    // and plays the right one (pg[0])
    const both = await until((s) => s.pg[0].active === 1 && s.pg[1].active === 1 && s.pg[0].y > -20 && s.pg[1].y > -20, 'Expected falling capsules in both fields');
    const byPad = await pressUntil(() => input.key(PAD, 'DPAD_LEFT', 400), (s) => s.pg[1].x < both.pg[1].x, "Expected the gamepad's left to move the left field's capsule");
    assert.ok(byPad.pg[0].x >= both.pg[0].x, "the gamepad does not move the right field's capsule");
    const byRemote = await pressUntil(() => input.key(REMOTE, 'DPAD_RIGHT', 400), (s) => s.pg[0].x > both.pg[0].x, "Expected the remote's right to move the right field's capsule");
    assert.ok(byRemote.pg[1].x <= both.pg[1].x, "the remote does not move the left field's capsule");
    pass('gamepad and remote play one field each', { left: [both.pg[1].x, byPad.pg[1].x], right: [both.pg[0].x, byRemote.pg[0].x] });

    // 5. frame rate over a few seconds of play, errors
    const a = await state();
    const t0 = Date.now();
    await app.sleep(4000);
    const b = await state();
    const fps = ((b.frames - a.frames) * 1000) / (Date.now() - t0);
    pass('game frames per second on this emulator (60 on a real TV)', { fps: Math.round(fps * 10) / 10 });
    assert.deepEqual(app.errors, [], 'no uncaught errors in the page');
    pass('no uncaught errors in the page');
    record.audio = JSON.parse(await app.evaluate('AndroidHost.getAudioInfo()'));
    fs.writeFileSync(path.join(output, 'emulator-game.json'), JSON.stringify(record, null, 2));
    console.log(`PASS (${record.checks.length} checks). Now look at ${output}\\game-*.png`);
  } catch (error) {
    try {
      screenshot(path.join(output, 'game-failure.png'));
      console.log('state at failure: ' + JSON.stringify(await state()));
    } catch (_) {
      /* the first error is the one to report */
    }
    throw error;
  } finally {
    input.close();
    await app.close();
  }
}

main().catch((error) => {
  console.error('FAIL ' + (error && error.stack ? error.stack : error));
  process.exit(1);
});
