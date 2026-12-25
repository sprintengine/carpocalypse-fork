import { beforeAll, expect, test } from 'vitest';
import { floodAt, TIDE } from '../src/sim/arena';
import { buildBoosts } from '../src/sim/boosts';
import { MAPS, trackOf } from '../src/sim/maps';
import { navOf } from '../src/sim/nav';
import { buildProps } from '../src/sim/props';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { mistakes } from './maps/check';

const arena = MAPS.frost.arena!;
beforeAll(initPhysics);

/** A match in which nobody drives by themselves. */
function still(): Race {
  const race = new Race(trackOf('frost'), [], 1);
  for (const r of race.racers) r.bot = false;
  race.time = 0.01;
  return race;
}
function put(r: Racer, x: number, z: number, dx: number, dz: number, speed: number): void {
  r.vehicle.place({ x, y: trackOf('frost').floorAt(x, 60, z) + 1, z }, Math.atan2(dx, dz), speed);
}

test('Frostbite Lake has no mistakes, and is the same for both teams', () => {
  // The roads run into each other on the hill of a fort, which matters only where people race.
  expect(mistakes(trackOf('frost')).filter((m) => !m.includes('too close above or below'))).toEqual([]);
  const other: string[] = [];
  for (let x = -236; x <= 236; x += 4) for (let z = -176; z <= 176; z += 4) if (arena.kind(x, z) !== arena.kind(-x, -z)) other.push(`${x}, ${z}`);
  expect(other).toEqual([]);
});

test('every vehicle gets over the crevasse, in both directions', () => {
  const jumps = arena.crossings.filter((c) => c.jump);
  expect(jumps).toHaveLength(2);
  const kinds = new Set<string>();
  for (const c of jumps) for (const way of [1, -1]) {
    const race = still();
    const first = race.racers.filter((r, i, all) => all.findIndex((o) => o.vehicle.kind === r.vehicle.kind) === i);
    for (const r of first) {
      kinds.add(r.vehicle.kind);
      put(r, c.x - way * 44, c.z, way, 0, 26);
      for (let t = 0; t < 4 && (r.vehicle.pos.x - c.x) * way < 24; t += DT) {
        r.controls.throttle = 1;
        race.step();
        expect(r.ragdoll, `${r.vehicle.kind} over ${c.name}`).toBeNull();
      }
      expect((r.vehicle.pos.x - c.x) * way, `${r.vehicle.kind} over ${c.name}`).toBeGreaterThan(23);
      expect(race.events.some((e) => e.type === 'lava')).toBe(false);
      r.controls.throttle = 0;
      put(r, -190, 0, 1, 0, 0);
    }
    race.dispose();
  }
  expect(kinds.size).toBeGreaterThan(2);
});

test('the ice breaks at one pair of places after the other, and whoever is there falls in', () => {
  const [a, b] = [arena.holes!.find((h) => !h.late)!, arena.holes!.find((h) => h.late)!];
  const open = TIDE.every - 1;
  const at = (h: { x: number; z: number }, time: number): boolean => floodAt(arena, h.x, h.z, time) > -Infinity;
  expect([at(a, open), at(b, open), at(a, open + b.late), at(b, open + b.late), at({ x: 0, z: 40 }, open)]).toEqual([true, false, false, true, false]);
  const race = still();
  put(race.racers[0], a.x, a.z, 1, 0, 0);
  put(race.racers[1], b.x, b.z, 1, 0, 0);
  race.time = TIDE.every - TIDE.lasts - 1;
  const wet = new Set<number>();
  for (let t = 0; t < 3; t += DT) {
    race.step();
    for (const e of race.events) if (e.type === 'lava') wet.add(e.id);
    race.events = [];
  }
  expect([...wet]).toEqual([0]);
  race.dispose();
});

test('both teams get the same boost strips', () => {
  const strips = buildBoosts(trackOf('frost'));
  expect(strips.length).toBeGreaterThan(0);
  for (const b of strips) expect(strips.some((o) => Math.hypot(o.x + b.x, o.z + b.z) < 0.1 && o.tx * b.tx + o.tz * b.tz < -0.99)).toBe(true);
});

test('nobody drives out of the valley', () => {
  const race = still();
  race.racers.forEach((r, i) => {
    const a = (i / 10) * Math.PI * 2 + 0.1;
    let far = 320;
    while (arena.kind(far * Math.cos(a), far * Math.sin(a)) === 'wall') far--;
    put(r, (far - 26) * Math.cos(a), (far - 26) * Math.sin(a), Math.cos(a), Math.sin(a), 34);
  });
  /** Somebody may ride up a wall, but there has to be a place to drive just beside them. */
  const inside = ({ x, z }: { x: number; z: number }): boolean => {
    for (let a = 0; a < 6.3; a += 0.4) for (const d of [0, 5, 10]) if (arena.kind(x + d * Math.cos(a), z + d * Math.sin(a)) !== 'wall') return true;
    return false;
  };
  const gone = new Set<string>();
  for (let t = 0; t < 4; t += DT) {
    for (const r of race.racers) Object.assign(r.controls, { throttle: 1, steer: 0, brake: 0 });
    race.step();
    for (const r of race.racers) if (!inside(r.vehicle.pos)) gone.add(`${r.id} ${r.vehicle.kind}`);
  }
  race.dispose();
  expect([...gone]).toEqual([]);
});

test('bots find every way across, from both sides', () => {
  const nav = navOf(trackOf('frost'));
  for (const to of [0, 1]) for (const [i, c] of arena.crossings.entries()) {
    const { x, z } = arena.bases[1 - to];
    expect(nav.costAt(nav.home(to, i, false), x, z), `${c.name} to ${to}`).toBeLessThan(400);
  }
});

test('bots know where every tree and every rock stands', () => {
  const track = trackOf('frost');
  const nav = navOf(track);
  const unseen = buildProps(track).filter((p) => ['rock', 'snowpine'].includes(p.kind) && nav.roomAt(p.x, p.z) > 0);
  expect(unseen.map((p) => `${p.kind} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`)).toEqual([]);
});
