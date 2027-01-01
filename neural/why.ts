import './real';
import type { Mode } from '../src/sim/arena';
import { trackOf, type MapId } from '../src/sim/maps';
import { racing } from '../src/sim/out';
import { initPhysics, Race } from '../src/sim/race';
import { learned } from '../src/learned/pilots';
import { netsFrom } from './nets';
const [mode, map, brains, many, first] = process.argv.slice(2);
await initPhysics();
const netOf = netsFrom(brains);
for (let seed = +first; seed < +first + +many; seed++) {
  const race = new Race(trackOf(map as MapId), [], seed, undefined, undefined, 'carnage', mode as Mode);
  const taught = (id: number): boolean => (id + seed) % 2 === 1;
  learned(race, netOf, (r) => taught(r.id));
  const down = race.racers.map(() => false);
  const hitBy = race.racers.map(() => ({ at: -9, by: -1 }));
  const inner = race.bounty as unknown as { wrong(r: { id: number }, by: { id: number }): void } | null;
  if (inner) { const w = inner.wrong.bind(inner); inner.wrong = (r, by) => { w(r, by); if (r.id !== by.id) hitBy[r.id] = { at: race.time, by: by.id }; }; }
  while (race.racers.some(racing) && race.time < 500) {
    race.events = [];
    race.step();
    for (const r of race.racers) {
      const d = !!r.ragdoll || r.burn > 0;
      if (d && !down[r.id] && racing(r)) {
        const near = race.racers.filter((o) => o !== r && Math.hypot(o.vehicle.pos.x - r.vehicle.pos.x, o.vehicle.pos.z - r.vehicle.pos.z) < 9).length;
        const cal = race.calamity?.hits.has(r.id) && race.calamity.age < 12;
        const imp = race.events.filter((e) => 'id' in e && e.id === r.id).map((e) => e.type).join('+');
        console.log(JSON.stringify({ map, new: taught(r.id), kind: r.vehicle.kind, t: +race.time.toFixed(0), s: Math.round(r.s), how: r.burn > 0 ? 'lava' : cal ? 'calamity' : race.time - hitBy[r.id].at < 2.5 ? 'foe' : near ? 'near' : 'alone', imp, v: Math.round(r.vehicle.speed) }));
      }
      down[r.id] = d;
    }
  }
  race.dispose();
}
