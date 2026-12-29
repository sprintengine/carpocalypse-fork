import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { JUMPS, RUN_UP } from '../src/sim/maps/yard';
import { DT, initPhysics, Race } from '../src/sim/race';
import type { Track } from '../src/sim/track';
import { held, roll, slipOn, type Turning } from '../src/sim/tyre';
import { v3 } from '../src/sim/vec';
import { G_WORLD, GRAVITY, Vehicle, type Controls, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);
const CARS = ['jeep', 'buggy', 'truck', 'tanker'] as const;
const GAS = { throttle: 1 };
type Seen = { slide: number; most: number; speed: number; nose: number; up: number };

/** Drives a car on a wide flat field. `hold` lets somebody steer who wants the back that many degrees out, to the left. */
function field(kind: VehicleKind, fast: number, grip = 1): { v: Vehicle; go: (seconds: number, c: Partial<Controls>, hold?: number) => Seen } {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const flat = { map: { arena: {} }, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? 0 : 1), tyresAt: () => ({ grip, top: 1 }) };
  const v = new Vehicle(RAPIER, world, flat as unknown as Track, kind, v3(0, 11, 0), 0);
  v.pro = true;
  let was = 0;
  const go = (seconds: number, c: Partial<Controls>, hold?: number): Seen => {
    let [most, up] = [0, 1];
    for (let i = 0; i < seconds * 60; i++) {
      const out = v.askew * 57.3;
      const steer = hold === undefined ? 0 : Math.max(-1, Math.min(1, (out - hold) * 0.05 + (out - was) * 0.25));
      was = out;
      v.step(DT, { throttle: 0, brake: 0, steer, handbrake: false, ...c });
      world.step();
      v.after(DT);
      most = Math.max(most, v.askew * 57.3);
      up = Math.min(up, v.up.y);
    }
    return { slide: v.askew * 57.3, most, speed: Math.hypot(v.body.linvel().x, v.body.linvel().z), nose: Math.asin(v.fwd.y) * 57.3, up };
  };
  go(1, GAS);
  v.place(v.pos, 0, fast);
  go(0.1, GAS);
  return { v, go };
}

