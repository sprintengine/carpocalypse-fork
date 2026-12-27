import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { RACES } from '../src/music';
import { onWheel, rollAt, WHEEL, wheelTimes } from '../src/sim/bigwheel';
import { FairSign, WORDS } from '../src/fairsign';
import { BITE, biteAt, BUMP, CORN, fairClear, roofed, FLOOR, turnAt, type Fair } from '../src/sim/fair';
import { mapsFor, trackOf } from '../src/sim/maps';
import { carnival } from '../src/sim/maps/carnival';
import { carnivalTents, ROOM } from '../src/sim/maps/carnivaltents';
import { HUB, POND } from '../src/sim/maps/carnivalroute';
import { placesOf } from '../src/sim/pickups';
import { initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import type { Route, Sample, Track } from '../src/sim/track';
import { len, sub, v3, type V3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';
import { hold, KINDS } from './leap';
import { mistakes } from './maps/check';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 240_000, hookTimeout: 60_000 });

let track: Track;
let fair: Fair;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('carnival');
  fair = carnival.fair!;
});
const net = carnival.net!;
const { hypot } = Math;
const route = (name: string): Route => track.routes.find((r) => r.name === name)!;
/** The point of a road that is nearest to a place on the lap. */
const pointAt = (ro: Route, s: number): Sample => ro.samples.reduce((a, p) => (Math.abs(p.s - s) < Math.abs(a.s - s) ? p : a));
/** A moment in the second minute at which the teeth have been down for so many seconds. It is negative while they are still up. */
const teeth = (since: number): number => {
  let t = 60;
  while (biteAt(t).state !== 2 || biteAt(t).since > 0.02) t += 0.01;
  return t + since;
};
function put(race: Race, id: number, name: string, s: number, lane = 0, speed = 0): Racer {
  const r = race.racers[id];
  const ro = route(name);
  const p = pointAt(ro, s);
  r.vehicle.place(v3(p.x - p.tz * lane, p.y + 0.9, p.z + p.tx * lane), Math.atan2(p.tx, p.tz), speed);
  Object.assign(r, { route: ro, s: p.s, progress: p.s - track.startS, far: -Infinity, farAt: race.time });
  return r;
}
/** Somebody alone on a road, with nobody at the wheel. */
function alone(kind: VehicleKind, name: string, s: number, time: number, lane = 0, speed = 0): { race: Race; me: Racer } {
  const race = new Race(track, [kind], 3, 1, 1);
  race.time = time;
  race.racers[0].bot = false;
  return { race, me: put(race, 0, name, s, lane, speed) };
}
/** Lets a race go on, and returns what has happened in it. */
function run(race: Race, seconds: number, each: () => void = () => {}): RaceEvent[] {
  const all: RaceEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    each();
    race.step();
    all.push(...race.events);
    race.events = [];
  }
  return all;
}

describe('the roads', () => {
  test('have no mistakes, and are the ones of the design', () => {
    expect(mistakes(track)).toEqual([]);
    expect(net.finish).toBe(2400);
    expect(net.ways).toHaveLength(21);
    expect(net.ways.every((w) => w.mark === 'none')).toBe(true);
    // At seven places there is more than one way to go on.
    expect(Object.keys(net.places).filter((p) => net.ways.filter((w) => w.from === p).length > 1)).toHaveLength(7);
    const leaps = net.ways.filter((w) => w.gap).map((w) => [w.name, w.gap!.length]);
    expect(leaps).toEqual([['roofs', 26], ['coaster', 26], ['cannon', 38]]);
  });

  test('can be picked for a race and for Hardcore, and have music', () => {
    expect(mapsFor('race')).toContain('carnival');
    expect(mapsFor('hardcore')).toContain('carnival');
    expect(RACES.carnival.length).toBeGreaterThan(1);
  });

  test('let whoever falls short of the cannon ball drive on out of the hole', () => {
    const { d, length } = net.ways.find((w) => w.name === 'cannon')!.gap!;
    for (const kind of KINDS) {
      const ro = route('cannon');
      const { race, me } = alone(kind, 'cannon', pointAt(ro, ro.samples.find((p) => p.d > d - 30)!.s).s, 5, 0, 8);
      let far = 0;
      const all = run(race, 9, () => (far = Math.max(far, hold(me, ro, () => true))));
      expect(all.some((e) => e.type === 'reset'), kind).toBe(false);
      expect(far, kind).toBeGreaterThan(d + length + 10);
      race.dispose();
    }
  });
});

