import { Nap, type Awake } from './nap';
import type { Race, Racer } from './race';
import { Rules } from './rules';

/** A game in which others count on whoever sits at this page. While they do not touch anything, a bot drives on for them. */
export abstract class Seated extends Rules {
  /** Whether the person at this page still plays, or null where nobody sits. */
  nap: Nap | null = null;

  /** Somebody at this page drives `r`. `from` is when they came in, or null for whoever is only just coming. */
  sit(r: Racer, from: number | null = 0, kept?: Awake): void {
    this.nap = new Nap(this.race, r, from, kept);
  }

  override still(r: Racer): boolean {
    return this.nap?.r === r && this.nap.still;
  }

  /** The part of the match that they have driven themselves, until it ended at this time. Everybody else counts as awake, because only their own page can tell. */
  protected awake(r: Racer, until: number): number {
    return this.nap?.r === r ? this.nap.share(until) : 1;
  }

  override worth(r: Racer): number {
    return this.awake(r, r.finishedAt ?? this.race.time);
  }
}

/** The rules of what people play, if it is such a game. */
export const seatedOf = (race: Race): Seated | null => (race.rules instanceof Seated ? race.rules : null);
