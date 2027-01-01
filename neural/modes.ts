/** The nets of the race against the bots of the game in another mode on the roads: `node modes.mjs <mode> <map> <brains> <games> [first seed]`. Half of each kind of vehicle, or half of the teams, has a net, and they swap from game to game. `BITE=hard` plays on that level, `WEAR=1` gives all of them the learned add-ons, and `AGAINST=<brains>` gives the other half nets too. */
import './real';
import before from '../src/learned/brains/outfits.json';
import real from '../src/learned/brains/outfits-real.json';
import type { Mode } from '../src/sim/arena';
import type { Fit } from '../src/sim/addons';
import { CAST, type Bite } from '../src/sim/cast';
import { Convoy } from '../src/sim/convoy';
import { trackOf, type MapId } from '../src/sim/maps';
import { racing } from '../src/sim/out';
import { initPhysics, Race } from '../src/sim/race';
import { REAL_GAMES } from '../src/sim/real';
import { learned } from '../src/learned/pilots';
import { netsFrom } from './nets';

const [mode, map, brains, many = '4', first = '1'] = process.argv.slice(2);
await initPhysics();
const netOf = netsFrom(brains);
const other = process.env.AGAINST ? netsFrom(process.env.AGAINST) : null;
const best = (REAL_GAMES.has(mode as Mode) ? real : before) as unknown as Record<string, Record<string, Fit>>;
for (let seed = +first; seed < +first + +many; seed++) {
  const race = new Race(trackOf(map as MapId), [], seed, undefined, undefined, (process.env.BITE ?? 'carnage') as Bite, mode as Mode);
  // Where there are teams, all of a team drive the same way.
  const taught = (id: number): boolean => ((race.crew?.side[id] ?? id) + seed) % 2 === 1;
  if (process.env.WEAR) for (const r of race.racers) if (r.mind) race.equip(r.id, best[map]?.[CAST.indexOf(r.mind)] ?? {});
  if (other) learned(race, (r) => (taught(r.id) ? netOf : other)(r));
  else learned(race, netOf, (r) => taught(r.id));
  const falls = race.racers.map(() => 0);
  while (race.racers.some(racing) && race.time < 600) {
    race.events = [];
    race.step();
    for (const e of race.events) if (e.type === 'reset') falls[e.id]++;
  }
  for (const r of race.racers) console.log(JSON.stringify({ map, seed, kind: r.vehicle.kind, new: taught(r.id), place: r.place, time: +(r.finishedAt ?? r.outAt ?? 600).toFixed(1), out: r.outAt !== null, falls: falls[r.id], ...(race.rules instanceof Convoy ? { side: race.crew!.side[r.id], team: race.rules.placeOf(race.crew!.side[r.id]) } : {}), laps: +(r.progress / race.track.length).toFixed(2) }));
  race.dispose();
}
