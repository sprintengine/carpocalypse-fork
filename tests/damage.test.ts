import { beforeAll, expect, test, vi } from 'vitest';
import { ALL } from '../src/sim/damage';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import type { Track } from '../src/sim/track';
import { v3, yawQ } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('canyon');
});

const CARS: VehicleKind[] = ['jeep', 'buggy', 'truck'];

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
  const all = run(race, 4.5, () => {
    if (!r.ragdoll) return;
    out += 1 / 60;
    expect(r.vehicle.lost).toBe(ALL);
    expect(r.vehicle.grounded).toBe(0);
    const { pos } = r.ragdoll;
    lowest = Math.min(lowest, pos.y - track.heightAt(pos.x, pos.z));
  });
  expect(all.filter((e) => e.type === 'thrown')).toHaveLength(1);
  expect(out).toBeGreaterThan(2.3);
  expect(out).toBeLessThan(2.7);
  // They land on the ground, and not under it.
  expect(lowest).toBeGreaterThan(-0.2);
  expect(r.ragdoll).toBeNull();
  expect(r.vehicle.crewed).toBe(true);
  expect(r.vehicle.lost).toBe(0);
  expect(r.vehicle.up.y).toBeGreaterThan(0.9);
  race.dispose();
});
