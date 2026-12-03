// How to play: the rules in a few lines beside a small field that plays with the game's own pictures. It plays by
// itself (a simple computer player) until somebody touches their controls: then the capsule is theirs, with
// whatever keyboard set, gamepad or remote they hold. Lines of four go, bugs die as in the game, and a cleared
// field starts again with more bugs.

import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useMenu, type MenuContext } from './ctx.ts';
import { Hints, Panel, PixelText, TopBar } from './ui.tsx';
import { GamepadArt, Legend } from './controller.tsx';
import { KeyCluster } from './players.tsx';
import { BUG_DIE, BUG_IDLE, type MenuArt } from './art.ts';
import { availableSets } from '../input/sets.ts';
import { PAD_CCW, PAD_CW, PAD_DOWN, PAD_LEFT, PAD_RIGHT } from '../input/bits.ts';

const W = 8;
const H = 13;
const CELL = 24;
/** capsule piece frames by colour row: top, right end, bottom, left end, single, then popping */
const TOP = 0;
const RIGHT_END = 1;
const BOTTOM = 2;
const LEFT_END = 3;
const SINGLE = 4;

interface Cell {
  colour: number;
  bug: boolean;
  /** the other half of the capsule: direction 0 none, 1 right, 2 down, 3 left, 4 up */
  link: number;
  /** popping (seconds since), or 0 */
  pop: number;
  phase: number;
}

interface Piece {
  x: number;
  y: number;
  /** 0: second half to the right, 1: above, 2: to the left, 3: below */
  rot: number;
  a: number;
  b: number;
}

const DX = [1, 0, -1, 0];
const DY = [0, -1, 0, 1];

class MiniGame {
  grid: (Cell | null)[] = [];
  piece: Piece | null = null;
  fall = 0;
  bugs = 4;
  clearing = 0;
  won = 0;
  time = 0;
  /** the computer plays until a player touches their controls */
  auto = true;
  idle = 0;
  private plan: { rot: number; x: number } | null = null;
  private planStep = 0;

  constructor() {
    this.reset();
  }

  at(x: number, y: number): Cell | null {
    return x < 0 || x >= W || y < 0 || y >= H ? null : this.grid[y * W + x];
  }

  free(x: number, y: number): boolean {
    return x >= 0 && x < W && y < H && (y < 0 || !this.grid[y * W + x]);
  }

  reset(): void {
    this.grid = Array.from({ length: W * H }, () => null);
    let placed = 0;
    while (placed < this.bugs) {
      const x = Math.floor(Math.random() * W);
      const y = H - 1 - Math.floor(Math.random() * 6);
      if (this.grid[y * W + x]) continue;
      this.grid[y * W + x] = { colour: Math.floor(Math.random() * 3), bug: true, link: 0, pop: 0, phase: Math.random() * 10 };
      placed++;
    }
    this.piece = null;
    this.won = 0;
    this.spawn();
  }

  spawn(): void {
    const p: Piece = { x: 3, y: 0, rot: 0, a: Math.floor(Math.random() * 3), b: Math.floor(Math.random() * 3) };
    if (!this.fits(p)) {
      this.reset();
      return;
    }
    this.piece = p;
    this.fall = 0;
    this.plan = null;
  }

  fits(p: Piece): boolean {
    return this.free(p.x, p.y) && this.free(p.x + DX[p.rot], p.y + DY[p.rot]);
  }

  move(dx: number): void {
    const p = this.piece;
    if (!p) return;
    const q = { ...p, x: p.x + dx };
    if (this.fits(q)) this.piece = q;
  }

  turn(d: number): void {
    const p = this.piece;
    if (!p) return;
    const q = { ...p, rot: (p.rot + d + 4) % 4 };
    // as in the game, a capsule that cannot turn where it is tries one cell to the left
    if (this.fits(q)) this.piece = q;
    else if (this.fits({ ...q, x: q.x - 1 })) this.piece = { ...q, x: q.x - 1 };
  }

  /** One step down; the capsule lands when it cannot. */
  down(): void {
    const p = this.piece;
    if (!p) return;
    const q = { ...p, y: p.y + 1 };
    if (this.fits(q)) {
      this.piece = q;
      return;
    }
    const bx = p.x + DX[p.rot];
    const by = p.y + DY[p.rot];
    const linkA = [1, 4, 3, 2][p.rot];
    const linkB = [3, 2, 1, 4][p.rot];
    if (p.y >= 0) this.grid[p.y * W + p.x] = { colour: p.a, bug: false, link: by >= 0 ? linkA : 0, pop: 0, phase: 0 };
    if (by >= 0) this.grid[by * W + bx] = { colour: p.b, bug: false, link: p.y >= 0 ? linkB : 0, pop: 0, phase: 0 };
    this.piece = null;
    this.settle();
  }

