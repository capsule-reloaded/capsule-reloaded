// The C runtime's rand() of the original (Microsoft Visual C++ 2005, spec: engine-app section 8): a
// 32-bit linear congruential generator returning 15 bits. The game draws all its random numbers from it,
// so with the same seed the remake places the same bugs and deals the same capsules as the original.

export class Rng {
  private state: number;
  /** rand() calls so far (the reference rig counts them too: a quick way to find where two runs part) */
  calls = 0;

  constructor(seed = 1) {
    this.state = seed >>> 0;
  }

  /** srand(seed) */
  seed(seed: number): void {
    this.state = seed >>> 0;
  }

  /** rand(): 0..32767 */
  rand(): number {
    this.calls++;
    this.state = (Math.imul(this.state, 214013) + 2531011) >>> 0;
    return (this.state >>> 16) & 0x7fff;
  }

  /** RandomInt: rand() % (hi - lo + 1) + lo. */
  int(lo: number, hi: number): number {
    return (this.rand() % (hi - lo + 1)) + lo;
  }

  /**
   * RandomFloat: rand() / 32767.0 rounded to float32, then (hi - lo) * t + lo at double precision,
   * rounded to float32 on return. `lo` and `hi` are float32 values. The result can equal `hi`.
   */
  float(lo: number, hi: number): number {
    const t = Math.fround(this.rand() / 32767.0);
    return Math.fround((hi - lo) * t + lo);
  }

  get current(): number {
    return this.state;
  }

  set current(v: number) {
    this.state = v >>> 0;
  }
}
