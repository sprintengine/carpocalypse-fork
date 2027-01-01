import { beforeAll, expect, test, vi } from 'vitest';
import { OUTBREAK } from '../src/sim/infected';
import { MAPS, trackOf } from '../src/sim/maps';
import { aboard, dunesAt, SHIP, spine, TITAN } from '../src/sim/maps/dunes';
import { navOf } from '../src/sim/nav';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';
import { mistakes } from './maps/check';

vi.setConfig({ testTimeout: 120_000 });
const arena = MAPS.dunes.arena!;
beforeAll(initPhysics);

/** A match in which nobody drives by themselves, with one of each vehicle first. Nobody has to wait, and nobody touches anybody by chance. */
function still(): Race {
  const race = new Race(trackOf('dunes'), KINDS, 1, undefined, undefined, undefined, 'infected');
  for (const r of race.racers) r.bot = false;
  race.time = OUTBREAK.wait + 0.1;
  race.racers.slice(KINDS.length).forEach((r, i) => put(r, -40 + i * 8, -104, 1, 0, 0));
  return race;
}
function put(r: Racer, x: number, z: number, dx: number, dz: number, speed: number): void {
  // Under the bones and between the walls, so not on top of them. On a slope the tail of something long would start inside the ground.
  const { half } = r.vehicle.spec;
  const far = half.z / (Math.hypot(dx, dz) || 1);
  const y = Math.max(...[-far, 0, far].map((k) => trackOf('dunes').heightAt(x + dx * k, z + dz * k)));
  r.vehicle.place({ x, y: y + 1, z }, Math.atan2(dx, dz), speed);
}
/** Drives along a line at a steady speed, as a person would, and says how many seconds it took, or Infinity for somebody who got stuck. */
function drive(race: Race, r: Racer, line: [number, number][], pace: number, most: number): number {
  const [[x, z], [u, v]] = line;
  put(r, x, z, u - x, v - z, pace * 0.6);
  race.events = [];
  // The round must not end while they are on their way.
  race.time = OUTBREAK.wait + 0.1;
  let next = 1;
  for (let t = 0; t < most; t += DT) {
    const { pos, fwd, speed } = r.vehicle;
    const [dx, dz] = [line[next][0] - pos.x, line[next][1] - pos.z];
    if (Math.hypot(dx, dz) < 6 && ++next === line.length) return t;
    const angle = Math.atan2(dx * -fwd.z + dz * fwd.x, dx * fwd.x + dz * fwd.z);
    Object.assign(r.controls, { throttle: speed < pace ? 1 : 0, brake: speed > pace + 3 ? 0.5 : 0, steer: Math.max(-1, Math.min(1, angle * 2.5)) });
    race.step();
    // Whoever is put back on their wheels did not get through.
    if (race.events.some((e) => e.type === 'reset' && e.id === r.id)) return Infinity;
    race.events = [];
  }
  return Infinity;
}
/** Every kind of vehicle drives along each of the lines, in both directions. It gives the ones that got stuck. */
function lost(lines: Record<string, [number, number][]>, pace: number, most: number): string[] {
  const out: string[] = [];
  const race = still();
  for (const r of race.racers.slice(0, KINDS.length)) {
    for (const [name, line] of Object.entries(lines)) for (const way of ['there', 'back']) {
      if (drive(race, r, way === 'there' ? line : [...line].reverse(), pace, most) === Infinity) out.push(`${r.vehicle.kind} ${name} ${way}`);
    }
    Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0 });
    put(r, -40 + r.id * 8, -92, 1, 0, 0);
  }
  race.dispose();
  return out;
}

test('Titan Dunes has no mistakes', () => {
  expect(mistakes(trackOf('dunes'))).toEqual([]);
});

test('nobody drives out of the bowl', () => {
  const race = still();
  race.racers.forEach((r, i) => {
    const a = (i / race.racers.length) * Math.PI * 2 + 0.1;
    let far = 220;
    while (arena.kind(far * Math.cos(a), far * Math.sin(a)) === 'wall') far--;
    put(r, (far - 26) * Math.cos(a), (far - 26) * Math.sin(a), Math.cos(a), Math.sin(a), 34);
  });
  /** Somebody may ride up a wall, but there has to be a place to drive just beside them. */
  const inside = ({ x, z }: { x: number; z: number }): boolean => {
    for (let a = 0; a < 6.3; a += 0.4) for (const d of [0, 5, 10]) if (arena.kind(x + d * Math.cos(a), z + d * Math.sin(a)) !== 'wall') return true;
    return false;
  };
  const gone = new Set<string>();
  for (let t = 0; t < 4; t += DT) {
    for (const r of race.racers) Object.assign(r.controls, { throttle: 1, steer: 0, brake: 0 });
    race.step();
    for (const r of race.racers) if (!inside(r.vehicle.pos)) gone.add(`${r.id} ${r.vehicle.kind}`);
  }
  race.dispose();
  expect([...gone]).toEqual([]);
});

