import { expect, test } from 'vitest';
import { BITES } from '../src/sim/cast';
import { habits, habitsOf } from '../src/sim/habits';

test.each(['infected', 'hill', 'flags'] as const)('in %s the bots have more of what they have learned on every level, and none of it on the easiest one', (mode) => {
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
