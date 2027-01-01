import { clamp } from './noise';
import { RALLY_CARS, RALLY, type RallyCar } from './rallycars';
import { RIDE, type Ride, type Thrown } from './ride';
import { DRIVEN } from './tyre';
import type { Mode } from './arena';
import { RACING, type Spec, type VehicleKind } from './vehicle';
import { HEFT, SADDLE, type Weight } from './weight';

/**
 * A car by the things that somebody could measure on a real one. Nothing here says how it slides. That follows from how hard the engine turns the
 * wheels, and how well the tyres hold what they carry. Only the drift yard has it.
 */
export interface Real {
  /** What the engine gives, in horsepower, and the weight that it has to move, in kilograms. */
  hp: number;
  kg: number;
  /** Where the air holds the car back as hard as the engine pushes, in km/h. */
  top: number;
  /** How hard the brakes can stop it, in m/s², where the tyres hold that much. */
  brake: number;
  /** How much of the power goes to the front wheels. */
  front: number;
  /** How hard the tyres hold on dry dirt, compared with the load on them, and how much of it a tyre keeps that slides or spins. */
  grip: number;
  keep: number;
  /** How much slip a tyre takes before it lets go, compared with normal. */
  peak: number;
  /** How much the car takes the gas away from wheels that spin, from 0 to 1. */
  traction: number;
  /** How much of their hold the tyres can use to get the car away from a stand, from 0 to 1. The rest of the engine spins the wheels. */
  launch: number;
  /** How far the front wheels turn, in radians, and how quickly, in radians a second. */
  lock: number;
  hand: number;
  /** How much of a slide the front wheels follow by themselves, and how much the car holds back a spin, both from 0 to 1. */
  counter: number;
  calm: number;
  /** How hard the springs are, and how high the weight sits, from 0 to 1. The higher, the more of it moves to the outside, the front or the back. */
  stiff: number;
  high: number;
  /** How hard it is to turn the car round its middle, compared with one of an even weight. */
  inertia: number;
}

const ALL = { grip: 2.4, keep: 0.8, peak: 1, traction: 0.6, launch: 0.3, lock: 0.62, hand: 3.6, counter: 0.6, calm: 1, stiff: 1, high: 0.45, inertia: 1.3, brake: 17 };
/** A rider who holds the gas back less than usual, or a slide would only cost speed. */
const RIDER = { traction: 0.4, keep: 1, grip: 3 };
/** How they ride: the back comes out less far, and the bike does not turn tighter than its tyres let it. */
export const RIDDEN: Ride = { ...RIDE, slide: 0.38, turn: 1 };
/** The same in the rally style: the back comes out sooner and further, and stays out for as long as they steer. */
export const RALLY_RIDDEN: Ride = { ...RIDE, slide: 0.8, turn: 1.15, from: 11, quick: 9, nose: 3, settle: 1.2, stay: 0.9 };
/** With a back that holds until they tap the handbrake. */
export const THROWN_RIDDEN: Thrown = { ...RALLY_RIDDEN, slide: 0.28, turn: 1.1, thrown: RALLY_RIDDEN };
/** A car that only its back wheels push comes round much sooner, and a key gives all of the gas or none. */
const BEHIND = { traction: 0.85, counter: 0.9, calm: 1.5 };
const POWER: Record<VehicleKind | RallyCar, [hp: number, top: number]> = {
  jeep: [700, 215], buggy: [560, 230], truck: [1350, 205], tanker: [1700, 205], bike: [180, 215], tempest: [620, 225], valkyrie: [680, 235], stiletto: [480, 225], basilisk: [640, 220],
};
/**
 * A rally car after Stunt Rally, a free rally game: all four wheels pull, nothing takes the gas away from wheels that spin, the front wheels turn 27 degrees, and the
 * tyres hold on far into a slide. So the weight and the gas throw it into a bend, and the engine pulls it out again. Dirt Rally itself keeps its numbers to itself.
 */
const RALLIED = { grip: 2.45, keep: 0.92, peak: 1.3, traction: 0.1, lock: 0.52, hand: 4.5, counter: 0.45, calm: 0.6, stiff: 1.15, high: 0.55, inertia: 1.05, brake: 19 };
/**
 * What makes each of them its own. A deep slide costs speed, and only an engine that is strong for its weight gives that back, so these are stronger than those above.
 * The jeep is good at everything. The buggy is light and quick, and holds the bends well, but its back comes round the soonest. The truck pulls the hardest, and is slow to
 * swing round. The tanker is the hardest to upset, and the slowest on a straight.
 */
