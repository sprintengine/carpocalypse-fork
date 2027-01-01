import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { BOOST, buildBoosts } from '../src/sim/boosts';
import { buildCliffs, underCliff } from '../src/sim/cliffs';
import { landmarks, rockPoints, type Prop, type PropKind } from '../src/sim/props';
import { DT, initPhysics, Race } from '../src/sim/race';
import { WATER_Y, type Track } from '../src/sim/track';
import { trackOf } from '../src/sim/maps';
import { v3, yawQ } from '../src/sim/vec';
import { G_WORLD, KINDS, Vehicle, type VehicleKind } from '../src/sim/vehicle';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('canyon');
});

const GO = { throttle: 1, brake: 0, steer: 0, handbrake: false };

/** Fires a vehicle flat out at a point and reports how far past it the middle of the vehicle got. */
function ram(race: Race, kind: VehicleKind, x: number, z: number, yaw: number, top = Infinity, speed = 34): number {
  const dir = v3(Math.sin(yaw), 0, Math.cos(yaw));
  const sx = x - dir.x * 7;
  const sz = z - dir.z * 7;
  const v = new Vehicle(RAPIER, race.world, track, kind, v3(sx, Math.max(track.heightAt(sx, sz), track.heightAt(x, z)) + 0.9, sz), yaw);
  v.place(v.pos, yaw, speed);
  let past = -Infinity;
  for (let i = 0; i < 45; i++) {
    v.step(DT, GO);
    race.world.step();
    v.after(DT);
    const dx = v.pos.x - x;
    const dz = v.pos.z - z;
    // Going round the side is fair, and so is climbing over the top of a low rock.
    const along = dx * dir.x + dz * dir.z;
    const low = v.pos.y + v.spec.wheelY - v.spec.wheelR < top;
    if (low && along < 2.5 && Math.abs(dx * dir.z - dz * dir.x) < 0.3) past = Math.max(past, along);
  }
  race.world.removeRigidBody(v.body);
  return past;
}

/** Big wheels can roll over a low boulder, so only the tall ones have to stop everybody. */
const tall = (p: Prop): boolean => Math.max(...rockPoints(p.variant).filter((_, i) => i % 3 === 1)) * p.scale > 1.9;

