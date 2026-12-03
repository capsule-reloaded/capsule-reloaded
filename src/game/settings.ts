// The original's settings structure (spec: app, section 8): 6264 bytes, the content of Settings.dat once
// unscrambled. The remake keeps the same bytes, so a Settings.dat of the Windows game can be loaded as it is
// (best scores, best times, keys) and saved back.
//
// Three additions, in 13 of the 16 bytes at 0x17f0 that the original sets to 0 and never reads nor checks (so the
// Windows game reads such a file as it reads its own, and saves those bytes back unchanged): for the correction
// `musicVolume` (src/game/fixes.ts) the volume of the music (a file without it reads as "the music follows the
// sound volume", which is the original's one volume); for `boomBudsControls` a mark that the keys were given
// Boom Buds' defaults once; for `sameDrawOption` the SAME DRAW choice of the two-player setup (0x17fc).

export const SETTINGS_SIZE = 0x1878;
export const SETTINGS_KEY = 'Settings.dat';

const TABLE = Uint8Array.from(
  (
    'aefa3b13e1529257850ef5ce0d50bc7b84f711d2f17aa89c88eb929801729ddd' +
    '4dca16ac7a32e89c69bde1e7507a1cb60d6e51344d45a15095468ce317589bb9' +
    '78421298f55a145bf1d6903772ff7bb00c5e0a6fc3c2ffddef20d2570b32a349' +
    '126054885fc8b7c79b01ab5eabd716e23b398cb9d80330a0aed5fa564d49f964'
  )
    .match(/../g)!
    .map((h) => parseInt(h, 16)),
);

/**
 * CDieselDataScrambler::Scramble (spec: engine-app 13): XOR with a table indexed by the
 * characters of the key followed by the key reversed. Applying it twice gives the data back. In place.
 */
export function scramble(key: string, data: Uint8Array): Uint8Array {
  if (key.length < 3 || data.length === 0) return data;
  const k2 = key.length < 63 ? key + key.split('').reverse().join('') : key;
  const n = k2.length;
  let c = 0;
  for (let i = 0; i < data.length; i++) {
    const ch = (c & 0x7f) < n ? k2.charCodeAt(c & 0x7f) : 0;
    data[i] ^= TABLE[ch & 0x7f];
    c = (c + 1) & 0xff;
    if (c >= n) c = 0;
  }
  return data;
}

/** Offsets inside the structure. */
export const S = {
  volume: 0x0000,
  showFps: 0x0008,
  startLevel: 0x000c,
  p1Level: 0x000d,
  p2Level: 0x000e,
  mode: 0x0010,
  players: 0x0014,
  roundsToWin: 0x0015,
  unused16: 0x0016,
  scoreName: 0x0018,
  score: 0x0114,
  scoreLevel: 0x013c,
  timeName: 0x0146,
  time: 0x14d0,
  /**
   * `musicVolume`: the volume of the two music tracks, 0..10000 as `volume`. 0x17f0..0x17ff are four int32 that
   * the original's defaults set to 0 and nothing reads; this one and the next hold the music volume.
   */
  musicVolume: 0x17f0,
  /** `musicVolume`: 1 when `musicVolume` holds a value (0 in every file of the Windows game) */
  musicVolumeSet: 0x17f4,
  /**
   * `boomBudsControls`: 2 once the keys were looked at for Boom Buds' defaults (0 in every file of the Windows
   * game; 1 from a build of 25 November 2026 that gave . and , the other way round, EARLY_BOOM_BUDS_KEYS)
   */
  boomBudsKeys: 0x17f8,
  /**
   * `sameDrawOption`: 1 when SAME DRAW is on for the two-player game (0 in every file of the Windows game, which
   * never reads it). The last of the four int32 at 0x17f0, read as one byte.
   */
  sameDraw: 0x17fc,
  key: 0x1800,
} as const;

/** The original's default keys (SetDefaultSettings), DirectInput scan codes by action (left, right, drop, rotate 1, rotate 2), then key set (0, 1). */
export const ORIGINAL_KEYS: readonly (readonly [number, number])[] = [
  [0xcb, 0x2d], // ARROW LEFT, X
  [0xcd, 0x2f], // ARROW RIGHT, V
  [0xd0, 0x2e], // ARROW DOWN, C
  [0x9d, 0x10], // R CONTROL, Q: turn anticlockwise
  [0x39, 0x11], // SPACE, W: turn clockwise
];

