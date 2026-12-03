// The way back on the classic pages (`?classic`, `?2008`, the new menus' 2008 mode): a small button in the top right
// corner, over the picture's corner and faded until pointed at, to the new menus (which of the two classic pages the
// 2008 mode opens is a setting there, Options > Pure original). It shows while the game is in its menus only, never during play, and Ctrl+M goes to the
// new menus at any time. It is the page's, not the game's: the game's pictures and its input stay as they are.

import type { CapsuleApp } from '../game/app.ts';
import { STATE_MENU } from '../game/state.ts';

/** The labels, in the game's language order (English, Finnish, Swedish, German, French, Spanish, Italian). */
const LABELS: Record<'modern' | 'classic' | 'mode2008', readonly string[]> = {
  modern: ['New menus', 'Uudet valikot', 'Nya menyer', 'Neue Menüs', 'Nouveaux menus', 'Menús nuevos', 'Nuovi menu'],
  classic: ['Original menus', 'Alkuperäiset valikot', 'Originalmenyer', 'Originalmenüs', "Menus d'origine", 'Menús originales', 'Menu originali'],
  mode2008: ['2008 mode', '2008-tila', '2008-läge', '2008-Modus', 'Mode 2008', 'Modo 2008', 'Modalità 2008'],
};

const CSS = `
.mode-bar { position: fixed; top: max(8px, env(safe-area-inset-top)); right: max(8px, env(safe-area-inset-right)); z-index: 30;
  display: flex; gap: 6px; opacity: 0.5; transition: opacity 160ms ease; font: 700 13px/1 system-ui, 'Segoe UI', sans-serif; }
.mode-bar:hover, .mode-bar:focus-within { opacity: 1; }
.mode-bar[hidden] { display: none; }
.mode-bar a { display: inline-flex; align-items: center; gap: 5px; padding: 6px 11px; border-radius: 999px; text-decoration: none;
  color: #ffef7a; background: rgba(6, 16, 52, 0.86); border: 1px solid rgba(255, 230, 90, 0.45); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.5); cursor: pointer; }
.mode-bar a:hover, .mode-bar a:focus-visible { background: rgba(28, 64, 170, 0.95); color: #fff; outline: none; }
.mode-bar a.first { border-color: #ffd23a; }
`;

/** The page of another way to play: '' the new menus, 'classic' the original menus, '2008' the 2008 mode. */
function pageOf(query: string): string {
  return query ? `${location.pathname}?${query}` : location.pathname;
}

/** Puts the bar on a classic page (`original`: the 2008 mode). */
export function showModeBar(app: CapsuleApp, original: boolean): void {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const bar = document.createElement('nav');
  bar.className = 'mode-bar';
  bar.setAttribute('aria-label', 'other ways to play');
  // (`original` would pick the other classic page's link; the new menus' setting does that now)
  void original;
  const links: [keyof typeof LABELS, string][] = [['modern', '']];
  const anchors = links.map(([label, query], i) => {
    const a = document.createElement('a');
    a.href = pageOf(query);
    if (i === 0) a.className = 'first';
    bar.appendChild(a);
    return { a, label, first: i === 0 };
  });
  document.body.appendChild(bar);
  let lang = -1;
  const update = () => {
    const hide = app.state?.getId() !== STATE_MENU;
    if (bar.hidden !== hide) bar.hidden = hide;
    const l = app.language.current;
    if (l === lang) return;
    lang = l;
    for (const { a, label, first } of anchors) a.textContent = (first ? '↩ ' : '') + (LABELS[label][l] ?? LABELS[label][0]);
  };
  update();
  setInterval(update, 250);
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.code === 'KeyM') location.href = pageOf('');
  });
}
