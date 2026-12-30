/** Gives the bots of a race what they have learned. `neural/README.md` says how they learn. */
import type { Fit } from '../sim/addons';
import { CAST } from '../sim/cast';
import type { Race } from '../sim/race';
import type { Net } from './driver';
import { learned } from './pilots';
import { unpack } from './unpack';

/** One small file for each map and vehicle, which only loads when it is needed. */
const files = import.meta.glob<string>('./brains/*.bin', { query: '?url&no-inline', import: 'default', eager: true });
/** The add-ons that suit each character best on each map, as `neural/pick_outfits.py` has found them. */
const outfits = Object.values(import.meta.glob<Record<string, Record<string, Fit>>>('./brains/outfits.json', { import: 'default', eager: true }))[0] ?? {};
const got = new Map<string, Promise<Net>>();
const load = (file: string): Promise<Net> => {
  const net = got.get(file) ?? fetch(file).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(r.statusText)))).then(unpack);
  got.set(file, net);
  // Without a connection the next race tries again.
  net.catch(() => got.delete(file));
  return net;
};

/** Until a net is there, which takes less than the countdown, and where there is none, the bots drive as they always did. */
export function teach(race: Race, map: string): void {
  for (const r of race.racers) {
    const fit = r.mind && outfits[map]?.[CAST.indexOf(r.mind)];
    if (r.bot && fit) race.equip(r.id, fit);
  }
  const nets = new Map<string, Net>();
  for (const kind of new Set(race.racers.filter((r) => r.bot).map((r) => r.vehicle.kind))) {
    const file = files[`./brains/${map}-${kind}.bin`];
    if (file) load(file).then((net) => nets.set(kind, net), () => {});
  }
  learned(race, (r) => nets.get(r.vehicle.kind) ?? null);
}
