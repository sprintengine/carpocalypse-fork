import type { Racer } from './race';
import { Rules } from './rules';
import { Wear, type Parts } from './wear';

/**
 * Rally: somebody drives a road alone against the clock, with full damage. On a map that has one, the ghost of the fastest bot
 * drives along (`ghost.ts`). Whoever drives needs nothing but the car, so nothing hangs over the road, and there are no bombs and no special moves.
 * What breaks stays broken (`wear.ts`), and in a season also on the next stage.
 */
export class Rally extends Rules {
  /** The parts of every car that somebody drives. The ghost has none, because it only does again what once happened. */
  private readonly cars = new Map<Racer, Wear>();

  /** How worn the car of somebody is. */
  car(r: Racer): Wear {
    let car = this.cars.get(r);
    if (!car) this.cars.set(r, (car = new Wear(r, this.race.damage)));
    return car;
  }

  /** Somebody starts with a car that is not new any more. */
  bring(r: Racer, parts: Parts): void {
    this.cars.set(r, new Wear(r, this.race.damage, parts));
  }

  step(dt: number): void {
    if (this.lasting) for (const r of this.race.racers) if (r !== this.race.phantom?.racer) this.car(r).step(dt);
  }

  override get lasting(): boolean {
    return this.race.harm;
  }

  override repairs(r: Racer): number {
    return this.lasting ? this.car(r).mend(!!r.ragdoll) : 0;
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