describe('the scenery', () => {
  test('leaves room beside every road, and stands nowhere twice', () => {
    const all = carnivalTents();
    expect(all.filter((t) => t.kind === 'tent').length).toBeGreaterThan(50);
    expect(all.filter((t) => t.kind === 'stall').length).toBeGreaterThan(14);
    for (const t of all) {
      const reach = t.kind === 'tent' ? t.r : t.wide! / 2;
      for (const r of track.routes) for (const p of r.samples) {
        // The corners of the points lie on the edge of the grid, so a hand's breadth does not count.
        if (Math.abs(p.x - t.x) < 40) expect(hypot(p.x - t.x, p.z - t.z) - p.half - reach, `${t.kind} at ${t.x.toFixed()}, ${t.z.toFixed()}`).toBeGreaterThan(ROOM - 0.4);
      }
      for (const o of all) if (o !== t && (o.kind === 'tent' || t.kind === 'tent')) expect(hypot(o.x - t.x, o.z - t.z)).toBeGreaterThan(o.r + t.r);
    }
  });

  test('stands on no road, and nothing hangs low over one', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    for (const r of track.routes) for (const p of r.samples) {
      if (!p.solid) continue;
      for (const lane of [-0.95, -0.5, 0, 0.5, 0.95]) {
        const [x, z] = [p.x - p.tz * p.half * lane, p.z + p.tx * p.half * lane];
        if (fair.bumpers.some((b) => hypot(b.x - x, b.z - z) < b.r + 0.1)) continue;
        const down = race.world.castRay(new RAPIER.Ray(v3(x, p.y + 5, z), v3(0, -1, 0)), 9, true);
        const top = p.y + 5 - (down?.timeOfImpact ?? 9);
        const under = Math.max(p.y, p.deck ? p.y : track.heightAt(x, z), track.deckAt(x, top + 0.1, z) ?? p.y);
        expect(top - under, `above ${r.name} at ${p.d.toFixed()}`).toBeLessThan(0.5);
      }
    }
    race.dispose();
  });

  test('is solid: tents, stalls, bumpers and the stand of the wheel', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    const high = (x: number, z: number): number => {
      const ground = track.heightAt(x, z);
      return 40 - race.world.castRay(new RAPIER.Ray(v3(x, ground + 40, z), v3(0, -1, 0)), 60, true)!.timeOfImpact;
    };
    for (const t of carnivalTents()) expect(high(t.x, t.z), t.kind).toBeGreaterThan(3);
    for (const b of fair.bumpers) expect(high(b.x, b.z)).toBeCloseTo(BUMP.high, 0);
    race.dispose();
  });
});

