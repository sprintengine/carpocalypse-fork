import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { RACES } from '../src/music';
import { readNews, writeNews } from '../src/net/wire';
import { mapsFor, trackOf } from '../src/sim/maps';
import { runaway } from '../src/sim/maps/runaway';
import { byRails, crossings, onRails, RAIL_Y } from '../src/sim/maps/runawayroute';
import { guards, MINE, mineEnds, railBridges, ROOM } from '../src/sim/maps/runawayworks';
import { MIRE } from '../src/sim/mire';
import { placesOf } from '../src/sim/pickups';
import { buildProps, shapeOf } from '../src/sim/props';
import { initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { DERAIL, NOTICE, railClear, Timetable, TRAIN, type Car } from '../src/sim/railway';
import { roofed } from '../src/sim/roofs';
import type { Route, Track } from '../src/sim/track';
import { v3, type V3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';
import { on, pointAt, run } from './alone';
import { hold, holes, KINDS, pour, start } from './leap';
import { mistakes } from './maps/check';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 240_000, hookTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('runaway');
});
const { route, put, alone } = on(trackOf('runaway'));
const net = runaway.net!;
const { east, west } = crossings();
const { hypot } = Math;
/** When the front of the train is at a place on the rails for the first time after `from` seconds. */
const comes = ({ railway }: Race, u: number, from = 60): number => from + railway!.times.until(from, u);
/** Where somebody is, seen from a car: how far before its middle, and how far to its right. */
const by = (c: Car, { x, z }: V3): [along: number, side: number] => [(x - c.x) * c.tx + (z - c.z) * c.tz, (z - c.z) * c.tx - (x - c.x) * c.tz];
/** Whether somebody is inside a car. Their middle would have to be. */
const inside = (race: Race, { x, y, z }: V3): boolean => race.railway!.cars.some((c) => {
  const [a, s] = by(c, { x, y, z });
  return Math.abs(a) < TRAIN.long / 2 && Math.abs(s) < TRAIN.wide / 2 && y > c.y && y < c.y + TRAIN.high;
});
/** The last lap has begun, and the train jumped the rails so many seconds ago. */
function crashed(race: Race, age: number): void {
  const { calamity, railway } = race;
  calamity!.since = 100;
  race.time = railway!.jumps! + age;
}
/** Puts somebody beside the rails, on the ground, and lets them go in a direction. `turn` is 0 along the rails and a quarter of a circle towards their right. */
function beside(race: Race, r: Racer, u: number, off: number, turn: number, speed: number, up = 0): void {
  const p = onRails(u);
  const [x, z] = [p.x - p.tz * off, p.z + p.tx * off];
  r.vehicle.place(v3(x, track.heightAt(x, z) + 0.9 + up, z), Math.atan2(p.tx, p.tz) - turn, speed);
  Object.assign(r, { far: -Infinity, farAt: race.time });
}
const types = (all: RaceEvent[]): string[] => all.map((e) => e.type);

