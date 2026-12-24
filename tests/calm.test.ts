import { expect, test } from 'vitest';
import { rush } from '../src/sim/vehicle';

test('steering gets calmer from a medium speed until flat out', () => {
  expect([0, 14, 24, 34, 50].map(rush)).toEqual([0, 0, 0.5, 1, 1]);
});
