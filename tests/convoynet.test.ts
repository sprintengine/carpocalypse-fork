import { beforeAll, expect, test, vi } from 'vitest';
import type { Room } from '../src/net/room';
import type { Tell } from '../src/net/wire';
import { convoyOf, HELP, LAST_CALL, type Convoy } from '../src/sim/convoy';
import { CREWS } from '../src/sim/crew';
import { characterOf, namesOf } from '../src/sim/cast';
import { initPhysics, type Race } from '../src/sim/race';
import { KINDS, type VehicleKind } from '../src/sim/vehicle';
import { through } from '../src/watch';
import { Friend, gap, HOME, MOBILE, Network, place, racing, WIFI } from './network';

vi.setConfig({ testTimeout: 180_000 });
beforeAll(async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

const roomOf = (net: Network): Room => [...net.rooms.values()][0];
const serverOf = (net: Network): Race => roomOf(net)['race']!;
const start = (n = 2) => racing([HOME, WIFI, MOBILE].slice(0, n), 'snowpark', undefined, 'convoy');
const rules = (race: Race): Convoy => convoyOf(race)!;
const sides = (race: Race): number[] => race.racers.map((r) => rules(race).side(r));
/** The same people are on the same teams, in the same vehicles, on every screen. */
const agree = (net: Network, ...friends: Friend[]): void => {
  const server = serverOf(net);
  // Two teams may be level just now, and the news about that take a moment.
  for (let i = 0; i < 20 && friends.some(({ race }) => `${rules(race!).table}` !== `${rules(server).table}`); i++) net.run(0.05);
  for (const { race } of friends) {
    expect(sides(race!)).toEqual(sides(server));
    expect(race!.racers.map((r) => r.vehicle.kind)).toEqual(server.racers.map((r) => r.vehicle.kind));
    expect(race!.racers.map((r) => race!.castOf(r.id).name)).toEqual(server.racers.map((r) => server.castOf(r.id).name));
    expect(rules(race!).table).toEqual(rules(server).table);
  }
};

test('friends are on one team on every screen, and see the same places', () => {
  const { net, friends } = start(3);
  net.run(6);
  const server = serverOf(net);
  expect(server.mode).toBe('convoy');
  expect(friends.map((f) => rules(server).side(server.racers[f.you]))).toEqual([0, 0, 0]);
  agree(net, ...friends);
  for (const f of friends) for (const o of friends) expect(gap(place(f, o.you), server.racers[o.you].vehicle.pos)).toBeLessThan(6);
});

test('two who want the same vehicle: the first one keeps it, and the other sees which one they get before the start', () => {
  const net = new Network();
  const [a, b, c] = (['jeep', 'jeep', 'bike'] as const).map((kind) => new Friend(net, HOME, kind, 'snowpark', undefined, 'convoy'));
  a.link.open();
  net.run(1);
  for (const f of [b, c]) {
    f.link.open(a.link.lobby!.code);
    net.run(0.5);
  }
  const { kinds, seats } = b.link.lobby!;
  expect(kinds).toEqual(['jeep', 'jeep', 'bike']);
  expect(seats!.map((s) => s.side)).toEqual([0, 0, 0]);
  expect(seats![0].kind).toBe('jeep');
  expect(seats![2].kind).toBe('bike');
  expect(['jeep', 'bike']).not.toContain(seats![1].kind);
  // They pick something that nobody has, and get that.
  b.link.pick('tanker');
  net.run(0.5);
  expect(a.link.lobby!.seats![1].kind).toBe('tanker');
  b.link.pick('jeep');
  net.run(1);
  const seen = b.link.lobby!.seats!;
  for (const f of [a, b, c]) f.link.ready();
  net.run(6);
  expect(serverOf(net).racers.slice(0, 3).map((r) => r.vehicle.kind)).toEqual(seen.map((s) => s.kind));
  expect(b.race!.racers[b.you].vehicle.kind).toBe(seen[1].kind);
  agree(net, a, b, c);
  // Next time they want their own one again.
  expect(roomOf(net)['players'][1].kind).toBe('jeep');
});

test('in any other game there are no teams to see', () => {
  const net = new Network();
  const a = new Friend(net, HOME, 'jeep', 'snowpark');
  a.link.open();
  net.run(1);
  expect(a.link.lobby!.seats).toBeNull();
});

test('strangers in an open match play against each other, and each party stays together', () => {
  const net = new Network();
  const all = ['jeep', 'jeep', 'truck', 'bike'].map((kind) => new Friend(net, HOME, kind as VehicleKind, 'snowpark', undefined, 'convoy'));
  const [a, b, c, d] = all;
  a.link.open();
  c.link.open();
  net.run(1);
  b.link.open(a.link.lobby!.code);
  d.link.open(c.link.lobby!.code);
  net.run(1);
  for (const f of [a, c]) {
    f.link.find();
    net.run(1);
  }
  // An open match begins with any game.
  [...net.rooms.values()].find((r) => r.open)!.play({ mode: 'convoy', map: 'snowpark' });
  for (const f of all) f.link.ready();
  net.run(1.5);
  const server = serverOf(net);
  const side = (f: Friend): number => rules(server).side(server.racers[f.you]);
  expect(side(a)).toBe(side(b));
  expect(side(c)).toBe(side(d));
  expect(side(a)).not.toBe(side(c));
  agree(net, ...all);
});

test('a friend who comes late gets a vehicle on the team of the others, and whoever loads the page again has the same one', () => {
  const { net, friends: [a, b] } = start();
  net.run(8);
  const server = serverOf(net);
  const c = new Friend(net, HOME, 'tanker', 'snowpark', undefined, 'convoy');
  c.link.open(a.link.lobby!.code);
  net.run(1);
  c.link.jump();
  net.run(1);
  expect(c.race).not.toBeNull();
  expect(rules(server).side(server.racers[c.you])).toBe(0);
  expect(server.racers[c.you].vehicle.kind).toBe('tanker');
  agree(net, a, b, c);
  const { you } = c;
  c.race = null;
  c.cut();
  net.run(2);
  expect(c.you).toBe(you);
  agree(net, a, b, c);
});

test.each(['leaves', 'falls asleep', 'hides the page'])('a bot drives on for somebody who %s, and the team stays as it is', (how) => {
  const { net, friends: [a, b] } = start();
  net.run(6);
  const server = serverOf(net);
  const before = sides(server);
  const from = server.racers[b.you].progress;
  if (how === 'leaves') b.link.back();
  else if (how === 'falls asleep') b.dead = true;
  else b.hidden = true;
  net.run(8);
  expect(server.racers[b.you].remote).toBe(false);
  expect(server.racers[b.you].progress).toBeGreaterThan(from + 60);
  expect(sides(server)).toEqual(before);
  agree(net, a);
  if (how === 'leaves') return;
  b.dead = b.hidden = false;
  b.link.wake();
  net.run(5);
  expect(server.racers[b.you].remote).toBe(true);
  agree(net, a, b);
  expect(gap(place(b, b.you), server.racers[b.you].vehicle.pos)).toBeLessThan(6);
});

test('whoever comes back beside a teammate is in the same place on every screen, with the same way behind them', () => {
  const { net, friends: [a, b] } = start();
  // Early on somebody is still behind them.
  net.run(5);
  const server = serverOf(net);
  const game = rules(b.race!);
  const me = b.race!.racers[b.you];
  // They let a teammate get past, who is well ahead by the time that they are back.
  const ahead = (): boolean => {
    const mate = game.beside(me)?.mate;
    return !!mate && me.vehicle.crewed && !me.wait && mate.progress < me.progress + 25 && mate.vehicle.speed > 15;
  };
  b.thumbs = (r) => void Object.assign(r.controls, { throttle: 0, brake: 0.3 });
  for (let i = 0; i < 200 && !ahead(); i++) net.run(0.1);
  expect(ahead()).toBe(true);
  b.thumbs = null;
  const was = me.progress;
  b.race!.throwRider(me);
  for (let i = 0; i < 40 && me.ragdoll; i++) net.run(0.1);
  // Without the help they would be back behind the place where they fell. How far ahead the teammate is depends on the traffic.
  expect(me.progress).toBeGreaterThan(was);
  expect(me.progress).toBeLessThan(was + HELP.reach + 40);
  net.run(2.5);
  for (const race of [server, a.race!]) {
    expect(Math.abs(race.racers[b.you].progress - me.progress)).toBeLessThan(12);
    expect(gap(race.racers[b.you].vehicle.pos, me.vehicle.pos)).toBeLessThan(8);
  }
});

test('the tanker fills somebody on their own page, whoever drives it', () => {
  const { net, friends: [a, b] } = start();
  net.run(3);
  const race = b.race!;
  const me = race.racers[b.you];
  const tanker = rules(race).team(0).find((r) => r.vehicle.kind === 'tanker')!;
  expect(tanker.remote).toBe(true);
  b.thumbs = (r) => void (r.controls.boost = false);
  // They stay beside it for as long as they need to.
  const seen = vi.spyOn(rules(race), 'fills').mockImplementation((r) => (r === me ? tanker : null));
  me.fuel = 0.1;
  net.run(2);
  expect(me.fuel).toBeGreaterThan(0.2);
  seen.mockRestore();
  expect(a.race!.racers[b.you].remote).toBe(true);
});

/** Brings a whole team to the bottom on the server, as if they had driven there. */
const home = (server: Race, side: number, but: number[] = []): void => {
  for (const r of rules(server).team(side)) if (!but.includes(r.id)) r.finishedAt = server.time;
};

test('at the bottom people wait for their team, and the match ends for everybody soon after the first team is done', () => {
  const { net, friends: [a, b] } = start();
  net.run(5);
  const server = serverOf(net);
  const [room, told] = [roomOf(net), vi.spyOn(roomOf(net), 'end')];
  // Everybody of the team but one friend is there. Alone that ends nothing, and nobody has to hurry.
  home(server, 0, [b.you]);
  net.run(8);
  expect(room.racing).toBe(true);
  expect(room['overAt']).toBe(room['latest']);
  expect([through(a.race!, a.you, true), through(b.race!, b.you, true)]).toEqual([false, false]);
  a.link.ready();
  net.run(1);
  expect(room.racing).toBe(true);
  expect(a.link.lobby!.ready[0]).toBe(false);
  // Another team is done first.
  home(server, 2);
  net.run(LAST_CALL - 1);
  expect([rules(server).over, through(a.race!, a.you, true)]).toEqual([false, false]);
  net.run(1.5);
  for (const f of [a, b]) {
    expect(through(f.race!, f.you, true)).toBe(true);
    expect(rules(f.race!).table).toEqual(rules(server).table);
  }
  expect(rules(server).table[0]).toBe(2);
  expect(room.racing).toBe(true);
  const table = rules(server).table;
  const left = rules(server).left(0);
  net.run(5);
  expect(told).toHaveBeenCalledTimes(1);
  expect(room.racing).toBe(false);
  for (const f of [a, b]) {
    expect(rules(f.race!).table).toEqual(table);
    expect(Math.abs(rules(f.race!).left(0) - left)).toBeLessThan(15);
    expect(f.race!.racers[a.you].finishedAt).not.toBeNull();
  }
});

test('a room for twenty fills all four teams, and a seat is never taken twice', () => {
  const net = new Network();
  const all = Array.from({ length: 7 }, (_, i) => new Friend(net, HOME, KINDS[i % 2], 'stormcoast', undefined, 'convoy'));
  all[0].link.open();
  net.run(1);
  for (const f of all.slice(1)) f.link.open(all[0].link.lobby!.code);
  net.run(1);
  const room = all[0].link.lobby as Extract<Tell, { t: 'room' }>;
  expect(room.seats!.map((s) => s.side)).toEqual([0, 0, 0, 0, 0, 1, 1]);
  expect(new Set(room.seats!.map((s) => `${s.side} ${s.kind}`)).size).toBe(7);
  expect(room.seats!.every((s) => s.side < CREWS.length)).toBe(true);
});

test.each([true, false])('whoever waits at the bottom sees the right places at the end, also when the page is hidden: %s', (hidden) => {
  const { net, friends: [a, b] } = start();
  net.run(5);
  const server = serverOf(net);
  server.racers[b.you].finishedAt = server.time;
  net.run(3);
  // Meanwhile the rest of their team arrives, and it is done first.
  b.hidden = hidden;
  net.run(5);
  home(server, 0, [b.you]);
  net.run(LAST_CALL + 1);
  const { table } = rules(server);
  const done = rules(server).done(0);
  net.run(6);
  expect(table[0]).toBe(0);
  expect(net.rooms.values().next().value!.racing).toBe(false);
  b.hidden = false;
  net.run(1);
  for (const f of [a, b]) {
    expect(rules(f.race!).table).toEqual(table);
    expect(rules(f.race!).done(0)).toBeCloseTo(done!, 1);
  }
});

test('at the end everybody gets the awards, also whoever is still on the road', () => {
  const { net, friends: [a, b] } = start();
  net.run(5);
  const server = serverOf(net);
  server.racers[a.you].finishedAt = server.time;
  home(server, 2);
  net.run(LAST_CALL - 1);
  expect([a.awards, b.awards]).toEqual([0, 0]);
  net.run(3.5);
  expect(server.racers[b.you].finishedAt).toBeNull();
  expect(Math.min(a.awards, b.awards)).toBeGreaterThan(0);
});

test('a late friend gets on the team of the others, also when a stranger has left a vehicle on another one', () => {
  const net = new Network();
  const [a, b, c] = (['jeep', 'truck', 'bike'] as const).map((kind) => new Friend(net, HOME, kind, 'snowpark', undefined, 'convoy'));
  for (const f of [a, b]) f.link.open();
  net.run(1);
  for (const f of [a, b]) {
    f.link.find();
    net.run(1);
  }
  // An open match begins with any game.
  [...net.rooms.values()].find((r) => r.open)!.play({ mode: 'convoy', map: 'snowpark' });
  for (const f of [a, b]) f.link.ready();
  net.run(6);
  const server = [...net.rooms.values()].find((r) => r.racing)!['race']!;
  const side = (f: Friend): number => rules(server).side(server.racers[f.you]);
  expect(side(a)).not.toBe(side(b));
  const { code } = a.link.lobby!;
  b.link.leave();
  net.run(1);
  c.link.open(code);
  net.run(1);
  c.link.jump();
  net.run(1);
  expect(c.race).not.toBeNull();
  expect(side(c)).toBe(side(a));
});

test('friends without a name keep the one from the room, and nobody else has it', () => {
  const { net, friends } = start(3);
  const seen = friends.map((f) => characterOf(f.link.lobby!.you).name);
  const late = new Friend(net, HOME, 'tanker', 'snowpark', undefined, 'convoy');
  late.link.open(friends[0].link.lobby!.code);
  net.run(1);
  seen.push(characterOf(late.link.lobby!.you).name);
  late.link.jump();
  net.run(1);
  const all = [...friends, late];
  for (const f of all) {
    const names = namesOf(f.race!.racers.map((r) => f.race!.castOf(r.id).name), f.called);
    expect(all.map((g) => names[g.you])).toEqual(seen);
    expect(new Set(names).size).toBe(names.length);
  }
});

test('a bot drives on for somebody who puts the phone down with the page open, until they touch it again', () => {
  const { net, friends: [a, b] } = start();
  const server = serverOf(net);
  const me = b.race!.racers[b.you];
  rules(b.race!).sit(me);
  let hands = true;
  b.busy = () => hands;
  b.thumbs = (r) => void Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0, boost: false });
  net.run(6);
  hands = false;
  roomOf(net)['stirred'] = false;
  net.run(5);
  expect(me.bot).toBe(false);
  const from = me.progress;
  net.run(14);
  expect([me.bot, me.remote]).toEqual([true, false]);
  expect(me.progress).toBeGreaterThan(from + 100);
  // The others see it drive, and the server still takes it from this page.
  expect(server.racers[b.you].remote).toBe(true);
  for (const race of [server, a.race!]) expect(Math.abs(race.racers[b.you].progress - me.progress)).toBeLessThan(12);
  hands = true;
  net.run(0.1);
  expect(me.bot).toBe(false);
  // The time in which they did nothing does not count.
  expect(rules(b.race!).worth(me)).toBeLessThan(0.6);
});

