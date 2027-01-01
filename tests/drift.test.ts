import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, test } from 'vitest';
import { DT, initPhysics } from '../src/sim/race';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { realOf, THROWN_RIDDEN, weightOf } from '../src/sim/real';
import { SLIDES } from '../src/sim/slide';
import { G_WORLD, GRAVITY, KINDS, Vehicle, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);
const CARS = KINDS.filter((kind) => kind !== 'bike');

/**
 * Turns on a wide flat field for a while. Says how far the nose came round at most from the way that the vehicle goes, in degrees,
 * and how far it still was out a second and a half after the wheel went straight. `round` is how far the whole vehicle has turned.
 */
function turn(kind: VehicleKind, handbrake: boolean, grip = 1, seconds = 1.5, feet = { throttle: 1, brake: 0 }, fast = 20): { most: number; after: number; speed: number; round: number } {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const field = { map: {}, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip, top: 1 }) };
  const v = new Vehicle(RAPIER, world, field as unknown as Track, kind, v3(0, 11, 0), 0);
  const c = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  let most = 0;
  let out = 0;
  const go = (seconds: number): void => {
    for (let i = 0; i < seconds * 60; i++) {
      v.step(DT, c);
      world.step();
      v.after(DT);
      const { x, z } = v.body.linvel();
      const a = Math.atan2(x, z) - Math.atan2(v.fwd.x, v.fwd.z);
      out = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 57.3;
      most = Math.max(most, out);
    }
  };
  go(1);
  v.place(v.pos, 0, fast);
  go(0.3);
  most = 0;
  Object.assign(c, { steer: -1, handbrake, ...feet });
  go(seconds);
  const speed = Math.hypot(v.body.linvel().x, v.body.linvel().z);
  Object.assign(c, { steer: 0, handbrake: false, throttle: 1, brake: 0 });
  go(1.5);
  const round = Math.abs(Math.atan2(v.fwd.x, v.fwd.z)) * 57.3;
  world.free();
  return { most, after: out, speed, round };
}

test.each(KINDS)('the back of a %s slips out in a hard bend, holds there, and comes back', (kind) => {
  for (const grip of [1, 0.6]) {
    const { most, after, speed } = turn(kind, false, grip);
    // A bot's bike turns by sliding, so its back comes out much further.
    expect(most).toBeGreaterThan(kind === 'bike' ? 30 : 13);
    expect(most).toBeLessThan(kind === 'bike' ? 48 : 40);
    expect(after).toBeLessThan(8);
    expect(speed).toBeGreaterThan(17);
  }
});

test.each(KINDS)('the handbrake throws a %s further round', (kind) => {
  expect(turn(kind, true).most).toBeGreaterThan(turn(kind, false).most + 8);
});

test.each(KINDS)('a tap turns a %s a little, and it does not go on turning after that', (kind) => {
  for (const grip of [1, 0.6]) {
    const { round } = turn(kind, false, grip, 0.25);
    expect(round).toBeGreaterThan(8);
    expect(round).toBeLessThan(28);
  }
});

// A bot's bike that brakes hard skids round on the spot at the end, so what counts is whether it holds its slide until then.
test.each(KINDS)('braking in a bend does not spin a %s round', (kind) => {
  for (const grip of [1, 0.6]) {
    const { most, after } = turn(kind, false, grip, kind === 'bike' ? 0.7 : 1, { throttle: 0, brake: 1 });
    expect(most).toBeLessThan(60);
    expect(after).toBeLessThan(8);
  }
});

test.each(CARS)('a %s hardly slides at high speed, and still turns', (kind) => {
  for (const fast of [34, 45]) {
    const { most, round } = turn(kind, false, 1, 1, undefined, fast);
    expect(most).toBeLessThan(15);
    expect(round).toBeGreaterThan(18);
  }
});

test('going slowly, the back kicks out, and most of all when only the rear wheels drive', () => {
  const at = (kind: VehicleKind, fast: number): ReturnType<typeof turn> => turn(kind, false, 1, 1.2, undefined, fast);
  expect(at('buggy', 6).most).toBeGreaterThan(at('jeep', 6).most + 8);
  expect(at('buggy', 6).most).toBeGreaterThan(at('buggy', 30).most + 15);
  for (const kind of KINDS) expect(at(kind, 6).after).toBeLessThan(8);
});