describe('if you can see it, you can hit it', () => {
  test.each(KINDS)('a %s cannot drive through trees, rocks or cactuses', (kind) => {
    const race = new Race(track, [], 1, 1, 0);
    for (const what of ['tree', 'pine', 'rock', 'cactus'] as PropKind[]) {
      // Things on flat ground, so that the hills do not get in the way of the test.
      const flat = race.props.filter((p) => p.kind === what && (what === 'rock' ? tall(p) : p.scale > 1) && [0, 2, 4, 6, 8].every((d) => Math.abs(track.heightAt(p.x, p.z - d) - p.y - (what === 'rock' ? 0.25 : 0)) < 0.7)
        && race.props.every((o) => o === p || o.kind === 'bush' || Math.hypot(o.x - p.x, o.z - p.z) > 9));
      expect(flat.length, what).toBeGreaterThan(0);
      for (const p of flat.slice(0, 6)) expect(ram(race, kind, p.x, p.z, 0, what === 'rock' ? p.y + p.scale * 0.3 : Infinity), `${what} at ${p.x.toFixed()}, ${p.z.toFixed()}`).toBeLessThan(0.4);
    }
    race.dispose();
  });

  test.each(KINDS)('a %s cannot drive into the stone stacks along the walls', (kind) => {
    const race = new Race(track, [], 1, 1, 0);
    const cliffs = buildCliffs(track);
    let tried = 0;
    for (const c of cliffs) {
      const [dx, dz] = [Math.sin(c.yaw), Math.cos(c.yaw)];
      const [x, z] = [c.x + dx * c.sz * 0.75, c.z + dz * c.sz * 0.75];
      const run = [1, 3, 5, 7, 9].map((d) => track.heightAt(x + dx * d, z + dz * d));
      // Only stacks with fairly level ground in front, so that the vehicle really reaches them.
      if (run.some((y) => Math.abs(y - run[3]) > 1.2 || y < WATER_Y) || c.y + c.sy < run[0] + 4) continue;
      if (race.props.some((p) => p.kind !== 'bush' && Math.hypot(p.x - x - dx * 5, p.z - z - dz * 5) < 8)) continue;
      if (cliffs.some((o) => o !== c && underCliff(o, x + dx * 6, z + dz * 6, 4))) continue;
      expect(ram(race, kind, x, z, c.yaw + Math.PI), `stack at ${c.x.toFixed()}, ${c.z.toFixed()}`).toBeLessThan(0.4);
      if (++tried >= 12) break;
    }
    expect(tried).toBeGreaterThan(5);
    race.dispose();
  });

  test.each(KINDS)('a %s cannot drive through the arch or the signs', (kind) => {
    const race = new Race(track, [], 1, 1, 0);
    const { arches, signs } = landmarks(track);
    expect(arches).toHaveLength(2);
    for (const arch of arches) for (const side of [-1, 1]) {
      expect(ram(race, kind, arch.x + Math.cos(arch.yaw) * arch.half * side, arch.z - Math.sin(arch.yaw) * arch.half * side, arch.yaw)).toBeLessThan(0.4);
    }
    for (const s of signs) expect(ram(race, kind, s.x, s.z, s.yaw)).toBeLessThan(0.4);
    race.dispose();
  });

  test.each(KINDS)('a %s cannot drive through another vehicle', (kind) => {
    for (const other of KINDS) {
      const world = new RAPIER.World(v3(0, -12, 0));
      world.timestep = DT;
      world.createCollider(RAPIER.ColliderDesc.cuboid(300, 1, 300).setTranslation(0, 19, 0).setCollisionGroups(G_WORLD));
      const a = new Vehicle(RAPIER, world, track, kind, v3(0, 21, -12), 0);
      const b = new Vehicle(RAPIER, world, track, other, v3(0, 21.2, 0), Math.PI / 2);
      a.place(a.pos, 0, 34);
      let through = false;
      let hit = 0;
      for (let i = 0; i < 60; i++) {
        a.step(DT, GO);
        b.step(DT, { ...GO, throttle: 0 });
        world.step();
        a.after(DT);
        b.after(DT);
        hit = Math.max(hit, b.impact);
        const over = a.pos.y - b.pos.y > 0.5 || Math.abs(a.pos.x - b.pos.x) > 0.5 || a.up.y < 0.6 || b.up.y < 0.6;
        if (!over && a.pos.z > b.pos.z) through = true;
      }
      world.free();
      expect(hit, `${kind} into ${other}`).toBeGreaterThan(1);
      expect(through, `${kind} into ${other}`).toBe(false);
    }
  });
});

test('no stone stands on the road', () => {
  for (const r of [track.main, ...track.branches]) {
    for (const p of r.samples) expect(buildCliffs(track).some((c) => underCliff(c, p.x, p.z, p.half + 1))).toBe(false);
  }
});

test('the ground that is drawn is the ground that is driven on', () => {
  const race = new Race(track, [], 1, 1, 0);
  race.step();
  const at = (ix: number, iz: number): number => track.heights[ix * (track.world.nz + 1) + iz];
  let worst = 0;
  for (let n = 0; n < 4000; n++) {
    const ix = (n * 37) % track.world.nx;
    const iz = (n * 91) % track.world.nz;
    const [u, w] = [0.3, 0.4];
    // This is the first triangle of the drawn square: the corners a, a + 1 and b.
    const drawn = at(ix, iz) * (1 - u - w) + at(ix + 1, iz) * u + at(ix, iz + 1) * w;
    const x = (ix + u) * track.world.cell - track.world.halfX;
    const z = (iz + w) * track.world.cell - track.world.halfZ;
    if (Math.abs(x) > 395 || Math.abs(z) > 285) continue;
    if (race.props.some((p) => Math.hypot(p.x - x, p.z - z) < 7) || buildCliffs(track).some((c) => underCliff(c, x, z, 3))) continue;
    const hit = race.world.castRay(new RAPIER.Ray(v3(x, 150, z), v3(0, -1, 0)), 400, true);
    worst = Math.max(worst, Math.abs(150 - hit!.timeOfImpact - drawn));
  }
  race.dispose();
  expect(worst).toBeLessThan(0.05);
});