describe('the tyres of Rally Pro', () => {
  it('hold best at a small slip, and less beyond it, most of all on ice', () => {
    const [dirt, ice] = [slipOn(1, 0), slipOn(0.34, 0)];
    expect(held(dirt.peak, dirt)).toBeCloseTo(1);
    expect(held(1, dirt)).toBeLessThan(0.95);
    expect(held(1, ice)).toBeLessThan(held(1, dirt));
    expect(ice.peak).toBeLessThan(dirt.peak);
  });

  it.each(CARS)('a %s dives when it brakes and squats when it pulls away', (kind) => {
    expect(field(kind, 20).go(0.5, { brake: 1 }).nose).toBeLessThan(-0.7);
    expect(field(kind, 2).go(0.5, GAS).nose).toBeGreaterThan(0.4);
  });

  it.each(CARS)('a %s goes straight, stops, and stands still', (kind) => {
    const { v, go } = field(kind, 26);
    expect(Math.abs(go(2, GAS).slide)).toBeLessThan(1);
    // The brake is the reverse gear once it stands, so the foot comes off.
    for (let i = 0; i < 40 && v.speed > 1; i++) go(0.1, { brake: 1 });
    expect(go(2, {}).speed).toBeLessThan(0.3);
  });

  it.each(CARS)('somebody who steers against it holds a slide of a %s round a bend, and comes out of it straight', (kind) => {
    for (const grip of [1, 0.6]) {
      const { go } = field(kind, 22, grip);
      go(0.6, { handbrake: true, steer: -1 });
      const bend = go(1.5, GAS, 25);
      expect(bend.most).toBeGreaterThan(15);
      expect(bend.slide).toBeGreaterThan(5);
      expect(bend.slide).toBeLessThan(45);
      const out = go(1.2, GAS, 0);
      expect(Math.abs(out.slide)).toBeLessThan(10);
      expect(out.speed).toBeGreaterThan(15);
      expect(bend.up).toBeGreaterThan(0.95);
    }
  });

  it.each(CARS)('a %s whose driver never lets go of the wheel or the handbrake comes right round', (kind) => {
    expect(field(kind, 26).go(2.5, { steer: -1, handbrake: true }).most).toBeGreaterThan(75);
  });

  it.each(CARS)('a %s brakes with both pedals down, and also when it rolls backwards, and then reverses', (kind) => {
    const { v, go } = field(kind, 20);
    expect(go(1, { throttle: 1, brake: 1 }).speed).toBeLessThan(18);
    v.place(v.pos, 0, 0);
    go(2, { throttle: 1, brake: 1 });
    expect(v.speed).toBeGreaterThan(-0.5);
    v.place(v.pos, 0, -15);
    expect(go(1, { brake: 1 }).speed).toBeLessThan(9);
    go(3, { brake: 1 });
    expect(v.speed).toBeLessThan(-3);
    expect(v.speed).toBeGreaterThan(-17);
  });

  it.each(CARS)('a parked %s stays where it is when somebody picks Rally Pro again', (kind) => {
    const { v, go } = field(kind, 26);
    v.pro = false;
    for (let i = 0; i < 60 && v.speed > 0.3; i++) go(0.1, { brake: 1 });
    go(1, {});
    v.pro = true;
    const { z } = v.pos;
    go(1, {});
    expect(Math.abs(v.pos.z - z)).toBeLessThan(0.3);
  });

  it.each(CARS)('a %s gets away without its wheels just spinning, also on slippery ground', (kind) => {
    for (const [grip, seconds] of [[1, 2.9], [0.6, 3.5], [0.34, 5]]) {
      const { v, go } = field(kind, 0, grip);
      expect(go(seconds, GAS).speed, `grip ${grip}`).toBeGreaterThan(19);
      expect(Math.abs(v.askew * 57.3)).toBeLessThan(2);
    }
  });

  it('a tanker turns as tightly as a jeep when it goes slowly, and needs as much room as a truck when it goes fast', () => {
    /** How wide the bend is with the wheel all the way over, in metres from its middle. */
    const bend = (kind: VehicleKind, fast: number): number => {
      const { v, go } = field(kind, fast);
      const way = (): number => Math.atan2(v.body.linvel().x, v.body.linvel().z);
      let [far, turned] = [0, 0];
      for (let i = 0; i < 180; i++) {
        const from = way();
        const { speed } = go(DT, { steer: 1, throttle: v.speed < fast ? 0.6 : 0 });
        if (i < 60) continue;
        far += speed * DT;
        turned += Math.atan2(Math.sin(way() - from), Math.cos(way() - from));
      }
      return far / Math.abs(turned);
    };
    expect(bend('tanker', 6)).toBeLessThan(bend('jeep', 6) + 0.5);
    expect(bend('tanker', 6)).toBeLessThan(bend('truck', 6));
    expect(bend('tanker', 26)).toBeGreaterThan(bend('truck', 26) * 0.9);
  });

  it('a wheel in the air does not spin up the one beside it', () => {
    const wheels: Turning[] = [true, true, false, false].map((front, i) => ({ front, along: 10, across: 0, most: i === 2 ? 0 : 1200, rim: 10 }));
    for (let i = 0; i < 120; i++) roll(DT, wheels, { mass: 350, drive: () => 17500, brake: 0, handbrake: false, front: 0.36 }, slipOn(0.34, 0));
    for (const w of wheels) expect(w.rim).toBeLessThan(15);
  });

  it.each(CARS)('a %s with gas and the wheel all the way over goes round the bend and does not spin round', (kind) => {
    for (const grip of [1, 0.6, 0.34]) for (const fast of [12, 24]) {
      const seen = field(kind, fast, grip).go(2.5, { ...GAS, steer: -1 });
      // The simpler way that the bots drive lets the back come out by up to 53 degrees here.
      expect(seen.most, `grip ${grip} at ${fast}`).toBeLessThan(53);
      expect(seen.speed).toBeGreaterThan(14);
      expect(seen.up).toBeGreaterThan(0.95);
    }
  });

  it('takes the jumps and the rough ground of the yard and stays on its wheels', () => {
    for (const kind of CARS) for (const z of [JUMPS[2].z, 44, 96]) {
      const race = new Race(trackOf('yard'), [kind], 5, undefined, undefined, undefined, 'test');
      const { vehicle, controls } = race.racers[0];
      vehicle.pro = true;
      race.put(race.racers[0], v3(RUN_UP, race.track.heightAt(RUN_UP, z) + 1.1, z), Math.PI / 2);
      let up = 1;
      for (let i = 0; i < 9 * 60; i++) {
        controls.throttle = 1;
        // Keeps to the middle of the road.
        controls.steer = Math.max(-1, Math.min(1, (vehicle.pos.z - z) * -0.05 - vehicle.fwd.z * 1.5));
        race.step();
        up = Math.min(up, vehicle.up.y);
      }
      // The row at 96 begins with ice, on which the wheels only spin at first.
      expect(vehicle.pos.x, `${kind} ${z}`).toBeGreaterThan(z === 96 ? -145 : -60);
      expect(up, `${kind} ${z}`).toBeGreaterThan(0.6);
    }
  });
});

it.each(CARS)('a %s that has lost a wheel does not spin round while somebody steers against it', (kind) => {
  for (const wheel of [0, 1, 2, 3]) {
    const { v, go } = field(kind, 15);
    v.lost = 1 << wheel;
    expect(Math.abs(go(6, GAS, 0).most), `wheel ${wheel}`).toBeLessThan(45);
    expect(Math.abs(v.askew * 57.3)).toBeLessThan(45);
    expect(v.speed).toBeGreaterThan(12);
  }
});

it.each(CARS)('a %s that has lost a wheel can still turn away from that side, on a frozen lake too', (kind) => {
  for (const grip of [1, 0.45]) {
    for (const wheel of [0, 1]) {
      const { v, go } = field(kind, 15, grip);
      v.lost = 1 << wheel;
      go(2, { ...GAS, steer: wheel % 2 ? -1 : 1 });
      const turned = Math.atan2(v.fwd.x, v.fwd.z) * 57.3 * (wheel % 2 ? 1 : -1);
      expect(turned, `wheel ${wheel} on ${grip}`).toBeGreaterThan(20);
    }
  }
});

it.each(CARS)('a %s that has lost a wheel pulls to that side when nobody steers', (kind) => {
  for (const wheel of [0, 1, 2, 3]) {
    const { v, go } = field(kind, 15);
    v.lost = 1 << wheel;
    go(2, GAS);
    const turned = Math.atan2(v.fwd.x, v.fwd.z) * 57.3 * (wheel % 2 ? -1 : 1);
    expect(turned, `wheel ${wheel}`).toBeGreaterThan(12);
    expect(turned, `wheel ${wheel}`).toBeLessThan(90);
  }
});
