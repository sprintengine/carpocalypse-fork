/** New nets against old ones: `node duel.mjs <new brains> <old brains> <map> <races> [first seed]`, with the brains as in `nets.ts`. Half of each kind of vehicle has the new one, and they swap from race to race. `OUTFITS=<outfits.json>` gives that half other add-ons as well. */
import './real';
import { readFileSync } from 'node:fs';
import outfits from '../src/learned/brains/outfits.json';
import type { Fit } from '../src/sim/addons';
import { CAST } from '../src/sim/cast';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { RACING, type VehicleKind } from '../src/sim/vehicle';
import { learned } from '../src/learned/pilots';
import { netsFrom } from './nets';

const [young, old, map, many = '4', first = '1'] = process.argv.slice(2);
/** Tries other numbers: `TWEAK='{"truck":{"vmax":32}}'`. */
for (const [kind, more] of Object.entries(JSON.parse(process.env.TWEAK ?? '{}') as Record<string, object>)) Object.assign(RACING[kind as VehicleKind], more);
await initPhysics();
const [fresh, was] = [netsFrom(young), netsFrom(old)];
type Outfits = Record<string, Record<string, Fit>>;
const worn = outfits as unknown as Outfits;
const better = process.env.OUTFITS ? (JSON.parse(readFileSync(process.env.OUTFITS, 'utf8')) as Outfits) : worn;
for (let seed = +first; seed < +first + +many; seed++) {
  const race = new Race(trackOf(map as MapId), [], seed, 3);
  const isNew = (id: number): boolean => (id + seed) % 2 === 1;
  for (const r of race.racers) if (r.mind) race.equip(r.id, (isNew(r.id) ? better : worn)[map]?.[CAST.indexOf(r.mind)] ?? {});
  learned(race, (r) => (isNew(r.id) ? fresh : was)(r));
  const falls = race.racers.map(() => 0);
  while (race.racers.some((r) => r.finishedAt === null) && race.time < 450) {
    race.events = [];
    race.step();
    for (const e of race.events) if (e.type === 'reset') falls[e.id]++;
  }
  for (const r of race.racers) console.log(JSON.stringify({ map, seed, kind: r.vehicle.kind, new: isNew(r.id), place: r.place, time: +(r.finishedAt ?? 450).toFixed(1), falls: falls[r.id] }));
  race.dispose();
}
