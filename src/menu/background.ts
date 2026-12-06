// The live background of the modern menus, drawn from the game's own pictures: one of its four backgrounds,
// tinted the dark blue of the original's menus and slowly travelling (the next one fades in now and then), the
// game's capsules falling and turning as they do in a field, now and then popping as a line does, and a row of
// bugs watching from the bottom. Never a screenshot: everything moves, at the screen's refresh rate, and costs
// little (an internal picture of at most 1280 x 720, scaled by the browser). The picture and its veil, which move a
// few pixels a second, are drawn 15 times a second into a picture of their own, laid under the rest at every
// frame (drawing them at every frame was too much for a TV box's graphics; a fifteenth of a second of their slow
// travel is a fifth of a pixel).

import type { MenuArt } from './art.ts';
import { BUG_IDLE, BUG_LAUGH } from './art.ts';

interface Falling {
  x: number;
  y: number;
  /** pixels per second */
  vy: number;
  vx: number;
  /** sprite of capsules_next (0..5) */
  kind: number;
  /** quarter turns done, and the turn in progress (0..1) */
  turns: number;
  turning: number;
  nextTurn: number;
  scale: number;
  alpha: number;
  /** 0 falling, > 0 popping (seconds since) */
  pop: number;
  popAt: number;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  colour: string;
  size: number;
}

interface Watcher {
  colour: number;
  x: number;
  phase: number;
  speed: number;
  laughUntil: number;
}

const POP_COLOURS = ['#5fa8ff', '#ff5050', '#ff5050', '#ffd84a', '#ffd84a', '#ffd84a'];

export class MenuBackground {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly art: MenuArt;
  private readonly tinted: HTMLCanvasElement[];
  private raf = 0;
  private last = 0;
  private time = 0;
  private falling: Falling[] = [];
  private sparks: Spark[] = [];
  private watchers: Watcher[] = [];
  private frameIndex = 0;
  private frameSince = 0;
  private w = 0;
  private h = 0;
  /** the picture and its veil (`drawBack`), and how long ago they were drawn (seconds) */
  private readonly back: HTMLCanvasElement;
  private readonly backCtx: CanvasRenderingContext2D;
  private backAge = Infinity;
  /** quiet: a screen with a lot to read (fewer capsules, darker) */
  quiet = false;
  private quietness = 0;

  constructor(art: MenuArt) {
    this.art = art;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'menu-bg';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.ctx = this.canvas.getContext('2d', { alpha: false })!;
    this.back = document.createElement('canvas');
    this.backCtx = this.back.getContext('2d', { alpha: false })!;
    this.tinted = art.frames.map((f) => {
      const c = document.createElement('canvas');
      c.width = f.width;
      c.height = f.height;
      const x = c.getContext('2d')!;
      x.drawImage(f, 0, 0);
      x.globalCompositeOperation = 'multiply';
      x.fillStyle = '#2c4f9e';
      x.fillRect(0, 0, c.width, c.height);
      x.globalCompositeOperation = 'screen';
      x.fillStyle = '#060d26';
      x.fillRect(0, 0, c.width, c.height);
      return c;
    });
    this.frameIndex = Math.floor(Math.random() * this.tinted.length);
    for (let i = 0; i < 5; i++) this.watchers.push({ colour: i % 3, x: 0, phase: Math.random() * 10, speed: 14 + Math.random() * 8, laughUntil: 0 });
  }

