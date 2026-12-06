// The visual gate of the modern menus: every screen and state, at the sizes the game is played on (TVs with a
// remote, laptops, phones held either way, tablets), in English and in the languages with the longest words, is
// opened, photographed and measured. It fails when anything leaves the screen, is cut by the box it sits in, is
// shortened with an ellipsis, spills out of its button or card, covers another control or text, is too small to
// tap on a touch screen or to read on a TV, cannot be reached with the arrows (remote, gamepad, keyboard), shows
// no focus ring, or is written in the game's pixel font scaled up (the menus use the display font).
//
// The pictures go to tmp/visual/<language>/<size>/<state>.png with a contact sheet, tmp/visual/index.html, to look
// at every screen side by side. `npx playwright test` runs a few sizes (portrait and landscape phones, a laptop, a
// TV); `npm run visual` runs them all (tools/dev/visual.ts).

import { expect, test, type Browser, type Page } from '@playwright/test';
import { mkdirSync, readdirSync, readFileSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

type Kind = 'tv' | 'keys' | 'touch';
interface Size {
  name: string;
  w: number;
  h: number;
  kind: Kind;
}

/** Every size the menus must look right on. */
const SIZES: Size[] = [
  { name: 'tv-1920x1080', w: 1920, h: 1080, kind: 'tv' },
  { name: 'tv-1280x720', w: 1280, h: 720, kind: 'tv' },
  // (a 1080p television's WebView at density 2: the size the TV app most often gets)
  { name: 'tv-960x540', w: 960, h: 540, kind: 'tv' },
  { name: 'laptop-1366x768', w: 1366, h: 768, kind: 'keys' },
  { name: 'laptop-1536x864', w: 1536, h: 864, kind: 'keys' },
  { name: 'desktop-1920x1080', w: 1920, h: 1080, kind: 'keys' },
  { name: 'phone-land-844x390', w: 844, h: 390, kind: 'touch' },
  { name: 'phone-land-915x412', w: 915, h: 412, kind: 'touch' },
  { name: 'phone-412x924', w: 412, h: 924, kind: 'touch' },
  { name: 'phone-390x844', w: 390, h: 844, kind: 'touch' },
  { name: 'phone-360x780', w: 360, h: 780, kind: 'touch' },
  { name: 'tablet-768x1024', w: 768, h: 1024, kind: 'touch' },
  { name: 'tablet-1024x768', w: 1024, h: 768, kind: 'touch' },
];
/** English, and the languages of the longest words and sentences. */
const LANGS = ['en', 'de', 'fi', 'fr'];

/** What the normal test run checks (the rest: npm run visual). */
const QUICK: [string, string][] = [
  ['phone-412x924', 'de'],
  ['phone-360x780', 'fi'],
  ['phone-land-844x390', 'de'],
  ['tv-1280x720', 'de'],
  ['laptop-1366x768', 'en'],
];
const FULL = !!process.env.VISUAL_FULL;
const OUT = 'tmp/visual';

interface C {
  page: {
    phase: string;
    menus: {
      screen: string;
      isOpen: boolean;
      askLeave: boolean;
      go(s: string): void;
      open(s: string, r?: unknown): void;
      redraw(): void;
      context(): { t(k: string, f?: Record<string, unknown>): string };
    } | null;
    lastInput: number;
    startLocal(s: unknown): void;
    openPause(): void;
    leaveMatch(): void;
    startDemo(): void;
    stopDemo(): void;
  };
  game: { skipIntro(): void; language: { setLanguage(i: number): void; current: number } };
}

// --------------------------------------------------------------------------------------------- the checks

interface AuditOptions {
  touch: boolean;
  /** the smallest text allowed (CSS pixels) */
  minFont: number;
}

/**
 * Everything wrong with the screen as it is now, measured in the page: one line per problem. (Runs in the
 * browser: no imports, no closures.)
 */
function audit(o: AuditOptions): string[] {
  const out: string[] = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const root = document.getElementById('menu-root')!;
  const T = 1.5;
  const name = (el: Element): string => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32);
    return `<${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}>${text ? ` "${text}"` : ''}`;
  };
  const shown = (el: Element): boolean => {
    if (!(el instanceof HTMLElement) && !(el instanceof SVGSVGElement)) return false;
    if (!el.getClientRects().length) return false;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || s.display === 'none' || Number(s.opacity) === 0) return false;
    for (let p: Element | null = el; p && p !== root; p = p.parentElement) if (Number(getComputedStyle(p).opacity) === 0) return false;
    return true;
  };
  const r4 = (r: DOMRect) => `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}`;
  /** the ancestors that cut what is in them, and how: 'x' (sideways), 'y', or 'scroll-y' (it scrolls) */
  const clippers = (el: Element): { el: HTMLElement; x: boolean; y: 'clip' | 'scroll' | '' }[] => {
    const list: { el: HTMLElement; x: boolean; y: 'clip' | 'scroll' | '' }[] = [];
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      if (p === root) break;
      const s = getComputedStyle(p);
      const x = s.overflowX !== 'visible';
      const y = s.overflowY === 'visible' ? '' : s.overflowY === 'auto' || s.overflowY === 'scroll' ? 'scroll' : 'clip';
      if (x || y) list.push({ el: p, x, y });
    }
    return list;
  };
  const scope = (() => {
    const m = root.querySelectorAll<HTMLElement>('.modal-wrap');
    return m.length ? m[m.length - 1] : root;
  })();
  // (a bug's frames are a strip in a window that shows one frame at a time: cut by design, ui.tsx Bug)
  const all = [...root.querySelectorAll('*')].filter((e) => !e.closest('svg') || e.tagName.toLowerCase() === 'svg').filter((e) => !e.classList.contains('menu-bg') && !e.classList.contains('bug-strip') && shown(e));

  // 1. the game's pixel font, scaled up: never in the modern menus
  const pix = root.querySelectorAll('img.ptext, .ptext-alt');
  if (pix.length) out.push(`pixel font: ${pix.length} text(s) in the game's font, e.g. ${name(pix[0])}`);

  // 2. out of the screen, or cut by a box
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const cl = clippers(el);
    const scrollsY = cl.some((c) => c.y === 'scroll');
    if (r.left < -T || r.right > vw + T) out.push(`off screen sideways: ${name(el)} at ${r4(r)} (screen ${vw} wide)`);
    else if (!scrollsY && (r.top < -T || r.bottom > vh + T)) out.push(`off screen: ${name(el)} at ${r4(r)} (screen ${vh} tall)`);
    for (const c of cl) {
      const b = c.el.getBoundingClientRect();
      // (an element partly scrolled out of a box that scrolls is fine; out of it sideways, or of a box that cuts, not)
      if (c.x && (r.left < b.left - T || r.right > b.right + T)) {
        out.push(`cut sideways by ${name(c.el)}: ${name(el)}`);
        break;
      }
      if (c.y === 'clip' && (r.top < b.top - T || r.bottom > b.bottom + T)) {
        out.push(`cut by ${name(c.el)}: ${name(el)}`);
        break;
      }
    }
  }

  // 3. texts: cut short (ellipsis, a box that hides the rest), spilling out of their button or card, too small,
  //    on top of each other
  const texts: { node: Text; el: HTMLElement; r: DOMRect }[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n as Text;
    if (!t.data.trim()) continue;
    const el = t.parentElement;
    if (!el || el.closest('svg') || el.closest('[aria-hidden="true"]') || !shown(el)) continue;
    // (under an open dialog: covered on purpose)
    if (!scope.contains(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(t);
    // (one box per line: a text on two lines is not on top of the one beside its first line)
    for (const r of range.getClientRects()) if (r.width >= 1 && r.height >= 1) texts.push({ node: t, el, r });
  }
  const seen = new Set<Element>();
  for (const { node, el, r } of texts) {
    const s = getComputedStyle(el);
    const px = parseFloat(s.fontSize);
    if (px < o.minFont - 0.05) out.push(`text too small: ${px.toFixed(1)}px < ${o.minFont}px: ${name(el)}`);
    // a box of its own around it (a background or a border): the text stays inside
    for (let p: HTMLElement | null = el; p && p !== root; p = p.parentElement) {
      const ps = getComputedStyle(p);
      // (a gradient drawn into the letters themselves is no box)
      if (ps.backgroundClip === 'text' || ps.webkitBackgroundClip === 'text') continue;
      const boxed = ps.backgroundImage !== 'none' || (ps.backgroundColor !== 'rgba(0, 0, 0, 0)' && ps.backgroundColor !== 'transparent') || parseFloat(ps.borderTopWidth) > 0.5;
      if (!boxed) continue;
      const b = p.getBoundingClientRect();
      if (r.left < b.left - T || r.right > b.right + T || r.top < b.top - T || r.bottom > b.bottom + T) {
        if (!seen.has(p)) out.push(`text spills out of ${name(p)}: "${node.data.trim().slice(0, 30)}"`);
        seen.add(p);
      }
      break;
    }
  }
  for (const el of all) {
    if (!(el instanceof HTMLElement)) continue;
    const s = getComputedStyle(el);
    if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    if (!el.textContent?.trim() || el.matches('.track, .cal-page')) continue;
    const scrolls = (s.overflowY === 'auto' || s.overflowY === 'scroll');
    if (el.scrollWidth > el.clientWidth + 1) out.push(`${s.textOverflow === 'ellipsis' ? 'text cut with an ellipsis' : 'content cut sideways'}: ${name(el)} (${el.scrollWidth} > ${el.clientWidth})`);
    else if (!scrolls && el.scrollHeight > el.clientHeight + 1) out.push(`content cut: ${name(el)} (${el.scrollHeight} > ${el.clientHeight} tall)`);
  }
  const clipTo = (r: DOMRect, el: Element) => {
    let left = r.left, right = r.right, top = r.top, bottom = r.bottom;
    for (const c of clippers(el)) {
      const b = c.el.getBoundingClientRect();
      if (c.x) (left = Math.max(left, b.left)), (right = Math.min(right, b.right));
      if (c.y) (top = Math.max(top, b.top)), (bottom = Math.min(bottom, b.bottom));
    }
    return { left, right, top, bottom };
  };
  const seenTexts = texts.map((x) => clipTo(x.r, x.el));
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      if (texts[i].node === texts[j].node) continue;
      const a = seenTexts[i];
      const b = seenTexts[j];
      const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (w > 3 && h > 3) {
        out.push(`texts on top of each other: "${texts[i].node.data.trim().slice(0, 24)}" and "${texts[j].node.data.trim().slice(0, 24)}"`);
      }
    }
  }

  /** the part of an element that can be seen: its box, less what the boxes it scrolls or is cut in hide */
  const seenRect = (el: Element): { left: number; right: number; top: number; bottom: number } | null => {
    const r = el.getBoundingClientRect();
    let left = r.left, right = r.right, top = r.top, bottom = r.bottom;
    for (const c of clippers(el)) {
      const b = c.el.getBoundingClientRect();
      if (c.x) {
        left = Math.max(left, b.left);
        right = Math.min(right, b.right);
      }
      if (c.y) {
        top = Math.max(top, b.top);
        bottom = Math.min(bottom, b.bottom);
      }
    }
    return right - left > 0 && bottom - top > 0 ? { left, right, top, bottom } : null;
  };

  // 4. controls on top of each other (or under the hints, the corner links, a title)
  const solid = [...scope.querySelectorAll<HTMLElement>('button, a[href], input, [tabindex="0"], .hints, .title-text, .logo, .home-foot')].filter(shown);
  for (let i = 0; i < solid.length; i++) {
    for (let j = i + 1; j < solid.length; j++) {
      const a = solid[i];
      const b = solid[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ra = seenRect(a);
      const rb = seenRect(b);
      if (!ra || !rb) continue;
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w > 3 && h > 3) out.push(`on top of each other: ${name(a)} and ${name(b)}`);
    }
  }

  // 5. touch screens: what is tapped is a finger wide
  if (o.touch) {
    for (const el of scope.querySelectorAll<HTMLElement>('button, a[href], input')) {
      if (!shown(el) || getComputedStyle(el).pointerEvents === 'none') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) out.push(`too small to tap: ${name(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
  }
  return [...new Set(out)];
}

/**
 * Cards side by side (players, the daily numbers, Options' 2008 cards, the main menu's tiles, the modes, key sets)
 * look alike: a part they share (a title, a setting's name and its value, a number) stands at the same height in
 * each, measured from the card's top. A card laid out otherwise than its neighbours (its value under its name
 * while theirs is beside it) fails.
 */
function rowsAlike(): string[] {
  const out: string[] = [];
  const root = document.getElementById('menu-root')!;
  const groups: { card: string; parts: string[] }[] = [
    { card: '.cards > .pcard:not(.empty)', parts: ['.pc-title', '.pc-dev', '.bot-face', '.btest', '.pc-pick'] },
    { card: '.daily-stats > .stat', parts: ['small', '.title-text'] },
    { card: '.choices2008 > .choice2008', parts: ['b', 'small', '.dot'] },
    { card: '.home-pair > .tile', parts: ['.tile-text > .title-text', '.tile-text > small'] },
    { card: '.mode-row > .mode', parts: ['.title-text', 'small'] },
    { card: '.sets > .set-card', parts: ['b', '.cluster'] },
  ];
  const shown = (e: Element) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const label = (e: Element) => (e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
  for (const g of groups) {
    const cards = [...root.querySelectorAll<HTMLElement>(g.card)].filter(shown);
    // rows: cards of one parent whose tops are level
    const rows: HTMLElement[][] = [];
    for (const c of cards) {
      const top = c.getBoundingClientRect().top;
      const row = rows.find((r) => r[0].parentElement === c.parentElement && Math.abs(r[0].getBoundingClientRect().top - top) < 3);
      if (row) row.push(c);
      else rows.push([c]);
    }
    for (const row of rows.filter((r) => r.length > 1)) {
      // a card's parts by name: a part and its place among its kind; a setting by what it sets
      const measure = (c: HTMLElement) => {
        const top = c.getBoundingClientRect().top;
        const m = new Map<string, number>();
        for (const sel of g.parts) [...c.querySelectorAll(sel)].filter(shown).forEach((e, i) => m.set(`${sel}#${i}`, e.getBoundingClientRect().top - top));
        for (const st of c.querySelectorAll('.setting')) {
          const l = st.querySelector('label');
          const v = st.querySelector('.stepper, .toggle, .title-text');
          if (!l || !v || !shown(l)) continue;
          m.set(`setting "${label(l)}"`, l.getBoundingClientRect().top - top);
          m.set(`value of "${label(l)}"`, v.getBoundingClientRect().top - top);
        }
        return m;
      };
      const ms = row.map(measure);
      const keys = new Set(ms.flatMap((m) => [...m.keys()]));
      for (const k of keys) {
        const at = ms.map((m) => m.get(k)).filter((v): v is number => v !== undefined);
        if (at.length < 2) continue;
        const spread = Math.max(...at) - Math.min(...at);
        if (spread > 4) out.push(`cards of one row not alike: ${k.replace(/#\d+$/, '')} in ${g.card} ${Math.round(spread)}px apart (${row.map((c) => label(c).slice(0, 12)).join(' | ')})`);
      }
    }
  }
  return out;
}

