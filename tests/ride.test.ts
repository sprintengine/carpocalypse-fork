import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { JUMPS, RUN_UP } from '../src/sim/maps/yard';
import { DT, initPhysics, Race } from '../src/sim/race';
import { RIDE, RIDES, type Ride } from '../src/sim/ride';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { G_WORLD, GRAVITY, Vehicle, type Controls } from '../src/sim/vehicle';
import { SADDLE } from '../src/sim/weight';

beforeAll(initPhysics);
const OTHERS = [RIDES.drifty, RIDES.smooth, RIDES.quick, RIDES.heavy];
/** The road of the yard with the steepest hill, which takes a heavy bike a while. */
const STEEP = JUMPS.find((j) => j.name === 'Snowpark steep cut')!.z;
const GAS = { throttle: 1 };
const LEFT = { steer: -1 };
/** Degrees count to the left. `most` and `least` are how far the back came out, `out` and `rate` are the mean of the last quarter of a second, and `turned` is how far the way that it goes came round. */
type Seen = { out: number; most: number; least: number; rate: number; speed: number; radius: number; turned: number; up: number; dive: number };

/** Rides a bike on a wide flat field. The wheel eases in, as it does for keys. */
function field(fast: number, { ride = {}, grip = 1, mud = 0 }: { ride?: Partial<Ride>; grip?: number; mud?: number } = {}): { v: Vehicle; go: (seconds: number, c: Partial<Controls>) => Seen } {
  const world = new RAPIER.World(v3(0, -GRAVITY, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(3000, 1, 3000).setTranslation(0, 9, 0).setCollisionGroups(G_WORLD));
  const flat = { map: { arena: {} }, lavaAt: () => -99, heightAt: () => 10, deckAt: () => null, maskAt: (_x: number, _z: number, i: number) => (i ? mud : 1), tyresAt: () => ({ grip, top: 1 }) };
  const v = new Vehicle(RAPIER, world, flat as unknown as Track, 'bike', v3(0, 11, 0), 0);
  v.ride = { ...RIDES.dirt, ...ride };
  v.weight = SADDLE;
  let wheel = 0;
  const go = (seconds: number, c: Partial<Controls>): Seen => {
    const outs: number[] = [];
    const ways: number[] = [];
    let [up, turned, last] = [1, 0, Math.atan2(v.body.linvel().x, v.body.linvel().z)];
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      wheel += ((c.steer ?? 0) - wheel) * Math.min(1, DT * 11);
      v.step(DT, { throttle: 0, brake: 0, handbrake: false, ...c, steer: wheel });
      world.step();
      v.after(DT);
      const { x, z } = v.body.linvel();
      const way = Math.atan2(x, z);
      const turn = Math.atan2(Math.sin(way - last), Math.cos(way - last)) * 57.3;
      const out = (Math.atan2(v.fwd.x, v.fwd.z) - way) * 57.3;
      last = way;
      turned += turn;
      outs.push(((out + 540) % 360) - 180);
      ways.push(turn / DT);
      up = Math.min(up, v.up.y);
    }
    const mean = (a: number[]): number => a.slice(-15).reduce((n, x) => n + x, 0) / Math.min(15, a.length);
    const speed = Math.hypot(v.body.linvel().x, v.body.linvel().z);
    const rate = mean(ways);
    return { out: mean(outs), most: Math.max(...outs), least: Math.min(...outs), rate, speed, radius: Math.abs((speed / rate) * 57.3), turned, up, dive: -Math.asin(v.fwd.y) * 57.3 };
  };
  go(1, {});
  v.place(v.pos, 0, fast);
  go(0.1, fast > 3 ? GAS : {});
  return { v, go };
}

