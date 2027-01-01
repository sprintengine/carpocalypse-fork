/**
 * Lets bots of two levels play the same match against each other, in every game where a clock says nothing about how hard they are:
 * `node duels.mjs <game> <level> <level> [matches] [map,map]`. It prints one line of JSON: how many matches the harder ones won, and how much they got of all
 * that both sides got: points, flags, metres in Tanker Heist, or how many others they were ahead of. Half of it means that the two levels are the same.
 */
import './real';
import { teach } from '../server/brains';
import { fitOf } from '../src/sim/addons';
import { built, CAST, learns, type Bite } from '../src/sim/cast';
import { convoyOf } from '../src/sim/convoy';
import { habitsOf, type Habits } from '../src/sim/habits';
import { heistOf } from '../src/sim/heist';
import { pointsOf } from '../src/sim/infected';
import { mapsFor, trackOf, type MapId, type Mode } from '../src/sim/maps';
import { initPhysics, Race, type Racer } from '../src/sim/race';
import { teamOf } from '../src/sim/teams';

const [mode, easier, harder, many = '16', maps] = process.argv.slice(2) as [Mode, Bite, Bite, string?, string?];
await initPhysics();
const all = maps ? (maps.split(',') as MapId[]) : mapsFor(mode);
const sum = (of: number[]): number => of.reduce((a, b) => a + b, 0);
let [won, level, got, both] = [0, 0, 0, 0];

type Parts = { pilot: { drive(r: Racer): void; minds: { wits?: number }[]; habits: Habits[] } | null; ambush: { drive(r: Racer): void } | null; bots: { drive(r: Racer): void; help(): void; effort: number[]; eases: boolean[] } };

for (let n = 0; n < +many; n++) {
  const seed = 1 + (n >> 1);
  // Everybody plays the same match twice, with the sides the other way round.
  const map = all[seed % all.length];
  const race = new Race(trackOf(map), [], seed, undefined, undefined, 'carnage', mode);
  const side = (id: number): number => race.crew?.side[id] ?? (race.contest && mode !== 'infected' ? teamOf(id) : id);
  const hard = race.racers.map((r) => (side(r.id) + n) % 2 === 1);
  const biteOf = (id: number): Bite => (hard[id] ? harder : easier);
  // While a bot is at the wheel, the whole race has its level.
  let now: Bite = 'carnage';
  Object.defineProperty(race, 'bite', { get: () => now });
  const { pilot, ambush, bots } = race as unknown as Parts;
  const driver = pilot ?? ambush ?? bots;
  const drive = driver.drive.bind(driver);
  driver.drive = (r) => {
    now = biteOf(r.id);
    drive(r);
  };
  const help = bots.help.bind(bots);
  bots.help = () => {
    const kept = [easier, harder].map((bite) => {
      now = bite;
      help();
      return [[...bots.effort], [...bots.eases]] as const;
    });
    for (const { id } of race.racers) [bots.effort[id], bots.eases[id]] = [kept[+hard[id]][0][id], kept[+hard[id]][1][id]];
  };
  if (learns(harder, mode)) {
    teach(race, map);
    await new Promise((done) => setTimeout(done, 300));
    const { taught } = race;
    race.taught = (r) => {
      now = biteOf(r.id);
      return learns(now, mode) && !!taught?.(r);
    };
  }
  for (const r of race.racers) {
    // They have the add-ons that they have learned to like.
    if (!learns(biteOf(r.id), mode)) race.equip(r.id, built(biteOf(r.id)) ? fitOf(r.mind!, r.vehicle.kind, CAST.indexOf(r.mind!)) : {});
  }
  if (pilot) pilot.habits = race.racers.map((r) => habitsOf(mode, biteOf(r.id)));
  if (mode === 'infected') {
    // They got their wits as the race began.
    const wits = ([easier, harder] as const).map((bite) => new Race(race.track, [], seed, undefined, undefined, bite, mode)).map((own) => {
      const { minds } = (own as unknown as Parts).pilot!;
      own.dispose();
      return minds.map((m) => m.wits);
    });
    pilot!.minds.forEach((m, id) => (m.wits = wits[+hard[id]][id]));
  }
  const over = (): boolean => race.rules?.over ?? race.racers.every((r) => r.finishedAt !== null);
  while (!over() && race.time < 1000) {
    race.events = [];
    race.step();
  }
  const worth = (r: Racer): number => (race.infected ? pointsOf(race.infected.patients[r.id]) : race.racers.length - r.place);
  const score = [0, 1].map((h) => {
    if (race.teams) return race.teams.score[+(hard[0] !== !!h)];
    const heist = heistOf(race);
    if (heist) return sum(heist.tally.filter((_, s) => ((s + n) % 2 === 1) === !!h).map((t) => t.metres));
    return sum(race.racers.filter((r) => hard[r.id] === !!h).map(worth));
  });
  const table = (convoyOf(race) ?? heistOf(race))?.table;
  const first = table ? (table[0] + n) % 2 : score[1] === score[0] ? null : +(score[1] > score[0]);
  if (first === null) level++;
  else won += first;
  got += score[1];
  both += score[0] + score[1];
  race.dispose();
}
console.log(JSON.stringify({ mode, easier, harder, matches: +many, won: +(won / Math.max(1, +many - level)).toFixed(2), level, share: +(got / both).toFixed(3) }));