/**
 * The arrows (remote, gamepad, keyboard) from the focused control: every control of the screen (or of its open
 * dialog) is reached, each shows that it has the focus, and is on screen once it has it.
 */
function focusWalk(): string[] {
  const out: string[] = [];
  const root = document.getElementById('menu-root')!;
  root.classList.add('kbd');
  const modals = root.querySelectorAll<HTMLElement>('.modal-wrap');
  const scope = modals.length ? modals[modals.length - 1] : root;
  const name = (el: Element): string => {
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const text = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32);
    return `<${el.tagName.toLowerCase()}${cls ? '.' + cls : ''}>${text ? ` "${text}"` : ''}`;
  };
  const visible = (el: HTMLElement) => {
    if (!el.getClientRects().length) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none';
  };
  const items = [...scope.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"], input:not([disabled]), summary, a[href]')].filter(
    (e) => e.tabIndex >= 0 && visible(e) && !e.parentElement?.closest('[data-group]'),
  );
  if (!items.length) return out;
  const look = (el: HTMLElement) => {
    const s = getComputedStyle(el);
    return [s.boxShadow, s.outlineStyle, s.outlineColor, s.borderTopColor, s.backgroundColor, s.backgroundImage, s.color, s.transform].join('|');
  };
  // every control: a ring (its look changes with the focus), and on screen when focused
  for (const el of items) {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const before = look(el);
    el.focus();
    if (look(el) === before) out.push(`no focus ring: ${name(el)}`);
    const r = el.getBoundingClientRect();
    if (r.height <= window.innerHeight && (r.top < -1 || r.bottom > window.innerHeight + 1 || r.left < -1 || r.right > window.innerWidth + 1)) {
      out.push(`focused but off screen: ${name(el)}`);
    }
  }
  // the arrows reach every control from the first one
  const start = items.find((e) => e.hasAttribute('data-autofocus')) ?? items[0];
  const seen = new Set<HTMLElement>([start]);
  const queue = [start];
  const scrollers = () => [...root.querySelectorAll<HTMLElement>('*')].filter((e) => e.scrollHeight > e.clientHeight + 2).map((e) => e.scrollTop).join(',');
  while (queue.length) {
    const el = queue.shift()!;
    for (const key of ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft']) {
      el.focus();
      // (a text field focused by a click is being typed in, its caret takes Left / Right; Enter is done with it,
      // as when the arrows reach it)
      if (el instanceof HTMLInputElement) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      for (let k = 0; k < 40; k++) {
        const before = scrollers();
        (document.activeElement ?? el).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        if (document.activeElement !== el || scrollers() === before) break;
      }
      const now = document.activeElement as HTMLElement | null;
      if (now && items.includes(now) && !seen.has(now)) {
        seen.add(now);
        queue.push(now);
      }
    }
  }
  const missed = items.filter((e) => !seen.has(e));
  for (const el of missed) out.push(`not reached with the arrows: ${name(el)}`);
  start.focus();
  return out;
}

