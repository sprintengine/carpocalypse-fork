import { beforeAll, expect, test, vi } from 'vitest';
import { wrecked } from '../src/sim/damage';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race, waitOf, type Racer } from '../src/sim/race';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

/** One person at full throttle on the icy mountain, a while after the start. */
function flatOut(kind: VehicleKind): { race: Race; r: Racer; step: () => void } {
  const race = new Race(trackOf('snowpark'), [kind], 1, 3, 1);
  const [r] = race.racers;
  const step = (): void => {
    r.controls.throttle = 1;
    race.step();
  };
  while (race.time < 4) step();
  return { race, r, step };
}

/** How long it takes until they drive again, in seconds of the race. */
function standing(race: Race, r: Racer, step: () => void): number {
  const from = race.time;
  step();
  while (r.vehicle.speed < 3 && race.time < from + 12) step();
  return race.time - from;
}

test.each(KINDS)('a %s that is put back stands still for its wait, also on a slope with ice', (kind) => {
  const { race, r, step } = flatOut(kind);
  expect(r.vehicle.speed).toBeGreaterThan(8);
  race.reset(r);
  step();
  const { x, z } = r.vehicle.pos;
  while (r.wait) {
    step();
    // Pressing the button again changes nothing.
    if (r.wait) race.reset(r);
    expect(Math.hypot(r.vehicle.pos.x - x, r.vehicle.pos.z - z)).toBeLessThan(0.5);
  }
  expect(standing(race, r, step)).toBeLessThan(2.5);
  race.dispose();
});

test('a bike is under way again sooner than the others', () => {
  const [bike, jeep] = (['bike', 'jeep'] as const).map((kind) => {
    const { race, r, step } = flatOut(kind);
    race.reset(r);
    const took = standing(race, r, step);
    race.dispose();
    return took;
  });
  expect(bike).toBeLessThan(jeep - 0.9);
});

test('somebody who drives off the edge has to wait', () => {
  const { race, r, step } = flatOut('jeep');
  const from = race.time;
  while (!r.wait && race.time < from + 30) {
    r.controls.steer = -0.2;
    step();
  }
  expect(r.wait).toBeCloseTo(waitOf('jeep'), 1);
  race.dispose();
});

test('a wreck is the wait, and the button does not get anybody out of it', () => {
  const { race, r, step } = flatOut('jeep');
  race.throwRider(r);
  const from = race.time;
  while (r.ragdoll) step();
  expect(race.time - from).toBeCloseTo(wrecked('jeep'), 1);
  expect(r.wait).toBe(0);
  for (let i = 0; i < 60; i++) step();
  race.throwRider(r);
  step();
  race.reset(r);
  expect(r.wait).toBeGreaterThan(wrecked('jeep') - 3 * DT);
  race.dispose();
});
