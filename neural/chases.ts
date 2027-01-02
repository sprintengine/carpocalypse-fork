/** Lets the bots of infected learn one side at a time. `node chases.mjs start <folder>` makes a folder for that from the habits in the game, and after it comes `node chases.mjs <hunting|hunted> <folder> <width> <seed> <minutes>`. Everybody on that side has habits of their own, drawn by lot around those of their vehicle in `<folder>/<side>.json`, and it writes how each of them did. The other side stays as it is, and is a mix of three ways to play. The habits are the logarithms of their factors. With `LEVEL=<level>` the match has that level, and the healthy always play as in carnage, so that nobody learns to catch only beginners. */
import './real';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Bite } from '../src/sim/cast';
import { DRIVING, habits, habitsOf, PLAYING, type Habit, type Habits, type Side } from '../src/sim/habits';
import type { Herd } from '../src/sim/herd';
import { trackOf, type MapId } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import { initPhysics, Race, type Racer } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';

const [side, folder, wide, first, minutes] = process.argv.slice(2) as [Side, string, string, string, string];
const other: Side = side === 'hunting' ? 'hunted' : 'hunting';
const keysOf = (s: Side): Habit[] => [...DRIVING, ...PLAYING[s]];
if ((side as string) === 'start') {
  mkdirSync(`${folder}/data`, { recursive: true });
  const write = (name: string, what: object): void => writeFileSync(`${folder}/${name}.json`, JSON.stringify(what));
  write('keys', { hunting: keysOf('hunting'), hunted: keysOf('hunted') });
  for (const s of ['hunting', 'hunted'] as const) write(s, Object.fromEntries(KINDS.map((kind) => [kind, keysOf(s).map((key) => Math.log(habitsOf('infected', 'carnage', kind, s)[key]))])));
  writeFileSync(`${folder}/side`, 'hunting\n');
  process.exit();
}
const read = (s: Side): Record<string, number[]> => JSON.parse(readFileSync(`${folder}/${s}.json`, 'utf8'));
const middle = { [side]: read(side), [other]: read(other) } as Record<Side, Record<string, number[]>>;
const maps = ['ember', 'frost', 'gulch', 'dunes', 'harbour'] as MapId[];
const rand = rng(+first);
const normal = (): number => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const made = (s: Side, x: number[]): Habits => habits(Object.fromEntries(keysOf(s).map((key, i) => [key, Math.exp(x[i])])));
await initPhysics();
// The first twelve bots have no Juggernaut and few of some others, so those take the places of people.
const end = Date.now() + +minutes * 60_000;
for (let k = 0; Date.now() < end; k++) {
  const map = maps[(k + +first) % maps.length];
  const race = new Race(trackOf(map), ['tanker', 'tanker', 'bike', 'truck'], Math.floor(rand() * 1e6), undefined, undefined, (process.env.LEVEL ?? 'carnage') as Bite, 'infected');
  for (const r of race.racers) r.bot = true;
  const infected = race.infected!;
  const herd = (race as unknown as { pilot: Herd }).pilot;
  herd.prey = 'carnage';
  const own = race.racers.map(({ vehicle: { kind } }) => middle[side][kind].map((m) => m + normal() * +wide));
  const fixed = ({ id, vehicle: { kind } }: Racer): Habits => [made(other, middle[other][kind].map((m) => m + normal() * 0.15)), habitsOf('infected', 'carnage', kind, other), made(other, middle[other][kind].map((m) => m * 0.5))][(id + k) % 3];
  race.racers.forEach((r) => {
    herd[side === 'hunting' ? 'hunting' : 'habits'][r.id] = made(side, own[r.id]);
    herd[side === 'hunting' ? 'habits' : 'hunting'][r.id] = fixed(r);
  });
  // How long each of them could have caught somebody, and how many there were to catch.
  const chance = race.racers.map(() => 0);
  while (!infected.over && race.time < 900) {
    race.events = [];
    race.step();
    if (infected.ended !== null || infected.early) continue;
    for (const r of race.racers) if (infected.sick(r) && !infected.held(r) && !infected.patients[r.id].ripe) chance[r.id] += infected.healthy / 11 / 3600;
  }
  for (const r of race.racers) {
    const { caught, lasted, stood } = infected.patients[r.id];
    console.log(JSON.stringify({ map, kind: r.vehicle.kind, x: own[r.id].map((v) => +v.toFixed(3)), caught, chance: +chance[r.id].toFixed(3), lasted: Math.round(lasted / 3), stood }));
  }
  race.dispose();
}
