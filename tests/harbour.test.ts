import { beforeAll, expect, test, vi } from 'vitest';
import { BOX, carried, hookAt, SHIFT, shifts, shut, slotsOf, waysAt } from '../src/sim/cranes';
import { OUTBREAK } from '../src/sim/infected';
import { MAPS, trackOf } from '../src/sim/maps';
import { DOCK, EDGE, GANGWAYS, GROUND, SHED, SHIP } from '../src/sim/maps/harbour';
import { waysOf } from '../src/sim/nav';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';
import { mistakes } from './maps/check';

vi.setConfig({ testTimeout: 120_000 });
const arena = MAPS.harbour.arena!;
const cranes = arena.cranes!;
/** When the containers come down at the end of a step, and how long all steps take. */
const ALL = SHIFT.every * cranes.steps;
beforeAll(initPhysics);

/** A match in which nobody drives by themselves, with one of each vehicle first. The rest wait on the ship, where nobody drives in these tests. */
function still(): Race {
  const race = new Race(trackOf('harbour'), KINDS, 1, undefined, undefined, undefined, 'infected');
  for (const r of race.racers) r.bot = false;
  race.time = OUTBREAK.wait + 0.1;
  race.racers.slice(KINDS.length).forEach((r, i) => put(r, -20 + i * 7, SHIP.z + 12, 1, 0, 0));
  return race;
}
function put(r: Racer, x: number, z: number, dx: number, dz: number, speed: number): void {
  r.vehicle.place({ x, y: trackOf('harbour').heightAt(x, z) + 1, z }, Math.atan2(dx, dz), speed);
}
/** Drives along a line at a steady speed, as a person would, and says whether they got to its end. */
function drives(race: Race, r: Racer, line: [number, number][], pace: number, most: number): boolean {
  const [[x, z], [u, v]] = line;
  put(r, x, z, u - x, v - z, pace * 0.6);
  race.events = [];
  race.time = OUTBREAK.wait + 0.1;
  let next = 1;
  for (let t = 0; t < most; t += DT) {
    const { pos, fwd, speed } = r.vehicle;
    const [dx, dz] = [line[next][0] - pos.x, line[next][1] - pos.z];
    if (Math.hypot(dx, dz) < 6 && ++next === line.length) return true;
    const angle = Math.atan2(dx * -fwd.z + dz * fwd.x, dx * fwd.x + dz * fwd.z);
    Object.assign(r.controls, { throttle: speed < pace ? 1 : 0, brake: speed > pace + 3 ? 0.5 : 0, steer: Math.max(-1, Math.min(1, angle * 2.5)) });
    race.step();
    if (race.events.some((e) => (e.type === 'reset' || e.type === 'lava') && e.id === r.id)) return false;
    race.events = [];
  }
  return false;
}

test('Plague Harbour has no mistakes', () => {
  expect(mistakes(trackOf('harbour'))).toEqual([]);
});

test('the cranes change which ways are open at every step, and every place can be reached all the time', () => {
  const ways = waysOf(trackOf('harbour'));
  expect(ways.list).toHaveLength(cranes.steps * 2);
  const race = still();
  const { spots } = race.infected!;
  race.dispose();
  expect(spots.length).toBeGreaterThanOrEqual(OUTBREAK.size * 2);
  for (const [i, nav] of [ways.sure, ...ways.list].entries()) {
    const way = nav.to(spots[0][0], spots[0][1], false);
    for (const [x, z] of spots) {
      expect(nav.good(x, z), `${x}, ${z} in ${i}`).toBe(true);
      expect(nav.costAt(way, x, z), `${x}, ${z} in ${i}`).toBeLessThan(600);
    }
    for (let x = -148; x < 150; x += 2.5) for (let z = -116; z < 136; z += 2.5) {
      if (nav.kindAt(x, z) === 'open') expect(nav.costAt(way, x, z), `${x}, ${z} in ${i}`).toBeLessThan(Infinity);
    }
  }
  for (let k = 0; k < cranes.steps; k++) {
    // Something moves in every step, and no crane has two containers to carry at once.
    const due = cranes.loads.filter((l) => shifts(cranes, l, k));
    expect(due.length).toBeGreaterThanOrEqual(3);
    expect(new Set(due.map((l) => l.crane)).size).toBe(due.length);
    for (const at of [...shut(cranes, k * 2), ...shut(cranes, k * 2 + 1)]) expect(ways.list[k * 2 + 1].kindAt(at.x, at.z)).toBe('wall');
    for (const l of due) expect(ways.list[k * 2].kindAt(l.slots[(k + 1) % cranes.steps].x, l.slots[(k + 1) % cranes.steps].z)).toBe('open');
  }
});

