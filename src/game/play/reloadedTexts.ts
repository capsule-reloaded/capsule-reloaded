// Texts the corrections of Capsule Reloaded need and the language files of Capsule SE 2.0 do not have (the
// files in public/data/languages are the original's and stay as they are). One entry per language, in the order
// of Languages/lang.txt: English, Finnish, Swedish, German, French, Spanish, Italian. Only characters of the
// game's font (capital letters, as every panel text of the original).

const TEXTS = {
  /** `drawnRounds`: the result of a round that nobody won (French: a tie, as "match nul" is said of a match) */
  DRAW: ['DRAW', 'TASAPELI', 'OAVGJORT', 'UNENTSCHIEDEN', 'ÉGALITÉ', 'EMPATE', 'PAREGGIO'],
} as const;

export type ReloadedText = keyof typeof TEXTS;

/** The text in language `language` (the index of the language files); English for an unknown language. */
export function reloadedText(name: ReloadedText, language: number): string {
  const list = TEXTS[name];
  return list[language] ?? list[0];
}
