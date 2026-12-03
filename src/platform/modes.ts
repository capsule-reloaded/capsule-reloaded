// The 2008 mode as a setting, as Boom Buds' 1997 mode: Options > 2008 mode (on: the game opens in it, on this
// device) and, only then, Pure original (which of the two classic pages it is). The new menus' Options set them,
// the classic pages' corner bar switches Pure original and leads back (turning the 2008 mode off). Kept in
// localStorage, read before anything else is loaded (src/main.ts).

const MODE_KEY = 'capsule.modern.start2008';
const PURE_KEY = 'capsule.modern.pure2008';

function read(key: string): boolean {
  try {
    return localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function write(key: string, on: boolean): void {
  try {
    localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // (a browser that keeps nothing: the choice lasts for this page only)
  }
}

/** The game opens in the 2008 mode. */
export function mode2008On(): boolean {
  return read(MODE_KEY);
}

export function setMode2008(on: boolean): void {
  write(MODE_KEY, on);
}

/** Pure original: the 2008 mode is `?2008` (everything as in 2008 but the worst bugs), else `?classic`. */
export function pure2008(): boolean {
  return read(PURE_KEY);
}

export function setPure2008(on: boolean): void {
  write(PURE_KEY, on);
}

/** The address of a page of the game: '' the new menus, 'classic', '2008'. */
export function pageOf(query: string): string {
  return query ? `${location.pathname}?${query}` : location.pathname;
}

/** The page of the 2008 mode as the settings say. */
export function mode2008Page(): string {
  return pageOf(pure2008() ? '2008' : 'classic');
}

/** Leave the 2008 mode for the new menus: the setting goes off, so that the game opens in the new menus again. */
export function toNewMenus(): void {
  setMode2008(false);
  location.href = pageOf('');
}
