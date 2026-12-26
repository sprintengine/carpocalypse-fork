import { beforeAll, expect, test } from 'vitest';
import { TIDE, tideAt, VENT, ventAt } from '../src/sim/arena';
import { buildBoosts } from '../src/sim/boosts';
import { MAPS, mapAfter, mapsFor, trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { mistakes } from './maps/check';

const arena = MAPS.ember.arena!;
beforeAll(initPhysics);

test('Ember Pit has no mistakes, and is the same for both teams', () => {
  const track = trackOf('ember');
  expect(mistakes(track)).toEqual([]);
  const other: string[] = [];
  for (let x = -236; x <= 236; x += 4) for (let z = -176; z <= 176; z += 4) if (arena.kind(x, z) !== arena.kind(-x, -z)) other.push(`${x}, ${z}`);
  expect(other).toEqual([]);
});

test('open ground is dry, and lava is where the arena says', () => {
  const track = trackOf('ember');
  const wrong: string[] = [];
  for (let x = -236; x <= 236; x += 3) for (let z = -176; z <= 176; z += 3) {
    const [kind, wet] = [arena.kind(x, z), track.lavaAt(x, z) > track.floorAt(x, 40, z)];
    // The shore of the lava slopes, so only what is clear of it counts.
    const shore = [[4, 0], [-4, 0], [0, 4], [0, -4]].some(([a, b]) => arena.kind(x + a, z + b) !== kind);
    if (!shore && (kind === 'lava' ? !wet : kind === 'open' || kind === 'bridge' || kind === 'flood' || kind === 'cave' ? wet : false)) wrong.push(`${kind} ${x}, ${z}`);
  }
  expect(wrong).toEqual([]);
});

test('every vehicle gets over the river jumps, in both directions', () => {
  const track = trackOf('ember');
  const jumps = arena.crossings.filter((c) => c.jump);
  expect(jumps).toHaveLength(2);
  for (const c of jumps) for (const way of [1, -1]) {
    const race = new Race(track, [], 1);
    const seen = new Set<string>();
    for (const r of race.racers) {
      if (seen.has(r.vehicle.kind)) continue;
      seen.add(r.vehicle.kind);
      const x = c.x - way * 44;
      r.vehicle.place({ x, y: track.floorAt(x, 40, c.z) + 1, z: c.z }, Math.atan2(way, 0), 26);
      r.bot = false;
      // The others stay where they started.
      for (const o of race.racers) Object.assign(o.controls, { throttle: 0, steer: 0, brake: 0 });
      for (const o of race.racers) o.bot = false;
      race.time = 0.01;
      for (let t = 0; t < 4 && (r.vehicle.pos.x - c.x) * way < 24; t += DT) {
        r.controls.throttle = 1;
        race.step();
        expect(r.ragdoll, `${r.vehicle.kind} over ${c.name}`).toBeNull();
      }
      expect((r.vehicle.pos.x - c.x) * way, `${r.vehicle.kind} over ${c.name}`).toBeGreaterThan(23);
      expect(race.events.some((e) => e.type === 'lava')).toBe(false);
      r.vehicle.place({ x: -188, y: 20, z: 72 }, 0, 0);
    }
    race.dispose();
  }
});

test('both teams get the same boost strips', () => {
  const strips = buildBoosts(trackOf('ember'));
  expect(strips.length).toBeGreaterThan(0);
  for (const b of strips) expect(strips.some((o) => Math.hypot(o.x + b.x, o.z + b.z) < 0.1 && o.tx * b.tx + o.tz * b.tz < -0.99)).toBe(true);
});

test('nobody drives out of the crater', () => {
  const track = trackOf('ember');
  const race = new Race(track, [], 1);
  race.time = 0.01;
  // Each one starts in front of the rim, at full speed towards it. The mountains at both ends of the river are left out.
  const from = race.racers.map((r, i) => {
    const a = ((i % 10) / 9 - 0.5) * 1.7 + (i < 10 ? 0 : Math.PI);
    let far = 320;
    while (arena.kind(far * Math.cos(a), far * Math.sin(a)) === 'wall') far--;
    const [x, z] = [(far - 26) * Math.cos(a), (far - 26) * Math.sin(a)];
    r.vehicle.place({ x, y: track.floorAt(x, 60, z) + 1, z }, Math.atan2(Math.cos(a), Math.sin(a)), 34);
    r.bot = false;
    return far;
  });
  const most = from.map(() => 0);
  for (let t = 0; t < 2.2; t += DT) {
    for (const r of race.racers) Object.assign(r.controls, { throttle: 1, steer: 0, brake: 0 });
    race.step();
    race.racers.forEach((r, i) => (most[i] = Math.max(most[i], Math.hypot(r.vehicle.pos.x, r.vehicle.pos.z) - from[i])));
  }
  race.dispose();
  expect(Math.max(...most)).toBeLessThan(8);
});

test('lava and vents warn before they burn, in the same round every time', () => {
  const free = TIDE.every - TIDE.lasts - TIDE.warn;
  expect([1, free - 0.1, free + 0.1, TIDE.every - TIDE.lasts + 0.1, TIDE.every + 1].map((t) => tideAt(t))).toEqual([0, 0, 1, 2, 0]);
  const v = arena.vents[0];
  expect([v.at + 0.1, v.at + 3, v.at - 0.5, v.at + VENT.every + 0.1].map((t) => ventAt(v, t))).toEqual([2, 0, 1, 2]);
});

test('each mode goes round its own maps', () => {
  expect(mapsFor('race')).not.toContain('ember');
  expect(mapsFor('flags').map((id) => mapAfter(id, 'flags'))).toEqual(['frost', 'gulch', 'ember']);
  const [first, ...rest] = mapsFor('race');
  expect([...rest, first].map((_, i) => mapAfter(mapsFor('race')[i]))).toEqual([...rest, first]);
});