describe('the rides', () => {
  test('follow from the time of the race alone', () => {
    const states = Array.from({ length: 900 }, (_, i) => biteAt(30 + i * 0.1).state);
    expect(states.filter((s) => s === 2).length / 10).toBeCloseTo(BITE.shut * 10, 0);
    expect(states.filter((s) => s === 1).length / 10).toBeCloseTo(BITE.warn * 10, 0);
    // They always rattle before they come down.
    for (let i = 1; i < states.length; i++) if (states[i] === 2) expect(states[i - 1]).not.toBe(0);
    expect(biteAt(0).state).toBe(0);
    expect(turnAt(10)).toBeCloseTo(10 * FLOOR.turn);
  });

  test('the clown bites whoever is under his teeth, once, and nobody while his mouth is open', () => {
    for (const kind of KINDS) {
      const meets = (since: number, name = 'mouth'): { bites: number; speed: number } => {
        const { race, me } = alone(kind, name, fair.mouth.s - 8, teeth(since), 0, 24);
        const bites = run(race, 1).filter((e) => e.type === 'bite').length;
        const { speed } = me.vehicle;
        race.dispose();
        return { bites, speed };
      };
      expect(meets(0.2).bites, kind).toBe(1);
      expect(meets(0.2).speed, kind).toBeLessThan(14);
      expect(meets(BITE.shut + 0.1).bites, kind).toBe(0);
      expect(meets(BITE.shut + 0.1).speed, kind).toBeGreaterThan(18);
      // The main road goes past his cheek.
      expect(meets(0.2, 'main 3').bites, kind).toBe(0);
    }
    // Whoever stands there is not chewed over and over while the teeth are down.
    const { race } = alone('jeep', 'mouth', fair.mouth.s, teeth(0));
    expect(run(race, BITE.shut + 1).filter((e) => e.type === 'bite')).toHaveLength(1);
    race.dispose();
  });

  test('most bots lift off in time for the clown, and one in five never learns', () => {
    let [bitten, slow] = [0, 0];
    for (let seed = 1; seed <= 5; seed++) {
      const race = new Race(track, [], seed);
      race.time = teeth(-1);
      for (const r of race.racers) {
        put(race, r.id, 'mouth', fair.mouth.s - 44, 0, 26);
        r.vehicle.speed = 26;
        if (race.fair!.most(r) === Infinity) bitten++;
        else if (race.fair!.most(r) < 26) slow++;
      }
      race.dispose();
    }
    expect(bitten + slow).toBe(100);
    expect(bitten / 100).toBeGreaterThan(0.08);
    expect(bitten / 100).toBeLessThan(0.35);
    // They really stay out of his teeth, whenever they come.
    let [bites, all] = [0, 0];
    for (let at = 0; at < BITE.every; at += 1) {
      const race = new Race(track, ['jeep'], 3, 1, 1);
      Object.assign(race.fair!, { never: [false] });
      race.time = teeth(at);
      put(race, 0, 'mouth', fair.mouth.s - 90, 0, 24).bot = true;
      const events = run(race, 9);
      bites += events.filter((e) => e.type === 'bite').length;
      all++;
      expect(events.some((e) => e.type === 'reset')).toBe(false);
      expect(race.racers[0].s, `${at}`).not.toBeCloseTo(fair.mouth.s - 90, 0);
      race.dispose();
    }
    expect(bites / all).toBeLessThan(0.25);
  });

  test('the floor carries people along, so that one side of the road is faster than the other', () => {
    const p = pointAt(route('main 4'), 1010);
    const drives = (lane: number): number => {
      const { race, me } = alone('jeep', 'main 4', 992, 30, lane, 16);
      const from = me.progress;
      run(race, 1.6);
      const far = me.progress - from;
      race.dispose();
      return far;
    };
    // It turns like this at the place that is 8 metres to the right of its middle.
    const right = [-p.tz * 8, p.tx * 8];
    const along = (-right[1] * p.tx + right[0] * p.tz) * FLOOR.turn;
    expect(Math.sign(drives(6) - drives(-6))).toBe(Math.sign(along));
    expect(Math.abs(drives(6) - drives(-6))).toBeGreaterThan(3);
  });

  test('a bumper throws everybody back, light ones harder, and breaks nobody', () => {
    const [b] = fair.bumpers;
    const away = (kind: VehicleKind, lane: number): number => {
      const { race, me } = alone(kind, 'main 7', 1892, 30, lane, 24);
      let [least, most] = [Infinity, 0];
      const events = run(race, 1.3, () => {
        const [x, z] = [me.vehicle.pos.x - b.x, me.vehicle.pos.z - b.z];
        const now = me.vehicle.body.linvel();
        least = Math.min(least, hypot(x, z));
        most = Math.max(most, (now.x * x + now.z * z) / hypot(x, z));
      });
      expect(events.filter((e) => e.type === 'bump'), kind).toHaveLength(1);
      expect(events.find((e) => e.type === 'bump')).toMatchObject({ id: 0, bumper: 0 });
      expect(events.filter((e) => e.type === 'thrown' || e.type === 'wheel'), kind).toEqual([]);
      // Nobody gets into it.
      expect(least, kind).toBeGreaterThan(b.r);
      race.dispose();
      return most;
    };
    for (const kind of KINDS) for (const lane of [0, 1.4]) expect(away(kind, lane), kind).toBeGreaterThan(3);
    // Somebody rolls against it slowly.
    const pushed = (kind: VehicleKind): number => {
      const { race, me } = alone(kind, 'main 7', 1897, 30, 0, 8);
      let most = 0;
      run(race, 1.4, () => {
        const now = me.vehicle.body.linvel();
        const [x, z] = [me.vehicle.pos.x - b.x, me.vehicle.pos.z - b.z];
        most = Math.max(most, (now.x * x + now.z * z) / hypot(x, z));
      });
      race.dispose();
      return most;
    };
    expect(pushed('jeep')).toBeGreaterThan(BUMP.push * 0.8);
    expect(pushed('buggy')).toBeGreaterThan(pushed('tanker'));
  });

  test('popcorn slows down light vehicles, and heavy ones plough through it', () => {
    const [from] = CORN_AT();
    const speed = (kind: VehicleKind, s: number): { speed: number; corn: number } => {
      const { race, me } = alone(kind, 'main 2', s, 30, 5.5, 32);
      const corn = run(race, 1, () => (me.controls.throttle = 1)).filter((e) => e.type === 'corn').length;
      const { speed } = me.vehicle;
      race.dispose();
      return { speed, corn };
    };
    const lost = (kind: VehicleKind): number => speed(kind, from - 70).speed - speed(kind, from + 2).speed;
    expect(speed('jeep', from + 2).corn).toBe(1);
    expect(speed('jeep', from - 70).corn).toBe(0);
    expect(speed('jeep', from + 2).speed).toBeLessThan(CORN.pace + 6);
    expect(lost('jeep')).toBeGreaterThan(lost('truck') + 5);
    expect(Math.abs(lost('tanker'))).toBeLessThan(3);
  });

  test('do the same on two computers, also to a racer whom another one drives', () => {
    const places: [name: string, s: number, lane: number, time: number, type: string | null][] = [
      ['mouth', fair.mouth.s - 8, 0, teeth(0.3), 'bite'], ['main 7', 1892, 1, 30, 'bump'], ['main 2', CORN_AT()[0] - 4, 5.5, 30, 'corn'], ['main 4', 992, 5, 30, null],
    ];
    for (const [name, s, lane, time, type] of places) {
      const both = [false, true].map((remote) => {
        const { race, me } = alone('jeep', name, s, time, lane, 22);
        me.remote = remote;
        const events = run(race, 0.8);
        if (type) expect(events.filter((e) => e.type === type), `${name} ${remote}`).toHaveLength(1);
        const { pos } = me.vehicle;
        race.dispose();
        return pos;
      });
      expect(len(sub(both[0], both[1])), name).toBeLessThan(0.6);
    }
  });

  test('leave alone whoever has to wait, and whoever is out', () => {
    for (const how of [{ wait: 3 }, { outAt: 1, gone: true }]) {
      const { race, me } = alone('jeep', 'mouth', fair.mouth.s, teeth(0.1));
      Object.assign(me, how);
      expect(run(race, 1).filter((e) => e.type === 'bite')).toEqual([]);
      race.dispose();
    }
  });

  test('nobody comes back under the teeth or against a bumper, and nothing lies there', () => {
    const race = new Race(track, ['jeep'], 3, 1, 1);
    const [me] = race.racers;
    race.time = 30;
    me.bot = false;
    for (const name of ['mouth', 'main 7']) for (const p of route(name).samples) {
      put(race, 0, name, p.s);
      me.wait = 0;
      race.reset(me);
      const { x, y, z } = me.vehicle.pos;
      expect(name === 'mouth' ? fairClear(fair, x, z) : fair.bumpers.every((b) => hypot(b.x - x, b.z - z) > b.r + 1.6), `${name} at ${p.d.toFixed()}`).toBe(true);
      expect(Math.abs(y - track.floorAt(x, y, z)), name).toBeLessThan(3);
    }
    for (const b of fair.bumpers) {
      const at = race.fair!.shove(v3(b.x + 0.3, 5, b.z));
      expect(hypot(at.x - b.x, at.z - b.z)).toBeGreaterThan(b.r);
    }
    for (const q of placesOf(track)) {
      expect(fairClear(fair, q.x, q.z)).toBe(true);
      expect(onWheel(q.x, q.z, 3)).toBe(false);
    }
    race.dispose();
  });
});
const CORN_AT = (): readonly [number, number] => fair.corn[0];