test('twenty bots can finish a race', () => {
  const race = new Race(track, [], 3);
  const apart: number[] = Array(20).fill(0);
  let longest = 0;
  let thrown = 0;
  let resets = 0;
  expect(race.racers).toHaveLength(20);
  while (race.time < 360 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    for (const r of race.racers) {
      apart[r.id] = (r.ragdoll?.stretch() ?? 0) > 0.25 ? apart[r.id] + 1 : 0;
      longest = Math.max(longest, apart[r.id]);
    }
    for (const e of race.events) {
      if (e.type === 'thrown') thrown++;
      if (e.type === 'reset') resets++;
    }
    race.events = [];
  }
  expect(race.racers.filter((r) => r.finishedAt === null)).toHaveLength(0);
  expect(new Set(race.racers.map((r) => r.place)).size).toBe(20);
  expect(thrown).toBeGreaterThan(3);
  expect(resets).toBeLessThan(110);
  // A hard knock may pull a joint open for a moment, but the limbs have to snap back together.
  expect(longest).toBeLessThan(10);
}, 60000);

test.each(KINDS)('a %s steers the right way and stays upright flat out', (kind) => {
  const world = new RAPIER.World(v3(0, -12, 0));
  world.timestep = DT;
  world.createCollider(RAPIER.ColliderDesc.cuboid(900, 1, 900).setTranslation(0, 59, 0).setCollisionGroups(G_WORLD));
  const v = new Vehicle(RAPIER, world, track, kind, v3(0, 61.2, 0), 0);
  const run = (seconds: number, steer: number): void => {
    for (let i = 0; i < seconds * 60; i++) {
      v.step(DT, { ...GO, steer });
      world.step();
      v.after(DT);
      expect(v.up.y).toBeGreaterThan(0.75);
    }
  };
  run(5, 0);
  // This is loose ground, and nobody is fast there.
  expect(v.speed).toBeGreaterThan(19);
  run(1, 1);
  // Facing +Z, the right-hand side is -X.
  const turned = Math.atan2(-v.fwd.x, v.fwd.z);
  expect(turned).toBeGreaterThan(0.5);
  expect(turned).toBeLessThan(1.6);
  run(3, 1);
  expect(v.speed).toBeGreaterThan(6);
  world.free();
});

test('a parked vehicle sits still on its wheels', () => {
  const race = new Race(track, KINDS, 1, 1, KINDS.length);
  for (let i = 0; i < 180; i++) race.step();
  for (const r of race.racers) {
    expect(r.vehicle.grounded, r.vehicle.kind).toBeGreaterThanOrEqual(3);
    expect(Math.abs(r.vehicle.speed)).toBeLessThan(0.6);
    expect(r.vehicle.up.y).toBeGreaterThan(0.95);
  }
  race.dispose();
});

test.each(KINDS)('a boost strip makes a %s faster, and it wears off', (kind) => {
  const race = new Race(track, [kind], 1, 1, 1);
  while (race.time < 1) race.step();
  const r = race.racers[0];
  const b = race.boosts.find((q) => q.top > 1.3)!;
  const p = track.sampleAt(b.route, b.s - 20);
  const [x, z] = [p.x - p.tz * b.lane, p.z + p.tx * b.lane];
  r.s = p.s;
  r.vehicle.place(v3(x, track.heightAt(x, z) + 1, z), Math.atan2(p.tx, p.tz), r.vehicle.spec.vmax);
  let top = 0;
  let boosts = 0;
  for (let i = 0; i < 60 * 3 && !(boosts && !r.vehicle.nitro); i++) {
    r.controls.throttle = 1;
    race.step();
    top = Math.max(top, r.vehicle.speed);
    boosts += race.events.filter((e) => e.type === 'boost').length;
    race.events = [];
  }
  expect(boosts).toBe(1);
  // The air already holds them back hard at that speed.
  expect(top).toBeGreaterThan(r.vehicle.spec.vmax * 1.03);
  expect(r.vehicle.nitro).toBe(0);
  race.dispose();
});

