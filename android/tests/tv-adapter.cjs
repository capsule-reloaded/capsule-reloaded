// The TV app's controller adapter (android/tv/tv.js) on its own, without Android: what it makes of the events
// MainActivity forwards, and its contract with the game (window.__capsule).
// Run: node --test android/tests/tv-adapter.cjs
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// (tv.js is a plain browser script that also exports itself to a `module`; the repository's package.json makes
// Node read every .js as an ES module, so it is given its `module` by hand)
const tvModule = { exports: {} };
new Function('module', fs.readFileSync(path.join(__dirname, '../tv/tv.js'), 'utf8'))(tvModule);
const { Pads, BUTTONS, backButtonFor, install } = tvModule.exports;

const REMOTE = { id: 7, name: 'Some remote', remote: true, bridged: true };
const PAD = { id: 9, name: 'Some gamepad', remote: false, bridged: true };
const key = (device, code, action = 'down', repeat = 0) => ({ type: 'key', device, code, action, repeat, time: 0 });
const pressed = (pad) => pad.buttons.map((b, i) => (b.pressed ? i : -1)).filter((i) => i >= 0);

/** enough of a window for tv.js to install itself in; `frame()` runs one display frame */
function fakeWindow(host = {}) {
  let callbacks = [];
  const win = {
    time: 0,
    exits: 0,
    events: [],
    document: { readyState: 'complete', activeElement: null, addEventListener() {} },
    navigator: {},
    performance: { now: () => win.time },
    requestAnimationFrame: (fn) => callbacks.push(fn),
    Event: class { constructor(type) { this.type = type; } },
    dispatchEvent: (e) => win.events.push(e),
    AndroidHost: { ready() {}, drainInput: () => '', exit: () => win.exits++, ...host },
    frame() {
      const run = callbacks;
      callbacks = [];
      win.time += 16;
      for (const fn of run) fn(win.time);
    },
  };
  return win;
}

test('the remote is one standard gamepad: arrows are the d-pad, OK is A', () => {
  let now = 0;
  const pads = new Pads(() => now);
  pads.input({ type: 'device', action: 'connected', device: REMOTE });
  pads.input({ type: 'device', action: 'connected', device: { ...REMOTE, id: 8 } }); // remotes show up as several devices
  assert.equal(pads.snapshot().length, 1);
  assert.equal(pads.input(key(REMOTE, 'DPAD_DOWN')), 13);
  assert.equal(pads.input(key(REMOTE, 'DPAD_CENTER')), 0);
  const [remote] = pads.snapshot();
  assert.equal(remote.id, 'TV remote');
  assert.equal(remote.mapping, 'standard');
  assert.equal(remote.buttons.length, 17);
  assert.deepEqual(pressed(remote), [0, 13]);
  pads.input(key(REMOTE, 'DPAD_DOWN', 'up'));
  pads.input(key(REMOTE, 'DPAD_CENTER', 'up'));
  now += 200;
  pads.frame += 3;
  assert.deepEqual(pressed(pads.snapshot()[0]), []);
});

test('a gamepad keeps its name and its buttons; a tap is seen by the next frame even when already let go', () => {
  let now = 0;
  const pads = new Pads(() => now);
  pads.input({ type: 'device', action: 'connected', device: PAD });
  pads.input(key(PAD, 'BUTTON_START'));
  pads.input(key(PAD, 'BUTTON_START', 'up'));
  const [pad] = pads.snapshot();
  assert.equal(pad.id, 'Some gamepad');
  assert.deepEqual(pressed(pad), [BUTTONS.BUTTON_START]);
  assert.deepEqual(pressed(pads.snapshot()[0]), [BUTTONS.BUTTON_START], 'the same picture: the same reading');
  pads.frame += 1;
  assert.deepEqual(pressed(pads.snapshot()[0]), [], 'seen once, then it is let go, as a key');
  pads.input({ type: 'motion', device: PAD, axes: { x: -1, y: 0.5, hatX: 0, hatY: 1 }, time: 0 });
  const moved = pads.snapshot()[0];
  assert.deepEqual(moved.axes, [-1, 0.5, 0, 0]);
  assert.deepEqual(pressed(moved), [13]); // the d-pad on the hat axes
  pads.input({ type: 'device', action: 'disconnected', device: PAD });
  assert.deepEqual(pads.snapshot(), [null]);
});

test('Back is what the game says: B in the menus, Start during play, B when it does not say', () => {
  assert.equal(backButtonFor(undefined), 1);
  assert.equal(backButtonFor({}), 1);
  assert.equal(backButtonFor({ backMeans: 'pause' }), 1); // not a function
  assert.equal(backButtonFor({ backMeans: () => 'back' }), 1);
  assert.equal(backButtonFor({ backMeans: () => 'pause' }), 9);
  assert.equal(backButtonFor({ backMeans: () => 'something else' }), 1);
  assert.equal(backButtonFor({ backMeans: () => { throw new Error('not ready'); } }), 1);
});

