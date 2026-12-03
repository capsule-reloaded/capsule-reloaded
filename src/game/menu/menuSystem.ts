// CMenuSystem (spec: menus, sections 6 to 10): the menus. One panel (CapsuleMenu) at a time: going to
// another screen builds the panel anew. Besides the panel there is a small "helper" bug (the row marker of the
// best-times and controls screens, the end-of-text marker of a text entry) and a text entry line.

import { OWNERS_NOTE } from '../translations.ts';
import { DIK, VK } from '../../engine/input.ts';
import { CENTER, f32 } from '../../engine/num.ts';
import { BLIT_KEY, type Surface } from '../../engine/surface.ts';
import { curveAttenuation, SH, SND, SW, type CapsuleApp } from '../app.ts';
import { Bug, BUG_ANIM_DIE } from '../play/bug.ts';
import { NAME_SIZE, S } from '../settings.ts';
import { AppState, STATE_MENU } from '../state.ts';
import { CapsuleMenu, MENU_OPEN, MENU_OPENING, menuHeightForItems, menuHeightForLines, menuWidthForChars, MOUSE_LEFT_DOWN, MOUSE_MOVE, type MouseTaker } from './capsuleMenu.ts';
import { keyName, keyNameCorrected } from './keyNames.ts';
import { StringWriter } from './stringWriter.ts';
import { reloadedText, type ReloadedText } from '../play/reloadedTexts.ts';

/**
 * `repoAddress`: the game's repository, as the ABOUT screen shows it: in capitals, as the original writes its web
 * site (GitHub takes the address in any case). The font has lower case letters too, but its g has no tail and reads
 * as a 9 ("9ithub"). 446 pixels wide, on a panel of 504 inside its border.
 */
export const REPO_ADDRESS = 'GITHUB.COM/CAPSULE-RELOADED/CAPSULE-RELOADED';
/** The address REPO_ADDRESS writes, which a click on it opens (`mouseMenus`). */
export const REPO_URL = 'https://github.com/capsule-reloaded/capsule-reloaded';

/** Screen numbers (`CMenuSystem+0x11C`). */
export const SCREEN_MAIN = 1;
export const SCREEN_PLAYERS = 2;
export const SCREEN_MODE = 3;
export const SCREEN_START_LEVEL = 4;
export const SCREEN_PLAYER_LEVELS = 5;
export const SCREEN_ROUNDS = 6;
export const SCREEN_BEST_SCORES = 7;
export const SCREEN_BEST_TIMES = 8;
export const SCREEN_LEVEL_TIMES = 9;
export const SCREEN_NAME_ENTRY = 10;
export const SCREEN_SETTINGS = 11;
export const SCREEN_VOLUME = 12;
export const SCREEN_CONTROLS = 13;
export const SCREEN_LANGUAGES = 15;
export const SCREEN_ABOUT = 16;

/** Language string indices of the hint lines. */
const HINT_SELECT = 0x10;
const HINT_BACK = 0x11;
const HINT_BEST_TIMES = 0x13;
const HINT_CONFIRM = 0x14;
const HINT_ADJUST = 0x17;
/** "NAMELESS": the name of a new row of a score table until one is typed */
export const STR_NAMELESS = 0x2c;

/** The dark grey of the panels. */
const PANEL_FILL = 0x101010;

/** The helper bug's x on the controls screen says what the screen is doing: beside the rows, or waiting for a key. */
const HELPER_BROWSE_X = 103.0;
const HELPER_CAPTURE_X = 600.0;

/** The Enter key of the number pad: it sends the same key-down message as Enter. */
const DIK_NUMPADENTER = 0x9c;

/** `settingsPageItems`: the `user` codes of the items it adds to SETTINGS (the original's items have 0). */
const ITEM_FULL_SCREEN = 1;
const ITEM_PURE_2008 = 2;
/** `settingsPageItems`: the right end of a switch's value (ON, OFF) from the panel's right edge. */
const VALUE_RIGHT = 56;
/** `settingsPageItems`: the room between the original's items and the switches, with the line in its middle. */
const SWITCH_GAP = 20;
/** `backToTodayItem`: the `user` code of BACK TO TODAY in the main menu. */
const ITEM_BACK_TO_TODAY = 3;

/** Settings offsets of the ten key bindings in the order of the rows of the controls screen. */
const KEY_ROWS = [0x1800, 0x1808, 0x1810, 0x1818, 0x1820, 0x1804, 0x180c, 0x1814, 0x181c, 0x1824];

/**
 * A NUL-terminated string of 1-byte characters as the original widens it: each byte sign-extended to
 * 16 bits. In the original nothing limits the length: a name that fills its 25 bytes without a terminator runs
 * on into the next field. `max` (the correction `nameLimit`) stops it after that many bytes.
 */
export function widen(bytes: Uint8Array, offset: number, max = bytes.length): string {
  let s = '';
  for (let i = offset; i < bytes.length && i - offset < max; i++) {
    const c = bytes[i];
    if (c === 0) break;
    s += String.fromCharCode(c >= 0x80 ? 0xff00 | c : c);
  }
  return s;
}

/**
 * The original's wide-to-narrow copy: the low byte of every character and the terminating 0, with
 * no regard for the size of the field it writes to (a 25-character name runs one byte into the next row).
 */
export function narrow(str: string, into: Uint8Array, offset: number): void {
  for (let i = 0; i < str.length; i++) {
    if (offset + i < into.length) into[offset + i] = str.charCodeAt(i) & 0xff;
  }
  if (offset + str.length < into.length) into[offset + str.length] = 0;
}

