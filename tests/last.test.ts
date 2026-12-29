import { afterEach, beforeAll, expect, test } from 'vitest';
import { earned } from '../src/garage';
import { Alarm, beatOf } from '../src/alarm';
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
/** Everybody stands still on their road, so that nobody is put back and only what the test does to their progress counts. */
const calm = (): void => race.racers.forEach((r) => {
  r.bot = false;
  const { x, y, z } = race.track.sampleAt(r.route, r.s);
  r.vehicle.place({ x, y: y + 1, z }, 0, 0);
  r.vehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  r.vehicle.body.setEnabled(false);
});

/** Those who are driving on their road when everybody stops. Whoever is being put back just then still moves along it a little. */
const steady = (): Racer[] => race.racers.filter((r) => !r.ragdoll && !r.burn && !r.wait && r.vehicle.crewed && r.offTrack < -1);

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
      // They may have been passed in this very step. The road is measured in pieces of two metres, so two of them can be level before it.
      const r = race.racers[e.id];
      expect(left().every((o) => o.progress >= r.progress - 1)).toBe(true);
      expect(Math.abs(doomed.progress - r.progress)).toBeLessThanOrEqual(2);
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
  const [a, b] = steady();
  calm();
  for (const r of race.racers) r.progress = 900;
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

test('when two are level at zero, the one with the bomb goes', () => {
  for (const wears of [0, 1]) {
    const game = make(FUSE.first - 1);
    const two = steady();
    calm();
    for (const r of race.racers) r.progress = 900;
    const [slow, fast] = [two[wears], two[1 - wears]];
    [slow.progress, fast.progress] = [500, 501];
    to(FUSE.first - DT);
    expect(game.marked).toBe(slow);
    fast.progress = 500;
    let wearer = game.marked;
    while (left().length === 20) {
      wearer = game.marked;
      race.step();
    }
    expect(wearer).toBe(slow);
    expect([slow.outAt === null, fast.outAt]).toEqual([false, null]);
    end();
  }
});

/** What a player sees of the alarm for so many seconds, while `before` decides in every frame what goes on. */
const watch = (alarm: Alarm, seconds: number, before: (frame: number) => void): { beeps: number; on: boolean[]; edge: number[]; shown: (Racer | null)[] } => {
  const seen = { beeps: 0, on: [] as boolean[], edge: [] as number[], shown: [] as (Racer | null)[] };
  for (let i = 0; i < seconds * 60; i++) {
    before(i);
    if (alarm.tick(1 / 60, race.racers[0])) seen.beeps++;
    seen.on.push(alarm.mine);
    seen.edge.push(alarm.edge);
    seen.shown.push(alarm.shown);
  }
  return seen;
};
/** Gives the last place to one of two, without a step of the race. */
const lastIs = (r: Racer): void => {
  const at = race.racers.find((o) => o.place === 20)!;
  [r.place, at.place] = [at.place, r.place];
};

test('two who change places many times a second see one steady alarm each, and the bomb does not jump', () => {
  const game = make(FUSE.first - 12);
  const [me, other] = race.racers;
  lastIs(other);
  const alarm = new Alarm(game);
  expect(watch(alarm, 0.5, () => {}).on).not.toContain(true);
  // Fifteen changes a second, with the clock at 12, where there is a beep every second.
  const seen = watch(alarm, 3, (i) => lastIs(i % 8 < 4 ? me : other));
  expect(seen.on).not.toContain(false);
  expect(seen.beeps).toBeLessThanOrEqual(4);
  expect(new Set(seen.shown)).toEqual(new Set([me]));
  // Once they are past for good, it goes off after a moment.
  const after = watch(alarm, 1, () => lastIs(other));
  const off = after.on.indexOf(false) / 60;
  expect(off).toBeGreaterThan(0.25);
  expect(off).toBeLessThan(0.4);
  expect([after.shown.at(-1), after.edge.at(-1)]).toEqual([other, 0]);
});

test('the edge of the screen never flashes more than three times a second, whatever the two of them do', () => {
  const game = make(FUSE.first - 12);
  const [me, other] = race.racers;
  for (const still of [12, 8, 5.5, 4, 2, 0.5]) {
    race.time = FUSE.first - still * PACE;
    for (const every of [2, 5, 11, 20, 23, 26, 30, 45]) {
      const { edge } = watch(new Alarm(game), 6, (i) => lastIs(Math.floor(i / every) % 2 ? me : other));
      for (let i = 1; i < edge.length; i++) expect(Math.abs(edge[i] - edge[i - 1])).toBeLessThan(0.07);
      // A flash goes up and down again by a tenth or more.
      let [turns, way, top] = [0, 1, 0];
      for (const e of edge) {
        if ((e - top) * way > 0) top = e;
        else if (Math.abs(e - top) >= 0.1) [turns, way, top] = [turns + 1, -way, e];
      }
      expect(turns / 2 / 6).toBeLessThanOrEqual(3);
    }
  }
});

test('the alarm goes silent when the server does, and comes back with the next news', () => {
  const game = make(FUSE.first - 1);
  const [me] = race.racers;
  race.judge = false;
  to(FUSE.first + DT);
  lastIs(me);
  const alarm = new Alarm(game);
  expect(game.fuse).toBe(0);
  expect(watch(alarm, 0.9, () => {}).on).not.toContain(false);
  watch(alarm, 0.5, () => {});
  const { beeps, on, edge } = watch(alarm, 60, () => {});
  expect([beeps, on.includes(true), Math.max(...edge)]).toEqual([0, false, 0]);
  // Somebody else has gone, and this player is still last.
  race.standings[4].outAt = race.time;
  const back = watch(alarm, 1, () => {});
  expect([back.on.includes(false), back.beeps > 0]).toEqual([false, true]);
});
