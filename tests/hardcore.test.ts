import { afterEach, beforeAll, expect, test } from 'vitest';
import { earned } from '../src/garage';
import { address, readNews, writeNews } from '../src/net/wire';
import { hardcoreOf, SPARES, type Hardcore } from '../src/sim/hardcore';
import { mapsFor, trackOf, type MapId } from '../src/sim/maps';
import { racing } from '../src/sim/out';
import { BURN, DT, initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { v3 } from '../src/sim/vec';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);
let race: Race;
let game: Hardcore;
let on = false;
const end = (): void => {
  if (on) race.dispose();
  on = false;
};
afterEach(end);

/** Everybody but the people is far above the land, so that nobody gets in the way of a test. */
const make = (people: VehicleKind[] = ['jeep'], map: MapId = 'canyon', alone = true): Racer => {
  end();
  race = new Race(trackOf(map), people, 5, undefined, undefined, undefined, 'hardcore');
  on = true;
  game = hardcoreOf(race)!;
  if (alone) for (const r of race.racers.slice(people.length)) r.vehicle.body.setEnabled(false);
  while (race.time < 1.5) race.step();
  race.events = [];
  return race.racers[0];
};
const run = (seconds: number): RaceEvent[] => {
  race.events = [];
  for (let t = 0; t < seconds; t += DT) race.step();
  return race.events;
};
/** What happened to one of them, in the words of the events. */
const of = (events: RaceEvent[], id = 0): string[] => events.filter((e) => 'id' in e && e.id === id && ['spare', 'out', 'reset'].includes(e.type)).map((e) => e.type);
/** Puts them on the road, somewhere in the lap, without anything that counts as an accident. */
const home = (r: Racer): void => {
  const p = race.track.sampleAt(race.track.main, race.track.startS + 60);
  r.vehicle.place(v3(p.x, race.track.heightAt(p.x, p.z) + 1.1, p.z), Math.atan2(p.tx, p.tz), 0);
};
/** They lie in the lava in this step, wherever they are. */
const burn = (r: Racer): void => void (r.burn = DT);

test('people play it on every race map, and everybody starts with one spare wheel', () => {
  expect(mapsFor('hardcore').sort()).toEqual([...mapsFor('race')].sort());
  make();
  expect(race.racers.map((r) => game.spares(r))).toEqual(race.racers.map(() => 1));
  expect(SPARES).toBe(1);
  expect(race.pickups).not.toBeNull();
});

test.each(KINDS)('the first wreck of a %s costs the spare wheel, and the second one puts it out for good', (kind) => {
  const r = make([kind]);
  race.throwRider(r);
  expect(of(run(0.2))).toEqual(['spare']);
  expect([game.spares(r), game.last(r), r.outAt]).toEqual([0, true, null]);
  // They come back, and get a moment before anything counts again.
  expect(of(run(3))).toEqual(['reset']);
  home(r);
  run(8);
  expect(r.vehicle.crewed).toBe(true);
  race.throwRider(r);
  expect(of(run(0.1))).toEqual(['out']);
  expect([r.outAt === null, racing(r), game.last(r)]).toEqual([false, false, false]);
  expect(of(run(6))).toEqual([]);
  expect(r.gone).toBe(true);
});

test('lava costs a life like a wreck does', () => {
  const r = make();
  burn(r);
  expect(of(run(0.1))).toEqual(['spare']);
  run(BURN + 0.2);
  expect([r.burn, game.spares(r), r.outAt]).toEqual([0, 0, null]);
  home(r);
  run(8);
  burn(r);
  expect(of(run(0.1))).toEqual(['out']);
});

test('one accident costs one life, however much of it there is', () => {
  // Off the bike, and then the bike rolls into the lava.
  let r = make(['bike']);
  race.throwRider(r);
  run(0.6);
  burn(r);
  run(0.6);
  expect([game.spares(r), r.outAt]).toEqual([0, null]);
  // The other way round.
  r = make(['bike']);
  burn(r);
  run(0.5);
  race.throwRider(r);
  run(0.5);
  expect([game.spares(r), r.outAt]).toEqual([0, null]);
  // They press the button while they lie there.
  r = make();
  race.throwRider(r);
  run(0.3);
  race.reset(r);
  run(0.5);
  expect([game.spares(r), r.outAt]).toEqual([0, null]);
});

test('trouble right after a respawn costs nothing, and a while later it does', () => {
  const r = make();
  race.throwRider(r);
  while (r.ragdoll) race.step();
  run(0.3);
  expect(r.vehicle.ghost).toBe(true);
  burn(r);
  run(0.3);
  expect([game.spares(r), r.outAt]).toEqual([0, null]);
  while (r.burn) race.step();
  // The same again and again changes nothing.
  run(0.5);
  race.throwRider(r);
  run(0.5);
  expect(r.outAt).toBeNull();
});

test('being put back costs nothing, by the button or for being stuck', () => {
  const r = make();
  for (let i = 0; i < 4; i++) {
    race.reset(r);
    expect(r.wait).toBeGreaterThan(0);
    run(3);
  }
  expect([game.spares(r), r.falls]).toEqual([1, 0]);
  // They stand beside the road with the gas down.
  r.trouble = 99;
  expect(of(run(3))).toContain('reset');
  expect([game.spares(r), r.falls, r.outAt]).toEqual([1, 0, null]);
});

