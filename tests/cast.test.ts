import { beforeAll, expect, test, vi } from 'vitest';
import { LIVERIES } from '../src/render/vehicles/livery';
import { BITES, CAST, characterOf, moodOf, topOf } from '../src/sim/cast';
import { teamOf } from '../src/sim/flags';
import { gearOf, PLACES } from '../src/sim/gear';
import { MODES, trackOf } from '../src/sim/maps';
import { initPhysics, Race, RACERS } from '../src/sim/race';
import { HOME, racing } from './network';
import { Room } from '../src/net/room';
import type { Ask, Tell } from '../src/net/wire';
import { KINDS } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

const parts = (id: number): number => PLACES.filter((p) => p !== 'frame' && gearOf(id)[p]).length;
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
  for (const kind of KINDS) expect(CAST.filter((c) => c.kind === kind)).toHaveLength(RACERS / KINDS.length);
});

test('people start anywhere from the front to the back, and every computer works out the same place', () => {
  const places = (seed: number): number[] => {
    const r = new Race(trackOf('canyon'), ['truck', 'jeep'], seed);
    const out = r.racers.map((o) => o.place);
    r.dispose();
    return out;
  };
  const all = Array.from({ length: 40 }, (_, seed) => places(seed + 1));
  for (const one of all) expect([...one].sort((a, b) => a - b)).toEqual(Array.from({ length: RACERS }, (_, i) => i + 1));
  for (const id of [0, 1]) for (const [from, to] of [[1, 5], [6, 10], [11, 15], [16, 20]]) {
    expect(all.filter((p) => p[id] >= from && p[id] <= to).length, `person ${id}, places ${from} to ${to}`).toBeGreaterThan(3);
  }
  expect(places(7)).toEqual(places(7));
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

test('a room keeps how hard the bots play, tells everybody, and changes it only between two races', () => {
  let now = 0;
  const room = new Room('TEST', 'canyon', () => now, 'easy');
  const heard: Tell[] = [];
  const token = room.join((m) => typeof m === 'string' && heard.push(JSON.parse(m) as Tell), 'jeep', undefined, () => 'one')!;
  const last = <T extends Tell['t']>(t: T): Extract<Tell, { t: T }> => heard.filter((m): m is Extract<Tell, { t: T }> => m.t === t).at(-1)!;
  expect(last('room').bots).toBe('easy');
  room.hear(token, { t: 'bots', bots: 'carnage' });
  expect(last('room').bots).toBe('carnage');
  room.hear(token, { t: 'bots', bots: 'nice' } as unknown as Ask);
  expect(last('room').bots).toBe('carnage');
  for (const bots of ['hard', 'medium', 'easy'] as const) {
    room.hear(token, { t: 'bots', bots });
    expect(last('room').bots).toBe(bots);
  }
  room.hear(token, { t: 'ready' });
  room.tick();
  expect(last('start').bots).toBe('easy');
  expect(room['race']!.bite).toBe('easy');
  room.hear(token, { t: 'bots', bots: 'carnage' });
  expect(last('room').bots).toBe('easy');
  now += 1;
  room.close();
});

test('whoever opens a room brings how hard the bots play, and every screen hears it', () => {
  const { net, friends } = racing([HOME, HOME], 'canyon', 'easy');
  expect([...net.rooms.values()][0]['race']!.bite).toBe('easy');
  for (const f of friends) expect([f.link.lobby!.bots, f.race!.bite]).toEqual(['easy', 'easy']);
});

test('in every game the bots drive closer to the limit on each level, and all the way only in carnage', () => {
  for (const mode of MODES) {
    const tops = BITES.map((bite) => topOf(bite, mode));
    for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThan(tops[i - 1]);
    expect(tops.at(-1)).toBe(1);
  }
});