describe('the big wheel', () => {
  test('rolls smoothly from its stand down the road into the pond', () => {
    const { joins, ends } = wheelTimes();
    expect(rollAt(-0.1)).toBeNull();
    expect(rollAt(ends + 0.1)).toBeNull();
    expect(hypot(rollAt(0)!.x - HUB[0], rollAt(0)!.z - HUB[1])).toBeLessThan(0.1);
    expect(rollAt(WHEEL.creak)!.far).toBe(0);
    const last = rollAt(ends - 0.05)!;
    expect(last.sunk).toBeGreaterThan(0.9);
    expect(hypot(last.x - POND.x, last.z - POND.z)).toBeLessThan(4);
    const step = 0.05;
    let [old, speed] = [rollAt(0)!, 0];
    for (let t = step; t < ends; t += step) {
      const now = rollAt(t)!;
      const v = hypot(now.x - old.x, now.z - old.z) / step;
      const turn = Math.abs(Math.atan2(Math.sin(now.way - old.way), Math.cos(now.way - old.way))) / step;
      expect(Math.abs(v - speed), `speed at ${t.toFixed(2)}`).toBeLessThan(1.2);
      expect(turn, `turn at ${t.toFixed(2)}`).toBeLessThan(1.4);
      // It goes where it looks.
      if (v > 1) expect(((now.x - old.x) * Math.cos(now.way) + (now.z - old.z) * Math.sin(now.way)) / (v * step)).toBeGreaterThan(0.98);
      [old, speed] = [now, v];
    }
    // From then on it is on the main road for the rest of the lap.
    for (let t = joins; t < joins + 30; t += 0.5) {
      const { x, z } = rollAt(t)!;
      const { route: ro, p, dist } = track.locateOn(x, 10, z, (WHEEL.joins + (t - joins) * WHEEL.pace) % track.length, route(t < joins + 13 ? 'main 7' : 'main 8'));
      expect(ro.name.startsWith('main')).toBe(true);
      expect(dist).toBeLessThan(p.half - 4);
    }
  });

  test('cuts through nothing', () => {
    for (let t = 0; t < wheelTimes().ends; t += 0.05) {
      const { x, z, way } = rollAt(t)!;
      const beside = (a: number, b: number): number => {
        const [dx, dz] = [a - x, b - z];
        return Math.abs(dx * Math.cos(way) + dz * Math.sin(way)) > WHEEL.r ? Infinity : Math.abs(dz * Math.cos(way) - dx * Math.sin(way)) - WHEEL.wide / 2;
      };
      for (const b of fair.bumpers) if (hypot(b.x - x, b.z - z) < 8) expect(beside(b.x, b.z) - b.r, `a bumper after ${t.toFixed(1)} s`).toBeGreaterThan(0.5);
      for (const q of carnivalTents()) if (hypot(q.x - x, q.z - z) < q.r + 12) expect(beside(q.x, q.z) - q.r, `a tent after ${t.toFixed(1)} s`).toBeGreaterThan(0.5);
      // The bridges are too far away for it.
      for (const d of track.decks) for (const p of d.samples) expect(hypot(p.x - x, p.z - z)).toBeGreaterThan(p.half + 8);
    }
  });

  /** Puts somebody on the road beside or behind the wheel, 6 seconds after it got there, and lets them drive. */
  const meet = (kind: VehicleKind, behind: number, side: number, speed: number, seconds: number): { hit: boolean; thrown: boolean; far: number } => {
    const { race, me } = alone(kind, 'main 7', 1990, 100);
    const age = wheelTimes().joins + 6;
    race.calamity!.since = race.time - age;
    const { x, z, way } = rollAt(age)!;
    const at: V3 = v3(x - Math.cos(way) * behind - Math.sin(way) * side, 0, z - Math.sin(way) * behind + Math.cos(way) * side);
    me.vehicle.place({ ...at, y: track.heightAt(at.x, at.z) + 0.9 }, Math.atan2(Math.cos(way), Math.sin(way)), speed);
    const thrown = run(race, seconds).some((e) => e.type === 'thrown');
    const now = rollAt(race.calamity!.age)!;
    const { pos } = me.vehicle;
    const far = Math.abs((pos.z - now.z) * Math.cos(now.way) - (pos.x - now.x) * Math.sin(now.way));
    const hit = race.calamity!.hits.has(0);
    race.dispose();
    return { hit, thrown, far };
  };
  test('wrecks whoever drives into it, brushes aside whoever only touches it, and leaves the others alone', () => {
    for (const kind of KINDS) {
      expect(meet(kind, 20, 0, 32, 1.2), kind).toMatchObject({ hit: true, thrown: true });
      const touched = meet(kind, 0, 1.6, 11, 0.5);
      expect(touched, kind).toMatchObject({ hit: false, thrown: false });
      expect(touched.far, kind).toBeGreaterThan(WHEEL.wide / 2 + 0.2);
      expect(meet(kind, 0, 6, 11, 0.5), kind).toMatchObject({ hit: false, thrown: false });
    }
  });

  test('comes off in the last lap, when the leader can get to the road just after it', () => {
    const race = new Race(track, [], 2);
    let ahead = 0;
    while (race.time < 330 && !ahead) {
      race.step();
      race.events = [];
      if (race.calamity!.since !== null && race.calamity!.age >= wheelTimes().joins) ahead = 2 * track.length + WHEEL.joins - track.startS - race.standings[0].progress;
    }
    // It rolls ahead of them, and they see it.
    expect(ahead).toBeGreaterThan(15);
    expect(ahead).toBeLessThan(110);
    // Nobody comes back to the race in front of it.
    const c = race.calamity!;
    for (const q of [0, 1, 2]) {
      const { x, z } = rollAt(c.age + q)!;
      expect(c.safe(v3(x, track.heightAt(x, z) + 1, z), 2)).toBe(false);
    }
    expect(c.safe(v3(track.main.samples[0].x, 9, track.main.samples[0].z), 2)).toBe(true);
    race.dispose();
  });

  test('is passed by most bots, on the side where there is more room', () => {
    /** How many of 25 bots it hits. */
    const hits = (careful: boolean): number => {
      let n = 0;
      for (const kind of KINDS) for (const late of [1, 3, 5, 7, 9]) {
        const race = new Race(track, [kind], 3, 3, 1);
        const [me] = race.racers;
        race.time = 200;
        me.bot = true;
        put(race, 0, 'main 6', 1800, (late % 3) * 3 - 3, 26);
        me.progress += 2 * track.length;
        // They stay on the main road.
        me.branchPick = me.branchPick.map(() => 0);
        const c = race.calamity!;
        Object.assign(c, { salt: careful ? 0 : 7 });
        c.since = race.time - wheelTimes().joins + 6 - late;
        run(race, 24);
        n += Number(c.hits.has(0));
        expect(me.progress - 2 * track.length, `${kind} ${late}`).toBeGreaterThan(2050);
        race.dispose();
      }
      return n;
    };
    expect(hits(true)).toBeLessThan(3);
    expect(hits(false)).toBeGreaterThan(0);
  });
});