describe('the roads', () => {
  test('have no mistakes, and are the ones of the design', () => {
    expect(mistakes(track)).toEqual([]);
    expect(net.finish).toBe(2267.5);
    expect(net.ways).toHaveLength(16);
    expect(Object.keys(net.places).filter((p) => net.ways.filter((w) => w.from === p).length > 1)).toEqual(['leap', 'train', 'gulch', 'bridge', 'cliff', 'top']);
    expect(net.ways.flatMap((w) => holes(w).map((h) => [w.name, h.length]))).toEqual([['main 2', 43], ['main 8', 8], ['main 8', 8], ['flyover', 32], ['mine', 7], ['big drop', 51]].map(([name, long]) => [name, expect.closeTo(long as number, 0)]));
    // Half of its width, how long it is, and its middle point.
    const drawn: [name: string, half: number, long: number, mid: [number, number, number]][] = [
      ['main 1', 6.5, 249, [-165, 164, 24]],
      ['main 2', 6.5, 170, [28.6, 138, 20.5]],
      ['main 3', 6.5, 122, [143.9, 106.9, 25.9]],
      ['main 4', 6.5, 354, [228.2, 17.8, 24]],
      ['main 5', 6.5, 375, [151.7, -169.6, 33]],
      ['main 6', 6.5, 259, [5.6, 31.8, 7]],
      ['main 7', 6.5, 264, [-77, -141.5, 37.8]],
      ['main 8', 6.5, 304, [-184, -12.2, 24]],
      ['main 9', 6.5, 168, [-296.2, 126.6, 24]],
      ['ford', 4.5, 261, [23, 211.6, 7.5]],
      ['flyover', 5.2, 368, [126.3, -89, 24]],
      ['mine', 4.8, 309, [165.5, -114, 25.2]],
      ['trestle', 4, 204, [5.5, -12, 24]],
      ['rim road', 4, 308, [-71, -210.1, 38.9]],
      ['big drop', 5.2, 309, [-150, 15.4, 35.6]],
      ['start road', 6, 257, [-147.2, 208.2, 24]],
    ];
    for (const [name, half, long, mid] of drawn) {
      const w = net.ways.find((q) => q.name === name)!;
      expect(w.half, name).toBe(half);
      w.points[w.points.length >> 1].forEach((v, i) => expect(Math.abs(v - mid[i]), name).toBeLessThan(1));
      expect(Math.abs(route(name).samples.at(-1)!.d - long), name).toBeLessThan(2);
    }
  });

  test('wind, with hairpins, climb a mesa, and are straight for long only before a big leap', () => {
    /** How far a road turns over the next `reach` metres, in degrees. */
    const turns = (r: Route, reach: number): number[] => r.samples.map((_, i) => {
      let sum = 0;
      for (let k = i; k < Math.min(r.samples.length - 1, i + Math.round(reach / r.step)); k++) { const [a, b] = [r.samples[k], r.samples[k + 1]]; sum += Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz); }
      return (Math.abs(sum) * 180) / Math.PI;
    });
    const main = track.routes.filter((r) => r.name.startsWith('main'));
    const all = main.reduce((sum, r) => sum + r.samples.slice(1).reduce((n, p, i) => n + Math.acos(Math.min(1, p.tx * r.samples[i].tx + p.tz * r.samples[i].tz)), 0), 0);
    expect((all * 180) / Math.PI / (track.length / 100)).toBeGreaterThan(65);
    // Round the river, twice up the cliff, on the way to the train, and in the west.
    expect(main.filter((r) => Math.max(...turns(r, 100)) > 130).length).toBeGreaterThanOrEqual(5);
    for (const r of track.routes.filter((q) => !q.start && !holes(net.ways.find((w) => w.name === q.name)!).some((h) => h.length > 20))) {
      const near = turns(r, 20);
      let [from, longest] = [0, 0];
      r.samples.forEach((p, i) => { if (near[i] > 3) from = p.d; longest = Math.max(longest, p.d - from); });
      expect(longest, r.name).toBeLessThan(145);
    }
    const high = main.flatMap((r) => r.samples.map((p) => p.y));
    expect(Math.max(...high) - Math.min(...high)).toBeGreaterThan(44);
  });

  test('have a wide way beside every narrow one, and run beside the train for more than 130 metres', () => {
    for (const w of net.ways.filter((q) => !q.name.startsWith('main') && !q.start)) {
      const wide = net.ways.find((q) => q.name.startsWith('main') && q.from === w.from)!;
      expect([wide.to, wide.half], w.name).toEqual([w.to, 6.5]);
      expect(w.half, w.name).toBeLessThan(5.5);
    }
    const near = route('main 4').samples.filter((p) => p.s < east.d && Math.abs(byRails(p.x, p.z)[1]) < 22);
    expect(near.at(-1)!.d - near[0].d).toBeGreaterThan(130);
  });

  test('can be picked for a race and for Hardcore, and have music', () => {
    for (const mode of ['race', 'hardcore'] as const) expect(mapsFor(mode)).toContain('runaway');
    expect(RACES.runaway.length).toBeGreaterThan(1);
  });

  test('pass over the train and below it with room to spare', () => {
    for (const name of ['flyover', 'big drop']) {
      const over = route(name).samples.filter((p) => Math.abs(byRails(p.x, p.z)[1]) < p.half + TRAIN.wide && p.y > RAIL_Y + 2);
      expect(over.length, name).toBeGreaterThan(2);
      for (const p of over) if (p.solid) expect(p.y - 0.9 - RAIL_Y - TRAIN.high, `${name} at ${p.d.toFixed()}`).toBeGreaterThan(0.3);
    }
    const under = route('main 6').samples.filter((p) => Math.abs(byRails(p.x, p.z)[1]) < 4);
    expect(under.length).toBeGreaterThan(4);
    for (const p of under) expect(RAIL_Y - p.y).toBeGreaterThan(6);
    // No leg of a bridge stands where the train runs.
    for (const d of track.decks) for (const p of d.piers) expect(Math.abs(byRails(p.x, p.z)[1])).toBeGreaterThan(TRAIN.wide / 2 + 2);
  });

  test('take whoever leaps with a boost back to the ground on the road, in every vehicle', () => {
    for (const { name, gap } of net.ways.flatMap((w) => holes(w).filter((h) => h.length > 20).map((h) => ({ name: w.name, gap: h })))) for (const kind of KINDS) {
      const race = new Race(track, [kind], 3, 1, 1);
      const ro = route(name);
      const land = gap.d + gap.length;
      const me = start(race, ro, 0, 22);
      let [down, back] = [false, false];
      while (race.time < 25 && !down && !back) {
        const d = hold(me, ro, (at) => at > gap.d - 70 && at < land);
        if (d > gap.d - 50 && d < gap.d) Object.assign(me, { fuel: 1 }).controls.boost = true;
        race.step();
        back = race.events.some((e) => e.type === 'reset' || e.type === 'thrown');
        race.events = [];
        const { pos, grounded } = me.vehicle;
        if (!grounded || d < gap.d + 5) continue;
        // On the rim they may come down on the main road, which is right beside theirs.
        const near = track.routes.flatMap((r) => r.samples).reduce((a, q) => (q.solid && hypot(q.x - pos.x, (q.y - pos.y) * 3, q.z - pos.z) < hypot(a.x - pos.x, (a.y - pos.y) * 3, a.z - pos.z) ? q : a));
        expect(d, `${kind} on the ${name}`).toBeGreaterThan(land);
        expect(hypot(near.x - pos.x, near.z - pos.z) - near.half, `${kind} on the ${name}`).toBeLessThan(0.5);
        expect(Math.abs(near.y - pos.y), `${kind} on the ${name}`).toBeLessThan(3);
        down = true;
      }
      expect([down, back], `${kind} on the ${name}`).toEqual([true, false]);
      race.dispose();
    }
  });

  test.each([false, true])('let every vehicle through, round all hairpins and over the narrow ways, when somebody lifts their foot for bends (rain: %s)', (wet) => {
    for (const kind of KINDS) for (const ro of track.routes) {
      const race = new Race(track, [kind], 3, 9, 1);
      // Long before the train comes.
      race.time = comes(race, ro.s0 < east.d ? east.u : west.u) + 12;
      if (wet) pour(race);
      // The run-up to the gorge is short. Everybody comes to it from a fast road.
      const me = start(race, ro, 0, ro.name === 'main 2' ? 20 : 14);
      const long = ro.samples.at(-1)!.d;
      const lips = holes(net.ways.find((w) => w.name === ro.name)!).filter((h) => h.length > 20);
      let d = 0;
      const all: RaceEvent[] = [];
      for (let t = 0; t < 60 && d < long - 6; t += 1 / 60) {
        d = hold(me, ro, (at) => lips.some((h) => at > h.d - 70 && at < h.d));
        all.push(...run(race, 1 / 60));
      }
      expect(d, `${kind} on ${ro.name}`).toBeGreaterThan(long - 6);
      expect(types(all).filter((t) => t === 'thrown' || t === 'reset'), `${kind} on ${ro.name}`).toEqual([]);
      race.dispose();
    }
  });

  test('cost whoever falls off a few seconds, and strand nobody', () => {
    for (const [name, d, side] of [['ford', 60, -1], ['trestle', 100, -1], ['rim road', 200, 1], ['main 7', 130, -1], ['main 2', 45, 1], ['big drop', 110, 1], ['main 6', 60, 1]] as const) for (const kind of ['jeep', 'tanker', 'bike'] as const) {
      const p = pointAt(route(name), route(name).samples.find((q) => q.d >= d)!.s);
      const race = new Race(track, [kind], 3, 3, 1);
      race.time = comes(race, west.u) + 12;
      const me = put(race, 0, name, p.s, side * (p.half + 2), 0);
      me.bot = false;
      const was = me.progress;
      let [back, gain] = [0, 0];
      run(race, 9, () => {
        me.controls.throttle = 1;
        const { vehicle: { pos, grounded } } = me;
        const near = track.routes.flatMap((r) => r.samples).some((q) => q.solid && Math.hypot(q.x - pos.x, q.z - pos.z) < q.half && Math.abs(q.y - pos.y) < 2);
        if (!back && grounded && near && !me.wait) [back, gain] = [race.time, me.progress - was];
      });
      const took = back - comes(race, west.u) - 12;
      expect(back, `${kind} beside ${name}`).toBeGreaterThan(0);
      expect(took, `${kind} beside ${name}`).toBeLessThan(7);
      // They would have been faster on the road.
      expect(gain, `${kind} beside ${name}`).toBeLessThan(took * 24);
      race.dispose();
    }
  });

  test('never put anybody back again and again who falls short of a leap', () => {
    for (const { name } of net.ways.filter((w) => holes(w).length)) for (const kind of ['tanker', 'bike'] as const) for (const { d, length } of holes(net.ways.find((w) => w.name === name)!)) {
      // Right before the hole, and in it, where a wreck stops counting.
      for (const from of [-3, 6, 7]) {
        const race = new Race(track, [kind], 3, 9, 1);
        race.time = comes(race, west.u) + 12;
        const me = start(race, route(name), d + from, 6);
        if (from > 0) race.reset(me);
        // Whoever is put back before it takes another run at it.
        const all = run(race, 25, () => hold(me, me.route, (at) => me.route.name === name && at < d + length));
        expect(types(all).filter((t) => t === 'reset').length, `${kind} on ${name} at ${d.toFixed()}`).toBeLessThan(3);
        expect(me.progress + track.startS, `${kind} on ${name} at ${d.toFixed()}`).toBeGreaterThan(pointAt(route(name), route(name).samples.find((p) => p.d > d + length)!.s).s);
        race.dispose();
      }
    }
  });

  test('put a wreck in the river back once, so that nobody waits twice', () => {
    for (const [name, d, side] of [['trestle', 100, -1], ['main 6', 130, 1], ['main 6', 130, -1]] as const) for (const kind of ['jeep', 'bike'] as const) {
      const p = route(name).samples.find((q) => q.d >= d)!;
      const race = new Race(track, [kind], 3, 3, 1);
      race.time = comes(race, west.u) + 12;
      const me = put(race, 0, name, p.s, side * (p.half + 6));
      me.bot = false;
      run(race, 0.4);
      race.throwRider(me);
      const all = run(race, 9);
      expect(types(all).filter((t) => t === 'reset'), `${kind} beside ${name}, ${side}`).toHaveLength(1);
      race.dispose();
    }
  });

  test('put nobody back on the brink of a landing', () => {
    for (const d of [150, 153, 155, 156, 158, 160]) for (const kind of KINDS) {
      const race = new Race(track, [kind], 3, 9, 1);
      race.time = comes(race, west.u) + 12;
      const me = start(race, route('big drop'), d, 0);
      race.reset(me);
      const all = run(race, 6, () => hold(me, me.route, () => false));
      expect(types(all).filter((t) => t === 'reset' || t === 'thrown'), `${kind} at ${d}`).toHaveLength(1);
      expect(pointAt(route('big drop'), me.s).d, `${kind} at ${d}`).toBeGreaterThan(d + 15);
      race.dispose();
    }
  });

  test('gain nobody anything who cuts across the country, wherever that looks tempting', () => {
    // From where to where, in metres along the two roads. All of them are much shorter than the road.
    const cuts = [
      ['main 3', 30, 'main 4', 90], ['main 3', 60, 'main 4', 90], ['main 3', 80, 'main 4', 50], ['main 2', 139, 'main 3', 70], ['ford', 251, 'main 3', 90],
      ['main 4', 240, 'mine', 50], ['main 4', 290, 'mine', 50], ['flyover', 330, 'mine', 40], ['main 5', 20, 'main 5', 110], ['trestle', 120, 'main 7', 5],
      ['flyover', 180, 'main 6', 40], ['main 6', 40, 'main 6', 220], ['main 7', 60, 'main 7', 200], ['main 8', 20, 'main 9', 40], ['main 8', 260, 'main 1', 20], ['main 9', 10, 'main 1', 150],
    ] as const;
    for (const [a, from, b, to] of cuts) for (const kind of ['buggy', 'bike'] as const) {
      const [p, q] = [route(a).samples.find((o) => o.d >= from)!, route(b).samples.find((o) => o.d >= to)!];
      const race = new Race(track, [kind], 3, 9, 1);
      race.time = 30;
      const me = put(race, 0, a, p.s);
      me.bot = false;
      me.vehicle.place(v3(p.x, p.y + 0.9, p.z), Math.atan2(q.x - p.x, q.z - p.z), 26);
      const long = ((q.s - p.s) % track.length + track.length) % track.length;
      const was = me.progress;
      let there = false;
      // The road takes a good driver this long, at 24 metres a second.
      run(race, long / 24 - 0.7, () => {
        const { vehicle: { pos, fwd } } = me;
        const [x, z] = [q.x - pos.x, q.z - pos.z];
        const l = hypot(x, z) || 1;
        Object.assign(me.controls, { throttle: 1, steer: Math.max(-1, Math.min(1, ((fwd.x * z - fwd.z * x) / l) * 3)) });
        there ||= l < 9 && Math.abs(pos.y - q.y) < 3.5 && me.progress - was > long - 14;
      });
      expect(there, `${kind} from ${a} to ${b}`).toBe(false);
      race.dispose();
    }
  });
});

