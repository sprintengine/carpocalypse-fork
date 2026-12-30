/** Only in the version for trying the learned bots, which `try.config.ts` builds. */
import type { Fit } from '../src/sim/addons';
import { CAST } from '../src/sim/cast';
import type { Race } from '../src/sim/race';
import type { Net } from './driver';
import { learned } from './pilots';
import { unpack } from './unpack';

const files = import.meta.glob<string>('./brains/*.bin', { query: '?url', import: 'default', eager: true });
/** The add-ons that suit each character best on each map, as `pick_outfits.py` found them. */
const outfits = Object.values(import.meta.glob<Record<string, Record<string, Fit>>>('./brains/outfits.json', { import: 'default', eager: true }))[0] ?? {};
const got = new Map<string, Promise<Net>>();
/** The net for this vehicle on this map, or the one for all the vehicles there, or the one for all the maps. */
const load = (map: string, kind: string): Promise<Net> => {
  const file = files[`./brains/${map}-${kind}.bin`] ?? files[`./brains/${map}.bin`] ?? files['./brains/all.bin'];
  if (!got.has(file)) got.set(file, fetch(file).then((r) => r.arrayBuffer()).then(unpack));
  return got.get(file)!;
};

/** Gives the bots of this race their nets. Until one is there, which takes less than the countdown, they drive the way they always did. */
export function teach(race: Race, map: string): void {
  const picked = (): boolean => localStorage.getItem('bots') !== 'easy';
  if (picked()) for (const r of race.racers) if (r.mind && outfits[map]?.[CAST.indexOf(r.mind)]) race.equip(r.id, outfits[map][CAST.indexOf(r.mind)]);
  const nets = new Map<string, Net>();
  for (const kind of new Set(race.racers.map((r) => r.vehicle.kind))) void load(map, kind).then((n) => nets.set(kind, n));
  learned(race, (r) => nets.get(r.vehicle.kind) ?? null, picked);
}
