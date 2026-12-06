// When the game's frames are made, for a screen of any refresh rate (src/platform/shell.ts).
//
// The game runs sixty frames a second on every screen, each advancing by exactly 1/60 s (Erwin, 25 November 2026).
// At every refresh of the screen the pacer says how many frames of the game to make and where between the last two
// frames the picture shown stands (`alpha`, src/engine/between.ts), so that what is shown is always the game at the
// time of that refresh: things move at an even speed whatever the screen does.
//
//   - A screen of about 60 Hz (60, 59.94): one frame per refresh, shown as it is, as the original showed it
//     (`locked`; also a box that can only show every other refresh of such a screen: two frames per picture). A refresh the page missed (the screen showed the same picture twice: the box was busy) is made up
//     at the next one: two frames, then one again, so that the game keeps its speed. Until 5 December 2026 a missed
//     refresh slowed the game for that moment (one frame for two refreshes): on a TV box that missed some, a
//     capsule dropped fast went fast, slower, fast.
//   - Any other screen (50, 100, 120, 144, 165 Hz): the frames at their own times, the picture between the last two.
//   - The screen's period is the usual time between refreshes, not their average: refreshes missed now and then do
//     not change it, and a screen that changes its rate (a TV box matching a video's) is followed within a second.
//   - Further behind than MAX_BEHIND_MS (the page was held up): the time lost is dropped, the game does not race.

/** A frame of the game: a sixtieth of a second (milliseconds). */
export const STEP_MS = 1000 / 60;
/** Further behind than this, the lost time is dropped (milliseconds). */
export const MAX_BEHIND_MS = 100;
/** the refreshes the screen's period is taken from */
const HISTORY = 30;

export class Pacer {
  /** the screen's time between two refreshes (milliseconds; 0 until measured) */
  period = 0;
  /** whole frames per refresh, shown as they are (a screen of about 60 Hz) */
  locked = false;
  /** where the picture of this refresh stands between the last two frames (1: the last frame itself) */
  alpha = 1;
  private last = 0;
  /** the time the last frame stands for, on the clock of the refreshes (0: start again) */
  private frameTime = 0;
  private readonly recent: number[] = [];

  /** Start again from the next refresh (the page was hidden, a match began or ended): no time to make up. */
  restart(): void {
    this.last = 0;
    this.frameTime = 0;
  }

  /** `restart` was called since the last `refresh` (by a frame of the game being made: see `cut`). */
  get restarted(): boolean {
    return this.frameTime === 0;
  }

  /**
   * The usual time between refreshes: the median of the recent ones that were not missed (a missed refresh is about
   * twice as long or more: only those up to 1.5 times the shortest count). Timestamps that wobble by a millisecond
   * leave it where it is, and so do refreshes missed now and then. (Until 5 December 2026 the lower third of all of
   * them: a millisecond of wobble pulled it under the 60 Hz pacing's tolerance.)
   */
  private measure(since: number): void {
    if (!(since > 0) || since >= MAX_BEHIND_MS) return;
    this.recent.push(since);
    if (this.recent.length > HISTORY) this.recent.shift();
    const shortest = Math.min(...this.recent);
    const s = this.recent.filter((x) => x <= shortest * 1.5).sort((a, b) => a - b);
    this.period = s[(s.length - 1) >> 1];
  }

  /** A refresh at `now` (requestAnimationFrame's time): the frames of the game to make before showing it. */
  refresh(now: number): number {
    const since = this.last ? now - this.last : 0;
    this.last = now;
    this.measure(since);
    const p = this.period;
    // pictures every k sixtieths of a second (k = 1: a 60 Hz screen; 2: a busy box that shows every other refresh
    // of one, which is better made two frames at a time than with pictures in between that cost it more)
    const k = Math.round(p / STEP_MS);
    const locked = k >= 1 && k <= 4 && Math.abs(p - k * STEP_MS) < (this.locked ? 0.8 : 0.4) * k;
    if (locked !== this.locked) {
      this.locked = locked;
      this.frameTime = 0;
    }
    if (locked) {
      this.alpha = 1;
      if (!this.frameTime || since <= 0 || since > MAX_BEHIND_MS) {
        this.frameTime = now;
        return k;
      }
      // the screen's refreshes since the last picture: as many frames (more when some were missed)
      const n = Math.max(1, Math.round(since / (p / k)));
      this.frameTime = now;
      return n;
    }
    if (!this.frameTime || now - this.frameTime > MAX_BEHIND_MS) this.frameTime = now - STEP_MS;
    let n = 0;
    while (this.frameTime < now) {
      this.frameTime += STEP_MS;
      n++;
    }
    // (a picture a hair from the last frame is that frame: no picture in between for a rounding of the clock)
    const a = 1 - (this.frameTime - now) / STEP_MS;
    this.alpha = a > 0.999 ? 1 : a;
    return n;
  }

  /**
   * A frame of the game started the clock again (`restart`) before all the frames `refresh` asked for were made:
   * the rest are not made (they would be made up from the page's start), the picture is the last frame, and the
   * next refresh goes on from `now`.
   */
  cut(now: number): void {
    this.frameTime = now;
    this.last = now;
    this.alpha = 1;
  }
}
