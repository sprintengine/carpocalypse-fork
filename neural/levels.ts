/**
 * Runs whole races between bots alone on each level, as the game has them, and says how long they take: `node levels.mjs [seeds] [map,map] [level,level]`.
 * It prints one line of JSON for each map and level. `win` is when the first of them is in the finish, `mid` when half of them are, and the rest is counted for each race.
 */
import './real';
import { teach } from '../server/brains';
import { BITES, learns, type Bite } from '../src/sim/cast';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';

const [many = '2', maps = 'canyon,snowpark,cauldron,jungle,stormcoast,carnival,runaway', levels = BITES.join()] = process.argv.slice(2);
await initPhysics();
for (const map of maps.split(',') as MapId[]) for (const word of levels.split(',')) {
  const bite = word as Bite;
  const [wins, mids]: number[][] = [[], []];
  const n = { falls: 0, wrecks: 0, rages: 0, moves: 0, out: 0 };
  for (let seed = 1; seed <= +many; seed++) {
    const race = new Race(trackOf(map), [], seed, undefined, undefined, bite);
    // As in the game, only the harder bots drive with what they have learned.
    if (learns(bite, 'race')) teach(race, map);
    await new Promise((done) => setTimeout(done, 300));
    const half = race.racers.length >> 1;
    while (race.time < 500 && race.racers.filter((r) => r.finishedAt !== null).length < half + 1) {
      race.events = [];
      race.step();
      for (const { type } of race.events) {
        if (type === 'reset') n.falls++;
        if (type === 'rage') n.rages++;
        if (type === 'skill') n.moves++;
        if (type === 'thrown') n.wrecks++;
      }
    }
    const times = race.racers.map((r) => r.finishedAt ?? 500).sort((a, b) => a - b);
    wins.push(times[0]);
    mids.push(times[half]);
    if (times[half] >= 500) n.out++;
    race.dispose();
  }
  const mean = (of: number[]): number => +(of.reduce((a, b) => a + b, 0) / of.length).toFixed(1);
  console.log(JSON.stringify({ map, level: bite, win: mean(wins), mid: mean(mids), ...Object.fromEntries(Object.entries(n).map(([k, v]) => [k, +(v / +many).toFixed(1)])) }));
}
