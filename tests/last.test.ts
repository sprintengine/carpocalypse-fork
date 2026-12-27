import { afterEach, beforeAll, expect, test } from 'vitest';
import { earned } from '../src/garage';
import { beatOf } from '../src/lasthud';
import { address, readNews, writeNews } from '../src/net/wire';
import { MAPS, mapsFor, trackOf, type MapId } from '../src/sim/maps';
import { FUSE, lastOf, type Last } from '../src/sim/last';
import { racing } from '../src/sim/out';
import { DT, initPhysics, Race, type Racer } from '../src/sim/race';
import { PACE, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);
let race: Race;
/** Whether a race is there that has not been taken away yet. */
let on = false;
const end = (): void => {
  if (on) race.dispose();
  on = false;
};
afterEach(end);

const make = (until = 0, people: VehicleKind[] = ['jeep'], map: MapId = 'canyon', bite: 'easy' | 'carnage' = 'carnage'): Last => {
  race = new Race(trackOf(map), people, 5, undefined, undefined, bite, 'last');
  on = true;
  to(until);
  return lastOf(race)!;
};
/** Lets the race go on until its clock says this. */
const to = (time: number): void => {
  while (race.time < time - DT / 2) race.step();
  race.events = [];
};
const left = (): Racer[] => race.racers.filter(racing);
/** Whoever has come least far, who need not be the one with the last place in this very step. */
const least = (): Racer => left().reduce((a, r) => (r.progress < a.progress ? r : a));
/** Everybody stands still where they are, so that only what the test does to their progress counts. */
const calm = (): void => race.racers.forEach((r) => {
  r.bot = false;
  r.vehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  r.vehicle.body.setEnabled(false);
});

test('people play it on every map with laps, and on no other', () => {
  expect(mapsFor('last')).toEqual(['canyon', 'cauldron', 'jungle']);
  for (const id of mapsFor('last')) expect([trackOf(id).round, !!MAPS[id].skulls]).toEqual([true, true]);
});

test('whoever is last goes after 30 seconds, then one every 12, and the one who is left has won', () => {
  const game = make();
  const gone: number[] = [];
  const at: number[] = [];
  while (!game.over && race.time < 400 * PACE) {
    const doomed = least();
    race.events = [];
    race.step();
    for (const e of race.events) if (e.type === 'out') {
      // They may have been passed in this very step.
      const r = race.racers[e.id];
      expect(left().every((o) => o.progress >= r.progress - 1)).toBe(true);
      expect(Math.abs(doomed.progress - r.progress)).toBeLessThan(1);
      gone.push(e.id);
      at.push(race.time / PACE);
    }
  }
  expect(gone).toHaveLength(19);
  at.forEach((t, i) => expect(Math.abs(t - (30 + i * 12))).toBeLessThan(0.5));
  const [winner] = race.standings;
  expect(winner.finishedAt).toBeCloseTo(race.time);
  expect(winner.outAt).toBeNull();
  expect(gone).not.toContain(winner.id);
  // The first one to go comes last.
  expect(race.standings.slice(1).map((r) => r.id)).toEqual([...gone].reverse());
  expect([game.marked, race.settled, race.standings.map((r) => r.place)]).toEqual([null, true, race.racers.map((_, i) => i + 1)]);
  // Nothing more happens after that.
  const { finishedAt } = winner;
  for (let t = 0; t < FUSE.each * 1.5; t += DT) race.step();
  expect([winner.finishedAt, winner.outAt, race.standings[0]]).toEqual([finishedAt, null, winner]);
});

test('the moment when the clock reaches zero decides, however often two of them change places before that', () => {
  const game = make(FUSE.first - 2);
  calm();
  const [a, b, ...others] = race.racers;
  for (const r of others) r.progress = 900;
  let [slow, fast] = [a, b];
  let marked: Racer | null = null;
  while (left().length === 20) {
    marked = game.marked;
    [slow, fast] = [fast, slow];
    [slow.progress, fast.progress] = [500, 501];
    race.step();
    if (left().length === 20) expect(game.marked).toBe(slow);
  }
  // Until this very step the bomb was on the other one, who has just got past.
  expect(marked).toBe(fast);
  expect([fast.outAt, slow.outAt === null]).toEqual([null, false]);
  expect(race.time - FUSE.first).toBeLessThan(DT * 1.5);
  expect(game.marked).toBe(fast);
  expect(game.fuse).toBeGreaterThan(FUSE.each - 0.1);
});

test('nobody goes for falling into the lava, and nobody is safe for lying in it, for waiting or for being a wreck', () => {
  const game = make(FUSE.first - 1, ['jeep'], 'cauldron');
  calm();
  const [a, b, c, d, ...others] = race.racers;
  for (const r of others) r.progress = 900;
  // This one burns far in front, and stays in it.
  others[0].burn = 0.1;
  Object.assign(a, { progress: 100, wait: 1.5 });
  Object.assign(b, { progress: 200, burn: 0.1 });
  c.progress = 300;
  d.progress = 400;
  const goes = (r: Racer): void => {
    to(race.time + game.fuse + DT);
    expect(r.outAt).not.toBeNull();
    expect(race.racers.filter((o) => o.outAt !== null).length).toBe(++count);
  };
  let count = 0;
  goes(a);
  Object.assign(b, { progress: 200, burn: 0.1 });
  goes(b);
  c.progress = 300;
  race.throwRider(c);
  goes(c);
  expect(others[0].outAt).toBeNull();
});