test('containers stand in free places, never go through a stack, and hang from their crane all the way', () => {
  /** How far apart two boxes that lie along X or Z are, or below zero when they overlap. */
  const gap = (a: { x: number; z: number; turned: boolean }, b: { x: number; z: number; long: number; wide: number; turned: boolean }): number => {
    const [ax, az] = a.turned ? [BOX.wide, BOX.long] : [BOX.long, BOX.wide];
    const [bx, bz] = b.turned ? [b.wide, b.long] : [b.long, b.wide];
    return Math.max(Math.abs(a.x - b.x) - ax - bx, Math.abs(a.z - b.z) - az - bz);
  };
  const stacks = arena.blocks.filter((b) => b.look === 'box' && Math.abs(Math.sin(b.yaw * 2)) < 0.01).map((b) => ({ x: b.x, z: b.z, long: b.size[0], wide: b.size[2], turned: Math.abs(Math.sin(b.yaw)) > 0.5 }));
  for (const s of slotsOf(cranes)) {
    expect(trackOf('harbour').heightAt(s.x, s.z)).toBeCloseTo(GROUND, 1);
    for (const b of stacks) expect(gap(s, b), `${s.x}, ${s.z} at ${b.x}, ${b.z}`).toBeGreaterThan(-0.01);
  }
  for (let t = 0; t < ALL; t += 0.1) for (const l of cranes.loads) {
    const at = carried(cranes, l, t);
    if (at.goes === null) expect([at.y, slotsOf(cranes).some((s) => s.x === at.x && s.z === at.z)]).toEqual([GROUND + BOX.high, true]);
    else {
      const hook = hookAt(cranes, l.crane, t);
      expect([hook.x, hook.y, hook.z]).toEqual([at.x, at.y + BOX.high, at.z]);
      // Four containers on top of each other are the highest that there are.
      if (Math.min(...[at.from, at.to].map((s) => Math.hypot(at.x - s.x, at.z - s.z))) > 0.5) expect(at.y - BOX.high).toBeGreaterThan(GROUND + BOX.high * 8 - 0.1);
    }
  }
  // After a whole turn everything is where it was.
  for (const l of cranes.loads) expect(carried(cranes, l, ALL + 3)).toEqual(carried(cranes, l, 3));
  expect(waysAt(cranes, ALL + 3)).toBe(waysAt(cranes, 3));
});