// --------------------------------------------------------------------------------------------- the states



async function settle(page: Page, ms = 250): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
  await page.waitForTimeout(ms);
  await page.evaluate(() => ((window as unknown as { __capsule: C }).__capsule.page.lastInput = performance.now()));
}

async function screenIs(page: Page, s: string): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => {
      const m = (window as unknown as { __capsule: C }).__capsule.page.menus;
      return m && m.isOpen ? m.screen : '';
    }), { timeout: 15_000 })
    .toBe(s);
}

async function go(page: Page, s: string): Promise<void> {
  await page.evaluate((s) => (window as unknown as { __capsule: C }).__capsule.page.menus!.go(s), s);
  await screenIs(page, s);
  await settle(page);
}

const LINEUP = 'capsule.modern.lineup';
/** the first player of each kind of screen: the touch buttons, the arrow keys, the TV's remote */
const FIRST: Record<Kind, string> = { touch: 'touch', keys: 'kb-arrows', tv: 'pad:0:TV remote' };

/** A line-up of `n` players: this device's first player, then bots. */
async function lineup(page: Page, n: number, opts: { played?: boolean; sameLevel?: boolean; kind: Kind }): Promise<void> {
  const first = FIRST[opts.kind];
  const players = [first, 'cpu1.1', 'cpu2.3', 'cpu3.0'].slice(0, n);
  const levels: Record<string, number> = opts.sameLevel === false ? { 'cpu1.1': 6 } : {};
  await page.evaluate(
    ([k, v]) => localStorage.setItem(k, v),
    [LINEUP, JSON.stringify({ players, levels, mode: 0, rounds: 2, sameDraw: false, played: !!opts.played, sameLevel: opts.sameLevel !== false, level: 3 })],
  );
}

