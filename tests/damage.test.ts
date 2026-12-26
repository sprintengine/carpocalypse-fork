import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, test, vi } from 'vitest';
import { ALL, HARD, TRUCK, WHEEL_BACK, wrecked } from '../src/sim/damage';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import type { Track } from '../src/sim/track';
import { add, rotate, v3, yawQ } from '../src/sim/vec';
import { G_WORLD, isBig, type VehicleKind } from '../src/sim/vehicle';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('canyon');
});

const CARS: VehicleKind[] = ['jeep', 'buggy', 'truck', 'tanker'];

/** One person on the long straight behind the start line, a while after the start. */
function alone(kind: VehicleKind): { race: Race; r: Racer; yaw: number } {
  const race = new Race(track, [kind], 1, 3, 1);
  while (race.time < 1.5) race.step();
  const [r] = race.racers;
  const p = track.sampleAt(track.main, track.startS + 20);
  const yaw = Math.atan2(p.tx, p.tz);
  Object.assign(r, { s: p.s, progress: 20 });
  r.vehicle.place(v3(p.x, track.heightAt(p.x, p.z) + 1, p.z), yaw, 0);
  race.events = [];
  return { race, r, yaw };
}
function run(race: Race, seconds: number, each: () => void = () => {}): RaceEvent[] {
  const all: RaceEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    race.step();
    each();
    all.push(...race.events);
    race.events = [];
  }
  return all;
}
/** Turns somebody onto their roof. */
function flip(r: Racer, yaw: number): void {
  const q = yawQ(yaw);
  r.vehicle.body.setTranslation(v3(r.vehicle.pos.x, r.vehicle.pos.y + 0.4, r.vehicle.pos.z), true);
  // Half a turn around the nose, on top of the direction that they face.
  r.vehicle.body.setRotation({ x: q.y, y: 0, z: q.w, w: 0 }, true);
}

test.each(CARS)('a %s that lies on its roof throws its driver out, and is soon back on the road', (kind) => {
  const { race, r, yaw } = alone(kind);
  flip(r, yaw);
  let lowest = Infinity;
  let out = 0;
  const all = run(race, 6, () => {
    if (!r.ragdoll) return;
    out += 1 / 60;
    expect(r.vehicle.lost).toBe(ALL);
    expect(r.vehicle.grounded).toBe(0);
    const { pos } = r.ragdoll;
    lowest = Math.min(lowest, pos.y - track.heightAt(pos.x, pos.z));
  });
  expect(all.filter((e) => e.type === 'thrown')).toHaveLength(1);
  expect(out).toBeGreaterThan(wrecked(kind) - 0.2);
  expect(out).toBeLessThan(wrecked(kind) + 0.2);
  // They land on the ground, and not under it.
  expect(lowest).toBeGreaterThan(-0.2);
  expect(r.ragdoll).toBeNull();
  expect(r.vehicle.crewed).toBe(true);
  expect(r.vehicle.lost).toBe(0);
  expect(r.vehicle.up.y).toBeGreaterThan(0.9);
  race.dispose();
});

/** Drives into a thick post that stands `side` metres to the left of the middle, and says which wheels are gone afterwards. */
function post(kind: VehicleKind, side: number, speed: number): { lost: number; thrown: boolean; impact: number } {
  const { race, r, yaw } = alone(kind);
  const v = r.vehicle;
  const at = add(v.pos, rotate(yawQ(yaw), v3(side, 0, 7)));
  race.world.createCollider(RAPIER.ColliderDesc.cylinder(3, 0.3).setTranslation(at.x, at.y, at.z).setCollisionGroups(G_WORLD));
  run(race, 0.3);
  v.place(v.pos, yaw, speed);
  let impact = 0;
  let lost = 0;
  let thrown = false;
  run(race, 0.8, () => {
    impact = Math.max(impact, v.impact);
    thrown ||= !!r.ragdoll;
    lost ||= v.lost;
  });
  race.dispose();
  return { lost, thrown, impact };
}

