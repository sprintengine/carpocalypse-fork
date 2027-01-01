/** Lets the bots of a game on an arena play with habits drawn by lot, and writes who did how well: `node habits.mjs <mode> <middle.json> <width> <seed> <minutes>`. In infected each bot has its own habits, and in the other games each team. The habits are the logarithms of their factors. A width of 0 lets the middle play against the bots without any habits, or against those of another file in `AGAINST`. */
import './real';
import { readFileSync } from 'node:fs';
import type { Mode } from '../src/sim/arena';
import { DRIVING, habits, PLAYING, type Habit } from '../src/sim/habits';
import { pointsOf } from '../src/sim/infected';
import { trackOf, type MapId } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import type { Pilot } from '../src/sim/pilot';
import { initPhysics, Race } from '../src/sim/race';

const [mode, file, wide, first, minutes] = process.argv.slice(2);
const rival: number[] | null = process.env.AGAINST ? JSON.parse(readFileSync(process.env.AGAINST, 'utf8')) : null;
const keys: Habit[] = [...DRIVING, ...PLAYING[mode as keyof typeof PLAYING]];
const middle: number[] = JSON.parse(readFileSync(file, 'utf8'));
const maps = (mode === 'infected' ? ['ember', 'frost', 'gulch', 'dunes'] : ['ember', 'frost', 'gulch']) as MapId[];
const rand = rng(+first);
const normal = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
await initPhysics();
const end = Date.now() + +minutes * 60_000;
for (let k = 0; Date.now() < end; k++) {
  const map = maps[(k + +first) % maps.length];
  // With no width every match is played twice, and the sides swap.
  const seed = +wide ? Math.floor(rand() * 1e6) : +first * 1000 + Math.floor(k / maps.length / 2);
  const swap = Math.floor(k / maps.length) % 2;
  const race = new Race(trackOf(map), [], seed, undefined, undefined, 'carnage', mode as Mode);
  const pilot = (race as unknown as { pilot: Pilot }).pilot;
  const draw = (id: number): number[] | null => (+wide ? middle.map((m) => m + normal() * +wide) : (id + swap) % 2 ? middle : rival);
  const teams = race.teams ? [draw(0), draw(1)] : null;
  const own = race.racers.map((r) => (teams ? teams[r.id % 2] : draw(race.infected ? r.id + (r.id >> 1) : r.id)));
  own.forEach((x, id) => { pilot.habits[id] = habits(x ? Object.fromEntries(keys.map((key, i) => [key, Math.exp(x[i])])) : {}); });
  const { infected, teams: fight } = race;
  while (!(infected ?? fight)!.over && race.time < 900) { race.events = []; race.step(); }
  const say = (o: object): void => console.log(JSON.stringify(o));
  if (infected) race.racers.forEach((r, id) => { const p = infected.patients[id]; say({ map, kind: r.vehicle.kind, x: own[id], new: own[id] === middle, y: pointsOf(p), lasted: Math.round(p.lasted), caught: p.caught, stood: p.stood }); });
  else {
    const broke = [0, 1].map((t) => race.racers.reduce((n, r) => n + (r.id % 2 === t ? fight!.lives[r.id].broke : 0), 0));
    say({ map, x: teams, new: teams!.map((x) => x === middle), score: fight!.score, broke, won: fight!.won });
  }
  race.dispose();
}
