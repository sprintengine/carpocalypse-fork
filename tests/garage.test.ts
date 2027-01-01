import { expect, test } from 'vitest';
import { cash, COST, earned, Garage, keptFrom, PRICE, slotsOf } from '../src/garage';
import { ADDONS_OF, SLOTS } from '../src/sim/addons';
import { gearFrom, PARTS_OF, type PartName } from '../src/sim/gear';
import { mapsFor, MAPS } from '../src/sim/maps';
import type { MapData } from '../src/sim/maps/map';

const shelf = (): Pick<Storage, 'getItem' | 'setItem'> => {
  const kept = new Map<string, string>();
  return { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) };
};

test('a better place always earns more, and stunts add a little', () => {
  const all = Array.from({ length: 20 }, (_, i) => earned(i + 1, 0));
  expect(all).toEqual([...all].sort((a, b) => b - a));
  expect([all[0], all[19]]).toEqual([300, 30]);
  expect(earned(5, 4) - earned(5, 0)).toBe(36);
  expect(earned(5, 99) - earned(5, 0)).toBe(90);
});

test('a race on a harder map pays more, for the place and the stunts together', () => {
  expect(([1, 2, 3] as const).map((skulls) => earned(1, 0, skulls))).toEqual([300, 450, 600]);
  // 255 for the second place and 18 for two stunts. Half a dollar counts as a whole one.
  expect(([1, 2, 3] as const).map((skulls) => earned(2, 2, skulls))).toEqual([273, 410, 546]);
});

