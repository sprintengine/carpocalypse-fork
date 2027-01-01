import { ALL } from './damage';
import type { Race, Racer } from './race';
import { v3 } from './vec';
import { PACE } from './vehicle';

/** For how many seconds of the race the wreck of somebody who is out lies on the road. */
export const LIES = 3 * PACE;

/** Whether somebody is still on the way: they have not finished, and they are not out. */
export const racing = (r: Pick<Racer, 'finishedAt' | 'outAt'>): boolean => r.finishedAt === null && r.outAt === null;

/**
 * Takes whoever is out off the road. Every computer does that by itself as soon as it knows of `outAt`, also one that
 * comes into the race long after it happened.
 */
export class Outs {
  private readonly known = new Set<number>();

  constructor(private readonly race: Race) {}

  /** Runs after every physics step. */
  step(): void {
    for (const r of this.race.racers) {
      // Whoever is through drives off the cliff. That happens outside of the race, where they are in nobody's way.
      if (r.finishedAt !== null && !r.gone && this.race.plunges && this.race.leaps.has(r.id)) this.clear(r);
      if (r.outAt === null || r.gone) continue;
      const lies = this.race.time - r.outAt <= LIES;
      if (lies && !this.known.has(r.id)) this.fall(r);
      this.known.add(r.id);
      if (!lies) this.clear(r);
    }
  }

  private fall(r: Racer): void {
    Object.assign(r, { wait: 0, holds: false, calls: 0 });
    this.race.events.push({ type: 'out', id: r.id, at: r.vehicle.pos });
    // Whoever is in the lava stays there.
    if (r.burn) r.vehicle.crewed = false;
    else this.race.throwRider(r);
  }

  /** Nothing is left of them. The vehicle goes far below the land, so that nobody swerves for it either. */
  private clear(r: Racer): void {
    const { halfX, halfZ } = this.race.track.world;
    const v = r.vehicle;
    r.ragdoll?.remove();
    Object.assign(r, { gone: true, ragdoll: null, behind: null, ease: null, burn: 0, holds: false, calls: 0 });
    v.place(v3(halfX, -900, halfZ), 0, 0);
    Object.assign(v, { crewed: false, lost: ALL, speed: 0, grounded: 0 });
    v.body.setEnabled(false);
  }
}
