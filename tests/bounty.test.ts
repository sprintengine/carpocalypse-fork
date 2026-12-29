import { afterEach, beforeAll, expect, test } from 'vitest';
import { address, readNews, writeNews } from '../src/net/wire';
import { beaten, rivalOf } from '../src/rival';
import { BOUNTY } from '../src/sim/bounty';
import { mapsFor, trackOf, type Mode } from '../src/sim/maps';
import { DT, initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { pair } from './pair';

beforeAll(initPhysics);
let race: Race;
afterEach(() => race.dispose());

const make = (mode: Mode = 'race', people = 1): Race => (race = new Race(trackOf(mapsFor(mode)[0]), Array.from({ length: people }, () => 'jeep' as const), 5, undefined, undefined, undefined, mode));
/** One step, and what happened in it. */
const step = (on = race): RaceEvent[] => {
  on.events = [];
  on.step();
  return on.events.filter((e) => e.type === 'wanted' || e.type === 'bounty');
};
const wreck = (r: Racer, by: Racer): RaceEvent[] => {
  race.bounty!.wrong(r, by);
  race.throwRider(r);
  return step();
};
const news = (): ReturnType<typeof readNews> => readNews(address(writeNews(race), 1, 2, 3).buffer as ArrayBuffer);

test('whoever wrecks two others has a price on their head, and whoever wrecks them gets it', () => {
  make();
  const [a, b, c, d, e] = race.racers;
  expect(wreck(c, a)).toEqual([]);
  expect(race.bounty!.wanted).toBeNull();
  expect(wreck(d, a)).toEqual([{ type: 'wanted', id: a.id, dollars: 2 * BOUNTY.each }]);
  // Somebody else who has wrecked no more than that does not take it over.
  expect(wreck(e, b)).toEqual([]);
  expect(wreck(a, b)).toEqual([{ type: 'bounty', id: b.id, whom: a.id, dollars: 2 * BOUNTY.each }, { type: 'wanted', id: b.id, dollars: 2 * BOUNTY.each }]);
  expect(race.bounty!.earned(b.id)).toBe(2 * BOUNTY.each);
  expect(race.bounty!.of(a.id)).toEqual({ wrecks: 0, purse: 0, wanted: false });
});

test('a wreck belongs to nobody when the last hit was long ago, or when nobody hit them', () => {
  make();
  const [a, b, c] = race.racers;
  race.bounty!.wrong(b, a);
  race.throwRider(c);
  step();
  race.time += BOUNTY.blame + DT;
  race.throwRider(b);
  step();
  expect(race.bounty!.of(a.id).wrecks).toBe(0);
});

test('whoever is put out by the rules, or has finished, was wrecked by nobody', () => {
  make('last');
  const [a, b, c] = race.racers;
  race.bounty!.wrong(b, a);
  b.outAt = race.time;
  race.throwRider(b);
  c.finishedAt = race.time;
  wreck(c, a);
  expect(race.bounty!.of(a.id).wrecks).toBe(0);
});

test('whoever takes over a vehicle does not get what was done with it before', () => {
  make();
  const [a, b, c, d] = race.racers;
  wreck(c, a);
  wreck(d, a);
  wreck(a, b);
  race.bounty!.anew(b.id);
  expect(race.bounty!.of(b.id)).toEqual({ wrecks: 0, purse: 0, wanted: false });
  expect(race.bounty!.wanted).toBeNull();
});

test('a bomb and a missile count for whoever sent them, also against somebody at another computer', () => {
  make();
  const [a, b] = race.racers;
  b.remote = true;
  race.bombs.blast(b.vehicle.pos, a, b, 1, 6, 1);
  race.throwRider(b);
  step();
  expect(race.bounty!.of(a.id).wrecks).toBe(1);
});

test('whoever drives into somebody has nobody else to blame', () => {
  const { a, b, race: road, run } = pair('bike', 'truck', 14, 27);
  race = road;
  b.vehicle.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  b.controls = { throttle: 0, brake: 1, steer: 0, handbrake: true };
  const blamed = new Set<number>();
  let hit = false;
  run(1.5, () => {
    Object.assign(b.controls, { throttle: 0, brake: 1 });
    hit ||= a.vehicle.impact > 4 && b.vehicle.impact > 0.5;
    for (const r of [a, b]) if (r.vehicle.impact > 1 && road.damage.culprit(r)) blamed.add(road.damage.culprit(r)!.id);
  });
  expect(hit).toBe(true);
  expect([...blamed].every((id) => id === a.id)).toBe(true);
});

test('whoever has finished is not wanted any more, and gets nothing more', () => {
  make();
  const [a, b, c, d, e] = race.racers;
  wreck(c, a);
  wreck(d, a);
  a.finishedAt = race.time;
  step();
  expect(race.bounty!.wanted).toBeNull();
  b.finishedAt = race.time;
  wreck(e, b);
  expect(race.bounty!.of(b.id).wrecks).toBe(0);
});

test('the others hear who is wanted and who got the money, once', () => {
  make();
  const [a, b, c, d] = race.racers;
  const page = new Race(race.track, ['jeep'], 5);
  page.judge = false;
  const hear = (fresh = false): RaceEvent[] => {
    page.events = [];
    page.bounty!.hear(news().racers.map((r) => r.hunted), fresh);
    return page.events;
  };
  wreck(c, a);
  wreck(d, a);
  expect(news().racers.map((r) => r.place)).toEqual(race.racers.map((r) => r.place));
  expect(hear()).toEqual([{ type: 'wanted', id: a.id, dollars: 2 * BOUNTY.each }]);
  expect(hear()).toEqual([]);
  wreck(a, b);
  expect(hear()).toEqual([{ type: 'bounty', id: b.id, whom: a.id, dollars: 2 * BOUNTY.each }]);
  expect(page.bounty!.wanted).toBeNull();
  wreck(race.racers[7], b);
  // A page that was away hears no old news, but knows how things stand.
  expect(hear(true)).toEqual([]);
  expect(page.bounty!.wanted).toBe(b.id);
  expect(page.bounty!.price).toBe(race.bounty!.price);
  page.dispose();
});

test.each(['flags', 'hill', 'infected', 'convoy', 'heist'] as const)('there are no bounties and no rivals in %s', (mode) => {
  make(mode);
  expect(race.bounty).toBeNull();
  expect(rivalOf(race, 0, 5)).toBeNull();
});

test('everybody gets a rival, who is another one from race to race and never yourself', () => {
  make('race', 3);
  const all = Array.from({ length: 60 }, (_, seed) => rivalOf(race, 1, seed)!);
  expect(all).not.toContain(1);
  expect(all.filter((id) => id < 3).length).toBeGreaterThan(15);
  expect(new Set(all).size).toBeGreaterThan(12);
  expect(rivalOf(race, 1, 9)).toBe(rivalOf(race, 1, 9));
});

test('the rival is beaten when they come in later, or are still on the road', () => {
  make();
  const [me, other] = race.racers;
  Object.assign(me, { place: 4 });
  Object.assign(other, { place: 9 });
  expect(beaten(race, 0, 1)).toBe(false);
  me.finishedAt = 100;
  expect(beaten(race, 0, 1)).toBe(true);
  other.place = 3;
  expect(beaten(race, 0, 1)).toBe(false);
  expect(beaten(race, 0, null)).toBe(false);
});