test('pages that nobody touches do not keep a room awake, and are paid nothing', () => {
  const { net, friends: [a] } = racing([HOME], 'snowpark', undefined, 'convoy');
  const me = a.race!.racers[a.you];
  rules(a.race!).sit(me);
  a.busy = () => false;
  // The gas of a phone is always down.
  a.thumbs = (r) => void Object.assign(r.controls, { throttle: 1, brake: 0, steer: 0, boost: false });
  net.run(1);
  roomOf(net)['stirred'] = false;
  net.run(20);
  expect(me.bot).toBe(true);
  expect(roomOf(net)['stirred']).toBe(false);
  expect(rules(a.race!).worth(me)).toBe(0);
});

test('while people vote after a convoy nobody hears of teams, because the next game may be another one', () => {
  const { net, friends: [a, b] } = start();
  net.run(3);
  const server = serverOf(net);
  for (const r of server.racers) r.finishedAt = server.time;
  net.run(6);
  expect(b.link.lobby).toMatchObject({ racing: false, mode: 'convoy', ballot: { chosen: null }, seats: null });
  // The first choice is the same game again. That they have all voted does not cut their time short, so they can still pick another vehicle.
  for (const f of [a, b]) f.link.vote(0);
  net.run(3.5);
  expect(b.link.lobby).toMatchObject({ mode: 'convoy', ballot: { chosen: 0 }, seats: [{ side: 0 }, { side: 0 }] });
  expect(b.link.lobby!.left).toBeGreaterThan(20_000);
});
