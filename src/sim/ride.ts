/**
 * How people ride a bike. The front wheel steers it round slow bends without any slide. Going fast, a foot on the gas takes
 * hold from the back tyre, so the back comes out, and it stays out for as long as the gas does.
 * The bots ride in the simpler way that is in `vehicle.ts`.
 */
export interface Ride {
  /** How well both tyres hold, compared with those of the bots. */
  grip: number;
  /** How tightly it turns in slow bends, compared with normal. */
  turn: number;
  /** How quickly it leans into a bend and comes up again, in shares a second. */
  quick: number;
  /** From which speed gas brings the back out, in m/s. */
  from: number;
  /** How far gas alone brings the back out at most, in radians. */
  slide: number;
  /** How quickly the back comes in again without gas, in shares a second. */
  settle: number;
  /** How much the weight goes to the front wheel when braking and to the back wheel on the gas, compared with a real bike. */
  weight: number;
}

export type RideName = 'grip' | 'dirt' | 'loose';
export const RIDES: Record<RideName, Ride> = {
  grip: { grip: 1.1, turn: 1.1, quick: 9, from: 22, slide: 0.3, settle: 7, weight: 0.8 },
  dirt: { grip: 1, turn: 1, quick: 8, from: 16, slide: 0.5, settle: 5, weight: 1 },
  loose: { grip: 0.92, turn: 1, quick: 8, from: 11, slide: 0.75, settle: 3, weight: 1.2 },
};
/** How people ride everywhere but in the test yard. */
export const RIDE = RIDES.dirt;
