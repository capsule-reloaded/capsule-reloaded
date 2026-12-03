// Texts the corrections of Capsule Reloaded need and the language files of Capsule SE 2.0 do not have (the
// files in public/data/languages are the original's and stay as they are). One entry per language, in the order
// of Languages/lang.txt: English, Finnish, Swedish, German, French, Spanish, Italian. Only characters of the
// game's font (capital letters, as every panel text of the original).

const TEXTS = {
  /** `drawnRounds`: the result of a round that nobody won (French: a tie, as "match nul" is said of a match) */
  DRAW: ['DRAW', 'TASAPELI', 'OAVGJORT', 'UNENTSCHIEDEN', 'ÉGALITÉ', 'EMPATE', 'PAREGGIO'],
  /** 3 and 4 players: the name over each field, followed by its number (the word of CONGRATULATIONS PLAYER) */
  PLAYER: ['PLAYER', 'PELAAJA', 'SPELARE', 'SPIELER', 'JOUEUR', 'JUGADOR', 'GIOCATORE'],
  /** 3 and 4 players: the winner of a round; # is the player's number */
  PLAYER_WINS: ['PLAYER # WINS', 'PELAAJA # VOITTAA', 'SPELARE # VINNER', 'SPIELER # GEWINNT', 'LE JOUEUR # GAGNE', 'GANA EL JUGADOR #', 'VINCE IL GIOCATORE #'],
  /** `sameDrawOption`: the item under the two start levels of the two-player setup */
  SAME_DRAW: ['SAME BUGS AND CAPSULES', 'SAMAT ÖKÖT JA KAPSELIT', 'SAMMA KRYP OCH KAPSLAR', 'GLEICHE KÄFER UND KAPSELN', 'MÊMES BESTIOLES ET CAPSULES', 'MISMOS BICHOS Y CÁPSULAS', 'STESSI INSETTI E CAPSULE'],
  /** `sameDrawOption`: its two values */
  OFF: ['OFF', 'EI', 'AV', 'AUS', 'NON', 'NO', 'NO'],
  ON: ['ON', 'KYLLÄ', 'PÅ', 'AN', 'OUI', 'SÍ', 'SÌ'],
} as const;

export type ReloadedText = keyof typeof TEXTS;

/** The text in language `language` (the index of the language files); English for an unknown language. */
export function reloadedText(name: ReloadedText, language: number): string {
  const list = TEXTS[name];
  return list[language] ?? list[0];
}
