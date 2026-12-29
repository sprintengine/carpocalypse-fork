import { rng } from '../src/sim/noise';
import type { MapId, Mode } from '../src/sim/maps';

/** Who drives what: `light` is bots as they are, and in `heavy` some of them drive the cars of people. Every check needs both. */
export const FIELDS = ['light', 'heavy'] as const;
/** In `addons` half of the cars are heavy too, and everybody has drawn lots for their add-ons. */
export type Field = (typeof FIELDS)[number] | 'addons';

/** One match. The same one always goes the same way, whoever plays it and whatever is played beside it. */
export interface Job { mode: Mode; map: MapId; field: Field; seed: number }

/** What was asked for. `races` is for each map and each field. */
export interface Order { mode: Mode; maps: MapId[]; races: number; base: number; workers: number; fields?: readonly Field[] }

const mix = (n: number): number => Math.floor(rng(n)() * 2 ** 32);

/**
 * The seed of match `i`. The numbers behind each other never meet within one map and field. More matches keep the ones from
 * before, and a map on its own gets the same matches as beside the others.
 */
export function seedOf(base: number, map: string, field: string, i: number): number {
  const start = [...`${map} ${field}`].reduce((n, c) => mix(n ^ c.charCodeAt(0)), mix(base));
  return (start + i) >>> 0;
}

export const jobsOf = ({ mode, maps, races, base, fields = FIELDS }: Order): Job[] =>
  maps.flatMap((map) => fields.flatMap((field) => Array.from({ length: races }, (_, i) => ({ mode, map, field, seed: seedOf(base, map, field, i) }))));
