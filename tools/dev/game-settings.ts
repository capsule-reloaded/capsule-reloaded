// Writes the Settings.dat files the game scripts start from (tools/ref/settings/game-*.dat):
//
//   node tools/dev/game-settings.ts
//
//   game-besttime.dat     best time of level 1 = 20 s and of level 2 = 8 s (time challenge: the warning tick of
//                         the last ten seconds, the laugh when the best time is passed)
//   game-bestscore.dat    best score 150 (a game passes it at once: the BEST SCORE line follows)
//
// Scripts that only need a later run (no language list first) use menu-default.dat (tools/dev/menu-gen.ts).

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Settings } from '../../src/game/settings.ts';
import { ROOT } from '../lib/node-host.ts';

const dir = join(ROOT, 'tools', 'ref', 'settings');
mkdirSync(dir, { recursive: true });

function save(name: string, change: (s: Settings) => void): void {
  const s = new Settings();
  change(s);
  writeFileSync(join(dir, name), s.save());
  console.log('wrote', name);
}

save('game-besttime.dat', (s) => {
  s.setU32(s.timeOffset(1, 0), 20000);
  s.setU32(s.timeOffset(2, 0), 8000);
});

save('game-bestscore.dat', (s) => {
  s.setU32(s.scoreOffset(0), 150);
});
