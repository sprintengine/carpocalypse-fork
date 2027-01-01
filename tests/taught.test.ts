import { beforeAll, expect, onTestFinished, test, vi } from 'vitest';
import { teach } from '../server/brains';
import type { Bite } from '../src/sim/cast';
import type { MapId, Mode } from '../src/sim/maps';
import { Net } from '../src/learned/driver';
import { REAL_GAMES } from '../src/sim/real';
import { initPhysics, type Race } from '../src/sim/race';
import { Friend, gap, HOME, Network, place } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(initPhysics);

/** Two friends in a race whose server has the nets, and which racers the nets have driven since the last look. */
async function online(bots: Bite = 'carnage', mode?: Mode, map: MapId = mode === 'flags' ? 'ember' : 'canyon') {
  const net = new Network();
  net.limits.teach = teach;
  const friends = (['jeep', 'bike'] as const).map((kind) => new Friend(net, HOME, kind, map, bots, mode));
  const [a, b] = friends;
  a.link.open();
  net.run(1);
  b.link.open(a.link.lobby!.code);
  net.run(1);
  for (const f of friends) f.link.ready();
  net.run(5.5);
  const race = [...net.rooms.values()][0]['race'] as Race;
  // The nets come in while the race waits to start.
  await new Promise((done) => setTimeout(done, 500));
  const driven = new Set<number>();
  const taught = race.taught;
  if (taught) race.taught = (r) => taught(r) && !!driven.add(r.id);
  const look = (seconds: number): Set<number> => {
    driven.clear();
    net.run(seconds);
    return new Set(driven);
  };
  return { net, a, b, race, look };
}

test('in an online race on carnage the nets drive the bots and nobody else, and every page sees them where they are', async () => {
  const { a, b, race, look } = await online();
  look(4);
  const drove = look(12);
  expect([...drove].sort((x, y) => x - y)).toEqual(race.racers.filter((r) => r.bot).map((r) => r.id));
  expect(drove.size).toBe(18);
  // The best add-ons of each character are on every page. For some of them no tyres or no body are the best.
  expect(race.racers.slice(2).every((r) => Object.values(r.vehicle.fit).some(Boolean))).toBe(true);
  for (const f of [a, b]) {
    expect(f.race!.fits).toEqual(race.fits);
    const off = race.racers.map((r) => gap(r.vehicle.pos, place(f, r.id))).sort((x, y) => x - y);
    expect(off[10]).toBeLessThan(2);
  }
});

test('on hard the nets drive as well, with the same add-ons as in carnage, but hold back where they have no weaker car', async () => {
  // A race has the realistic cars, and those of the bots are weaker there.
  const games = [...REAL_GAMES];
  REAL_GAMES.clear();
  onTestFinished(() => games.forEach((g) => void REAL_GAMES.add(g)));
  const { race, look } = await online('hard');
  look(4);
  expect(look(3).size).toBe(18);
  const wild = await online('carnage');
  expect(race.fits.slice(2).every((fit) => fit.body)).toBe(true);
  expect(race.fits).toEqual(wild.race.fits);
  // On a straight nobody lifts off, however fast they are. In a corner they take less gas, and they save half of their boost.
  const r = race.racers.find((o) => o.bot && o.vehicle.kind === 'jeep')!;
  const { vmax } = r.vehicle.spec;
  const seen = (wheel: number, speed: number, fuel: number) => {
    vi.spyOn(Net.prototype, 'run').mockReturnValue(Float32Array.from([wheel, 1, -1, 1, -1, -1]));
    race['bots']['leap'] = () => null;
    r.fuel = fuel;
    Object.defineProperty(r.vehicle, 'speed', { configurable: true, get: () => speed });
    // Each of them decides in one of four steps.
    for (let i = 0; i < 4; i++) {
      race.time += 1 / 60;
      race.taught!(r);
    }
    vi.restoreAllMocks();
    return { ...r.controls };
  };
  expect(seen(0, vmax * 1.1, 0.9)).toMatchObject({ throttle: 1, boost: true, brake: 0 });
  expect(seen(0, vmax * 0.99, 0.4)).toMatchObject({ throttle: 1, boost: false });
  const corner = seen(0.5, vmax * 0.8, 0.9);
  expect(corner).toMatchObject({ boost: false, brake: 0 });
  expect(corner.throttle).toBeLessThan(1);
  // Slowly up a hill they need all of it.
  expect(seen(0.5, 8, 0.9)).toMatchObject({ throttle: 1 });
});

test('a net takes over from whoever leaves, and lets go when somebody jumps in', async () => {
  const { net, a, b, race, look } = await online();
  look(6);
  const was = b.you;
  b.link.back();
  look(1);
  const without = look(3);
  expect(without.has(was)).toBe(true);
  expect(without.has(a.you)).toBe(false);
  const from = race.racers[was].progress;
  look(5);
  expect(race.racers[was].progress).toBeGreaterThan(from + 30);
  // Somebody new comes with the code while the race is on, and takes the place of a bot.
  const c = new Friend(net, HOME, 'truck');
  c.link.open(a.link.lobby!.code);
  look(1);
  c.link.jump();
  look(2);
  const now = look(3);
  expect(c.race).not.toBeNull();
  expect(now.has(c.you)).toBe(false);
  expect(now.size).toBe(18);
  expect(gap(race.racers[c.you].vehicle.pos, place(c, c.you))).toBeLessThan(4);
});

test.each([['easy', 'race'], ['medium', 'race'], ['carnage', 'flags']] as const)('with %s bots in %s the server leaves the nets out', async (bots, mode) => {
  const { race } = await online(bots, mode);
  expect(race.taught).toBeNull();
});

test('in Last One Rolling the nets drive the bots that are left', async () => {
  const { race, look } = await online('carnage', 'last');
  look(4);
  expect(look(3).size).toBe(18);
  // They go on until the first one has blown up. A second one could be the other friend, and with both of them out the race would end.
  look(34);
  const gone = race.racers.filter((r) => r.outAt !== null);
  expect(gone.length).toBeGreaterThan(0);
  const drove = look(1);
  expect(drove.size).toBeGreaterThan(0);
  expect(gone.some((r) => drove.has(r.id))).toBe(false);
});

test('in Hardcore the nets drive on every map', async () => {
  const { look } = await online('carnage', 'hardcore');
  look(6);
  expect(look(1).size).toBe(18);
  const wild = await online('carnage', 'hardcore', 'jungle');
  wild.look(7);
  expect(wild.race.time).toBeGreaterThan(0);
  expect(wild.look(1).size).toBe(18);
});

test('in Convoy the nets drive the bots of all four teams', async () => {
  const { look } = await online('hard', 'convoy');
  look(4);
  expect(look(3).size).toBe(18);
});

test('in a Tanker Heist one net corrects all the bots on hard, and nobody does on medium', async () => {
  const { race, look } = await online('hard', 'heist', 'scrapyard');
  look(8);
  expect(race.time).toBeGreaterThan(0);
  expect(look(1).size).toBe(race.racers.filter((r) => r.bot).length);
  expect((await online('medium', 'heist', 'scrapyard')).race.taught).toBeNull();
});