async function result(page: Page, kind: '1p' | '1p-time' | '2p' | '3p' | '4p' | 'entry' | 'daily' | 'daily-not'): Promise<void> {
  // (from another screen: a result screen shown again would keep its earlier state)
  await go(page, 'home');
  await page.evaluate((kind) => {
    const c = (window as unknown as { __capsule: C }).__capsule;
    const m = c.page.menus!;
    const t = m.context().t;
    const n = kind === '2p' ? 2 : kind === '3p' ? 3 : kind === '4p' ? 4 : 1;
    const mode = kind === '1p-time' ? 1 : 0;
    const score = kind === 'entry' ? 9999999 : kind === '1p-time' ? 83456 : 12450;
    const raw = { score, level: 7, reached: 7, winner: n > 1 ? 1 : -1, wins: [1, 3, 0, 2].slice(0, n), reason: 'end', setup: { players: n, mode, levels: [7, 7, 7, 7].slice(0, n), roundsToWin: 3 } };
    const day = Math.floor(Date.now() / 86400000);
    const shown: Record<string, unknown> = {
      players: n,
      winner: n > 1 ? 1 : -1,
      scores: n === 1 ? [score] : [],
      rounds: raw.wins,
      level: 7,
      mode,
      names: Array.from({ length: n }, (_, i) => t('player', { n: i + 1 })),
      raw,
      recorded: kind !== 'entry',
    };
    if (kind === 'daily' || kind === 'daily-not') {
      const ms = kind === 'daily' ? 102370 : 0;
      shown.daily = { daily: { day, level: 7, seed: 1 }, ms, newBest: ms > 0, record: { day, best: 102370, attempts: 3, lastDay: day, streak: 4, ctl: '' } };
    }
    m.open('result', shown);
  }, kind);
  await screenIs(page, 'result');
  await settle(page);
}

