/** Where each kind of vehicle loses its time in whole races of nets: `node lost.mjs <brains> <map> <races> [first seed]`. It prints how far each kind is ahead of the middle of the field as the race goes on, and how often and how each of them goes out. */
import './real';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';
import { learned } from '../src/learned/pilots';
import { netsFrom } from './nets';

const [brains, map, many, first = '1'] = process.argv.slice(2);
await initPhysics();
const AT = [0.05, 1, 2, 3, 6, 10, 20, 40, 60, 90, 120, 150];
const far = Object.fromEntries(KINDS.map((k) => [k, AT.map(() => 0)]));
const count: Record<string, Record<string, number>> = Object.fromEntries(KINDS.map((k) => [k, {}]));
for (let seed = +first; seed < +first + +many; seed++) {
  const race = new Race(trackOf(map as MapId), [], seed, 3);
  for (const r of race.racers) race.equip(r.id, {});
  learned(race, netsFrom(brains));
  let i = 0;
  while (i < AT.length) {
    race.events = [];
    race.step();
    for (const e of race.events) if ('id' in e && typeof e.id === 'number' && race.racers[e.id]) { const c = count[race.racers[e.id].vehicle.kind]; c[e.type] = (c[e.type] ?? 0) + 1 / +many / 4; }
    if (race.time < AT[i]) continue;
    const middle = race.racers.map((r) => r.progress).sort((a, b) => a - b)[10];
    for (const r of race.racers) far[r.vehicle.kind][i] += (r.progress - middle) / +many / 4;
    i++;
  }
  race.dispose();
}
for (const k of KINDS) console.log(k.padEnd(7), far[k].map((x) => String(Math.round(x)).padStart(5)).join(''), JSON.stringify(Object.fromEntries(Object.entries(count[k]).map(([t, n]) => [t, +n.toFixed(1)]))));
