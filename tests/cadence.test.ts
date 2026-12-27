import { expect, test } from 'vitest';
import { Cadence } from '../src/cadence';

/** How many pictures there are in a second, and the shortest and the longest time between two of them in steps of the screen. */
function run(screen: number, most: number, step = (i: number): number => (i * 1000) / screen): [pictures: number, least: number, longest: number] {
  const c = new Cadence();
  const at: number[] = [];
  for (let i = 1; i <= screen * 3; i++) if (c.due(step(i), most) && i > screen) at.push(i);
  const gaps = at.slice(1).map((n, i) => n - at[i]);
  return [Math.round(at.length / 2), Math.min(...gaps), Math.max(...gaps)];
}

test('a fast screen gets no more pictures than it needs, and all of them stay equally long', () => {
  expect(run(60, 60)).toEqual([60, 1, 1]);
  expect(run(75, 60)).toEqual([75, 1, 1]);
  expect(run(120, 60)).toEqual([60, 2, 2]);
  expect(run(144, 60)).toEqual([72, 2, 2]);
  expect(run(240, 60)).toEqual([60, 4, 4]);
  expect(run(60, 30)).toEqual([30, 2, 2]);
  expect(run(120, 30)).toEqual([30, 4, 4]);
});

test('without a limit every step of the screen gets one', () => {
  expect(run(144, 0)).toEqual([144, 1, 1]);
});

test('a browser that rounds its clock changes nothing', () => {
  expect(run(60, 60, (i) => Math.round((i * 1000) / 60))).toEqual([60, 1, 1]);
  expect(run(120, 60, (i) => Math.round((i * 1000) / 120))).toEqual([60, 2, 2]);
});

test('a machine that cannot keep up is not held back further', () => {
  expect(run(40, 60)).toEqual([40, 1, 1]);
});
