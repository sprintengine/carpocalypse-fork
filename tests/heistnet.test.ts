import { beforeAll, expect, test, vi } from 'vitest';
import type { Room } from '../src/net/room';
import { HEIST, heistOf, WORTH, type Heist, type Why } from '../src/sim/heist';
import { initPhysics, type Race, type Racer } from '../src/sim/race';
import { besides } from '../src/sim/shove';
import type { Tank } from '../src/sim/tank';
import { raced } from '../src/sim/real';
import { writeNews } from '../src/net/wire';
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
  const { round, why, took, points, tally, tanks } = rules(race);
  return { round, why, took, tally, tanks: tanks.map(({ driver, fate, jeep, passed, health, metres }) => ({ driver, fate, jeep, passed, health: Math.ceil(health), metres })), points: points.map(Math.round), kinds: race.racers.map((r) => r.vehicle.kind) };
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
/** The tanker of the team of a friend, as the server sees it. */
const own = (net: Network, f: Friend): Tank => rules(serverOf(net)).own(serverOf(net).racers[f.you]);
const drives = (f: Friend): boolean => rules(f.race!).isTanker(f.race!.racers[f.you]);
const until = (net: Network, seconds: number, done: () => boolean): void => {
  for (let i = 0; i < seconds * 5 && !done(); i++) net.run(0.2);
  expect(done()).toBe(true);
};
/** The server ends this round, and everybody gets to the next one. */
const next = (net: Network, why: Why = 'late'): void => {
  const game = rules(serverOf(net));
  const { round } = game;
  if (game.ended === null) game['end'](why);
  until(net, HEIST.rest + 3, () => game.round > round);
  net.run(1);
};

/** Takes the bots of the server off the road, so that nobody but the friends is near a tanker. */
const aside = (net: Network): void => {
  const server = serverOf(net);
  const game = rules(server);
  server.racers.filter((r) => !r.remote).forEach((r, i) => {
    const { p } = game.road.on(1500 + i * 20);
    server.put(r, { x: p.x, y: p.y + 1.1, z: p.z }, Math.atan2(p.tx, p.tz));
    Object.assign(r, { s: p.s, progress: p.s - server.track.startS, wait: 500, charge: -Infinity });
  });
  // What they have fired already flies on for a moment, and does not count.
  net.run(2.5);
  for (const t of game.tanks) t.health = HEIST.health;
};
/** Puts friends on the road, each so many metres behind the first one and to the right of it, and this fast. */
const line = (net: Network, at: number, speed: number, ...friends: (readonly [f: Friend, back: number, lane?: number])[]): void => {
  const { p } = rules(serverOf(net)).road.on(at);
  for (const [f, back, lane = 0] of friends) {
    const r = f.race!.racers[f.you];
    const place = { x: p.x - p.tx * back - p.tz * lane, y: p.y + 1.1, z: p.z - p.tz * back + p.tx * lane };
    f.race!.put(r, place, Math.atan2(p.tx, p.tz));
    r.vehicle.place(place, Math.atan2(p.tx, p.tz), speed);
    Object.assign(r, { s: p.s - back, progress: p.s - back - f.race!.track.startS });
  }
  // On the server they get there one after the other, and may touch on the way.
  net.run(0.3);
  for (const t of rules(serverOf(net)).tanks) t.health = HEIST.health;
};
const straight = (r: Racer): unknown => Object.assign(r.controls, { throttle: 1, brake: 0, steer: 0, boost: false, move: false });

/** Friends of one party and strangers in the same match: `parties` says for each of them which one they belong to. */
const match = (...parties: number[]): { net: Network; friends: Friend[] } => {
  const { net, friends } = racing(parties.map((_, i) => [HOME, WIFI, MOBILE][i % 3]), 'scrapyard', undefined, 'heist');
  const room = roomOf(net);
  // They have come in whatever order their connections allowed.
  for (const p of room['players']) p.party = `PARTY${parties[friends.findIndex((f) => f.you === p.id)]}`;
  // It has the same seed as the match before, by which a page would know that it can keep that one.
  for (const f of friends) f.race = null;
  room['start']();
  net.run(1);
  return { net, friends };
};