/**
 * `boomBudsControls`: Boom Buds' default keys, in the same order. Key set 0 plays a game alone and the right field
 * of two (Boom Buds' "Keyboard right": the arrows, its two action keys , and .): , turns anticlockwise and .
 * clockwise, the left key of the two to the left (Erwin, 25 November 2026). Key set 1 plays the left field
 * ("Keyboard left": S F D, bomb A, special Q): A, the bomb's key, turns anticlockwise and Q clockwise.
 */
export const BOOM_BUDS_KEYS: readonly (readonly [number, number])[] = [
  [0xcb, 0x1f], // ARROW LEFT, S
  [0xcd, 0x21], // ARROW RIGHT, F
  [0xd0, 0x20], // ARROW DOWN, D
  [0x33, 0x1e], // ,, A: turn anticlockwise
  [0x34, 0x10], // ., Q: turn clockwise
];

/** What the build of 25 November 2026 (mark 1) gave: . anticlockwise and , clockwise. */
const EARLY_BOOM_BUDS_KEYS: readonly (readonly [number, number])[] = [
  [0xcb, 0x1f],
  [0xcd, 0x21],
  [0xd0, 0x20],
  [0x34, 0x1e],
  [0x33, 0x10],
];

export const NAME_SIZE = 25;

export class Settings {
  /** the structure, unscrambled */
  readonly bytes = new Uint8Array(SETTINGS_SIZE);
  private readonly view = new DataView(this.bytes.buffer);

  constructor() {
    this.setDefaults();
  }

  // ---------------------------------------------------------------------------------------- raw access

  u8(off: number): number {
    return this.bytes[off];
  }

  setU8(off: number, v: number): void {
    this.bytes[off] = v & 0xff;
  }

  i32(off: number): number {
    return this.view.getInt32(off, true);
  }

  setI32(off: number, v: number): void {
    this.view.setInt32(off, v | 0, true);
  }

  u32(off: number): number {
    return this.view.getUint32(off, true);
  }

  setU32(off: number, v: number): void {
    this.view.setUint32(off, v >>> 0, true);
  }