const OWN: Partial<Record<VehicleKind | RallyCar, Partial<Real>>> = {
  // Its springs are hard and its weight sits low, or a quick left and right on tarmac would roll it over.
  jeep: { hp: 1060, launch: 0.5, front: 0.4, grip: 2.9, stiff: 1.8, high: 0.4 },
  buggy: { hp: 600, launch: 0.5, front: 0.35, grip: 2.65, calm: 0.8, high: 0.45 },
  truck: { hp: 1950, launch: 0.42, front: 0.45, grip: 2.74, inertia: 1.2, high: 0.6 },
  // Its rider turns better on tyres that hold on, and this is how the player liked it best.
  bike: { hp: 155, launch: 0.33, front: 0, grip: 3.15, keep: 1, traction: 0.38, calm: 0.9, inertia: 1.15, high: 0.47 },
  tanker: { hp: 2100, launch: 0.4, front: 0.45, grip: 2.58, inertia: 1.3, calm: 0.8, high: 0.6 },
};
export type Manner = 'real' | 'rally';
/** Different ways to set up all of them in the rally style: how many times as much of each number they get. */
export type Setup = 'balanced' | 'loose' | 'grippy' | 'power' | 'handbrake';
export const SETUPS: Record<Setup, Partial<Record<keyof Real, number>>> = {
  balanced: {},
  /** Less grip and less help, so they go sideways at every bend. */
  loose: { grip: 0.94, calm: 0.85, inertia: 0.95, lock: 1.05, hp: 1.1 },
  /** They hold on and go round quickly, and only slide when somebody throws them. */
  grippy: { grip: 1.15, calm: 1.5, traction: 2.5, inertia: 1.1, high: 0.85 },
  /** Huge engines, which pull them out of any slide. */
  power: { hp: 1.5, grip: 1.06, calm: 1.2 },
  /** They hold the bends until the handbrake throws them. Their weight sits low, because the back no longer gives way before the whole car tips. */
  handbrake: { high: 0.5 },
};
/** A car as it would be, to begin with. */
export function realOf(car: keyof typeof POWER, manner: Manner = 'real', setup: Setup = 'balanced'): Real {
  const rally = RALLY_CARS.find((c) => c === car);
  const [hp, top] = POWER[car];
  const front = car === 'bike' ? 0 : rally ? RALLY[rally].fore : DRIVEN[car as 'jeep'].front;
  const kg = (rally ? RALLY[rally] : RACING[car as 'jeep']).mass;
  if (manner === 'rally') {
    const r: Real = { ...ALL, ...RALLIED, hp, top, kg, front: clamp(front, 0.4, 0.5), ...OWN[car] };
    // The bike already has more grip, and comes as it is in both.
    for (const [key, times] of Object.entries(car === 'bike' && (setup === 'grippy' || setup === 'handbrake') ? {} : SETUPS[setup]) as [keyof Real, number][]) r[key] = +(r[key] * times).toFixed(2);
    return r;
  }
  return { ...ALL, ...(front < 0.2 ? BEHIND : {}), ...(car === 'bike' ? RIDER : {}), hp, top, kg, front };
}

/** The games with these cars: all of them but the drift yard, where the player picks how theirs drives. It is only read when a race begins. */
export const REAL_GAMES = new Set<Mode>(['race', 'rally', 'flags', 'hill', 'infected', 'last', 'hardcore', 'convoy', 'heist']);
/** How hard the boost pushes past the top speed. That is a lot already, so it is less than for the cars of before. */
const BURST = 1.14;
/** What everybody drives in such a race, and the same numbers as a `Spec`, for bots and for the boost. */
export const DRIVEN_NOW = new Map<keyof typeof POWER, Real>();
export function raced(car: keyof typeof POWER): Real {
  let r = DRIVEN_NOW.get(car);
  if (!r) DRIVEN_NOW.set(car, (r = realOf(car, 'rally')));
  return r;
}
/** How much less the engine and the tyres of somebody give who has all of the handicap. The top speed stays, so nobody just flies past them on a straight. */
const WEAK = { hp: 0.35, grip: 0.16 };
const weaker = new Map<string, Real>();
/** The same car with a handicap, from 0 to 1. */
export function weakened(car: keyof typeof POWER, weak: number): Real {
  const full = raced(car);
  if (weak <= 0) return full;
  const key = `${car} ${weak.toFixed(2)}`;
  let r = weaker.get(key);
  if (!r) weaker.set(key, (r = { ...full, hp: full.hp * (1 - WEAK.hp * weak), grip: full.grip * (1 - WEAK.grip * weak) }));
  return r;
}
export const specNow = (r: Real, s: Spec): Spec => ({ ...s, vmax: r.top / 3.6, grip: (r.grip * 9.81) / 12, boost: { ...s.boost, top: Math.min(s.boost.top, BURST) } });

/** The weight of the car, for everything that already asks for one. `hold` is the grip that its kind has. */
/** A rider moves their own weight, so a bike keeps the one that all bikes have. */
export const weightOf = (r: Real, hold: number, bike = false): Weight => (bike ? SADDLE : { ...HEFT, grip: (r.grip * 9.81) / (12 * hold), peak: HEFT.peak * r.peak, raise: 1 - r.high, inertia: r.inertia, hand: r.hand });
/** The same grip as what a bike multiplies its own with. */
export const holdOf = (r: Real, hold: number): number => (r.grip * 9.81) / (12 * hold);

/** From this speed on, in m/s, the tyres put down all that they hold. */
export const UNDERWAY = 40;
/** First gear pulls as hard as it can up to this speed, in m/s. From there on the engine gives all that it has. */
const FIRST = 11;
const watts = (r: Real): number => (r.hp * 745.7) / r.kg;
/** How hard the engine turns the wheels, in m/s², when their rims go this fast. A wheel that spins takes the push out of the engine by itself. */
export const drives = (r: Real, rim: number): number => watts(r) / Math.max(FIRST, rim) * clamp(((r.top / 3.6) * 1.35 - rim) / 6, 0, 1);
/** How much more than the air alone holds a car back, so that `top` is what it reaches. */
const ROLLS = 1.13;
/** How hard the air holds it back at this speed, in m/s². `left` is how much of its top speed it has now, with chains, flat tyres or damage. */
export const airOf = (r: Real, pace: number, left = 1): number => watts(r) * pace ** 2 / ((r.top * left * ROLLS) / 3.6) ** 3;
