import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { rallyStats } from '../src/stats';
import { FEELS, type FeelName } from '../src/sim/feel';
import { gearFrom } from '../src/sim/gear';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, LAPS, Race } from '../src/sim/race';
import { isRallyCar, RALLY, RALLY_CARS, RALLY_KIND, type RallyCar } from '../src/sim/rallycars';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { G_WORLD, GRAVITY, KINDS, SPECS, Vehicle, type Controls, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);

/** A vehicle that stands on a wide flat field. */
function field(kind: VehicleKind, car?: RallyCar, grip = 1, feel?: FeelName): { v: Vehicle; go: (seconds: number, c: Partial<Controls>) => number } {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const flat = { map: {}, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip, top: 1 }) };
  const v = new Vehicle(RAPIER, world, flat as unknown as Track, kind, v3(0, 11, 0), 0, undefined, car);
  if (feel) v.feel = FEELS[feel];
  else v.pro = true;
  /** Drives on for so long, and says how upright it was at its worst. */
  const go = (seconds: number, c: Partial<Controls>): number => {
    let up = 1;
    for (let i = 0; i < seconds * 60; i++) {
      v.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false, ...c });
      world.step();
      v.after(DT);
      const { x, z } = v.rot;
      up = Math.min(up, 1 - 2 * (x * x + z * z));
    }
    return up;
  };
  go(1, {});
  return { v, go };
}
const fast = (v: Vehicle): number => Math.hypot(v.body.linvel().x, v.body.linvel().z);

describe.each(RALLY_CARS)('the %s', (car) => {
  it('is far quicker than any vehicle of a race, and brakes far better', () => {
    const after = (kind: VehicleKind, c?: RallyCar): number => {
      const { v, go } = field(kind, c);
      go(1.5, { throttle: 1 });
      return fast(v);
    };
    const stop = (kind: VehicleKind, c?: RallyCar): number => {
      const { v, go } = field(kind, c);
      v.place(v.pos, 0, 28);
      go(1, { brake: 1 });
      return fast(v);
    };
    for (const kind of ['jeep', 'buggy', 'truck'] as const) {
      expect(after(RALLY_KIND, car)).toBeGreaterThan(after(kind) * 1.25);
      expect(stop(RALLY_KIND, car)).toBeLessThan(stop(kind) - 4);
      expect(RALLY[car].grip).toBeGreaterThan(SPECS[kind].grip * 1.2);
    }
  });

  it.each([1, 0.5, 0.27])('stays on its wheels in a bend, on the brakes and in a slide, where the grip is %f', (grip) => {
    const { v, go } = field(RALLY_KIND, car, grip);
    go(3, { throttle: 1 });
    for (const c of [{ throttle: 1, steer: 1 }, { brake: 1, steer: -1 }, { throttle: 1, steer: -1, handbrake: true }, { steer: 1 }]) expect(go(1.2, c)).toBeGreaterThan(0.85);
    expect(v.grounded).toBe(4);
  });

  it.each(['drift', 'rally'] as const)('can be steered the other way %s, and comes straight again', (feel) => {
    const { v, go } = field(RALLY_KIND, car, 0.6, feel);
    v.place(v.pos, 0, 20);
    go(0.2, { throttle: 1 });
    go(2, { throttle: 1, steer: -1 });
    go(2, { throttle: 1 });
    const { x, z } = v.body.linvel();
    expect((v.fwd.x * x + v.fwd.z * z) / Math.hypot(x, z)).toBeGreaterThan(0.98);
    expect(fast(v)).toBeGreaterThan(15);
  });

  it('has bars that fit on the screen', () => {
    for (const bar of Object.values(rallyStats(car))) {
      expect(bar).toBeGreaterThan(20);
      expect(bar).toBeLessThanOrEqual(100);
    }
  });
});

describe('only a rally', () => {
  const race = (mode: 'race' | 'rally'): Race => new Race(trackOf('canyon'), ['jeep'], 1, LAPS, undefined, undefined, mode, undefined, [{ car: 'tempest' }]);

  it('has rally cars, and there everything else is as in a buggy', () => {
    const [rally, other] = [race('rally'), race('race')];
    expect([rally.racers[0].vehicle.car, rally.racers[0].vehicle.kind]).toEqual(['tempest', RALLY_KIND]);
    expect(other.racers.map((r) => r.vehicle.car).filter(Boolean)).toEqual([]);
    expect(other.racers[0].vehicle.kind).toBe('jeep');
    for (const r of [rally, other]) r.dispose();
  });

  it('gets them, so nobody can bring one to a party', () => {
    expect(gearFrom({ car: 'tempest', tyres: 'soft' })).toEqual({ tyres: 'soft' });
    expect(isRallyCar('tempest')).toBe(true);
    for (const x of [...KINDS, undefined, null, 4]) expect(isRallyCar(x)).toBe(false);
  });
});
