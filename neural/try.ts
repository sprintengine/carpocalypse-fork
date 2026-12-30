/** Only in the version for trying the learned bots, which `try.config.ts` builds. */
import type { Race } from '../src/sim/race';
import type { Net } from './driver';
import { learned } from './pilots';
import { unpack } from './unpack';

const files = import.meta.glob<string>('./brains/*.bin', { query: '?url', import: 'default', eager: true });
const got = new Map<string, Promise<Net>>();
/** The net for this vehicle on this map, or the one for all the vehicles there, or the one for all the maps. */
const load = (map: string, kind: string): Promise<Net> => {
  const file = files[`./brains/${map}-${kind}.bin`] ?? files[`./brains/${map}.bin`] ?? files['./brains/all.bin'];
  if (!got.has(file)) got.set(file, fetch(file).then((r) => r.arrayBuffer()).then(unpack));
  return got.get(file)!;
};

/** Gives the bots of this race their nets. Until one is there, which takes less than the countdown, they drive the way they always did. */
export function teach(race: Race, map: string): void {
  const nets = new Map<string, Net>();
  for (const kind of new Set(race.racers.map((r) => r.vehicle.kind))) void load(map, kind).then((n) => nets.set(kind, n));
  learned(race, (r) => nets.get(r.vehicle.kind) ?? null, () => localStorage.getItem('bots') !== 'easy');
}
