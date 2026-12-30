import { afterEach, beforeAll, expect, test } from 'vitest';
import { address, readNews, writeNews } from '../src/net/wire';
import { MAP_IDS, mapsFor, modeOn, modesOf, trackOf } from '../src/sim/maps';
import { LIES } from '../src/sim/out';
import { DT, initPhysics, Race } from '../src/sim/race';
import { ROADS } from '../src/sim/roads';
import { add, v3 } from '../src/sim/vec';
import { Watch } from '../src/watch';
import { doom, rulesOf, trial, TRIAL } from './trial';

/** What the maps offer before any test adds something. */
const offered = MAP_IDS.map((id) => ({ id, modes: [...modesOf(id)] }));
beforeAll(async () => {
  trial();
  await initPhysics();
});

let race: Race;
afterEach(() => race?.dispose());
const make = (seconds = 4, people: ('jeep' | 'bike' | 'tanker')[] = ['jeep']): Race => {
  race = new Race(trackOf('canyon'), people, 5, undefined, undefined, undefined, TRIAL);
  while (race.time < seconds) race.step();
  race.events = [];
  return race;
};
const run = (seconds: number): void => {
  for (let t = 0; t < seconds; t += DT) race.step();
};
const read = (r: Race) => readNews(address(writeNews(r), 1, 2, 3).buffer as ArrayBuffer);

test('no map offers a game on a road that has no rules yet, and a map that names one gets it', () => {
  for (const { id, modes } of offered) for (const mode of modes) expect(mode === 'race' || !!ROADS[mode] || !!trackOf(id).map.arena, `${mode} on ${id}`).toBe(true);
  expect(modeOn('canyon', TRIAL)).toBe(TRIAL);
  expect(modeOn('canyon', undefined)).toBe('race');
  expect(modeOn('snowpark', TRIAL)).toBe('race');
  expect(mapsFor(TRIAL)).toEqual(['canyon']);
});

test('only a game that is more than a race has rules, and only an arena has a contest', () => {
  make(0);
  expect([race.rules === null, race.contest]).toEqual([false, null]);
  race.dispose();
  race = new Race(trackOf('canyon'), ['jeep'], 5);
  expect([race.rules, race.contest]).toEqual([null, null]);
  race.dispose();
  race = new Race(trackOf('ember'), ['jeep'], 5);
  expect(race.rules).toBe(race.contest);
  expect(race.contest).not.toBeNull();
});

test('whoever is out leaves a wreck for a few seconds and then nothing, and nothing brings them back', () => {
  make(8);
  const r = race.racers[3];
  const { progress } = r;
  doom(race, 3);
  race.step();
  expect(r.outAt).toBeCloseTo(race.time);
  expect(r.finishedAt).toBeNull();
  expect(race.events.filter((e) => e.type === 'out')).toMatchObject([{ id: 3 }]);
  expect(r.ragdoll).not.toBeNull();
  run(LIES - 0.5);
  expect(r.gone).toBe(false);
  race.reset(r);
  expect(r.vehicle.crewed).toBe(false);
  run(1);
  expect([r.gone, r.ragdoll, r.vehicle.body.isEnabled()]).toEqual([true, null, false]);
  run(12);
  expect([r.gone, r.vehicle.crewed, r.vehicle.speed]).toEqual([true, false, 0]);
  expect(Math.abs(r.progress - progress)).toBeLessThan(5);
  expect(race.events.filter((e) => e.type === 'out')).toHaveLength(1);
  // The others have not noticed. Some of them brake for a bend at any one moment, so it watches for two seconds.
  const quick = new Set<number>();
  for (let t = 0; t < 2; t += DT) {
    race.step();
    for (const o of race.racers) if (o !== r && o.vehicle.speed > 8) quick.add(o.id);
  }
  expect(quick.size).toBeGreaterThan(12);
});

test('somebody who goes out in the lava or as a wreck already is gone just the same', () => {
  make(5);
  const [, a, b] = race.racers;
  a.burn = 0.5;
  race.throwRider(b);
  doom(race, 1, 2);
  run(LIES + 0.2);
  expect([a.gone, b.gone]).toEqual([true, true]);
});

test('nobody can hit whoever is out, or be angry with them, and their wreck sets nothing off', () => {
  make(6, ['jeep', 'jeep']);
  const [a, b] = race.racers;
  const on = (d: number) => {
    const p = race.track.sampleAt(race.track.main, race.track.startS + 60 + d);
    return { at: v3(p.x, race.track.heightAt(p.x, p.z) + 1, p.z), yaw: Math.atan2(p.tx, p.tz) };
  };
  for (const r of race.racers.slice(2)) r.vehicle.place(v3(0, 400 + r.id * 20, 0), 0, 0);
  a.vehicle.place(on(0).at, on(0).yaw, 0);
  b.vehicle.place(on(25).at, on(25).yaw, 0);
  a.vehicle.step(DT, a.controls);
  expect(race.moves.target(a)).toBe(b);
  expect(race.foes(a, b)).toBe(true);
  doom(race, 1);
  race.step();
  expect(race.moves.target(a)).toBeNull();
  expect(race.foes(a, b)).toBe(false);
  race.bombs.list.push({ id: 99, owner: 0, pos: add(b.vehicle.pos, v3(0, -0.4, 0)), vel: v3(), age: 5, lies: true });
  const still = b.vehicle.body.linvel().y;
  race.step();
  expect(race.bombs.list.some((q) => q.id === 99)).toBe(true);
  expect(b.vehicle.body.linvel().y).toBeLessThan(still + 2);
  const bot = race.racers.find((r) => r.bot && !r.fury)!;
  for (let i = 0; i < 200; i++) race.feuds.wrong(bot, b, 1);
  expect(bot.fury).toBeNull();
  // A disaster is never for them either.
  a.holds = true;
  b.progress = 9000;
  expect(race.pickups!.target(a)).not.toBe(b);
  expect(race.pickups!.mayTake(b, 'charge')).toBe(false);
});