interface Case {
  state: string;
  /** only on these kinds of screens */
  only?: Kind[];
  run(page: Page, size: Size): Promise<void>;
}

/** Every state of the menus, in an order that needs no reload between them. */
const CASES: Case[] = [
  { state: 'home', run: async (p) => go(p, 'home') },
  {
    state: 'home-again',
    run: async (p, s) => {
      await lineup(p, 2, { played: true, kind: s.kind });
      await go(p, 'options');
      await go(p, 'home');
    },
  },
  {
    state: 'home-leave',
    only: ['tv'],
    run: async (p) => {
      await p.evaluate(() => {
        const m = (window as unknown as { __capsule: C }).__capsule.page.menus!;
        m.askLeave = true;
        m.redraw();
      });
      await settle(p);
    },
  },
  {
    state: 'daily',
    run: async (p) => {
      await p.evaluate(() => {
        const m = (window as unknown as { __capsule: C }).__capsule.page.menus!;
        m.askLeave = false;
        localStorage.removeItem('capsule.modern.daily');
      });
      await go(p, 'home');
      await go(p, 'daily');
    },
  },
  {
    state: 'daily-played',
    run: async (p) => {
      await p.evaluate(() => {
        const day = Math.floor(Date.now() / 86400000);
        localStorage.setItem('capsule.modern.daily', JSON.stringify({ day, best: 102370, attempts: 3, lastDay: day, streak: 4, ctl: '' }));
      });
      await go(p, 'home');
      await go(p, 'daily');
    },
  },
  { state: 'daily-result', run: async (p) => result(p, 'daily') },
  { state: 'daily-result-not', run: async (p) => result(p, 'daily-not') },
  {
    state: 'local-1',
    run: async (p, s) => {
      await go(p, 'home');
      await lineup(p, 1, { kind: s.kind });
      await go(p, 'local');
    },
  },
  {
    state: 'local-picker',
    run: async (p) => {
      await p.locator('.pcard.join .btn.small').first().click();
      await settle(p);
    },
  },
  {
    state: 'local-2-own-levels',
    run: async (p, s) => {
      await p.locator('.modal-x').click();
      await go(p, 'home');
      await lineup(p, 2, { kind: s.kind, sameLevel: false });
      await go(p, 'local');
    },
  },
  {
    state: 'local-3',
    run: async (p, s) => {
      await go(p, 'home');
      await lineup(p, 3, { kind: s.kind });
      await go(p, 'local');
    },
  },
  {
    state: 'local-4',
    run: async (p, s) => {
      await go(p, 'home');
      await lineup(p, 4, { kind: s.kind });
      await go(p, 'local');
    },
  },
  { state: 'controls', run: async (p) => go(p, 'controls') },
  {
    state: 'controls-new-set',
    only: ['keys'],
    run: async (p) => {
      await p.locator('.topbar .topright .btn').first().click();
      await settle(p);
    },
  },
  {
    state: 'howto',
    run: async (p) => {
      if (await p.locator('.modal-x').count()) await p.locator('.modal-x').click();
      await go(p, 'howto');
      await settle(p, 600);
    },
  },
  { state: 'scores', run: async (p) => go(p, 'scores') },
  { state: 'options', run: async (p) => go(p, 'options') },
  { state: 'result-1p', run: async (p) => result(p, '1p') },
  { state: 'result-1p-time', run: async (p) => result(p, '1p-time') },
  { state: 'result-2p', run: async (p) => result(p, '2p') },
  { state: 'result-3p', run: async (p) => result(p, '3p') },
  { state: 'result-4p', run: async (p) => result(p, '4p') },
  { state: 'name-entry', run: async (p) => result(p, 'entry') },
  {
    state: 'online',
    run: async (p) => {
      await go(p, 'home');
      await go(p, 'online');
      await expect(p.locator('.create-panel .btn.primary')).toBeEnabled({ timeout: 20_000 });
      await settle(p, 400);
    },
  },
  {
    state: 'lobby-bot',
    run: async (p) => {
      await p.locator('.create-panel .btn.primary').click();
      await expect(p.locator('.code-big')).toHaveText(/^[A-Z0-9]{6}$/, { timeout: 30_000 });
      await p.locator('.pcard.join .add-bot').click();
      await expect(p.locator('.lobby .pcard:not(.empty)')).toHaveCount(2, { timeout: 10_000 });
      await settle(p, 400);
    },
  },
  {
    state: 'demo',
    run: async (p) => {
      await p.evaluate(() => {
        const c = (window as unknown as { __capsule: C }).__capsule;
        const m = c.page.menus!;
        // (out of the lobby and the online session first: the demo plays on the main menu only)
        m.go('home');
      });
      await p.evaluate(() => {
        const pg = (window as unknown as { __capsule: { page: { online: { lobby: { dispose(): void } | null; net: { close(): void } | null } } } }).__capsule.page;
        pg.online.lobby?.dispose();
        pg.online.lobby = null;
        pg.online.net?.close();
        pg.online.net = null;
      });
      await screenIs(p, 'home');
      await p.evaluate(() => (window as unknown as { __capsule: C }).__capsule.page.startDemo());
      await screenIs(p, 'demo');
      await settle(p, 800);
    },
  },
  {
    state: 'pause',
    run: async (p, s) => {
      await p.evaluate(() => (window as unknown as { __capsule: C }).__capsule.page.stopDemo());
      await screenIs(p, 'home');
      await p.evaluate((first) => {
        const pg = (window as unknown as { __capsule: C }).__capsule.page;
        pg.startLocal({ players: [first, 'cpu1.2'], mode: 0, levels: [3, 3], roundsToWin: 2, sameDraw: false });
      }, FIRST[s.kind]);
      await p.waitForTimeout(1200);
      await p.evaluate(() => (window as unknown as { __capsule: C }).__capsule.page.openPause());
      await screenIs(p, 'pause');
      await settle(p);
    },
  },
  {
    state: 'pause-leave',
    run: async (p) => {
      await p.locator('.pause-actions .btn.danger').click();
      await settle(p);
    },
  },
];

