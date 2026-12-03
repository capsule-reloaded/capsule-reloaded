// CDieselParticleEmitter of the original's engine (spec: engine-graphics, section 6), in the one mode the
// game uses (mode 0: dots drawn with Surface.plotShape). Each particle draws ten random numbers, in the
// original's order.

import { between, Track } from './between.ts';
import { MEMENTO_LOAD, MEMENTO_SAVE } from './memento.ts';
import { f32, ftol, Vec2 } from './num.ts';
import type { Rng } from './rng.ts';
import { BaseSprite } from './sprite.ts';
import type { Surface } from './surface.ts';

export interface Particle {
  pos: Vec2;
  vel: Vec2;
  life: number;
  lifeTotal: number;
  weight: number;
  extra: number;
  colour: number;
  mask: number;
  /** which emission put a particle in this slot (pictures between two frames: src/engine/between.ts) */
  gen: number;
}

/**
 * The 13 emission parameters: weight, maximum start distance, maximum start speed, life base, life range,
 * extra base, extra range, red / green / blue base, red / green / blue range.
 */
export type EmitParams = number[];

/** Numbers per particle in a snapshot (`[MEMENTO_SAVE]`). */
const PACKED = 11;
/** The emitter's own numbers in a snapshot, before its 13 parameters and the particles. */
const HEAD = 14;

interface Packed {
  particles: Particle[];
  list: Particle[];
  autoParams: EmitParams;
  autoPosOffset: Vec2;
  autoVelOffset: Vec2;
  nums: Float64Array;
}

const LAST_FIFTH = 0.20000000298023224; // float64 of the original
const RATE_MIN = 9.999999747378752e-5; // float64 of the original

export class ParticleEmitter extends BaseSprite {
  particles: Particle[] = [];
  capacity = 0;
  next = 0;
  mode = 0;
  rate = 0;
  accumulator = 0;
  autoPosOffset = new Vec2();
  autoVelOffset = new Vec2();
  autoParams: EmitParams = new Array(13).fill(0);
  private rng: Rng;
  /** particles emitted so far, and where they were drawn (pictures between two frames) */
  private emitted = 0;
  private readonly track = new Track();

  constructor(rng: Rng) {
    super();
    this.rng = rng;
  }

  /**
   * Snapshots of a running game (src/engine/memento.ts, src/game/modern.ts): everything the emitter holds, its
   * particles packed in one array (500 particles are 1500 objects, too many to walk 60 times a second). The random
   * numbers are the application's and saved with it; the places noted for pictures between two frames are not.
   */
  [MEMENTO_SAVE](old: unknown): Packed {
    const n = this.particles.length;
    const size = HEAD + this.autoParams.length + n * PACKED;
    const prev = old as Packed | undefined;
    const nums = prev && prev.nums.length === size ? prev.nums : new Float64Array(size);
    nums[0] = this.x;
    nums[1] = this.y;
    nums[2] = this.vx;
    nums[3] = this.vy;
    nums[4] = this.capacity;
    nums[5] = this.next;
    nums[6] = this.mode;
    nums[7] = this.rate;
    nums[8] = this.accumulator;
    nums[9] = this.autoPosOffset.x;
    nums[10] = this.autoPosOffset.y;
    nums[11] = this.autoVelOffset.x;
    nums[12] = this.autoVelOffset.y;
    nums[13] = this.emitted;
    let k = HEAD;
    for (const v of this.autoParams) nums[k++] = v;
    for (const p of this.particles) {
      nums[k++] = p.pos.x;
      nums[k++] = p.pos.y;
      nums[k++] = p.vel.x;
      nums[k++] = p.vel.y;
      nums[k++] = p.life;
      nums[k++] = p.lifeTotal;
      nums[k++] = p.weight;
      nums[k++] = p.extra;
      nums[k++] = p.colour;
      nums[k++] = p.mask;
      nums[k++] = p.gen;
    }
    return { particles: this.particles, list: this.particles.slice(), autoParams: this.autoParams, autoPosOffset: this.autoPosOffset, autoVelOffset: this.autoVelOffset, nums };
  }

  [MEMENTO_LOAD](data: unknown): void {
    const d = data as Packed;
    const nums = d.nums;
    this.particles = d.particles;
    this.particles.length = d.list.length;
    for (let i = 0; i < d.list.length; i++) this.particles[i] = d.list[i];
    this.autoParams = d.autoParams;
    this.autoPosOffset = d.autoPosOffset;
    this.autoVelOffset = d.autoVelOffset;
    this.x = nums[0];
    this.y = nums[1];
    this.vx = nums[2];
    this.vy = nums[3];
    this.capacity = nums[4];
    this.next = nums[5];
    this.mode = nums[6];
    this.rate = nums[7];
    this.accumulator = nums[8];
    this.autoPosOffset.x = nums[9];
    this.autoPosOffset.y = nums[10];
    this.autoVelOffset.x = nums[11];
    this.autoVelOffset.y = nums[12];
    this.emitted = nums[13];
    let k = HEAD;
    for (let i = 0; i < this.autoParams.length; i++) this.autoParams[i] = nums[k++];
    for (const p of this.particles) {
      p.pos.x = nums[k++];
      p.pos.y = nums[k++];
      p.vel.x = nums[k++];
      p.vel.y = nums[k++];
      p.life = nums[k++];
      p.lifeTotal = nums[k++];
      p.weight = nums[k++];
      p.extra = nums[k++];
      p.colour = nums[k++];
      p.mask = nums[k++];
      p.gen = nums[k++];
    }
  }