test('three rounds have the same tankers, health, points and vehicles on every screen, and friends of one team take turns with their tanker', () => {
  const { net, friends } = start(3);
  const teams = friends.map((f) => own(net, f));
  expect(new Set(teams).size).toBe(1);
  const drove: number[] = [];
  for (let round = 1; round <= HEIST.rounds; round++) {
    net.run(9);
    agree(net, ...friends);
    near(net, ...friends);
    expect(rules(serverOf(net)).round).toBe(round);
    drove.push(teams[0].driver);
    if (round < HEIST.rounds) next(net, round === 1 ? 'gone' : 'home');
  }
  expect(drove.sort()).toEqual(friends.map((f) => f.you).sort());
});

test('a tanker blows up: its driver, who is somewhere else, comes back in a Jeep on every screen and drives it themselves', () => {
  const { net, friends } = match(1, 2);
  net.run(9);
  const server = serverOf(net);
  const game = rules(server);
  const [f, other] = friends;
  const t = own(net, f);
  expect(own(net, other)).not.toBe(t);
  game['due'].push({ tank: t, at: 0, n: HEIST.health, by: server.racers[other.you] });
  net.run(1);
  expect(f.race!.racers[f.you].vehicle.crewed).toBe(false);
  net.run(HEIST.wait / 1.4 + 1.5);
  for (const race of [server, f.race!, other.race!]) {
    const r = race.racers[f.you];
    expect([r.vehicle.kind, r.vehicle.crewed, rules(race).isTanker(r)]).toEqual(['jeep', true, false]);
  }
  expect(server.racers[f.you].remote).toBe(true);
  expect(game.ended).toBeNull();
  agree(net, ...friends);
  near(net, ...friends);
  next(net);
  agree(net, ...friends);
  near(net, ...friends);
});

test('the news of twenty vehicles fits, and it is not much longer than that of a convoy', () => {
  const { net } = start(1);
  net.run(1);
  const heist = serverOf(net).rules!.said.length;
  expect(heist).toBeLessThan(256);
  expect(writeNews(serverOf(net)).byteLength).toBeLessThan(1200);
});

