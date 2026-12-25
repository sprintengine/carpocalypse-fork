import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, test, vi } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { v3 } from '../src/sim/vec';
import { G_WORLD, KINDS, type VehicleKind } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** Two vehicles on the straight behind the start line. The first drives into the second, which stands turned by `turn` radians. */
function ram(kinds: [VehicleKind, VehicleKind], turn: number, speed: number, off = 0): { hit: number; hits: number; broken: boolean[]; real: number[] } {
  const track = trackOf('canyon');
  const race = new Race(track, kinds, 1, 3, 2);
  while (race.time < 1.5) race.step();
  const p = track.sampleAt(track.main, track.startS + 20);
  const yaw = Math.atan2(p.tx, p.tz);
  const at = (d: number, lane = 0): ReturnType<typeof v3> => {
    const [x, z] = [p.x + p.tx * d - p.tz * lane, p.z + p.tz * d + p.tx * lane];
    return v3(x, track.heightAt(x, z) + 1, z);
  };
  const [a, b] = race.racers;
  a.vehicle.place(at(0), yaw, 0);
  b.vehicle.place(at(9, off), yaw + turn, 0);
  for (let i = 0; i < 30; i++) race.step();
  a.vehicle.place(a.vehicle.pos, yaw, speed);
  const [most, real] = [[0, 0], [0, 0]];
  const broken = [false, false];
  for (let i = 0; i < 40; i++) {
    race.step();
    race.racers.forEach((r, k) => {
      if (r.vehicle.impact > real[k]) [most[k], real[k]] = [race.damage.felt(r), r.vehicle.impact];
      broken[k] ||= !!r.vehicle.lost || !!r.ragdoll;
    });
  }
  race.dispose();
  return { hits: most[0], hit: most[1], broken, real };
}

test.each(KINDS)('a %s that rams with its nose feels far less than the one that it hits on the side or on the back', (kind) => {
  for (const turn of [Math.PI / 2, 0]) {
    const { hits, hit, real } = ram([kind, kind], turn, 20);
    expect(real[0]).toBeGreaterThan(3);
    expect(hits).toBeCloseTo(real[0] * 0.4, 1);
    expect(hit).toBeCloseTo(real[1] * 1.3, 1);
    expect(hit).toBeGreaterThan(hits * 2);
  }
});

test('two who meet nose to nose both have their armour', () => {
  const { hits, hit, real } = ram(['jeep', 'jeep'], Math.PI, 20);
  expect(hits).toBeCloseTo(real[0] * 0.4, 1);
  expect(hit).toBeCloseTo(real[1] * 0.4, 1);
});

test('a hard ram into the side breaks the one who is hit, and not the one who hits', () => {
  expect(ram(['jeep', 'jeep'], Math.PI / 2, 26).broken).toEqual([false, true]);
  expect(ram(['truck', 'buggy'], Math.PI / 2, 24).broken).toEqual([false, true]);
});

test('the armour also holds when the nose hits a long flank far from its middle', () => {
  for (const off of [-1.8, 1.8]) {
    const { hits, hit, real } = ram(['bike', 'truck'], Math.PI / 2, 20, off);
    expect(hits, `${off}`).toBeCloseTo(real[0] * 0.4, 1);
    expect(hit, `${off}`).toBeCloseTo(real[1] * 1.3, 1);
  }
});

test('whoever hits a post feels all of it, also with somebody close behind', () => {
  const track = trackOf('canyon');
  const race = new Race(track, ['jeep', 'jeep'], 1, 3, 2);
  while (race.time < 1.5) race.step();
  const [a, b] = race.racers;
  const p = track.sampleAt(track.main, track.startS + 20);
  const yaw = Math.atan2(p.tx, p.tz);
  const at = (d: number): ReturnType<typeof v3> => v3(p.x + p.tx * d, track.heightAt(p.x + p.tx * d, p.z + p.tz * d) + 1, p.z + p.tz * d);
  const post = at(9);
  race.world.createCollider(RAPIER.ColliderDesc.cylinder(3, 0.3).setTranslation(post.x, post.y, post.z).setCollisionGroups(G_WORLD));
  a.vehicle.place(at(0), yaw, 22);
  b.vehicle.place(at(-5), yaw, 24);
  let [hit, felt] = [0, 0];
  for (let i = 0; i < 40 && hit < 5; i++) {
    race.step();
    [hit, felt] = [a.vehicle.impact, race.damage.felt(a)];
  }
  expect(hit).toBeGreaterThan(5);
  expect(felt).toBe(hit);
  race.dispose();
});

test('whoever is rammed from behind feels it, also while their nose leans on somebody', () => {
  const track = trackOf('canyon');
  const felt = [[0, 1, 2], [1, 0, 2]].map(([front, back, me]) => {
    const race = new Race(track, ['jeep', 'jeep', 'jeep'], 1, 3, 3);
    while (race.time < 1.5) race.step();
    const p = track.sampleAt(track.main, track.startS + 20);
    const put = (id: number, d: number, speed: number): void => race.racers[id].vehicle.place(v3(p.x + p.tx * d, track.heightAt(p.x + p.tx * d, p.z + p.tz * d) + 1, p.z + p.tz * d), Math.atan2(p.tx, p.tz), speed);
    const { vehicle } = race.racers[me];
    put(front, vehicle.spec.half.z * 2 + 0.02, 0);
    put(me, 0, 0);
    put(back, -9, 20);
    let part = 0;
    for (let i = 0; i < 40 && !part; i++) {
      race.step();
      if (vehicle.impact > 3) part = race.damage.felt(race.racers[me]) / vehicle.impact;
    }
    race.dispose();
    return part;
  });
  expect(felt).toEqual([expect.closeTo(1.3), expect.closeTo(1.3)]);
});