describe('the scenery', () => {
  test('stands on no road and not on the rails', () => {
    const roads = track.routes.flatMap((r) => r.samples);
    const all = buildProps(track);
    for (const kind of ['rock', 'cactus', 'bush']) expect(all.filter((p) => p.kind === kind).length, kind).toBeGreaterThan(100);
    // The signals stand next to the road and break. Nobody can drive on the road and touch one.
    const breaks = all.filter((p) => shapeOf(track, p.kind).solid === 'breaks');
    expect(breaks.map((p) => p.kind)).toEqual(Array(8).fill('signal'));
    for (const p of breaks) for (const q of roads) if (Math.abs(q.x - p.x) < 20) expect(hypot(q.x - p.x, q.z - p.z) - q.half).toBeGreaterThan(1.5);
    for (const p of all) if (p.kind !== 'bush' && !breaks.includes(p)) {
      for (const q of roads) if (Math.abs(q.x - p.x) < 20) expect(hypot(q.x - p.x, q.z - p.z) - q.half).toBeGreaterThan(ROOM);
      expect(Math.abs(byRails(p.x, p.z)[1])).toBeGreaterThan(ROOM);
    }
  });

  test('has no boards where the train runs or where its cars slide', () => {
    const times = new Timetable(3);
    const jumps = times.jumps(200);
    const sliding = Array.from({ length: 150 }, (_, i) => times.cars(jumps + i / 10, jumps).filter((c) => c.off)).flat();
    for (const line of guards()) line.slice(1).forEach((b, i) => {
      for (const k of [0, 0.5, 1]) {
        const at = v3(line[i].x + (b.x - line[i].x) * k, 0, line[i].z + (b.z - line[i].z) * k);
        const [u, side] = byRails(at.x, at.z);
        // The main road below the high bridge has walls too, and the rails go over them.
        if (Math.abs(b.y - RAIL_Y) < 4) expect(Math.abs(side), `rails at ${u.toFixed()}`).toBeGreaterThan(TRAIN.wide / 2 + 2);
        for (const c of sliding) { const [far, off] = by(c, at); expect(Math.max(Math.abs(far) - TRAIN.long / 2, Math.abs(off) - TRAIN.wide / 2)).toBeGreaterThan(1); }
      }
    });
  });

  test('and everything else that is solid leaves the roads free', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    for (const r of track.routes) for (const p of r.samples) for (const lane of p.solid ? [-0.95, -0.5, 0, 0.5, 0.95] : []) {
      const [x, z] = [p.x - p.tz * p.half * lane, p.z + p.tx * p.half * lane];
      const down = race.world.castRay(new RAPIER.Ray(v3(x, p.y + 4, z), v3(0, -1, 0)), 9, true);
      const top = p.y + 4 - (down?.timeOfImpact ?? 9);
      const under = Math.max(p.y, p.deck ? p.y : track.heightAt(x, z), track.deckAt(x, top + 0.1, z) ?? p.y);
      expect(top - under, `above ${r.name} at ${p.d.toFixed()}`).toBeLessThan(0.5);
    }
    race.dispose();
  });

  test('carries the rails over the dips, and keeps everybody in the mine', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    const drop = (x: number, z: number, y: number): number => y - race.world.castRay(new RAPIER.Ray(v3(x, y, z), v3(0, -1, 0)), 30, true)!.timeOfImpact;
    for (const b of railBridges()) for (let u = b.from - 3; u < b.to + 3; u++) { const { x, z } = onRails(u); expect(Math.abs(drop(x, z, RAIL_Y + 3) - RAIL_Y), `${b.name} at ${u.toFixed()}`).toBeLessThan(0.6); }
    const [from, to] = mineEnds();
    for (const p of route(MINE.road).samples) if (p.d > from + 1 && p.d < to - 1) for (const side of [-1, 1]) {
      const off = (side * (MINE.half + MINE.out)) / 2;
      expect(drop(p.x - p.tz * off, p.z + p.tx * off, p.y + 12) - p.y, `the wall at ${p.d.toFixed()}`).toBeGreaterThan(MINE.high - 1);
    }
    race.dispose();
  });

  test('keeps rockslides out of the mine and off the bridges, and nothing to pick up lies where the train comes', () => {
    for (const [name, d] of [['mine', 45], ['mine', 140], ['mine', 225], ['ford', 100], ['trestle', 100], ['main 6', 130]] as const) {
      const p = route(name).samples.find((q) => q.d >= d)!;
      expect(roofed(runaway, p.x, p.z), name).toBe(true);
    }
    for (const s of [250, 500, 1000, 1700, 2150]) {
      const p = pointAt(track.routes.find((r) => r.name.startsWith('main') && s >= r.s0 && s < r.s1)!, s);
      expect(roofed(runaway, p.x, p.z), `${s}`).toBe(false);
    }
    const lie = new Timetable(3).cars(500, 400).filter((c) => c.off);
    expect(placesOf(track).length).toBeGreaterThan(7);
    for (const q of placesOf(track)) {
      expect(railClear(q.x, q.z)).toBe(true);
      expect(Math.abs(byRails(q.x, q.z)[1])).toBeGreaterThan(TRAIN.wide / 2 + 3);
      for (const c of lie) expect(hypot(c.x - q.x, c.z - q.z)).toBeGreaterThan(8);
    }
  });
});

