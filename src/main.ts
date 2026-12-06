import dataHashes from 'virtual:capsule-data';
import { watchForUpdates } from './app/update.ts';
import { loadAssets, modernPage, Shell } from './platform/shell.ts';
import { mode2008On, mode2008Page, setMode2008 } from './platform/modes.ts';

const BASE = import.meta.env.BASE_URL + 'data/';

/** URL of a data file; production builds add the file's content hash (tools/build/versioning.ts). */
function dataUrl(path: string): string {
  const v = dataHashes[path];
  return v ? `${BASE}${path}?v=${v}` : BASE + path;
}

async function boot(): Promise<void> {
  // Options > 2008 mode on: the game opens in it (its corner button leads back and turns it off)
  if (modernPage() && mode2008On()) {
    location.replace(mode2008Page());
    return;
  }
  // in the 2008 mode (either page): the game remembers it, and opens in it again until Back to today
  const query = new URLSearchParams(location.search);
  if (query.has('classic') || query.has('2008')) setMode2008(true);
  // a page served from the browser's cache right after a release reloads before anything else
  watchForUpdates();
  const canvas = document.getElementById('game') as HTMLCanvasElement;
  const note = document.getElementById('boot');
  // the default page: the modern menus (loaded beside the game's files); `?classic` and `?2008` never load them
  const modern = modernPage() ? import('./menu/modernPage.ts') : null;
  const assets = await loadAssets(BASE, dataUrl, (done, total) => {
    if (note) note.textContent = done < total ? `Loading ${Math.round((done * 100) / total)} %` : '';
  });
  // (marks for tools/dev/tv-trace.ts: how long the start takes on a TV box)
  performance.mark('capsule:assets');
  const shell = new Shell(canvas, assets);
  const page = modern ? new (await modern).ModernPage(shell) : null;
  if (page) shell.driver = page;
  // the menus made before the intro starts (nothing moves yet): not in the middle of the intro, nor when it ends
  page?.prepare();
  // the Android TV app, tests and debugging reach the game through this
  (window as unknown as { __capsule: unknown }).__capsule = {
    shell,
    app: { audio: { unlock: () => shell.sound.unlock() } },
    game: shell.app,
    backMeans: () => shell.backMeans(),
    fingerprints: (run: Parameters<Shell['fingerprints']>[0]) => shell.fingerprints(run),
    // the modern page (tests, debugging): its menus, input and phase; null on the classic pages
    page,
  };
  // (the loading note stays until the game and its menus are made)
  note?.remove();
  shell.start();
  performance.mark('capsule:started');
}

boot().catch((e) => {
  console.error(e);
  const el = document.getElementById('boot');
  if (el) el.textContent = 'Error: ' + (e instanceof Error ? e.message : String(e));
});