test('whoever stands under a container is thrown off and lands beside it, and a container that stands is a wall', () => {
  const load = cranes.loads.find((l) => shifts(cranes, l, 0))!;
  const to = load.slots[1];
  const [lx, lz] = to.turned ? [0, 1] : [1, 0];
  for (const n of KINDS.keys()) for (const side of [-0.7, 0.7]) for (const along of [false, true]) {
    const race = still();
    const r = race.racers[n];
    race.time = SHIFT.every - SHIFT.moves + 1;
    put(r, to.x + lz * side, to.z + lx * side, along ? lx : lz, along ? lz : lx, 0);
    const seen = new Set<string>();
    for (let t = 0; t < SHIFT.moves + 2; t += DT) {
      race.step();
      for (const e of race.events) if (e.type === 'boxed' && e.id === r.id) seen.add('boxed');
      for (const e of race.events) if (e.type === 'crane') seen.add(e.what);
      race.events = [];
    }
    expect([...seen].sort(), KINDS[n]).toEqual(expect.arrayContaining(['boxed', 'lands']));
    const box = race.dock!.now[cranes.loads.indexOf(load)];
    const [dx, dz] = [r.vehicle.pos.x - box.x, r.vehicle.pos.z - box.z];
    expect(Math.abs(dx * lz + dz * lx), `${KINDS[n]} at ${side}`).toBeGreaterThan(BOX.wide);
    expect(r.vehicle.pos.y).toBeLessThan(GROUND + 3);
    // Their driver does not end up inside of it either.
    for (const b of Object.values(r.ragdoll?.bodies ?? {})) {
      const at = b.translation();
      const [u, w] = [Math.abs((at.x - box.x) * lz + (at.z - box.z) * lx), Math.abs((at.x - box.x) * lx + (at.z - box.z) * lz)];
      expect(u > BOX.wide || w > BOX.long || at.y > GROUND + BOX.high * 2, `driver of the ${KINDS[n]} at ${side}`).toBe(true);
    }
    // Now they run into it, and do not get through.
    const s = Math.sign(side);
    put(r, to.x + lz * s * 14, to.z + lx * s * 14, -lz * s, -lx * s, 20);
    for (let t = 0; t < 2; t += DT) {
      Object.assign(r.controls, { throttle: 1, steer: 0 });
      race.step();
    }
    expect(((r.vehicle.pos.x - to.x) * lz + (r.vehicle.pos.z - to.z) * lx) * s, KINDS[n]).toBeGreaterThan(0);
    race.dispose();
  }
});

test('nobody can wait on top of a container', () => {
  const race = still();
  const r = race.racers[0];
  // The low row in the north, which everybody can jump onto.
  const low = arena.blocks.find((b) => b.look === 'box' && b.size[1] === BOX.high && b.size[0] > 15)!;
  r.vehicle.place({ x: low.x, y: GROUND + BOX.high * 2 + 1, z: low.z }, Math.PI / 2, 0);
  for (let t = 0; t < 4; t += DT) race.step();
  expect(r.vehicle.pos.y).toBeLessThan(GROUND + 2);
  race.dispose();
});

test('nobody drives out of the harbour, and whoever falls into the sea comes back onto the quay', () => {
  const race = still();
  const walls: [number, number, number, number][] = [[-130, 70, -1, 0], [-130, -90, -1, 0], [130, 70, 1, 0], [130, 20, 1, 0], [-60, -98, 0, -1], [60, -98, 0, -1], [110, -98, 0, -1]];
  walls.forEach(([x, z, dx, dz], i) => put(race.racers[i], x, z, dx, dz, 34));
  for (let t = 0; t < 4; t += DT) {
    for (const r of race.racers.slice(0, walls.length)) Object.assign(r.controls, { throttle: 1, steer: 0, brake: 0 });
    race.step();
    for (const r of race.racers.slice(0, walls.length)) expect(Math.abs(r.vehicle.pos.x) < EDGE.x + 1 && r.vehicle.pos.z > EDGE.north - 1, r.vehicle.kind).toBe(true);
  }
  for (const r of race.racers.slice(0, walls.length)) Object.assign(r.controls, { throttle: 0 });
  const r = race.racers[0];
  put(r, 30, 70, 0, 1, 25);
  let wet = false;
  for (let t = 0; t < 8; t += DT) {
    race.step();
    wet ||= race.events.some((e) => e.type === 'lava' && e.id === r.id);
    race.events = [];
  }
  expect(wet).toBe(true);
  expect(arena.kind(r.vehicle.pos.x, r.vehicle.pos.z)).toBe('open');
  race.dispose();
});

