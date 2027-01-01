import { beforeAll, describe, expect, test, vi } from 'vitest';
import type { MapData, P, Way } from '../src/sim/maps/map';
import { MAPS, mapsFor, trackOf } from '../src/sim/maps';
import { buildBoosts, onBoost } from '../src/sim/boosts';
import { BURN, initPhysics, Race, type Racer } from '../src/sim/race';
import { curve, stretch, Track, type Route } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';
import { mistakes } from './maps/check';
import { forge } from './maps/forge';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = new Track(forge);
});

const road = (name: string): Route => track.routes.find((r) => r.name === name)!;

/** A race with one person in it, who is put on a road at `d` metres, `lane` metres to the right of its middle. */
function drop(kind: VehicleKind, name: string, d: number, speed: number, lane = 0, on = track): { race: Race; r: Racer } {
  const race = new Race(on, [kind], 1, 3, 1);
  while (race.time < 1) race.step();
  const r = race.racers[0];
  const route = on.routes.find((q) => q.name === name)!;
  const p = route.samples[Math.round(d / route.step)];
  Object.assign(r, { route, s: p.s, progress: p.s - on.startS, far: -Infinity });
  r.vehicle.place(v3(p.x - p.tz * lane, p.y + 1, p.z + p.tx * lane), Math.atan2(p.tx, p.tz), speed);
  race.events = [];
  return { race, r };
}

/** Runs a race for some seconds and returns the kinds of events that happened. */
function run(race: Race, seconds: number, each: () => void = () => {}): string[] {
  const seen: string[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    race.step();
    each();
    seen.push(...race.events.map((e) => e.type));
    race.events = [];
  }
  return seen;
}

describe('the check for mistakes', () => {
  test('finds none in the maps that have lava', () => {
    expect(mistakes(track)).toEqual([]);
    for (const id of mapsFor('race')) {
      const { net, lava }: MapData = MAPS[id];
      if (net && lava) expect(mistakes(trackOf(id)), id).toEqual([]);
    }
  }, 60000);

  const broken = (change: (ways: Way[]) => Way[], more: Partial<MapData> = {}): string =>
    mistakes(new Track({ ...forge, ...more, net: { ...forge.net!, ways: change(structuredClone(forge.net!.ways)) } })).join('\n');

  test('finds a bridge that is missing, lava on the road and a road that does not join', () => {
    expect(broken((w) => w.map((q) => ({ ...q, deck: undefined })))).toMatch(/without a bridge/);
    expect(broken((w) => w, { lava: () => 15 })).toMatch(/lava lies on the road/);
    expect(broken((w) => w.map((q) => (q.name === 'back' ? { ...q, points: q.points.slice(0, -5) } : q)))).toMatch(/back.*does not meet bone two/);
  });

  test('a way that is made of an unknown ground says so', () => {
    expect(() => broken((w) => w.map((q) => ({ ...q, ground: 'cheese' })))).toThrow(/cheese/);
  });
});

test('twenty bots finish three laps, and use every road', () => {
  // In carnage they push each other off all the time, which says nothing about the roads.
  const race = new Race(track, [], 4, undefined, undefined, 'easy');
  const used = new Set<string>();
  let resets = 0;
  while (race.time < 260 && race.racers.some((r) => r.finishedAt === null)) {
    // This is about how they drive, so nobody has a special move here to throw the others off the road.
    for (const r of race.racers) r.charge = 0;
    race.step();
    resets += race.events.filter((e) => e.type === 'reset').length;
    race.events = [];
    for (const r of race.racers) used.add(r.route.name);
  }
  expect(race.racers.filter((r) => r.finishedAt === null)).toHaveLength(0);
  expect([...used].sort()).toEqual(track.routes.map((r) => r.name).sort());
  // That is less than one in every two laps.
  expect(resets).toBeLessThan(30);
  race.dispose();
}, 60000);

test('a lap counts once, and going backwards over the line takes it away again', () => {
  const { race, r } = drop('jeep', 'bone two', track.lengthOf(road('bone two')) - 12, 15);
  r.controls.throttle = 1;
  const before = r.progress;
  run(race, 2);
  expect(r.route.name).toBe('start');
  expect(r.progress).toBeGreaterThan(before);
  expect(r.progress - before).toBeLessThan(80);
  expect(track.apart(track.length - 5, 5)).toBeCloseTo(10);
  expect(track.apart(5, track.length - 5)).toBeCloseTo(-10);
  race.dispose();
});

