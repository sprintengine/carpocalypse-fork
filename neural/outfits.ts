/**
 * Finds the best add-ons for every character: `node outfits.mjs <brains> <map> <races> <seed>`. In every race each of them drives with add-ons by lot. It prints a line for
 * each of them and each race: the add-ons, the seconds, the falls, and the points for their style. `pick_outfits.py` works out what each add-on is worth.
 */
import { ADDONS_OF, SLOTS, type Fit } from '../src/sim/addons';
import { CAST } from '../src/sim/cast';
import { trackOf, type MapId } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import { initPhysics, Race } from '../src/sim/race';
import { learned } from './pilots';
import { netsFrom } from './nets';
import { FALL, judge } from './style';

const [brains, map, many, first] = process.argv.slice(2);
await initPhysics();
const netOf = netsFrom(brains);
for (let seed = +first; seed < +first + +many; seed++) {
  const rand = rng(seed * 7919);
  const race = new Race(trackOf(map as MapId), [], seed, 3);
  const points = race.racers.map(() => 0);
  const falls = race.racers.map(() => 0);
  const fits = race.racers.map((r) => {
    const fit = Object.fromEntries(SLOTS.map((s) => [s, [undefined, ...ADDONS_OF[s]][Math.floor(rand() * (ADDONS_OF[s].length + 1))]]).filter(([, a]) => a)) as Fit;
    race.equip(r.id, fit);
    return fit;
  });
  judge(race, (r) => r.mind ?? { temper: 0.5, sly: 0.5 }, (r, x) => void (points[r.id] += x));
  learned(race, netOf, () => true);
  while (race.racers.some((r) => r.finishedAt === null) && race.time < 450) {
    race.events = [];
    race.step();
    for (const e of race.events) if (e.type === 'reset') { falls[e.id]++; points[e.id] -= 1 + FALL * (1 - (race.racers[e.id].mind?.temper ?? 0.5)); }
  }
  race.racers.forEach((r, i) => console.log(JSON.stringify({ map, seed, who: CAST.indexOf(r.mind!), name: r.mind?.name, kind: r.vehicle.kind, ...fits[i], time: +(r.finishedAt ?? 450).toFixed(1), place: r.place, falls: falls[i], points: +points[i].toFixed(1) })));
  race.dispose();
}
