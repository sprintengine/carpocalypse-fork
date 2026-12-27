import type { VehicleKind } from './vehicle';

/** The rides of a fair that stand in the road. Only a map with a `net` can have them. */
export interface Fair {
  /** The mouth of the clown, on a road of its own: where his teeth are, the way through it, and how far along the lap that is. */
  mouth: { road: string; x: number; z: number; tx: number; tz: number; s: number; half: number };
  /** The merry-go-round: a floor in the main road that turns. */
  floor: { x: number; z: number; r: number };
  /** Bumpers as on a pinball table. */
  bumpers: { x: number; z: number; r: number }[];
  /** Where popcorn lies deep on the main roads, in metres of the lap. */
  corn: readonly (readonly [from: number, to: number])[];
}

/** The clown bites every so many seconds. His teeth are down for `shut`, and they rattle for `warn` before. Whoever is under them keeps this share of their speed. */
export const BITE = { every: 9, warn: 1.6, shut: 2.4, keep: 0.3, again: 2.6 };
/** How fast the floor turns, in radians a second and against the clock as seen from above, and how much of its speed tyres take over in a second. */
export const FLOOR = { turn: -0.75, take: 1.5 };
/** How fast a bumper pushes a jeep away. */
export const BUMP = { push: 6, up: 1.5 };
/** Popcorn slows people down towards `pace`. Heavy vehicles plough through it, and that is what keeps this map fair for them. */
export const CORN = { pace: 19, drag: 2.3 };
export const DEEP: Record<VehicleKind, number> = { jeep: 1.2, buggy: 1.1, bike: 0.8, truck: 0.1, tanker: 0.1 };

/** 0 while the mouth is open, 1 while the teeth rattle, and 2 while they are down. `since` is the seconds since they came down, and negative before that. It follows from the time of the race alone. */
export function biteAt(time: number): { state: 0 | 1 | 2; since: number } {
  const since = (((time + 3) % BITE.every) + BITE.every) % BITE.every - (BITE.every - BITE.shut);
  return { state: since > 0 ? 2 : since > -BITE.warn ? 1 : 0, since };
}
/** How far the floor has turned. */
export const turnAt = (time: number): number => time * FLOOR.turn;