  start(): void {
    if (this.raf) return;
    this.last = 0;
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0;
      this.last = now;
      this.update(dt);
      this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private resize(): void {
    const s = Math.min(1, 1280 / window.innerWidth, 720 / window.innerHeight);
    const w = Math.max(320, Math.round(window.innerWidth * s));
    const h = Math.max(180, Math.round(window.innerHeight * s));
    if (w === this.w && h === this.h) return;
    this.w = this.canvas.width = this.back.width = w;
    this.h = this.canvas.height = this.back.height = h;
    this.backAge = Infinity;
  }

  private spawn(top: boolean): void {
    const u = this.h / 360;
    const depth = Math.random();
    this.falling.push({
      x: Math.random() * this.w,
      y: top ? -40 * u : Math.random() * this.h,
      vy: (14 + depth * 26) * u,
      vx: (Math.random() - 0.5) * 4 * u,
      kind: Math.floor(Math.random() * 6),
      turns: Math.floor(Math.random() * 4),
      turning: 1,
      nextTurn: 1 + Math.random() * 4,
      scale: (0.28 + depth * 0.5) * u,
      alpha: 0.18 + depth * 0.55,
      pop: 0,
      popAt: Math.random() < 0.35 ? 2 + Math.random() * 10 : Infinity,
    });
  }

  private burst(x: number, y: number, kind: number, scale: number): void {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (30 + Math.random() * 80) * scale;
      this.sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30 * scale, life: 0.6 + Math.random() * 0.5, colour: POP_COLOURS[kind], size: (2 + Math.random() * 2) * scale });
    }
  }

  private update(dt: number): void {
    this.resize();
    this.time += dt;
    this.quietness += ((this.quiet ? 1 : 0) - this.quietness) * Math.min(1, dt * 3);
    const want = Math.round(((this.w * this.h) / 42000) * (this.quiet ? 0.6 : 1));
    if (!this.falling.length) for (let i = 0; i < want; i++) this.spawn(false);
    while (this.falling.length < want) this.spawn(true);
    for (const f of this.falling) {
      if (f.pop > 0) {
        f.pop += dt;
        continue;
      }
      f.y += f.vy * dt;
      f.x += f.vx * dt;
      f.nextTurn -= dt;
      if (f.turning < 1) f.turning = Math.min(1, f.turning + dt * 6);
      if (f.nextTurn <= 0) {
        f.turns = (f.turns + (Math.random() < 0.5 ? 1 : 3)) % 4;
        f.turning = 0;
        f.nextTurn = 1.5 + Math.random() * 4;
      }
      f.popAt -= dt;
      if (f.popAt <= 0 && f.y > 0 && f.y < this.h * 0.8) {
        f.pop = dt;
        this.burst(f.x, f.y, f.kind, f.scale);
      }
    }
    this.falling = this.falling.filter((f) => (f.pop > 0 ? f.pop < 0.45 : f.y < this.h + 60) && (this.falling.length <= want + 4 || f.y > 0));
    for (const s of this.sparks) {
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.vy += 160 * dt * (this.h / 360);
      s.life -= dt;
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    this.frameSince += dt;
    this.backAge += dt;
    for (const b of this.watchers) {
      b.phase += dt;
      if (b.laughUntil < this.time && Math.random() < dt / 9) b.laughUntil = this.time + 2.2;
    }
  }

  /** The background picture, travelling (the next one fades in every 20 seconds), and the veil over it. */
  private drawBack(): void {
    const { backCtx: ctx, w, h } = this;
    ctx.imageSmoothingEnabled = true;
    const PERIOD = 20;
    const fadeIn = Math.min(1, Math.max(0, (this.frameSince - (PERIOD - 2.5)) / 2.5));
    this.drawFrame(this.frameIndex, this.frameSince, 1);
    if (fadeIn > 0) this.drawFrame((this.frameIndex + 1) % this.tinted.length, this.frameSince - PERIOD, fadeIn);
    if (this.frameSince >= PERIOD) {
      this.frameIndex = (this.frameIndex + 1) % this.tinted.length;
      this.frameSince -= PERIOD;
    }
    // a dark veil, darker on screens with much to read
    const g = ctx.createRadialGradient(w * 0.5, h * 0.42, h * 0.2, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
    g.addColorStop(0, `rgba(4,10,32,${0.5 + this.quietness * 0.25})`);
    g.addColorStop(1, `rgba(2,5,18,${0.88 + this.quietness * 0.08})`);
    ctx.globalAlpha = 1;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  private draw(): void {
    const { ctx, w, h } = this;
    // the picture and its veil: 15 times a second
    if (this.backAge >= 1 / 15) {
      this.backAge = 0;
      this.drawBack();
    }
    ctx.globalAlpha = 1;
    ctx.drawImage(this.back, 0, 0);
    // capsules
    ctx.imageSmoothingEnabled = false;
    const sheet = this.art.capsulesNext;
    for (const f of this.falling) {
      const pop = f.pop > 0 ? f.pop / 0.45 : 0;
      ctx.save();
      ctx.globalAlpha = f.alpha * (1 - pop) * (1 - this.quietness * 0.45);
      ctx.translate(f.x, f.y);
      const ease = 1 - Math.pow(1 - f.turning, 3);
      const prev = f.turning < 1 ? f.turns - 1 : f.turns;
      ctx.rotate(((prev + (f.turning < 1 ? ease : 0)) * Math.PI) / 2);
      const s = f.scale * (1 + pop * 0.6);
      ctx.scale(s, s);
      ctx.drawImage(sheet, (f.kind % 3) * 60, Math.floor(f.kind / 3) * 32, 60, 32, -30, -16, 60, 32);
      ctx.restore();
    }
    for (const s of this.sparks) {
      ctx.globalAlpha = Math.min(1, s.life * 2) * 0.9;
      ctx.fillStyle = s.colour;
      ctx.fillRect(s.x - s.size / 2, s.y - s.size / 2, s.size, s.size);
    }
    // bugs watching from the bottom edge
    const u = h / 360;
    const size = 40 * u * 0.95;
    const gap = w / (this.watchers.length + 1);
    this.watchers.forEach((b, i) => {
      const laughing = b.laughUntil > this.time;
      const frames = laughing ? BUG_LAUGH : BUG_IDLE;
      const n = laughing ? Math.floor(((this.time * 18) % frames.length + frames.length) % frames.length) : pingPong(Math.floor(b.phase * b.speed), frames.length);
      const frame = frames[n];
      const bob = Math.sin(b.phase * 1.3 + i) * 3 * u;
      const x = gap * (i + 1) - size / 2 + Math.sin(b.phase * 0.4 + i * 2) * gap * 0.18;
      const y = h - size * 0.7 + bob;
      ctx.globalAlpha = 0.9 - this.quietness * 0.5;
      ctx.drawImage(this.art.bugs[b.colour], (frame % 10) * 40, Math.floor(frame / 10) * 40, 40, 40, x, y, size, size);
    });
    ctx.globalAlpha = 1;
  }

  private drawFrame(index: number, t: number, alpha: number): void {
    const { backCtx: ctx, w, h } = this;
    const pic = this.tinted[index];
    // cover the screen, zooming in slowly and drifting
    const base = Math.max(w / pic.width, h / pic.height);
    const zoom = base * (1.08 + 0.06 * Math.sin((t + index * 7) * 0.05));
    const dw = pic.width * zoom;
    const dh = pic.height * zoom;
    const dx = (w - dw) / 2 + Math.sin((t + index * 3) * 0.07) * (dw - w) * 0.4;
    const dy = (h - dh) / 2 + Math.cos((t + index * 5) * 0.05) * (dh - h) * 0.4;
    ctx.globalAlpha = alpha;
    ctx.drawImage(pic, dx, dy, dw, dh);
  }
}

function pingPong(i: number, n: number): number {
  const p = 2 * n - 2;
  const k = ((i % p) + p) % p;
  return k < n ? k : p - k;
}