test.each(KINDS)('a %s lands the boosted cliff jump and carries on', (kind) => {
  const race = new Race(track, [kind], 1, 3, 1);
  while (race.time < 1) race.step();
  const r = race.racers[0];
  const b = race.boosts.find((q) => q.route === track.branches[1])!;
  const p = track.sampleAt(b.route, b.s - 32);
  const [x, z] = [p.x - p.tz * b.lane, p.z + p.tx * b.lane];
  Object.assign(r, { s: p.s, route: b.route, lane: b.lane, bot: true, branchPick: [0, 1] });
  r.vehicle.place(v3(x, track.heightAt(x, z) + 1, z), Math.atan2(p.tx, p.tz), r.vehicle.spec.vmax * 0.95);
  race.events = [];
  let air = 0;
  for (let i = 0; i < 60 * 5; i++) {
    race.step();
    air = Math.max(air, r.vehicle.airTime);
    expect(r.offTrack).toBeLessThan(2);
  }
  expect(air).toBeGreaterThan(1);
  expect(race.events.some((e) => e.type === 'boost')).toBe(true);
  expect(race.events.some((e) => e.type === 'thrown' || e.type === 'reset')).toBe(false);
  race.dispose();
});

test.each(KINDS)('a %s climbs the tall stone, leaps off its far edge and drives on', (kind) => {
  const race = new Race(track, [kind], 1, 3, 1);
  race.racers[0].bot = true;
  while (race.time < 1) race.step();
  const r = race.racers[0];
  const road = track.branches[2];
  const p = road.samples.find((q) => q.d >= 470)!;
  Object.assign(r, { s: p.s, route: road, lane: 0, bot: true, branchPick: [0, 0, 1] });
  r.vehicle.place(v3(p.x, track.heightAt(p.x, p.z) + 1, p.z), Math.atan2(p.tx, p.tz), 20);
  race.events = [];
  let [air, high] = [0, 0];
  for (let i = 0; i < 60 * 45 && r.route === road; i++) {
    race.step();
    air = Math.max(air, r.vehicle.airTime);
    high = Math.max(high, r.vehicle.pos.y);
  }
  expect(r.route).toBe(track.main);
  expect(high).toBeGreaterThan(58);
  expect(air).toBeGreaterThan(1);
  expect(race.events.some((e) => e.type === 'thrown' || e.type === 'reset')).toBe(false);
  race.dispose();
});

test.each(KINDS.flatMap((kind) => [0, 1, 2].map((branch) => [kind, branch] as const)))('a %s that is put back just before the leap of branch %i can still make it', (kind, branch) => {
  const race = new Race(track, [kind], 1, 3, 1);
  while (race.time < 1) race.step();
  const r = race.racers[0];
  const road = track.branches[branch];
  const lip = road.samples.find((q) => !q.solid)!;
  Object.assign(r, { route: road, s: lip.s - 2, progress: lip.s - 2 - track.startS, bot: true, fuel: 0, branchPick: [0, 1, 2].map((i) => +(i === branch)) });
  race.reset(r);
  race.events = [];
  for (let i = 0; i < 60 * 14; i++) race.step();
  expect(r.s).toBeGreaterThan(lip.s + 80);
  expect(race.events.some((e) => e.type === 'thrown' || e.type === 'reset')).toBe(false);
  race.dispose();
});

test('bots take the road that they have picked, also where two of them begin side by side', () => {
  for (const [pick, name] of [[[0, 0, 0], 'main'], [[0, 1, 0], 'cliff-drop'], [[0, 0, 1], 'pillar']] as const) {
    const race = new Race(track, ['jeep'], 1, 3, 1);
    while (race.time < 1) race.step();
    const r = race.racers[0];
    const p = track.sampleAt(track.main, track.branches[2].s0 - 60);
    Object.assign(r, { s: p.s, progress: p.s - track.startS, route: track.main, lane: 0, bot: true, branchPick: [...pick] });
    r.vehicle.place(v3(p.x, track.heightAt(p.x, p.z) + 1, p.z), Math.atan2(p.tx, p.tz), 20);
    const far = track.branches[1].s0 + 125;
    for (let i = 0; i < 60 * 25 && r.s < far; i++) race.step();
    expect(r.route.name).toBe(name);
    race.dispose();
  }
});

