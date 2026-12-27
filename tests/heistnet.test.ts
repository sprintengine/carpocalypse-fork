import { beforeAll, expect, test, vi } from 'vitest';
import type { Room } from '../src/net/room';
import { HEIST, heistOf, type Heist } from '../src/sim/heist';
import { initPhysics, type Race } from '../src/sim/race';
import { Friend, gap, HOME, MOBILE, Network, place, racing, WIFI } from './network';

vi.setConfig({ testTimeout: 180_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

const roomOf = (net: Network): Room => [...net.rooms.values()][0];
const serverOf = (net: Network): Race => roomOf(net)['race']!;
const start = (n = 2) => racing([HOME, WIFI, MOBILE].slice(0, n), 'scrapyard', undefined, 'heist');
const rules = (race: Race): Heist => heistOf(race)!;
/** What everybody has to see alike. */
const seen = (race: Race): unknown => {
  const { round, driver, how, passed, points, health } = rules(race);
  return { round, driver, how, passed, health: Math.ceil(health), points: points.map(Math.round), kinds: race.racers.map((r) => r.vehicle.kind) };
};
const agree = (net: Network, ...friends: Friend[]): void => {
  const server = serverOf(net);
  // The news about a hit take a moment.
  for (let i = 0; i < 40 && friends.some(({ race }) => JSON.stringify(seen(race!)) !== JSON.stringify(seen(server))); i++) net.run(0.05);
  for (const { race } of friends) expect(seen(race!)).toEqual(seen(server));
};
const near = (net: Network, ...friends: Friend[]): void => {
  const server = serverOf(net);
  for (const f of friends) for (const o of friends) expect(gap(place(f, o.you), server.racers[o.you].vehicle.pos)).toBeLessThan(8);
};
const drives = (f: Friend): boolean => rules(f.race!).driver === f.you;
const until = (net: Network, seconds: number, done: () => boolean): void => {
  for (let i = 0; i < seconds * 5 && !done(); i++) net.run(0.2);
  expect(done()).toBe(true);
};
/** The server ends this round, and everybody gets to the next one. */
const next = (net: Network, how: 'late' | 'blown' | 'home' = 'late'): void => {
  const game = rules(serverOf(net));
  const { round } = game;
  if (game.ended === null) game['end'](how);
  until(net, HEIST.rest + 3, () => game.round > round);
  net.run(1);
};

test('three rounds have the same tanker, health, points and vehicles on every screen, and people drive it', () => {
  const { net, friends } = start(3);
  const drove: number[] = [];
  for (let round = 1; round <= HEIST.rounds; round++) {
    net.run(9);
    agree(net, ...friends);
    near(net, ...friends);
    expect(rules(serverOf(net)).round).toBe(round);
    drove.push(rules(serverOf(net)).driver);
    if (round < HEIST.rounds) next(net, round === 1 ? 'blown' : 'home');
  }
  expect(drove.sort()).toEqual(friends.map((f) => f.you).sort());
});

test('when the driver leaves, a bot drives the tanker on, and nobody else gets it', () => {
  const { net, friends } = start(2);
  net.run(6);
  const server = serverOf(net);
  const game = rules(server);
  const [driver] = friends.filter(drives);
  const [other] = friends.filter((f) => !drives(f));
  expect(server.racers[driver.you].remote).toBe(true);
  const from = server.racers[driver.you].progress;
  driver.link.back();
  net.run(8);
  expect([game.round, game.driver, server.racers[game.driver].remote]).toEqual([1, driver.you, false]);
  expect(server.racers[game.driver].progress).toBeGreaterThan(from + 40);
  agree(net, other);
  // They can come back to it.
  driver.race = null;
  driver.link.jump();
  net.run(2);
  expect(driver.you).toBe(game.driver);
  agree(net, driver, other);
});

test('a bot drives the tanker on while its driver has no connection, and they get it back', () => {
  const { net, friends } = start(2);
  net.run(6);
  const server = serverOf(net);
  const [driver] = friends.filter(drives);
  driver.dead = true;
  net.run(5);
  expect(server.racers[driver.you].remote).toBe(false);
  driver.dead = false;
  driver.link.wake();
  net.run(4);
  expect(server.racers[driver.you].remote).toBe(true);
  agree(net, ...friends);
  near(net, ...friends);
});

test('whoever comes late attacks, starts with no points, and can still drive the tanker', () => {
  const { net, friends } = start(1);
  net.run(12);
  const server = serverOf(net);
  const game = rules(server);
  for (const r of server.racers) if (r.id !== game.driver) game.points[r.id] = 40;
  const late = new Friend(net, WIFI, 'bike', 'scrapyard', undefined, 'heist');
  late.link.open(friends[0].link.lobby!.code);
  net.run(1);
  // The tanker has been hit already, and that is no news for whoever comes in: until they know about it, their page must not take it for a whole one.
  game.health = 300;
  const before: number[] = [];
  late.link.jump();
  net.run(1, () => late.race && !rules(late.race).known && before.push(rules(late.race).whole));
  expect(before.length).toBeGreaterThan(0);
  expect(rules(late.race!).known).toBe(true);
  expect(rules(late.race!).whole).toBeLessThan(0.5);
  expect(late.race).not.toBeNull();
  expect(late.you).not.toBe(game.driver);
  expect(game.points[late.you]).toBeLessThan(40);
  agree(net, ...friends, late);
  next(net);
  expect(game.driver).toBe(late.you);
  agree(net, ...friends, late);
});

test('somebody who comes while a bot drives does not get the tanker, also when others have left theirs behind', () => {
  const { net, friends } = start(2);
  net.run(4);
  const game = rules(serverOf(net));
  const [driver] = friends.filter(drives);
  const [other] = friends.filter((f) => !drives(f));
  driver.link.leave();
  net.run(1);
  const late = new Friend(net, HOME, 'jeep', 'scrapyard', undefined, 'heist');
  late.link.open(other.link.lobby!.code);
  net.run(1);
  late.link.jump();
  net.run(1);
  expect(late.race).not.toBeNull();
  expect(late.you).not.toBe(game.driver);
  agree(net, other, late);
});

test('a page that was hidden while a round changed is in the right vehicle afterwards', () => {
  const { net, friends } = start(2);
  net.run(5);
  const [away] = friends.filter((f) => !drives(f));
  rules(serverOf(net))['end']('blown');
  net.run(HEIST.rest - 0.5);
  away.hidden = true;
  next(net);
  net.run(3);
  away.hidden = false;
  net.run(3);
  expect(rules(serverOf(net)).driver).toBe(away.you);
  expect(away.race!.racers[away.you].vehicle.kind).toBe('tanker');
  expect(serverOf(net).racers[away.you].remote).toBe(true);
  agree(net, ...friends);
  near(net, ...friends);
});

test('nobody gets the tanker while they are away, but they do when they are back', () => {
  const { net, friends } = start(2);
  net.run(5);
  const [away] = friends.filter((f) => !drives(f));
  away.hidden = true;
  net.run(2);
  next(net);
  const game = rules(serverOf(net));
  expect(friends.map((f) => f.you)).not.toContain(game.driver);
  away.hidden = false;
  net.run(3);
  next(net);
  expect(game.driver).toBe(away.you);
  agree(net, ...friends);
});

test('the driver whose tanker is put back pays for it once, on every screen', () => {
  const { net, friends } = start(2);
  net.run(8);
  const [driver] = friends.filter(drives);
  const game = rules(serverOf(net));
  const roads: number[] = [];
  game.watch = (hit) => void (hit.what === 'road' && roads.push(hit.n));
  driver.race!.reset(driver.race!.racers[driver.you]);
  net.run(1);
  expect(roads).toEqual([HEIST.health * HEIST.reset]);
  agree(net, ...friends);
});

test.each([false, true])('at the end everybody has the same table, also when two have as many points, and the page is hidden: %s', (hidden) => {
  const { net, friends: [a, b] } = start(2);
  net.run(3);
  next(net);
  next(net);
  const server = serverOf(net);
  const game = rules(server);
  game.points.fill(0);
  game.points[a.you] = game.points[b.you] = 77;
  b.hidden = hidden;
  game['end']('blown');
  const points = game.points.map(Math.round);
  until(net, HEIST.rest + 10, () => !roomOf(net).racing);
  b.hidden = false;
  net.run(1);
  for (const { race } of [a, b]) {
    expect(rules(race!).points).toEqual(points);
    expect(rules(race!).how).toBe('blown');
    expect(race!.standings.map((r) => r.id)).toEqual(a.race!.standings.map((r) => r.id));
    expect(race!.racers.every((r) => r.finishedAt !== null)).toBe(true);
  }
  expect(a.race!.racers[a.you].place).toBe(a.you < b.you ? 1 : 2);
});

test('strangers can come into an open match until shortly before the end of its last round', () => {
  const { net } = start(1);
  net.run(2);
  const room = roomOf(net);
  const game = rules(serverOf(net));
  expect(room['joinable']).toBe(true);
  game.round = HEIST.rounds;
  expect(room['joinable']).toBe(true);
  serverOf(net).time = game.from + HEIST.limit * 0.9;
  expect(room['joinable']).toBe(false);
});

test('the rocket of a friend takes the same health from the tanker on every screen', () => {
  const { net, friends } = start(2);
  net.run(8);
  const [driver] = friends.filter(drives);
  const [other] = friends.filter((f) => !drives(f));
  const server = serverOf(net);
  const game = rules(server);
  const hits: number[] = [];
  game.watch = (hit) => void (hit.what === 'rocket' && hit.by!.id === other.you && hits.push(hit.n));
  // Nobody else shoots, and both of them stand on the road, one behind the other.
  for (const r of server.racers) if (!r.remote) r.charge = -Infinity;
  const { p } = game.road.on(400);
  for (const [f, back] of [[driver, 0], [other, 40]] as const) {
    const r = f.race!.racers[f.you];
    f.race!.put(r, { x: p.x - p.tx * back, y: p.y + 1.1, z: p.z - p.tz * back }, Math.atan2(p.tx, p.tz));
    Object.assign(r, { s: p.s - back, progress: p.s - back - f.race!.track.startS });
  }
  // Neither of them does anything but this.
  driver.thumbs = (r) => Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0, boost: false, move: false });
  let shot = false;
  other.thumbs = (r) => {
    driver.thumbs!(r);
    if (shot || net.now < aims) return;
    r.charge = 1;
    r.controls.move = shot = true;
  };
  // The bot may have shot a moment ago, and nobody believes in two so soon after each other.
  const aims = net.now + 1800;
  net.run(4);
  expect(hits).toEqual([HEIST.rocket]);
  agree(net, ...friends);
  expect(rules(driver.race!).points[other.you]).toBeGreaterThanOrEqual(HEIST.rocket);
});