test('every vehicle gets through the shed, over the gangways, along the deck and through the dry dock', () => {
  const race = still();
  const [west, east] = SHED.doors.south;
  const lines: Record<string, [number, number][]> = {
    'through the shed from the south': [[west, SHED.z + 32], [west, SHED.z + 18], [-98, SHED.z + 4], [-88, SHED.z - 7], [-88, SHED.z - 18], [-88, SHED.z - 30]],
    'through the shed from the west': [[SHED.x - 42, SHED.z], [SHED.x - 30, SHED.z], [-88, SHED.z], [SHED.x + 30, SHED.z], [SHED.x + 42, SHED.z]],
    'out of the shed in the south': [[-88, SHED.z], [east, SHED.z + 8], [east, SHED.z + 18], [east, SHED.z + 30]],
    'through the dry dock': [[DOCK.from - 12, DOCK.z], [DOCK.from + 30, DOCK.z], [DOCK.to - 20, DOCK.z], [DOCK.to + 8, DOCK.z]],
    // The crane of the ship shuts the first gangway at the start, and the deck in front of a stack.
    'over the ship': [[GANGWAYS[1] - 16, 72], [GANGWAYS[1], 82], [GANGWAYS[1], 104], [0, 120], [10, 128], [44, 128], [60, 120], [GANGWAYS[2], 102], [GANGWAYS[2], 76]],
  };
  const stuck: string[] = [];
  for (const r of race.racers.slice(0, KINDS.length)) {
    for (const [name, line] of Object.entries(lines)) for (const way of ['there', 'back']) if (!drives(race, r, way === 'there' ? line : [...line].reverse(), 10, 20)) stuck.push(`${r.vehicle.kind} ${name} ${way}`);
    Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0 });
    put(r, -130, -20 + r.id * 9, 1, 0, 0);
  }
  race.dispose();
  expect(stuck).toEqual([]);
});

test('every vehicle flies over the low containers and over the dry dock', () => {
  for (const [n, kind] of KINDS.entries()) for (const q of arena.ramps) {
    const [dx, dz] = [Math.cos(q.yaw), -Math.sin(q.yaw)];
    const far = q.long + 32;
    const over = [22, 24, 26, 28, 30].filter((speed) => {
      const race = still();
      const r = race.racers[n];
      // The quay leaves little room for a run-up.
      put(r, q.x - dx * 1, q.z - dz * 1, dx, dz, speed);
      for (let t = 0; t < 7 && (r.vehicle.pos.x - q.x) * dx + (r.vehicle.pos.z - q.z) * dz < far; t += DT) {
        Object.assign(r.controls, { throttle: 1, steer: 0 });
        race.step();
      }
      const well = (r.vehicle.pos.x - q.x) * dx + (r.vehicle.pos.z - q.z) * dz > far - 1 && r.vehicle.up.y > 0.5 && !r.ragdoll;
      race.dispose();
      return well;
    });
    expect(over.length, `${kind} from ${q.x}, ${q.z}: ${over}`).toBeGreaterThanOrEqual(3);
  }
});

test('a match in the harbour ends, somebody is caught in every round, and bots neither swim nor get stuck all the time', () => {
  const race = new Race(trackOf('harbour'), [], 6, undefined, undefined, undefined, 'infected');
  // Everybody is put back at the start of a round.
  const all = { lava: 0, reset: -OUTBREAK.size * OUTBREAK.rounds, caught: 0, round: 0 };
  while (!race.contest!.over && race.time < 600) {
    race.step();
    for (const e of race.events) if (e.type in all) all[e.type as keyof typeof all]++;
    race.events = [];
  }
  expect(race.contest!.over).toBe(true);
  race.dispose();
  expect(all.caught).toBeGreaterThanOrEqual(OUTBREAK.rounds * 4);
  expect(all.lava, JSON.stringify(all)).toBeLessThanOrEqual(12);
  expect(all.reset, JSON.stringify(all)).toBeLessThanOrEqual(15);
});
