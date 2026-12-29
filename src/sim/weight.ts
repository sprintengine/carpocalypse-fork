/**
 * What makes a car feel heavy. Every push on a car grows with its mass, so more mass alone would change nothing
 * about how it drives. Weight shows in how it falls, settles, turns and rolls on. Races have all of it. In the test yard
 * each part can be on by itself. The cars have it with Rally Pro only: everybody in a race, and people everywhere, but not yet the bots of the arena games. A bike that somebody rides falls
 * as fast as the cars, and is otherwise as it was.
 *
 * - `fall`: it comes down sooner, and floats less over crests and jumps. The tyres hold as well as before.
 * - `springs`: the body leans and dives with its weight, and settles at once instead of bobbing.
 * - `turning`: the nose takes longer to start turning, and longer to stop.
 * - `tyres`: they hold better, and let go later and more gently, so the car bites into a bend instead of skating over it.
 * - `pulling`: a big engine pulls all that weight away hard, and the car rolls on for longer without gas.
 */
export const PARTS = ['fall', 'springs', 'turning', 'tyres', 'pulling'] as const;
export type Part = (typeof PARTS)[number];

export interface Weight {
  /** How fast it falls, compared with everything else. */
  fall: number;
  /** How much the springs are damped as they give way and as they come back. At 1 nothing bobs. */
  damp: [squash: number, back: number];
  /** How far below the middle of the car the ground pushes, from 1 for not at all to 0 for all the way down. The lower, the more it leans and dives. */
  raise: number;
  /** How hard it is to turn the nose, compared with normal, and how quickly the front wheels turn, in radians a second. */
  inertia: number;
  hand: number;
  /** How well the tyres hold, and at how much slip they hold best, compared with normal. On a bike `grip` is only for the back tyre, straight on with gas. */
  grip: number;
  peak: number;
  /** How hard the engine pulls, and how much it holds back without gas, compared with normal. */
  power: number;
  engine: number;
}

const NORMAL: Weight = { fall: 1, damp: [0.5, 0.5], raise: 0.7, inertia: 1, hand: 4.5, grip: 1, peak: 1, power: 1, engine: 1 };
const HEAVY: Record<Part, Partial<Weight>> = {
  fall: { fall: 1.6 },
  springs: { damp: [0.55, 1], raise: 0.6 },
  turning: { inertia: 1.8, hand: 2.8 },
  tyres: { grip: 1.2, peak: 1.3 },
  pulling: { power: 1.3, engine: 0.5 },
};

/** The weight of a car with these parts on. */
export function weigh(on: Iterable<Part> = []): Weight {
  return Object.assign({}, NORMAL, ...[...on].map((p) => HEAVY[p]));
}

/** Cars without any of it, and the cars that people race. */
export const LIGHT = weigh();
export const HEFT = weigh(PARTS);
/**
 * The bikes that people ride. They fall as fast as the cars. Less of the weight then goes to the back wheel on the gas, so that tyre
 * holds better straight on, or they would pull away more slowly than a light one.
 */
export const SADDLE: Weight = { ...weigh(['fall']), grip: 1.12 };