// --------------------------------------------------------------------------------------------- the run

async function openPage(browser: Browser, size: Size, lang: string): Promise<Page> {
  const touch = size.kind === 'touch';
  const ctx = await browser.newContext({
    viewport: { width: size.w, height: size.h },
    deviceScaleFactor: 1,
    isMobile: touch,
    hasTouch: touch,
    locale: lang === 'en' ? 'en-US' : `${lang}-${lang.toUpperCase()}`,
  });
  const page = await ctx.newPage();
  // a phone or tablet has no mouse: Chrome's emulation keeps the desktop's, which a real phone does not report
  if (touch) {
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (q: string) => {
        const m = real(q);
        if (!/any-pointer:\s*fine|any-hover:\s*hover|^\(hover:\s*hover\)/.test(q)) return m;
        return { matches: false, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } as MediaQueryList;
      };
    });
  }
  // the TV app: its host object, and its remote, which the app presents to the page as a gamepad (android/tv/tv.js)
  if (size.kind === 'tv') {
    await page.addInitScript(() => {
      (window as unknown as { AndroidHost: unknown }).AndroidHost = { exit() {} };
      const remote = {
        id: 'TV remote',
        index: 0,
        connected: true,
        mapping: 'standard',
        timestamp: 0,
        axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
        vibrationActuator: null,
      };
      Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [remote, null, null, null] });
    });
  }
  await page.goto('./?relay=local');
  await page.waitForFunction(() => !!(window as unknown as { __capsule?: C }).__capsule?.page);
  await page.evaluate(() => (window as unknown as { __capsule: C }).__capsule.game.skipIntro());
  await screenIs(page, 'home');
  // still pictures: no animation or transition halfway (the bugs show their first frame)
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }' });
  await settle(page, 400);
  return page;
}

