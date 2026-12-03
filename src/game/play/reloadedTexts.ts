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
  /** `sameDrawOption`, `settingsPageItems`: the two values of a switch */
  OFF: ['OFF', 'EI', 'AV', 'AUS', 'NON', 'NO', 'NO'],
  ON: ['ON', 'KYLLÄ', 'PÅ', 'AN', 'OUI', 'SÍ', 'SÌ'],
  /** `settingsPageItems`: the item of SETTINGS that switches the page's full screen */
  FULL_SCREEN: ['FULL SCREEN', 'KOKO NÄYTTÖ', 'HELSKÄRM', 'VOLLBILD', 'PLEIN ÉCRAN', 'PANTALLA COMPLETA', 'SCHERMO INTERO'],
  /** `settingsPageItems`: the item of SETTINGS that chooses the 2008 game with only its worst bugs corrected (`?2008`) */
  PURE_2008: ['EXACTLY AS IN 2008', 'TÄSMÄLLEEN KUIN 2008', 'EXAKT SOM 2008', 'GENAU WIE 2008', 'EXACTEMENT COMME EN 2008', 'EXACTAMENTE COMO EN 2008', 'ESATTAMENTE COME NEL 2008'],
  /**
   * `settingsPageItems`: what PURE_2008 means, in two lines shown while it is selected (no comma at the end of the
   * first: the font's comma is a dot, and reads as a full stop)
   */
  PURE_2008_LINE_1: ['EVERYTHING EXACTLY AS IN 2008', 'KAIKKI TÄSMÄLLEEN KUIN 2008', 'ALLT EXAKT SOM 2008', 'ALLES GENAU WIE 2008', 'TOUT EXACTEMENT COMME EN 2008', 'TODO EXACTAMENTE COMO EN 2008', 'TUTTO ESATTAMENTE COME NEL 2008'],
  PURE_2008_LINE_2: ['ONLY THE WORST BUGS FIXED', 'VAIN PAHIMMAT VIRHEET KORJATTU', 'BARA DE VÄRSTA BUGGARNA RÄTTADE', 'NUR DIE SCHLIMMSTEN FEHLER BEHOBEN', 'SEULS LES PIRES BUGS CORRIGÉS', 'SOLO LOS PEORES FALLOS CORREGIDOS', 'CORRETTI SOLO I BUG PEGGIORI'],
  /** `backToTodayItem`: the item of the main menu that leaves the 2008 mode for the new menus */
  BACK_TO_TODAY: ['BACK TO TODAY', 'TAKAISIN NYKYAIKAAN', 'TILLBAKA TILL I DAG', 'ZURÜCK INS HEUTE', "RETOUR À AUJOURD'HUI", 'VOLVER A HOY', 'TORNA A OGGI'],
  /** network games: under GET READY, the players it still waits for (their numbers follow, left to right) */
  WAITING_FOR: ['WAITING FOR', 'ODOTETAAN', 'VÄNTAR PÅ', 'WARTEN AUF', 'EN ATTENTE DE', 'ESPERANDO A', 'IN ATTESA DI'],
} as const;

export type ReloadedText = keyof typeof TEXTS;

/** The text in language `language` (the index of the language files); English for an unknown language. */
export function reloadedText(name: ReloadedText, language: number): string {
  const list = TEXTS[name];
  return list[language] ?? list[0];
}
