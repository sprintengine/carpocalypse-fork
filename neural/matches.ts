/** A net against the bots of the game on an arena: `node matches.mjs <mode> <map> <brain> <matches> [first seed]`. Half of each match, or one of the two teams, has the net, and the halves swap from match to match. */
import { readFileSync } from 'node:fs';
import type { Mode } from '../src/sim/arena';
import type { Bite } from '../src/sim/cast';
import { pointsOf } from '../src/sim/infected';
import { heistOf } from '../src/sim/heist';
import { trackOf, type MapId } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { Net } from '../src/learned/driver';
import { corrected } from '../src/learned/arena';

const [mode, map, brain, many = '4', first = '1'] = process.argv.slice(2);
await initPhysics();
const net = new Net(JSON.parse(readFileSync(brain, 'utf8')));
for (let seed = +first; seed < +first + +many; seed++) {
  const race = new Race(trackOf(map as MapId), [], seed, undefined, undefined, (process.env.BITE ?? 'carnage') as Bite, mode as Mode);
  // Two who follow each other have the same kind of car.
  const taught = (id: number): boolean => (race.crew ? race.crew.side[id] + 1 + seed : race.teams ? id + seed : id + (id >> 1) + (seed >> 1) + seed) % 2 === 1;
  corrected(race, () => net, (r) => taught(r.id));
  if (race.teams) {
    const { teams } = race;
    while (!teams.over) race.step();
    const mine = (1 + seed) % 2;
    const broke = [mine, 1 - mine].map((side) => race.racers.reduce((n, r) => n + (r.id % 2 === side ? teams.lives[r.id].broke : 0), 0));
    console.log(JSON.stringify({ map, seed, net: +teams.score[mine].toFixed(1), hand: +teams.score[1 - mine].toFixed(1), won: teams.won === 'draw' ? 0.5 : +(teams.won === mine), broke, time: Math.round(race.time) }));
    race.dispose();
    continue;
  }
  const heist = heistOf(race);
  if (heist) {
    const side = seed % 2;
    let steps = 0;
    while (!heist.over && steps++ < 60 * 900) race.step();
    const sum = (of: (team: number) => number, way: number): number => [0, 1, 2, 3].reduce((n, t) => n + (t % 2 === way ? of(t) : 0), 0);
    const dealt = (team: number): number => race.racers.reduce((n, r) => n + (race.crew!.side[r.id] === team ? heist.points[r.id] : 0), 0);
    console.log(JSON.stringify({ map, seed, net: sum((t) => heist.tally[t].won, side), hand: sum((t) => heist.tally[t].won, 1 - side), won: +(heist.table[0] % 2 === side), broke: [side, 1 - side].map((w) => Math.round(sum(dealt, w))), metres: [side, 1 - side].map((w) => Math.round(sum((t) => heist.tally[t].metres, w))), time: Math.round(race.time) }));
    race.dispose();
    continue;
  }
  const g = race.infected!;
  const [lava, hunted] = [0, 1].map(() => race.racers.map(() => 0));
  while (!g.over && race.time < 600) {
    race.events = [];
    race.step();
    for (const e of race.events) if (e.type === 'broke') lava[e.id]++;
    if (g.ended === null) for (const r of race.racers) if (g.sick(r) && !g.held(r)) hunted[r.id] += 1 / 60;
  }
  const order = g.ranking;
  for (const r of race.racers) {
    const p = g.patients[r.id];
    console.log(JSON.stringify({ map, seed, kind: r.vehicle.kind, new: taught(r.id), place: order.indexOf(r) + 1, points: pointsOf(p), lasted: +p.lasted.toFixed(1), hunted: +hunted[r.id].toFixed(1), caught: p.caught, stood: p.stood, lava: lava[r.id] }));
  }
  race.dispose();
}