describe('the timetable', () => {
  test('follows from the seed, gets faster up to a limit, and shuts a crossing for about a sixth of the time', () => {
    const [a, b, c] = [new Timetable(4), new Timetable(4), new Timetable(5)];
    expect(a.cars(77, null)).toEqual(b.cars(77, null));
    expect(a.front(77)).not.toBeCloseTo(c.front(77), 0);
    expect(a.pace(200)).toBeGreaterThan(a.pace(100));
    // Also when a race lasts longer than any before it.
    expect(a.pace(3000)).toBe(TRAIN.top);
    for (const { u } of [east, west]) {
      const shut = Array.from({ length: 6000 }, (_, i) => a.over(i / 10, u)).filter(Boolean).length / 6000;
      expect(shut).toBeGreaterThan(0.12);
      expect(shut).toBeLessThan(0.24);
    }
  });

  test('knows when the train comes next, at any time', () => {
    const times = new Timetable(9);
    for (let t = -3; t < 1500; t += 13.7) for (const { u } of [east, west]) {
      const at = t + times.until(t, u);
      expect(at).toBeGreaterThanOrEqual(t);
      expect(at - t).toBeLessThan(TRAIN.loop / TRAIN.pace);
      expect(Math.abs(((times.front(at) - u + TRAIN.loop * 1.5) % TRAIN.loop) - TRAIN.loop / 2), `${t}`).toBeLessThan(0.01);
    }
  });

  test('lets the train run on smoothly when it jumps the rails, until every car lies still', () => {
    for (const since of [70, 151.3, 900]) {
      const times = new Timetable(since);
      const jumps = times.jumps(since);
      expect(jumps - since).toBeGreaterThan(NOTICE - 0.01);
      let old = times.cars(jumps - 0.05, jumps);
      for (let t = jumps; t < jumps + 14; t += 0.05) {
        const now = times.cars(t, jumps);
        for (const c of now) {
          const was = old.find((o) => o.k === c.k);
          if (was) expect(hypot(c.x - was.x, c.z - was.z) / 0.05, `car ${c.k} after ${(t - jumps).toFixed(2)} s`).toBeLessThan(times.pace(jumps) * 1.35);
        }
        old = now;
      }
      expect(old.every((c) => hypot(c.vx, c.vz) < 0.01)).toBe(true);
      expect(old.filter((c) => c.off)).toHaveLength(DERAIL.cars);
      // The others leave the road free, and no car comes near any other road.
      const main = route('main 4').samples;
      for (const c of old) {
        // From the walls of the car to the edge of the road. The rails run right beside the road for a while.
        const gap = Math.min(...main.map((p) => { const [a, b] = by(c, v3(p.x, 0, p.z)); return hypot(Math.max(0, Math.abs(a) - TRAIN.long / 2), Math.max(0, Math.abs(b) - TRAIN.wide / 2)) - p.half; }));
        if (c.off) expect(gap).toBeLessThan(0);
        else expect(gap).toBeGreaterThan(2.5);
      }
      for (const r of track.routes) if (r.name !== 'main 4') for (const p of r.samples) for (const c of old) if (c.off) expect(hypot(p.x - c.x, p.z - c.z) - p.half, `${r.name} at ${p.d.toFixed()}`).toBeGreaterThan(2);
    }
  });

  test.each([1, 2, 3, 6])('makes the train jump after the last lap of %i has begun, and everybody hears of it', (laps) => {
    const race = new Race(track, ['jeep'], 7, laps, 2);
    const [me] = race.racers;
    race.time = laps > 5 ? 700 : 60 * laps;
    me.progress = (laps - 1) * track.length - 30;
    me.wait = 99;
    race.step();
    expect([race.calamity!.since, race.railway!.jumps]).toEqual([null, null]);
    expect(race.calamity!.looms(me)).toBe(false);
    expect(race.calamity!.plan.kind).toBe('train');
    me.progress += 40;
    race.step();
    const { since } = race.calamity!;
    expect(since).toBeCloseTo(race.time, 1);
    expect(race.railway!.jumps! - since!).toBeGreaterThan(NOTICE - 0.01);
    // Nobody has to wait with a disaster of their own until the train is nearly there.
    const [now, jumps] = [race.time, race.railway!.jumps!];
    expect([jumps - 13, jumps - 11, jumps + 5].map((time) => { race.time = time; return race.calamity!.looms(me); })).toEqual([false, true, true]);
    race.time = now;
    // Whoever comes later hears the same number, and works out the same crash.
    const late = new Race(track, ['jeep'], 7, laps, 2);
    late.judge = false;
    late.calamity!.since = readNews(writeNews(race).buffer as ArrayBuffer).calamity;
    expect(late.railway!.jumps).toBe(race.railway!.jumps);
    race.time = late.time = race.railway!.jumps! + 20;
    race.step();
    late.step();
    expect(late.railway!.cars).toEqual(race.railway!.cars);
    expect(race.railway!.cars.some((c) => c.off)).toBe(true);
    expect([race.railway!.rings(0), race.railway!.rings(1)]).toEqual([true, false]);
    race.dispose();
    late.dispose();
  });
});

