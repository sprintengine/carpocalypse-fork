import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, it } from 'vitest';
import { FEELS, type FeelName } from '../src/sim/feel';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { G_WORLD, GRAVITY, KINDS, Vehicle, type Controls, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);

/** Throws a vehicle into the air above the yard and says how it comes down. */
function flight(kind: VehicleKind, boost: boolean, rocket: boolean, c: Partial<Controls>) {
  const race = new Race(trackOf('yard'), [kind], 5, undefined, undefined, undefined, 'test');
  const [r] = race.racers;
  const v = r.vehicle;
  v.rocket = rocket;
  v.pro = kind !== 'bike';
  r.fuel = 1;
  race.put(r, v3(-100, 8, 0), Math.PI / 2);
  v.body.setLinvel(v3(24, 8, 0), true);
  const from = { ...v.pos };
  let [seconds, up, turned] = [0, 1, 0];
  for (; seconds < 12 && !(seconds > 0.3 && v.grounded); seconds += DT) {
    Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0, ...c, boost });
    turned += v.body.angvel().y * DT;
    race.step();
    up = Math.min(up, v.up.y);
  }
  const way = Math.atan2(v.pos.x - from.x, v.pos.z - from.z) - Math.PI / 2;
  const seen = { seconds, up, turned, way, far: Math.hypot(v.pos.x - from.x, v.pos.z - from.z), fuel: r.fuel };
  race.dispose();
  return seen;
}

it.each(KINDS)('a %s flies on its boost, comes down when that is used up, and goes where it is steered', (kind) => {
  const plain = flight(kind, true, false, { throttle: 1 });
  const flown = flight(kind, true, true, { throttle: 1 });
  expect(flown.far).toBeGreaterThan(plain.far * 2);
  expect(flown.seconds).toBeLessThan(8);
  expect(flown.up).toBeGreaterThan(0.6);
  // To the left is positive, and to the right negative.
  expect(flight(kind, true, true, { throttle: 0.6, steer: -0.3 }).way).toBeGreaterThan(0.1);
  expect(flight(kind, true, true, { throttle: 0.6, steer: 0.3 }).way).toBeLessThan(-0.1);
  // The nose turns without the boost, too.
  expect(flight(kind, false, true, { steer: -1 }).turned).toBeGreaterThan(1);
  expect(Math.abs(flight(kind, false, false, { steer: -1 }).turned)).toBeLessThan(0.2);
});

/** A bike goes round a bend with the wheel all the way over. Angles are in radians. */
function bend(feel: FeelName | null, fast: number, handbrake = false): { round: number; slide: number; up: number } {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const flat = { map: {}, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip: 1, top: 1 }) };
  const v = new Vehicle(RAPIER, world, flat as unknown as Track, 'bike', v3(0, 11, 0), 0);
  v.feel = feel && FEELS[feel];
  let [round, slide, up] = [0, 0, 1];
  const go = (seconds: number, steer: number, hand = false): void => {
    for (let i = 0; i < seconds * 60; i++) {
      const a = v.body.linvel();
      v.step(DT, { throttle: 1, brake: 0, steer, handbrake: hand });
      world.step();
      v.after(DT);
      const b = v.body.linvel();
      round += Math.atan2(b.x * a.z - b.z * a.x, a.x * b.x + a.z * b.z);
      slide = Math.max(slide, Math.abs(v.askew));
      up = Math.min(up, v.up.y);
    }
  };
  go(1, 0);
  v.place(v.pos, 0, fast);
  go(0.2, 0);
  [round, slide, up] = [0, 0, 1];
  go(2, -1, handbrake);
  world.free();
  return { round, slide, up };
}

it('a bike that carves holds the road and turns tighter than one that slides, and scrambling lies in between', () => {
  for (const fast of [18, 32]) {
    const [slides, carves, scrambles] = [bend(null, fast), bend('carve', fast), bend('scramble', fast)];
    expect(slides.slide).toBeGreaterThan(0.6);
    expect(carves.slide).toBeLessThan(0.15);
    expect(scrambles.slide).toBeGreaterThan(carves.slide + 0.1);
    expect(scrambles.slide).toBeLessThan(slides.slide - 0.2);
    expect(carves.round).toBeGreaterThan(slides.round * 1.2);
    for (const { up } of [carves, scrambles]) expect(up).toBeGreaterThan(0.93);
    expect(bend('carve', fast, true).slide).toBeGreaterThan(0.4);
  }
});