test('every starting spot can be reached from everywhere, and nobody starts on the bank of the river', () => {
  const nav = navOf(trackOf('dunes'));
  const race = still();
  const { spots } = race.infected!;
  race.dispose();
  expect(spots.length).toBeGreaterThanOrEqual(OUTBREAK.size * 2);
  for (const [x, z] of spots) {
    expect(nav.good(x, z)).toBe(true);
    expect(nav.roughAt(x, z)).toBe(false);
    const way = nav.to(x, z, false);
    for (const [u, v] of spots) expect(nav.costAt(way, u, v), `${x}, ${z} from ${u}, ${v}`).toBeLessThan(400);
  }
});

test('every vehicle flies over the river with a ramp, from both sides', () => {
  // The four ramps that stand at the river point across it.
  const ramps = arena.ramps.filter((r) => Math.abs(Math.sin(r.yaw)) > 0.98);
  expect(ramps).toHaveLength(4);
  // One in twenty of these flights clips the far bank, whoever flies, so there are five tries at different speeds. Each has a race of its own, or the ones before would stand in the way.
  for (const [n, kind] of KINDS.entries()) for (const q of ramps) {
    const [dx, dz] = [Math.cos(q.yaw), -Math.sin(q.yaw)];
    const over = [22, 24, 26, 28, 30].filter((speed) => {
      const race = still();
      const r = race.racers[n];
      put(r, q.x - dx * 18, q.z - dz * 18, dx, dz, speed);
      let flew = 0;
      for (let t = 0; t < 8 && (r.vehicle.pos.x - q.x) * dx + (r.vehicle.pos.z - q.z) * dz < 56; t += DT) {
        Object.assign(r.controls, { throttle: 1, steer: 0 });
        race.step();
        flew = Math.max(flew, r.vehicle.airTime);
      }
      const well = (r.vehicle.pos.x - q.x) * dx + (r.vehicle.pos.z - q.z) * dz > 55 && flew > 0.8 && r.vehicle.up.y > 0.5;
      race.dispose();
      return well;
    });
    expect(over.length, `${kind} from ${q.x}, ${q.z}`).toBeGreaterThanOrEqual(3);
  }
});

test('every vehicle gets out of the river bed from a standstill, on both sides', () => {
  const race = still();
  for (const r of race.racers.slice(0, KINDS.length)) for (const [x, z] of [[-46, 70], [18, 72.5], [24, 71.6]]) for (const way of [1, -1]) {
    expect(dunesAt(x, z)[0]).toBeGreaterThan(0.95);
    put(r, x, z, 0, way, 0);
    for (let t = 0; t < 5 && dunesAt(r.vehicle.pos.x, r.vehicle.pos.z)[0] > 0; t += DT) {
      Object.assign(r.controls, { throttle: 1, steer: 0 });
      race.step();
    }
    expect(dunesAt(r.vehicle.pos.x, r.vehicle.pos.z)[0], `${r.vehicle.kind} at ${x}, ${z} towards ${way}`).toBe(0);
    // Nobody rolls back into the one after them.
    Object.assign(r.controls, { throttle: 0 });
    put(r, -40 + r.id * 8, -92, 1, 0, 0);
  }
  race.dispose();
});

test('every vehicle gets through the skull, the ribs and both halves of the ship', () => {
  const { skull, ribs, foot } = TITAN;
  const beside = (a: number, b: number, side: number): [number, number] => [(a + b) / 2, spine((a + b) / 2) + side * (foot + 10)];
  expect(lost({
    'through the skull and along the spine': [[skull.from - 22, 0], [skull.from, 0], [skull.to, 0], ...ribs.map((x): [number, number] => [x, spine(x)])],
    'between the ribs': [beside(ribs[1], ribs[2], -1), beside(ribs[1], ribs[2], 1)],
    'through the back of the ship': [aboard(SHIP.stern[0] - 16, 0), aboard(SHIP.stern[0], 0), aboard(SHIP.stern[1], 0), aboard(0, 0)],
    'through the front of the ship': [aboard(-4, -6), aboard(SHIP.bow[0], -4), aboard(16, 0), aboard(20, 8), aboard(23, 22)],
    'through the hole on the other side': [aboard(-4, 6), aboard(SHIP.bow[0], 5), aboard(22, 0), aboard(28, -7), aboard(32, -22)],
  }, 9, 20)).toEqual([]);
});

test('a match on the dunes ends, somebody is caught in every round, and nearly nobody gets stuck', () => {
  const race = new Race(trackOf('dunes'), [], 6, undefined, undefined, undefined, 'infected');
  const game = race.infected!;
  const caught: number[] = [];
  let turned = 0;
  while (!game.over && race.time < 400) {
    race.step();
    for (const e of race.events) {
      if (e.type === 'round' && e.what === 'begins') caught.push(0);
      if (e.type === 'caught') caught[caught.length - 1]++;
      if (e.type === 'reset') turned++;
    }
    race.events = [];
  }
  race.dispose();
  expect(game.over).toBe(true);
  expect(caught).toHaveLength(OUTBREAK.rounds);
  expect(Math.min(...caught)).toBeGreaterThan(0);
  expect(turned - OUTBREAK.size * OUTBREAK.rounds).toBeLessThan(15);
});
