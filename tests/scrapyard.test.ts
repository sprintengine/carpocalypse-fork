import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { RACES } from '../src/music';
import { isMap, mapAfter, mapsFor, modeOn, MODES, modesOf, trackOf } from '../src/sim/maps';
import { CHECKPOINTS, clear, CRUSHER, FLOOR, onMain, scrapyard, TANKER_START, ZONE } from '../src/sim/maps/scrapyard';
import { buildProps, shapeOf } from '../src/sim/props';
import { initPhysics, Race } from '../src/sim/race';
import { REAL_GAMES } from '../src/sim/real';
import type { Sample, Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { mistakes } from './maps/check';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  // Only the heist is played here, and it has the cars of before.
  REAL_GAMES.clear();
  track = trackOf('scrapyard');
});
const net = scrapyard.net!;
const apart = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);
const isWall = (kind: string): boolean => kind.startsWith('wall');
const isMain = (name: string): boolean => name.startsWith('main');

describe('the roads', () => {
  test('have no mistakes, and none of them has an arch, whose feet would stand in the main road', () => {
    expect(mistakes(track)).toEqual([]);
    expect(net.ways.every((w) => w.mark === 'none')).toBe(true);
    expect(net.ways.filter((w) => w.gap)).toHaveLength(3);
    expect(net.ways.filter((w) => w.name.startsWith('cut'))).toHaveLength(2);
  });

  test('are as high as the ground under them', () => {
    for (const r of track.routes) {
      for (const p of r.samples) if (p.solid && !p.deck) expect(Math.abs(track.heightAt(p.x, p.z) - p.y), `${r.name} at ${p.d.toFixed()}`).toBeLessThan(1.4);
    }
  });

  test('are 18 metres wide for the tanker, and close in to 11 metres only at the Crusher', () => {
    for (const r of track.routes) if (isMain(r.name)) for (const p of r.samples) {
      if (p.s < CRUSHER.from - 40 || p.s > CRUSHER.to + 40) expect(p.half, `at ${p.s.toFixed()}`).toBeCloseTo(9, 5);
      else expect(p.half).toBeGreaterThan(CRUSHER.half - 0.01);
    }
  });

  test('that are bridges carry vehicles', () => {
    expect(track.decks).toHaveLength(3);
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    for (const d of track.decks) {
      for (const p of d.samples.slice(1, -1)) {
        const hit = race.world.castRay(new RAPIER.Ray(v3(p.x, p.y + 3, p.z), v3(0, -1, 0)), 9, true);
        expect(Math.abs(hit!.timeOfImpact - 3)).toBeLessThan(0.2);
        expect(track.deckAt(p.x, p.y + 1, p.z)).not.toBeNull();
      }
      const mid = d.samples[d.samples.length >> 1];
      expect(mid.y - track.heightAt(mid.x, mid.z)).toBeGreaterThan(6);
    }
    race.dispose();
  });
});

describe('the scrap', () => {
  test('stands on no road, and nothing hangs low over one', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    // Whatever a ray meets first has to be the road. A ray exactly between two tiles meets neither, and nothing stands there either.
    for (const r of track.routes) for (const p of r.samples) {
      if (!p.solid) continue;
      for (const lane of [-0.95, -0.65, -0.35, 0, 0.35, 0.65, 0.95]) {
        const [x, z] = [p.x - p.tz * p.half * lane, p.z + p.tx * p.half * lane];
        const down = race.world.castRay(new RAPIER.Ray(v3(x, p.y + 6, z), v3(0, -1, 0)), 9, true);
        expect(down?.timeOfImpact ?? 9, `above ${r.name} at ${p.d.toFixed()}`).toBeGreaterThan(p.deck ? 5.5 : 5);
      }
    }
    race.dispose();
  });

  test('that is solid leaves room beside the roads, except the walls of the Crusher and what spans the road', () => {
    const spans = ['washer', 'press', 'exit', 'portal', 'shelter'];
    const solid = buildProps(track).filter((p) => !['no', 'breaks'].includes(shapeOf(track, p.kind).solid) && !spans.includes(p.kind) && !isWall(p.kind));
    expect(solid.length).toBeGreaterThan(400);
    for (const p of solid) expect(clear(p.x, p.z), `${p.kind} at ${p.x.toFixed()}, ${p.z.toFixed()}`).toBeGreaterThan(7);
  });
});

