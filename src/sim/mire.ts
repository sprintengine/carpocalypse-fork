import type { Race, Racer } from './race';
import { v3 } from './vec';
import type { VehicleKind } from './vehicle';

/** Whatever lies deep on a road slows people down towards `pace`. Heavy vehicles plough through it, and that is what keeps such a map fair for them. */
export const MIRE = { pace: 19, drag: 2.3 };

/** Popcorn or coal on the main roads of a map with a `net`. Every computer slows down all vehicles in it by itself. */
export class Mire {
  private readonly deep: boolean[];

  /** `lies` is where it is, in metres of the lap, and `depth` how much of it each vehicle feels. */
  constructor(private readonly race: Race, private readonly lies: readonly (readonly [from: number, to: number])[], private readonly depth: Record<VehicleKind, number>, private readonly type: 'corn' | 'coal') {
    this.deep = race.racers.map(() => false);
  }

  step(r: Racer, dt: number): void {
    const { vehicle: v, route, s } = r;
    // It lies on the main roads only, and a road beside them has the same metres of the lap.
    const deep = !!v.grounded && route.name.startsWith('main') && r.offTrack < 0 && this.lies.some(([from, to]) => s > from && s < to);
    if (deep) {
      const { x, y, z } = v.body.linvel();
      const pace = Math.hypot(x, z);
      const k = 1 - (Math.max(0, pace - MIRE.pace) / (pace || 1)) * MIRE.drag * this.depth[v.kind] * dt;
      v.body.setLinvel(v3(x * k, y, z * k), true);
      if (!this.deep[r.id] && !r.ragdoll) this.race.events.push({ type: this.type, id: r.id, at: v.pos });
    }
    this.deep[r.id] = deep;
  }
}