describe('riding a bike', () => {
  it('goes round slow bends with gas, without any slide', () => {
    for (const [fast, seconds] of [[6, 1.4], [10, 1.6], [14, 1.7]]) {
      const seen = field(fast).go(seconds, { ...GAS, ...LEFT });
      expect(seen.turned, `${fast} m/s`).toBeGreaterThan(85);
      expect(seen.most, `${fast} m/s`).toBeLessThan(10);
      expect(seen.up).toBeGreaterThan(0.95);
    }
  });

  it('slides on the gas when it goes fast, and holds that for as long as the gas is on', () => {
    for (const [fast, radius] of [[20, 37], [28, 58]]) {
      const { go } = field(fast);
      const seen = go(2, { ...GAS, ...LEFT });
      expect(seen.radius, `${fast} m/s`).toBeLessThan(radius);
      for (const { out, up } of [seen, go(3, { ...GAS, ...LEFT }), go(3, { ...GAS, ...LEFT })]) {
        expect(out, `${fast} m/s`).toBeGreaterThan(18);
        expect(out, `${fast} m/s`).toBeLessThan(36);
        expect(up).toBeGreaterThan(0.95);
      }
    }
  });

  it('hardly slides without gas, and goes round tighter', () => {
    for (const fast of [15, 20, 28, 36]) {
      const [coast, gas] = [field(fast).go(1.5, LEFT), field(fast).go(1.5, { ...GAS, ...LEFT })];
      expect(Math.abs(coast.most), `${fast} m/s`).toBeLessThan(8);
      expect(coast.radius, `${fast} m/s`).toBeLessThan(gas.radius);
      expect(coast.speed, `${fast} m/s`).toBeGreaterThan(fast * 0.55);
    }
  });

  it('comes in again when the gas goes, and does not snap to the other side', () => {
    const { go } = field(28);
    go(2, { ...GAS, ...LEFT });
    const seen = go(0.5, LEFT);
    expect(seen.least).toBeGreaterThan(-2);
    expect(go(0.1, LEFT).out).toBeLessThan(12);
  });

  it('goes straight soon after somebody lets go of the wheel, and does not wobble', () => {
    for (const fast of [10, 20, 30]) for (const grip of [1, 0.6, 0.34]) {
      const { go } = field(fast, { grip });
      go(2, { ...GAS, ...LEFT });
      go(0.6, GAS);
      const seen = go(1, GAS);
      expect(Math.max(seen.most, -seen.least), `${fast} m/s, grip ${grip}`).toBeLessThan(6);
      expect(Math.abs(seen.rate)).toBeLessThan(2);
    }
  });

  it('flicks from one side to the other without going further out than in one bend', () => {
    for (const fast of [12, 20, 30]) {
      const { go } = field(fast);
      go(1.2, { ...GAS, ...LEFT });
      const seen = go(1.5, { ...GAS, steer: 1 });
      expect(seen.rate, `${fast} m/s`).toBeLessThan(-15);
      expect(seen.least, `${fast} m/s`).toBeGreaterThan(-36);
      expect(Math.abs(go(0.8, GAS).out)).toBeLessThan(3);
    }
  });

  it('only twitches when somebody taps a key at speed', () => {
    const { go } = field(32);
    go(0.1, { ...GAS, ...LEFT });
    const seen = go(1, GAS);
    expect(seen.most).toBeLessThan(5);
    expect(seen.least).toBeGreaterThan(-1);
    expect(seen.turned).toBeLessThan(15);
  });

  it('steering less in a slide makes it narrower', () => {
    const { go } = field(28);
    const full = go(2, { ...GAS, ...LEFT }).out;
    const half = go(1.5, { ...GAS, steer: -0.6 }).out;
    expect(half).toBeLessThan(full - 6);
    expect(go(1.2, { ...GAS, ...LEFT }).out).toBeGreaterThan(half + 6);
  });

  it('turns in sharper on the brakes, with its nose down, and does not spin round', () => {
    for (const fast of [20, 28, 36]) {
      const [brake, coast] = [field(fast).go(1.4, { brake: 1, ...LEFT }), field(fast).go(1.4, LEFT)];
      expect(brake.turned, `${fast} m/s`).toBeGreaterThan(coast.turned);
      expect(brake.most, `${fast} m/s`).toBeLessThan(20);
      expect(brake.dive).toBeGreaterThan(coast.dive);
    }
  });

  it('stops in a short way on the brakes, with the gas held down as well', () => {
    for (const gas of [{}, GAS]) {
      const { v, go } = field(30, { ride: RIDE });
      const from = v.pos;
      for (let i = 0; i < 80 && v.speed > 2; i++) go(0.05, { ...gas, brake: 1 });
      expect(Math.hypot(v.pos.x - from.x, v.pos.z - from.z)).toBeLessThan(35);
    }
  });

  it('slows down as quickly from full boost, whether or not the boost is still held', () => {
    for (const held of [false, true]) {
      const { v, go } = field(30, { ride: RIDE });
      for (let i = 0; i < 80; i++) {
        v.lit = true;
        go(0.1, GAS);
      }
      expect(v.speed).toBeGreaterThan(48);
      v.lit = held;
      expect(go(2.5, { brake: 1 }).speed, `held: ${held}`).toBeLessThan(20);
    }
  });

  it('the handbrake throws the back out, and gas holds that only when it goes fast', () => {
    const slide = (fast: number): Seen[] => {
      const { go } = field(fast);
      return [go(0.6, { ...LEFT, handbrake: true }), go(1.5, { ...GAS, ...LEFT })];
    };
    const [[slow, after], [fast, held]] = [slide(12), slide(30)];
    for (const seen of [slow, fast]) expect(seen.most).toBeGreaterThan(25);
    expect(after.out).toBeLessThan(6);
    expect(held.out).toBeGreaterThan(18);
    expect(held.most).toBeLessThan(60);
  });

  it('gets away, reaches its top speed, stops, stands still, and reverses', () => {
    const { v, go } = field(0);
    const away = go(3, GAS);
    expect(away.speed).toBeGreaterThan(25);
    expect(away.up).toBeGreaterThan(0.99);
    const top = go(9, GAS);
    expect(top.speed).toBeGreaterThan(35);
    expect(top.speed).toBeLessThan(37.5);
    expect(Math.abs(top.out)).toBeLessThan(0.5);
    for (let i = 0; i < 50 && v.speed > 1; i++) go(0.1, { brake: 1 });
    expect(go(2, {}).speed).toBeLessThan(0.3);
    go(2, { brake: 1 });
    expect(v.speed).toBeLessThan(-3);
  });

  it('has the same character on ice and in mud, only wider', () => {
    for (const ground of [{ grip: 0.6 }, { grip: 0.34 }, { mud: 1 }]) {
      const slow = field(8, ground).go(1, { ...GAS, ...LEFT });
      expect(Math.abs(slow.most)).toBeLessThan(10);
      expect(slow.rate).toBeGreaterThan(25);
      const { go } = field(28, ground);
      const seen = go(2, { ...GAS, ...LEFT });
      expect(seen.out).toBeGreaterThan(15);
      expect(go(4, { ...GAS, ...LEFT }).most).toBeLessThan(45);
      expect(go(0.8, LEFT).out).toBeLessThan(12);
    }
  });

  it('every number does what it says, from half to double, and nothing breaks', () => {
    const { dirt } = RIDES;
    for (const key of Object.keys(dirt) as (keyof Ride)[]) for (const times of [0.5, 2]) {
      const { go } = field(28, { ride: { [key]: dirt[key] * times } });
      for (const seen of [go(4, { ...GAS, ...LEFT }), go(1, LEFT), go(1, { ...GAS, steer: 1 })]) {
        expect(Math.max(seen.most, -seen.least), `${key} x${times}`).toBeLessThan(75);
        expect(seen.up, `${key} x${times}`).toBeGreaterThan(0.8);
      }
    }
    /** What happens with half and with double the number. */
    const both = (key: keyof Ride, see: (ride: Partial<Ride>) => number): [number, number] => [see({ [key]: dirt[key] / 2 }), see({ [key]: dirt[key] * 2 })];
    const more = ([half, double]: [number, number], by: number): void => expect(double).toBeGreaterThan(half * by);
    const bend = { ...GAS, ...LEFT };
    more(both('grip', (ride) => field(28, { ride }).go(1.5, LEFT).turned), 1.5);
    more(both('turn', (ride) => field(8, { ride }).go(1, bend).turned), 1.3);
    more(both('quick', (ride) => field(20, { ride }).go(0.25, LEFT).turned), 1.2);
    more(both('slide', (ride) => field(28, { ride }).go(2, bend).out), 1.7);
    more(both('weight', (ride) => field(28, { ride }).go(0.6, { brake: 1 }).dive), 2);
    // These two make it slide less and for a shorter time.
    more(both('from', (ride) => -field(18, { ride }).go(1.5, bend).out), 0.5);
    more(both('settle', (ride) => {
      const { go } = field(28, { ride });
      go(2, bend);
      return -go(0.4, LEFT).out;
    }), 0.8);
  });

  it('takes the jumps and the rough ground of the yard, and stays up', () => {
    for (const ride of [RIDES.dirt, ...OTHERS]) for (const z of [...JUMPS.map((j) => j.z), 44, 96]) for (const side of [0, 0.5]) {
      const race = new Race(trackOf('yard'), ['bike'], 5, undefined, undefined, undefined, 'test');
      const { vehicle, controls } = race.racers[0];
      vehicle.ride = ride;
      vehicle.weight = SADDLE;
      race.put(race.racers[0], v3(RUN_UP, race.track.heightAt(RUN_UP, z) + 1.1, z), Math.PI / 2);
      let up = 1;
      for (let i = 0; i < 9 * 60; i++) {
        controls.throttle = 1;
        // Keeps to the middle of the road, or weaves down it.
        controls.steer = Math.max(-1, Math.min(1, (vehicle.pos.z - z) * -0.05 - vehicle.fwd.z * 1.5 + side * Math.sin(i / 25)));
        race.step();
        up = Math.min(up, vehicle.up.y);
      }
      expect(vehicle.crewed).toBe(true);
      expect(vehicle.pos.x, `${z}`).toBeGreaterThan(z === 96 ? -145 : z === STEEP ? -120 : -60);
      expect(up, `${z}`).toBeGreaterThan(0.6);
    }
    // Ten rides take longer than a minute on a slow computer.
  }, 180_000);
});

