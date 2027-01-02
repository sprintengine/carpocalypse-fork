import { beforeAll, expect, test, vi } from 'vitest';
import { Room } from '../src/net/room';
import { address, readNews, writeNews, type Ask, type Tell } from '../src/net/wire';
import { SHIFT, shifts } from '../src/sim/cranes';
import { gapOf, Infected, OUTBREAK, pointsOf } from '../src/sim/infected';
import { mapAfter, trackOf, type MapId, type Mode } from '../src/sim/maps';
import { GROUND } from '../src/sim/maps/harbour';
import { DT, initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { HOME, racing, type Friend, type Network, type Quality } from './network';

vi.setConfig({ testTimeout: 180_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

/** A trip takes 100 ms and a little more, so an answer takes at least 200 ms. */
const FAR: Quality = { delay: 100, jitter: 30, loss: 0 };
const roomOf = (net: Network): Room => [...net.rooms.values()][0];
const flat = (a: Racer, b: Racer): number => Math.hypot(a.vehicle.pos.x - b.vehicle.pos.x, a.vehicle.pos.z - b.vehicle.pos.z);
const sick = (g: Infected): boolean[] => g.patients.map((p) => p.sick);

/** Two friends who play infected over a slow connection, and what the server thinks of it. */
function match(): { net: Network; friends: Friend[]; room: Room; race: Race; game: Infected } {
  const { net, friends } = racing([HOME, HOME], 'frost', undefined, 'infected');
  for (const f of friends) f.quality = FAR;
  const room = roomOf(net);
  const race = room['race']!;
  return { net, friends, room, race, game: race.infected! };
}

/** Writes down what one page tells its driver. */
function listen(f: Friend): RaceEvent[] {
  const all: RaceEvent[] = [];
  const race = f.race!;
  const step = race.step.bind(race);
  race.step = () => {
    step();
    all.push(...race.events.filter((e) => e.type === 'round' || e.type === 'caught'));
  };
  return all;
}

/** Waits until both pages agree with the server, because news takes a moment. */
function agree(net: Network, friends: Friend[], game: Infected): void {
  const same = (): boolean => friends.every(({ race }) => {
    const g = race!.infected!;
    return g.round === game.round && g.over === game.over && (g.ended === null) === (game.ended === null) && String(sick(g)) === String(sick(game))
      && g.patients.every((p, i) => p.caught === game.patients[i].caught && p.stood === game.patients[i].stood && p.out > 0 === game.patients[i].out > 0);
  });
  for (let i = 0; i < 40 && !same(); i++) net.run(0.1);
  expect(same()).toBe(true);
}

test('a match of infected survives the trip, and a message that is cut off does no harm', () => {
  const race = new Race(trackOf('frost'), ['jeep'], 4, undefined, undefined, undefined, 'infected');
  const game = race.infected!;
  for (let i = 0; i < 400; i++) race.step();
  Object.assign(game, { round: 3, from: 250.5, ended: 300.25 });
  Object.assign(game.patients[2], { sick: true, ripe: 1.2, out: 0, caught: 9, stood: 0, lasted: 123.456 });
  Object.assign(game.patients[5], { sick: false, ripe: 0, out: OUTBREAK.out, caught: 0, stood: OUTBREAK.rounds, lasted: 378 });
  const bytes = address(writeNews(race), 3, 77, 12);
  const got = readNews(bytes.buffer as ArrayBuffer);
  expect([got.spell, got.stamp, got.held, got.racers.length, got.match]).toEqual([3, 77, 12, OUTBREAK.size, undefined]);
  const { patients, ...rest } = got.outbreak!;
  expect(rest).toEqual({ round: 3, from: 250.5, ended: 300.25, overAt: null });
  patients.forEach((p, i) => {
    const was = game.patients[i];
    expect([p.sick, p.caught, p.stood, pointsOf(p)]).toEqual([was.sick, was.caught, was.stood, pointsOf(was)]);
    for (const k of ['ripe', 'out'] as const) {
      expect(p[k]).toBeGreaterThanOrEqual(was[k] - 1e-9);
      expect(p[k]).toBeLessThan(was[k] + 0.021);
    }
  });
  expect(got.racers.every((r) => r.finishedAt === null)).toBe(true);
  game.overAt = 400;
  expect(readNews(writeNews(race).buffer as ArrayBuffer).racers.every((r) => r.finishedAt === 400)).toBe(true);
  for (let n = 0; n < bytes.length; n++) expect(readNews(bytes.slice(0, n).buffer as ArrayBuffer).racers.length).toBeLessThan(OUTBREAK.size);
  race.dispose();
});

test('the room keeps what people play beside the map, and falls back when the map is not for it', () => {
  const told: Tell[] = [];
  const open = (map: MapId, mode?: unknown): { room: Room; ask: (m: object) => void; now: () => [MapId, Mode] } => {
    const room = new Room('TEST', map, () => 0, undefined, undefined, undefined, mode as Mode);
    const token = room.join((d) => typeof d === 'string' && told.push(JSON.parse(d) as Tell), 'jeep', undefined, () => 't')!;
    const last = (): Extract<Tell, { t: 'room' }> => told.filter((m) => m.t === 'room').at(-1)!;
    return { room, ask: (m) => room.hear(token, m as Ask), now: () => [last().map, last().mode] };
  };
  expect(open('frost', 'infected').now()).toEqual(['frost', 'infected']);
  // An older page says nothing about it.
  for (const mode of [undefined, 'chess', 7, null, {}]) expect(open('frost', mode).now()).toEqual(['frost', 'flags']);
  expect(open('canyon', 'infected').now()).toEqual(['canyon', 'race']);

  const { room, ask, now } = open('frost', 'infected');
  ask({ t: 'swap', n: 0, map: 'ember', mode: 'infected' });
  expect(now()).toEqual(['ember', 'infected']);
  ask({ t: 'swap', n: 0, map: 'ember', mode: 'flags' });
  expect(now()).toEqual(['ember', 'flags']);
  ask({ t: 'swap', n: 0, map: 'ember', mode: 'infected' });
  ask({ t: 'swap', n: 0, map: 'ember', mode: 'chess' });
  expect(now()).toEqual(['ember', 'flags']);
  ask({ t: 'swap', n: 0, map: 'ember', mode: 'infected' });
  ask({ t: 'swap', n: 0, map: 'jungle', mode: 'infected' });
  expect(now()).toEqual(['jungle', 'race']);
  room.close();
});

test('a page says once that a round begins, and only after the server has said which one', () => {
  const [server, page] = [1, 2].map(() => new Race(trackOf('frost'), ['jeep'], 4, undefined, undefined, undefined, 'infected'));
  page.judge = false;
  const said = (): number => {
    page.events = [];
    page.step();
    return page.events.filter((e) => e.type === 'round').length;
  };
  expect(said()).toBe(0);
  const hear = (): void => page.infected!.hear(readNews(writeNews(server).buffer as ArrayBuffer).outbreak!);
  hear();
  expect([said(), said()]).toEqual([1, 0]);
  hear();
  expect(said()).toBe(0);
  for (const r of [server, page]) r.dispose();
});

test('friends far away see the same match as the server, and each round moves everybody', () => {
  const { net, friends, room, race, game } = match();
  const [a, b] = friends;
  const seen = listen(b);
  expect(a.race!.racers).toHaveLength(OUTBREAK.size);
  net.run(12);
  agree(net, friends, game);
  // Everybody who can still be healthy is, so the round goes on until its time is up.
  game.from = race.time - OUTBREAK.limit + 1;
  net.run(3);
  expect(game.ended).not.toBeNull();
  agree(net, friends, game);

  const spells = room['players'].map((p) => p.spell);
  while (game.round === 1) net.run(0.1);
  net.run(0.8);
  agree(net, friends, game);
  expect(room['players'].map((p) => p.spell)).toEqual(spells.map((n) => n + 1));
  // Both have the wheel again, and stand in their new places until the round begins.
  const at = race.racers.map((r) => ({ ...r.vehicle.pos }));
  while (race.time < game.from - 0.3) {
    net.run(0.05);
    for (const f of friends) {
      expect(race.racers[f.you].remote).toBe(true);
      expect(f.race!.racers[f.you].wait).toBeGreaterThan(0);
      for (const g of [race, f.race!]) g.racers.forEach((r, i) => expect(Math.hypot(r.vehicle.pos.x - at[i].x, r.vehicle.pos.z - at[i].z)).toBeLessThan(0.7));
    }
  }
  net.run(OUTBREAK.wait + 2);
  for (const f of friends) {
    expect(f.race!.racers[f.you].wait).toBe(0);
    expect(flat(f.race!.racers[f.you], race.racers[f.you])).toBeLessThan(6);
  }
  expect(friends.some((f) => Math.hypot(race.racers[f.you].vehicle.pos.x - at[f.you].x, race.racers[f.you].vehicle.pos.z - at[f.you].z) > 8)).toBe(true);
  expect(seen.flatMap((e) => (e.type === 'round' ? [e.what] : []))).toEqual(['ends', 'begins']);
  room.close();
});

test('a page that comes back in the middle knows who is infected, and hears no old news', () => {
  const { net, friends: [a, b], room, race, game } = match();
  game.round = 2;
  game.from = race.time - 30;
  game.patients.forEach((p, i) => Object.assign(p, { sick: i % 3 === 0, caught: i, lasted: i * 7 }));
  net.run(1);
  // The page is loaded again.
  b.race = null;
  b.cut();
  const back = (): Race | null => b.race;
  while (!back()) net.run(0.016);
  const seen = listen(b);
  while (b.link['spell'] === null) net.run(0.016);
  // Bots may catch somebody at any moment.
  net.run(0.3);
  agree(net, [a, b], game);
  const late = back()!.infected!;
  expect(late.round).toBe(2);
  expect(late.from).toBeCloseTo(game.from, 2);
  expect(late.patients.filter((p) => p.sick).length).toBeGreaterThanOrEqual(4);
  expect(seen.filter((e) => e.type === 'round')).toEqual([]);
  expect(seen.filter((e) => e.type === 'caught').length).toBeLessThan(3);
  room.close();
});

test('over a slow connection a ram at speed infects, and a near miss does not', () => {
  const { size } = OUTBREAK;
  OUTBREAK.size = 3;
  const { net, friends, room, race, game } = match();
  OUTBREAK.size = size;
  net.run(4);
  // Level ground for both of them to come from.
  const [x, z] = game.spots.find(([x, z]) => game.nav.clear(x, z - 50, x, z + 50, 5, true))!;
  const put = (r: Racer, x: number, z: number, yaw: number): void => r.vehicle.place({ x, y: race.track.floorAt(x, 60, z) + 0.9, z }, yaw, 0);
  /** Goes straight ahead at this speed, whatever the bot did before. */
  const go = (r: Racer, speed: number): void => {
    const { body, fwd } = r.vehicle;
    Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false });
    // Everybody here goes along z. Pushed to where its nose points, a bike would turn further with every small wobble.
    body.setLinvel({ x: 0, y: body.linvel().y, z: Math.sign(fwd.z) * speed }, true);
    // On a slope a rider steers a little against sliding down. Here nothing slides, so that would turn the bike round.
    body.setAngvel({ ...body.angvel(), y: 0 }, true);
  };
  const cure = (): void => {
    Object.assign(game, { round: 1, from: 0, ended: null });
    game.patients.forEach((p, i) => Object.assign(p, { sick: i === 0, ripe: 0, out: 0 }));
  };
  const own = friends.map((f) => f.race!.racers[f.you]);
  /** The first friend passes the second one at this speed, with so much room between their sides. Returns whether that infected them, and the least room that a page saw. */
  const pass = (room: number, speeds: [number, number], yaw: number): [boolean, number] => {
    const wide = own.map(({ vehicle: { spec, kind } }) => Math.max(spec.half.x, kind === 'bike' ? 0 : spec.wheelX + 0.16));
    race.time = 30;
    for (const f of friends) f.thumbs = (r) => go(r, 0);
    // Long enough for the news that somebody has set off to get round.
    const time = 1.4;
    put(own[0], x, z - speeds[0] * time, 0);
    put(own[1], x + wide[0] + wide[1] + room, z - Math.cos(yaw) * speeds[1] * time, yaw);
    cure();
    net.run(1);
    cure();
    friends.forEach((f, i) => {
      let left = Math.round((time + 0.3) / DT);
      f.thumbs = (r) => void (left-- > 0 && go(r, speeds[i]));
    });
    let least = Infinity;
    net.run(1.7, () => {
      for (const f of friends) least = Math.min(least, gapOf(f.race!.racers[0].vehicle, f.race!.racers[1].vehicle));
    });
    return [game.sick(race.racers[1]), least];
  };
  // Into somebody who stands, into the back of somebody slower, and nose to nose.
  for (const [speeds, yaw] of [[[28, 0], 0], [[34, 20], 0], [[26, 26], Math.PI]] as [[number, number], number][]) {
    expect(pass(-1, speeds, yaw)[0]).toBe(true);
    const [caught, least] = pass(1.6, speeds, yaw);
    expect(least).toBeGreaterThan(OUTBREAK.touch);
    expect(caught).toBe(false);
  }
  room.close();
});

test('an open match in which nobody drives gets through a match, and goes on to the next one', () => {
  let now = 1000;
  const told: Tell[] = [];
  const room = new Room('*ABCDEF', 'frost', () => now, undefined, true, undefined, 'infected');
  const race = (): Race | null => room['race'];
  const token = room.join((d) => typeof d === 'string' && told.push(JSON.parse(d) as Tell), 'jeep', undefined, () => 't')!;
  room.hear(token, { t: 'go' });
  room.hear(token, { t: 'ready' });
  const run = (until: () => boolean, seconds: number): void => {
    for (const end = now + seconds * 1000; !until() && now < end; now += 40) room.tick();
    expect(until()).toBe(true);
  };
  run(() => !!race(), 1);
  const infected = race()!.infected!;
  run(() => infected.over, 400);
  expect(infected.round).toBe(OUTBREAK.rounds);
  run(() => !race(), 10);
  expect(told.filter((m) => m.t === 'room').at(-1)).toMatchObject({ map: mapAfter('frost', 'infected'), mode: 'infected', racing: false });
  run(() => !!race(), 40);
  expect(told.filter((m) => m.t === 'start').map((m) => [m.map, m.mode])).toEqual([['frost', 'infected'], [mapAfter('frost', 'infected'), 'infected']]);
  expect(race()!.infected).not.toBeNull();
  room.close();
});

test('the containers of the harbour are at the same place for everybody, and whoever is under one is thrown off on every page', () => {
  const { net, friends } = racing([HOME, HOME], 'harbour', undefined, 'infected');
  for (const f of friends) f.quality = FAR;
  const server = roomOf(net)['race']!;
  const cranes = server.dock!.cranes;
  const load = cranes.loads.findIndex((l) => shifts(cranes, l, 0));
  const to = cranes.loads[load].slots[1];
  // The first friend waits where a container comes down.
  const me = friends[0].race!.racers[friends[0].you];
  friends[0].thumbs = (r) => void Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0 });
  let [apart, thrown] = [0, 0];
  while (server.time < SHIFT.every + 1) {
    if (server.time > SHIFT.every - 4 && server.time < SHIFT.every - 1.5) me.vehicle.place({ x: to.x, y: GROUND + 0.6, z: to.z }, to.turned ? Math.PI / 2 : 0, 0);
    net.run(0.1);
    // The clocks of the pages need a few seconds to find each other.
    if (server.time > 8) for (const f of friends) for (const [i, at] of f.race!.dock!.now.entries()) apart = Math.max(apart, Math.hypot(at.x - server.dock!.now[i].x, at.y - server.dock!.now[i].y, at.z - server.dock!.now[i].z));
    if (friends.every((f) => f.race!.racers[me.id].ragdoll)) thrown++;
  }
  // At its fastest a container moves 20 metres in a second.
  expect(apart).toBeLessThan(5);
  expect(thrown).toBeGreaterThan(3);
});