test.each(CARS)('a hit on a wheel of a %s takes off that wheel, and the same hit on the nose does not', (kind) => {
  const { wheel, body } = isBig(kind) ? TRUCK : HARD;
  const wide = isBig(kind) ? 0.95 : 0.8;
  // Just hard enough for a wheel. A post at the corner turns the vehicle aside, so that needs more speed for the same hit.
  for (const [side, bit] of [[wide, 0], [-wide, 1]]) {
    let hit = { lost: 0, thrown: false, impact: 0 };
    for (let speed = 6; speed < 34 && !hit.lost; speed++) hit = post(kind, side, speed);
    expect(hit.lost, `side ${side}`).toBe(1 << bit);
    expect(hit.thrown).toBe(false);
    expect(hit.impact).toBeGreaterThan(wheel);
    expect(hit.impact).toBeLessThan(body);
  }
  let nose = { lost: 0, thrown: false, impact: 0 };
  for (let speed = 6; speed < 34 && nose.impact < wheel + 1; speed++) nose = post(kind, 0, speed);
  expect(nose.impact).toBeGreaterThan(wheel);
  expect(nose.impact).toBeLessThan(body);
  expect(nose.lost).toBe(0);
});

test.each(CARS)('a %s on three wheels is slower and pulls to that side, and its wheel comes back', (kind) => {
  const drive = (lost: number): { far: number; left: number } => {
    const { race, r, yaw } = alone(kind);
    const v = r.vehicle;
    run(race, 0.3);
    const from = v.pos;
    v.lost = lost;
    r.controls.throttle = 1;
    run(race, 3);
    const d = rotate(yawQ(-yaw), v3(v.pos.x - from.x, 0, v.pos.z - from.z));
    expect(v.up.y).toBeGreaterThan(0.85);
    race.dispose();
    return { far: d.z, left: d.x };
  };
  const whole = drive(0);
  for (const i of [0, 1, 2, 3]) {
    const lame = drive(1 << i);
    expect(lame.far, `wheel ${i}`).toBeLessThan(whole.far * 0.92);
    expect(lame.far, `wheel ${i}`).toBeGreaterThan(whole.far * 0.4);
    expect((lame.left - whole.left) * (i % 2 ? -1 : 1), `wheel ${i}`).toBeGreaterThan(0.1);
  }
  const { race, r } = alone(kind);
  r.vehicle.lost = 1;
  run(race, WHEEL_BACK - 1);
  expect(r.vehicle.lost).toBe(1);
  run(race, 1.2);
  expect(r.vehicle.lost).toBe(0);
  race.dispose();
});

test.each(CARS)('a %s can finish a lap on three wheels, whichever one is gone', (kind) => {
  for (const i of [0, 1, 2, 3]) {
    const race = new Race(track, [kind], 3, 9, 1);
    const [r] = race.racers;
    r.bot = true;
    while (race.time < 130 && r.progress < track.length) {
      if (!r.ragdoll) r.vehicle.lost = 1 << i;
      race.step();
      race.events = [];
    }
    expect(r.progress, `wheel ${i}`).toBeGreaterThanOrEqual(track.length);
    race.dispose();
  }
});

test('nothing breaks for a while after a wreck', () => {
  const { race, r } = alone('jeep');
  race.throwRider(r);
  run(race, wrecked('jeep') + 0.2);
  expect(r.ragdoll).toBeNull();
  const v = r.vehicle;
  const smash = (): void => {
    const { x, y, z } = v.body.linvel();
    // Something very heavy pushes it sideways between two steps, which looks the same as a crash.
    v.expected = v3(x + 40, y, z);
    v.impact = 40;
    v.cleanLanding = false;
    race['damage'].step(r);
  };
  smash();
  expect(r.ragdoll).toBeNull();
  run(race, 3);
  smash();
  expect(r.ragdoll).not.toBeNull();
  race.dispose();
});
