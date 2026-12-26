import { beforeAll, expect, test } from 'vitest';
import { VENT } from '../src/sim/arena';
import { buildBoosts } from '../src/sim/boosts';
import { MAPS, trackOf } from '../src/sim/maps';
import { ANVIL, GIANT } from '../src/sim/maps/gulch';
import { navOf } from '../src/sim/nav';
import { buildProps } from '../src/sim/props';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import type { VehicleKind } from '../src/sim/vehicle';
import { buildCliffs, underCliff } from '../src/sim/cliffs';
import { mistakes } from './maps/check';

const arena = MAPS.gulch.arena!;
const KINDS: VehicleKind[] = ['jeep', 'bike', 'buggy', 'truck', 'tanker'];
beforeAll(initPhysics);

/** A match with one vehicle of every kind, in which nobody drives by themselves. */
function still(): Race {
  const race = new Race(trackOf('gulch'), KINDS, 1);
  for (const r of race.racers) r.bot = false;
  race.time = 4;
  return race;
}
function put(r: Racer, x: number, z: number, dx: number, dz: number, speed: number): void {
  r.vehicle.place({ x, y: trackOf('gulch').floorAt(x, 60, z) + 1, z }, Math.atan2(dx, dz), speed);
}

/** Drives every kind of vehicle straight on, and says how far each of them flew, or that its driver fell off. */
function flights(x: number, z: number, yaw: number, back: number, speed: number): Record<string, number> {
  const [ux, uz] = [Math.cos(yaw), -Math.sin(yaw)];
  const out: Record<string, number> = {};
  for (const [i, kind] of KINDS.entries()) {
    const race = still();
    const r = race.racers[i];
    put(r, x - ux * back, z - uz * back, ux, uz, speed);
    let [from, far]: [{ x: number; z: number } | null, number] = [null, 0];
    for (let t = 0; t < 6; t += DT) {
      r.controls.throttle = 1;
      race.step();
      const p = r.vehicle.pos;
      if (r.ragdoll) far = -Infinity;
      if (r.vehicle.grounded) {
        from = null;
        if (far > 20) break;
      } else far = Math.max(far, Math.hypot(p.x - (from ??= { x: p.x, z: p.z }).x, p.z - from.z));
    }
    out[kind] = far;
    race.dispose();
  }
  return out;
}

test('Geyser Gulch has no mistakes, and is the same for both teams', () => {
  // The tracks past the geyser run over ramps, which are steeper than a road may be.
  expect(mistakes(trackOf('gulch')).filter((m) => !/of the geyser.*too steep/.test(m))).toEqual([]);
  const other: string[] = [];
  const track = trackOf('gulch');
  for (let x = -286; x <= 286; x += 2) for (let z = -166; z <= 166; z += 2) {
    const off = Math.abs(track.heightAt(x, z) - track.heightAt(-x, -z));
    // The two sides may differ a little, because each road is laid from its own beginning.
    if (arena.kind(x, z) !== arena.kind(-x, -z) || off > 1) other.push(`${x}, ${z}: ${off.toFixed(1)}`);
  }
  expect(other).toEqual([]);
});

test('the hole in the high road goes down to the floor and no further, and bots drive out of it', () => {
  const track = trackOf('gulch');
  for (const c of arena.crossings.filter((q) => q.out)) {
    expect(Math.abs(track.heightAt(c.x, c.z) - track.heightAt(c.out!.x, c.out!.z))).toBeLessThan(1);
    // Beside the run-up there is no trench that `kind` does not know of.
    for (let x = -30; x <= 30; x++) for (let z = -8; z <= 9; z++) if (arena.kind(x, c.z + z) === 'ramp' && Math.abs(x) > 13) expect(track.heightAt(x, c.z + z), `${x}, ${c.z + z}`).toBeGreaterThan(20);
    const race = new Race(track, [], 1);
    race.time = 0.01;
    // Three of them lie in it, each with its nose another way, and one of those points at the wall.
    const down = race.racers.slice(0, 3);
    // The first one lies on the bank at the very back.
    down.forEach((r, i) => put(r, 0, c.z + [10, 3, -5][i] * Math.sign(c.z), Math.sin(i * 2), Math.cos(i * 2), 0));
    const free = new Set<number>();
    // Whoever cannot turn round between its walls gets help after a while.
    for (let t = 0; t < 16; t += DT) {
      race.step();
      for (const r of down) if (Math.hypot(r.vehicle.pos.x - c.x, r.vehicle.pos.z - c.z) > 23) free.add(r.id);
    }
    expect(free.size, c.name).toBe(3);
    race.dispose();
  }
});