  /** A NUL-terminated string of 1-byte characters (Latin-1), at most `max` bytes. */
  str(off: number, max: number): string {
    let s = '';
    for (let i = 0; i < max; i++) {
      const c = this.bytes[off + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  /** Writes the low byte of each character and a terminating 0 where there is room (bytes after it are kept). */
  setStr(off: number, max: number, s: string): void {
    const n = Math.min(s.length, max);
    for (let i = 0; i < n; i++) this.bytes[off + i] = s.charCodeAt(i) & 0xff;
    if (n < max) this.bytes[off + n] = 0;
  }

  // ------------------------------------------------------------------------------------------- fields

  get volume(): number {
    return this.i32(S.volume);
  }
  set volume(v: number) {
    this.setI32(S.volume, v);
  }
  get showFps(): number {
    return this.i32(S.showFps);
  }
  set showFps(v: number) {
    this.setI32(S.showFps, v);
  }
  get startLevel(): number {
    return this.u8(S.startLevel);
  }
  set startLevel(v: number) {
    this.setU8(S.startLevel, v);
  }
  get p1Level(): number {
    return this.u8(S.p1Level);
  }
  set p1Level(v: number) {
    this.setU8(S.p1Level, v);
  }
  get p2Level(): number {
    return this.u8(S.p2Level);
  }
  set p2Level(v: number) {
    this.setU8(S.p2Level, v);
  }
  /** 0 = NORMAL, 1 = TIME CHALLENGE */
  get mode(): number {
    return this.i32(S.mode);
  }
  set mode(v: number) {
    this.setI32(S.mode, v);
  }
  get players(): number {
    return this.u8(S.players);
  }
  set players(v: number) {
    this.setU8(S.players, v);
  }
  get roundsToWin(): number {
    return this.u8(S.roundsToWin);
  }
  set roundsToWin(v: number) {
    this.setU8(S.roundsToWin, v);
  }

  /** `sameDrawOption`: SAME DRAW of the two-player setup (both fields get the same bugs and capsules) */
  get sameDraw(): boolean {
    return this.u8(S.sameDraw) === 1;
  }
  set sameDraw(on: boolean) {
    this.setU8(S.sameDraw, on ? 1 : 0);
  }

  /** `musicVolume`: whether the structure holds a music volume of its own (a later Capsule Reloaded's file). */
  get hasMusicVolume(): boolean {
    const v = this.i32(S.musicVolume);
    return this.i32(S.musicVolumeSet) === 1 && v >= 0 && v <= 10000;
  }

  /**
   * `musicVolume`: the volume of the two music tracks, 0..10000 as `volume` (0: no music). A structure without
   * one (a Settings.dat of the Windows game, of an earlier Capsule Reloaded, a first run) gives the sound
   * volume: the music follows the one volume, as in the original.
   */
  get musicVolume(): number {
    return this.hasMusicVolume ? this.i32(S.musicVolume) : this.volume;
  }
  set musicVolume(v: number) {
    this.setI32(S.musicVolume, v);
    this.setI32(S.musicVolumeSet, 1);
  }

  /** DirectInput scan code of an action (0 left, 1 right, 2 drop, 3 rotate 1, 4 rotate 2) of a key set (0, 1). */
  key(action: number, player: number): number {
    return this.i32(S.key + action * 8 + player * 4);
  }

  setKey(action: number, player: number, code: number): void {
    this.setI32(S.key + action * 8 + player * 4, code);
  }

  scoreNameOffset(rank: number): number {
    return S.scoreName + rank * NAME_SIZE;
  }

  scoreOffset(rank: number): number {
    return S.score + rank * 4;
  }

  scoreLevelOffset(rank: number): number {
    return S.scoreLevel + rank;
  }

  /** `level` 1..20, `rank` 0..9 */
  timeNameOffset(level: number, rank: number): number {
    return S.timeName + ((level - 1) * 10 + rank) * NAME_SIZE;
  }

  timeOffset(level: number, rank: number): number {
    return S.time + ((level - 1) * 10 + rank) * 4;
  }

  // ------------------------------------------------------------------------------- defaults, load, save

  /** SetDefaultSettings. Bytes the original leaves unwritten are 0 here. */
  setDefaults(): void {
    this.bytes.fill(0);
    this.volume = 5000;
    this.showFps = 0;
    this.startLevel = 1;
    this.p1Level = 1;
    this.p2Level = 1;
    this.mode = 0;
    this.players = 1;
    this.roundsToWin = 3;
    for (let r = 0; r < 10; r++) {
      this.setStr(this.scoreNameOffset(r), NAME_SIZE, 'CAPMAN');
      this.setU32(this.scoreOffset(r), 1000 - 100 * r);
      this.setU8(this.scoreLevelOffset(r), 1);
    }
    for (let l = 1; l <= 20; l++) {
      for (let r = 0; r < 10; r++) {
        this.setStr(this.timeNameOffset(l, r), NAME_SIZE, 'CAPMAN');
        this.setU32(this.timeOffset(l, r), 3600000);
      }
    }
    for (let a = 0; a < 5; a++) for (let p = 0; p < 2; p++) this.setKey(a, p, ORIGINAL_KEYS[a][p]);
  }

  /**
   * `boomBudsControls`: Boom Buds' default keys for a player who never set any: done once (marked in the
   * structure), when all ten keys are still the defaults they had (the original's: a first run, or a Settings.dat
   * of the Windows game or of an earlier Capsule Reloaded; mark 1: the ones of the build of 25 November 2026 that
   * had . and , the other way round). Keys a player has set stay.
   */
  boomBudsKeys(): void {
    const mark = this.i32(S.boomBudsKeys);
    if (mark === 2) return;
    const before = mark === 1 ? EARLY_BOOM_BUDS_KEYS : ORIGINAL_KEYS;
    let defaults = true;
    for (let a = 0; a < 5; a++) for (let p = 0; p < 2; p++) if (this.key(a, p) !== before[a][p]) defaults = false;
    if (defaults) for (let a = 0; a < 5; a++) for (let p = 0; p < 2; p++) this.setKey(a, p, BOOM_BUDS_KEYS[a][p]);
    this.setI32(S.boomBudsKeys, 2);
  }

  /**
   * LoadSettings: `file` is the content of Settings.dat (scrambled), or null when there is none.
   * Returns 0 if a file was read, 1 otherwise (the original's `settingsMissing`).
   */
  load(file: Uint8Array | null): number {
    this.setDefaults();
    if (!file) return 1;
    const buf = new Uint8Array(SETTINGS_SIZE);
    buf.set(file.subarray(0, SETTINGS_SIZE));
    scramble(SETTINGS_KEY, buf);
    this.bytes.set(buf);
    if (this.volume > 10000 || this.volume < 0 || this.startLevel > 20 || this.p1Level > 20 || this.p2Level > 20 || this.players > 2 || this.u8(S.unused16) > 1) {
      this.setDefaults();
    }
    for (let i = 0; i < 200; i++) if (this.u32(S.time + i * 4) === 0) this.setU32(S.time + i * 4, 3600000);
    if (this.players !== 1) this.players = 1;
    return 0;
  }

  /** SaveSettings: the content of Settings.dat. */
  save(): Uint8Array {
    return scramble(SETTINGS_KEY, this.bytes.slice());
  }
}
