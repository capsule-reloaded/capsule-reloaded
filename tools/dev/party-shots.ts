// Pictures of 3 and 4 player games (src/game/play/partyGame.ts), to look at: GET READY, play, a field out of the
// round, the round's panel, the pause panel, the winner's panel, in several languages; and a picture between two
// frames with the falling capsules lifted.
//
//   node tools/dev/party-shots.ts [out-dir]          (default tmp/phase2/shots)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PAD } from '../../src/game/modern.ts';
import type { PartyGame } from '../../src/game/play/partyGame.ts';
import { PG_PLAYING } from '../../src/game/play/playground.ts';
import { toPng } from '../lib/node-host.ts';
import { Bots, modernApp } from './modern-kit.ts';

const out = process.argv[2] ?? join('tmp', 'phase2', 'shots');
mkdirSync(out, { recursive: true });

function shoot(name: string, surface: Parameters<typeof toPng>[0]): void {
  writeFileSync(join(out, `${name}.png`), toPng(surface));
  console.log(`${name}.png ${surface.width} x ${surface.height}`);
}

for (const [players, language] of [
  [4, 0],
  [3, 3],
  [4, 6],
  [4, 4],
] as const) {
  const tag = `p${players}-lang${language}`;
  const { app } = modernApp();
  app.setLanguage(language);
  app.startMatch({ players, mode: 0, levels: [3, 7, 12, 18].slice(0, players), roundsToWin: 2 });
  const none = new Uint8Array(4);
  for (let i = 0; i < 40; i++) app.stepPads(none);
  shoot(`${tag}-1-get-ready`, app.backBuffer);
  const g = app.state as PartyGame;
  for (let i = 0; i < 200 && g.dlgReady; i++) app.stepPads(i % 10 === 0 ? new Uint8Array([PAD.CONFIRM]) : none);
  const bots = new Bots(players, 21, { dropChance: 2 });
  let f = 0;
  for (; f < 700; f++) app.stepPads(bots.next(f));
  shoot(`${tag}-2-play`, app.backBuffer);
  // a picture between two frames, the falling capsules lifted as the screen shows them
  app.between.lifting = true;
  app.stepPads(bots.next(f++));
  const between = app.pictureBetween(0.5);
  console.log(`  lifts: ${app.between.lifts.length}, between frames: ${between !== app.backBuffer}`);
  shoot(`${tag}-3-between`, between);
  app.between.lifting = false;
  // particles: a part pops in the last field (its bugs' and parts' particles must leave from that field)
  if (players === 4 && language === 0) {
    const last = g.fields[players - 1];
    for (let i = 0; i < 4000 && !app.particles.particles.some((p) => p.life > 0.3); i++) {
      // a Flasher in the last field pops every part of a colour
      if (i % 600 === 0) last.pendingSpecial = 2;
      app.stepPads(bots.next(f++));
    }
    shoot(`${tag}-3b-particles`, app.backBuffer);
    const xs = app.particles.particles.filter((p) => p.life > 0).map((p) => Math.round(p.pos.x));
    console.log(`  particles x from ${Math.min(...xs)} to ${Math.max(...xs)} (last field: ${g.xs[players - 1]} to ${g.xs[players - 1] + 336})`);
  }
  // a field out of the round, then the round decided
  while (f < 20000 && !g.endedAs.some((e) => e !== 0)) app.stepPads(bots.next(f++));
  for (let i = 0; i < 30; i++) app.stepPads(bots.next(f++));
  shoot(`${tag}-4-one-out`, app.backBuffer);
  app.stepPads(new Uint8Array([PAD.BACK]));
  for (let i = 0; i < 40; i++) app.stepPads(none);
  shoot(`${tag}-5-pause`, app.backBuffer);
  app.stepPads(new Uint8Array([PAD.CONFIRM]));
  for (let i = 0; i < 40; i++) app.stepPads(none);
  while (f < 40000 && !g.dlgDone && !g.dlgOver) app.stepPads(bots.next(f++));
  for (let i = 0; i < 40; i++) app.stepPads(none);
  shoot(`${tag}-6-round`, app.backBuffer);
  // the next round, then the match is won (cleared fields, as the cheat key of the original does)
  for (let i = 0; i < 400 && g.dlgDone; i++) app.stepPads(i % 10 === 0 ? new Uint8Array([PAD.CONFIRM]) : none);
  for (let r = 0; r < 4 && !g.dlgOver; r++) {
    for (let i = 0; i < 600 && !(g.fields.every((x) => x.state === PG_PLAYING) && !g.dlgReady); i++) app.stepPads(i % 10 === 0 ? new Uint8Array([PAD.CONFIRM]) : none);
    const w = g.fields[players - 1];
    w.blueCount = w.redCount = w.yellowCount = 0;
    for (let i = 0; i < 60 && !g.dlgDone && !g.dlgOver; i++) app.stepPads(none);
    for (let i = 0; i < 40; i++) app.stepPads(none);
    if (g.dlgDone) for (let i = 0; i < 400 && g.dlgDone; i++) app.stepPads(i % 10 === 0 ? new Uint8Array([PAD.CONFIRM]) : none);
  }
  shoot(`${tag}-7-winner`, app.backBuffer);
}