test('every race map has skulls, and capture the flag has none and pays the plain sum', () => {
  const skulls = (id: keyof typeof MAPS): MapData['skulls'] => (MAPS[id] as MapData).skulls;
  for (const id of mapsFor('race')) expect([1, 2, 3], id).toContain(skulls(id));
  for (const id of mapsFor('flags')) {
    expect(skulls(id), id).toBeUndefined();
    expect([earned(1, 0, skulls(id)), earned(5, 4, skulls(id))]).toEqual([300, 234]);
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
  g.earn(900, 1);
  g.earn(900, 1);
  expect(g.kept.dollars).toBe(900);
  expect(g.buy()).toBe(true);
  expect(g.kept).toEqual({ dollars: 150, owned: ['wedge'], worn: { front: 'wedge' }, bought: [], fits: {}, paid: 1, fell: 0 });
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
  for (const text of [null, '', '{oops', 'null', '7', '[]', '{"points":-5,"owned":7,"worn":3}', '{"points":1.5,"owned":["tank"]}', '{"dollars":-3,"points":40}']) {
    expect(keptFrom(text)).toEqual({ dollars: 0, owned: [], worn: {}, bought: [], fits: {}, paid: 0, fell: 0 });
  }
  expect(keptFrom('{"points":9,"owned":["bar"],"worn":{"front":"bar","top":"flag"}}').worn).toEqual({ front: 'bar' });
});

test('only gear that exists gets to the others', () => {
  expect(gearFrom({ front: 'saws', sides: 'saws', top: { a: 1 }, wings: 'big', trophy: 'skull' } as Record<string, unknown>)).toEqual({ sides: 'saws', trophy: 'skull' } satisfies Record<string, PartName>);
  for (const x of [null, undefined, 7, 'bar', []]) expect(gearFrom(x)).toEqual({});
});

test('points from before become dollars, once, and buy as much as they did', () => {
  const store = shelf();
  store.setItem('garage', '{"points":450,"owned":["bar"],"worn":{"front":"bar"},"paid":3}');
  const g = new Garage(store);
  expect(g.kept).toEqual({ dollars: PRICE.plough, owned: ['bar'], worn: { front: 'bar' }, bought: [], fits: {}, paid: 3, fell: 0 });
  g.earn(300, 4);
  expect([g.kept.dollars, new Garage(store).kept.dollars]).toEqual([1650, 1650]);
  // A page from before, still open in another tab, writes down its own points.
  store.setItem('garage', '{"points":100,"owned":[],"worn":{},"paid":5}');
  expect(g.kept).toMatchObject({ dollars: 1650, owned: ['bar'] });
});

test('the other bikes are bought one by one, and leave the choppers in the shop', () => {
  const g = new Garage(shelf());
  g.earn(8_000, 1);
  g.tap('superbike');
  expect(g.buy()).toBe(true);
  expect(g.kept).toMatchObject({ dollars: 0, owned: ['superbike'], worn: { frame: 'superbike' } });
  g.tap('hellhound');
  expect([g.shown, g.buy()]).toEqual([{ frame: 'hellhound' }, false]);
});

test('the chopper costs ten thousand dollars, and brings the black one with it', () => {
  const g = new Garage(shelf());
  g.earn(9_999, 1);
  g.tap('black');
  expect([g.shown, g.kept.worn, g.buy()]).toEqual([{ frame: 'black' }, {}, false]);
  g.earn(1, 2);
  expect(g.buy()).toBe(true);
  expect(g.kept).toMatchObject({ dollars: 0, owned: ['chopper', 'black'], worn: { frame: 'black' } });
  g.tap('chopper');
  expect([g.kept.worn, g.trying]).toEqual([{ frame: 'chopper' }, null]);
  g.tap('chopper');
  expect(g.kept.worn).toEqual({});
  expect(cash(10_000)).toBe('$10,000');
});

test('every slot has an add-on that is free, and the others cost less than the best parts', () => {
  expect(Object.keys(COST).sort()).toEqual(Object.values(ADDONS_OF).flat().sort());
  for (const s of SLOTS) expect(ADDONS_OF[s].filter((a) => !COST[a]).length, s).toBe(s === 'move' ? 0 : 1);
  expect(Math.max(...Object.values(COST))).toBeLessThan(PRICE.saws);
});

test('each vehicle keeps its own add-ons, and going over to another one tells the others', () => {
  const store = shelf();
  const g = new Garage(store);
  const told: unknown[] = [];
  g.onWear = (gear) => told.push(gear);
  g.mount('engine', 'charger');
  g.enter('bike');
  g.enter('buggy');
  g.mount('body', 'ram');
  g.enter('jeep');
  expect(told).toEqual([{ engine: 'charger' }, {}, { body: 'ram' }, { engine: 'charger' }]);
  expect(new Garage(store).kept.fits).toEqual({ jeep: { engine: 'charger' }, buggy: { body: 'ram' } });
});

test('people try an add-on, buy it once for all vehicles, and the other special move for one of them', () => {
  const g = new Garage(shelf());
  g.mount('engine', 'tank');
  expect([g.shown, g.gear, g.pay()]).toEqual([{ engine: 'tank' }, {}, false]);
  g.earn(COST.tank + COST.other, 1);
  expect(g.pay()).toBe(true);
  expect([g.gear, g.testing]).toEqual([{ engine: 'tank' }, null]);
  g.mount('move', 'other');
  expect(g.pay()).toBe(true);
  expect(g.kept).toMatchObject({ dollars: 0, bought: ['tank', 'other-jeep'] });
  g.enter('truck');
  expect([g.has('tank'), g.has('other')]).toEqual([true, false]);
  // It has chains already, so there is nothing to fit.
  g.mount('tyres', 'chained');
  expect([g.gear, slotsOf('truck').includes('tyres')]).toEqual([{}, false]);
});

test('chains from before there were other add-ons stay on, and nobody fits what they do not own', () => {
  const chains = { tyres: 'chained' };
  expect(keptFrom('{"dollars":9,"owned":[],"worn":{"tyres":"chained"}}').fits).toEqual({ jeep: chains, bike: chains, buggy: chains, tanker: chains });
  expect(keptFrom('{"worn":{"tyres":"chained"},"fits":{}}').fits).toEqual({});
  expect(keptFrom('{"bought":["solid","other-bike","rocket"],"fits":{"jeep":{"tyres":"solid","engine":"tank","move":"other"},"bike":{"move":"other"},"plane":{"body":"ram"}}}')).toMatchObject({
    bought: ['solid', 'other-bike'], fits: { jeep: { tyres: 'solid' }, bike: { move: 'other' } },
  });
});
