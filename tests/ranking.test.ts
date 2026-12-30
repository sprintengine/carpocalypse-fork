import { beforeAll, expect, test } from 'vitest';
import { trackOf, MAP_IDS, MAPS, type Mode } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { teamOf } from '../src/sim/teams';

beforeAll(initPhysics);
const match = (mode: Mode): Race => {
  const map = MAP_IDS.find((id) => MAPS[id].arena && new Race(trackOf(id), [], 1, undefined, undefined, undefined, mode).mode === mode)!;
  return new Race(trackOf(map), [], 1, undefined, undefined, undefined, mode);
};

test('in infected whoever has the most points leads while the match goes on', () => {
  const race = match('infected');
  race.infected!.patients[6].caught = 5;
  expect(race.contest!.ranking[0].id).toBe(6);
  expect(race.contest!.ranking).toHaveLength(race.racers.length);
});

test('between two teams the one that is ahead leads, with its best first', () => {
  const race = match('flags');
  race.flags!.lives[4].scored = 2;
  race.flags!.lives[3].scored = 1;
  expect(race.contest!.ranking[0].id).toBe(4);
  race.flags!.score[1] = 1;
  const { ranking } = race.contest!;
  expect(ranking[0].id).toBe(3);
  expect(ranking.slice(0, race.racers.length / 2).every((r) => teamOf(r.id) === 1)).toBe(true);
});
