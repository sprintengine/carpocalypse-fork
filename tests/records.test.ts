import { expect, test } from 'vitest';
import { ticksOf } from '../src/graph';
import type { Line } from '../src/net/score';
import { curve, daily, favourite, groups, keepRace, only, ownRaces, sum } from '../src/records';

const DAY = 86_400_000;
const line = (more: Partial<Line> = {}): Line => ({ at: 0, mode: 'race', map: 'canyon', kind: 'jeep', n: 1, place: 1, of: 20, wins: 1, time: 100, ...more });
function store(was: string | null = null): { getItem: () => string | null; setItem: (_: string, to: string) => void } {
  return { getItem: () => was, setItem: (_, to) => void (was = to) };
}

test('a browser keeps its own races, the newest first, and not without end', () => {
  const s = store();
  for (let i = 0; i < 1005; i++) keepRace(line({ at: i, time: i % 2 ? null : 100.12345 }), s);
  const all = ownRaces(s);
  expect(all).toHaveLength(1000);
  expect(all[0]).toEqual(line({ at: 1004, time: 100.123 }));
  expect(all.at(-1)).toMatchObject({ at: 5, time: null });
});

test('whatever else is in the store does no harm', () => {
  for (const was of ['', '{', 'null', '{"a":1}', '[1,null,[1,2],["x","race","canyon","jeep",1,20,1,null]]']) expect(ownRaces(store(was)), was).toEqual([]);
});

test('sums count every race once, also those of a bot that raced more often in a day', () => {
  expect(sum([line({ n: 4, place: 10, wins: 1, time: 90 }), line({ place: 5, wins: 0 })])).toEqual({ n: 5, wins: 1, rate: 0.2, place: 3, best: 90 });
  expect(sum([])).toEqual({ n: 0, wins: 0, rate: 0, place: 0, best: null });
  const all = [line({ map: 'jungle' }), line(), line({ at: 10 * DAY, kind: 'bike' })];
  expect(groups(all, (l) => l.map).map((g) => g.sum.n)).toEqual([2, 1]);
  expect(only(all, { mode: '', map: 'canyon', kind: '', days: 7 }, 11 * DAY)).toEqual([all[2]]);
});

test('the graph of wins looks at ten races in a row, and the one of times keeps the best', () => {
  const won = Array.from({ length: 20 }, (_, i) => line({ at: 20 - i, wins: i < 10 ? 1 : 0, place: i < 10 ? 1 : 5 }));
  const wins = curve(won, 'rate');
  expect([wins[0].y, wins[9].y, wins[14].y, wins[19].y]).toEqual([0, 0, 0.5, 1]);
  expect(curve(won, 'place')[14].y).toBe(3);
  const times = curve([line({ time: 99 }), line({ time: null }), line({ time: 97 }), line({ time: 100 })], 'time');
  expect(times.map((p) => [p.own, p.y])).toEqual([[100, 100], [97, 97], [99, 97]]);
  expect(favourite([line({ mode: 'hill', map: 'ember', time: null }), line()])).toMatchObject({ map: 'canyon' });
});

test('a scale has round numbers', () => {
  expect(ticksOf(203, 221, 4)).toEqual([205, 210, 215, 220]);
  expect(ticksOf(0, 1, 4)).toEqual([0, 0.5, 1]);
});

test('a graph of a bot has one point a day, whatever it drove on that day', () => {
  const at = (day: number, map: string, n: number, place: number, wins: number): Line => ({ at: day, mode: 'race', map, kind: '', n, place, of: 20, wins, time: null });
  const days = daily([at(2, 'canyon', 2, 4, 1), at(2, 'jungle', 3, 9, 0), at(1, 'canyon', 1, 1, 1)]);
  expect(days.map((d) => [d.at, d.n, d.place, d.wins])).toEqual([[2, 5, 13, 1], [1, 1, 1, 1]]);
});
