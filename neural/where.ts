/** Where and when the net falls in full races: `node where.mjs <brain.json> <map> <races>`. */
import './real';
import { readFileSync } from 'node:fs';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { Net } from '../src/learned/driver';
import { learned } from '../src/learned/pilots';

const [brain, map, many = '2'] = process.argv.slice(2);
await initPhysics();
const net = new Net(JSON.parse(readFileSync(brain, 'utf8')));
const count: Record<string, Record<string, number>> = {};
const add = (what: string, k: string): void => void ((count[what] ??= {})[k] = (count[what][k] ?? 0) + 1);
for (let seed = 1; seed <= +many; seed++) {
  const track = trackOf(map as MapId);
  const race = new Race(track, [], seed + 50, 3);
  learned(race, () => net, () => true);
  const was = race.racers.map(() => ({ s: 0, route: '', hit: -99, speed: 0 }));
  while (race.racers.some((r) => r.finishedAt === null) && race.time < 400) {
    race.events = [];
    race.step();
    for (const e of race.events as { type: string; id: number }[]) {
      if (/impact|wheel|struck|pop|push|thrown/.test(e.type) && was[e.id]) was[e.id].hit = race.time;
      if (e.type !== 'reset') continue;
      const w = was[e.id];
      const r = race.racers[e.id];
      add('kind', r.vehicle.kind);
      add('time', `${Math.floor(race.time / 20) * 20}`);
      add('place', `${w.route} ${Math.floor(w.s / 40) * 40}`);
      add('after a hit', String(race.time - w.hit < 6));
    }
    for (const r of race.racers) if (!r.vehicle.ghost && r.route) Object.assign(was[r.id], { s: r.s, route: track.routes.indexOf(r.route) });
  }
  race.dispose();
}
for (const [k, v] of Object.entries(count)) console.log(k, JSON.stringify(Object.entries(v).sort((a, b) => b[1] - a[1]).slice(0, 14)));
