// The corner bar of the classic pages (`?classic`, `?2008`: the 2008 mode): in the top right corner, while the game
// is in its menus only (never during play), the way back to the new menus and the 2008 mode's own choice, Pure
// original (which of the two pages it is), in the style of the new menus' 2008 mode button: an edge in the
// capsules' colours that keeps turning, and the menus' display font. Ctrl+M goes to the new menus at any time. It is
// the page's, not the game's: the game's pictures and its input stay as they are.

import type { CapsuleApp } from '../game/app.ts';
import { STATE_MENU } from '../game/state.ts';
import lilita from '../menu/fonts/lilita-one-latin.woff2';
import { pageOf, setPure2008, toNewMenus } from './modes.ts';

/** The labels, in the game's language order (English, Finnish, Swedish, German, French, Spanish, Italian). */
const LABELS: Record<'modern' | 'pure', readonly string[]> = {
  modern: ['New menus', 'Uudet valikot', 'Nya menyer', 'Neue Menüs', 'Nouveaux menus', 'Menús nuevos', 'Nuovi menu'],
  pure: ['Pure original', 'Puhdas alkuperäinen', 'Rena originalet', 'Reines Original', 'Original pur', 'Original puro', 'Originale puro'],
};

const CSS = `
@font-face { font-family: 'Lilita One'; src: url('${lilita}') format('woff2'); font-display: block; }
.mode-bar { position: fixed; top: max(10px, env(safe-area-inset-top)); right: max(12px, env(safe-area-inset-right)); z-index: 30;
  display: flex; align-items: center; gap: 10px; opacity: 0.72; transition: opacity 160ms ease;
  font: 400 17px/1 'Lilita One', system-ui, sans-serif; letter-spacing: 0.03em; }
.mode-bar:hover, .mode-bar:focus-within { opacity: 1; }
.mode-bar[hidden] { display: none; }
.mode-bar button { appearance: none; display: inline-flex; align-items: center; gap: 8px; padding: 7px 15px; border-radius: 11px;
  border: 2px solid transparent; color: #fff; font: inherit; letter-spacing: inherit; cursor: pointer;
  text-shadow: 0 0 8px rgba(255, 210, 58, 0.55); box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55);
  background: linear-gradient(#081338, #081338) padding-box, linear-gradient(90deg, #ff4a4a, #ffd23a, #3a8dff, #ff4a4a, #ffd23a) border-box;
  background-size: 100% 100%, 300% 100%; animation: mb-edge 6s linear infinite; transition: transform 120ms ease, box-shadow 160ms ease; }
.mode-bar button:hover, .mode-bar button:focus-visible { transform: translateY(-1px) scale(1.04); outline: none;
  box-shadow: 0 0 18px rgba(255, 74, 74, 0.5), 0 0 30px rgba(58, 141, 255, 0.35); }
.mode-bar .arrow { color: #ffd23a; }
.mode-bar .pure { animation: none; background: linear-gradient(#081338, #081338) padding-box, linear-gradient(90deg, #3a8dff, #8cc8ff) border-box; text-shadow: none; }
.mode-bar .sw { position: relative; width: 34px; height: 18px; border-radius: 9px; background: #26305a; box-shadow: inset 0 0 0 2px #3a4a80; transition: background 160ms ease; }
.mode-bar .sw::after { content: ''; position: absolute; top: 3px; left: 3px; width: 12px; height: 12px; border-radius: 50%; background: #cfd8ff; transition: left 160ms ease; }
.mode-bar .pure[aria-pressed='true'] .sw { background: #ffd23a; box-shadow: none; }
.mode-bar .pure[aria-pressed='true'] .sw::after { left: 19px; background: #fff; }
@keyframes mb-edge { from { background-position: 0 0, 0% 0; } to { background-position: 0 0, 150% 0; } }
@media (prefers-reduced-motion: reduce) { .mode-bar button { animation: none; } }
`;

/** Puts the bar on a classic page (`original`: `?2008`, the pure original). */
export function showModeBar(app: CapsuleApp, original: boolean): void {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const bar = document.createElement('nav');
  bar.className = 'mode-bar';
  bar.setAttribute('aria-label', 'the 2008 mode');

  const pure = document.createElement('button');
  pure.className = 'pure';
  pure.setAttribute('aria-pressed', String(original));
  const pureText = document.createElement('span');
  const sw = document.createElement('span');
  sw.className = 'sw';
  pure.append(pureText, sw);
  // the other page of the 2008 mode, kept as the setting
  pure.onclick = () => {
    setPure2008(!original);
    location.href = pageOf(original ? 'classic' : '2008');
  };

  const back = document.createElement('button');
  const arrow = document.createElement('span');
  arrow.className = 'arrow';
  arrow.textContent = '↩';
  const backText = document.createElement('span');
  back.append(arrow, backText);
  back.onclick = toNewMenus;

  // never focused: the game's Enter and Space must not press them after a click
  for (const b of [pure, back]) {
    b.tabIndex = -1;
    b.addEventListener('mousedown', (e) => e.preventDefault());
  }
  bar.append(pure, back);
  document.body.appendChild(bar);
  let lang = -1;
  const update = () => {
    const hide = app.state?.getId() !== STATE_MENU;
    if (bar.hidden !== hide) bar.hidden = hide;
    const l = app.language.current;
    if (l === lang) return;
    lang = l;
    pureText.textContent = LABELS.pure[l] ?? LABELS.pure[0];
    backText.textContent = LABELS.modern[l] ?? LABELS.modern[0];
  };
  update();
  setInterval(update, 250);
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.code === 'KeyM') toNewMenus();
  });
}