test('oil that stops a rocket on the screen of a driver far away also stops it on the server', () => {
  const far = { delay: 70, jitter: 0, loss: 0 };
  const { net, friends } = racing([far, far], 'scrapyard', undefined, 'heist');
  net.run(8);
  const [driver] = friends.filter(drives);
  const [other] = friends.filter((f) => !drives(f));
  const server = serverOf(net);
  const game = rules(server);
  // How often a rocket has hit on the server, and on the screen of the driver.
  let [hits, struck] = [0, 0];
  game.watch = (hit) => void (hit.what === 'rocket' && hit.by!.id === other.you && hits++);
  const { moves } = driver.race!;
  const strike = moves['strike'].bind(moves);
  moves['strike'] = (...hit) => (hit[0].id === other.you && struck++, strike(...hit));
  for (const r of server.racers) if (!r.remote) r.charge = -Infinity;
  /** The driver lets the oil out once the rocket is so many metres away on their own screen. */
  const shoot = (oil: number): number[] => {
    const { p } = game.road.on(200);
    for (const [f, back] of [[driver, 0], [other, 45]] as const) {
      const r = f.race!.racers[f.you];
      f.race!.put(r, { x: p.x - p.tx * back, y: p.y + 1.1, z: p.z - p.tz * back }, Math.atan2(p.tx, p.tz));
      Object.assign(r, { s: p.s - back, progress: p.s - back - f.race!.track.startS });
    }
    [hits, struck] = [0, 0];
    let shot = false;
    const aims = net.now + 1800;
    other.thumbs = (r) => {
      Object.assign(r.controls, { throttle: 0.6, brake: 0, steer: 0, boost: false, move: false });
      if (shot || net.now < aims) return;
      r.charge = 1;
      r.controls.move = shot = true;
    };
    driver.thumbs = (r) => {
      const comes = moves.missiles.some((m) => m.at === r.id && gap(m.pos, r.vehicle.pos) < oil);
      Object.assign(r.controls, { throttle: 0.6, brake: 0, steer: 0, boost: false, move: comes });
      if (!comes) r.charge = 1;
    };
    net.run(4.5);
    return [struck, hits];
  };
  expect(shoot(0)).toEqual([1, 1]);
  // It has hit on the server before that hears of the oil.
  expect(shoot(8)).toEqual([0, 0]);
});
