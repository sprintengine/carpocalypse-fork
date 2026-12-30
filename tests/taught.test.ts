import { beforeAll, expect, test, vi } from 'vitest';
import { teach } from '../server/brains';
import type { Bite } from '../src/sim/cast';
import type { Mode } from '../src/sim/maps';
import { initPhysics, type Race } from '../src/sim/race';
import { Friend, gap, HOME, Network, place } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(initPhysics);

/** Two friends in a race whose server has the nets, and which racers the nets have driven since the last look. */
async function online(bots: Bite = 'carnage', mode?: Mode) {
  const net = new Network();
  net.limits.teach = teach;
  const friends = (['jeep', 'bike'] as const).map((kind) => new Friend(net, HOME, kind, 'canyon', bots, mode));
  const [a, b] = friends;
  a.link.open();
  net.run(1);
  b.link.open(a.link.lobby!.code);
  net.run(1);
  a.link.go();
  net.run(0.5);
  for (const f of friends) f.link.ready();
  net.run(0.5);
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
  // The best add-ons of each character are on every page.
  expect(race.racers.slice(2).every((r) => r.vehicle.fit.body)).toBe(true);
  for (const f of [a, b]) {
    expect(f.race!.fits).toEqual(race.fits);
    const off = race.racers.map((r) => gap(r.vehicle.pos, place(f, r.id))).sort((x, y) => x - y);
    expect(off[10]).toBeLessThan(2);
  }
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

test.each([['easy', 'race'], ['carnage', 'last']] as const)('with %s bots in %s the server leaves the nets out', async (bots, mode) => {
  const { race } = await online(bots, mode);
  expect(race.taught).toBeNull();
});
