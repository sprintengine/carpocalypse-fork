import { beforeAll, expect, test } from 'vitest';
import { mapsFor, trackOf, type MapId, type Mode } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { newSeed, STRIKES, WEATHER } from '../src/sim/weather';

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

test('about one race in five gets bad weather, and the seed alone decides it', () => {
  const all = Array.from({ length: 60 }, (_, seed) => {
    const [a, b] = [race('runaway', seed, 'race', 2), race('runaway', seed, 'race', 2)];
    const turns = !!a.weather;
    expect(!!b.weather).toBe(turns);
    a.dispose();
    b.dispose();
    return turns;
  });
  const n = all.filter(Boolean).length;
  expect(n).toBeGreaterThan(5);
  expect(n).toBeLessThan(20);
});

test('after a race with bad weather the next one stays dry', () => {
  for (let i = 0; i < 40; i++) {
    const r = race('runaway', newSeed(true), 'race', 2);
    expect(r.weather).toBeNull();
    r.dispose();
  }
});

test.each(['canyon', 'carnival', 'cauldron'] as const)('%s always stays dry', (map) => {
  for (let seed = 0; seed < 25; seed++) {
    const r = race(map, seed, 'race', 2);
    expect(r.weather).toBeNull();
    r.dispose();
  }
});

test.each(['flags', 'infected', 'convoy', 'heist', 'last'] as const)('the weather never turns in %s', (mode) => {
  for (let seed = 0; seed < 6; seed++) {
    const r = race(mapsFor(mode)[0], seed, mode);
    expect(r.weather).toBeNull();
    r.dispose();
  }
});

test('it begins with the last lap of the leader, and the road slowly gets slippery', () => {
  const r = find('runaway');
  const [a] = r.racers;
  r.step();
  expect(r.weather!.since).toBeNull();
  a.progress = r.goal - r.track.length - 1;
  r.step();
  expect(r.weather!.since).toBeNull();
  a.progress = r.goal - r.track.length + 5;
  r.step();
  expect(r.weather!.what).toBe('rain');
  expect(r.weather!.since).not.toBeNull();
  expect(r.weather!.much).toBeLessThan(0.02);
  for (let t = 0; t < WEATHER.comes / 2; t += DT) r.step();
  expect(a.vehicle.sky).toBeGreaterThan(WEATHER.grip.rain);
  expect(a.vehicle.sky).toBeLessThan(1);
  for (let t = 0; t < WEATHER.comes / 2 + 1; t += DT) r.step();
  expect(r.racers.map((q) => q.vehicle.sky)).toEqual(r.racers.map(() => WEATHER.grip.rain));
  r.dispose();
});

test('whoever comes into the race after that finds it in full', () => {
  const r = find('runaway');
  r.racers[0].progress = r.goal - 200;
  r.step();
  expect(r.weather!.much).toBe(1);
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
  const r = find('runaway');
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
  const r = find('runaway');
  r.racers[0].progress = r.goal - 200;
  const hunts = (r as unknown as { bots: { hunts: { hold(q: unknown): number } } }).bots.hunts;
  const before = hunts.hold(r.racers[1]);
  r.weather!.step();
  expect(hunts.hold(r.racers[1])).toBeCloseTo(before * WEATHER.grip.rain);
  r.dispose();
});

test('the sky is clear at the start, and clouds gather until it rains', () => {
  const r = find('runaway');
  const [a] = r.racers;
  const at = r.goal - r.track.length;
  const clouds = [0, 0.05, 0.4, 0.7, 0.99].map((part) => {
    a.progress = part * at;
    r.weather!.step();
    return r.weather!.clouds;
  });
  expect(clouds.slice(0, 2)).toEqual([0, 0]);
  for (let i = 2; i < clouds.length; i++) expect(clouds[i]).toBeGreaterThan(clouds[i - 1]);
  // Whoever leads may drive back a little, but the clouds stay.
  a.progress = 0.5 * at;
  r.weather!.step();
  expect(r.weather!.clouds).toBe(clouds[4]);
  // They change nothing on the road.
  expect(a.vehicle.sky).toBe(1);
  a.progress = at + 1;
  r.weather!.step();
  expect(r.weather!.clouds).toBe(1);
  r.dispose();
});

test('everybody sees the same lightning, never two flashes close together, and none in the snow', () => {
  const flashes = (map: MapId): string[] => {
    const r = find(map);
    r.racers[0].progress = r.goal - 200;
    r.weather!.step();
    const seen = new Map<number, string>();
    let last = -Infinity;
    for (r.time = 0; r.time < 120; r.time += 0.05) {
      const s = r.weather!.strike;
      if (!s || seen.has(s.id)) continue;
      expect(r.time - last).toBeGreaterThan(2);
      last = r.time;
      seen.set(s.id, `${s.way} ${s.far}`);
      expect(s.far).toBeGreaterThanOrEqual(STRIKES.near);
      expect(s.far).toBeLessThanOrEqual(STRIKES.far);
    }
    r.dispose();
    return [...seen.values()];
  };
  const all = flashes('runaway');
  expect(all.length).toBeGreaterThan(10);
  expect(flashes('runaway')).toEqual(all);
  expect(flashes('snowpark')).toEqual([]);
});

test('a storm makes the wet road of the coast only a little worse', () => {
  const r = find('stormcoast');
  r.racers[0].progress = r.goal - 200;
  r.weather!.step();
  expect(r.weather!.grip).toBeCloseTo(0.95);
  r.dispose();
});

test('it stays dry inside the tunnels of the coast, but not beside them', () => {
  const r = find('stormcoast');
  for (const name of ['cave 1', 'cave 2']) {
    const road = r.track.routes.find((q) => q.name === name)!;
    const at = (d: number): boolean => { const p = road.samples.find((q) => q.d >= d)!; return r.weather!.covered(p.x, p.z); };
    expect([at(20), at(150), at(190)]).toEqual([false, true, true]);
  }
  r.dispose();
});

test('bots on soft tyres bring chains for a slippery road, and not for one that is hardly worse', () => {
  const fits = (map: MapId): (string | null | undefined)[] => {
    const r = find(map);
    const pits = r.racers.filter((q) => q.vehicle.fit.tyres === 'soft').map((q) => q.vehicle.fit.pit);
    expect(r.weather!.slippery).toBe(map === 'runaway');
    r.dispose();
    return pits;
  };
  expect(fits('runaway').every((p) => p === 'chained')).toBe(true);
  expect(fits('stormcoast')).not.toContain('chained');
});
