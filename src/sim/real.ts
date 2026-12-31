import { clamp } from './noise';
import { RALLY_CARS, RALLY, type RallyCar } from './rallycars';
import { RIDE, type Ride } from './ride';
import { DRIVEN } from './tyre';
import { RACING, type VehicleKind } from './vehicle';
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
  /** How much of the power goes to the front wheels. */
  front: number;
  /** How hard the tyres hold on dry dirt, compared with the load on them, and how much of it a tyre keeps that slides or spins. */
  grip: number;
  keep: number;
  /** How much slip a tyre takes before it lets go, compared with normal. */
  peak: number;
  /** How much the car takes the gas away from wheels that spin, from 0 to 1. */
  traction: number;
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

const ALL = { grip: 2.4, keep: 0.8, peak: 1, traction: 0.6, lock: 0.62, hand: 3.6, counter: 0.6, calm: 1, stiff: 1, high: 0.45, inertia: 1.3 };
/** A rider who holds the gas back less than usual, or a slide would only cost speed. */
const RIDER = { traction: 0.4, keep: 1 };
/** How they ride: the back comes out less far, and the bike does not turn tighter than its tyres let it. */
export const RIDDEN: Ride = { ...RIDE, slide: 0.38, turn: 1 };
/** A car that only its back wheels push comes round much sooner, and a key gives all of the gas or none. */
const BEHIND = { traction: 0.85, counter: 0.9, calm: 1.5 };
const POWER: Record<VehicleKind | RallyCar, [hp: number, top: number]> = {
  jeep: [650, 200], buggy: [520, 205], truck: [1250, 185], tanker: [1500, 175], bike: [180, 200], tempest: [620, 215], valkyrie: [680, 225], stiletto: [480, 215], basilisk: [640, 210],
};
/**
 * Tyres as somebody measured them, for a car that drives like one of a rally. Fine gravel holds 0.9 times the load, and 0.76 once a tyre slides on it, in the notes
 * of rerbr on the tyres of Richard Burns Rally. A rally tyre holds best at about 16 degrees of slip on dirt, says ChassisSim. The yard gives gravel 0.61 of dry dirt.
 */
const MEASURED = { grip: 1.48, keep: 0.93, peak: 1.25, traction: 0.35, counter: 0.5, calm: 0.6, inertia: 1.1 };
/** A car as it would be, to begin with. */
export function realOf(car: keyof typeof POWER, measured = false): Real {
  const rally = RALLY_CARS.find((c) => c === car);
  const [hp, top] = POWER[car];
  const front = car === 'bike' ? 0 : rally ? RALLY[rally].fore : DRIVEN[car as 'jeep'].front;
  const behind = front < 0.2;
  return { ...ALL, ...(behind ? BEHIND : {}), ...(measured ? MEASURED : {}), ...(measured && behind ? { traction: 0.7, calm: 1, counter: 0.9 } : {}), ...(car === 'bike' ? RIDER : {}), hp, top, kg: (rally ? RALLY[rally] : RACING[car as 'jeep']).mass, front };
}

/** The weight of the car, for everything that already asks for one. `hold` is the grip that its kind has. */
/** A rider moves their own weight, so a bike keeps the one that all bikes have. */
export const weightOf = (r: Real, hold: number, bike = false): Weight => (bike ? SADDLE : { ...HEFT, grip: (r.grip * 9.81) / (12 * hold), peak: HEFT.peak * r.peak, raise: 1 - r.high, inertia: r.inertia, hand: r.hand });
/** The same grip as what a bike multiplies its own with. */
export const holdOf = (r: Real, hold: number): number => (r.grip * 9.81) / (12 * hold);

/** First gear pulls as hard as it can up to this speed, in m/s. From there on the engine gives all that it has. */
const FIRST = 11;
const watts = (r: Real): number => (r.hp * 745.7) / r.kg;
/** How hard the engine turns the wheels, in m/s², when their rims go this fast. A wheel that spins takes the push out of the engine by itself. */
export const drives = (r: Real, rim: number): number => watts(r) / Math.max(FIRST, rim) * clamp(((r.top / 3.6) * 1.35 - rim) / 6, 0, 1);
/** How hard the air holds it back at this speed, in m/s². */
export const airOf = (r: Real, pace: number): number => watts(r) * pace ** 2 / (r.top / 3.6) ** 3;
