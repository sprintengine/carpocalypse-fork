/** How many steps of the race go by between two messages: 60, 30 or 15 of them in a second. */
const EVERY = [1, 2, 4];
/** Everybody starts in the middle, because the start of a race is the worst moment to find out that a network is too slow. */
const FIRST = 1;
/** How often this looks at the delay, in milliseconds. */
const LOOK = 1000;
/** A message that takes this much longer than on a quiet network, in milliseconds, has waited behind others. */
const QUEUE = 25;
/** After so many looks in a row it is not just a short break in the Wi-Fi. */
const SURE = 2;
/** How many quiet looks it takes to try more messages. It doubles each time that this was too much, up to the second number. */
const PATIENCE = { first: 5, most: 160 };

/**
 * How often one person hears where everybody is. More often is better, until the network cannot take it: then messages wait
 * behind each other, and everything on the screen is late. Sixteen people on one weak Wi-Fi get there at 60 messages a second.
 */
export class Pace {
  private at = FIRST;
  /** The shortest delay so far. It creeps up, in case they have moved to a slower network. */
  private best = Infinity;
  private lookedAt = -Infinity;
  private slow = 0;
  private calm = 0;
  private patience = PATIENCE.first;
  /** The last change was to send more. */
  private trying = false;

  get every(): number {
    return EVERY[this.at];
  }

  /** `delay` is how long a message takes at the moment, in milliseconds. */
  hear(delay: number, now: number): void {
    if (now - this.lookedAt < LOOK) return;
    this.lookedAt = now;
    this.best = Math.min(this.best * 1.005, delay);
    if (delay > this.best + QUEUE) {
      this.calm = 0;
      if (++this.slow < SURE || this.at === EVERY.length - 1) return;
      if (this.trying) this.patience = Math.min(PATIENCE.most, this.patience * 2);
      this.move(1);
      return;
    }
    this.slow = 0;
    if (++this.calm < this.patience || this.at === 0) return;
    this.move(-1);
  }

  private move(by: 1 | -1): void {
    this.at += by;
    this.trying = by < 0;
    this.slow = this.calm = 0;
  }
}
