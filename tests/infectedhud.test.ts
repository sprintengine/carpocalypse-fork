import { expect, test } from 'vitest';
import { nearest } from '../src/infectedhud';
import type { Racer } from '../src/sim/race';
import { v3 } from '../src/sim/vec';

test('the arrow points at the nearest one and does not jump between two who are as near', () => {
  const put = (id: number, x: number): Racer => ({ id, vehicle: { pos: v3(x, 0, 0) } }) as Racer;
  const all = [put(0, 0), put(1, 30), put(2, -28), put(3, 5)];
  const rules = { sick: (r: Racer) => r.id === 1 || r.id === 2, out: () => false };
  const find = (was: Racer | null) => nearest(rules, all, all[0], true, was);
  expect(find(null)).toEqual({ r: all[2], metres: 28 });
  expect(find(all[1])).toEqual({ r: all[1], metres: 30 });
  all[2].vehicle.pos.x = -15;
  expect(find(all[1]).r).toBe(all[2]);
  expect(nearest(rules, all, all[0], false, null).r).toBe(all[3]);
  // Whoever is in the lava counts for nothing.
  expect(nearest({ ...rules, out: () => true }, all, all[0], true, null)).toEqual({ r: null, metres: Infinity });
});
