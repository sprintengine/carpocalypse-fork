import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { mapsFor, trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { len, sub } from '../src/sim/vec';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(() => initPhysics());
let race: Race | null = null;
afterEach(() => {
  race?.dispose();
  race = null;
});

describe.each(mapsFor('race'))('the two roads from the start of %s', (map) => {
  const track = trackOf(map);
  const second = track.starts.find((r) => r.start)!;

  test('are there, and meet 200 to 500 metres after the start line', () => {
    expect(track.starts).toHaveLength(2);
    expect(track.starts).toContain(track.main);
    const joins = second.s1 - track.startS;
    expect(joins).toBeGreaterThan(200);
    expect(joins).toBeLessThan(500);
    // There is room between them where people stand, and nobody has a much longer way.
    const [a, b] = track.starts.map((r) => track.sampleAt(r, track.startS));
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.half + b.half + 5);
    expect((b.z - a.z) * a.tx - (b.x - a.x) * a.tz, 'the first one lies on the left').toBeGreaterThan(0);
    expect(Math.abs(track.lengthOf(second) / (second.s1 - second.s0) - 1)).toBeLessThan(0.08);
  });

  test('begin nowhere else, so nobody gets onto the second one later, and nothing to pick up lies there', () => {
    expect(track.routes.some((r) => r.next?.includes(second))).toBe(false);
    race = new Race(track, [], 1);
    expect(race.pickups!.places.some((p) => p.route === second)).toBe(false);
  });

  test('have ten vehicles each, in rows of two, with room between them', () => {
    race = new Race(track, ['jeep', 'tanker'], 4);
    for (const road of track.starts) expect(race.racers.filter((r) => r.route === road)).toHaveLength(10);
    for (const r of race.racers) {
      const p = track.sampleAt(r.route, r.s);
      expect(Math.hypot(r.vehicle.pos.x - p.x, r.vehicle.pos.z - p.z)).toBeLessThan(p.half - 1.5);
      for (const o of race.racers) if (o !== r) expect(len(sub(o.vehicle.pos, r.vehicle.pos))).toBeGreaterThan(4);
    }
    // They stand still until the start, each on their own road.
    const roads = race.racers.map((r) => r.route);
    while (race.time < 0) race.step();
    race.racers.forEach((r, i) => {
      expect(r.route).toBe(roads[i]);
      expect(r.progress).toBeLessThan(0);
    });
  });

  test('bring everybody together, and whoever is put back on the way stays on their road', () => {
    race = new Race(track, [], 2);
    const from = race.racers.map((r) => r.route);
    while (race.time < 3) race.step();
    const r = race.racers.find((o) => o.route === second && !o.ragdoll && !o.wait)!;
    race.reset(r);
    expect(r.wait).toBeGreaterThan(0);
    race.step();
    expect(r.route).toBe(second);
    const past = new Set<number>();
    for (let t = 0; t < 50 && past.size < 20; t += DT) {
      race.step();
      for (const o of race.racers) if (o.progress > second.s1 - track.startS + 20) past.add(o.id);
    }
    for (const road of track.starts) expect([...past].filter((id) => from[id] === road).length, road.name).toBeGreaterThan(7);
    expect([...past].every((id) => race!.racers[id].route !== second)).toBe(true);
  });
});

test('people start on either road', () => {
  const track = trackOf('canyon');
  const sides = Array.from({ length: 24 }, (_, seed) => {
    const one = new Race(track, ['jeep'], seed + 1);
    const side = track.starts.indexOf(one.racers[0].route);
    one.dispose();
    return side;
  });
  for (const side of [0, 1]) expect(sides.filter((s) => s === side).length).toBeGreaterThan(4);
});

test('a team of a convoy starts on one road, and each road has the same vehicles in each row', () => {
  const track = trackOf('snowpark');
  race = new Race(track, ['jeep'], 3, undefined, undefined, undefined, 'convoy');
  for (let side = 0; side < 4; side++) expect(new Set(race.racers.filter((r) => race!.crew!.side[r.id] === side).map((r) => r.route)).size).toBe(1);
  const rows = track.starts.map((road) => race!.racers.filter((r) => r.route === road).map((r) => `${r.s.toFixed()} ${r.vehicle.kind}`).sort());
  expect(rows[0]).toEqual(rows[1]);
});
