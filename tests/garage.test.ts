import { expect, test } from 'vitest';
import { earned, Garage, keptFrom, PRICE } from '../src/garage';
import { gearFrom, PARTS_OF, type PartName } from '../src/sim/gear';
import { mapsFor, MAPS } from '../src/sim/maps';
import type { MapData } from '../src/sim/maps/map';

const shelf = (): Pick<Storage, 'getItem' | 'setItem'> => {
  let kept: string | null = null;
  return { getItem: () => kept, setItem: (_, v) => void (kept = v) };
};

test('a better place always earns more, and stunts add a little', () => {
  const all = Array.from({ length: 20 }, (_, i) => earned(i + 1, 0));
  expect(all).toEqual([...all].sort((a, b) => b - a));
  expect([all[0], all[19]]).toEqual([100, 10]);
  expect(earned(5, 4) - earned(5, 0)).toBe(12);
  expect(earned(5, 99) - earned(5, 0)).toBe(30);
});

test('a race on a harder map pays more, for the place and the stunts together', () => {
  expect(([1, 2, 3] as const).map((skulls) => earned(1, 0, skulls))).toEqual([100, 150, 200]);
  // 85 for the second place and 6 for two stunts. Half a point counts as a whole one.
  expect(([1, 2, 3] as const).map((skulls) => earned(2, 2, skulls))).toEqual([91, 137, 182]);
});

test('every race map has skulls, and capture the flag has none and pays the plain points', () => {
  const skulls = (id: keyof typeof MAPS): MapData['skulls'] => (MAPS[id] as MapData).skulls;
  for (const id of mapsFor('race')) expect([1, 2, 3], id).toContain(skulls(id));
  for (const id of mapsFor('flags')) {
    expect(skulls(id), id).toBeUndefined();
    expect([earned(1, 0, skulls(id)), earned(5, 4, skulls(id))]).toEqual([100, 78]);
  }
});

test('every part has a price', () => {
  expect(Object.keys(PRICE).sort()).toEqual(Object.values(PARTS_OF).flat().sort());
});

test('people try a part on, buy it once they can, and take it off again', () => {
  const store = shelf();
  const g = new Garage(store);
  const told: unknown[] = [];
  g.onWear = (gear) => told.push(gear);
  g.tap('wedge');
  expect([g.shown, g.kept.worn, g.buy()]).toEqual([{ front: 'wedge' }, {}, false]);
  g.earn(300, 1);
  g.earn(300, 1);
  expect(g.kept.points).toBe(300);
  expect(g.buy()).toBe(true);
  expect(g.kept).toEqual({ points: 50, owned: ['wedge'], worn: { front: 'wedge' }, paid: 1 });
  // Another part in the same place is only tried on, and nobody sees it in a race.
  g.tap('plough');
  expect([g.shown, g.kept.worn, told.length]).toEqual([{ front: 'plough' }, { front: 'wedge' }, 1]);
  g.tap('wedge');
  expect([g.shown, g.kept.worn]).toEqual([{ front: 'wedge' }, { front: 'wedge' }]);
  g.tap('wedge');
  expect(new Garage(store).kept.worn).toEqual({});
  expect(told.at(-1)).toEqual({});
});

test('broken garages fall back, and nobody wears what they do not own', () => {
  for (const text of [null, '', '{oops', 'null', '7', '[]', '{"points":-5,"owned":7,"worn":3}', '{"points":1.5,"owned":["tank"]}']) {
    expect(keptFrom(text)).toEqual({ points: 0, owned: [], worn: {}, paid: 0 });
  }
  expect(keptFrom('{"points":9,"owned":["bar"],"worn":{"front":"bar","top":"flag"}}').worn).toEqual({ front: 'bar' });
});

test('only gear that exists gets to the others', () => {
  expect(gearFrom({ front: 'saws', sides: 'saws', top: { a: 1 }, wings: 'big', trophy: 'skull' } as Record<string, unknown>)).toEqual({ sides: 'saws', trophy: 'skull' } satisfies Record<string, PartName>);
  for (const x of [null, undefined, 7, 'bar', []]) expect(gearFrom(x)).toEqual({});
});
