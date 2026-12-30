/** Full races in which the net drives every other bot: `node match.mjs <brain.json> <races> [map,map]`. It prints how both halves do. */
import { readFileSync } from 'node:fs';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race, type Racer } from '../src/sim/race';
import { Net } from './driver';
import { learned } from './pilots';

const [brains, many = '2', maps = 'canyon,snowpark,cauldron,jungle,stormcoast,carnival,runaway'] = process.argv.slice(2);
await initPhysics();
// `<brain.json>` or `<brain.json>,bike=<brain.json>`: the first one drives every vehicle that has none of its own.
const nets = new Map(brains.split(',').map((x) => [x.includes('=') ? x.split('=')[0] : '', new Net(JSON.parse(readFileSync(x.split('=').at(-1)!, 'utf8')))]));
const netOf = (r: Racer): Net => nets.get(r.vehicle.kind) ?? nets.get('')!;
for (const map of maps.split(',') as MapId[]) {
  const of = (): { place: number[]; time: number[]; falls: number; won: number; podium: number } => ({ place: [], time: [], falls: 0, won: 0, podium: 0 });
  const both = [of(), of()];
  for (let seed = 1; seed <= +many; seed++) {
    const race = new Race(trackOf(map), [], seed, 3);
    // Two who follow each other in the cast have the same vehicle, so each half gets one of them, and they swap from race to race.
    const side = (id: number): number => (id + seed) % 2;
    learned(race, netOf, (r) => side(r.id) === 1);
    while (race.racers.some((r) => r.finishedAt === null) && race.time < 600) {
      race.events = [];
      race.step();
      for (const e of race.events) if (e.type === 'reset') both[side(e.id)].falls++;
    }
    for (const r of race.racers) {
      const b = both[side(r.id)];
      b.place.push(r.place);
      if (r.finishedAt !== null) b.time.push(r.finishedAt);
      if (r.place === 1) b.won++;
      if (r.place <= 3) b.podium++;
    }
    race.dispose();
  }
  const mean = (l: number[]): number => +(l.reduce((a, b) => a + b, 0) / (l.length || 1)).toFixed(1);
  const say = (b: ReturnType<typeof of>): object => ({ place: mean(b.place), time: mean(b.time), won: b.won, podium: b.podium, falls: +(b.falls / +many / 10).toFixed(1), out: b.place.length - b.time.length });
  console.log(JSON.stringify({ map, bots: say(both[0]), net: say(both[1]) }));
}
