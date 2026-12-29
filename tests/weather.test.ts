import { beforeAll, expect, test } from 'vitest';
import { mapsFor, trackOf, type MapId, type Mode } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { WEATHER } from '../src/sim/weather';

beforeAll(initPhysics);

const race = (map: MapId, seed: number, mode: Mode = 'race', count?: number): Race => new Race(trackOf(map), [], seed, undefined, count, undefined, mode);
/** A race in which the weather turns, or one in which it does not. */
const find = (map: MapId, turns = true): Race => {
  for (let seed = 1; ; seed++) {
    const r = race(map, seed, 'race', 4);
    if (!!r.weather === turns) return r;
    r.dispose();
  }
};

test('about half of the races stay as they are, and the seed alone decides it', () => {
  const all = Array.from({ length: 30 }, (_, seed) => {
    const [a, b] = [race('canyon', seed, 'race', 2), race('canyon', seed, 'race', 2)];
    const turns = !!a.weather;
    expect(!!b.weather).toBe(turns);
    a.dispose();
    b.dispose();
    return turns;
  });
  const n = all.filter(Boolean).length;
  expect(n).toBeGreaterThan(7);
  expect(n).toBeLessThan(23);
});

test.each(['flags', 'infected', 'convoy', 'heist', 'last'] as const)('the weather never turns in %s', (mode) => {
  for (let seed = 0; seed < 6; seed++) {
    const r = race(mapsFor(mode)[0], seed, mode);
    expect(r.weather).toBeNull();
    r.dispose();
  }
});

test('it begins with the last lap of the leader, and the road slowly gets slippery', () => {
  const r = find('canyon');
  const [a] = r.racers;
  r.step();
  expect(r.weather!.since).toBeNull();
  a.progress = r.goal - r.track.length - 1;
  r.step();
  expect(r.weather!.since).toBeNull();
  a.progress = r.goal - r.track.length + 5;
  r.events = [];
  r.step();
  expect(r.events.filter((e) => e.type === 'weather')).toEqual([{ type: 'weather', id: -1, what: 'rain' }]);
  expect(r.weather!.much).toBeLessThan(0.02);
  for (let t = 0; t < WEATHER.comes / 2; t += DT) r.step();
  expect(a.vehicle.sky).toBeGreaterThan(WEATHER.grip.rain);
  expect(a.vehicle.sky).toBeLessThan(1);
  for (let t = 0; t < WEATHER.comes / 2 + 1; t += DT) r.step();
  expect(r.racers.map((q) => q.vehicle.sky)).toEqual(r.racers.map(() => WEATHER.grip.rain));
  r.dispose();
});

test('whoever comes into the race after that finds it in full, and hears nothing', () => {
  const r = find('canyon');
  r.racers[0].progress = r.goal - 200;
  r.events = [];
  r.step();
  expect(r.weather!.much).toBe(1);
  expect(r.events.some((e) => e.type === 'weather')).toBe(false);
  r.dispose();
});

test('on a road without laps it comes near the finish', () => {
  const r = find('snowpark');
  expect(r.weather!.what).toBe('snow');
  r.racers[0].progress = r.goal * WEATHER.from - 5;
  r.step();
  expect(r.weather!.since).toBeNull();
  r.racers[0].progress = r.goal * WEATHER.from + 5;
  r.step();
  expect(r.weather!.since).not.toBeNull();
  r.dispose();
});

test('chains make up for some of it, so that bots with chains go faster in the rain', () => {
  const r = find('canyon');
  r.racers[0].progress = r.goal - 200;
  r.step();
  r.equip(1, { tyres: 'chained' });
  r.equip(2, {});
  const [chains, none] = [1, 2].map((id) => r.weather!.pace(r.racers[id]));
  expect(chains).toBeGreaterThan(none + 0.04);
  expect(chains).toBeLessThan(1);
  r.dispose();
});

test('the road stays dry in the temple of the jungle', () => {
  const r = find('jungle');
  r.racers[0].progress = r.goal - 200;
  const { x, z } = r.track.map.roofs![5];
  const { vehicle } = r.racers[1];
  vehicle.body.setTranslation({ x, y: 1, z }, true);
  r.weather!.step();
  expect(vehicle.sky).toBe(1);
  expect(r.racers[2].vehicle.sky).toBe(WEATHER.grip.rain);
  r.dispose();
});

test('bots know that the road is slippery', () => {
  const r = find('canyon');
  r.racers[0].progress = r.goal - 200;
  const hunts = (r as unknown as { bots: { hunts: { hold(q: unknown): number } } }).bots.hunts;
  const before = hunts.hold(r.racers[1]);
  r.weather!.step();
  expect(hunts.hold(r.racers[1])).toBeCloseTo(before * WEATHER.grip.rain);
  r.dispose();
});