describe('the train', () => {
  /** Somebody stands or drives beside the rails between the two crossings when a part of the train is there. `behind` is how far behind its front that is. */
  const meet = (kind: VehicleKind, behind: number, off: number, turn: number, speed: number, seconds: number, up = 0, each: (race: Race, me: Racer) => void = () => {}): { all: RaceEvent[]; me: Racer; race: Race } => {
    const { race, me } = alone(kind, 'main 4', 620, 60);
    const u = 580;
    race.time = comes(race, u) + behind / 22;
    beside(race, me, u, off, turn, speed, up);
    // It carries them far away from the road, and nobody should put them back meanwhile.
    const all = run(race, seconds, () => { me.trouble = 0; me.ragdoll || each(race, me); });
    return { all, me, race };
  };

  test('wrecks whoever is in front of it, and whoever drives into its side fast', () => {
    for (const kind of KINDS) {
      const front = meet(kind, -12, 0, 0, 0, 1);
      expect(front.all.filter((e) => e.type === 'train'), kind).toEqual([expect.objectContaining({ id: 0, crash: false })]);
      expect(front.me.ragdoll, kind).not.toBeNull();
      const side = meet(kind, 60, 12, -Math.PI / 2, 26, 1);
      expect(types(side.all).filter((t) => t === 'train'), kind).toHaveLength(1);
      front.race.dispose();
      side.race.dispose();
    }
  });

  test('pushes away whoever only touches its side, and nobody gets through between two cars', () => {
    for (const kind of KINDS) for (const behind of [40, 46.5]) {
      const { all, me, race } = meet(kind, behind, 5.5, -Math.PI / 2, 7, 1.5, 0, (r, { vehicle }) => expect(inside(r, vehicle.pos), kind).toBe(false));
      expect(types(all).filter((t) => t === 'train' || t === 'thrown'), kind).toEqual([]);
      expect(types(all).filter((t) => t === 'brush').length, kind).toBeGreaterThan(0);
      expect(byRails(me.vehicle.pos.x, me.vehicle.pos.z)[1], kind).toBeGreaterThan(TRAIN.wide / 2);
      race.dispose();
    }
  });

  test('carries nobody on its roof', () => {
    for (const kind of KINDS) {
      let above = 0;
      let [from, far] = [0, 0];
      const { me, race } = meet(kind, 60, 0.2, 0, 0, 2.5, TRAIN.high + 1, (_, { vehicle: { pos } }) => {
        const [u, side] = byRails(pos.x, pos.z);
        if (Math.abs(side) < TRAIN.wide / 2 && pos.y > RAIL_Y + TRAIN.high) above += 1 / 60;
        from ||= u;
        far = u - from;
      });
      expect(above, kind).toBeLessThan(1);
      // They stood still, and the train goes at more than twenty metres a second.
      expect(far, kind).toBeLessThan(20);
      expect(Math.abs(byRails(me.vehicle.pos.x, me.vehicle.pos.z)[1]), kind).toBeGreaterThan(TRAIN.wide / 2);
      race.dispose();
    }
  });

  test('leaves alone whoever leaps over it or drives below its bridge, and tells whoever leapt', () => {
    for (const [name, up] of [['flyover', true], ['big drop', true], ['main 6', false]] as const) for (const kind of ['truck', 'bike'] as const) {
      const ro = route(name);
      const over = ro.samples.filter((p) => Math.abs(p.y - RAIL_Y) > 2 || !p.solid).reduce((a, p) => (Math.abs(byRails(p.x, p.z)[1]) < Math.abs(byRails(a.x, a.z)[1]) ? p : a));
      const lip = up ? ro.samples.find((p) => !p.solid)!.d : over.d;
      const race = new Race(track, [kind], 3, 9, 1);
      race.time = comes(race, byRails(over.x, over.z)[0]) + 0.5;
      const me = start(race, ro, Math.max(0, lip - 45), up ? 33 : 18);
      const all = run(race, 4, () => hold(me, ro, () => up));
      expect(types(all).filter((t) => ['train', 'brush', 'thrown', 'reset'].includes(t)), `${kind} on the ${name}`).toEqual([]);
      expect(types(all).filter((t) => t === 'hop'), `${kind} on the ${name}`).toHaveLength(up ? 1 : 0);
      race.dispose();
    }
  });

  test('is decided by the computer that drives a vehicle, and lets those be who have to wait or are out', () => {
    for (const how of [{ remote: true }, { wait: 5 }, { burn: 0.1 }, { outAt: 1, gone: true }]) {
      const { race, me } = alone('jeep', 'main 4', 620, 60);
      race.time = comes(race, 580) - 0.6;
      beside(race, me, 580, 0, 0, 0);
      Object.assign(me, how);
      expect(types(run(race, 1)).filter((t) => t === 'train' || t === 'brush'), JSON.stringify(how)).toEqual([]);
      race.dispose();
    }
  });

  test('gets along with wrecks, bombs and whoever has finished', () => {
    const { race, me } = alone('truck', 'main 4', 620, 60);
    race.time = comes(race, 580) - 0.5;
    beside(race, me, 580, 0, 0, 12);
    me.fuel = 1;
    me.controls.bomb = true;
    race.step();
    race.throwRider(me);
    expect(types(run(race, 3))).not.toContain('train');
    expect(Number.isFinite(me.vehicle.pos.x)).toBe(true);
    race.dispose();
    const done = alone('jeep', 'main 4', 620, 60);
    done.race.time = comes(done.race, 580) - 0.5;
    beside(done.race, done.me, 580, 0, 0, 0);
    done.me.finishedAt = 1;
    expect(types(run(done.race, 1))).not.toContain('train');
    done.race.dispose();
  });
});

