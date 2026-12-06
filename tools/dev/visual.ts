// The visual gate of the modern menus at every size and in every checked language (tests/e2e/visual-audit.spec.ts):
// 13 sizes (TVs, laptops, phones held either way, tablets) x 4 languages, every screen and state, four browsers
// at once (about 5 minutes). `npx playwright test` runs five of these combinations only.
//
//   npm run visual                 every combination
//   npm run visual -- -g 412x924   only those whose name matches (Playwright's own options pass through)
//
// The pictures and what was found: tmp/visual/index.html (one row per state, every size side by side).

import { spawnSync } from 'node:child_process';

const args = ['playwright', 'test', 'tests/e2e/visual-audit.spec.ts', '--workers=4', '--reporter=line', ...process.argv.slice(2)];
const r = spawnSync('npx', args, { stdio: 'inherit', shell: true, env: { ...process.env, VISUAL_FULL: '1' } });
console.log('\nThe pictures: tmp/visual/index.html');
process.exit(r.status ?? 1);
