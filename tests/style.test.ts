import { beforeAll, expect, test, vi } from 'vitest';
import { Room } from '../src/net/room';
import { address, readMine, readNews, writeMine, writeNews, type Tell } from '../src/net/wire';
import { trackOf } from '../src/sim/maps';
import { initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { BURST, type Way } from '../src/sim/style';
import type { Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let track: Track;
beforeAll(async () => {
  await initPhysics();
  track = trackOf('canyon');
});

/** Puts somebody on the main road at `s`, `lane` metres to the right of the middle. */
function put(r: Racer, s: number, lane: number, speed: number, up = 1): void {
  const p = track.sampleAt(track.main, s);
  const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
  Object.assign(r, { s: p.s, route: track.main, far: -Infinity });
  r.vehicle.place(v3(x, track.heightAt(x, z) + up, z), Math.atan2(p.tx, p.tz), speed);
}
/** The start line is on a long straight. */
const flat = (): number => track.startS + 5;
function alone(kinds: VehicleKind[]): Race {
  const race = new Race(track, kinds, 1, 3, kinds.length);
  while (race.time < 0.5) race.step();
  race.events = [];
  return race;
}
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
const ways = (all: RaceEvent[], id: number): Way[] => all.flatMap((e) => (e.type === 'style' && e.id === id ? [e.way] : []));

test.each(KINDS)('a %s goes faster on its own boost, until that runs out', (kind) => {
  const top = (boost: boolean): number => {
    const race = alone([kind]);
    const [r] = race.racers;
    put(r, flat(), 5, r.vehicle.spec.vmax * 0.9);
    r.fuel = 1;
    let best = 0;
    run(race, 1.5, () => {
      Object.assign(r.controls, { throttle: 1, boost });
      best = Math.max(best, r.vehicle.speed);
    });
    expect(r.fuel < 0.8).toBe(boost);
    race.dispose();
    return best;
  };
  expect(top(true)).toBeGreaterThan(top(false) * 1.04);

  const race = alone([kind]);
  const [r] = race.racers;
  r.fuel = BURST.least / 2;
  put(r, flat(), 5, 20);
  run(race, 0.2, () => Object.assign(r.controls, { throttle: 1, boost: true }));
  expect(r.vehicle.lit).toBe(false);
  race.dispose();
});

test('a long jump pays when it lands on its wheels, and not otherwise', () => {
  const jump = (upright: boolean): { fuel: number; all: Way[] } => {
    const race = alone(['jeep']);
    const [r] = race.racers;
    put(r, flat(), 5, 15, 6);
    if (!upright) r.vehicle.body.setRotation({ x: 0, y: 0, z: 1, w: 0 }, true);
    const before = r.fuel;
    const all = ways(run(race, 1.4), 0);
    race.dispose();
    return { fuel: r.fuel - before, all };
  };
  expect(jump(true)).toMatchObject({ all: ['air', 'landing'] });
  expect(jump(true).fuel).toBeGreaterThan(0.1);
  expect(jump(false)).toEqual({ fuel: 0, all: [] });
});

test('passing somebody closely pays, and passing with room to spare does not', () => {
  for (const [gap, want] of [[3.2, ['pass']], [7, []]] as const) {
    const race = alone(['jeep', 'jeep']);
    const [a, b] = race.racers;
    put(a, flat(), 5 - gap, 26);
    put(b, flat() + 10, 5, 14);
    expect(ways(run(race, 1.5), 0), `${gap} m`).toEqual(want);
    race.dispose();
  }
});

test('whoever does the ramming gets paid, and the other does not', () => {
  const race = alone(['truck', 'jeep']);
  const [a, b] = race.racers;
  put(a, flat(), 5, 28);
  put(b, flat() + 12, 5, 12);
  const all = run(race, 1.5);
  expect(ways(all, 0)).toContain('ram');
  expect(ways(all, 1)).not.toContain('ram');
  expect(a.fuel).toBeGreaterThan(b.fuel);
  race.dispose();
});

test('being put back on the road is not a jump', () => {
  const race = alone(['jeep']);
  const [r] = race.racers;
  put(r, flat(), 5, 15, 30);
  run(race, 0.8);
  race.reset(r);
  expect(ways(run(race, 1), 0)).toEqual([]);
  race.dispose();
});

test('nobody passes somebody who is put back on the road behind them', () => {
  const race = alone(['jeep', 'jeep']);
  const [a, b] = race.racers;
  put(a, flat() + 20, 1.6, 15);
  put(b, flat() + 22, 4.8, 15);
  run(race, 0.1);
  const { pos } = b.vehicle;
  race.reset(b);
  expect(Math.hypot(b.vehicle.pos.x - pos.x, b.vehicle.pos.z - pos.z)).toBeGreaterThan(3);
  expect(ways(run(race, 0.5), a.id)).toEqual([]);
  race.dispose();
});

test('others see the flames of a boost, but keep no count of it', () => {
  const race = alone(['jeep', 'jeep']);
  const [a, b] = race.racers;
  put(a, flat(), 5, 25);
  run(race, 0.1, () => (a.controls.boost = true));
  expect(a.vehicle.lit).toBe(true);
  expect(readMine(writeMine(a, 0, 1, 0))!.me.controls.boost).toBe(true);
  expect(readNews(address(writeNews(race), 0, 0, 0).buffer as ArrayBuffer).racers.map((r) => r.moving.controls.boost)).toEqual([true, false]);
  b.remote = true;
  const { fuel } = b;
  b.controls.boost = true;
  expect(run(race, 0.2).some((e) => e.type === 'boost' && e.id === 1)).toBe(true);
  expect(b.fuel).toBe(fuel);
  race.dispose();
});

test('a room gives its awards to people, and only to those who have finished', () => {
  // Two bots at the wheel may cross the line together, and in this race they do not.
  const seed = vi.spyOn(Math, 'random').mockReturnValue(0.42);
  let now = 1000;
  const room = new Room('TEST', 'canyon', () => now);
  const people = [0, 1].map((i) => {
    const told: Tell[] = [];
    return { told, token: room.join((d) => typeof d === 'string' && told.push(JSON.parse(d) as Tell), 'jeep', undefined, () => `t${i}`)! };
  });
  for (const p of people) room.hear(p.token, { t: 'ready' });
  // Nobody sends anything, so the server drives for both.
  const awards = (i: number): Extract<Tell, { t: 'awards' }>[] => people[i].told.flatMap((m) => (m.t === 'awards' ? [m] : []));
  while (now < 400_000 && !awards(0).length && !awards(1).length) {
    now += 50;
    room.tick();
  }
  // Both may cross the line within the same second, so what counts is that nobody hears of it before they are there.
  const { racers } = (room as unknown as { race: Race }).race;
  for (const i of [0, 1]) if (awards(i).length) expect(racers[i].finishedAt).not.toBeNull();
  const [{ awards: got }] = [...awards(0), ...awards(1)];
  expect(got.length).toBeGreaterThan(0);
  for (const a of got) expect(a.id).toBeLessThan(2);
  room.close();
  seed.mockRestore();
});

test('a ram with the boost on throws the other away about twice as hard', () => {
  const thrown = (lit: boolean): { other: number; own: number } => {
    const race = alone(['jeep', 'jeep']);
    const [a, b] = race.racers;
    put(a, flat(), 5, 27);
    put(b, flat() + 6, 5, 12);
    a.fuel = 1;
    let [other, own] = [0, Infinity];
    run(race, 0.05);
    run(race, 0.6, () => {
      // Both arrive at the same speed, so that only the hit differs.
      Object.assign(a.controls, { throttle: 1, boost: lit });
      other = Math.max(other, b.vehicle.speed - 12);
      own = Math.min(own, a.vehicle.speed);
    });
    race.dispose();
    return { other, own };
  };
  const [soft, hard] = [thrown(false), thrown(true)];
  expect(hard.other).toBeGreaterThan(soft.other * 1.6);
  expect(hard.own).toBeGreaterThan(soft.own);
});

test('the small slips of an ordinary bend earn nothing', () => {
  const race = alone(['bike']);
  const [r] = race.racers;
  put(r, flat(), 0, 28);
  // Quick taps to both sides, as on a keyboard.
  let n = 0;
  const all = run(race, 2, () => Object.assign(r.controls, { throttle: 1, steer: Math.floor(n++ / 12) % 2 ? 1 : -1 }));
  expect(ways(all, 0)).not.toContain('slide');
  race.dispose();
});

test('a bot goes for a person who is just ahead, and uses its boost to get there', () => {
  const race = new Race(track, ['jeep'], 1, 3, 2);
  // Nobody rams while the crowd from the start is still together.
  while (race.time < 4.5) race.step();
  race.time = 40;
  race.events = [];
  const [me, bot] = race.racers;
  put(me, flat() + 9, 4, 18);
  put(bot, flat(), 0, 24);
  bot.fuel = 1;
  let lit = false;
  const all = run(race, 4, () => {
    me.controls.throttle = 0.6;
    lit ||= bot.vehicle.lit;
  });
  expect(lit).toBe(true);
  expect(ways(all, 1)).toContain('ram');
  race.dispose();
});

test.each(KINDS)('a bot on a %s brakes where the river jump meets the main road, instead of hitting the wall', (kind) => {
  const race = alone([kind]);
  const [r] = race.racers;
  const jump = track.branches[0];
  const p = track.sampleAt(jump, jump.s1 - 130);
  Object.assign(r, { bot: true, s: p.s, route: jump, branchPick: [1, 0], far: -Infinity });
  r.vehicle.place(v3(p.x, track.heightAt(p.x, p.z) + 1, p.z), Math.atan2(p.tx, p.tz), r.vehicle.spec.vmax);
  const all = run(race, 9);
  expect(r.route).toBe(track.main);
  expect(r.s).toBeGreaterThan(jump.s1 + 40);
  expect(all.some((e) => e.type === 'impact' && !e.landing && e.force > 8)).toBe(false);
  race.dispose();
});

test('a full boost lasts longest on a truck and shortest on a bike, and pushes all of them as hard', () => {
  const of = (kind: VehicleKind): { seconds: number; top: number } => {
    const race = alone([kind]);
    const { seconds, top } = race.racers[0].vehicle.spec.boost;
    race.dispose();
    return { seconds, top };
  };
  const [jeep, bike, truck] = [of('jeep'), of('bike'), of('truck')];
  expect(truck.seconds).toBeGreaterThan(jeep.seconds);
  expect(bike.seconds).toBeLessThan(jeep.seconds);
  expect(bike.top).toBe(jeep.top);
});

test('a bot gets no boost for free, not even when it wants revenge', () => {
  const race = new Race(track, ['jeep'], 3, 3);
  for (const r of race.racers) r.fuel = 0;
  while (race.time < 1) race.step();
  const angry = race.racers.find((r) => r.mind)!;
  race.feuds.start(angry, 0);
  let paid = 0;
  for (let i = 0; i < 600; i++) {
    const was = race.racers.map((r) => r.fuel);
    race.events = [];
    race.step();
    for (const r of race.racers) {
      if (r.fuel <= was[r.id]) continue;
      paid++;
      // A slide through a bend pays all the way.
      expect(r.vehicle.sliding > 0 || race.events.some((e) => (e.type === 'style' || e.type === 'pickup') && e.id === r.id), `${r.id} got a boost for nothing`).toBe(true);
    }
  }
  expect(paid).toBeGreaterThan(0);
  race.dispose();
});