test.each(KINDS)('a %s in the lava is back on its own road after about three seconds', (kind) => {
  const { race, r } = drop(kind, 'violet two', 120, 0, 14);
  let [touched, back] = [0, 0];
  for (let i = 0; i < 60 * 6 && !back; i++) {
    race.step();
    for (const e of race.events) {
      if (e.type === 'lava') touched = race.time;
      if (e.type === 'reset') back = race.time;
    }
    race.events = [];
  }
  expect(touched).toBeGreaterThan(0);
  expect(back - touched).toBeGreaterThan(BURN - 0.1);
  expect(back - touched).toBeLessThan(3.2);
  expect(r.route.name).toBe('violet two');
  run(race, 0.5);
  expect(r.offTrack).toBeLessThan(0);
  expect(r.vehicle.inLava).toBe(false);
  race.dispose();
});

test('whoever falls into a gap goes on behind it', () => {
  const gap = 128;
  for (const [d, speed] of [[gap - 14, 5], [gap - 4, 9]]) {
    const { race, r } = drop('jeep', 'the crack', d, speed);
    r.controls.throttle = 0.25;
    const seen = run(race, 7, () => (r.controls.throttle = r.burn ? 0 : 0.25));
    expect(seen.filter((e) => e === 'lava')).toHaveLength(1);
    expect(seen).toContain('reset');
    expect(r.route.name).toBe('the crack');
    expect(track.sampleAt(r.route, r.s).d).toBeGreaterThan(gap + 20);
    race.dispose();
  }
});

test.each(KINDS)('a %s clears the gap on the bridge', (kind) => {
  const { race, r } = drop(kind, 'the crack', 74, 27);
  r.bot = true;
  let air = 0;
  const seen = run(race, 3.5, () => (air = Math.max(air, r.vehicle.airTime)));
  expect(air).toBeGreaterThan(0.6);
  expect(seen).not.toContain('lava');
  expect(track.sampleAt(r.route, r.s).d).toBeGreaterThan(160);
  race.dispose();
});

test('people stay on their own road where two roads cross on a bridge, and where they cross on the level', () => {
  for (const [name, from, to] of [['bone one', 200, 320], ['violet one', 130, 250], ['bone two', 160, 280], ['violet two', 160, 280]] as const) {
    const { race, r } = drop('buggy', name, from, 20);
    r.bot = true;
    r.skill = 0.8;
    const roads = new Set<string>();
    for (let i = 0; i < 60 * 9 && track.sampleAt(r.route, r.s).d < to; i++) {
      race.step();
      roads.add(r.route.name);
    }
    expect([...roads], name).toEqual([name]);
    expect(track.sampleAt(r.route, r.s).d, name).toBeGreaterThanOrEqual(to);
    race.dispose();
  }
});

test('people can swap roads where two of them touch, and keep their place in the race', () => {
  // Two roads of 16 metres wide that lie 30 metres apart, and touch each other in the middle.
  const side = (z: number): P[] => [[0, 0, 14], [70, z * 23, 14], [130, z * 23, 14], [190, z * 8, 14], [240, z * 8, 14], [300, z * 23, 14], [360, z * 23, 14], [430, 0, 14]].map(([x, d, y]): P => [x - 215, d, y]);
  const pair = new Track({
    ...forge, startS: 60,
    net: {
      ways: [
        { name: 'first', mark: 'none', from: 'top', to: 'fork', half: 10, points: [[-315, 0, 14], [-215, 0, 14]] },
        ...[-1, 1].map((z): Way => ({ name: z < 0 ? 'left' : 'right', mark: 'red', from: 'fork', to: 'end', half: 8, points: curve(side(z)), bank: 3 })),
      ],
      places: { top: 0, fork: 100, end: 550 }, finish: 540,
    },
  });
  // The lava between them stays open where they are apart, and there is none where they touch.
  expect(pair.heightAt(-115, 0)).toBeLessThan(5);
  expect(pair.heightAt(0, 0)).toBeGreaterThan(13);
  const { race, r } = drop('jeep', 'left', 190, 18, 0, pair);
  let jump = 0;
  for (let i = 0; i < 60 * 3; i++) {
    const before = r.progress;
    const across = r.vehicle.pos.z;
    r.controls.throttle = 0.4;
    r.controls.steer = r.route.name === 'left' ? 0.35 : Math.max(-1, Math.min(1, (5 - across) * 0.05 - r.vehicle.fwd.z * 1.5));
    race.step();
    jump = Math.max(jump, Math.abs(r.progress - before));
    if (r.route.name === 'right' && across > 4) break;
  }
  expect(r.route.name).toBe('right');
  expect(r.offTrack).toBeLessThan(0);
  expect(jump).toBeLessThan(6);
  race.dispose();
});

