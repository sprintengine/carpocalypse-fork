import { beforeAll, expect, it } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { RIDE } from '../src/sim/ride';
import { v3 } from '../src/sim/vec';
import { KINDS, type Controls, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);

/** Throws a vehicle into the air above the yard and says how it comes down. */
function flight(kind: VehicleKind, boost: boolean, rocket: boolean, c: Partial<Controls>) {
  const race = new Race(trackOf('yard'), [kind], 5, undefined, undefined, undefined, 'test');
  const [r] = race.racers;
  const v = r.vehicle;
  v.rocket = rocket;
  v.pro = kind !== 'bike';
  v.ride = kind === 'bike' ? RIDE : null;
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