test('those who are out come last, the first to go at the very end, and everybody else moves up', () => {
  make(6);
  const [lead, second, third] = race.standings;
  doom(race, lead.id);
  run(0.1);
  expect([second.place, third.place, lead.place]).toEqual([1, 2, 20]);
  doom(race, second.id);
  run(0.1);
  expect([third.place, second.place, lead.place]).toEqual([1, 19, 20]);
  // Whoever has finished cannot go out any more.
  third.finishedAt = race.time;
  doom(race, third.id);
  run(0.1);
  expect([third.place, third.outAt]).toEqual([1, null]);
});

test('it is over once nobody is on the way any more, and a match that is closed stands still', () => {
  make(5);
  const [winner, ...others] = race.standings;
  expect(race.settled).toBe(false);
  doom(race, ...others.map((r) => r.id));
  winner.finishedAt = race.time;
  race.step();
  expect(race.settled).toBe(true);
  expect(race.standings[0]).toBe(winner);
  race.close();
  const { time } = race;
  run(1);
  expect(race.time).toBe(time);
});

test('without a finish line nobody finishes', () => {
  make(1);
  const r = race.racers[0];
  rulesOf(race).finish = false;
  r.progress = race.track.distance(race.laps) + 5;
  race.step();
  expect([race.goal, r.finishedAt]).toEqual([Infinity, null]);
  rulesOf(race).finish = true;
  race.step();
  expect(r.finishedAt).not.toBeNull();
});

test('everything that a game on a road knows survives the trip, with things to pick up and without', () => {
  make(6);
  const { rules, pickups } = race;
  expect(pickups).not.toBeNull();
  pickups!.taken[2] = { at: 3.5, by: 7 };
  rulesOf(race).spares = race.racers.map((r) => r.id % 3);
  race.racers[5].finishedAt = 5.25;
  doom(race, 4);
  race.step();
  const got = read(race);
  expect(got.racers).toHaveLength(20);
  expect(got.said).toEqual(rules!.said);
  expect(got.pickups).toMatchObject({ call: null, taken: { length: pickups!.places.length } });
  expect(got.pickups!.taken[2]).toEqual({ at: 3.5, by: 7 });
  expect(got.racers.map((r) => [r.finishedAt === null, r.outAt === null])).toEqual(race.racers.map((r) => [r.id !== 5, r.id !== 4]));
  expect(got.racers[4].outAt).toBeCloseTo(race.racers[4].outAt!, 3);
  expect(got.racers[5].finishedAt).toBeCloseTo(5.25);
  (race as { pickups: unknown }).pickups = null;
  const bare = read(race);
  expect(bare.racers).toHaveLength(20);
  expect(bare.said).toEqual(rules!.said);
  expect(bare.pickups!.taken).toEqual([]);
  // A message that was cut off fits no race.
  for (const n of [0, 1, 10, 30]) expect(readNews(writeNews(race).slice(0, n).buffer as ArrayBuffer).racers).toEqual([]);
});

test('whoever is out right at the start is not taken for somebody who is still on the way', () => {
  make(0);
  race.racers[2].outAt = 0;
  expect(read(race).racers.map((r) => r.outAt).slice(1, 4)).toEqual([null, 0, null]);
});

test('whoever watches sees the leader at once, stays with the one they pick, and never looks at a wreck', () => {
  make(8);
  const watch = new Watch();
  const [first, second, third] = race.standings;
  expect(watch.tick(race)).toBe(true);
  expect(watch.at).toBe(first.id);
  expect(watch.tick(race)).toBe(false);
  // Somebody who leads for only a moment does not get the picture.
  second.progress = first.progress + 500;
  race.step();
  expect([watch.tick(race), watch.at]).toEqual([false, first.id]);
  run(2.2);
  expect([watch.tick(race), watch.at]).toEqual([true, second.id]);
  expect([watch.next(race), watch.at]).toEqual([true, first.id]);
  run(3);
  expect([watch.tick(race), watch.at]).toEqual([false, first.id]);
  doom(race, first.id);
  race.step();
  expect([watch.tick(race), watch.at]).toEqual([true, second.id]);
  // From the last one it goes on to the first.
  for (let i = 0; i < 18; i++) watch.next(race);
  expect(watch.at).toBe(race.standings[18].id);
  watch.next(race);
  expect(watch.at).toBe(race.standings[0].id);
  // At the end the picture stays with whoever is there.
  third.finishedAt = race.time;
  doom(race, ...race.racers.filter((r) => r !== third).map((r) => r.id));
  race.step();
  expect([watch.tick(race), watch.at]).toEqual([true, third.id]);
  expect(watch.next(race)).toBe(false);
  third.finishedAt = null;
  third.outAt = race.time;
  watch.tick(race);
  expect(watch.at).toBeNull();
});