test.each(KINDS)('a %s comes down from high up on its wheels, keeps its speed and does not dig into the ground', (kind) => {
  for (const [high, nose] of [[6, 0], [14, 0], [22, 0], [14, 0.3], [14, -0.3]]) {
    const world = new RAPIER.World(v3(0, -GRAVITY, 0));
    world.timestep = DT;
    world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
    const field = { map: {}, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip: 1, top: 1 }) };
    const v = new Vehicle(RAPIER, world, field as unknown as Track, kind, v3(0, 10 + high, 0), 0);
    v.body.setRotation({ x: Math.sin(nose / 2), y: 0, z: 0, w: Math.cos(nose / 2) }, true);
    v.body.setLinvel(v3(0, 0, 24), true);
    const c = { throttle: 1, brake: 0, steer: 0, handbrake: false };
    let felt = 0;
    let lowest = Infinity;
    for (let i = 0; i < 60 * 4; i++) {
      v.step(DT, c);
      world.step();
      v.after(DT);
      if (v.impact > felt) felt = v.impact;
      if (v.impact > 8) expect(v.cleanLanding).toBe(true);
      lowest = Math.min(lowest, v.pos.y + v.spec.boxY - v.spec.half.y - 10);
    }
    // It counts as a landing, but as one that breaks nothing.
    expect(felt).toBeGreaterThan(6);
    expect(felt).toBeLessThan(21);
    expect(lowest).toBeGreaterThan(0);
    expect(v.speed).toBeGreaterThan(23);
    world.free();
  }
});

/** One vehicle on a wide flat field, and a way to let it drive on for some seconds. `pedals` can change the controls in every step. */
function alone(kind: VehicleKind, fast: number) {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const field = { map: {}, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip: 1, top: 1 }) };
  const v = new Vehicle(RAPIER, world, field as unknown as Track, kind, v3(0, 11, 0), 0);
  const c = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  const won: string[] = [];
  /** How far the nose points into a turn to the left, in radians. */
  const out = (): number => {
    const { x, z } = v.body.linvel();
    const a = Math.atan2(v.fwd.x, v.fwd.z) - Math.atan2(x, z);
    return Math.atan2(Math.sin(a), Math.cos(a));
  };
  const go = (seconds: number, pedals: () => object = () => ({})): void => {
    for (let i = 0; i < seconds * 60; i++) {
      Object.assign(c, pedals());
      v.step(DT, c);
      if (v.won) won.push(v.won);
      world.step();
      v.after(DT);
    }
  };
  go(1);
  v.place(v.pos, 0, fast);
  go(0.3);
  won.length = 0;
  return { v, go, out, won, pace: () => Math.hypot(v.body.linvel().x, v.body.linvel().z) };
}
test.each(CARS)('a %s runs wide with a foot on the gas, and turns tighter without', (kind) => {
  const round = (throttle: number): number => {
    const { v, go } = alone(kind, 30);
    go(1.2, () => ({ steer: -1, throttle }));
    return Math.atan2(v.body.linvel().x, v.body.linvel().z);
  };
  expect(round(0)).toBeGreaterThan(round(1) * 1.25);
});

test.each(CARS)('a slide of a %s has to be balanced: whoever does comes out with a burst, and whoever only turns in spins', (kind) => {
  const good = alone(kind, 26);
  let deepest = 0;
  good.go(1.8, () => {
    deepest = Math.max(deepest, good.out());
    return { handbrake: true, steer: good.out() < 0.55 ? -1 : 0.2 };
  });
  expect(deepest).toBeGreaterThan(0.5);
  expect(deepest).toBeLessThan(1);
  good.go(1.2, () => ({ handbrake: false, steer: 0 }));
  expect(good.won).toEqual(['exit']);

  const wild = alone(kind, 26);
  let most = 0;
  wild.go(2.5, () => {
    most = Math.max(most, Math.abs(wild.out()));
    return { handbrake: true, steer: -1 };
  });
  expect(most).toBeGreaterThan(1.4);
  wild.go(1.5, () => ({ handbrake: false, steer: 0 }));
  expect(wild.won).toEqual([]);
});

test('the bike of a bot throws its back out at any speed, stays upright, and never spins however long the turn is', () => {
  for (const fast of [12, 20, 28, 36]) {
    const { v, go, out } = alone('bike', fast);
    go(0.7, () => ({ steer: -1 }));
    let [least, most, upright] = [9, 0, 1];
    go(4, () => {
      least = Math.min(least, out());
      most = Math.max(most, out());
      upright = Math.min(upright, v.up.y);
      return { steer: -1 };
    });
    expect(least).toBeGreaterThan(0.4);
    expect(most).toBeLessThan(0.9);
    expect(upright).toBeGreaterThan(0.95);
    go(0.8, () => ({ steer: 0 }));
    expect(Math.abs(out())).toBeLessThan(0.14);
  }
});

