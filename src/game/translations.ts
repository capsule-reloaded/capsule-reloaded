// Corrections of the original's translations (switch `translations`, src/game/fixes.ts). The language files of
// Capsule SE 2.0 (public/data/languages) are used as they are; with the switch on, the texts below replace some of
// their strings as they are loaded, by language and string number (the line of `Languages/language<n>.txt`).
//
// What is corrected: words with the wrong meaning (most Spanish and Italian texts of 2008 are machine
// translations: "¡CONSIGA LISTO!" and "OTTENGA ASPETTANO!" for GET READY, "CUENTA", a bill, for SCORE), wrong
// grammar or spelling ("IHR ZEIT", "COMMENCEr", "ENTREE" without its accent), words left out ("FÉLICITATIONS 1"
// for CONGRATULATIONS PLAYER 1, "ZURÜ" for EXIT GAME), texts that cross the border of their box (the French BEST
// SCORE, the French and Italian NEXT SPEED), and exits "to Windows" in a game that runs in a browser or on a TV.
// The Spanish menus become
// infinitives and the Spanish and Italian messages address the player as "tú" / "tu", as games do. A translation
// that is only short or formal is kept (the Swedish NÄSTA for NEXT SPEED, as the Finnish SEURAAVA; the German
// BEREITEN SIE SICH VOR!). Finnish (by Jani Immonen) and English are not changed.
//
// Rules the corrections keep (tests/translations.test.ts checks them): only letters the game's font has (it has no
// ¡ or ¿, so the Spanish texts have no exclamation marks), and every text fits where it is drawn.

