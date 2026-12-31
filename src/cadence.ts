/** How many of the latest steps of the screen count. */
const STEPS = 32;
/** What the limit is where nothing says that a machine can do more without getting hot. */
const COOL = 60;
/** How much a late picture counts against the ones in time, and when it is too much. More than one in nine is. */
const [LATE, LIMIT] = [8, 120];
/** How long it waits before it tries more pictures again, and how much longer that gets when it keeps failing, in milliseconds. */
const WAIT = { first: 10_000, most: 160_000 };

/**
 * Whether this is the graphics card of a desktop computer, which has fans and no battery. The names are those that browsers
 * tell. Laptops, phones and everything unknown are none, and neither is the graphics part of a processor. Some older laptops do not say so in the name, and Firefox gives all large cards the same
 * one, so `onBattery` below looks for more.
 */
export const isDesktopCard = (name: string): boolean =>
  /\b[RG]TX \d{3,4}\b|\bRadeon(\(TM\))? RX \d{3,4}\b|\bArc(\(TM\))? [AB]\d{3}\b/i.test(name) && !/laptop|mobile|max-q/i.test(name);

/** Whether the machine has a battery in use. A desktop computer says that it is full and charging, and so does a laptop that is full and plugged in. */
export const onBattery = ({ charging, level }: { charging: boolean; level: number }): boolean => !charging || level < 1;

/**
 * Decides which steps of the screen get a new picture. Many screens show 120 or more per second, and drawing them all makes
 * a laptop hot. Every picture stays for the same number of steps, because anything else would look jerky. So a limit of 60
 * means 60 on a screen of 120, 72 on one of 144 and 50 on one of 100.
 *
 * On Auto, a `strong` machine gets every step of the screen. When it cannot keep up, each picture stays for one step longer,
 * down to that same limit of 60, and it tries again after a while. All others have the limit from the beginning.
 */
export class Cadence {
  /** How long a picture stays at the moment, in milliseconds. */
  stays = 1000 / 60;
  private readonly steps: number[] = [];
  private last = 0;
  private drawn = -Infinity;
  private screen = 1000 / 60;
  /** How many steps a picture stays on Auto, the most that the limit asks for, and whether Auto decides at all now. */
  private every = 1;
  private cap = 1;
  private free = false;
  private late = 0;
  private wait = WAIT.first;
  private since = 0;

  constructor(public strong = false) {}

  /** Something else is drawn from now on, so what was too much before says nothing. */
  again(): void {
    this.every = 1;
    this.late = 0;
    this.wait = WAIT.first;
  }

  /** Call this after every picture that nothing else held up, with the milliseconds since the one before. */
  took(now: number, real: number): void {
    if (!this.free) return;
    this.late = real > this.stays + this.screen / 2 ? this.late + LATE : Math.max(0, this.late - 1);
    if (this.late > LIMIT) {
      this.late = 0;
      if (this.every >= this.cap) return;
      this.every++;
      // One that held for long had another reason to fail now.
      this.wait = now - this.since > WAIT.most ? WAIT.first : Math.min(WAIT.most, this.wait * 2);
      this.since = now;
    } else if (this.every > 1 && now - this.since > this.wait) {
      this.every--;
      this.late = 0;
      this.since = now;
    }
  }

  /** Call this once for every step of the screen. It is true when the next picture is due. `most` is how many there may be per second, 0 for no limit, or -1 for Auto. */
  due(now: number, most: number): boolean {
    const step = now - this.last;
    this.last = now;
    // Anything longer was a page that did something else.
    if (step > 0 && step < 250) this.steps.push(step);
    if (this.steps.length > STEPS) this.steps.shift();
    // Steps get longer when the machine is busy, so the short ones tell what the screen does.
    const screen = Math.min(1000 / 58, [...this.steps].sort((a, b) => a - b)[this.steps.length >> 2] ?? Infinity);
    this.free = most < 0 && this.strong;
    if (most < 0) most = COOL;
    let every = 1;
    if (most) {
      // The clock of a browser is not exact, so a little more than the limit is fine.
      every = Math.max(1, Math.floor(1000 / (most * 0.96) / screen));
      // A screen of 75 or 90 may show all of its steps, because half of them would be too few. Beyond that it is too much.
      if (1000 / (every * screen) > most * 1.55) every++;
    }
    this.screen = screen;
    this.cap = every;
    if (this.free) every = Math.min(every, this.every);
    this.stays = every * screen;
    // A picture that took too long is not made to wait for yet another step.
    if (now - this.drawn < (every - 0.5) * screen) return false;
    this.drawn = now;
    return true;
  }
}
