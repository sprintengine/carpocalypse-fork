import type { Racer } from './race';
import { Rules } from './rules';

/**
 * Rally: somebody drives a road alone against the clock, with full damage. On a map that has one, the ghost of the fastest bot
 * drives along (`ghost.ts`). Whoever drives needs nothing but the car, so nothing hangs over the road, and there are no bombs and no special moves.
 */
export class Rally extends Rules {
  step(): void {
    // The clock and the road are all that counts.
  }

  override get pickups(): boolean {
    return false;
  }

  /** The special moves are for fights, so they never get ready. */
  override again(): number {
    return Infinity;
  }

  /** Whoever beats the ghost gets as much as the winner of a race. For everybody else it is half of what the second one gets. */
  override worth(r: Racer): number {
    return this.race.phantom && r.place === 1 ? 1 : 0.5;
  }

  /** The ghost was never there. */
  override harmless(_a: Racer, _b: Racer): boolean {
    return true;
  }
}
