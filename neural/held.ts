/** How somebody holds back in the practice for all levels at once, `LEVELS=1` in `gym.ts`. The game does it in its own way, in `pilots.ts`. */
import type { Race, Racer } from '../src/sim/race';
import { waysOf } from '../src/learned/driver';

/** It lifts off at this much of the top speed of its car, comes to a bend this much faster than the other bots think is safe, and saves this much of its boost. */
export interface Held { top: number; bends: number; keep: number }

/** What a net has practised with, from 0, where it holds back most, to 1, where it drives as well as it can. */
export const heldAt = (level: number): Held | null => (level >= 1 ? null : { top: 0.78 + 0.2 * level, bends: 0.75 + 0.5 * level, keep: 0.8 * (1 - level) });

/** How fast somebody may drive now. Whoever is too slow for a jump falls short of the other side, so there it does not count. */
export function limitOf(race: Race, r: Racer, { top, bends }: Held): number {
  const ways = waysOf(race);
  return ways.leap(r) ? Infinity : Math.min(r.vehicle.spec.vmax * top, ways.safe(r) * bends);
}

/** Keeps the controls of somebody within `most`, in m/s. */
export function hold(r: Racer, most: number, { top, keep }: Held): void {
  const { controls: c, vehicle: v } = r;
  if (most === Infinity || v.speed < 8 || !v.grounded) return;
  if (v.speed > most || r.fuel < keep) c.boost = false;
  if (v.speed > most) c.throttle = 0;
  // On a straight it is enough to lift off.
  if (most < v.spec.vmax * top) c.brake = Math.max(c.brake, Math.min(1, (v.speed - most - 0.7) / 3));
}
