import { againOf, lastsOf, RACK, RAM_PLATE, SOFT, SOLID, WINGS, type Fit } from './sim/addons';
import type { Mode } from './sim/arena';
import { MOVES, OTHERS } from './sim/moves';
import { RALLY, RALLY_CARS, type RallyCar } from './sim/rallycars';
import { raced, REAL_GAMES, specNow } from './sim/real';
import { alwaysChained, chained, chainedTop, KINDS, RACING, SPECS, type Spec, type VehicleKind } from './sim/vehicle';

/** What the bars in the garage compare. */
export const STATS = ['speed', 'pull', 'grip', 'boost', 'move', 'tough'] as const;
export type Stat = (typeof STATS)[number];

/** Half of the way is dry, and the other half is as slippery as wet dirt or snow. */
const WET = 0.6;

/** How hard the engine pulls, for its weight. */
const pulls = (car: VehicleKind | RallyCar): number => raced(car).hp / raced(car).kg;
/** The realistic vehicles. What they pull is only compared with each other. */
const REAL = Object.fromEntries(KINDS.map((k) => [k, { ...specNow(raced(k), RACING[k]), accel: pulls(k) }])) as Record<VehicleKind, Spec>;
/** The numbers that the vehicles drive with in a game, as in `race.ts`. */
const numbers = (mode: Mode): Record<VehicleKind, Spec> => (REAL_GAMES.has(mode) ? REAL : mode === 'test' ? RACING : SPECS);

/** What a vehicle can do with these add-ons, straight from the numbers that it drives with. */
function measured(specs: Record<VehicleKind, Spec>, kind: VehicleKind, fit: Fit): Record<Stat, number> {
  const s = specs[kind];
  const tyres = alwaysChained(kind) ? undefined : fit.tyres;
  const hold = (ground: number): number => (tyres === 'chained' ? chained(ground) : tyres === 'solid' ? ground * SOLID.grip : tyres === 'soft' ? ground * (ground < 1 ? 1 - SOFT.lack : SOFT.grip) : ground);
  return {
    speed: s.vmax * (tyres === 'chained' ? chainedTop(kind) : 1),
    pull: Math.log(s.accel * (tyres === 'soft' ? SOFT.pull : 1) * (fit.body === 'ram' ? RAM_PLATE.pull : 1)),
    grip: s.grip * (hold(1) + hold(WET)) / 2,
    boost: Math.log(s.boost.seconds * lastsOf(fit)),
    move: -Math.log((fit.move ? OTHERS : MOVES)[kind].again * againOf(fit)),
    // Heavy vehicles take more, and so does what is bolted on.
    tough: Math.log(s.mass * (tyres === 'solid' ? SOLID.tough : 1) / (fit.body === 'rack' ? RACK.weak ** 2 : fit.body === 'wings' ? WINGS.tossed : 1)),
  };
}

/** From the worst to the best that any vehicle can have, with any of these numbers. */
const RANGES = new Map([REAL, RACING, SPECS].map((specs) => {
  const fits: Fit[] = [{}, { tyres: 'chained' }, { tyres: 'solid', engine: 'charger' }, { tyres: 'soft', engine: 'tank' }, { body: 'ram' }, { body: 'rack', engine: 'charger', move: 'other' }, { engine: 'tank', move: 'other' }];
  const all = KINDS.flatMap((k) => fits.map((f) => measured(specs, k, f)));
  return [specs, Object.fromEntries(STATS.map((s) => [s, [Math.min(...all.map((m) => m[s])), Math.max(...all.map((m) => m[s]))]])) as Record<Stat, [number, number]>];
}));

/** How long each bar is, from 10 to 100, in this game. */
export function stats(kind: VehicleKind, fit: Fit = {}, mode: Mode = 'race'): Record<Stat, number> {
  const specs = numbers(mode);
  const m = measured(specs, kind, fit);
  return Object.fromEntries(STATS.map((s) => {
    const [low, high] = RANGES.get(specs)![s];
    return [s, 10 + (90 * (m[s] - low)) / (high - low)];
  })) as Record<Stat, number>;
}
/** The same bars for the cars of a rally, which are only compared with each other. Speed is how soon they are fast as much as how fast they get. */
export function rallyStats(car: RallyCar): { speed: number; grip: number; weight: number } {
  const of = (c: RallyCar): number[] => {
    const { top, grip, kg } = raced(c);
    // They all have the same tyres, and some hold better at the back.
    return [Math.log(pulls(c)) + Math.log(top), grip * (1 + RALLY[c].hold), Math.log(kg)];
  };
  const all = RALLY_CARS.map(of);
  const [speed, grip, weight] = of(car).map((v, i) => {
    const [low, high] = [Math.min(...all.map((a) => a[i])), Math.max(...all.map((a) => a[i]))];
    return 45 + (55 * (v - low)) / (high - low);
  });
  return { speed, grip, weight };
}
/** How heavy a vehicle is, on the same scale. No add-on changes that. */
export function weight(kind: VehicleKind): number {
  const all = KINDS.map((k) => Math.log(SPECS[k].mass));
  const [low, high] = [Math.min(...all), Math.max(...all)];
  return 10 + (90 * (Math.log(SPECS[kind].mass) - low)) / (high - low);
}