it('people on bikes pull away about as fast as the bots, and faster than a jeep on ice', () => {
  for (const [grip, seconds] of [[1, 1.7], [0.6, 2.4], [0.34, 4.2]]) {
    expect(field(0, { grip }).go(seconds, GAS).speed, `grip ${grip}`).toBeGreaterThan(20);
  }
});

it('a bike that comes down in a bend on the gas slides no further than usual for long, and one without any grip goes on existing', () => {
  for (const high of [2, 4, 8]) {
    const { v, go } = field(28);
    v.body.setTranslation(v3(0, 11 + high, 0), true);
    expect(go(3, { ...GAS, ...LEFT }).most, `${high} m`).toBeLessThan(55);
    expect(Math.abs(v.askew * 57.3)).toBeLessThan(36);
  }
  const { v, go } = field(10, { grip: 0 });
  go(2, { ...GAS, ...LEFT });
  expect(Number.isFinite(v.pos.x + v.pos.z)).toBe(true);
});

describe('the bike of the game', () => {
  const ride = RIDE;

  it('turns tighter in slow bends than the dirt bike, and hardly slides there', () => {
    const [own, dirt] = [field(8, { ride }).go(2, { ...GAS, ...LEFT }), field(8).go(2, { ...GAS, ...LEFT })];
    expect(own.turned).toBeGreaterThan(dirt.turned * 1.15);
    expect(Math.max(own.most, -own.least)).toBeLessThan(15);
  });

  it('slides deep on the gas when it goes fast, and is straight again within a second and a half after somebody lets go', () => {
    for (const grip of [1, 0.6, 0.45]) {
      const { go } = field(28, { ride, grip });
      expect(go(2, { ...GAS, ...LEFT }).out, `grip ${grip}`).toBeGreaterThan(24);
      const held = go(3, { ...GAS, ...LEFT });
      expect(held.most, `grip ${grip}`).toBeLessThan(70);
      go(1.5, GAS);
      const seen = go(1, GAS);
      expect(Math.max(seen.most, -seen.least), `grip ${grip}`).toBeLessThan(6);
    }
  });

  it('can brake in the middle of a deep slide without spinning round', () => {
    for (const fast of [24, 30, 36]) for (const steer of [-1, 0]) {
      const { go } = field(fast, { ride });
      expect(go(1.2, { ...GAS, ...LEFT }).out, `${fast} m/s`).toBeGreaterThan(28);
      const seen = go(1, { brake: 1, steer });
      expect(Math.max(seen.most, -seen.least), `${fast} m/s`).toBeLessThan(62);
      // A spin would nearly stop it. The brakes alone leave this much.
      expect(seen.speed, `${fast} m/s`).toBeGreaterThan(fast * 0.35);
    }
  });

  it('neither spins round nor falls over when it is flicked from side to side or comes down in a bend', () => {
    for (const fast of [12, 20, 28, 36]) {
      const { go } = field(fast, { ride });
      for (const steer of [-1, 1, -1, 1]) {
        const seen = go(1.2, { ...GAS, steer });
        expect(Math.max(seen.most, -seen.least), `${fast} m/s`).toBeLessThan(80);
        expect(seen.up, `${fast} m/s`).toBeGreaterThan(0.95);
      }
    }
    for (const high of [2, 4, 8]) {
      const { v, go } = field(28, { ride });
      v.body.setTranslation(v3(0, 11 + high, 0), true);
      const seen = go(3, { ...GAS, ...LEFT });
      expect(seen.most, `${high} m`).toBeLessThan(90);
      expect(seen.up, `${high} m`).toBeGreaterThan(0.95);
    }
  });
});

