/** Where and why the vehicles leave the road: `node falls.mjs <brains> <map> <races>`. It prints every fall with the kind, the distance along the lap and what came just before it. */
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { learned } from '../src/learned/pilots';
import { netsFrom } from './nets';
import './real';

const [brains, map, many] = process.argv.slice(2);
await initPhysics();
const nets = netsFrom(brains);
for (let seed = 1; seed <= +many; seed++) {
  const race = new Race(trackOf(map as MapId), [], seed, 3);
  learned(race, nets, () => true);
  const before = race.racers.map(() => [] as string[]);
  const at = race.racers.map(() => 0);
  while (race.racers.some((r) => r.finishedAt === null) && race.time < 300) {
    race.events = [];
    race.step();
    for (const r of race.racers) if (!r.ragdoll && r.vehicle.crewed && r.vehicle.grounded) at[r.id] = r.s;
    for (const e of race.events) {
      if (!('id' in e) || typeof e.id !== 'number') continue;
      if (e.type !== 'reset') { if (!['boost', 'style', 'impact', 'pickup'].includes(e.type)) before[e.id] = [...before[e.id].slice(-2), `${e.type}@${race.time.toFixed(0)}`]; continue; }
      console.log(JSON.stringify({ kind: race.racers[e.id].vehicle.kind, at: Math.round(at[e.id] / 50) * 50, time: Math.round(race.time), why: before[e.id].filter((b) => race.time - +b.split('@')[1] < 6).map((b) => b.split('@')[0]).join(',') }));
      before[e.id] = [];
    }
  }
  race.dispose();
}
