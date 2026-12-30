import { rng } from '../src/sim/noise';
import type { MapId, Mode } from '../src/sim/maps';

/** Who drives what: `usual` is the bots as they are, and in `addons` everybody has drawn lots for their add-ons. */
export type Field = 'usual' | 'addons';

/** One match. The same one always goes the same way, whoever plays it and whatever is played beside it. */
export interface Job { mode: Mode; map: MapId; field: Field; seed: number }

/** What was asked for. `races` is for each map. */
export interface Order { mode: Mode; maps: MapId[]; races: number; base: number; workers: number; field?: Field }

const mix = (n: number): number => Math.floor(rng(n)() * 2 ** 32);

/**
 * The seed of match `i`. The numbers behind each other never meet within one map and field. More matches keep the ones from
 * before, and a map on its own gets the same matches as beside the others.
 */
export function seedOf(base: number, map: string, field: string, i: number): number {
  const start = [...`${map} ${field}`].reduce((n, c) => mix(n ^ c.charCodeAt(0)), mix(base));
  return (start + i) >>> 0;
}

export const jobsOf = ({ mode, maps, races, base, field = 'usual' }: Order): Job[] =>
  maps.flatMap((map) => Array.from({ length: races }, (_, i) => ({ mode, map, field, seed: seedOf(base, map, field, i) })));
