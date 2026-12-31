import type { Spec } from './vehicle';
import { v3 } from './vec';

/** The cars that only a rally has. Each is made after a real rally car, under a name of its own. */
export const RALLY_CARS = ['tempest', 'valkyrie', 'stiletto', 'basilisk'] as const;
export type RallyCar = (typeof RALLY_CARS)[number];
export const isRallyCar = (x: unknown): x is RallyCar => RALLY_CARS.includes(x as RallyCar);

/** To everything but its own numbers and its look, a rally car is one of these. So the bots that have learned to drive one can drive it too. */
export const RALLY_KIND = 'buggy';

export interface RallySpec extends Spec {
  /** How much of the power goes to the front, and how well the back holds compared with the front, as in `DRIVEN`. */
  fore: number;
  hold: number;
  /** How much further the front wheels turn than those of the others. */
  lock: number;
  /** What the brakes can do, in m/s². Whoever drives with a key can only brake all the way, so on slippery ground they stop short of locking the wheels, at `BITE` of what the tyres hold. */
  brake: number;
}
export const BITE = 0.8;

const CAR = { boxY: 0.2, wheelR: 0.42, wheelY: -0.3, travel: 0.42, tail: 0.68, steer: 0.55, hind: 0 };
/**
 * They have far more power than any car of a race, and hold the road much better. How slippery the ground is counts for them as for everybody,
 * so the grip is one number for all roads.
 */
export const RALLY: Record<RallyCar, RallySpec> = {
  // After the saloons of the nineties with their flat turbo engines: easy to drive, and good at everything.
  tempest: { ...CAR, mass: 1230, half: v3(0.86, 0.38, 2.0), wheelX: 0.8, front: 1.3, rear: -1.3, accel: 20.5, vmax: 41.5, grip: 2.15, pull: 0.45, fore: 0.42, hold: 0.95, lock: 1.1, brake: 20, boost: { seconds: 3, top: 1.12 } },
  // After the short coupes of Group B with five cylinders and a wing at both ends: the most power, and a heavy nose.
  valkyrie: { ...CAR, mass: 1090, half: v3(0.9, 0.38, 1.95), wheelX: 0.84, front: 1.24, rear: -1.16, accel: 24.5, vmax: 44, grip: 2.05, pull: 0.45, fore: 0.46, hold: 0.97, lock: 1.05, brake: 19, boost: { seconds: 2.4, top: 1.14 } },
  // After the wedges of the seventies with the engine behind the seats: light, short, and only its back wheels pull.
  stiletto: { ...CAR, mass: 900, half: v3(0.88, 0.34, 1.8), boxY: 0.16, wheelX: 0.82, front: 1.14, rear: -1.1, accel: 19.5, vmax: 42.5, grip: 2.15, pull: 0, fore: 0, hold: 0.99, lock: 1.25, brake: 19, boost: { seconds: 3, top: 1.12 } },
  // After the hybrid hatchbacks of today: it holds the road best, and is not quite as fast on a straight.
  basilisk: { ...CAR, mass: 1260, half: v3(0.92, 0.4, 1.95), wheelX: 0.86, front: 1.32, rear: -1.24, accel: 22, vmax: 41, grip: 2.25, pull: 0.5, fore: 0.5, hold: 0.96, lock: 1.15, brake: 22, boost: { seconds: 3.6, top: 1.12 } },
};