  /** Lines of four or more go; what they held falls; then the next capsule. */
  private settle(): void {
    const kill = new Set<number>();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const c = this.at(x, y);
        if (!c) continue;
        for (const [dx, dy] of [[1, 0], [0, 1]]) {
          let n = 1;
          while (this.at(x + dx * n, y + dy * n)?.colour === c.colour) n++;
          if (n >= 4) for (let k = 0; k < n; k++) kill.add((y + dy * k) * W + x + dx * k);
        }
      }
    }
    if (kill.size) {
      for (const i of kill) this.grid[i]!.pop = 0.0001;
      this.clearing = 0.45;
    } else this.spawn();
  }

  private gravity(): boolean {
    let moved = false;
    for (let y = H - 2; y >= 0; y--) {
      for (let x = 0; x < W; x++) {
        const c = this.at(x, y);
        if (!c || c.bug) continue;
        if (c.link === 1 || c.link === 3) {
          // a lying capsule falls when both halves can
          const ox = x + (c.link === 1 ? 1 : -1);
          if (c.link === 3) continue;
          if (!this.at(x, y + 1) && !this.at(ox, y + 1)) {
            this.grid[(y + 1) * W + x] = c;
            this.grid[(y + 1) * W + ox] = this.at(ox, y);
            this.grid[y * W + x] = null;
            this.grid[y * W + ox] = null;
            moved = true;
          }
        } else if (!this.at(x, y + 1)) {
          this.grid[(y + 1) * W + x] = c;
          this.grid[y * W + x] = null;
          moved = true;
        }
      }
    }
    return moved;
  }

  update(dt: number, edges: number, held: number): void {
    this.time += dt;
    if (edges) {
      this.auto = false;
      this.idle = 0;
    } else if (!held) this.idle += dt;
    if (this.idle > 8) this.auto = true;
    if (this.won > 0) {
      this.won -= dt;
      if (this.won <= 0) {
        this.bugs = this.bugs >= 10 ? 4 : this.bugs + 2;
        this.reset();
      }
      return;
    }
    if (this.clearing > 0) {
      for (const c of this.grid) if (c && c.pop) c.pop += dt;
      this.clearing -= dt;
      if (this.clearing <= 0) {
        this.grid = this.grid.map((c) => (c && c.pop ? null : c));
        // a half whose other half went is a single piece now
        for (let i = 0; i < this.grid.length; i++) {
          const c = this.grid[i];
          if (!c || !c.link) continue;
          const x = i % W;
          const y = Math.floor(i / W);
          const o = this.at(x + [0, 1, 0, -1, 0][c.link], y + [0, 0, 1, 0, -1][c.link]);
          if (!o || o.bug) c.link = 0;
        }
        this.fall = 0;
        this.clearing = -1;
      }
      return;
    }
    if (this.clearing < 0) {
      this.fall += dt;
      if (this.fall > 0.08) {
        this.fall = 0;
        if (!this.gravity()) {
          this.clearing = 0;
          if (!this.grid.some((c) => c?.bug)) {
            this.won = 2.2;
            return;
          }
          this.settle();
        }
      }
      return;
    }
    const p = this.piece;
    if (!p) return;
    if (this.auto) this.autoplay(dt);
    else {
      if (edges & PAD_LEFT) this.move(-1);
      if (edges & PAD_RIGHT) this.move(1);
      if (edges & PAD_CCW) this.turn(1);
      if (edges & PAD_CW) this.turn(-1);
    }
    this.fall += dt * (held & PAD_DOWN && !this.auto ? 12 : 1);
    if (this.fall > 0.55) {
      this.fall = 0;
      this.down();
    }
  }

  /** The computer's move: the place where the capsule's colours meet the most of their own. */
  private autoplay(dt: number): void {
    const p = this.piece!;
    if (!this.plan) {
      let best = -Infinity;
      for (let rot = 0; rot < 4; rot++) {
        for (let x = 0; x < W; x++) {
          let q: Piece = { ...p, rot, x };
          if (!this.fits(q)) continue;
          while (this.fits({ ...q, y: q.y + 1 })) q = { ...q, y: q.y + 1 };
          const score = this.rate(q) + Math.random() * 0.5;
          if (score > best) {
            best = score;
            this.plan = { rot, x };
          }
        }
      }
      this.planStep = 0;
    }
    this.planStep += dt;
    if (this.planStep < 0.16) return;
    this.planStep = 0;
    const plan = this.plan;
    if (!plan) return;
    if (p.rot !== plan.rot) this.turn(1);
    else if (p.x < plan.x) this.move(1);
    else if (p.x > plan.x) this.move(-1);
    else this.fall += 0.3;
  }

  private rate(q: Piece): number {
    let s = q.y * 0.3;
    const halves: [number, number, number][] = [[q.x, q.y, q.a], [q.x + DX[q.rot], q.y + DY[q.rot], q.b]];
    for (const [x, y, colour] of halves) {
      for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) {
        const c = this.at(x + dx, y + dy);
        if (!c) continue;
        if (c.colour === colour) s += c.bug ? 4 : 2;
        else s -= 1.5;
      }
    }
    if (q.a === q.b && q.rot % 2 === 1) s += 1;
    return s;
  }

  draw(ctx: CanvasRenderingContext2D, art: MenuArt): void {
    ctx.clearRect(0, 0, W * CELL, H * CELL);
    const piece = (colour: number, frame: number, x: number, y: number, scale = 1) => {
      const s = CELL * scale;
      ctx.drawImage(art.capsules, frame * 24, colour * 24, 24, 24, x * CELL + (CELL - s) / 2, y * CELL + (CELL - s) / 2, s, s);
    };
    const BUG_SHEET = [0, 1, 2];
    for (let i = 0; i < this.grid.length; i++) {
      const c = this.grid[i];
      if (!c) continue;
      const x = i % W;
      const y = Math.floor(i / W);
      if (c.bug) {
        const frames = c.pop ? BUG_DIE : BUG_IDLE;
        const n = c.pop ? Math.min(frames.length - 1, Math.floor(c.pop * 16)) : pingPong(Math.floor((this.time + c.phase) * 14), frames.length);
        const f = frames[n];
        ctx.drawImage(art.bugs[BUG_SHEET[c.colour]], (f % 10) * 40, Math.floor(f / 10) * 40, 40, 40, x * CELL - 2, y * CELL - 2, CELL + 4, CELL + 4);
      } else if (c.pop) piece(c.colour, Math.min(8, 5 + Math.floor(c.pop * 9)), x, y);
      else piece(c.colour, [SINGLE, LEFT_END, TOP, RIGHT_END, BOTTOM][c.link], x, y);
    }
    const p = this.piece;
    if (p) {
      const bx = p.x + DX[p.rot];
      const by = p.y + DY[p.rot];
      const fa = [LEFT_END, BOTTOM, RIGHT_END, TOP][p.rot];
      const fb = [RIGHT_END, TOP, LEFT_END, BOTTOM][p.rot];
      if (p.y >= 0) piece(p.a, fa, p.x, p.y);
      if (by >= 0) piece(p.b, fb, bx, by);
    }
  }
}

