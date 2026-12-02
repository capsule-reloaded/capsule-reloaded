// The browser's (or the TV's) language, as one of the game's seven: the index the game gives it in
// `Languages/lang.txt` (ENGLISH, SUOMI, SVENSKA, DEUTSCH, FRANCAIS, ESPANOLA, ITALIANO), or undefined when none of
// the languages the browser asks for is one of them. With the correction `browserLanguage` a first run then
// starts in that language at the main menu; the language list comes first only when this is undefined.

/** ISO 639-1 codes of the game's languages, in the order of `Languages/lang.txt`. */
const CODES = ['en', 'fi', 'sv', 'de', 'fr', 'es', 'it'];

export function gameLanguageOf(tags: readonly string[]): number | undefined {
  for (const tag of tags) {
    const i = CODES.indexOf(tag.toLowerCase().split(/[-_]/)[0]);
    if (i >= 0) return i;
  }
  return undefined;
}

/** The game language of this browser, from `navigator.languages` (its preferences, best first). */
export function browserGameLanguage(): number | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const tags = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language ?? ''];
  return gameLanguageOf(tags);
}