test('installed: getGamepads, Back by the game, never leaving the app by itself', () => {
  const win = fakeWindow();
  let means = 'back';
  let unlocks = 0;
  win.__capsule = { backMeans: () => means, app: { audio: { unlock: () => unlocks++ } } };
  install(win);
  assert.ok(win.CapsuleAndroid && typeof win.CapsuleAndroid.onInput === 'function');
  win.CapsuleAndroid.onInput({ type: 'device', action: 'connected', device: REMOTE });
  assert.equal(win.events.at(-1).type, 'gamepadconnected');
  win.CapsuleAndroid.onInput(key(REMOTE, 'BACK'));
  assert.deepEqual(pressed(win.navigator.getGamepads()[0]), [1]);
  win.CapsuleAndroid.onInput(key(REMOTE, 'BACK', 'up'));
  for (let i = 0; i < 12; i++) win.frame();
  assert.deepEqual(pressed(win.navigator.getGamepads()[0]), []);
  means = 'pause';
  win.CapsuleAndroid.onInput(key(REMOTE, 'BACK'));
  assert.deepEqual(pressed(win.navigator.getGamepads()[0]), [9]);
  win.CapsuleAndroid.onInput(key(REMOTE, 'BACK', 'up'));
  assert.equal(win.exits, 0, 'the game decides when to leave');
  assert.equal(unlocks, 1, 'the first press unlocks the sound, once');
});

test('installed: the events waiting in the app are taken when the game reads its gamepads', () => {
  const waiting = [JSON.stringify([{ type: 'device', action: 'connected', device: PAD }, key(PAD, 'BUTTON_A')])];
  const win = fakeWindow({ drainInput: () => waiting.pop() || '' });
  win.__capsule = {};
  install(win);
  const [pad] = win.navigator.getGamepads();
  assert.equal(pad.id, 'Some gamepad');
  assert.deepEqual(pressed(pad), [0]);
});

test('the d-pad on the hat axes: a tap reads for as long as it was, a bounce is not a second press', () => {
  let now = 0;
  const pads = new Pads(() => now);
  pads.input({ type: 'device', action: 'connected', device: PAD });
  const hat = (x) => pads.input({ type: 'motion', device: PAD, axes: { x: 0, y: 0, hatX: x, hatY: 0 }, time: 0 });
  const right = () => pressed(pads.snapshot()[0]).includes(15);
  hat(1);
  assert.ok(right());
  now += 70;
  pads.frame += 5;
  hat(0);
  assert.ok(!right(), 'let go: seen at once, never longer than the press');
  // the contact bounces: on again 10 ms later, off again: no second press
  now += 10;
  hat(1);
  assert.ok(!right(), 'a bounce is not seen');
  now += 5;
  hat(0);
  assert.ok(!right());
  // a real second press, later: seen
  now += 150;
  pads.frame += 9;
  hat(1);
  assert.ok(right());
});

test('a flick of a stick from rest is read once; a held stick that wobbles across half way is no flick', () => {
  let now = 0;
  const pads = new Pads(() => now);
  pads.input({ type: 'device', action: 'connected', device: PAD });
  const stick = (x) => pads.input({ type: 'motion', device: PAD, axes: { x, y: 0, hatX: 0, hatY: 0 }, time: 0 });
  stick(0.9);
  stick(0);
  assert.equal(pads.snapshot()[0].axes[0], 0.9, 'a flick between two pictures is seen');
  pads.frame++;
  assert.equal(pads.snapshot()[0].axes[0], 0);
  stick(0.6);
  pads.frame++;
  pads.snapshot();
  stick(0.4);
  stick(0.6);
  stick(0.05);
  pads.frame++;
  assert.equal(pads.snapshot()[0].axes[0], 0.05, 'let go: read let go at once');
});

test('installed: the app is asked for its waiting events once a display frame, however often the game reads', () => {
  let asks = 0;
  const win = fakeWindow({ drainInput: () => (asks++, '') });
  win.__capsule = {};
  install(win);
  for (let i = 0; i < 5; i++) win.navigator.getGamepads();
  assert.equal(asks, 1);
  win.frame();
  for (let i = 0; i < 5; i++) win.navigator.getGamepads();
  assert.equal(asks, 2);
  // nobody presses anything for a while: no more asking (each ask waits for the app)
  for (let i = 0; i < 80; i++) {
    win.frame();
    win.navigator.getGamepads();
  }
  const idle = asks;
  for (let i = 0; i < 10; i++) {
    win.frame();
    win.navigator.getGamepads();
  }
  assert.equal(asks, idle, 'no asking while idle');
  // an event pushed by the app: asking again, once a picture
  win.CapsuleAndroid.onInput({ type: 'device', action: 'connected', device: PAD });
  win.frame();
  win.navigator.getGamepads();
  assert.ok(asks > idle, 'asking again after an event');
});