describe('the Crusher', () => {
  test('has a wall on both sides from one end to the other, close to the road', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    for (let s = CRUSHER.from + 0.5; s < CRUSHER.to; s += 0.5) for (const side of [-1, 1]) {
      const p = onMain(s);
      const hit = race.world.castRay(new RAPIER.Ray(v3(p.x, FLOOR + 2, p.z), v3(-p.tz * side, 0, p.tx * side)), 20, true);
      expect(hit?.timeOfImpact ?? 99, `at ${s}, side ${side}`).toBeGreaterThan(CRUSHER.half + 0.5);
      expect(hit?.timeOfImpact ?? 99, `at ${s}, side ${side}`).toBeLessThan(CRUSHER.half + 1.5);
    }
    race.dispose();
  });

  test('has no pile in its walls that stands alone, and the walls stay away from all other roads', () => {
    const walls = buildProps(track).filter((p) => isWall(p.kind));
    expect(walls.length).toBeGreaterThan(20);
    for (const p of walls) {
      expect(walls.filter((q) => q !== p && apart(p, q) < 5).length, `${p.kind} at ${p.x.toFixed()}, ${p.z.toFixed()}`).toBeGreaterThan(1);
      for (const r of track.routes) if (!isMain(r.name)) for (const q of r.samples) expect(apart(p, q) - q.half, r.name).toBeGreaterThan(4);
    }
  });

  test('lets a tanker through that comes in fast and drifts to either side', () => {
    for (const from of [1186, 1215, 1235, 1250]) for (const drift of [-6, 6]) {
      const race = new Race(track, ['tanker'], 3, 1, 1);
      const [me] = race.racers;
      // There are no races here, only heists, so it drives like the tanker of a heist.
      Object.defineProperty(me.vehicle, 'racing', { get: () => false, set: () => {} });
      const { bots } = race as unknown as { bots: { drive: (r: typeof me) => void } };
      const p = onMain(from);
      const yaw = Math.atan2(p.tx, p.tz) + (drift * Math.PI) / 180;
      const route = track.routes.find((r) => isMain(r.name) && r.s1 > from)!;
      const drive = bots.drive.bind(bots);
      race.time = 0.01;
      me.bot = false;
      me.vehicle.place(v3(p.x, FLOOR + 1.2, p.z), yaw, 28);
      Object.assign(me, { route, s: from, progress: from - track.startS, far: -Infinity, farAt: race.time });
      let [hit, fastest, still, resets] = [false, 0, 0, 0];
      while (race.time < 9 && me.s < CRUSHER.exit + 8) {
        const { speed } = me.vehicle;
        fastest = Math.max(fastest, speed);
        hit ||= speed < fastest - 1.5;
        me.route = route;
        // Nobody steers until the tanker hits something. Then the driver wakes up.
        if (hit) drive(me);
        else Object.assign(me.controls, { throttle: 1, brake: 0, steer: 0, handbrake: false });
        race.step();
        still = Math.max(still, me.vehicle.speed < 3 ? still + 1 / 60 : 0);
        resets += race.events.filter((e) => e.type === 'reset').length;
        race.events = [];
      }
      expect(me.s, `from ${from}, ${drift} degrees`).toBeGreaterThanOrEqual(CRUSHER.exit + 8);
      expect([resets, still], `from ${from}, ${drift} degrees`).toEqual([0, 0]);
      race.dispose();
    }
  });
});