  /** Init */
  init(capacity: number, mode = 0): void {
    this.rate = 0;
    this.accumulator = 0;
    this.autoPosOffset.set(0, 0);
    this.autoVelOffset.set(0, 0);
    this.autoParams = new Array(13).fill(0);
    this.particles = [];
    for (let i = 0; i < capacity; i++) {
      this.particles.push({ pos: new Vec2(), vel: new Vec2(), life: 0, lifeTotal: 0, weight: 0, extra: 0, colour: 0, mask: 0, gen: 0 });
    }
    this.capacity = capacity;
    this.next = 0;
    this.mode = mode;
  }

  private randFloat(lo: number, hi: number): number {
    return this.rng.float(lo, hi);
  }

  /** Emit: ten rand() calls per particle. */
  emit(count: number, posOffset: Vec2, velOffset: Vec2, P: EmitParams): void {
    const here = new Vec2(this.x, this.y);
    const drift = new Vec2(this.vx, this.vy);
    for (let n = 0; n < count; n++) {
      const p = this.particles[this.next];
      const r1 = this.randFloat(-1.0, 1.0);
      const r2 = this.randFloat(-1.0, 1.0);
      p.pos.set(r2, r1);
      p.pos.setLength(f32(this.randFloat(0.0, 1.0) * P[1]));
      p.pos.add(posOffset);
      p.pos.add(here);
      p.vel.set(r2, r1);
      p.vel.setLength(f32(this.randFloat(0.0, 1.0) * P[2]));
      p.vel.add(velOffset);
      p.vel.add(drift);
      p.life = f32(this.randFloat(0.0, 1.0) * P[4] + P[3]);
      p.lifeTotal = p.life;
      p.weight = f32(P[0]);
      p.extra = f32(this.randFloat(0.0, 1.0) * P[6] + P[5]);
      p.mask = this.rng.int(0, 255) & 0xff;
      let cr = f32(this.randFloat(0.0, 1.0) * P[10] + P[7]);
      let cg = f32(this.randFloat(0.0, 1.0) * P[11] + P[8]);
      let cb = f32(this.randFloat(0.0, 1.0) * P[12] + P[9]);
      if (cr < 0.0) cr = 0.0;
      if (cr > 1.0) cr = 1.0;
      if (cg < 0.0) cg = 0.0;
      if (cg > 1.0) cg = 1.0;
      if (cb < 0.0) cb = 0.0;
      if (cb > 1.0) cb = 1.0;
      p.colour = ((ftol(cr * 255.0) << 16) | (ftol(cg * 255.0) << 8) | ftol(cb * 255.0)) >>> 0;
      p.gen = ++this.emitted;
      this.next += 1;
      if (this.next >= this.capacity) this.next = 0;
    }
  }

  /** slot 2 */
  override update(dt: number, _user?: unknown): void {
    super.update(dt);
    if (this.rate > RATE_MIN) {
      this.accumulator = f32(dt * this.rate + this.accumulator);
      const n = ftol(this.accumulator);
      if (n > 0) {
        this.emit(n, this.autoPosOffset, this.autoVelOffset, this.autoParams);
        this.accumulator = f32(this.accumulator - n);
      }
    }
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (p.life > 0.0) {
        p.life = f32(p.life - dt);
        p.pos.x = f32(p.pos.x + f32(p.vel.x * dt));
        p.pos.y = f32(p.pos.y + f32(p.vel.y * dt));
        if (this.mode === 0 && p.mask !== 0 && p.life / p.lifeTotal < LAST_FIFTH) p.mask = 0;
      }
    }
  }

  /** ApplyForce */
  applyForce(force: Vec2, dt: number): void {
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (p.life > 0.0) {
        const k = f32(p.weight * dt);
        p.vel.x = f32(p.vel.x + f32(k * force.x));
        p.vel.y = f32(p.vel.y + f32(k * force.y));
      }
    }
  }

  /** slot 1, mode 0. Between two frames of the game: each particle in between (src/engine/between.ts). */
  override drawOffset(surface: Surface, offset: Vec2, _user?: unknown): void {
    if (between.drawing) {
      for (let i = 0; i < this.capacity; i++) {
        const p = this.particles[i];
        const at = p.life > 0.0 ? this.track.at(i) : null;
        if (at) surface.plotShape(ftol(at[0]), ftol(at[1]), p.colour, p.mask & 0xff);
      }
      return;
    }
    this.track.begin(this.capacity);
    for (let i = 0; i < this.capacity; i++) {
      const p = this.particles[i];
      if (!(p.life > 0.0)) continue;
      const ex = p.pos.x - offset.x;
      const ey = p.pos.y - offset.y;
      const px = ftol(ex);
      const py = ftol(ey);
      if (px > 0 && py > 0 && px < surface.width && py < surface.height) {
        surface.plotShape(px, py, p.colour, p.mask & 0xff);
        this.track.note(i, ex, ey, p.gen);
      }
    }
  }
}