test('the bike of a bot gets a burst for sliding round a bend, and nothing for weaving down a straight', () => {
  const bend = alone('bike', 26);
  bend.go(2, () => ({ steer: -1 }));
  bend.go(1, () => ({ steer: 0 }));
  expect(bend.won).toEqual(['exit']);

  const far = (every: number): number => {
    const { v, go, won } = alone('bike', 34);
    let t = every / 2;
    go(12, () => ((t += DT), { steer: every ? (t % (2 * every) < every ? -1 : 1) : 0 }));
    expect(won).toEqual([]);
    return v.pos.z;
  };
  for (const every of [0.8, 1]) expect(far(every)).toBeLessThan(far(0));
});

test.each(KINDS)('swinging a %s from side to side on a straight is not faster than driving straight on', (kind) => {
  const far = (swing: boolean): number => {
    const { v, go } = alone(kind, 30);
    let t = 0;
    go(12, () => ((t += DT), swing ? { steer: t % 3 < 1.5 ? (t % 1.5 < 0.8 ? -1 : 0) : t % 1.5 < 0.8 ? 1 : 0, handbrake: t % 1.5 < 0.8 } : {}));
    return v.pos.z;
  };
  expect(far(true)).toBeLessThan(far(false));
});

test.each(KINDS)('a %s that comes down level keeps its speed and gets a burst, and one with its nose up loses speed', (kind) => {
  const land = (throttle: number, brake: number, pitch: number) => {
    const { v, go, won, pace } = alone(kind, 28);
    v.body.setTranslation(v3(0, 18, 0), true);
    v.body.setRotation({ x: Math.sin(pitch / 2), y: 0, z: 0, w: Math.cos(pitch / 2) }, true);
    v.body.setLinvel(v3(0, 4, 28), true);
    go(0.1, () => ({ throttle, brake }));
    while (!v.grounded) go(DT, () => ({ throttle, brake }));
    const after = pace();
    return { after, won };
  };
  // Without a pedal the nose follows the flight down a little, and a touch of gas makes that level.
  const clean = land(0.7, 0, -0.1);
  expect(clean.won).toEqual(['landing']);
  expect(clean.after).toBeGreaterThan(26.5);
  const rough = land(0, 1, 0.5);
  expect(rough.won).toEqual([]);
  expect(rough.after).toBeLessThan(clean.after - 3);
});

test.each(CARS)('a %s earns a clean exit without the handbrake too, because a phone has none', (kind) => {
  const { go, won } = alone(kind, 17);
  go(2.6, () => ({ steer: -1 }));
  go(1.2, () => ({ steer: 0 }));
  expect(won).toEqual(['exit']);
});

/** A vehicle of the races, which holds its bends until the handbrake throws it. */
function thrower(kind: VehicleKind, fast: number): ReturnType<typeof alone> {
  const one = alone(kind, fast);
  const bike = kind === 'bike';
  const real = realOf(kind, 'rally', 'handbrake');
  Object.assign(one.v, { real, slide: SLIDES.handbrake, ride: bike ? THROWN_RIDDEN : null, pro: !bike, racing: true, weight: weightOf(real, one.v.spec.grip, bike) });
  one.go(0.3);
  return one;
}

test.each(KINDS)('a tap on the handbrake with the gas on flings the back of a %s out, the gas holds it there, and nothing else does', (kind) => {
  const turns = { steer: -1, throttle: 1 };
  const held = thrower(kind, 22);
  let most = 0;
  held.go(3, () => ((most = Math.max(most, held.out())), turns));
  expect(most).toBeLessThan(0.33);
  expect(held.v.up.y).toBeGreaterThan(0.9);

  const thrown = thrower(kind, 22);
  thrown.go(0.2, () => ({ ...turns, handbrake: true }));
  thrown.go(0.8, () => ({ ...turns, handbrake: false }));
  let [least, furthest] = [9, 0];
  thrown.go(1.5, () => {
    [least, furthest] = [Math.min(least, thrown.out()), Math.max(furthest, thrown.out())];
    return turns;
  });
  expect(least).toBeGreaterThan(0.45);
  expect(furthest).toBeLessThan(1);
  expect(thrown.pace()).toBeGreaterThan(kind === 'bike' ? 12 : 20);
  // It comes straight once the wheel is.
  thrown.go(1.2, () => ({ steer: 0 }));
  expect(Math.abs(thrown.out())).toBeLessThan(0.1);

  // Without gas nothing flings it.
  const idle = thrower(kind, 22);
  idle.go(0.5, () => ({ throttle: 0, steer: 0 }));
  idle.go(0.2, () => ({ throttle: 0, steer: -1, handbrake: true }));
  expect(idle.v.thrown).toBe(0);
});
