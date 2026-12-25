import { beforeAll, expect, test, vi } from 'vitest';
import { LIVERIES } from '../src/render/vehicles/livery';
import { CAST, characterOf, moodOf } from '../src/sim/cast';
import { teamOf } from '../src/sim/flags';
import { gearOf, PLACES } from '../src/sim/gear';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race, RACERS } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

const parts = (id: number): number => PLACES.filter((p) => gearOf(id)[p]).length;
/** Red, green and blue of a paint, from 0 to 255. */
const rgb = (id: number): number[] => [1, 3, 5].map((i) => parseInt(LIVERIES[characterOf(id).colour].paint.slice(i, i + 2), 16));

test('the same bots come to every race, and only their places on the grid change', () => {
  const race = (seed: number): { who: string[]; places: number[] } => {
    const r = new Race(trackOf('canyon'), ['truck'], seed);
    const out = { who: r.racers.slice(1).map((o) => `${o.mind!.name} ${o.vehicle.kind} ${o.colour}`), places: r.racers.map((o) => o.place) };
    expect(r.racers[0].mind).toBeNull();
    r.dispose();
    return out;
  };
  const [a, b] = [race(1), race(2)];
  expect(a.who).toEqual(CAST.slice(1).map((c) => `${c.name} ${c.kind} ${c.colour}`));
  expect(b.who).toEqual(a.who);
  expect(b.places).not.toEqual(a.places);
  expect(new Set(a.places).size).toBe(RACERS);
  expect(new Set(CAST.map((c) => c.name)).size).toBe(RACERS);
  for (const kind of KINDS) expect(CAST.filter((c) => c.kind === kind)).toHaveLength(5);
});

test('the angrier a bot is, the more it wears, and its paint says so too', () => {
  expect(CAST.every((c) => LIVERIES[c.colour])).toBe(true);
  CAST.forEach((c, id) => {
    const [r, g, b] = rgb(id);
    const mood = moodOf(c);
    expect(!!gearOf(id).fury, c.name).toBe(mood === 'furious');
    if (mood === 'furious') {
      expect(parts(id)).toBe(4);
      // Red, or nearly black.
      expect(r > Math.max(g, b) * 2.5 || Math.max(r, g, b) < 50, c.name).toBe(true);
    } else if (mood === 'calm') {
      expect(parts(id)).toBeLessThan(3);
      expect(r, c.name).toBeLessThan(Math.max(g, b));
      // Bright green means infected.
      expect(g > 150 && g > b * 1.4, c.name).toBe(false);
    } else expect(parts(id)).toBeGreaterThan(1);
  });
});

test('neither team of an arena gets the heavier or the angrier bots', () => {
  const team = (t: number): typeof CAST => CAST.slice(0, 10).filter((_, id) => teamOf(id) === t);
  const [a, b] = [team(0), team(1)];
  expect(a.map((c) => c.kind)).toEqual(b.map((c) => c.kind));
  const sum = (of: typeof CAST): number => of.reduce((n, c) => n + c.temper, 0);
  expect(Math.abs(sum(a) - sum(b))).toBeLessThan(0.3);
});