describe('the ways to ride that stand in the test yard', () => {
  it('swing the nose back gently when somebody lets go in a fast bend, and go straight soon after', () => {
    for (const [i, ride] of OTHERS.entries()) for (const fast of [20, 28, 36]) for (const after of [{}, GAS]) {
      const { v, go } = field(fast, { ride });
      go(1.5, { ...GAS, ...LEFT });
      let whip = 0;
      let nose = Math.atan2(v.fwd.x, v.fwd.z);
      for (let n = 0; n < 60; n++) {
        go(1 / 60, after);
        const now = Math.atan2(v.fwd.x, v.fwd.z);
        whip = Math.min(whip, (Math.atan2(Math.sin(now - nose), Math.cos(now - nose)) * 57.3) / DT);
        nose = now;
      }
      expect(whip, `${i}, ${fast} m/s`).toBeGreaterThan(-100);
      go(0.8, after);
      const seen = go(0.5, after);
      expect(Math.max(seen.most, -seen.least), `${i}, ${fast} m/s`).toBeLessThan(6);
      expect(Math.abs(seen.rate), `${i}, ${fast} m/s`).toBeLessThan(6);
    }
  });

  it('slide the back out on a tap of the handbrake, and come out of that without a snap or a spin', () => {
    for (const [i, ride] of OTHERS.entries()) for (const fast of [16, 22, 28, 36]) for (const tap of [0.3, 0.6]) {
      const { go } = field(fast, { ride });
      go(0.3, { ...GAS, ...LEFT });
      const out = Math.max(go(tap, { ...GAS, ...LEFT, handbrake: true }).most, go(0.2, { ...GAS, ...LEFT }).most);
      go(1, GAS);
      expect(out, `${i}, ${fast} m/s, ${tap} s`).toBeGreaterThan(tap > 0.5 ? 18 : 8);
      expect(out, `${i}, ${fast} m/s, ${tap} s`).toBeLessThan(75);
      expect(go(0.6, GAS).most, `${i}, ${fast} m/s, ${tap} s`).toBeLessThan(8);
    }
  });

  it('stay up and do not spin round, on any ground and when they are flicked or brake', () => {
    for (const [i, ride] of OTHERS.entries()) for (const ground of [{}, { grip: 0.6 }, { grip: 0.34 }, { mud: 1 }]) for (const fast of [12, 28, 36]) {
      const { go } = field(fast, { ride, ...ground });
      for (const c of [{ ...GAS, brake: 0, steer: -1 }, { ...GAS, steer: 1 }, { ...GAS, steer: -1 }, { brake: 1, steer: -1 }]) {
        // Whoever brakes for longer rolls backwards.
        const seen = go(c.brake ? 0.4 : 1.2, c);
        expect(Math.max(seen.most, -seen.least), `${i}, ${fast} m/s, ${JSON.stringify(ground)}, ${JSON.stringify(c)}`).toBeLessThan(85);
        expect(seen.up).toBeGreaterThan(0.95);
      }
    }
  });
});
