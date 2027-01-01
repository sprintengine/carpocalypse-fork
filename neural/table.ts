/**
 * Times every vehicle on every race map, alone on the road, with the net or with a bot: `node table.mjs <brain.json | bot> <seeds> [map,map] [kind,kind]`.
 * It prints one line of JSON for each. The net takes the roads that the bots would pick, a few times over, and `best` is its quickest try.
 */
import './real';
import { readFileSync } from 'node:fs';
import { trackOf, type MapId } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import type { VehicleKind } from '../src/sim/vehicle';
import { act, DOES, HOLD, look, Net, SEES } from '../src/learned/driver';

const [who, many = '3', maps = 'canyon,snowpark,cauldron,jungle,stormcoast,carnival,runaway', kinds = 'buggy,jeep,bike,truck,tanker'] = process.argv.slice(2);
await initPhysics();
const net = who === 'bot' ? null : new Net(JSON.parse(readFileSync(who, 'utf8')));
const see = new Float32Array(SEES);

for (const map of maps.split(',') as MapId[]) for (const kind of kinds.split(',') as VehicleKind[]) {
  const track = trackOf(map);
  const laps = track.round ? 2 : 1;
  const times: number[] = [];
  let [falls, lost] = [0, 0];
  for (let seed = 1; seed <= +many; seed++) {
    const race = new Race(track, [kind], seed, laps, 1);
    const r = race.racers[0];
    if (!net) Object.assign(r, { bot: true, skill: 1 });
    let last: number[] = Array(DOES).fill(0);
    // Whoever is this slow is lost.
    const cap = (track.distance(laps) / 12) | 0;
    for (let k = 0; r.finishedAt === null && race.time < cap;) {
      if (net && race.time + DT >= 0) {
        if (k++ % HOLD === 0) {
          look(race, r, last, see);
          const a = net.run(see);
          last = [Math.max(-1, Math.min(1, a[0])), Math.max(-1, Math.min(1, a[1])), ...[2, 3, 4].map((d) => (a[d] > 0 ? 1 : 0)), 0];
        }
        act(r, last);
      }
      // The race puts bots back that get no further, and this one would be a bot.
      if (net && race.time - Math.max(0, r.farAt) > 9) race.reset(r);
      race.events = [];
      race.step();
      falls += race.events.filter((e) => e.type === 'reset').length;
    }
    if (r.finishedAt === null) lost++;
    else times.push(r.finishedAt);
    race.dispose();
  }
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  console.log(JSON.stringify({ map, kind, mean: +mean.toFixed(1), best: +Math.min(...times).toFixed(1), falls: +(falls / +many).toFixed(1), lost }));
}