test('installed: a page without the game (still loading, or failed) lets Back leave; the sound is unlocked once the game is there', () => {
  const win = fakeWindow();
  install(win);
  win.CapsuleAndroid.onInput(key(REMOTE, 'DPAD_CENTER'));
  win.CapsuleAndroid.onInput(key(REMOTE, 'DPAD_CENTER', 'up'));
  assert.equal(win.exits, 0);
  let unlocks = 0;
  win.__capsule = { app: { audio: { unlock: () => unlocks++ } } };
  win.CapsuleAndroid.onInput(key(REMOTE, 'DPAD_CENTER'));
  assert.equal(unlocks, 1, 'asked again when the game exists');
  win.CapsuleAndroid.onInput(key(REMOTE, 'BACK'));
  assert.equal(win.exits, 0, 'with the game, Back is its business (B here: no backMeans)');
  delete win.__capsule;
  win.CapsuleAndroid.onInput(key(REMOTE, 'BACK', 'up'));
  win.CapsuleAndroid.onInput(key(REMOTE, 'BACK'));
  assert.equal(win.exits, 1, 'without the game, Back leaves the app');
});

// Two identical controllers (an Xbox pair): Android gives each a new device id at every reconnection, while its
// descriptor stays. 10 December 2026, a Google TV Streamer: after the box slept the players' controllers came back
// as new gamepads at new places (the menus took them, the game did not, and A held added "Xbox controller 3").
const xbox = (id, descriptor) => ({ id, name: 'Xbox Wireless Controller', descriptor, remote: false, bridged: false });
const places = (pads) => pads.snapshot().map((p) => (p ? `${p.index}:${p.id}` : null));

test('a controller that comes back under a new device id is the same gamepad at the same place, even when its removal was lost', () => {
  const pads = new Pads(() => 0);
  pads.input(key(xbox(110, 'aaa'), 'BUTTON_A'));
  pads.input(key(xbox(110, 'aaa'), 'BUTTON_A', 'up'));
  pads.input(key(xbox(111, 'bbb'), 'BUTTON_A'));
  pads.input(key(xbox(111, 'bbb'), 'BUTTON_A', 'up'));
  assert.deepEqual(places(pads), ['0:Xbox Wireless Controller', '1:Xbox Wireless Controller']);
  pads.frame += 1;
  // the box slept: the removals never reached the page; the controllers come back, the second one first
  pads.input(key(xbox(121, 'bbb'), 'BUTTON_B'));
  pads.input(key(xbox(120, 'aaa'), 'BUTTON_X'));
  assert.equal(pads.snapshot().length, 2, 'no third gamepad');
  assert.deepEqual(pressed(pads.snapshot()[0]), [BUTTONS.BUTTON_X], 'the first controller is still gamepad 0');
  assert.deepEqual(pressed(pads.snapshot()[1]), [BUTTONS.BUTTON_B], 'the second is still gamepad 1');
  // a late removal of an old device id does not take the controller away again
  pads.input({ type: 'device', action: 'disconnected', device: xbox(110, 'aaa') });
  pads.input({ type: 'device', action: 'disconnected', device: { id: 111 } });
  assert.deepEqual(places(pads), ['0:Xbox Wireless Controller', '1:Xbox Wireless Controller']);
});

test('controllers that went away get their own places back, whatever order they return in', () => {
  const pads = new Pads(() => 0);
  pads.input(key(xbox(110, 'aaa'), 'BUTTON_A'));
  pads.input(key(xbox(111, 'bbb'), 'BUTTON_A'));
  pads.input({ type: 'device', action: 'disconnected', device: xbox(110, 'aaa') });
  pads.input({ type: 'device', action: 'disconnected', device: { id: 111 } }); // (Android may send the id alone)
  assert.deepEqual(places(pads), [null, null]);
  pads.input(key(xbox(131, 'bbb'), 'BUTTON_B'));
  assert.deepEqual(pressed(pads.snapshot()[1]), [BUTTONS.BUTTON_B], 'the second controller, back first, at its own place');
  pads.input(key(xbox(130, 'aaa'), 'BUTTON_A'));
  assert.deepEqual(pressed(pads.snapshot()[0]), [BUTTONS.BUTTON_A]);
  assert.equal(pads.snapshot().length, 2);
});

test('back in front, the app lists its devices: a controller no longer there is let go (its removal was lost)', () => {
  const pads = new Pads(() => 0);
  pads.input({ type: 'device', action: 'connected', device: REMOTE });
  pads.input(key(xbox(110, 'aaa'), 'BUTTON_A'));
  pads.input(key(xbox(111, 'bbb'), 'BUTTON_A'));
  pads.input({ type: 'lifecycle', action: 'resume', devices: [7, 111, 5, 6] });
  assert.deepEqual(places(pads), ['0:TV remote', null, '2:Xbox Wireless Controller'], 'the remote stays; the first controller is gone');
  pads.input(key(xbox(140, 'aaa'), 'BUTTON_A'));
  assert.deepEqual(places(pads), ['0:TV remote', '1:Xbox Wireless Controller', '2:Xbox Wireless Controller'], 'and gets its place back');
});