test('every ramp throws every vehicle through the air, and nobody falls off', () => {
  // The first ramp of each side is the one behind the fort, which people take from a standstill.
  for (const k of arena.ramps.filter((_, i) => i % 2 === 0).slice(1)) for (const [kind, far] of Object.entries(flights(k.x, k.z, k.yaw, 14, 24))) {
    // The cars of people fall faster, so the slow tanker flies a little less far.
    expect(far, `${kind} at ${k.x}, ${k.z}`).toBeGreaterThan(19);
  }
  for (const [kind, far] of Object.entries(flights(ANVIL.x, ANVIL.z, ANVIL.way, 55, 18))) expect(far, `${kind} off the rock`).toBeGreaterThan(20);
});

test('nobody lands against the side of something after a ramp', () => {
  for (const k of arena.ramps.filter((_, i) => i % 2 === 0).slice(1)) {
    // Now and then somebody comes down on their nose. Only a ramp that stops people again and again is a bad one.
    const stopped: string[] = [];
    for (const speed of [16, 20, 24]) for (const i of [0, 2, 3]) {
      const race = still();
      const r = race.racers[i];
      const [ux, uz] = [Math.cos(k.yaw), -Math.sin(k.yaw)];
      put(r, k.x - ux * 14, k.z - uz * 14, ux, uz, speed);
      let [air, landed, least, after] = [0, 0, Infinity, 0];
      for (let t = 0; t < 6 && after < 1; t += DT) {
        r.controls.throttle = 1;
        race.step();
        const { x, z } = r.vehicle.body.linvel();
        const pace = Math.hypot(x, z);
        if (landed) [least, after] = [Math.min(least, pace), after + DT];
        else if (!r.vehicle.grounded) air += DT;
        else [landed, air] = [air > 0.7 ? pace : 0, 0];
      }
      race.dispose();
      expect(landed, `${KINDS[i]} at ${speed} from ${k.x}, ${k.z}`).toBeGreaterThan(10);
      if (least < landed * 0.6) stopped.push(`${KINDS[i]} at ${speed} from ${k.x}, ${k.z}`);
    }
    expect(stopped.length, stopped.join(' and ')).toBeLessThan(2);
  }
});

test('every vehicle gets over the hole in the high road, in both directions', () => {
  const jumps = arena.crossings.filter((c) => c.jump);
  expect(jumps).toHaveLength(2);
  for (const c of jumps) for (const way of [1, -1]) for (const lane of [-4, 0, 4]) {
    const race = still();
    for (const [i, kind] of KINDS.entries()) {
      const r = race.racers[i];
      // They keep to their lane, and the road winds a little.
      const line = (x: number): number => c.z + lane - 16 * Math.sin((x / 262) * Math.PI);
      const from = c.x - way * 58;
      put(r, from, line(from), way, line(from + way) - line(from), 22);
      for (let t = 0; t < 5 && (r.vehicle.pos.x - c.x) * way < 24; t += DT) {
        const { pos: p, fwd: f } = r.vehicle;
        const dz = line(p.x + way * 12) - p.z;
        r.controls.steer = Math.max(-1, Math.min(1, -2 * Math.atan2(f.z * way * 12 - f.x * dz, f.x * way * 12 + f.z * dz)));
        r.controls.throttle = 1;
        race.step();
        expect(r.ragdoll, `${kind} over ${c.name}`).toBeNull();
      }
      expect((r.vehicle.pos.x - c.x) * way, `${kind} over ${c.name}`).toBeGreaterThan(23);
      expect(r.vehicle.pos.y, `${kind} over ${c.name}`).toBeGreaterThan(20);
      r.controls.steer = 0;
      r.controls.throttle = 0;
      put(r, -190, 0, 1, 0, 0);
    }
    race.dispose();
  }
});

test('the giant geyser throws people far higher than the small ones do', () => {
  const height = (v: typeof GIANT): number => {
    const race = still();
    race.racers.slice(1).forEach((r, i) => put(r, -206 + i * 4, 12, 1, 0, 0));
    race.time = v.at + VENT.every - 1;
    put(race.racers[0], v.x, v.z, 1, 0, 0);
    let top = 0;
    for (let t = 0; t < 5; t += DT) {
      race.step();
      top = Math.max(top, race.racers[0].vehicle.pos.y - trackOf('gulch').heightAt(v.x, v.z));
    }
    race.dispose();
    return top;
  };
  expect(arena.vents).toHaveLength(7);
  const [giant, ...small] = arena.vents.filter((_, i) => i === 0 || i % 2 === 1).map(height);
  expect(giant).toBeGreaterThan(16);
  for (const h of small) {
    expect(h).toBeGreaterThan(5);
    expect(h).toBeLessThan(giant - 3);
  }
});