/** The smallest text: readable from the sofa on a TV (1.5 % of its height), 12 pixels elsewhere. */
function minFont(size: Size): number {
  return size.kind === 'tv' ? Math.max(12, Math.round(size.h * 0.015 * 10) / 10) : 12;
}

function combos(): [Size, string][] {
  if (FULL) return SIZES.flatMap((s) => LANGS.map((l) => [s, l] as [Size, string]));
  return QUICK.map(([s, l]) => [SIZES.find((x) => x.name === s)!, l]);
}

test.describe.configure({ mode: 'parallel' });

for (const [size, lang] of combos()) {
  test(`menus at ${size.name} in ${lang}`, async ({ browser }) => {
    test.setTimeout(240_000);
    const dir = join(OUT, lang, size.name);
    mkdirSync(dir, { recursive: true });
    const page = await openPage(browser, size, lang);
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const report: Record<string, string[]> = {};
    for (const c of CASES) {
      if (c.only && !c.only.includes(size.kind)) continue;
      await c.run(page, size);
      await page.screenshot({ path: join(dir, `${c.state}.png`) });
      // what a scrolled screen hides below: a second picture, scrolled to its end
      const scrolled = await page.evaluate(() => {
        let any = false;
        for (const e of document.querySelectorAll<HTMLElement>('#menu-root *')) {
          const s = getComputedStyle(e);
          if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 8 && e.clientHeight > 80) {
            e.scrollTop = e.scrollHeight;
            any = true;
          }
        }
        return any;
      });
      if (scrolled) {
        await page.waitForTimeout(80);
        await page.screenshot({ path: join(dir, `${c.state}~end.png`) });
      }
      if (scrolled) {
        await page.evaluate(() => {
          for (const e of document.querySelectorAll<HTMLElement>('#menu-root *')) e.scrollTop = 0;
        });
      }
      const problems = await page.evaluate(audit, { touch: size.kind === 'touch', minFont: minFont(size) });
      problems.push(...(await page.evaluate(rowsAlike)));
      // the arrows: everywhere but the demo (nothing to press) and phones held upright with no keyboard
      if (c.state !== 'demo' && size.kind !== 'touch') problems.push(...(await page.evaluate(focusWalk)));
      if (size.kind === 'tv' && c.state !== 'demo') {
        const focused = await page.evaluate(() => {
          const a = document.activeElement;
          return !!a && a !== document.body && document.getElementById('menu-root')!.contains(a);
        });
        if (!focused) problems.push('nothing has the focus on a TV');
      }
      await page.evaluate(() => document.getElementById('menu-root')!.classList.remove('kbd'));
      report[c.state] = problems;
      expect.soft(problems, `${c.state} at ${size.name} in ${lang}`).toEqual([]);
    }
    writeFileSync(join(dir, 'report.json'), JSON.stringify(report, null, 1));
    expect(errors).toEqual([]);
    await page.context().close();
  });
}