/** `%.2d`: at least two digits. */
function two(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

export class MenuSystem extends AppState implements MouseTaker {
  /** the panel */
  readonly menu = new CapsuleMenu();
  /** the small helper bug, if there is one */
  helper: Bug | null = null;
  /** current screen number */
  screen = 1;
  /** screen that Esc goes back to (0 on the main menu: Esc does nothing) */
  prev = 0;
  logoX = 0;
  logoY = 0;
  /** per screen: selected level (best times), selected binding (controls), rank (name entry) */
  sub = 0;
  /** screen y of the panel's centre */
  menuCy = 0;
  /** direction of the dying helper bug, radians (float32) */
  helperAngle = 0;
  /** 1 while a text entry is shown */
  inputActive = 0;
  /** position of the text entry on the panel */
  inputX = 0;
  inputY = 0;
  readonly writer = new StringWriter();
  /** 0..1 s sawtooth (float32): the "???" of a key capture shows during its first half */
  blink = 0;
  /** score (NORMAL) or time in milliseconds (TIME CHALLENGE) handed back by the game */
  pendingScore = 0;
  /** level handed back by the game */
  pendingLevel = 0;
  /** `levelLatched`: Enter on a level screen has started the game; the menu does nothing more */
  starting = false;
  /** `languageOnce`: the language list on screen is the one of the very first start */
  firstRunList = false;
  /** `keyCapture`: per scan code, 1 while the key has not been seen up since the capture began */
  private readonly captureHeld = new Uint8Array(256);
  /** `volumePreview`: the slider position all sounds were last set to (-1: none yet) */
  private previewed = -1;
  /** `musicVolume`: the positions of the two sliders (effects, music) the sounds were last set to (-1: none yet) */
  private readonly previewedTwo = [-1, -1];
  /** `settingsPageItems`: on SETTINGS, the index of the item FULL SCREEN and of EXACTLY AS IN 2008 (-1: not shown) */
  private fullItem = -1;
  private pureItem = -1;
  /** `settingsPageItems`: the page's full screen as the value of FULL SCREEN shows it */
  private fullShown = false;
  /** `settingsPageItems`: the two lines that explain EXACTLY AS IN 2008 are on the panel */
  private explained = false;
  /**
   * `settingsPageItems`: Enter switched an item and has not been seen up since: a held key or gamepad button (which
   * sends Enter again every tenth of a second) switches once
   */
  private switchHeld = false;

  /** Init: takes the result the game left, if any, and opens the first screen. */
  override init(app: CapsuleApp): number {
    super.init(app);
    this.id = STATE_MENU;
    this.menuCy = SH >> 1;
    this.inputActive = 0;
    this.logoX = (SW >> 1) - (app.logo.width >>> 1);
    this.logoY = Math.trunc(SH / 10);
    this.helper = null;
    this.pendingScore = app.pendingScore >>> 0;
    this.pendingLevel = app.pendingLevel & 0xff;
    app.pendingScore = 0;
    app.pendingLevel = 0;
    if (app.cheatsOn !== 0) {
      // no place in the tables for a game played with cheats
      this.pendingLevel = 0;
      this.pendingScore = 0;
    }
    this.sub = 99;
    this.writer.blinks = app.fixes.cursorBlinks;
    const level = this.pendingLevel;
    if (level === 0 || this.pendingScore === 0) {
      if (app.fixes.browserLanguage && app.skipLanguageList) {
        // `browserLanguage`: a first run in a language the page found (or chosen before): no language list
        return this.enterScreen(SCREEN_MAIN);
      }
      if (app.fixes.languageOnce) {
        // The original asks "was there no Settings.dat when the game started?" every time the menu is
        // created, and the answer does not change while the game runs: in a first run the list comes back
        // after every game. Here the list is shown the first time only.
        if (app.settingsMissing !== 0 && !app.languageListShown) {
          app.languageListShown = true;
          this.firstRunList = true;
          return this.enterScreen(SCREEN_LANGUAGES);
        }
        return this.enterScreen(SCREEN_MAIN);
      } else {
        // a first run (no Settings.dat) starts with the language list
        return this.enterScreen(app.settingsMissing === 0 ? SCREEN_MAIN : SCREEN_LANGUAGES);
      }
    }
    const st = this.settings;
    const nameless = app.language.get(STR_NAMELESS);
    if (st.mode === 0) {
      // NORMAL: best scores, the higher the better
      for (let i = 0; i < 10; i++) {
        if (st.u32(st.scoreOffset(i)) < this.pendingScore) {
          this.sub = i;
          break;
        }
      }
      if (this.sub < 10) {
        for (let k = 8; k >= this.sub; k--) {
          st.bytes.copyWithin(st.scoreNameOffset(k + 1), st.scoreNameOffset(k), st.scoreNameOffset(k) + NAME_SIZE);
          st.setU32(st.scoreOffset(k + 1), st.u32(st.scoreOffset(k)));
          st.setU8(st.scoreLevelOffset(k + 1), st.u8(st.scoreLevelOffset(k)));
        }
        st.setU32(st.scoreOffset(this.sub), this.pendingScore);
        st.setU8(st.scoreLevelOffset(this.sub), level);
        narrow(nameless, st.bytes, st.scoreNameOffset(this.sub));
        return this.enterScreen(SCREEN_NAME_ENTRY);
      }
    } else {
      // TIME CHALLENGE: best times of the level, the lower the better
      for (let i = 0; i < 10; i++) {
        if (this.pendingScore < st.u32(st.timeOffset(level, i))) {
          this.sub = i;
          break;
        }
      }
      if (this.sub < 10) {
        for (let k = 8; k >= this.sub; k--) {
          st.bytes.copyWithin(st.timeNameOffset(level, k + 1), st.timeNameOffset(level, k), st.timeNameOffset(level, k) + NAME_SIZE);
          st.setU32(st.timeOffset(level, k + 1), st.u32(st.timeOffset(level, k)));
        }
        st.setU32(st.timeOffset(level, this.sub), this.pendingScore);
        narrow(nameless, st.bytes, st.timeNameOffset(level, this.sub));
        return this.enterScreen(SCREEN_NAME_ENTRY);
      }
    }
    return this.enterScreen(SCREEN_MAIN);
  }

  /** Shutdown */
  override shutdown(): void {
    this.app.sound[SND.BLOP].setFrequency(22050, 0);
    this.helper = null;
    this.menu.destroy();
    this.writer.reset();
  }

  /** slot 5: the menus always take the joystick as Up / Down / Enter / Esc. */
  acceptsJoyNav(): number {
    return 1;
  }

  /** OnRestore: the pictures were reloaded; build the current screen again. */
  override onRestore(): number {
    return this.enterScreen(this.screen);
  }

  private get lineH(): number {
    return this.font.lineSpacing + this.font.cellH;
  }

  // ========================================================================================== per frame

  /** Update: 0 = start the game, 1 = go on, 2 = quit. */
  update(dt: number): number {
    const app = this.app;
    const menu = this.menu;
    const helper = this.helper;
    if (app.fixes.levelLatched && this.starting) {
      // `levelLatched`: the game is being started. The screen fades out for a third of a second with the menu
      // still the running state, and the original goes on as on any frame: its panel stays "closed by Enter",
      // so OnAccept runs again every frame and stores the sliders again, which still follow Left and Right
      // (with the blop sound, unseen: the panel is closed); Up / Down swap the two-player sliders; Esc turns
      // the closing into a cancel and builds the previous screen under the fade (the game starts all the
      // same). Here nothing is read or changed any more; the answer stays 0, as the application expects.
      return 0;
    }
    if (helper) {
      helper.update(dt);
      if (helper.anim === BUG_ANIM_DIE) {
        // a helper that was sent away spirals off, faster and faster
        this.helperAngle = f32(dt * 100.0 + this.helperAngle);
        if (this.helperAngle > 31.0) this.helperAngle = f32(this.helperAngle - 32.0);
        let speed = f32(Math.sqrt(f32(helper.vx * helper.vx + helper.vy * helper.vy)));
        speed = f32(dt * 500.0 + speed);
        helper.setVelocityPolar(this.helperAngle, speed);
      } else {
        helper.vx = 0;
        helper.vy = 0;
      }
      // its particles were emitted inside helper.update when the animation ended
      if (helper.anim === BUG_ANIM_DIE && helper.finished !== 0) this.helper = null;
    }

    this.blink = f32(this.blink + dt);
    if (1.0 < this.blink) this.blink = f32(this.blink - 1.0);
    if (this.inputActive !== 0) this.writer.update(dt);
    const r = menu.update(dt);

    if (this.screen === SCREEN_VOLUME) {
      if (app.fixes.musicVolume) this.previewVolumes();
      else if (app.fixes.volumePreview) {
        // every sound follows the slider, the music that is playing too: what is heard is what Enter will set
        const pos = menu.getSliderValue(menu.getActiveSliderIndex());
        if (pos !== this.previewed) {
          app.applyVolume(pos * 100);
          this.previewed = pos;
        }
      } else {
        // the slider is heard at once, but only in the two sounds the menu itself makes
        let v: number;
        if (app.fixes.volumeCurve) v = curveAttenuation(menu.getSliderValue(menu.getActiveSliderIndex()) * 100);
        else {
          v = (menu.getSliderValue(menu.getActiveSliderIndex()) - 80) * 100;
          if (v > 0) v = 0;
        }
        app.sound[SND.BLOP].setVolume(v, 0);
        app.sound[SND.MENU_SEL].setVolume(v, 0);
      }
    }

    if (this.screen === SCREEN_SETTINGS && (this.fullItem >= 0 || this.pureItem >= 0)) this.updateSwitches();

    if (this.screen === SCREEN_CONTROLS && this.helper && this.helper.x > 200.0) {
      // waiting for the key of the selected row: "???" in the first half of every second, a blank in the other
      if (0.5 < this.blink) menu.drawLineTop('', 400, this.sub + 3, 1);
      else menu.drawLineTop('???', 400, this.sub + 3, 1);
      if (app.fixes.keyCapture) {
        // waiting for a key to be pressed: one that was already down when the capture began does not count
        // until it has been let go, the first key found is taken alone, and neither Enter key can be bound
        // (both cancel the capture)
        for (let code = 0; code < 256; code++) {
          if (app.keyboard.isKeyDown(code) === 0) {
            this.captureHeld[code] = 0;
            continue;
          }
          if (this.captureHeld[code] !== 0 || code === DIK.RETURN || code === DIK.ESCAPE || code === DIK_NUMPADENTER) continue;
          this.settings.setI32(KEY_ROWS[this.sub], code);
          this.helper.x = HELPER_BROWSE_X;
          this.drawKeyNames();
          break;
        }
      } else {
        // waiting for the key of the selected row: every key that is down is taken, the highest code last
        for (let code = 0; code < 256; code++) {
          if (code === DIK.RETURN || code === DIK.ESCAPE) continue;
          if (app.keyboard.isKeyDown(code)) {
            this.settings.setI32(KEY_ROWS[this.sub], code);
            this.helper.x = HELPER_BROWSE_X;
            this.drawKeyNames();
          }
        }
      }
    }

    if (r === 1) return this.onAccept();
    if (r === 2) this.onCancel();
    return 1;
  }

  /**
   * `musicVolume`: what the two sliders of the SOUND VOLUME screen let the player hear before Enter. With
   * `volumePreview` each slider is heard in its own sounds: the first in every effect, the second in the two
   * music tracks; the second also starts the menu music when it is moved while that is silent (the music
   * otherwise starts at a random moment, about once a minute, and plays 25 seconds). Without `volumePreview`, as
   * in the original: the first slider is heard in the two sounds the menu makes, the music keeps its volume
   * until Enter.
   */
  private previewVolumes(): void {
    const app = this.app;
    const effects = this.menu.getSliderValue(0);
    const music = this.menu.getSliderValue(1);
    const seen = this.previewedTwo;
    if (app.fixes.volumePreview) {
      if (effects !== seen[0]) app.setEffectsVolume(effects * 100);
      if (music !== seen[1]) {
        app.setMusicVolume(music * 100);
        const m = app.sound[SND.MENU_MUSIC];
        if (seen[1] !== -1 && music !== 0 && m.isPlaying(0) === 0) m.play(0, 0, 0);
      }
    } else {
      const v = app.attenuation(effects * 100);
      app.sound[SND.BLOP].setVolume(v, 0);
      app.sound[SND.MENU_SEL].setVolume(v, 0);
    }
    seen[0] = effects;
    seen[1] = music;
  }

  /** Draw: the whole menu frame. */
  draw(target: Surface): void {
    const app = this.app;
    target.blit(0, 0, app.background, null, 0);
    target.blit(this.logoX, this.logoY, app.logo, null, BLIT_KEY);
    this.menu.draw(target, SW >> 1, this.menuCy);
    if (this.helper) this.helper.draw(target, BLIT_KEY);
    if (this.inputActive === 1) this.drawInput();
  }

  /**
   * DrawInput: the text entry, onto the panel's own picture (so it shows with the next frame's
   * copy of the panel), and the helper bug behind the end of the text.
   */
  private drawInput(): void {
    const menu = this.menu;
    const w = this.font.textWidth(this.writer.text);
    menu.surf.fill(PANEL_FILL, { left: this.inputX, top: this.inputY, right: this.inputX + 20 + w, bottom: this.inputY + this.lineH });
    this.writer.draw(menu.surf, this.font, this.inputX, this.inputY);
    if (this.helper) {
      this.helper.x = f32((SW >> 1) - (menu.w >> 1) + w + 10 + this.inputX);
      this.helper.y = f32(this.menuCy - (menu.h >> 1) - 5 + this.inputY);
    }
  }

  /** BeginInput: a text entry at (x, y) of the panel, with a new helper bug. */
  private beginInput(x: number, y: number): void {
    this.inputY = y;
    this.inputActive = 1;
    this.inputX = x;
    this.newHelper();
  }

  /** A new small helper bug of a random colour (two random numbers), in place of the old one. */
  private newHelper(): Bug {
    const helper = new Bug();
    helper.initBug(this.app, this.app.randomBugColour() | 1, null, 0);
    this.helper = helper;
    return helper;
  }

  // =============================================================================================== keys

  /** OnChar: typed characters go to the text entry; a carriage return never does. */
  override onChar(ch: number): void {
    if (this.inputActive === 0 || ch === 0x0d) return;
    this.writer.onChar(ch);
  }

  /** OnKeyDown */
  override onKeyDown(vk: number): void {
    if (this.inputActive === 1) this.writer.onKey(vk);
    this.handleKey(vk);
  }

  /** HandleKey: what a screen does with a key before, or instead of, its panel. */
  private handleKey(vk: number): void {
    const menu = this.menu;
    const st = this.settings;
    // `levelLatched`: no key does anything once the game is being started
    if (this.app.fixes.levelLatched && this.starting) return;
    if (vk === VK.ESCAPE && this.prev === 0) return;

    switch (this.screen) {
      case SCREEN_SETTINGS:
        // `settingsPageItems`: Enter on FULL SCREEN or EXACTLY AS IN 2008 switches it, and the panel stays open
        if (vk === VK.RETURN && this.switchSelected() !== 0) {
          this.flipSwitch();
          return;
        }
        break;
      case SCREEN_PLAYER_LEVELS:
      case SCREEN_VOLUME:
        // Up or Down: the other slider becomes the active one (where there is another one)
        if (vk === VK.UP || vk === VK.DOWN) {
          if (menu.sliders.length === 3) {
            // `sameDrawOption`: three rows on the two-player screen, Down to the next one and Up to the one before
            const n = menu.getActiveSliderIndex();
            menu.setActiveSlider((n + (vk === VK.DOWN ? 1 : 2)) % 3);
            return;
          }
          if (menu.getActiveSliderIndex() === 0) menu.setActiveSlider(1);
          else menu.setActiveSlider(0);
          return;
        }
        break;
      case SCREEN_BEST_TIMES: {
        const helper = this.helper;
        if (helper) {
          if (vk === VK.UP) {
            this.sub -= 1;
            if (this.sub < 0) this.sub = 19;
          } else if (vk === VK.DOWN) {
            this.sub += 1;
            if (this.sub > 19) this.sub = 0;
          }
          this.placeRowHelper(helper);
        }
        break;
      }
      case SCREEN_CONTROLS: {
        const helper = this.helper;
        if (helper) {
          if (vk === VK.RETURN) {
            // Enter starts waiting for a key, or stops waiting; it never closes this screen
            if (HELPER_CAPTURE_X > helper.x) {
              helper.x = HELPER_CAPTURE_X;
              this.blink = 0.0;
              // `keyCapture`: every key counts as held until a frame has seen it up
              if (this.app.fixes.keyCapture) this.captureHeld.fill(1);
            } else if (this.app.fixes.keyCapture) {
              // the original leaves the "???" (or the blank of its second half second) on the row
              helper.x = HELPER_BROWSE_X;
              this.drawKeyNames();
            } else helper.x = HELPER_BROWSE_X;
            return;
          }
          if (this.app.fixes.keyCapture && vk === VK.ESCAPE && helper.x > 200.0) {
            // Esc leaves the screen as in the original, but the capture ends here (the original goes on
            // taking keys while the panel closes)
            helper.x = HELPER_BROWSE_X;
            this.drawKeyNames();
          }
          if (helper.x < 200.0) {
            if (vk === VK.UP) {
              this.sub -= 1;
              if (this.sub < 0) this.sub = 9;
            } else if (vk === VK.DOWN) {
              this.sub += 1;
              if (this.sub > 9) this.sub = 0;
            }
          }
          this.placeRowHelper(helper);
        }
        break;
      }
      default:
        break;
    }
    menu.onKey(vk);
  }

  /** The helper bug beside table row `sub` (the tables start on the fourth text line of their panel). */
  private placeRowHelper(helper: Bug): void {
    helper.y = f32(this.lineH * 4 + 12 - (this.menu.h >> 1) + this.menuCy);
    helper.y = f32(f32((this.lineH + 2) * this.sub) + helper.y);
  }

  // ============================================================================== the mouse (mouseMenus)

  /** `mouseMenus`: the menus take the mouse, until Enter on a level screen starts the game (`levelLatched`). */
  wantsMouse(): boolean {
    return !(this.app.fixes.levelLatched && this.starting);
  }

  /** `mouseMenus`: the web address written at (x, y) of the open panel, or null. */
  linkAt(x: number, y: number): string | null {
    return this.wantsMouse() && this.menu.state === MENU_OPEN ? this.menu.linkAt(x, y) : null;
  }

  /** `mouseMenus`: (x, y) is on the panel. */
  mouseOver(x: number, y: number): boolean {
    return this.wantsMouse() && this.menu.contains(x, y);
  }

  /**
   * `mouseMenus`: a mouse message (CapsuleApp.onMouse). The rows of the best times and of the controls are not
   * items of the panel: the helper bug marks the selected one (`sub`), and pointing at a row selects it as Up and
   * Down do (silently, as they do here; not while the controls screen waits for a key), a click selects it and is
   * Enter (the level's times; waiting for a key, or no longer). Everything else is the panel's (CapsuleMenu.onMouse).
   */
  onMouse(kind: number, x: number, y: number): void {
    if (!this.wantsMouse()) return;
    const helper = this.helper;
    if ((kind === MOUSE_MOVE || kind === MOUSE_LEFT_DOWN) && helper && this.menu.state === MENU_OPEN) {
      const row = this.rowAt(x, y);
      if (row >= 0) {
        if (row !== this.sub && helper.x < 200.0) {
          this.sub = row;
          this.placeRowHelper(helper);
        }
        if (kind === MOUSE_LEFT_DOWN) this.app.onKeyDown(VK.RETURN);
        return;
      }
    }
    this.menu.onMouse(kind, x, y);
  }

  /**
   * `mouseMenus`: the row (0 to 19 of the best times, 0 to 9 of the controls) at (x, y) of the screen, or -1: the
   * text lines of the rows, inside the border. Row k is text line k + 3 of the panel.
   */
  private rowAt(x: number, y: number): number {
    const n = this.screen === SCREEN_BEST_TIMES ? 20 : this.screen === SCREEN_CONTROLS ? 10 : 0;
    const menu = this.menu;
    const step = this.lineH + 2;
    const px = x - menu.screenLeft;
    const py = y - menu.screenTop - (step * 3 + 26);
    if (n === 0 || px < 24 || px >= menu.w - 24 || py < 0) return -1;
    const row = Math.floor(py / step);
    return row < n ? row : -1;
  }

  // ====================================================================================== the menu tree

  /** OnAccept: the panel has closed after Enter. Returns what `update` returns. */
  private onAccept(): number {
    const app = this.app;
    const menu = this.menu;
    const st = this.settings;
    if (this.helper) this.helper.die();
    const i = menu.getSelectedIndex() & 0xff;
    let next: number;
    switch (this.screen) {
      case SCREEN_MAIN:
        if (app.fixes.backToTodayItem && app.host.backToToday && menu.items[i]?.user === ITEM_BACK_TO_TODAY) {
          // `backToTodayItem`: the page loads the new menus; should it stay, the main menu comes back
          app.host.backToToday();
          next = SCREEN_MAIN;
          break;
        }
        if (app.fixes.backToTodayItem && app.host.backToToday && i === menu.last) {
          // `backToTodayItem`: EXIT GAME is one item lower, under BACK TO TODAY
          return 2;
        }
        if (i === 0) next = SCREEN_PLAYERS;
        else if (i === 1) next = SCREEN_BEST_SCORES;
        else if (i === 2) next = SCREEN_SETTINGS;
        else if (i === 3) next = SCREEN_ABOUT;
        else if (i === 4) return 2;
        else return 1;
        break;
      case SCREEN_PLAYERS:
        if (i === 0) {
          st.players = 1;
          next = SCREEN_MODE;
        } else if (i === 1) {
          st.players = 2;
          next = SCREEN_ROUNDS;
        } else return 1;
        break;
      case SCREEN_MODE:
        if (i === 0) st.mode = 0;
        else if (i === 1) st.mode = 1;
        else return 1;
        next = SCREEN_START_LEVEL;
        break;
      case SCREEN_START_LEVEL:
        // the game reads its start level from the settings
        st.startLevel = menu.getSliderValue(0);
        if (app.fixes.levelLatched) this.starting = true;
        return 0;
      case SCREEN_PLAYER_LEVELS:
        st.p1Level = menu.getSliderValue(0);
        st.p2Level = menu.getSliderValue(1);
        // `sameDrawOption`: the switch under them (a byte the original never reads)
        if (app.fixes.sameDrawOption) st.sameDraw = menu.getSliderValue(2) === 1;
        if (app.fixes.levelLatched) this.starting = true;
        return 0;
      case SCREEN_ROUNDS:
        st.roundsToWin = menu.getSliderValue(0);
        next = SCREEN_PLAYER_LEVELS;
        break;
      case SCREEN_BEST_SCORES:
        next = SCREEN_BEST_TIMES;
        break;
      case SCREEN_BEST_TIMES:
        next = SCREEN_LEVEL_TIMES;
        break;
      case SCREEN_NAME_ENTRY:
        this.writer.commitPending();
        if (this.writer.text.length > 0) {
          narrow(this.writer.text, st.bytes, this.nameSlot());
          narrow(this.writer.text, app.lastName, 0);
          app.saveSettings();
        }
        next = this.prev;
        break;
      case SCREEN_SETTINGS:
        if (app.fixes.settingsPageItems && (menu.items[i]?.user ?? 0) !== 0) {
          // `settingsPageItems`: the switches are known by their user codes (their position depends on LANGUAGES).
          // Enter on one switches it and never closes the panel (handleKey); were it closed, the screen comes back.
          next = SCREEN_SETTINGS;
          break;
        }
        // by position, although the third item is optional
        if (i === 0) next = SCREEN_VOLUME;
        else if (i === 1) next = SCREEN_CONTROLS;
        else if (i === 2) next = SCREEN_LANGUAGES;
        else return 1;
        break;
      case SCREEN_VOLUME:
        if (app.fixes.musicVolume) {
          // `musicVolume`: the first slider is the volume of the effects, the second that of the music
          st.volume = menu.getSliderValue(0) * 100;
          st.musicVolume = menu.getSliderValue(1) * 100;
          app.applyVolumes();
        } else {
          st.volume = menu.getSliderValue(0) * 100;
          if (st.volume === 0) app.stopSound();
          else app.applyVolume(st.volume);
        }
        next = this.prev;
        break;
      case SCREEN_LANGUAGES:
        if (app.language.setLanguage(i) !== 1) {
          app.errorText = 'Failed to load language';
          return 2;
        }
        next = SCREEN_MAIN;
        break;
      default:
        next = this.prev;
        break;
    }
    this.enterScreen(next);
    return 1;
  }

  /** OnCancel: the panel has closed after Esc. */
  private onCancel(): void {
    const app = this.app;
    if (this.helper) this.helper.die();
    switch (this.screen) {
      case SCREEN_NAME_ENTRY:
        // the row keeps the placeholder name; nothing is saved here
        narrow(app.language.get(STR_NAMELESS), this.settings.bytes, this.nameSlot());
        this.enterScreen(this.prev);
        break;
      case SCREEN_VOLUME: {
        if (app.fixes.musicVolume) {
          // `musicVolume`: back to the two stored volumes, the sound system off again if both are 0
          app.applyVolumes();
        } else if (app.fixes.volumePreview) {
          // back to the stored volume for every sound
          app.applyVolume(this.settings.volume);
        } else {
          // back to the stored volume for the two sounds the slider let the player hear
          let v: number;
          if (app.fixes.volumeCurve) v = curveAttenuation(this.settings.volume);
          else {
            v = this.settings.volume - 8000;
            if (v > 0) v = 0;
          }
          app.sound[SND.BLOP].setVolume(v, 0);
          app.sound[SND.MENU_SEL].setVolume(v, 0);
        }
        this.enterScreen(this.prev);
        break;
      }
      default:
        this.enterScreen(this.prev);
        break;
    }
  }

  /** Where the name of the new row lives in the settings: the best scores, or the best times of the level played. */
  private nameSlot(): number {
    const st = this.settings;
    return st.mode === 0 ? st.scoreNameOffset(this.sub) : 0x4c + NAME_SIZE * (this.sub + 10 * this.pendingLevel);
  }

  /** EnterScreen: build screen `n`. Returns 1. */
  enterScreen(n: number): number {
    if (n === 0) return 1;
    if (this.app.fixes.languageOnce && n !== SCREEN_LANGUAGES) this.firstRunList = false;
    this.fullItem = -1;
    this.pureItem = -1;
    this.inputActive = 0;
    this.writer.reset();
    this.writer.setText('');
    const app = this.app;
    const menu = this.menu;
    const font = this.font;
    const st = this.settings;
    const lang = app.language;
    const L = (i: number) => lang.get(i);
    const cx = SW >> 1;
    const cy = SH >> 1;
    const w20 = () => menuWidthForChars(font, 20);
    switch (n) {
      case SCREEN_MAIN:
        menu.init(app, cx, cy, w20(), menuHeightForItems(6));
        menu.addItem(L(0x18));
        menu.addItem(L(0x29));
        menu.addItem(L(0x1a));
        menu.addItem(L(0x1b));
        // `backToTodayItem`: BACK TO TODAY above EXIT GAME, where the page offers it (the panel has room for a sixth item)
        if (app.fixes.backToTodayItem && app.host.backToToday) menu.addItem(reloadedText('BACK_TO_TODAY', lang.current), ITEM_BACK_TO_TODAY);
        menu.addItem(L(0x1c));
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 0, 0);
        this.prev = 0;
        break;

      case SCREEN_PLAYERS:
        menu.init(app, cx, cy, w20(), menuHeightForLines(font, 6));
        menu.addItem(L(0x1d));
        menu.addItem(L(0x1e));
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        menu.setSelection(st.players - 1);
        this.prev = SCREEN_MAIN;
        break;

      case SCREEN_MODE:
        menu.init(app, cx, cy, w20(), menuHeightForLines(font, 6));
        menu.addItem(L(0x1f));
        menu.addItem(L(0x20));
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        if (st.mode === 1) menu.setSelection(1);
        this.prev = SCREEN_PLAYERS;
        break;

      case SCREEN_START_LEVEL:
        menu.init(app, cx, cy, w20(), menuHeightForLines(font, 8));
        menu.drawTextAt(L(0x21), CENTER, 50);
        menu.addSlider(1, 20, CENTER, CENTER, 50);
        menu.setActiveSlider(0);
        menu.drawLineBottom(L(HINT_ADJUST), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 2, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        menu.setSliderValue(0, st.startLevel);
        this.prev = SCREEN_MODE;
        break;

      case SCREEN_PLAYER_LEVELS:
        if (app.fixes.sameDrawOption) {
          // `sameDrawOption`: a third row under the two start levels, SAME BUGS AND CAPSULES, a switch drawn and
          // moved as their sliders are (OFF at the left end, ON at the right); Up and Down go through the three
          // rows. The panel is 7 lines taller, for the row and the hints under it.
          menu.init(app, cx, cy, w20(), menuHeightForLines(font, 19));
          menu.drawTextAt(L(0x22), CENTER, 50);
          menu.drawTextAt(L(0x23), CENTER, 130);
          menu.drawTextAt(reloadedText('SAME_DRAW', lang.current), CENTER, 210);
          menu.addSlider(1, 20, CENTER, 80, 50);
          menu.addSlider(1, 20, CENTER, 160, 130);
          menu.addSlider(0, 1, CENTER, 240, 210);
          menu.sliders[2].toggle = [reloadedText('OFF', lang.current), reloadedText('ON', lang.current)];
          menu.setActiveSlider(0);
          menu.drawLineBottom(L(HINT_ADJUST), CENTER, 1, 0);
          menu.drawLineBottom(L(HINT_SELECT), CENTER, 2, 0);
          menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
          menu.setSliderValue(0, st.p1Level);
          menu.setSliderValue(1, st.p2Level);
          menu.setSliderValue(2, st.sameDraw ? 1 : 0);
          this.prev = SCREEN_ROUNDS;
          break;
        }
        menu.init(app, cx, cy, w20(), menuHeightForLines(font, 12));
        menu.drawTextAt(L(0x22), CENTER, 50);
        menu.drawTextAt(L(0x23), CENTER, 130);
        menu.addSlider(1, 20, CENTER, 80, 50);
        menu.addSlider(1, 20, CENTER, 160, 130);
        menu.setActiveSlider(0);
        menu.drawLineBottom(L(HINT_ADJUST), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 2, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        menu.setSliderValue(0, st.p1Level);
        menu.setSliderValue(1, st.p2Level);
        this.prev = SCREEN_ROUNDS;
        break;

      case SCREEN_ROUNDS:
        menu.init(app, cx, cy, w20(), menuHeightForLines(font, 8));
        menu.drawTextAt(L(0x24), CENTER, 50);
        menu.addSlider(1, 5, CENTER, CENTER, 50);
        menu.setActiveSlider(0);
        menu.drawLineBottom(L(HINT_ADJUST), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 2, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        menu.setSliderValue(0, st.roundsToWin);
        this.prev = SCREEN_PLAYERS;
        break;

      case SCREEN_BEST_SCORES:
        this.buildScoreTable(menu, 0);
        this.prev = SCREEN_MAIN;
        break;

      case SCREEN_BEST_TIMES: {
        menu.init(app, cx, this.menuCy, menuWidthForChars(font, 24), menuHeightForLines(font, 26));
        menu.drawLineTop(L(0x25), 125, 2, 0);
        menu.drawLineTop(L(0x28), 400, 2, 0);
        menu.drawLineTop(L(0x27), 55, 2, 0);
        this.sub = 0;
        for (let i = 0; i < 20; i++) {
          const row = i + 3;
          menu.drawLineTop(`${i + 1}:`, 55, row, 0);
          menu.drawLineTop(this.tableName(st.timeNameOffset(i + 1, 0)), 125, row, 0);
          menu.drawLineTop(this.timeString(st.u32(st.timeOffset(i + 1, 0))), 400, row, 0);
        }
        const helper = this.newHelper();
        helper.y = f32(this.lineH * 4 + 12 - (menu.h >> 1) + this.menuCy);
        helper.x = HELPER_BROWSE_X;
        menu.drawLineTop(L(0x2a), CENTER, 0, 0);
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        this.prev = SCREEN_BEST_SCORES;
        break;
      }

      case SCREEN_LEVEL_TIMES:
        this.buildScoreTable(menu, this.sub + 1);
        this.prev = SCREEN_BEST_TIMES;
        break;

      case SCREEN_NAME_ENTRY: {
        // A name of 25 characters fills its 25 bytes and its terminating 0 lands on the first letter of the
        // name of the next row. `nameLimit`: 24 characters.
        if (app.fixes.nameLimit) this.writer.init(0, NAME_SIZE - 1);
        else this.writer.init(0, 25);
        this.beginInput(55, (this.lineH + 2) * this.sub + 89);
        // the entry starts with the name typed last time
        this.writer.setText(widen(app.lastName, 0));
        const scoreMode = st.mode === 0;
        menu.init(app, cx, this.menuCy, 580, menuHeightForLines(font, 16));
        menu.drawLineTop(L(0x25), 55, 3, 0);
        menu.drawLineTop(L(scoreMode ? 0x26 : 0x28), 380, 3, 0);
        menu.drawLineTop(L(0x27), 480, 3, 0);
        for (let i = 0; i < 10; i++) {
          const row = i + 4;
          menu.drawLineTop(`${i + 1}:`, 25, row, 0);
          if (scoreMode) {
            if (st.u32(st.scoreOffset(i)) !== 0) {
              if (i !== this.sub) menu.drawLineTop(this.tableName(st.scoreNameOffset(i)), 55, row, 0);
              menu.drawLineTop(String(st.i32(st.scoreOffset(i))), 380, row, 0);
              menu.drawLineTop(String(st.u8(st.scoreLevelOffset(i))), 480, row, 0);
            }
          } else {
            const level = this.pendingLevel;
            if (i !== this.sub) menu.drawLineTop(this.tableName(st.timeNameOffset(level, i)), 55, row, 0);
            menu.drawLineTop(this.timeString(st.u32(st.timeOffset(level, i))), 380, row, 0);
            menu.drawLineTop(String(level), 480, row, 0);
          }
        }
        this.drawInput();
        menu.drawLineTop(L(0x2d), CENTER, 0, 0);
        menu.drawLineTop(L(0x2e), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_CONFIRM), CENTER, 0, 0);
        app.playSound(SND.LEVEL_COMPLETE);
        this.prev = SCREEN_MAIN;
        break;
      }

      case SCREEN_SETTINGS:
        if (app.fixes.settingsPageItems && (app.host.fullScreen || app.host.pure2008)) {
          // `settingsPageItems`: the page's switches under the original's items
          this.buildSettingsWithSwitches();
          this.prev = SCREEN_MAIN;
          break;
        }
        menu.init(app, cx, cy, w20(), menuHeightForItems(4));
        menu.addItem(L(0x2f));
        menu.addItem(L(0x30));
        if (lang.nameCount > 1) menu.addItem(L(0x31));
        // the original seeds its random numbers anew when it builds this screen (its panel is sized for four
        // items; it shows three)
        app.seedRandom();
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        this.prev = SCREEN_MAIN;
        break;

      case SCREEN_VOLUME:
        if (app.fixes.musicVolume) {
          // `musicVolume`: a second slider, MUSIC VOLUME (string 0x34, in every language file and never shown by
          // the original), under SOUND VOLUME, which now sets every sound but the music. The original's keys are
          // ready for it: Up and Down already swap the sliders of this screen, as on the two-player level screen.
          // The second row is 80 pixels lower, as there, and the panel is that screen's height.
          menu.init(app, cx, cy, w20(), menuHeightForLines(font, 12));
          menu.drawTextAt(L(0x33), CENTER, 30);
          menu.addSlider(0, 100, CENTER, 60, 30);
          menu.drawTextAt(L(0x34), CENTER, 110);
          menu.addSlider(0, 100, CENTER, 140, 110);
          menu.setSliderValue(0, Math.trunc(st.volume / 100));
          menu.setSliderValue(1, Math.trunc(st.musicVolume / 100));
          menu.setActiveSlider(0);
          this.previewedTwo.fill(-1);
          menu.drawLineBottom(L(HINT_ADJUST), CENTER, 1, 0);
          menu.drawLineBottom(L(HINT_CONFIRM), CENTER, 2, 0);
          menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
          // with both at 0 the sound system is off: start it so that the sliders can be heard
          if (st.volume === 0 && st.musicVolume === 0) app.startSound();
        } else {
          menu.init(app, cx, cy, w20(), menuHeightForLines(font, 6));
          menu.drawTextAt(L(0x33), CENTER, 30);
          menu.addSlider(0, 100, CENTER, 60, 30);
          menu.setSliderValue(0, Math.trunc(st.volume / 100));
          menu.setActiveSlider(0);
          this.previewed = -1;
          menu.drawLineBottom(L(HINT_ADJUST), CENTER, 1, 0);
          menu.drawLineBottom(L(HINT_CONFIRM), CENTER, 2, 0);
          menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
          // with the volume at 0 the sound system is off: start it so that the slider can be heard
          if (st.volume === 0) app.startSound();
        }
        this.prev = SCREEN_SETTINGS;
        break;

      case SCREEN_CONTROLS: {
        menu.init(app, cx, cy, menuWidthForChars(font, 24), menuHeightForLines(font, 20));
        menu.drawLineTop(L(0x30), CENTER, 0, 0);
        for (let i = 0; i < 10; i++) menu.drawLineTop(L(0x35 + i), 55, 3 + i, 0);
        this.drawKeyNames();
        const helper = this.newHelper();
        helper.y = f32(this.lineH * 4 + 12 - (menu.h >> 1) + this.menuCy);
        helper.x = HELPER_BROWSE_X;
        this.sub = 0;
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        this.prev = SCREEN_SETTINGS;
        break;
      }

      case SCREEN_LANGUAGES:
        menu.init(app, cx, cy, w20(), menuHeightForLines(font, 14));
        menu.drawLineTop(L(0x31), CENTER, 0, 0);
        for (let i = 0; i < lang.nameCount; i++) menu.addItem(lang.getLanguageName(i));
        menu.drawLineBottom(L(HINT_SELECT), CENTER, 1, 0);
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        menu.setSelection(lang.current);
        // the list of a first run was not reached from SETTINGS: with `languageOnce` Esc leads to the main menu
        if (app.fixes.languageOnce && this.firstRunList) this.prev = SCREEN_MAIN;
        else this.prev = SCREEN_SETTINGS;
        break;

      case SCREEN_ABOUT:
        if (app.fixes.repoAddress) {
          // `repoAddress`: the address of the game's repository under the edition, in place of the original's web
          // site (which no longer exists) further down
          menu.init(app, cx, cy, w20(), menuHeightForLines(font, 12));
          menu.drawLineTop(`${L(0x3f)}: 2.0`, CENTER, 0, 0);
          menu.drawLineTop(app.fixes.reloadedTitle ? 'RELOADED EDITION' : '10th ANNIVERSARY EDITION', CENTER, 1, 0);
          menu.drawLineTop(REPO_ADDRESS, CENTER, 2, 0);
          // `mouseMenus`: a click on it opens the repository (the page opens it, the game is not told)
          if (app.fixes.mouseMenus) menu.addLinkTop(REPO_ADDRESS, CENTER, 2, REPO_URL);
          menu.drawLineTop(L(0x40), CENTER, 4, 0);
          menu.drawLineTop('JANI IMMONEN', CENTER, 5, 0);
          if (app.fixes.reloadedTitle) {
            const note = OWNERS_NOTE[app.language.current] ?? OWNERS_NOTE[0];
            menu.drawLineTop(note[0], CENTER, 7, 0);
            menu.drawLineTop(note[1], CENTER, 8, 0);
          }
          menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
          this.prev = SCREEN_MAIN;
          break;
        }
        menu.init(app, cx, cy, w20(), menuHeightForLines(font, 12));
        menu.drawLineTop(`${L(0x3f)}: 2.0`, CENTER, 0, 0);
        // correction `reloadedTitle`: the edition of the title picture
        menu.drawLineTop(app.fixes.reloadedTitle ? 'RELOADED EDITION' : '10th ANNIVERSARY EDITION', CENTER, 1, 0);
        menu.drawLineTop(L(0x40), CENTER, 3, 0);
        menu.drawLineTop('JANI IMMONEN', CENTER, 4, 0);
        menu.drawLineTop(L(0x48), CENTER, 5, 0);
        if (app.fixes.reloadedTitle) {
          const note = OWNERS_NOTE[app.language.current] ?? OWNERS_NOTE[0];
          menu.drawLineTop(note[0], CENTER, 7, 0);
          menu.drawLineTop(note[1], CENTER, 8, 0);
        }
        menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
        this.prev = SCREEN_MAIN;
        break;

      default:
        break;
    }
    this.screen = n;
    return 1;
  }

  // ====================================================================== SETTINGS's switches (settingsPageItems)

  /**
   * `settingsPageItems`: SETTINGS with the page's switches. The original's items (SOUNDS, CONTROLS and, with more
   * than one language, LANGUAGES), a thin line in the gap under them, then FULL SCREEN and EXACTLY AS IN 2008 (each
   * only if the page offers it), with their values at the right end of their rows. The panel is as wide as its
   * widest row and the explanation of EXACTLY AS IN 2008 need, at least the original's width, and tall enough for
   * every item on one page, a free line, the two lines of the explanation, a free line and the two hints. The random
   * numbers are the original screen's: the panel's, then the new seed; nothing else draws one.
   */
  private buildSettingsWithSwitches(): void {
    const app = this.app;
    const menu = this.menu;
    const font = this.font;
    const host = app.host;
    const L = (i: number) => app.language.get(i);
    const T = (name: ReloadedText) => reloadedText(name, app.language.current);
    const own = app.language.nameCount > 1 ? 3 : 2;
    const added: [number, string][] = [];
    if (host.fullScreen) added.push([ITEM_FULL_SCREEN, T('FULL_SCREEN')]);
    if (host.pure2008) added.push([ITEM_PURE_2008, T('PURE_2008')]);
    const valueW = Math.max(font.textWidth(T('ON')), font.textWidth(T('OFF')));
    let w = menuWidthForChars(font, 20);
    for (const [, text] of added) w = Math.max(w, 80 + font.textWidth(text) + 24 + valueW + VALUE_RIGHT);
    if (host.pure2008) for (const line of [T('PURE_2008_LINE_1'), T('PURE_2008_LINE_2')]) w = Math.max(w, font.textWidth(line) + 96);
    if (w & 1) w += 1;
    const count = own + added.length;
    const step = this.lineH + 2;
    // the last item's line ends at 45 + 25 (count - 1) + the gap + lineH; under it a free line, then the
    // explanation's two lines (5th and 4th from the bottom), a free line, and the hints (2nd and 1st)
    let h = 45 + 25 * (count - 1) + SWITCH_GAP + this.lineH + step + 4 * step + this.lineH + 26;
    h = Math.max(h, menuHeightForItems(count));
    if (h & 1) h += 1;
    menu.init(app, SW >> 1, SH >> 1, w, h);
    // the switches stand apart, lower by the gap (their text, the cursor bug's place and the mouse's rows)
    menu.gapAfter = own - 1;
    menu.gap = SWITCH_GAP;
    menu.addItem(L(0x2f));
    menu.addItem(L(0x30));
    if (own === 3) menu.addItem(L(0x31));
    this.drawSeparator(own);
    for (const [user, text] of added) {
      menu.addItem(text, user);
      if (user === ITEM_FULL_SCREEN) this.fullItem = menu.last;
      else this.pureItem = menu.last;
    }
    // the original seeds its random numbers anew when it builds this screen
    app.seedRandom();
    menu.drawLineBottom(L(HINT_SELECT), CENTER, 1, 0);
    menu.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
    if (host.fullScreen) {
      this.fullShown = host.fullScreen.get();
      this.drawSwitchValue(this.fullItem, this.fullShown);
    }
    if (host.pure2008) this.drawSwitchValue(this.pureItem, host.pure2008.get());
    this.explained = false;
    this.switchHeld = false;
  }

  /**
   * `settingsPageItems`: the line between the original's items and the switches: two rows of pixels in the middle of
   * the space between the text of item `item - 1` and that of item `item` (the gap and the usual space between two
   * lines), in two of the darker shades of the panel's border (read from the border itself, so that the line has its
   * colour). It runs under the texts only, from where they start to where the values end: clear of the cursor bug,
   * which stays left of the texts.
   */
  private drawSeparator(item: number): void {
    const menu = this.menu;
    const surf = menu.surf;
    const above = 45 + menu.itemY(item - 1) + this.font.cellH;
    const below = 45 + menu.itemY(item);
    const y = ((above + below) >> 1) - 1;
    const mid = surf.height >> 1;
    const light = surf.getPixelRaw(21, mid);
    const dark = surf.getPixelRaw(22, mid);
    surf.fill(light, { left: 80, top: y, right: surf.width - VALUE_RIGHT, bottom: y + 1 });
    surf.fill(dark, { left: 80, top: y + 1, right: surf.width - VALUE_RIGHT, bottom: y + 2 });
  }

  /** `settingsPageItems`: the value of switch item `item`, ON or OFF, at the right end of its row (in place of the one before). */
  private drawSwitchValue(item: number, on: boolean): void {
    const menu = this.menu;
    const font = this.font;
    const T = (name: ReloadedText) => reloadedText(name, this.app.language.current);
    const valueW = Math.max(font.textWidth(T('ON')), font.textWidth(T('OFF')));
    const right = menu.w - VALUE_RIGHT;
    const y = 45 + menu.itemY(item);
    menu.surf.fill(PANEL_FILL, { left: right - valueW - 4, top: y, right: menu.w - 24, bottom: y + this.lineH });
    const text = T(on ? 'ON' : 'OFF');
    font.drawText(right - font.seenSpan(text)[1], y, menu.surf, text, 1);
  }

  /** `settingsPageItems`: the user code of the selected item of SETTINGS when it is one of the switches, else 0. */
  private switchSelected(): number {
    if (this.fullItem < 0 && this.pureItem < 0) return 0;
    return this.menu.items[this.menu.getSelectedIndex()]?.user ?? 0;
  }

  /**
   * `settingsPageItems`: Enter on a switch. Taken while the panel opens or is open (later, closing after Esc, it does
   * nothing: Enter there would make the closing an Enter on an item that has no screen), once per press. FULL
   * SCREEN asks the page for the other state, which its value shows as soon as the page has it (updateSwitches);
   * EXACTLY AS IN 2008 shows its new value and hands it to the page, which then loads the other classic page.
   */
  private flipSwitch(): void {
    const app = this.app;
    const menu = this.menu;
    if (this.switchHeld || (menu.state !== MENU_OPEN && menu.state !== MENU_OPENING)) return;
    this.switchHeld = true;
    app.playSound(SND.MENU_SEL);
    const user = this.switchSelected();
    if (user === ITEM_FULL_SCREEN) app.host.fullScreen?.toggle();
    else if (user === ITEM_PURE_2008 && app.host.pure2008) {
      const on = !app.host.pure2008.get();
      this.drawSwitchValue(this.pureItem, on);
      app.host.pure2008.set(on);
    }
  }

  /**
   * `settingsPageItems`, every frame of SETTINGS: the value of FULL SCREEN follows the page (also when full screen
   * was left with the browser's Esc or entered with a double click); the explanation of EXACTLY AS IN 2008 shows
   * while it is selected (by the keys, a gamepad or the mouse), in two centred lines above the hints, and goes when
   * another item is; a switch can be switched again once Enter (the keyboard's, or a gamepad's buttons that send it)
   * is seen up.
   */
  private updateSwitches(): void {
    const app = this.app;
    const menu = this.menu;
    const full = app.host.fullScreen;
    if (this.fullItem >= 0 && full) {
      const on = full.get();
      if (on !== this.fullShown) {
        this.fullShown = on;
        this.drawSwitchValue(this.fullItem, on);
      }
    }
    const explain = this.pureItem >= 0 && menu.getSelectedIndex() === this.pureItem;
    if (explain !== this.explained) {
      this.explained = explain;
      const T = (name: ReloadedText) => reloadedText(name, app.language.current);
      menu.drawLineBottom(explain ? T('PURE_2008_LINE_1') : '', CENTER, 4, 1);
      menu.drawLineBottom(explain ? T('PURE_2008_LINE_2') : '', CENTER, 3, 1);
    }
    if (this.switchHeld) {
      let held = app.keyboard.isKeyDown(DIK.RETURN) !== 0 || app.keyboard.isKeyDown(DIK_NUMPADENTER) !== 0;
      for (const joy of app.joystick) {
        if (!joy.connected) continue;
        const s = joy.getState();
        if (s.buttons[0] !== 0 || s.buttons[(joy.buttonCount - 1) & 0x7f] !== 0) held = true;
      }
      if (!held) this.switchHeld = false;
    }
  }

  /**
   * BuildScoreTable: the best scores (`level` 0) or the best times of level 1..20 on `panel`.
   */
  buildScoreTable(panel: CapsuleMenu, level: number): void {
    if (level > 20) return;
    const app = this.app;
    const st = this.settings;
    const L = (i: number) => app.language.get(i);
    panel.init(app, SW >> 1, SH >> 1, 580, menuHeightForLines(this.font, 16));
    panel.drawLineTop(L(0x25), 55, 2, 0);
    if (level === 0) {
      panel.drawLineTop(L(0x26), 380, 2, 0);
      panel.drawLineTop(L(0x27), 480, 2, 0);
    } else panel.drawLineTop(L(0x28), 380, 2, 0);
    for (let i = 0; i < 10; i++) {
      const row = i + 3;
      panel.drawLineTop(`${i + 1}:`, 25, row, 0);
      if (level === 0) {
        if (st.u32(st.scoreOffset(i)) !== 0) {
          panel.drawLineTop(this.tableName(st.scoreNameOffset(i)), 55, row, 0);
          panel.drawLineTop(String(st.i32(st.scoreOffset(i))), 380, row, 0);
          panel.drawLineTop(String(st.u8(st.scoreLevelOffset(i))), 480, row, 0);
        }
      } else {
        panel.drawLineTop(this.tableName(st.timeNameOffset(level, i)), 55, row, 0);
        panel.drawLineTop(this.timeString(st.u32(st.timeOffset(level, i))), 380, row, 0);
      }
    }
    if (level === 0) {
      panel.drawLineTop(L(0x29), CENTER, 0, 0);
      panel.drawLineBottom(L(HINT_BEST_TIMES), CENTER, 1, 0);
      panel.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
    } else {
      panel.drawLineTop(`${L(0x2b)} ${level}`, CENTER, 0, 0);
      panel.drawLineBottom(L(HINT_BACK), CENTER, 0, 0);
    }
  }

  /** DrawKeyNames: the names of the ten keys of the controls screen. */
  private drawKeyNames(): void {
    if (this.app.fixes.keyCapture || this.app.fixes.keyboardNames) {
      for (let i = 0; i < 10; i++) this.menu.drawLineTop(this.shownKeyName(this.settings.i32(KEY_ROWS[i])), 400, 3 + i, 1);
    } else {
      for (let i = 0; i < 10; i++) this.menu.drawLineTop(keyName(this.settings.i32(KEY_ROWS[i])), 400, 3 + i, 1);
    }
  }

  /**
   * The name of a key with the corrections: as the player's keyboard prints it (`keyboardNames`), otherwise the
   * game's name, the original's or the corrected one (`keyCapture`).
   */
  private shownKeyName(code: number): string {
    const own = this.app.fixes.keyboardNames ? this.app.keyboardName(code) : null;
    if (own !== null) return own;
    return this.app.fixes.keyCapture ? keyNameCorrected(code) : keyName(code);
  }

  /**
   * A name of one of the tables. The original reads to the first 0 byte, past the 25 bytes of the name when
   * it has none (a 25-character name is then shown with the next row's name after it). With `nameLimit` a
   * name ends with its 25 bytes.
   */
  private tableName(offset: number): string {
    if (this.app.fixes.nameLimit) return widen(this.settings.bytes, offset, NAME_SIZE);
    else return widen(this.settings.bytes, offset);
  }

  /** A time in milliseconds as minutes:seconds:hundredths. */
  private timeString(ms: number): string {
    const [m, s, c] = this.app.splitTime(ms);
    return `${two(m)}:${two(s)}:${two(c)}`;
  }
}
