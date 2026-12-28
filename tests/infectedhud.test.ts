import { expect, test } from 'vitest';
import { nearest, newsOf } from '../src/infectedhud';
import type { Patient } from '../src/sim/infected';
import type { Racer } from '../src/sim/race';
import { v3 } from '../src/sim/vec';

const NAMES = ['You', 'Sam', 'Marge', 'Dusty'];
const nameOf = (id: number): string => NAMES[id];
/** How a match stands with these infected. */
const game = (...sick: number[]) => ({
  patients: NAMES.map((_, id): Patient => ({ sick: sick.includes(id), ripe: 0, out: 0, caught: 0, stood: 0, lasted: 0 })),
  healthy: NAMES.length - sick.length,
});
const at = v3(0, 0, 0);
const caught = (id: number, by: number, ...sick: number[]) => newsOf({ type: 'caught', id, by, at }, 0, game(...sick), nameOf);
const round = (what: 'begins' | 'ends', id: number, ...sick: number[]) => newsOf({ type: 'round', what, id, at }, 0, game(...sick), nameOf);

test('people hear in big letters what happens to them, and the rest is only in the list', () => {
  expect(caught(0, 1, 0, 1)).toMatchObject({ text: 'Sam got you! Now infect the others', good: false, loud: true });
  expect(caught(0, -1, 0, 1)?.text).toBe('The lava got you! Now infect the others');
  expect(caught(1, 0, 0, 1)).toMatchObject({ text: 'You infected Sam. +25 points', good: true, loud: true });
  expect(caught(2, 1, 1, 2)).toBeNull();
});

test('when only one is left everybody hears it, and nobody is sent hunting when there is nobody to hunt', () => {
  expect(caught(3, 1, 1, 2, 3)).toMatchObject({ text: 'You are the last healthy player', good: true, loud: true });
  expect(caught(2, 1, 0, 1, 2)?.text).toBe('Only Dusty is still healthy');
  expect(caught(0, 1, 0, 1, 2, 3)?.text).toBe('Sam got you!');
});

test('a round says who begins it and how it ended', () => {
  expect(round('begins', 0, 0)?.text).toBe('You are infected. Touch the others!');
  expect(round('begins', 1, 1)?.text).toBe('Sam is infected. Stay away!');
  expect(round('ends', 3, 0, 1, 2, 3)?.text).toBe('Everyone is infected');
  expect(round('ends', -1, 0, 1)).toMatchObject({ text: '2 players survived', good: false });
  expect(round('ends', -1, 1, 2)).toMatchObject({ text: 'You survived! +20 points', good: true });
});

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
