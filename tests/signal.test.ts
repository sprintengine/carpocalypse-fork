import { expect, test } from 'vitest';
import { Alarm, signalOf } from '../src/net/signal';

test('a ping is good, okay or poor', () => {
  expect([20, 89, 90, 179, 180, 900, null].map(signalOf)).toEqual(['good', 'good', 'fair', 'fair', 'poor', 'poor', 'none']);
});

test('whoever drives hears nothing of a short break, and hears of a long one until it is over', () => {
  const alarm = new Alarm();
  const run = (lost: boolean, driving: boolean, seconds: number): boolean[] => Array.from({ length: seconds * 10 }, () => alarm.tick(lost, driving, 0.1));
  expect(run(true, true, 4).some(Boolean)).toBe(false);
  expect(run(false, true, 1).some(Boolean)).toBe(false);
  // Each break counts by itself.
  expect(run(true, true, 4).some(Boolean)).toBe(false);
  expect(run(true, true, 2).at(-1)).toBe(true);
  expect(run(false, true, 1).some(Boolean)).toBe(false);
});

test('in a menu nothing goes on without the connection, so it says so at once', () => {
  expect(new Alarm().tick(true, false, 0.016)).toBe(true);
});
