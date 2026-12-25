import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { FEELS, type FeelName } from '../src/sim/feel';
import { DT, initPhysics } from '../src/sim/race';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { G_WORLD, GRAVITY, KINDS, Vehicle, type Controls, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);
const turnedBy = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a)) * 57.3;

/** A vehicle on a wide flat field. `go` drives it for a while and says how far the back is out at the end, and how far round the bend it went, in degrees. */
function field(kind: VehicleKind, feel: FeelName, fast = 20, grip = 1): { v: Vehicle; go: (seconds: number, c: Partial<Controls>) => { slide: number; round: number; speed: number } } {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const flat = { map: {}, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip, top: 1 }) };
  const v = new Vehicle(RAPIER, world, flat as unknown as Track, kind, v3(0, 11, 0), 0);
  v.feel = FEELS[feel];
  const heading = (): number => Math.atan2(v.body.linvel().x, v.body.linvel().z);
  const go = (seconds: number, c: Partial<Controls>): { slide: number; round: number; speed: number } => {
    const before = heading();
    for (let i = 0; i < seconds * 60; i++) {
      v.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false, ...c });
      world.step();
      v.after(DT);
    }
    return { slide: turnedBy(Math.atan2(v.fwd.x, v.fwd.z) - heading()), round: turnedBy(heading() - before), speed: Math.hypot(v.body.linvel().x, v.body.linvel().z) };
  };
  go(1, { throttle: 1 });
  v.place(v.pos, 0, fast);
  go(0.2, { throttle: 1 });
  return { v, go };
}

describe.each(KINDS)('other ways to steer a %s', (kind) => {
  it.each(['drift', 'rally'] as const)('%s: holds a slide round a bend on the gas, keeps its speed, and comes straight again', (feel) => {
    for (const grip of [1, 0.6, 0.34]) {
      const { go } = field(kind, feel, 20, grip);
      const bend = go(2, { throttle: 1, steer: -1 });
      expect(bend.slide).toBeGreaterThan(22);
      expect(bend.slide).toBeLessThan(55);
      expect(bend.round).toBeGreaterThan(25);
      expect(bend.speed).toBeGreaterThan(15);
      expect(Math.abs(go(1.5, { throttle: 1 }).slide)).toBeLessThan(5);
    }
  });

  it('drift: half the wheel gives a smaller slide than all of it', () => {
    const half = field(kind, 'drift').go(1.2, { throttle: 1, steer: -0.5 }).slide;
    const full = field(kind, 'drift').go(1.2, { throttle: 1, steer: -1 }).slide;
    expect(half).toBeGreaterThan(6);
    expect(full).toBeGreaterThan(half + 6);
  });

  it('rally: lifting, braking and the handbrake bring the back out sooner than gas does', () => {
    const out = (c: Partial<Controls>): number => field(kind, 'rally').go(0.5, { steer: -1, ...c }).slide;
    const gas = out({ throttle: 1 });
    expect(out({})).toBeGreaterThan(gas + 5);
    expect(out({ brake: 1 })).toBeGreaterThan(gas + 5);
    expect(out({ throttle: 1, handbrake: true })).toBeGreaterThan(gas + 10);
  });

  it('rally: steering the other way ends a slide sooner than a straight wheel', () => {
    const left = (steer: number): number => {
      const { go } = field(kind, 'rally');
      go(1.5, { throttle: 1, steer: -1 });
      return go(0.3, { throttle: 1, steer }).slide;
    };
    expect(left(0.6)).toBeLessThan(left(0) - 5);
  });

  it('look: the nose swings round before the way that it goes does', () => {
    const { v, go } = field(kind, 'look');
    const { slide } = go(0.5, { throttle: 1, steer: -1 });
    expect(slide).toBeGreaterThan(20);
    expect(turnedBy(Math.atan2(v.fwd.x, v.fwd.z))).toBeGreaterThan(40);
    expect(Math.abs(go(2.5, { throttle: 1 }).slide)).toBeLessThan(8);
  });
});