test.each([0, 6, 10])('nobody can hide from bots in the hole under the high road, %i metres behind its middle', (back) => {
  const [c] = arena.crossings.filter((q) => q.out);
  const race = new Race(trackOf('gulch'), ['truck'], 1);
  const thief = race.racers[0];
  const flags = race.flags!;
  put(thief, c.x + 3, c.z + back * Math.sign(c.z), 1, 0, 0);
  race.time = 0.01;
  const mine = flags.flags.find((f) => f.team !== thief.id % 2)!;
  Object.assign(mine, { by: thief.id, home: false });
  let near = Infinity;
  for (let t = 0; t < 40 && near > 5; t += DT) {
    race.step();
    for (const r of race.racers) if (r.id % 2 !== thief.id % 2) near = Math.min(near, Math.hypot(r.vehicle.pos.x - thief.vehicle.pos.x, r.vehicle.pos.z - thief.vehicle.pos.z));
  }
  race.dispose();
  expect(near).toBeLessThan(5);
});

test.each([0, 6, 10])('in infected nobody is safe there either, %i metres behind its middle', (back) => {
  for (const c of arena.crossings.filter((q) => q.out)) {
    const race = new Race(trackOf('gulch'), ['truck'], 1, undefined, undefined, undefined, 'infected');
    const game = race.infected!;
    game.patients.forEach((p, i) => (p.sick = i > 0 && i < 7));
    put(race.racers[0], c.x + 3, c.z + back * Math.sign(c.z), 1, 0, 0);
    race.time = 0.01;
    for (let t = 0; t < 45 && !game.sick(race.racers[0]); t += DT) race.step();
    expect(game.sick(race.racers[0]), c.name).toBe(true);
    race.dispose();
  }
});

test('stacks of stone lean against the walls all around', () => {
  const cliffs = buildCliffs(trackOf('gulch'));
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) expect(cliffs.filter((c) => c.x * x > 0 && c.z * z > 0).length).toBeGreaterThan(12);
  // Nobody is put back inside one.
  const nav = navOf(trackOf('gulch'));
  expect(cliffs.filter((c) => nav.good(c.x, c.z))).toEqual([]);
  for (let x = -286; x <= 286; x += 2.5) for (let z = -166; z <= 166; z += 2.5) if (nav.good(x, z)) expect(cliffs.some((c) => underCliff(c, x, z)), `${x}, ${z}`).toBe(false);
});

test('both teams get the same boost strips', () => {
  const strips = buildBoosts(trackOf('gulch'));
  expect(strips.length).toBeGreaterThan(0);
  for (const b of strips) expect(strips.some((o) => Math.hypot(o.x + b.x, o.z + b.z) < 0.1 && o.tx * b.tx + o.tz * b.tz < -0.99)).toBe(true);
});

test('nobody drives out of the canyon, not even from the high road', () => {
  const gone = new Set<string>();
  for (const turn of [0.1, 0.4]) {
    const race = still();
    race.racers.forEach((r, i) => {
      const a = (i / 10) * Math.PI * 2 + turn;
      let far = 330;
      while (arena.kind(far * Math.cos(a), far * Math.sin(a)) === 'wall') far--;
      put(r, (far - 26) * Math.cos(a), (far - 26) * Math.sin(a), Math.cos(a), Math.sin(a), 34);
    });
    /** Somebody may ride up a wall, but there has to be a place to drive just beside them. */
    const inside = ({ x, z }: { x: number; z: number }): boolean => {
      for (let a = 0; a < 6.3; a += 0.4) for (const d of [0, 5, 10]) if (arena.kind(x + d * Math.cos(a), z + d * Math.sin(a)) !== 'wall') return true;
      return false;
    };
    for (let t = 0; t < 4; t += DT) {
      for (const r of race.racers) Object.assign(r.controls, { throttle: 1, steer: 0, brake: 0 });
      race.step();
      for (const r of race.racers) if (!inside(r.vehicle.pos)) gone.add(`${r.id} ${r.vehicle.kind} at ${r.vehicle.pos.x.toFixed()}, ${r.vehicle.pos.z.toFixed()}`);
    }
    race.dispose();
  }
  expect([...gone]).toEqual([]);
});

test('bots find every way across, from both sides', () => {
  const nav = navOf(trackOf('gulch'));
  for (const to of [0, 1]) for (const [i, c] of arena.crossings.entries()) {
    const { x, z } = arena.bases[1 - to];
    expect(nav.costAt(nav.home(to, i, false), x, z), `${c.name} to ${to}`).toBeLessThan(400);
  }
});

test('bots know where every rock stands', () => {
  const track = trackOf('gulch');
  const nav = navOf(track);
  const unseen = buildProps(track).filter((p) => p.kind === 'rock' && nav.roomAt(p.x, p.z) > 0);
  expect(unseen.map((p) => `${p.kind} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`)).toEqual([]);
});