/** language number (the order of `Languages/lang.txt`) -> string number -> corrected text */
export const TRANSLATIONS: Readonly<Record<number, Readonly<Record<number, string>>>> = {
  // 2 SVENSKA
  2: {
    10: '- VINSTER -', // - WINS -: "- VINNER -" (the verb)
    14: 'TILL HUVUDMENYN', // EXIT TO MAIN MENU: "UT TILL HUVUDMENY"
    15: 'AVSLUTA SPELET', // EXIT GAME (pause menu): "UT TILL WINDOWS"
    28: 'AVSLUTA SPELET', // EXIT GAME (main menu): "TILLBAKA TILL WINDOWS"
    32: 'MOT KLOCKAN', // TIME CHALLENGE: "TIDSPEL"
    36: 'OMGÅNGAR TILL SEGER', // ROUNDS TO WIN: "RUNDER" (Norwegian)
    46: 'ANGE DITT NAMN', // ENTER YOUR NAME: "GE DITT NAMN"
    48: 'KONTROLLER', // CONTROLS: "KONTROLL" (a check)
    55: 'SPELARE 1, NER:', // PLAYER 1, DROP: "DROPP" (a drip)
    60: 'SPELARE 2, NER:',
    67: 'OMGÅNG', // ROUND: "RUND" (round as in circular)
  },
  // 3 DEUTSCH
  3: {
    1: 'REKORD', // BEST SCORE: "PUNKTE" (points)
    5: 'SEKUNDEN', // SECONDS: "SEKUND"
    8: 'GLÜCKWUNSCH SPIELER', // CONGRATULATIONS PLAYER (then the number): "HERZLICHEN GLÜCKWUNSCH 1"
    10: '- SIEGE -', // - WINS -: "- SIEGT -" (the verb)
    11: 'IHRE ZEIT', // YOUR TIME: "IHR ZEIT"
    14: 'ZURÜCK ZUM HAUPTMENÜ', // EXIT TO MAIN MENU: "AUSGANG ZUM MENU" (a door's exit)
    15: 'SPIEL BEENDEN', // EXIT GAME (pause menu): "ZURÜCK ZU OS"
    20: 'ENTER - BESTÄTIGEN', // ENTER - CONFIRM: "BEKRÄFTIGEN" (to affirm)
    28: 'SPIEL BEENDEN', // EXIT GAME (main menu): "ZURÜ" (cut short)
    32: 'GEGEN DIE ZEIT', // TIME CHALLENGE: "ZEITSPIEL" (time-wasting, in football)
    33: 'STARTLEVEL', // START AT LEVEL: "ANFANG AM LEVEL"
    43: 'BESTE ZEITEN FÜR LEVEL', // BEST TIMES FOR LEVEL (then the number): "BESTE ZEITEN AM LEVEL"
    46: 'NAMEN EINGEBEN', // ENTER YOUR NAME: "IHREN NAMEN" (your name)
    48: 'STEUERUNG', // CONTROLS: "KONTROLLEN" (inspections)
    52: 'MUSIKLAUTSTÄRKE', // MUSIC VOLUME: "MUSIKVOLUMEN" (a volume as in litres)
    55: 'SPIELER 1, SCHNELLER FALLEN:', // PLAYER 1, DROP: "KAPSEL SCHNELLER FALLEN"
    60: 'SPIELER 2, SCHNELLER FALLEN:',
  },
  // 4 FRANCAIS
  4: {
    1: 'RECORD', // BEST SCORE: "MEILLEUR SCORE", wider than its box
    4: 'MONTE DANS', // NEXT SPEED (above the countdown): "VITESSE SUIVANTE", wider than its box
    6: 'BESTIOLES', // BUGS: "BOGUES" (software bugs)
    8: 'FÉLICITATIONS JOUEUR', // CONGRATULATIONS PLAYER (then the number): "FÉLICITATIONS 1"
    10: '- VICTOIRES -', // - WINS -: "- GAGNE -" (the verb)
    16: 'ENTRÉE - CHOISIR', // the keys with their accents, as on French keyboards: "ENTREE", "ECHAP"
    17: 'ÉCHAP - RETOUR',
    18: 'ÉCHAP - ANNULER',
    19: 'ENTRÉE - MEILLEURS TEMPS', // ENTER - BEST TIMES: "ENTREE - TEMPS"
    20: 'ENTRÉE - CONFIRMER',
    21: 'ENTRÉE - PAGE SUIVANTE',
    22: 'ENTRÉE - COMMENCER',
    24: 'COMMENCER LE JEU', // START GAME: "COMMENCEr LE JEU"
    32: 'CONTRE LA MONTRE', // TIME CHALLENGE: "JEU DE DURÉE"
    36: 'MANCHES À GAGNER', // ROUNDS TO WIN: "PARTIES POUR GAGNER"
    46: 'ENTREZ VOTRE NOM', // ENTER YOUR NAME: "ENTRER VOTRE NOM"
    55: 'JOUEUR 1, DESCENDRE:', // PLAYER 1, DROP: "LÂCHER" (to let go)
    60: 'JOUEUR 2, DESCENDRE:',
    67: 'MANCHE', // ROUND: "PARTIE" (a whole game)
  },
  // 5 ESPANOL
  5: {
    0: 'SIGUIENTE', // NEXT: "Próximo"
    1: 'RÉCORD', // BEST SCORE: "La mejor cuenta " (the best bill)
    3: 'VELOCIDAD', // SPEED: "Rapidez"
    4: 'ACELERA EN', // NEXT SPEED (above the countdown): "Próximo"
    5: 'SEGUNDOS', // SECONDS: "Segundo"
    6: 'BICHOS', // BUGS: "BICHO"
    7: 'FIN DEL JUEGO', // GAME OVER!: "¡TERMINADOS!" (finished, plural)
    8: 'FELICITACIONES JUGADOR', // CONGRATULATIONS PLAYER (then the number): "FELICITACIONES 1"
    9: 'ERES UN GANADOR', // YOU ARE A WINNER!: "¡USTED ES UU GANADOR"
    11: 'TU TIEMPO', // YOUR TIME: "SU TIEMPO"
    12: 'PREPÁRATE', // GET READY!: "¡CONSIGA LISTO!" (obtain ready)
    13: 'VOLVER AL JUEGO', // RETURN TO GAME: "VUELVA AL JUEGO"
    14: 'VOLVER AL MENÚ', // EXIT TO MAIN MENU: "SALGA AL MENÚ"
    15: 'SALIR DEL JUEGO', // EXIT GAME (pause menu): "SALGA DEL JUEGO"
    16: 'INTRO - ELEGIR', // ENTER - SELECT: "ENTRE - SELECTO" (come in - select, the adjective)
    17: 'ESC - VOLVER', // ESC - BACK TO PREVIOUS: "SALIDA - DE NUEVO A ANTERIOR" (exit - again to previous)
    18: 'ESC - CANCELAR', // ESC - CANCEL: "SALIDA - CANCELACIÓN"
    19: 'INTRO - MEJORES TIEMPOS', // ENTER - BEST TIMES: "ENTRE - LAS MEJORES ÉPOCAS" (the best eras)
    20: 'INTRO - CONFIRMAR', // ENTER - CONFIRM: "ENTRE - CONFIRME"
    21: 'INTRO - PÁGINA SIGUIENTE', // ENTER - NEXT PAGE: "ENTRE - LA PÁGINA SIGUIENTE"
    22: 'INTRO - EMPEZAR', // ENTER - START: "ENTRE - EL COMIENZO"
    23: 'FLECHAS - AJUSTAR', // ARROWS - ADJUST: "LAS FLECHAS - AJUSTE"
    24: 'EMPEZAR PARTIDA', // START GAME: "COMIENCE EL JUEGO"
    28: 'SALIR DEL JUEGO', // EXIT GAME (main menu): "SALGA DEL JUEGO"
    32: 'CONTRARRELOJ', // TIME CHALLENGE: "DESAFÍO DEL TIEMPO"
    33: 'EMPEZAR EN EL NIVEL', // START AT LEVEL: "COMIENCE EN EL NIVEL"
    36: 'RONDAS PARA GANAR', // ROUNDS TO WIN: "REDONDOS A GANAR" (round as in circular)
    38: 'PUNTOS', // SCORE: "CUENTA" (a bill)
    41: 'MEJORES PUNTUACIONES', // BEST SCORES: "LAS CUENTAS" (the bills)
    42: 'MEJORES TIEMPOS', // BEST TIMES: "LAS TIEMPOS"
    43: 'MEJORES TIEMPOS DEL NIVEL', // BEST TIMES FOR LEVEL (then the number): "TIEMPOS PARA EL NIVEL"
    45: 'FELICITACIONES', // CONGRATULATIONS!: "¡FELICITACIONES!", whose ¡ the font does not have
    46: 'ESCRIBE TU NOMBRE', // ENTER YOUR NAME: "INCORPORE SU NOMBRE" (incorporate)
    53: 'JUGADOR 1, IZQUIERDA:', // PLAYER 1, MOVE LEFT: "IZQUIERDO"
    54: 'JUGADOR 1, DERECHA:', // PLAYER 1, MOVE RIGHT: "DERECHO" (straight; a right)
    55: 'JUGADOR 1, BAJAR:', // PLAYER 1, DROP: "GOTA MÁS RÁPIDAMENTE" (a drop of water, faster)
    56: 'JUGADOR 1, GIRAR 1:', // PLAYER 1, ROTATE 1: "ROTE"
    57: 'JUGADOR 1, GIRAR 2:',
    58: 'JUGADOR 2, IZQUIERDA:',
    59: 'JUGADOR 2, DERECHA:',
    60: 'JUGADOR 2, BAJAR:',
    61: 'JUGADOR 2, GIRAR 1:',
    62: 'JUGADOR 2, GIRAR 2:',
    66: 'COMPLETADO', // COMPLETE: "COMPLETO" (full)
    67: 'RONDA', // ROUND: "REDONDO" (round as in circular)
  },
  // 6 ITALIANO
  6: {
    0: 'PROSSIMA', // NEXT: "DOPO" (after)
    1: 'RECORD', // BEST SCORE: "SEGNO MIGLIORE" (best sign)
    3: 'VELOCITÀ', // SPEED: "AVANTI" (forward)
    4: 'SALE TRA', // NEXT SPEED (above the countdown): "VELOCITÀ SEGUENTE", wider than its box
    6: 'INSETTI', // BUGS: "INSETTO"
    7: 'FINE PARTITA!', // GAME OVER!: "FINITI!" (finished, plural)
    8: 'CONGRATULAZIONI GIOCATORE', // CONGRATULATIONS PLAYER (then the number): "CONGRATULAZIONI 1"
    9: 'SEI UN VINCITORE!', // YOU ARE A WINNER!: "SIETE UN VINCITORE!" (you, plural)
    11: 'IL TUO TEMPO', // YOUR TIME: "IL VOSTRO TEMPO" (plural)
    12: 'PREPARATI!', // GET READY!: "OTTENGA ASPETTANO!" (obtain they wait)
    13: 'TORNA AL GIOCO', // RETURN TO GAME: "RINVII AL GIOCO" (postpone)
    14: 'TORNA AL MENU', // EXIT TO MAIN MENU: "RIMUOVA AL MENU" (remove)
    15: 'ESCI DAL GIOCO', // EXIT GAME (pause menu): "RIMUOVA IL GIOCO" (remove the game)
    16: 'INVIO - SCEGLI', // ENTER - SELECT: "ENTRI - IN PRESCELTO"
    17: 'ESC - INDIETRO', // ESC - BACK TO PREVIOUS: "ESC - DI NUOVO A PRECEDENTE"
    18: 'ESC - ANNULLA', // ESC - CANCEL: "ESC - ANNULLAMENTO"
    19: 'INVIO - TEMPI MIGLIORI', // ENTER - BEST TIMES: "ENTRI - PERIODI MIGLIORI" (best periods)
    20: 'INVIO - CONFERMA', // ENTER - CONFIRM: "ENTRI - CONFERMI"
    21: 'INVIO - PAGINA SEGUENTE', // ENTER - NEXT PAGE: "ENTRI - PAGINA SEGUENTE"
    22: 'INVIO - INIZIA', // ENTER - START: "ENTRI - INIZIO"
    23: 'FRECCE - REGOLA', // ARROWS - ADJUST: "FRECCE - REGISTRI" (registers)
    24: 'INIZIA PARTITA', // START GAME: "INIZI IL GIOCO"
    26: 'IMPOSTAZIONI', // SETTINGS: "REGOLAZIONI" (adjustments)
    27: 'INFO SU CAPSULE SE', // ABOUT CAPSULE SE: "CIRCA CAPSULE SE" (approximately)
    28: 'ESCI DAL GIOCO', // EXIT GAME (main menu): "RIMUOVA IL GIOCO"
    32: 'CONTRO IL TEMPO', // TIME CHALLENGE: "SFIDA DI TEMPO"
    33: 'INIZIA DAL LIVELLO', // START AT LEVEL: "INIZI AL LIVELLO"
    36: 'ROUND DA VINCERE', // ROUNDS TO WIN: "TONDI DA VINCERE" (round as in circular)
    38: 'PUNTI', // SCORE: "SEGNO" (a sign)
    41: 'PUNTEGGI MIGLIORI', // BEST SCORES: "SEGNI MIGLIORI" (best signs)
    42: 'TEMPI MIGLIORI', // BEST TIMES: "PERIODI MIGLIORI"
    43: 'TEMPI MIGLIORI DEL LIVELLO', // BEST TIMES FOR LEVEL (then the number): "PERIODI PER IL LIVELLO"
    46: 'INSERISCI IL TUO NOME', // ENTER YOUR NAME: "VOSTRO NOME" (your name)
    52: 'VOLUME DELLA MUSICA', // MUSIC VOLUME: "VOLUME DI MUSICA"
    53: 'GIOCATORE 1, SINISTRA:', // PLAYER 1, MOVE LEFT: "DI SINISTRA" (of left)
    54: 'GIOCATORE 1, DESTRA:',
    55: 'GIOCATORE 1, CADUTA RAPIDA:', // PLAYER 1, DROP: "GOCCIA PIÙ VELOCEMENTE" (a drop of water, faster)
    56: 'GIOCATORE 1, RUOTA 1:', // PLAYER 1, ROTATE 1: "RUOTI"
    57: 'GIOCATORE 1, RUOTA 2:',
    58: 'GIOCATORE 2, SINISTRA:',
    59: 'GIOCATORE 2, DESTRA:',
    60: 'GIOCATORE 2, CADUTA RAPIDA:',
    61: 'GIOCATORE 2, RUOTA 1:',
    62: 'GIOCATORE 2, RUOTA 2:',
    66: 'COMPLETATO', // COMPLETE: "COMPLETO" (full)
    67: 'ROUND', // ROUND: "ROTONDO" (round as in circular)
  },
};

