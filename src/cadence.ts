/** How many of the latest steps of the screen count. */
const STEPS = 32;

/**
 * Decides which steps of the screen get a new picture. Many screens show 120 or more per second, and drawing them all makes
 * a laptop hot. Every picture stays for the same number of steps, because anything else would look jerky. So a limit of 60
 * means 60 on a screen of 120, 72 on one of 144 and 50 on one of 100.
 */
export class Cadence {
  /** How long a picture stays at the moment, in milliseconds. */
  stays = 1000 / 60;
  private readonly steps: number[] = [];
  private last = 0;
  private drawn = -Infinity;

  /** Call this once for every step of the screen. It is true when the next picture is due. `most` is how many there may be per second, or 0 for no limit. */
  due(now: number, most: number): boolean {
    const step = now - this.last;
    this.last = now;
    // Anything longer was a page that did something else.
    if (step > 0 && step < 250) this.steps.push(step);
    if (this.steps.length > STEPS) this.steps.shift();
    // Steps get longer when the machine is busy, so the short ones tell what the screen does.
    const screen = Math.min(1000 / 58, [...this.steps].sort((a, b) => a - b)[this.steps.length >> 2] ?? Infinity);
    let every = 1;
    if (most) {
      // The clock of a browser is not exact, so a little more than the limit is fine.
      every = Math.max(1, Math.floor(1000 / (most * 0.96) / screen));
      // A screen of 75 or 90 may show all of its steps, because half of them would be too few. Beyond that it is too much.
      if (1000 / (every * screen) > most * 1.55) every++;
    }
    this.stays = every * screen;
    // A picture that took too long is not made to wait for yet another step.
    if (now - this.drawn < (every - 0.5) * screen) return false;
    this.drawn = now;
    return true;
  }
}
