/**
 * Finds the best add-ons for every character: `node outfits.mjs <brains> <map> <races> <seed>`. In every race each of them drives with add-ons by lot. It prints a line for
 * each of them and each race: the add-ons, the seconds, the falls, and the points for their style. `pick_outfits.py` works out what each add-on is worth.
 */
import { readFileSync } from 'node:fs';
import { ADDONS_OF, SLOTS, type Fit } from '../src/sim/addons';
import { CAST } from '../src/sim/cast';
import { trackOf, type MapId } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import { initPhysics, Race } from '../src/sim/race';
import { RACING, RACING_CHOPPER, type VehicleKind } from '../src/sim/vehicle';
import { learned } from '../src/learned/pilots';
import { netsFrom } from './nets';
import { FALL, judge } from './style';

const [brains, map, many, first, sets] = process.argv.slice(2);
/** Three whole ways to play, which `sets` races against each other instead. The last one is about the special move: whose other one belongs to that way. */
const WAYS: [string, Fit, string[]][] = [
  ['smasher', { tyres: 'solid', engine: 'redline', body: 'ram' }, ['buggy', 'tanker']],
  ['racer', { tyres: 'soft', engine: 'tank', body: 'wings' }, ['jeep', 'bike', 'truck']],
  ['trickster', { tyres: 'chained', engine: 'charger', body: 'rack' }, []],
];
/** Tries other numbers: `TWEAK='{"truck":{"vmax":32}}'`. */
for (const [kind, more] of Object.entries(JSON.parse(process.env.TWEAK ?? '{}') as Record<string, object>)) { Object.assign(RACING[kind as VehicleKind], more); if (kind === 'bike') Object.assign(RACING_CHOPPER, more); }
/** The best add-ons, when `sets` is a file from `pick_outfits.py`. Then everybody drives with theirs, as in the game. */
const best = sets?.endsWith('.json') ? (JSON.parse(readFileSync(sets, 'utf8')) as Record<string, Record<string, Fit>>) : null;
await initPhysics();
/** With `bots` for the brains, the bots of the game drive. Whatever is too strong for both kinds of drivers is too strong. */
const netOf = brains === 'bots' ? null : netsFrom(brains);
for (let seed = +first; seed < +first + +many; seed++) {
  const rand = rng(seed * 7919);
  const race = new Race(trackOf(map as MapId), [], seed, 3);
  // `HARM=1` races with full damage, and `HARM=off` without any, when trees stand for good.
  race.harm = process.env.HARM === '1';
  race.fells = process.env.HARM !== 'off';
  const points = race.racers.map(() => 0);
  const falls = race.racers.map(() => 0);
  const ways: string[] = [];
  const fits = race.racers.map((r) => {
    if (best) {
      const fit = best[map][CAST.indexOf(r.mind!)];
      race.equip(r.id, fit);
      return fit;
    }
    if (sets) {
      const [way, fit, other] = WAYS[Math.floor(rand() * WAYS.length)];
      ways[r.id] = way;
      race.equip(r.id, { ...fit, ...(other.includes(r.vehicle.kind) && { move: 'other' as const }) });
      return fit;
    }
    const fit = Object.fromEntries(SLOTS.map((s) => [s, [undefined, ...ADDONS_OF[s]][Math.floor(rand() * (ADDONS_OF[s].length + 1))]]).filter(([, a]) => a)) as Fit;
    race.equip(r.id, fit);
    return fit;
  });
  judge(race, (r) => r.mind ?? { temper: 0.5, sly: 0.5 }, (r, x) => void (points[r.id] += x));
  if (netOf) learned(race, netOf, () => true);
  while (race.racers.some((r) => r.finishedAt === null) && race.time < 450) {
    race.events = [];
    race.step();
    for (const e of race.events) if (e.type === 'reset') { falls[e.id]++; points[e.id] -= 1 + FALL * (1 - (race.racers[e.id].mind?.temper ?? 0.5)); }
  }
  race.racers.forEach((r, i) => console.log(JSON.stringify({ map, seed, who: CAST.indexOf(r.mind!), name: r.mind?.name, kind: r.vehicle.kind, way: ways[r.id], ...fits[i], time: +(r.finishedAt ?? 450).toFixed(1), place: r.place, falls: falls[i], points: +points[i].toFixed(1) })));
  race.dispose();
}
