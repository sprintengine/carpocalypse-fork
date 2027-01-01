import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, test, vi } from 'vitest';
import { WEAR } from '../src/sim/damage';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race, type Racer } from '../src/sim/race';
import type { Track } from '../src/sim/track';
import { add, rotate, v3, yawQ } from '../src/sim/vec';
import { G_WORLD } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 60_000 });
let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('canyon');
});

/** Somebody drives into a wall at 13 m/s, which stands `aside` metres to the left of their middle. */
function crash(harm: boolean, aside = 0): { race: Race; r: Racer } {
  const race = new Race(track, ['jeep'], 1, 3, 1);
  race.harm = harm;
  while (race.time < 2.5) race.step();
  const [r] = race.racers;
  const p = track.sampleAt(track.main, track.startS + 20);
  const yaw = Math.atan2(p.tx, p.tz);
  Object.assign(r, { s: p.s, progress: 20 });
  r.vehicle.place(v3(p.x, track.heightAt(p.x, p.z) + 1, p.z), yaw, 13);
  const at = add(v3(p.x, track.heightAt(p.x, p.z) + 1, p.z), rotate(yawQ(yaw), v3(aside, 0, 7)));
  const wall = race.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 3, 0.5).setTranslation(at.x, at.y, at.z).setRotation(yawQ(yaw)).setCollisionGroups(G_WORLD));
  for (let i = 0; i < 50; i++) race.step();
  race.world.removeCollider(wall, true);
  return { race, r };
}
/** Puts them back where they were, as broken as they are. */
function back(r: Racer, speed = 0): void {
  const p = track.sampleAt(track.main, track.startS + 20);
  const { harm } = r.vehicle;
  r.vehicle.place(v3(p.x, track.heightAt(p.x, p.z) + 1, p.z), Math.atan2(p.tx, p.tz), speed);
  r.vehicle.harm = harm;
}
/** How fast they are after two seconds with the pedal down. They roll already, because away from a stand the tyres hold them back and not the engine. */
function pull({ race, r }: { race: Race; r: Racer }): number {
  back(r, 18);
  r.vehicle.lost = 0;
  for (let i = 0; i < 120; i++) {
    r.controls.throttle = 1;
    race.step();
  }
  return r.vehicle.speed;
}

test('with full damage, a crash weakens the engine, and it mends by itself', () => {
  const hurt = crash(true);
  const { harm } = hurt.r.vehicle;
  expect(harm.engine).toBeGreaterThan(0.1);
  expect(pull(hurt)).toBeLessThan(pull(crash(false)) - 0.5);
  back(hurt.r);
  hurt.r.controls.throttle = 0;
  for (let i = 0; i < 60 * (WEAR.calm + WEAR.mends + 1); i++) hurt.race.step();
  expect(hurt.r.vehicle.harm).toMatchObject({ engine: 0, bent: 0 });
});

test('a hit near one front wheel bends the axle to that side', () => {
  expect(crash(true, 1.6).r.vehicle.harm.bent).toBeGreaterThan(0.05);
  expect(crash(true, -1.6).r.vehicle.harm.bent).toBeLessThan(-0.05);
});

test('without full damage, nothing but the wheels suffers', () => {
  expect(crash(false, 1.6).r.vehicle.harm).toMatchObject({ engine: 0, bent: 0 });
});