test('every boost strip lies on the road and leaves room to go round it', () => {
  for (const b of buildBoosts(track)) {
    const p = track.sampleAt(b.route, b.s);
    expect(p.solid).toBe(true);
    expect(Math.abs(b.lane) + BOOST.half).toBeLessThan(p.half);
    expect(p.half * 2 - BOOST.half * 2).toBeGreaterThan(10);
  }
});

test('a person who is wedged beside the road is put back on it', () => {
  const race = new Race(track, ['jeep'], 1, 1, 1);
  while (race.time < 2) race.step();
  const r = race.racers[0];
  const near = (c: { x: number; z: number }): number => Math.min(...track.main.samples.map((p) => (p.s > 60 && p.s < 200 ? Math.hypot(p.x - c.x, p.z - c.z) : Infinity)));
  const c = [...buildCliffs(track)].sort((a, b) => near(a) - near(b))[0];
  // Hold the jeep still against the stone, as a tight gap would.
  const [x, z] = [c.x + Math.sin(c.yaw) * (c.sz + 2.5), c.z + Math.cos(c.yaw) * (c.sz + 2.5)];
  r.s = track.main.samples.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a)).s;
  r.vehicle.place(v3(x, track.heightAt(x, z) + 1, z), c.yaw + Math.PI, 0);
  const wait = (throttle: number): boolean => {
    for (let i = 0; i < 60 * 6; i++) {
      r.controls.throttle = throttle;
      race.step();
      if (race.events.some((e) => e.type === 'reset')) return true;
    }
    return false;
  };
  expect(wait(0)).toBe(false);
  expect(wait(1)).toBe(true);
  expect(r.offTrack).toBeLessThan(1);
  race.dispose();
});

test.each([['jeep', 90, 4], ['buggy', 130, -4]] as const)('a %s that ran wide backs up onto the road again', (kind, s, past) => {
  const race = new Race(track, [kind], 1, 1, 1);
  while (race.time < 2) race.step();
  const r = race.racers[0];
  const p = track.sampleAt(track.main, s);
  const side = Math.sign(past);
  const lane = side * p.half + past;
  const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
  r.s = p.s;
  r.vehicle.place(v3(x, track.heightAt(x, z) + 1, z), Math.atan2(-p.tz * side, p.tx * side), 0);
  race.events = [];
  for (let i = 0; i < 60 * 5 && (i < 30 || r.offTrack > 0); i++) {
    r.controls.brake = 1;
    race.step();
  }
  expect(r.offTrack).toBeLessThan(0);
  expect(race.events.some((e) => e.type === 'reset')).toBe(false);
  race.dispose();
});

test('a rider who hits a wall at speed is thrown off and then put back on', () => {
  const race = new Race(track, ['bike'], 1, 1, 1);
  while (race.time < 1.2) race.step();
  const r = race.racers[0];
  const { signs } = landmarks(track);
  const s = signs[0];
  const back = v3(s.x - Math.sin(s.yaw) * 6, 0, s.z - Math.cos(s.yaw) * 6);
  r.vehicle.body.setTranslation(v3(back.x, track.heightAt(back.x, back.z) + 0.8, back.z), true);
  r.vehicle.body.setRotation(yawQ(s.yaw), true);
  r.vehicle.body.setLinvel(v3(Math.sin(s.yaw) * 28, 0, Math.cos(s.yaw) * 28), true);
  let flew = 0;
  for (let i = 0; i < 60 * 5; i++) {
    race.step();
    if (r.ragdoll) flew = Math.max(flew, r.ragdoll.pos.y - track.heightAt(r.ragdoll.pos.x, r.ragdoll.pos.z));
  }
  expect(flew).toBeGreaterThan(1.5);
  expect(r.ragdoll).toBeNull();
  expect(r.vehicle.crewed).toBe(true);
  race.dispose();
});
