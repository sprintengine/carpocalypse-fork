import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, expect, test } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { woodOf, type Wood } from '../src/sim/props';
import { Race } from '../src/sim/race';
import type { VehicleKind } from '../src/sim/vehicle';

beforeAll(() => RAPIER.init());

/** Drives one vehicle straight into a tree, and tells how fast it was before and after. */
function ram(kind: VehicleKind, wood: Wood, speed: number, set: (r: Race) => void = () => {}): { race: Race; tree: number; left: number; hit: number } {
  const race = new Race(trackOf('canyon'), [kind], 5);
  set(race);
  race.time = 5;
  const me = race.racers[0];
  for (const r of race.racers) if (r !== me) r.gone = true;
  const v = me.vehicle;
  const { track } = race;
  // The ground in front of it has to be flat, and nothing else may stand there.
  const tree = race.props.findIndex((p) => woodOf(p) === wood && p.scale > 0.85 && p.scale < 1.15
    && [3, 6, 9, 12].every((d) => Math.abs(track.heightAt(p.x, p.z - d) - p.y) < 0.6)
    && race.props.every((q) => q === p || Math.abs(q.x - p.x) > 4 || q.z > p.z + 6 || q.z < p.z - 14));
  const p = race.props[tree];
  v.place({ x: p.x, y: track.heightAt(p.x, p.z - 7) + 0.9, z: p.z - 7 }, 0, 0);
  for (let i = 0; i < 20; i++) race.step();
  v.body.setLinvel({ x: 0, y: 0, z: speed }, true);
  let hit = 0;
  for (let i = 0; i < 50; i++) {
    race.step();
    hit = Math.max(hit, v.impact);
    if (hit > 1.5) break;
  }
  return { race, tree, left: v.body.linvel().z, hit };
}

test('a fast car brings down a tree and keeps some of its speed', () => {
  const { race, tree, left } = ram('jeep', 'ash', 26);
  expect(race.broken.has(tree)).toBe(true);
  expect(race.events.some((e) => e.type === 'felled' && e.prop === tree && e.id === 0)).toBe(true);
  expect(left).toBeGreaterThan(10);
  expect(left).toBeLessThan(24);
  for (let i = 0; i < 30; i++) race.step();
  // Nothing of it is in the way any more.
  expect(race.racers[0].vehicle.pos.z).toBeGreaterThan(race.props[tree].z + 2);
});

test('a slow car only bumps into it, and a truck brings it down at the same speed', () => {
  expect(ram('buggy', 'oak', 9).race.broken.size).toBe(0);
  const truck = ram('truck', 'oak', 9);
  expect(truck.race.broken.has(truck.tree)).toBe(true);
});

test('with crash damage off, trees stand as they always have', () => {
  const { race, left } = ram('truck', 'ash', 26, (r) => (r.fells = false));
  expect(race.broken.size).toBe(0);
  expect(left).toBeLessThan(6);
});

test('a felled tree stands again in the next race, and whoever joins late hears that it lies', () => {
  const { race, tree } = ram('truck', 'pine', 26);
  const late = new Race(trackOf('canyon'), ['jeep'], 5);
  late.resume(0, race.underway, () => false);
  expect(late.broken.has(tree)).toBe(true);
  race.mend();
  expect(race.broken.size).toBe(0);
});
