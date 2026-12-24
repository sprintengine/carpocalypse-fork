import { expect, test } from 'vitest';
import { gearOf } from '../src/render/vehicles/gear';

test('no two of the twenty racers on a grid wear the same', () => {
  const all = Array.from({ length: 20 }, (_, id) => JSON.stringify(gearOf(id)));
  expect(new Set(all).size).toBe(20);
});