describe('the crash', () => {
  test('cars on the road are solid, and wreck only whoever is very fast or in the way while they slide', () => {
    for (const kind of KINDS) for (const speed of [8, 32]) {
      const { race, me } = alone(kind, 'main 4', 700, 60);
      crashed(race, 30);
      race.step();
      const away = 14 + (speed * 0.3);
      put(race, 0, 'main 4', east.d + DERAIL.far - DERAIL.apart - away, -DERAIL.lane, speed);
      const all = run(race, 1.6, () => { if (!me.ragdoll) expect(inside(race, me.vehicle.pos), kind).toBe(false); });
      expect(all.filter((e) => e.type === 'train').map((e) => e.type === 'train' && e.crash), `${kind} at ${speed}`).toEqual(speed > 20 ? [true] : []);
      race.dispose();
    }
    // Somebody waits behind the crossing when they come.
    const { race } = alone('jeep', 'main 4', east.d + 40, 60, 2);
    crashed(race, 0);
    expect(run(race, 3).filter((e) => e.type === 'train')).toHaveLength(1);
    race.dispose();
  });

  test('a person who is stuck against one of them is put back after about three seconds, and not beside one', () => {
    const { race, me } = alone('jeep', 'main 4', 700, 60);
    crashed(race, 30);
    race.step();
    const c = race.railway!.cars[1];
    const s = pointAt(route('main 4'), east.d + DERAIL.far - DERAIL.apart).s;
    Object.assign(me, { s, progress: s - track.startS });
    me.vehicle.place(v3(c.x - c.tz * 3, track.heightAt(c.x, c.z) + 0.9, c.z + c.tx * 3), Math.atan2(c.tz, -c.tx), 0);
    let after = 0;
    run(race, 6, () => {
      me.controls.throttle = 1;
      if (!me.wait && !after) after = 0;
      if (me.wait && !after) after = race.time;
    });
    const jumps = race.railway!.jumps!;
    expect(after - jumps - 30).toBeGreaterThan(2);
    expect(after - jumps - 30).toBeLessThan(4.5);
    race.dispose();
  });

  test('bots weave between the cars that lie on the road', () => {
    const hits = KINDS.flatMap((kind, i) => [-5, 0, 5].map((lane) => {
      const race = new Race(track, [kind], 3, 3, 1);
      crashed(race, 12);
      const me = put(race, 0, 'main 4', 640, lane, 24);
      me.bot = true;
      me.lane = lane;
      me.branchPick = me.branchPick.map(() => 0);
      const all = run(race, 14);
      expect(me.progress + track.startS, `${kind} ${i} ${lane}`).toBeGreaterThan(east.d + DERAIL.far);
      race.dispose();
      return types(all).filter((t) => t === 'train' || t === 'reset').length;
    }));
    expect(hits.reduce((a, b) => a + b, 0)).toBeLessThan(2);
  });
});