/** The contact sheet: every state, every size side by side, with what was found. */
test.afterAll(() => {
  if (!existsSync(OUT)) return;
  const rows: string[] = [];
  const langs = readdirSync(OUT).filter((l) => statSync(join(OUT, l)).isDirectory());
  const states = CASES.map((c) => c.state);
  for (const lang of langs) {
    const sizes = SIZES.map((s) => s.name).filter((s) => existsSync(join(OUT, lang, s)));
    for (const state of states) {
      const cells: string[] = [];
      for (const s of sizes) {
        const file = `${lang}/${s}/${state}.png`;
        if (!existsSync(join(OUT, file))) continue;
        let probs: string[] = [];
        try {
          probs = (JSON.parse(readFileSync(join(OUT, lang, s, 'report.json'), 'utf8')) as Record<string, string[]>)[state] ?? [];
        } catch {
          /* not yet written */
        }
        const end = existsSync(join(OUT, `${lang}/${s}/${state}~end.png`)) ? ` <a href="${lang}/${s}/${state}~end.png">(end)</a>` : '';
        cells.push(
          `<figure class="${probs.length ? 'bad' : ''}"><a href="${file}"><img loading="lazy" src="${file}"></a><figcaption>${s}${end}${probs.length ? `<ul>${probs.map((p) => `<li>${p.replace(/</g, '&lt;')}</li>`).join('')}</ul>` : ''}</figcaption></figure>`,
        );
      }
      if (cells.length) rows.push(`<section><h2>${state} · ${lang}</h2><div class="row">${cells.join('')}</div></section>`);
    }
  }
  writeFileSync(
    join(OUT, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>Capsule Reloaded menus</title><style>body{background:#111;color:#ddd;font:13px system-ui;margin:16px}h2{font-size:15px;margin:24px 0 8px}.row{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start}figure{margin:0;max-width:320px}figure img{max-height:260px;max-width:320px;border:1px solid #444;display:block}figure.bad img{border:2px solid #e33}figcaption{margin-top:4px}ul{color:#f88;padding-left:16px;margin:4px 0}a{color:#8cf}</style><h1>Capsule Reloaded: the menus at every size</h1>${rows.join('')}`,
  );
});