test('being lapped changes nothing', () => {
  const game = make(FUSE.first - 1);
  calm();
  const { length } = race.track;
  // The last one is on the same stretch as the leader, and even a little ahead of them there.
  race.racers.forEach((r, i) => (r.progress = 600 + length * (i ? 1 : 0) + i * 5));
  const [slow, ...others] = race.racers;
  slow.progress = 700;
  race.step();
  expect(game.marked).toBe(slow);
  to(FUSE.first + DT);
  expect(slow.outAt).not.toBeNull();
  expect(others.every((r) => r.outAt === null)).toBe(true);
});

test('only the computer that judges puts anybody out, and the clock of the others waits at zero until they hear of it', () => {
  const game = make(FUSE.first - 1);
  race.judge = false;
  to(FUSE.first + 2);
  expect([left().length, game.fuse]).toEqual([20, 0]);
  // The clock follows from when the last one went, and never from how many times it has run.
  race.racers[7].outAt = FUSE.first;
  race.step();
  expect(game.fuse).toBeCloseTo(FUSE.each - 2 - DT, 3);
  // After a long silence this page goes on alone. They must not all go at once.
  to(FUSE.first + 60);
  race.judge = true;
  race.step();
  race.step();
  expect(left()).toHaveLength(18);
  expect(game.fuse).toBeGreaterThan(FUSE.each - 0.1);
});

test('nothing but the clock travels, and it is the same on the other side', () => {
  const game = make(FUSE.first + 3);
  expect(game.said).toEqual([]);
  const news = readNews(address(writeNews(race), 1, 2, 3).buffer as ArrayBuffer);
  const there = new Race(trackOf('canyon'), ['jeep'], 5, undefined, undefined, undefined, 'last');
  there.judge = false;
  there.time = news.time;
  news.racers.forEach(({ outAt, finishedAt, place }, i) => Object.assign(there.racers[i], { outAt, finishedAt, place }));
  expect(lastOf(there)!.fuse).toBeCloseTo(game.fuse, 3);
  expect(lastOf(there)!.marked?.id).toBe(game.marked!.id);
  there.dispose();
});

test('the bomb throws them into the air, but nobody who has just come sees that again', () => {
  make(FUSE.first - 0.5);
  const doomed = least();
  const up = doomed.vehicle.pos.y;
  let high = -Infinity;
  while (race.time < FUSE.first + 1) {
    race.step();
    const out = race.racers.find((r) => r.outAt !== null);
    if (out) high = Math.max(high, out.vehicle.pos.y - (out === doomed ? up : out.vehicle.pos.y - 9));
  }
  expect(high).toBeGreaterThan(1.5);
  race.racers[4].outAt = race.time - 2;
  const before = race.racers[4].vehicle.body.linvel().y;
  race.step();
  expect(race.racers[4].vehicle.body.linvel().y).toBeLessThan(before + 3);
});

test('nobody can come into it when the first one is about to go, or after that', () => {
  const game = make(5);
  expect(game.open).toBe(true);
  to(FUSE.first - 3 * PACE);
  expect(game.open).toBe(false);
  to(FUSE.first + 1);
  expect(game.open).toBe(false);
});

test('the last bot uses its boost early, and those just ahead stay in front of it, but not in an easy game', () => {
  const game = make(FUSE.first - 5);
  const tail = race.standings.at(-1)!;
  const [far, second] = [race.standings[3], race.standings.at(-2)!];
  second.progress = tail.progress + 20;
  expect(game.bars(second)).toBe(tail);
  second.progress = tail.progress + 80;
  expect(game.bars(second)).toBeNull();
  expect([game.bars(tail), game.bars(far)]).toEqual([null, null]);
  end();
  const easy = make(FUSE.first - 5, ['jeep'], 'canyon', 'easy');
  race.standings.at(-2)!.progress = race.standings.at(-1)!.progress + 20;
  expect(easy.bars(race.standings.at(-2)!)).toBeNull();
});

test('going out at once pays less than a bad place in a race, and lasting until the middle pays in full', () => {
  const game = make(2);
  const [me] = race.racers;
  const pay = (outAt: number | null, place: number): number => {
    me.outAt = outAt;
    return earned(place, 0, 2, game.worth(me));
  };
  const worst = earned(20, 0, 2);
  expect(pay(FUSE.first, 20)).toBeLessThan(worst / 2);
  // No faster than somebody who comes last in race after race, with a while for each start.
  expect(pay(FUSE.first, 20) / 45).toBeLessThan((worst / 240) * 1.5);
  expect(pay(FUSE.first + 8 * FUSE.each, 12)).toBe(earned(12, 0, 2));
  expect(pay(null, 1)).toBe(earned(1, 0, 2));
});

test('the beeps get faster all the way to the end', () => {
  const beats = [30, 12, 9, 6, 3, 1, 0].map(beatOf);
  expect(beats[0]).toBe(1);
  expect([...beats].sort((a, b) => b - a)).toEqual(beats);
  expect(beatOf(3)).toBeLessThan(beatOf(9) / 2);
  expect(beatOf(0)).toBeGreaterThan(0.1);
});