test('nobody comes back on the rails, before a crossing that is about to shut, or among cars on the road', () => {
  const race = new Race(track, ['jeep'], 3, 3, 1);
  const [me] = race.racers;
  me.bot = false;
  for (const [name, from, to] of [['main 4', 730, 900], ['main 8', 1890, 2010]] as const) for (let s = from; s < to; s += 9) for (const crash of [null, 0.5, 4, 40]) {
    race.time = comes(race, name === 'main 4' ? east.u : west.u, 100) - 5;
    race.calamity!.since = null;
    if (crash !== null) crashed(race, crash);
    put(race, 0, name, s);
    me.wait = 0;
    race.reset(me);
    const { pos } = me.vehicle;
    expect(Math.abs(byRails(pos.x, pos.z)[1]), `${name} at ${s}`).toBeGreaterThan(TRAIN.wide / 2 + 2);
    const { wait } = me;
    // Nothing touches them until they can drive again, and for a moment after that.
    let least = Infinity;
    for (let t = race.time; t < race.time + wait + 2; t += 0.1) for (const c of race.railway!.times.cars(t, race.railway!.jumps)) least = Math.min(least, hypot(c.x - pos.x, c.z - pos.z));
    expect(least, `${name} at ${s}, ${crash}`).toBeGreaterThan(TRAIN.long / 2 + 3);
  }
  race.dispose();
});

