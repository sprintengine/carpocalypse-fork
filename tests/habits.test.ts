import { expect, test } from 'vitest';
import { BITES } from '../src/sim/cast';
import { DRIVING, habits, habitsOf, PLAYING, SIDES, type Habit } from '../src/sim/habits';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';

test.each(['hill', 'flags'] as const)('in %s the bots have more of what they have learned on every level, and none of it on the easiest one', (mode) => {
  const [easy, medium, hard, carnage] = BITES.map((bite) => habitsOf(mode, bite));
  expect(easy).toEqual(habits());
  // They hurry through narrow places, and look further ahead.
  for (const k of ['tight', 'look'] as const) {
    expect(medium[k]).toBeGreaterThan(easy[k]);
    expect(hard[k]).toBeGreaterThan(medium[k]);
    expect(carnage[k]).toBeGreaterThan(hard[k]);
  }
});

test('in a race nobody has any of these habits', () => {
  expect(habitsOf('race', 'carnage')).toEqual(habits());
});

test('in infected every vehicle has habits for both sides, and only those that count there', () => {
  for (const side of ['hunting', 'hunted'] as const) for (const kind of KINDS) {
    const known: readonly Habit[] = [...DRIVING, ...PLAYING[side]];
    expect(Object.keys(SIDES[side][kind]).filter((k) => !known.includes(k as Habit))).toEqual([]);
    expect(habitsOf('infected', 'easy', kind, side)).toEqual(habits());
    expect(habitsOf('infected', 'carnage', kind, side)).toEqual(habits(SIDES[side][kind]));
  }
});

test('a bot hunts with the habits for that from the moment it is caught', async () => {
  await initPhysics();
  const race = new Race(trackOf('ember'), [], 5, undefined, undefined, 'carnage', 'infected');
  const herd = race['pilot'] as unknown as { own(r: object): object };
  const r = race.racers.find((o) => !race.infected!.sick(o))!;
  const { kind } = r.vehicle;
  expect(herd.own(r)).toEqual(habitsOf('infected', 'carnage', kind, 'hunted'));
  race.infected!.patients[r.id].sick = true;
  expect(herd.own(r)).toEqual(habitsOf('infected', 'carnage', kind, 'hunting'));
  race.dispose();
});