test('a strip on a bridge works on the bridge, and not on the road below it', () => {
  const b = buildBoosts(track).find((q) => q.route.name === 'the crack')!;
  expect(track.floorAt(b.x, b.y + 1, b.z)).toBeCloseTo(b.y, 1);
  expect(track.heightAt(b.x, b.z)).toBeLessThan(b.y - 5);
  expect(onBoost(b, b.x, b.y + 0.9, b.z, b.tx, b.tz)).toBe(true);
  expect(onBoost(b, b.x, b.y - 7, b.z, b.tx, b.tz)).toBe(false);
});

test('nobody is put back beside a narrow road, however busy it is', () => {
  const race = new Race(track, [], 1, 3, 6);
  const route = road('the crack');
  const p = route.samples[Math.round(100 / route.step)];
  race.racers.forEach((r, i) => {
    Object.assign(r, { route, s: p.s });
    if (i) r.vehicle.place(v3(p.x - p.tz * (i - 3), p.y + 1, p.z + p.tx * (i - 3)), Math.atan2(p.tx, p.tz), 0);
  });
  race.reset(race.racers[0]);
  const { x, z } = race.racers[0].vehicle.pos;
  expect(Math.min(...route.samples.map((q) => Math.hypot(q.x - x, q.z - z)))).toBeLessThan(p.half);
  race.dispose();
});

test('each ground holds and slows the tyres as the map says, also on a bridge', () => {
  // Another race may have left it as the realistic cars feel it.
  track.truly(false);
  const at = (name: string, d: number): { grip: number; top: number } => {
    const p = road(name).samples[Math.round(d / road(name).step)];
    return track.tyresAt(p.x, p.y + 0.9, p.z);
  };
  expect(at('start', 100).grip).toBeCloseTo(1.1, 1);
  expect(at('violet two', 330)).toMatchObject({ grip: expect.closeTo(0.8, 1), top: expect.closeTo(0.92, 1) });
  expect(at('violet one', 176).grip).toBeCloseTo(0.5, 1);
  // The road below the glass is made of something else.
  expect(at('bone one', 256).grip).toBeCloseTo(1.1, 1);
  // It fades, so nobody loses grip from one metre to the next.
  const { samples } = road('violet one');
  for (let i = 1; i < samples.length; i++) expect(Math.abs(samples[i].grip! - samples[i - 1].grip!)).toBeLessThan(0.09);
  const glass = samples.find((p) => p.d > 174)!;
  expect(track.surfaceAt(glass.x, glass.y + 0.9, glass.z)).toBe('ice');
});

test('humps shake people, and a narrow road is narrow', () => {
  const shake = (d: number): number => {
    const { race, r } = drop('jeep', 'back', d, 25);
    r.bot = true;
    const ups: number[] = [];
    run(race, 1.6, () => ups.push(r.vehicle.body.linvel().y));
    race.dispose();
    return Math.max(...ups.slice(30)) - Math.min(...ups.slice(30));
  };
  expect(shake(66)).toBeGreaterThan(1);
  const at = (d: number): number => road('the crack').samples[Math.round(d / road('the crack').step)].half;
  expect(at(0)).toBe(6);
  expect(at(100)).toBe(4.5);
  expect(at(45)).toBeLessThan(6);
});

test('the highest bridge that somebody can be on is the one that counts', () => {
  const line = (name: string, y: number): Way => ({ name, mark: 'red', from: 'start', to: 'end', half: 6, points: [[-100, 0, y], [100, 0, y]], deck: [60, 140] });
  const stack = new Track({
    ...forge, startS: 60, lava: undefined,
    net: { ways: [line('low', 20), line('middle', 28), line('high', 68)], places: { start: 0, end: 200 }, finish: 190 },
  });
  expect([21, 29, 40, 69].map((y) => stack.deckAt(0, y, 0))).toEqual([20, 28, 28, 68]);
  expect(stack.deckAt(0, 10, 0)).toBeNull();
  for (const name of ['low', 'middle', 'high']) {
    const route = stack.routes.find((r) => r.name === name)!;
    expect(stack.locateOn(0, route.samples[50].y + 1, 0, 100, route).route.name).toBe(name);
  }
});

test('a road can be cut into ways', () => {
  const all = curve([[0, 0, 5], [100, 0, 5], [200, 50, 9]]);
  const part = stretch(all, 30, 80);
  expect(part[0][0]).toBeCloseTo(30, 0);
  expect(part[part.length - 1][0]).toBeCloseTo(80, 0);
  const [end, begin] = [stretch(all, 0, 60).at(-1)!, stretch(all, 60, 1e9)[0]];
  expect(Math.hypot(end[0] - begin[0], end[1] - begin[1])).toBeLessThan(0.01);
});