/** language number -> corrected name in the language list (`Languages/lang.txt`) */
export const LANGUAGE_NAMES: Readonly<Record<number, string>> = {
  5: 'ESPAÑOL', // "ESPAÑOLA" (the feminine adjective)
};

/**
 * ROUND n COMPLETE, where the original puts strings 67 and 66 together (`${ROUND} ${n} ${COMPLETE}`) and the
 * language needs the word for complete to agree with its feminine word for round. `{n}` is the round's number.
 */
export const ROUND_COMPLETE: Readonly<Record<number, string>> = {
  4: 'MANCHE {n} ACHEVÉE', // "PARTIE 3 ACHEVÉ"
  5: 'RONDA {n} COMPLETADA', // "REDONDO 3 COMPLETO"
};

/** `translations`: ROUND n COMPLETE in `language`, or undefined where the original's way of putting it is right. */
export function roundCompleteText(language: number, n: number): string | undefined {
  return ROUND_COMPLETE[language]?.replace('{n}', String(n));
}

/**
 * The ABOUT screen of Capsule Reloaded (`reloadedTitle`): who the remake is made for, two lines, by language.
 */
export const OWNERS_NOTE: Readonly<Record<number, readonly [string, string]>> = {
  0: ['MADE FOR PEOPLE WHO OWN', 'A COPY OF THE ORIGINAL GAME'],
  1: ['TEHTY ALKUPERÄISEN PELIN', 'OMISTAJILLE'],
  2: ['GJORT FÖR DEM SOM ÄGER', 'EN KOPIA AV ORIGINALSPELET'],
  3: ['GEMACHT FÜR BESITZER EINER', 'KOPIE DES ORIGINALSPIELS'],
  4: ['FAIT POUR CEUX QUI ONT', 'UNE COPIE DU JEU ORIGINAL'],
  5: ['HECHO PARA QUIENES TIENEN', 'UNA COPIA DEL JUEGO ORIGINAL'],
  6: ['FATTO PER CHI POSSIEDE', 'UNA COPIA DEL GIOCO ORIGINALE'],
};
