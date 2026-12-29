import { expect, test } from 'vitest';
import { nearest, step, type Spot } from '../src/focus';

const spot = (x: number, y: number, half = 20): Spot => ({ x, y, half });

test('the stick goes to the nearest one in its direction, and stops at the edge', () => {
  const all = [spot(0, 0), spot(100, 0), spot(200, 0), spot(0, 80), spot(100, 80)];
  expect(nearest(all[0], all, 1, 0)).toBe(1);
  expect(nearest(all[2], all, 1, 0)).toBe(-1);
  // The row below is shorter, so it goes to the end of that.
  expect(nearest(all[2], all, 0, 1)).toBe(4);
  expect(nearest(all[4], all, 0, -1)).toBe(1);
});

test('sideways stays in the row, however far away the next one is', () => {
  // The bots, a map right above them, and the yellow button on the other side of the screen.
  const all = [spot(240, 660), spot(300, 560, 50), spot(1100, 650, 40)];
  expect(nearest(all[0], all, 1, 0)).toBe(2);
  expect(nearest(all[0], all.slice(0, 2), 1, 0)).toBe(-1);
});

test('up goes to what is above, and not to the other side of the screen', () => {
  // The yellow button of a room, the card of the game far to the left, and the button for a code in the corner above.
  const all = [spot(1100, 640), spot(170, 580, 80), spot(1150, 200)];
  expect(nearest(all[0], all, 0, -1)).toBe(2);
  expect(nearest(all[0], all.slice(0, 2), 0, -1)).toBe(1);
});

test('a list of rows goes round, and sideways only moves within a row', () => {
  const rows = [['name'], ['music'], ['leave', 'done']];
  expect(step(rows, 'name', 0, 1)).toBe('music');
  // Nobody should leave a race by going down too far.
  expect(step(rows, 'music', 0, 1)).toBe('done');
  expect(step(rows, 'done', 0, 1)).toBe('name');
  expect(step(rows, 'name', 0, -1)).toBe('done');
  expect(step(rows, 'done', -1, 0)).toBe('leave');
  expect(step(rows, 'leave', -1, 0)).toBe('leave');
  expect(step(rows, 'music', 0, 1, (one) => one === 'leave')).toBe('leave');
  expect(step(rows, 'gone', 0, 1)).toBe('name');
});
