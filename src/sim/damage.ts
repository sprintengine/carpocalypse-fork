import type { Race, Racer } from './race';

/** How long a wreck lies on the road before it is whole again, in seconds. */
export const WRECKED = 2.5;
/** All four wheels are off. */
export const ALL = 0b1111;
/** For so many seconds after a wreck, nothing breaks. */
const SAFE = 3;
/** How long somebody has to be on their roof, in seconds. */
const ROOF = 0.8;
/** A hit this hard wrecks a vehicle. It is a sudden change of speed in metres per second, and the truck stands more. */
const WRECK = 25;
const TRUCK = 1.25;

interface State {
  /** How long nothing can break yet. */
  safe: number;
  /** How long they have been on their roof. */
  roof: number;
}

/**
 * Decides what a crash breaks. Only the computer that drives a vehicle decides that, and the others copy it, so that
 * everybody sees the same. The bike has a rule of its own, which is in `race.ts`.
 */
export class Damage {
  private readonly states: State[] = [];

  constructor(private readonly race: Race) {}

  /** Runs for everybody after every physics step. */
  step(r: Racer): void {
    const v = r.vehicle;
    const s = (this.states[r.id] ??= { safe: 1, roof: 0 });
    // Every computer keeps this time, because any of them may have to drive this vehicle next.
    s.safe = r.ragdoll ? SAFE : this.race.time > 0 ? Math.max(0, s.safe - this.race.world.timestep) : s.safe;
    s.roof = v.crewed && v.up.y < 0.25 ? s.roof + this.race.world.timestep : 0;
    if (r.remote || v.kind === 'bike' || !v.crewed || r.burn || r.finishedAt !== null || s.safe) return;
    const hard = v.kind === 'truck' ? TRUCK : 1;
    if (s.roof > ROOF || (!v.cleanLanding && v.impact > WRECK * hard)) this.race.throwRider(r);
  }
}
