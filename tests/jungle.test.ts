import { beforeAll, expect, test, vi } from 'vitest';
import { initPhysics, Race, type Racer } from '../src/sim/race';
import { trackOf } from '../src/sim/maps';
import { BACK } from '../src/sim/maps/jungle';
import { buildProps } from '../src/sim/props';
import { type Route, type Track, WATER_Y } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';
import { mistakes } from './maps/check';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('jungle');
});

const road = (name: string): Route => track.routes.find((r) => r.name === name)!;

/** A race with one vehicle in it, which drives like a bot from `d` metres along a road, `lane` metres to the right of its middle. */
function drop(kind: VehicleKind, name: string, d: number, speed: number, lane = 0): { race: Race; r: Racer } {
  const race = new Race(track, [kind], 1, 3, 1);
  while (race.time < 1) race.step();
  const r = race.racers[0];
  const route = road(name);
  const p = route.samples[Math.round(d / route.step)];
  Object.assign(r, { route, s: p.s, progress: p.s - track.startS, far: -Infinity, bot: true });
  r.vehicle.place(v3(p.x - p.tz * lane, p.y + 1, p.z + p.tx * lane), Math.atan2(p.tx, p.tz), speed);
  race.events = [];
  return { race, r };
}

test('Drowned Jungle has no mistakes', () => {
  expect(mistakes(track)).toEqual([]);
});

test('no tree stands on a road, apart from the clusters that people drive around', () => {
  const trees = buildProps(track).filter((p) => p.kind === 'giant' || p.kind === 'clump');
  expect(trees.filter((p) => p.kind === 'clump')).toHaveLength(3);
  expect(trees.filter((p) => p.kind === 'giant' && track.edgeAt(p.x, p.z) < 6)).toEqual([]);
});

test.each(KINDS.flatMap((kind) => [[kind, 15], [kind, 26], [kind, 40]] as const))('a %s that leaps at %i lands in the lake and drives on', (kind, speed) => {
  const { d } = track.net!.ways.find((w) => w.name === 'the leap')!.gap as { d: number };
  const { race, r } = drop(kind, 'the leap', d - 34, speed);
  let air = 0;
  let lake = false;
  for (let i = 0; i < 60 * 9; i++) {
    race.step();
    air = Math.max(air, r.vehicle.airTime);
    lake ||= air > 1 && r.vehicle.grounded > 0 && r.vehicle.pos.y < WATER_Y + 1.5 && r.vehicle.inWater;
    expect(r.ragdoll).toBeNull();
    expect(race.events.map((e) => e.type)).not.toContain('reset');
    race.events = [];
  }
  expect(air).toBeGreaterThan(1);
  expect(lake).toBe(true);
  expect(r.vehicle.lost).toBe(0);
  expect(r.s).toBeGreaterThan(road('the leap').s0 + d + 80);
  race.dispose();
});

test.each([['the giants', 0, 5], ['the giants', 0, -6], ['the giants', 1, 7], ['the giants', 1, -5], ['the leap', 0, 6], ['the leap', 0, -6]] as const)('%s: there is room beside cluster %i at %i metres', (name, i, lane) => {
  const post = track.net!.ways.find((w) => w.name === name)!.posts![i];
  const { race, r } = drop('truck', name, post.d - 45, 18, lane);
  const seen: string[] = [];
  for (let k = 0; k < 60 * 7 && r.s < road(name).s0 + post.d + 14; k++) {
    race.step();
    seen.push(...race.events.map((e) => e.type));
    race.events = [];
  }
  expect(r.s).toBeGreaterThan(road(name).s0 + post.d + 13);
  expect(r.vehicle.speed).toBeGreaterThan(12);
  expect(seen).not.toContain('reset');
  // It passed on the side where it came from.
  const q = track.sampleAt(r.route, r.s);
  expect(Math.sign((r.vehicle.pos.z - q.z) * q.tx - (r.vehicle.pos.x - q.x) * q.tz - post.lane)).toBe(Math.sign(lane));
  race.dispose();
});

test.each(BACK.map((root, i) => [i, root] as const))('root %i behind the great tree stops whoever drives into it, and they start again clear of it', (_, root) => {
  const [a, p, b] = [root[4], root[5], root[6]];
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  const across = { x: (b.z - a.z) / l, z: (a.x - b.x) / l };
  for (const kind of ['jeep', 'bike'] as const) for (const side of [-1, 1]) {
    const { race, r } = drop(kind, 'the leap', 200, 0);
    const [x, z] = [p.x - across.x * side * 4.5, p.z - across.z * side * 4.5];
    r.bot = false;
    r.vehicle.place(v3(x, track.heightAt(x, z) + 0.8, z), Math.atan2(across.x * side, across.z * side), 15);
    let past = -Infinity;
    for (let i = 0; i < 45; i++) {
      race.step();
      const { pos } = r.vehicle;
      past = Math.max(past, ((pos.x - p.x) * across.x + (pos.z - p.z) * across.z) * side);
    }
    expect(past, `${kind} from side ${side}`).toBeLessThan(0);
    race.reset(r);
    race.step();
    const { pos, fwd } = r.vehicle;
    for (let d = 0; d <= 14; d++) for (const q of BACK.flat()) {
      expect(Math.hypot(q.x - pos.x - fwd.x * d, q.z - pos.z - fwd.z * d) - q.r).toBeGreaterThan(2);
    }
    race.dispose();
  }
});

test('twenty bots finish three laps, and the hollow log is worth up to two seconds to them, while the narrow trunk costs them a little', () => {
  const times: Record<string, number[]> = {};
  // Within a single race a pile-up on one of the roads can change its usual time by a second, so this looks at five of them. With three, one bad start on the cliff road was enough.
  for (const seed of [1, 2, 3, 4, 5]) {
    // In carnage they push each other off all the time, which says nothing about the roads.
    const race = new Race(track, [], seed, undefined, undefined, 'easy');
    const at = race.racers.map(() => ({ name: '', since: 0 }));
    let resets = 0;
    while (race.time < 330 && race.racers.some((r) => r.finishedAt === null)) {
      race.step();
      resets += race.events.filter((e) => e.type === 'reset').length;
      race.events = [];
      for (const r of race.racers) {
        const a = at[r.id];
        if (a.name === r.route.name) continue;
        // Whoever swaps roads halfway does not count for either of them.
        if (a.name && r.route.s0 !== road(a.name).s0 && race.time - a.since > 6) (times[a.name] ??= []).push(race.time - a.since);
        Object.assign(a, { name: r.route.name, since: race.time });
      }
    }
    const ends = race.racers.map((r) => r.finishedAt ?? Infinity);
    expect(Math.min(...ends)).toBeGreaterThan(165);
    expect(Math.max(...ends)).toBeLessThan(280);
    expect(resets).toBeLessThan(60);
    race.dispose();
  }
  // The trunk is so narrow that bots take it with care, and only a person who dares more is faster there.
  // It costs them 4.2 seconds, measured in twelve races. Only about seventy drive along it in these five, so the median can be 1.5 seconds off.
  for (const [way, cut, least] of [['cliff road', 'hollow log', -0.5], ['the leap', 'fallen trunk', -6]] as const) {
    const [slow, fast] = [way, cut].map((name) => times[name].sort((a, b) => a - b)[times[name].length >> 1]);
    expect(times[cut].length, cut).toBeGreaterThan(30);
    expect(slow - fast, cut).toBeGreaterThan(least);
    expect(slow - fast, cut).toBeLessThan(2.6);
  }
  // Five whole races take two minutes or more on a slow computer.
}, 300_000);
