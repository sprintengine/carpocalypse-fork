import { againOf, lastsOf, RACK, RAM_PLATE, SOFT, SOLID, WINGS, type Fit } from './sim/addons';
import { MOVES, OTHERS } from './sim/moves';
import { alwaysChained, chained, chainedTop, KINDS, SPECS, type VehicleKind } from './sim/vehicle';

/** What the bars in the garage compare. */
export const STATS = ['speed', 'pull', 'grip', 'boost', 'move', 'tough'] as const;
export type Stat = (typeof STATS)[number];

/** Half of the way is dry, and the other half is as slippery as wet dirt or snow. */
const WET = 0.6;

/** What a vehicle can do with these add-ons, straight from the numbers that it drives with. */
function measured(kind: VehicleKind, fit: Fit): Record<Stat, number> {
  const s = SPECS[kind];
  const tyres = alwaysChained(kind) ? undefined : fit.tyres;
  const hold = (ground: number): number => (tyres === 'chained' ? chained(ground) : tyres === 'solid' ? ground * SOLID.grip : tyres === 'soft' ? ground * (ground < 1 ? 1 - SOFT.lack : SOFT.grip) : ground);
  return {
    speed: s.vmax * (tyres === 'chained' ? chainedTop(kind) : 1),
    pull: s.accel * (tyres === 'soft' ? SOFT.pull : 1) * (fit.body === 'ram' ? RAM_PLATE.pull : 1),
    grip: s.grip * (hold(1) + hold(WET)) / 2,
    boost: Math.log(s.boost.seconds * lastsOf(fit)),
    move: -Math.log((fit.move ? OTHERS : MOVES)[kind].again * againOf(fit)),
    // Heavy vehicles take more, and so does what is bolted on.
    tough: Math.log(s.mass * (tyres === 'solid' ? SOLID.tough : 1) / (fit.body === 'rack' ? RACK.weak ** 2 : fit.body === 'wings' ? WINGS.tossed : 1)),
  };
}

/** From the worst to the best that any vehicle can have. */
const RANGE = ((): Record<Stat, [number, number]> => {
  const fits: Fit[] = [{}, { tyres: 'chained' }, { tyres: 'solid', engine: 'charger' }, { tyres: 'soft', engine: 'tank' }, { body: 'ram' }, { body: 'rack', engine: 'charger', move: 'other' }, { engine: 'tank', move: 'other' }];
  const all = KINDS.flatMap((k) => fits.map((f) => measured(k, f)));
  return Object.fromEntries(STATS.map((s) => [s, [Math.min(...all.map((m) => m[s])), Math.max(...all.map((m) => m[s]))]])) as Record<Stat, [number, number]>;
})();

/** How long each bar is, from 10 to 100. */
export function stats(kind: VehicleKind, fit: Fit = {}): Record<Stat, number> {
  const m = measured(kind, fit);
  return Object.fromEntries(STATS.map((s) => {
    const [low, high] = RANGE[s];
    return [s, 10 + (90 * (m[s] - low)) / (high - low)];
  })) as Record<Stat, number>;
}
/** How heavy a vehicle is, on the same scale. No add-on changes that. */
export function weight(kind: VehicleKind): number {
  const all = KINDS.map((k) => Math.log(SPECS[k].mass));
  const [low, high] = [Math.min(...all), Math.max(...all)];
  return 10 + (90 * (Math.log(SPECS[kind].mass) - low)) / (high - low);
}
