/** How well all twenty do in a race with only nets or only bots, and what they do with their weapons: `node arms.mjs <brains|bots> <map> <races>`. */
import './real';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { netsFrom } from './nets';
import { learned } from '../src/learned/pilots';

const [brains, map, many = '2'] = process.argv.slice(2);
await initPhysics();
const netOf = brains === 'bots' ? null : netsFrom(brains);
const kinds: Record<string, { n: number; time: number; behind: number; falls: number; used: number; hits: number; bombs: number; near: number }> = {};
let blasts = 0;
const gaps: number[][] = [];
const lost: number[] = [];
for (let seed = 1; seed <= +many; seed++) {
  const race = new Race(trackOf(map as MapId), [], seed + 70, 3);
  if (netOf) learned(race, netOf, () => true);
  const of = (id: number): (typeof kinds)[string] => (kinds[race.racers[id].vehicle.kind] ??= { n: 0, time: 0, behind: 0, falls: 0, used: 0, hits: 0, bombs: 0, near: 0 });
  const falls = race.racers.map(() => 0);
  while (race.racers.some((r) => r.finishedAt === null) && race.time < 450) {
    race.events = [];
    race.step();
    for (const e of race.events) {
      if (e.type === 'reset') { of(e.id).falls++; falls[e.id]++; }
      if (e.type === 'move') of(e.id).used++;
      if (e.type === 'struck' && e.by >= 0) of(e.by).hits++;
      if (e.type === 'blast') blasts++;
      if (e.type === 'drop') {
        of(e.id).bombs++;
        const me = race.racers[e.id];
        // Somebody within 40 metres behind is worth a bomb.
        if (race.racers.some((o) => o !== me && me.progress - o.progress > 3 && me.progress - o.progress < 40)) of(e.id).near++;
      }
    }
  }
  const first = Math.min(...race.racers.map((r) => r.finishedAt ?? 999));
  gaps.push(race.racers.map((r) => Math.round((r.finishedAt ?? 999) - first)).sort((a, b) => a - b));
  race.racers.forEach((r, i) => {
    const k = of(r.id);
    k.n++;
    k.time += r.finishedAt ?? 450;
    k.behind += (r.finishedAt ?? 450) - first;
    lost.push(falls[i]);
  });
  race.dispose();
}
for (const [k, v] of Object.entries(kinds)) console.log(k, JSON.stringify(Object.fromEntries(Object.entries(v).map(([w, x]) => [w, w === 'n' ? x : +(x / v.n).toFixed(1)]))));
console.log('behind the winner', JSON.stringify(gaps), 'blasts', blasts);