test('nobody gets stuck beside the roads', () => {
  const lost: string[] = [];
  const names = track.routes.filter((r) => !r.name.startsWith('main'));
  for (const [i, ro] of names.entries()) for (let d = 40 + i * 7; d < ro.samples.at(-1)!.d - 60; d += 85) for (const side of [-1, 1]) {
    const p = ro.samples[Math.round(d / ro.step)];
    const lane = side * (p.half + 4);
    const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
    const { race, me } = alone(KINDS[(i + Math.round(d)) % KINDS.length], ro.name, p.s, 30);
    me.vehicle.place(v3(x, track.heightAt(x, z) + 1, z), Math.atan2(p.tx, p.tz), 6);
    me.bot = true;
    const from = me.progress;
    // Some of them have to be put back on the road, which takes a while.
    run(race, 24);
    if (me.progress - from < 60) lost.push(`${me.vehicle.kind} beside ${ro.name} at ${d}, ${side}: ${(me.progress - from).toFixed()} m`);
    race.dispose();
  }
  expect(lost).toEqual([]);
});

test('a bot that ends up behind the stalls is soon back on the road', () => {
  for (const [i, s] of [60, 110, 160].entries()) for (const side of [-1, 1]) {
    const { race, me } = alone(KINDS[i], 'main 1', s, 30, side * 25);
    me.vehicle.place(v3(me.vehicle.pos.x, track.heightAt(me.vehicle.pos.x, me.vehicle.pos.z) + 1, me.vehicle.pos.z), Math.atan2(pointAt(route('main 1'), s).tx, pointAt(route('main 1'), s).tz), 6);
    me.bot = true;
    run(race, 8);
    expect(me.offTrack, `${s}, ${side}`).toBeLessThan(0);
    race.dispose();
  }
});