test('whoever has finished has nothing to lose any more', () => {
  const r = make();
  r.finishedAt = race.time;
  race.throwRider(r);
  run(1);
  expect([game.spares(r), r.outAt]).toEqual([1, null]);
});

test('the first over the line wins, and those who are out follow by how far they got', () => {
  make();
  const [a, b, c, d, ...others] = race.racers;
  for (const r of others) r.outAt = 1;
  others.forEach((r, i) => (r.progress = 10 + i));
  [a, b, c, d].forEach((r, i) => (r.progress = 500 + i * 100));
  // The one who got furthest went out first.
  Object.assign(d, { outAt: 2 });
  Object.assign(c, { outAt: 3 });
  Object.assign(b, { outAt: 4 });
  race.step();
  expect(race.standings.slice(0, 4).map((r) => r.id)).toEqual([0, 3, 2, 1]);
  expect(game.over).toBe(false);
  a.finishedAt = race.time;
  expect(game.over).toBe(true);
  // Nobody gets there: then it is whoever got furthest.
  a.finishedAt = null;
  a.outAt = race.time;
  race.step();
  expect([race.standings[0], race.settled]).toEqual([d, true]);
});

test('nobody can come into it once somebody is out', () => {
  const r = make();
  race.throwRider(r);
  run(0.2);
  expect(game.open).toBe(true);
  race.putOut(race.racers[4]);
  expect(game.open).toBe(false);
});

test('crashing out on purpose earns next to nothing, and the finish pays in full', () => {
  const r = make();
  const pay = (outAt: number | null, part: number, place: number): number => {
    Object.assign(r, { outAt, progress: race.goal * part });
    return earned(place, 0, 2, game.worth(r));
  };
  const worst = earned(20, 0, 2);
  expect(pay(10, -0.001, 20)).toBe(0);
  expect(pay(10, 0.04, 20)).toBeLessThanOrEqual(3);
  // Even with every stunt there is, a short race earns less in a minute than a bad long one.
  Object.assign(r, { outAt: 15, progress: race.goal * 0.05 });
  expect(earned(20, 10, 2, game.worth(r)) * 4).toBeLessThan(worst);
  expect(pay(200, 0.8, 9)).toBeGreaterThan(worst);
  expect(pay(null, 1, 1)).toBe(earned(1, 0, 2));
});

test('the news say how many are left, and only a page that was there sees a wheel fly off', () => {
  const r = make(['jeep', 'bike']);
  race.throwRider(r);
  run(0.1);
  const news = (): ReturnType<typeof readNews> => readNews(address(writeNews(race), 1, 2, 3).buffer as ArrayBuffer);
  const { said, racers } = news();
  expect(said).toEqual([0, ...race.racers.slice(1).map(() => 1)]);
  expect(racers.map((q) => q.moving.falls)).toEqual(race.racers.map((q) => q.falls));
  expect(racers[0].moving).toMatchObject({ falls: 1, armed: false, gold: false, ghost: false });
  const there = new Race(trackOf('canyon'), ['jeep', 'bike'], 5, undefined, undefined, undefined, 'hardcore');
  there.judge = false;
  const page = hardcoreOf(there)!;
  page.heed(said!);
  expect([page.spares(there.racers[0]), there.events.filter((e) => e.type === 'spare')]).toEqual([0, []]);
  page.heed([0, 0, ...said!.slice(2)]);
  expect(there.events.filter((e) => e.type === 'spare')).toMatchObject([{ id: 1, left: 0 }]);
  there.dispose();
});

test('a page only counts the accidents of its own vehicle, and the server takes the lives for them', () => {
  const r = make();
  race.judge = false;
  race.throwRider(r);
  run(0.2);
  expect([r.falls, game.spares(r), r.outAt]).toEqual([1, 1, null]);
  end();
  const far = make();
  far.remote = true;
  // The rider lies there, but the message that says so has the count as well.
  race.throwRider(far);
  run(0.2);
  expect([far.falls, game.spares(far)]).toEqual([0, 1]);
  far.falls = 1;
  run(0.05);
  expect(game.spares(far)).toBe(0);
  // The server goes on with the vehicle, and does not count the same accident once more.
  far.remote = false;
  run(1);
  expect([far.falls, far.outAt]).toEqual([1, null]);
  // A page that comes back with a count from before gives nobody a life and takes none.
  far.falls = 0;
  run(0.05);
  expect([game.spares(far), far.outAt]).toEqual([0, null]);
});

test('a bot without a spare stays further from the lava', () => {
  make(['jeep'], 'cauldron', false);
  const bot = race.racers[2];
  const wants = race['bots'];
  expect(wants['wary'](bot)).toBe(false);
  race.throwRider(bot);
  run(0.1);
  expect([game.wary(bot), wants['wary'](bot)]).toEqual([true, true]);
  // There is no lava in the canyon, so nobody holds back there.
  make(['jeep'], 'canyon', false);
  race.throwRider(race.racers[2]);
  run(0.1);
  expect(race['bots']['wary'](race.racers[2])).toBe(false);
});
