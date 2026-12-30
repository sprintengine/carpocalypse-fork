import { expect, test } from 'vitest';
import { CAST } from '../src/sim/cast';
import { gearOf, PARTS_OF, riddenBy } from '../src/sim/gear';

test('no two of the twenty racers on a grid wear the same', () => {
  for (let race = 0; race < 4; race++) {
    const all = Array.from({ length: 20 }, (_, id) => JSON.stringify(riddenBy(id, race)));
    expect(new Set(all).size).toBe(20);
  }
});

test('the four bots on a bike have a new one in every race, never two of the same, and all of them turn up', () => {
  const bikes = CAST.flatMap((c, id) => (c.kind === 'bike' ? [id] : []));
  const races = [0, 1, 2, 3].map((race) => bikes.map((id) => riddenBy(id, race).frame));
  for (const four of races) expect(new Set(four).size).toBe(bikes.length);
  expect(new Set(races.flat())).toEqual(new Set([undefined, ...PARTS_OF.frame]));
  // The furious ones always have one that looks the part.
  for (const four of races) bikes.forEach((id, i) => expect(!gearOf(id).fury || !!four[i]).toBe(true));
  expect(riddenBy(6, 123_456_789)).toEqual(riddenBy(6, 123_456_789 % 4));
});