test('twenty bots reach the finish, and the first of them takes three and a half to five minutes', () => {
  const race = new Race(track, [], 5);
  while (race.time < 420 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    race.events = [];
  }
  const times = race.racers.map((r) => r.finishedAt ?? Infinity);
  expect(Math.min(...times)).toBeGreaterThan(210);
  expect(Math.min(...times)).toBeLessThan(300);
  expect(Math.max(...times)).toBeLessThan(390);
  race.dispose();
});

test('maps without a fair have none of this', () => {
  const race = new Race(trackOf('snowpark'), [], 1);
  expect(race.fair).toBeNull();
  race.dispose();
});

test('nothing falls through a roof that is only drawn', () => {
  for (const [name, d] of [['ghost train', 100], ['cannon', 140], ['mouth', 130]] as const) {
    const p = route(name).samples.find((q) => q.d >= d)!;
    expect(roofed(fair, p.x, p.z), name).toBe(true);
    const { race } = alone('jeep', name, p.s, 30);
    const covered = (at: V3): boolean => (race.pickups as unknown as { covered(at: V3): boolean }).covered(at);
    expect(covered(v3(p.x, p.y, p.z)), name).toBe(true);
    race.dispose();
  }
  // The sky is open over the main road, also beside the clown.
  for (const d of [250, 700, 1300, 1700, 2200]) {
    const p = track.sampleAt(track.routes.find((q) => q.name.startsWith('main') && d >= q.s0 && d <= q.s1)!, d);
    expect(roofed(fair, p.x, p.z), `${d}`).toBe(false);
  }
});