test('whoever comes to rest just before a leap, or falls into the hole of one, goes back far enough for a run-up', () => {
  for (const [name, off] of [['flyover', -4], ['big drop', -6], ['big drop', 1]] as const) {
    const race = new Race(track, ['truck'], 3, 3, 1);
    const lip = route(name).samples.find((p) => !p.solid)!;
    const me = put(race, 0, name, lip.s + off);
    me.bot = false;
    race.time = 30;
    race.reset(me);
    expect(hypot(me.vehicle.pos.x - lip.x, me.vehicle.pos.z - lip.z), `${name} ${off}`).toBeGreaterThan(50);
    race.dispose();
  }
});

test('a bot that got behind the wall of the mine comes back to the road', () => {
  const { race, me } = alone('bike', 'mine', 1075, 30, MINE.out + 1);
  me.bot = true;
  let least = Infinity;
  run(race, 12, () => (least = Math.min(least, me.offTrack)));
  expect(least).toBeLessThan(0);
  expect(me.s).toBeGreaterThan(1090);
  race.dispose();
});

describe('bots', () => {
  test('take the bridge or the dip when the train would be in their way, except for the reckless ones', () => {
    let [main, other, reckless] = [0, 0, 0];
    for (const late of [2, 4, 6]) {
      const race = new Race(track, [], late);
      race.time = comes(race, east.u, 60) - 8 + late;
      const place = Object.keys(net.places).indexOf('train');
      for (const r of race.racers) {
        put(race, r.id, 'main 3', net.places.train - 40, 0, 26);
        r.vehicle.speed = 26;
        r.branchPick[place] = 0;
      }
      race.step();
      for (const r of race.racers) {
        if ((r.id * 7) % 5 === 0) reckless += Number(r.branchPick[place] === 0);
        else if (r.branchPick[place] === 0) main++;
        else other++;
      }
      race.dispose();
    }
    expect(main).toBe(0);
    expect(other).toBe(48);
    expect(reckless).toBe(12);
  });

  test('who are on the main road get to a shut crossing just when it opens', () => {
    let hits = 0;
    for (const kind of KINDS) for (const at of [0, 3, 6]) {
      const race = new Race(track, [kind, kind], 3, 3, 2);
      race.time = comes(race, east.u, 60) - 4 + at;
      // Number 0 is reckless in the first lap.
      put(race, 0, 'main 2', 300).wait = 99;
      const me = put(race, 1, 'main 4', east.d - 105, 0, 28);
      me.bot = true;
      me.branchPick = me.branchPick.map(() => 0);
      // A heavy car needs a moment longer to get going again.
      const all = run(race, 17).filter((e) => 'id' in e && e.id === 1);
      hits += types(all).filter((t) => t === 'train').length;
      expect(me.progress + track.startS, `${kind} ${at}`).toBeGreaterThan(east.d + 20);
      race.dispose();
    }
    expect(hits).toBeLessThan(2);
  });
});

test('coal slows down light vehicles on the main road, and heavy ones plough through it', () => {
  const [[from]] = runaway.rail!.coal;
  const speed = (kind: VehicleKind, s: number): [speed: number, coal: number] => {
    const { race, me } = alone(kind, 'main 5', s, 30, 0, 32);
    const all = run(race, 1, () => (me.controls.throttle = 1));
    race.dispose();
    return [me.vehicle.speed, types(all).filter((t) => t === 'coal').length];
  };
  expect(speed('jeep', from + 2)[1]).toBe(1);
  expect(speed('jeep', from - 60)[1]).toBe(0);
  expect(speed('jeep', from + 2)[0]).toBeLessThan(MIRE.pace + 7);
  expect(speed('truck', from + 2)[0]).toBeGreaterThan(26);
});

test('twenty bots get round, and maps without rails have no train', () => {
  const race = new Race(track, [], 5, 1);
  while (race.time < 200 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    race.events = [];
  }
  expect(race.racers.filter((r) => r.finishedAt === null)).toEqual([]);
  race.dispose();
  const other = new Race(trackOf('canyon'), [], 1);
  expect(other.railway).toBeNull();
  other.dispose();
});
