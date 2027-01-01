/** A net against the bots of the game in a Tanker Heist: `node heist.mjs <map> <brain> <matches> [first seed]`. Two of the four teams have the net. Every match is played twice, and the sides swap. `BITE=hard` plays it on that level, and with `AGAINST=<brain>` the other two teams have that net. */
import './real';
import { readFileSync } from 'node:fs';
import type { Bite } from '../src/sim/cast';
import { heistOf } from '../src/sim/heist';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { Net } from '../src/learned/driver';
import { corrected } from '../src/learned/heist';

const [map, brain, many = '4', first = '1'] = process.argv.slice(2);
await initPhysics();
const read = (file: string): Net => new Net(JSON.parse(readFileSync(file, 'utf8')));
const net = read(brain);
const other = process.env.AGAINST ? read(process.env.AGAINST) : null;
for (let seed = +first * 2; seed < (+first + +many) * 2; seed++) {
  // Every match is played twice, and the halves swap.
  const race = new Race(trackOf(map as MapId), [], seed >> 1, undefined, undefined, (process.env.BITE ?? 'carnage') as Bite, 'heist');
  corrected(race, (r) => ((race.crew!.side[r.id] + 1 + seed) % 2 === 1 ? net : other));
  const heist = heistOf(race)!;
  const side = seed % 2;
  let steps = 0;
  while (!heist.over && steps++ < 60 * 900) race.step();
  const sum = (of: (team: number) => number, way: number): number => [0, 1, 2, 3].reduce((n, t) => n + (t % 2 === way ? of(t) : 0), 0);
  const dealt = (team: number): number => race.racers.reduce((n, r) => n + (race.crew!.side[r.id] === team ? heist.points[r.id] : 0), 0);
  console.log(JSON.stringify({ map, seed, net: sum((t) => heist.tally[t].won, side), hand: sum((t) => heist.tally[t].won, 1 - side), won: +(heist.table[0] % 2 === side), broke: [side, 1 - side].map((w) => Math.round(sum(dealt, w))), metres: [side, 1 - side].map((w) => Math.round(sum((t) => heist.tally[t].metres, w))), time: Math.round(race.time) }));
  race.dispose();
}