test('a person who is wedged under the striped roofs is put back', () => {
  const p = route('roofs').samples.find((q) => q.d >= 185)!;
  const { race, me } = alone('tanker', 'roofs', p.s, 30);
  const y = track.heightAt(p.x, p.z) + 1.2;
  const resets: RaceEvent[] = [];
  for (let i = 0; i < 60 * 4 && !resets.length; i++) {
    // Something holds them there, whatever they do.
    me.vehicle.body.setTranslation(v3(p.x, Math.min(me.vehicle.pos.y, y), p.z), true);
    me.vehicle.body.setLinvel(v3(0, 0, 0), true);
    me.controls.throttle = 1;
    race.step();
    resets.push(...race.events.filter((e) => e.type === 'reset'));
    race.events = [];
  }
  expect(resets.length).toBe(1);
  expect(me.vehicle.pos.y).toBeGreaterThan(y + 1);
  race.dispose();
});

test('only those who are there when the wheel comes off are warned about it, and nobody who only watches the rest of the race', () => {
  for (const [age, after, warned] of [[0.5, false, true], [20, false, false], [0.5, true, false]] as const) {
    const { race } = alone('jeep', 'main 1', 100, 200);
    race.calamity!.since = race.time - age;
    const shout = vi.fn();
    const sound = { beep: vi.fn(), rattle: vi.fn(), snap: vi.fn() };
    new FairSign(sound as never, shout).tick(1 / 60, { stage: { track }, race, mine: 0, eye: 0, demo: false, after } as never);
    expect(shout.mock.calls.some(([words]) => words === WORDS.wheel), `${age} s, ${after}`).toBe(warned);
    race.dispose();
  }
});