test('when the driver leaves, a bot drives the tanker on, and nobody else gets it', () => {
  const { net, friends } = start(2);
  net.run(6);
  const server = serverOf(net);
  const [driver] = friends.filter(drives);
  const [other] = friends.filter((f) => !drives(f));
  expect(server.racers[driver.you].remote).toBe(true);
  const t = own(net, driver);
  const from = server.racers[driver.you].progress;
  driver.link.back();
  net.run(8);
  expect([rules(server).round, t.driver, server.racers[t.driver].remote]).toEqual([1, driver.you, false]);
  expect(server.racers[driver.you].progress).toBeGreaterThan(from + 40);
  agree(net, other);
  // They can come back to it.
  driver.race = null;
  driver.link.jump();
  net.run(2);
  expect(driver.you).toBe(t.driver);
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

test('whoever comes late is on the team of their friends, a stranger on one without people, and neither gets a tanker that is on its way', () => {
  const { net, friends: [first] } = start(1);
  net.run(12);
  const server = serverOf(net);
  const game = rules(server);
  for (const r of server.racers) if (r.id !== first.you) game.points[r.id] = 400;
  // A tanker has been hit already, and that is no news for whoever comes in: until they know about it, their page must not take it for a whole one.
  const t = own(net, first);
  t.health = 90;
  const come = (link: string): Friend => {
    const late = new Friend(net, WIFI, 'bike', 'scrapyard', undefined, 'heist');
    late.link.open(link);
    net.run(1);
    return late;
  };
  const friend = come(first.link.lobby!.code);
  const before: number[] = [];
  friend.link.jump();
  net.run(1, () => friend.race && !rules(friend.race).known && before.push(1));
  expect(before.length).toBeGreaterThan(0);
  expect(rules(friend.race!).known).toBe(true);
  expect(rules(friend.race!).tanks[t.team].health).toBeLessThanOrEqual(90);
  expect(own(net, friend)).toBe(t);
  expect(friend.you).not.toBe(t.driver);
  expect(game.points[friend.you]).toBeLessThan(400);
  const stranger = come(first.link.lobby!.code);
  roomOf(net)['players'][2].party = 'OTHER';
  stranger.link.jump();
  net.run(1);
  expect(own(net, stranger)).not.toBe(t);
  expect(own(net, stranger).driver).not.toBe(stranger.you);
  agree(net, first, friend, stranger);
  next(net);
  // They are the only people on their teams who have not driven yet.
  expect([t.driver, own(net, stranger).driver]).toEqual([friend.you, stranger.you]);
  agree(net, first, friend, stranger);
});

test('a page that was hidden while a round changed is in the right vehicle afterwards', () => {
  const { net, friends } = start(2);
  net.run(5);
  const [away] = friends.filter((f) => !drives(f));
  rules(serverOf(net))['end']('gone');
  net.run(HEIST.rest - 0.5);
  away.hidden = true;
  next(net);
  net.run(3);
  away.hidden = false;
  net.run(3);
  expect(own(net, away).driver).toBe(away.you);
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
  // Everybody else on their team who is a person has driven, so a bot does.
  expect(friends.map((f) => f.you)).not.toContain(own(net, away).driver);
  away.hidden = false;
  net.run(3);
  next(net);
  expect(own(net, away).driver).toBe(away.you);
  agree(net, ...friends);
});

test('the driver whose tanker is put back pays for it once, on every screen', () => {
  const { net, friends } = start(2);
  net.run(8);
  const [driver] = friends.filter(drives);
  const game = rules(serverOf(net));
  const roads: number[] = [];
  game.watch = (hit) => void (hit.what === 'road' && hit.team === own(net, driver).team && roads.push(hit.n));
  driver.race!.reset(driver.race!.racers[driver.you]);
  net.run(1);
  expect(roads).toEqual([HEIST.health * HEIST.reset]);
  agree(net, ...friends);
});

test.each([false, true])('at the end everybody has the same table, and the page is hidden: %s', (hidden) => {
  const { net, friends: [a, b] } = match(1, 2);
  net.run(3);
  const game = rules(serverOf(net));
  const [first, second] = [own(net, a), own(net, b)];
  for (let i = 1; i < HEIST.rounds; i++) {
    game['home'](i === 1 ? first : second);
    next(net);
  }
  game.points.fill(0);
  game.points[a.you] = game.points[b.you] = 77;
  b.hidden = hidden;
  game['home'](second);
  const points = game.points.map(Math.round);
  until(net, HEIST.rest + 10, () => !roomOf(net).racing);
  b.hidden = false;
  net.run(1);
  for (const { race } of [a, b]) {
    expect(rules(race!).points).toEqual(points);
    expect(rules(race!).table).toEqual(game.table);
    expect(race!.standings.map((r) => r.id)).toEqual(a.race!.standings.map((r) => r.id));
    expect(race!.racers.every((r) => r.finishedAt !== null)).toBe(true);
  }
  // The second one has come home twice.
  expect(game.table.slice(0, 2)).toEqual([second.team, first.team]);
  expect(b.race!.racers[b.you].place).toBeLessThanOrEqual(5);
  expect(a.race!.racers[a.you].place).toBeGreaterThan(5);
  expect(a.race!.racers[a.you].place).toBeLessThanOrEqual(10);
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

/** Goes on to a round in which one of `these` drives the tanker of their team again, and a bot that of everybody else, because those have driven already. */
const again = (net: Network, ...these: Friend[]): void => {
  for (const f of these) rules(serverOf(net))['drove'].delete(f.you);
  next(net);
};
/** Somebody who drives a tanker, and somebody on another team in a Jeep. */
const pair = (far?: typeof HOME): { net: Network; driver: Friend; foe: Friend; friends: Friend[] } => {
  const { net, friends } = match(1, 2);
  if (far) for (const f of friends) f.quality = far;
  const [driver, foe] = friends;
  again(net, driver);
  net.run(8);
  return { net, driver, foe, friends };
};

test('the rocket of a friend takes the same health from the tanker on every screen', () => {
  const { net, driver, foe: other, friends } = pair();
  const server = serverOf(net);
  const game = rules(server);
  const hits: number[] = [];
  game.watch = (hit) => void (hit.what === 'rocket' && hit.by!.id === other.you && hits.push(hit.n));
  // Nobody else is there, and both of them stand on the road, one behind the other.
  aside(net);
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
    // Whatever hit before that was from the bot that drove for them.
    hits.length = 0;
  };
  // The bot may have shot a moment ago, and nobody believes in two so soon after each other.
  const aims = net.now + 1800;
  net.run(4);
  expect(hits).toEqual([HEIST.rocket]);
  agree(net, ...friends);
  expect(rules(driver.race!).points[other.you]).toBeGreaterThanOrEqual(HEIST.rocket);
});

test('oil that stops a rocket on the screen of a driver far away also stops it on the server', () => {
  const { net, driver, foe: other } = pair({ delay: 70, jitter: 0, loss: 0 });
  const server = serverOf(net);
  const game = rules(server);
  // How often a rocket has hit on the server, and on the screen of the driver.
  let [hits, struck] = [0, 0];
  game.watch = (hit) => void (hit.what === 'rocket' && hit.by!.id === other.you && hits++);
  const { moves } = driver.race!;
  const strike = moves['strike'].bind(moves);
  moves['strike'] = (...hit) => (hit[0].id === other.you && struck++, strike(...hit));
  aside(net);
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

/** Three people: two on one team, of whom one drives the tanker, and one on another team, who has a Jeep. */
const three = (): { net: Network; driver: Friend; guard: Friend; foe: Friend } => {
  const { net, friends } = match(1, 1, 2);
  again(net, ...friends.slice(0, 2));
  net.run(8);
  const [driver] = friends.slice(0, 2).filter(drives);
  const [guard] = friends.slice(0, 2).filter((f) => f !== driver);
  const foe = friends[2];
  aside(net);
  return { net, driver, guard, foe };
};

test('a friend far away who pushes the tanker makes it faster on every screen, and neither of them takes any harm', () => {
  const { net, driver, guard, foe } = three();
  const game = rules(serverOf(net));
  foe.thumbs = (r) => Object.assign(r.controls, { throttle: 0, brake: 1, steer: 0, boost: false, move: false });
  driver.thumbs = straight;
  /** How fast the tanker is on the screen of its driver after some seconds. */
  const race = (back: number): { top: number; push: number; tilt: number } => {
    line(net, 100, 20, [driver, 0], [guard, back], [foe, 70]);
    const out = { top: 0, push: 0, tilt: 1 };
    const t = driver.race!.racers[driver.you].vehicle;
    // Whoever pushed it before that has let go by then.
    net.run(1);
    net.run(2, () => {
      out.top = Math.max(out.top, t.speed);
      out.push = Math.max(out.push, rules(driver.race!).own(driver.race!.racers[driver.you]).push);
      out.tilt = Math.min(out.tilt, t.up.y);
    });
    return out;
  };
  guard.thumbs = (r) => Object.assign(r.controls, { throttle: 0, brake: 1, steer: 0, boost: false, move: false });
  const alone = race(40);
  expect(alone.push).toBe(0);
  const points = game.points[guard.you];
  guard.thumbs = straight;
  const both = race(6);
  expect(both.push).toBeGreaterThan(0.4);
  expect(both.top).toBeGreaterThan(alone.top * 1.04);
  expect(both.top).toBeLessThan((raced('tanker').top / 3.6) * 0.75);
  expect(both.tilt).toBeGreaterThan(0.95);
  expect(game.points[guard.you]).toBeGreaterThan(points + 1);
  for (const f of [driver, guard, foe]) {
    const [t, r] = [driver, guard].map((o) => f.race!.racers[o.you]);
    expect([t, r].map((o) => [o.vehicle.crewed, o.vehicle.lost])).toEqual([[true, 0], [true, 0]]);
    // On every screen they are one behind the other, and not one inside the other.
    expect(besides(t, r).along, `on the screen of ${f.you}`).toBeGreaterThan(-1.2);
  }
  expect(own(net, driver).health).toBe(HEIST.health);
});

test('a friend right behind the tanker catches a rocket for it, on every screen', () => {
  const { net, driver, guard, foe } = three();
  const game = rules(serverOf(net));
  const saved: number[] = [];
  driver.thumbs = guard.thumbs = straight;
  let shot = false;
  const aims = net.now + 1500;
  line(net, 100, 20, [driver, 0], [guard, 6], [foe, 45]);
  foe.thumbs = (r) => {
    straight(r);
    if (shot || net.now < aims) return;
    r.charge = 1;
    r.controls.move = shot = true;
    saved.push(foe.race!.moves.target(r)!.id);
  };
  const was = game.points[guard.you];
  net.run(4);
  // They have aimed at the tanker.
  expect(saved).toEqual([driver.you]);
  expect(own(net, driver).health).toBe(HEIST.health);
  expect(game.points[guard.you]).toBeGreaterThanOrEqual(was + WORTH.catch);
  agree(net, driver, guard, foe);
});

test('the rocket of a friend goes through a teammate far away and does them no harm', () => {
  const { net, driver, guard, foe } = three();
  driver.thumbs = guard.thumbs = straight;
  // The one who guards the tanker shoots at the attacker ahead, with the tanker in between.
  line(net, 100, 20, [driver, 0], [guard, 8], [foe, -45]);
  let shot = false;
  const aims = net.now + 1000;
  foe.thumbs = straight;
  guard.thumbs = (r) => {
    straight(r);
    if (shot || net.now < aims) return;
    r.charge = 1;
    r.controls.move = shot = true;
  };
  net.run(3);
  const t = driver.race!.racers[driver.you].vehicle;
  expect(shot).toBe(true);
  expect([t.crewed, t.lost, own(net, driver).health]).toEqual([true, 0, HEIST.health]);
});

test('friends of one party are on one team, also five of them, and strangers are spread out', () => {
  const { net, friends } = match(1, 1, 1, 1, 1, 2, 3);
  const teams = friends.map((f) => own(net, f).team);
  expect(new Set(teams.slice(0, 5)).size).toBe(1);
  expect(new Set(teams).size).toBe(3);
  agree(net, ...friends);
});

test('when a person leaves in the middle of a round, their team goes on with a bot, and whoever comes next can take that place', () => {
  const { net, driver, guard, foe } = three();
  const t = own(net, driver);
  guard.link.leave();
  net.run(1);
  expect(serverOf(net).racers[guard.you].remote).toBe(false);
  expect(own(net, guard)).toBe(t);
  const late = new Friend(net, HOME, 'jeep', 'scrapyard', undefined, 'heist');
  late.link.open(foe.link.lobby!.code);
  net.run(1);
  late.link.jump();
  net.run(2);
  expect(rules(serverOf(net)).tanks.map((q) => q.driver)).not.toContain(late.you);
  agree(net, driver, foe, late);
});