function pingPong(i: number, n: number): number {
  const p = 2 * n - 2;
  const k = ((i % p) + p) % p;
  return k < n ? k : p - k;
}

/** The little field, played by the computer or by anybody's controls. */
function Field(): JSX.Element {
  const ctx = useMenu() as MenuContext;
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState({ auto: true, won: false });
  useEffect(() => {
    const game = new MiniGame();
    let raf = 0;
    let last = 0;
    let prev = 0;
    const sets = availableSets(ctx.prefs, true, false);
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      let held = 0;
      for (const s of sets) held |= ctx.reader.liveBits(s);
      const edges = held & ~prev;
      prev = held;
      game.update(dt, edges & (PAD_LEFT | PAD_RIGHT | PAD_CCW | PAD_CW | PAD_DOWN), held);
      const c = ref.current?.getContext('2d');
      if (c) {
        c.imageSmoothingEnabled = false;
        game.draw(c, ctx.art);
      }
      const s = { auto: game.auto, won: game.won > 0 };
      setState((o) => (o.auto === s.auto && o.won === s.won ? o : s));
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div class="mini">
      <div class="mini-jar panel frame-blue">
        <canvas ref={ref} width={W * CELL} height={H * CELL} />
        {state.won && (
          <div class="mini-won">
            <PixelText text={ctx.t('wellDone').toUpperCase()} tone="gold" size={1.6} />
          </div>
        )}
      </div>
      <div class={`mini-who ${state.auto ? 'auto' : 'you'}`}>{state.auto ? `▶ ${ctx.t('demo')}` : ''}</div>
      <div class="mini-try">{ctx.t('tryIt')}</div>
    </div>
  );
}

export function HowTo(): JSX.Element {
  const ctx = useMenu();
  const { t, game, prefs } = ctx;
  const first = prefs.find('kb-arrows');
  return (
    <div class="screen howto">
      <TopBar title={t('howto')} />
      <div class="body howto-body">
        <div class="howto-text" tabIndex={0} data-scroller="">
          <Panel title={t('goal')}>
            <p>{t('goalText')}</p>
          </Panel>
          <Panel title={t('movesTitle')}>
            <div class="moves">
              {ctx.keyboards && first && <KeyCluster keys={first.keys!} />}
              <GamepadArt id="" name="" />
            </div>
            <Legend />
          </Panel>
          <Panel title={t('versus')}>
            <p>{t('versusText')}</p>
            <p>{t('specialsText')}</p>
            <p>
              <b>{game(32)}</b> · {t('timeText')}
            </p>
          </Panel>
        </div>
        <Field />
      </div>
      <Hints />
    </div>
  );
}