describe('the drive', () => {
  test('twenty bots get to the end, and they do not all go the same way', () => {
    const race = new Race(track, [], 5);
    const ways: string[] = Array(20).fill('');
    while (race.time < 200 && race.racers.some((r) => r.finishedAt === null)) {
      race.step();
      race.events = [];
      for (const r of race.racers) if (!ways[r.id].endsWith(`${r.route.name},`)) ways[r.id] += `${r.route.name},`;
    }
    const times = race.racers.map((r) => r.finishedAt ?? Infinity);
    expect(Math.min(...times)).toBeGreaterThan(50);
    expect(Math.max(...times)).toBeLessThan(180);
    expect(new Set(ways).size).toBeGreaterThan(10);
    race.dispose();
  });

  test('a heavy tanker gets to the evacuation zone on the main road alone, through the Crusher and past every checkpoint', () => {
    const race = new Race(track, ['tanker'], 3, 1, 1);
    const [me] = race.racers;
    race.time = -0.1;
    // The bot holds the wheel.
    const { bots } = race as unknown as { bots: { drive: (r: typeof me) => void } };
    me.bot = false;
    // Whoever drives it knows the way: it stays on the main road where another road leaves it slowly.
    const mains = track.routes.filter((r) => isMain(r.name));
    me.branchPick = Object.keys(net.places).map((name) => Math.max(0, net.ways.filter((w) => w.from === name).findIndex((w) => isMain(w.name))));
    const passed: number[] = [];
    let [resets, still, narrowest] = [0, 0, Infinity];
    while (race.time < 150 && me.s < ZONE.s) {
      me.route = mains.find((r) => me.s < r.s1) ?? mains[mains.length - 1];
      bots.drive(me);
      race.step();
      resets += race.events.filter((e) => e.type === 'reset').length;
      race.events = [];
      if (race.time > 5) still = Math.max(still, me.vehicle.speed < 3 ? still + 1 / 60 : 0);
      const at = mains.flatMap((r) => r.samples).reduce((a: Sample, p) => (apart(p, me.vehicle.pos) < apart(a, me.vehicle.pos) ? p : a));
      expect(apart(at, me.vehicle.pos), `off the main road at ${me.s.toFixed()}`).toBeLessThan(at.half + 1);
      narrowest = Math.min(narrowest, at.half);
      const next = CHECKPOINTS[passed.length];
      if (next !== undefined && me.s >= next) passed.push(next);
    }
    expect(me.vehicle.pro).toBe(true);
    expect(me.s).toBeGreaterThanOrEqual(ZONE.s);
    expect(race.time).toBeGreaterThan(70);
    expect(race.time).toBeLessThan(110);
    expect(narrowest).toBeCloseTo(CRUSHER.half, 1);
    expect(passed).toEqual(CHECKPOINTS);
    expect([resets, still < 1]).toEqual([0, true]);
    race.dispose();
  });
});

test('the places for the heist lie on the main road in their order, and each short cut leaves out one of them', () => {
  const all = [0, TANKER_START, ...CHECKPOINTS, ZONE.s, net.places.end];
  expect([...all].sort((a, b) => a - b)).toEqual(all);
  expect(net.finish).toBe(ZONE.s);
  for (const cut of net.ways.filter((w) => w.name.startsWith('cut'))) expect(CHECKPOINTS.filter((s) => s > net.places[cut.from] && s < net.places[cut.to])).toHaveLength(1);
  for (const s of all) {
    const p = onMain(s);
    expect(clear(p.x, p.z)).toBeLessThan(-8);
  }
});

test('the map is offered for the heist only, and no other game moves on to it', () => {
  expect(isMap('scrapyard')).toBe(true);
  expect(modesOf('scrapyard')).toEqual(['heist']);
  // Whoever asks for something else there gets the heist.
  expect(modeOn('scrapyard', 'race')).toBe('heist');
  for (const mode of MODES) {
    if (mode === 'heist') expect(mapsFor(mode)).toEqual(['scrapyard']);
    else expect(mapsFor(mode).flatMap((id) => [id, mapAfter(id, mode)])).not.toContain('scrapyard');
  }
  expect(RACES.scrapyard.length).toBeGreaterThan(1);
});
