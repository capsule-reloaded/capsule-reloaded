// CLanguage (spec: app, section 10): the game's texts. `Languages/lang.txt` lists the languages,
// `Languages/language<n>.txt` holds 83 strings each (UTF-16 little endian, one per line), and
// `Languages/lang.cfg` (4 bytes) remembers the chosen one.

import type { CapsuleApp } from './app.ts';
import { LANGUAGE_NAMES, TRANSLATIONS } from './translations.ts';

const MISSING = '---';

/**
 * The original's line parser: a string is a run of 16-bit units from 15 to 29999; everything else separates
 * (line ends, tabs, the byte order mark). A last string without a separator after it is dropped.
 */
export function parseLines(file: Uint8Array): string[] {
  const n = file.length >> 1;
  const out: string[] = [];
  let start = -1;
  let cur = '';
  for (let i = 0; i < n; i++) {
    const c = file[i * 2] | (file[i * 2 + 1] << 8);
    if (c > 14 && c < 30000) {
      if (start === -1) {
        start = i;
        cur = '';
      }
      cur += String.fromCharCode(c);
    } else if (start !== -1) {
      out.push(cur);
      start = -1;
    }
  }
  return out;
}

export class Language {
  private app: CapsuleApp;
  strings: string[] = [];
  names: string[] = [];
  /** current language index */
  current = 0;
  cfgMissing = 1;
  /** character replaced by a line feed in every string */
  separator = '|';

  constructor(app: CapsuleApp) {
    this.app = app;
  }

  /** number of languages */
  get nameCount(): number {
    return this.names.length;
  }

  /** `browserLanguage`: whether `n` is a language of the list whose file is there. */
  has(n: number): boolean {
    return Number.isInteger(n) && n >= 0 && n < this.names.length && !!this.app.assets.files[`Languages/language${n}.txt`];
  }

  /** Init. Returns an engine result code: 1 success, 10 a file is missing. */
  init(separator = '|'): number {
    this.separator = separator;
    const files = this.app.assets.files;
    const cfg = files['Languages/lang.cfg'];
    if (!cfg || cfg.length < 4) {
      this.cfgMissing = 1;
      this.current = 0;
    } else {
      this.cfgMissing = 0;
      this.current = new DataView(cfg.buffer, cfg.byteOffset, 4).getInt32(0, true);
    }
    const list = files['Languages/lang.txt'];
    if (!list) return 10;
    for (const name of parseLines(list)) this.names.push(name);
    // `translations`: the corrected names of the list (src/game/translations.ts)
    if (this.app.fixes.translations) for (const [i, name] of Object.entries(LANGUAGE_NAMES)) if (Number(i) < this.names.length) this.names[Number(i)] = name;
    return this.loadStrings(this.current);
  }

  /** LoadStrings: a missing file keeps the strings loaded before and returns 10. */
  loadStrings(n: number): number {
    const file = this.app.assets.files[`Languages/language${n}.txt`];
    if (!file) return 10;
    this.strings = parseLines(file).map((s) => s.split(this.separator).join('\n'));
    // `translations`: the corrected texts of this language replace the file's (src/game/translations.ts)
    if (this.app.fixes.translations) for (const [i, text] of Object.entries(TRANSLATIONS[n] ?? {})) if (Number(i) < this.strings.length) this.strings[Number(i)] = text;
    return 1;
  }

  /** SetLanguage: also remembers the choice (lang.cfg). */
  setLanguage(n: number): number {
    this.current = n;
    this.cfgMissing = 0;
    this.saveConfig();
    return this.loadStrings(this.current);
  }

  /** SaveConfig */
  saveConfig(): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, this.current, true);
    this.app.assets.files['Languages/lang.cfg'] = b;
    this.app.host.saveFile('Languages/lang.cfg', b);
  }

  /** GetString: "---" for an index out of range. */
  get(i: number): string {
    if (i < 0 || i > this.strings.length - 1) return MISSING;
    return this.strings[i];
  }

  /** GetLanguageName */
  getLanguageName(i: number): string {
    if (i < 0 || i > this.names.length - 1) return MISSING;
    return this.names[i];
  }

  /** Clear */
  clear(): void {
    this.strings = [];
    this.names = [];
  }
}
