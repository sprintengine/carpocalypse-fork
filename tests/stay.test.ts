import { beforeAll, expect, test, vi } from 'vitest';
import type { Room } from '../src/net/room';
import { convoyOf, LAST_CALL } from '../src/sim/convoy';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { through, Watch } from '../src/watch';
import { HOME, racing, WIFI, type Friend, type Network } from './network';
import { doom, trial, TRIAL } from './trial';

vi.setConfig({ testTimeout: 180_000 });
beforeAll(async () => {
  trial();
  vi.spyOn(Math, 'random').mockReturnValue(0.42);
  await initPhysics();
});

const roomOf = (net: Network): Room => [...net.rooms.values()][0];
const serverOf = (net: Network): Race => roomOf(net)['race']!;
/** People who have all just come to the finish, while the bots are still on the way. */
const arrived = (n = 2): { net: Network; friends: Friend[] } => {
  const all = racing([HOME, WIFI, HOME].slice(0, n), 'canyon');
  all.net.run(3);
  const server = serverOf(all.net);
  for (const f of all.friends) server.racers[f.you].finishedAt = server.time;
  all.net.run(0.3);
  return all;
};

test('the room keeps the race going for whoever watches it, everybody sees who that is, and it ends soon after they stop', () => {
  const { net, friends: [a, b] } = arrived();
  b.link.watch('watch');
  net.run(40);
  expect(roomOf(net).racing).toBe(true);
  expect(a.link.lobby).toMatchObject({ racing: true, left: null, watching: [false, true] });
  // Meanwhile the other one votes.
  a.link.vote(1);
  net.run(0.3);
  expect(a.link.lobby!.ballot!.votes).toEqual([1, -1]);
  b.link.watch('no');
  net.run(4);
  // They can still think better of it.
  b.link.watch('watch');
  net.run(10);
  expect(roomOf(net).racing).toBe(true);
  b.link.watch('no');
  net.run(5.5);
  expect(a.link.lobby).toMatchObject({ racing: false, watching: [false, false] });
  expect(a.link.lobby!.clock).toBeGreaterThan(29_000);
  expect(a.link.lobby!.ballot!.votes).toEqual([1, -1]);
});

test('it is over once all the bots are there', () => {
  const { net, friends: [, b] } = arrived();
  b.link.watch('watch');
  net.run(10);
  const server = serverOf(net);
  for (const r of server.racers) r.finishedAt ??= server.time;
  net.run(4);
  expect(b.race!.going).toBe(false);
  expect(roomOf(net).racing).toBe(true);
  net.run(1.5);
  expect(roomOf(net).racing).toBe(false);
});

test('nobody waits for more than two minutes after the last person was through', () => {
  const { net, friends: [a, b] } = racing([HOME, HOME], 'canyon');
  net.run(3);
  const server = serverOf(net);
  // The bots never get there.
  const stay = (): void => server.racers.slice(2).forEach((r) => (r.progress = Math.min(r.progress, 500)));
  server.racers[a.you].finishedAt = server.time;
  a.link.watch('watch');
  net.run(60, stay);
  server.racers[b.you].finishedAt = server.time;
  net.run(118, stay);
  expect(roomOf(net).racing).toBe(true);
  net.run(3, stay);
  expect(roomOf(net).racing).toBe(false);
});

test('the race ends at once when all who do not watch want the next one, and at least one of them is there', () => {
  const { net, friends: [a, b, c] } = arrived(3);
  c.link.watch('watch');
  net.run(8);
  a.link.ready();
  net.run(1);
  expect(roomOf(net).racing).toBe(true);
  b.link.ready();
  net.run(0.3);
  expect(roomOf(net).racing).toBe(false);
  // When everybody watches, nobody is there to hurry them.
  const other = arrived();
  for (const f of other.friends) f.link.watch('watch');
  other.net.run(20);
  expect(roomOf(other.net).racing).toBe(true);
});

test('somebody who has gone back to the garage can want the next race too, and nobody waits for them otherwise', () => {
  const { net, friends: [a, b, c] } = arrived(3);
  c.link.watch('watch');
  b.link.back();
  net.run(8);
  expect(roomOf(net).racing).toBe(true);
  a.link.ready();
  net.run(0.3);
  expect(roomOf(net).racing).toBe(false);
  const other = arrived();
  other.friends[1].link.watch('watch');
  other.friends[0].link.back();
  other.net.run(1);
  other.friends[0].link.ready();
  other.net.run(0.3);
  expect(roomOf(other.net).racing).toBe(false);
});

test('a page that leaves, sleeps or loses its connection does not hold the room', () => {
  const ways: [seconds: number, go: (f: Friend) => void][] = [
    [6, (f) => f.link.back()],
    [6, (f) => f.link.leave()],
    [6, (f) => { f.dead = true; f.cut(); }],
    [15, (f) => (f.hidden = true)],
  ];
  for (const [seconds, go] of ways) {
    const { net, friends: [, b] } = arrived();
    b.link.watch('watch');
    net.run(10);
    expect(roomOf(net).racing).toBe(true);
    go(b);
    net.run(seconds);
    expect(roomOf(net).racing, String(go)).toBe(false);
  }
});

test('whoever watches goes on with it after a short break of the connection', () => {
  const { net, friends: [, b] } = arrived();
  b.link.watch('watch');
  net.run(6);
  b.cut();
  net.run(2, () => b.link.watch('watch'));
  expect(b.link.following).toBe(true);
  net.run(10, () => b.link.watch('watch'));
  expect(b.link.lobby).toMatchObject({ racing: true, watching: [false, true] });
});

test('the results leave a moment to press the button, and that is not watching yet', () => {
  const { net, friends: [a, b] } = arrived();
  for (const f of [a, b]) f.link.watch('may');
  net.run(9);
  expect(a.link.lobby).toMatchObject({ racing: true, watching: [false, false] });
  net.run(1.5);
  expect(roomOf(net).racing).toBe(false);
  // Nobody has to wait for that when everybody wants the next one.
  const other = arrived();
  for (const f of other.friends) {
    f.link.watch('may');
    f.link.ready();
  }
  other.net.run(5.6);
  expect(other.friends.map((f) => f.starts)).toEqual([2, 2]);
});

test('a page that watches by itself does not keep a room awake', () => {
  const { net, friends: [a] } = arrived(1);
  roomOf(net)['stirred'] = false;
  a.link.watch('watch');
  net.run(1);
  expect(roomOf(net)['players'][0].watch).toBe('watch');
  expect(roomOf(net)['stirred']).toBe(false);
});

test('whoever is out and alone in a room watches on, and can race again at once', () => {
  const { net, friends: [a] } = racing([HOME], 'canyon', undefined, TRIAL);
  net.run(4);
  doom(serverOf(net), 0);
  a.link.watch('watch');
  net.run(20, () => a.link.watch('watch'));
  expect(roomOf(net).racing).toBe(true);
  expect(through(a.race!, 0, true)).toBe(false);
  a.race = null;
  a.link.ready();
  net.run(0.6);
  expect(a.starts).toBe(2);
});

test('after the end of a convoy the others still come down and fall off the cliff, and nothing about the result changes', () => {
  const race = new Race(trackOf('snowpark'), ['jeep'], 3, undefined, undefined, undefined, 'convoy');
  const game = convoyOf(race)!;
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += DT) race.step();
  };
  run(5);
  const me = race.racers[0];
  for (const r of game.team(1)) r.finishedAt = race.time;
  run(LAST_CALL + 0.5);
  expect([race.settled, race.going]).toEqual([true, true]);
  const kept = (): unknown => JSON.stringify([game.table, race.standings.map((r) => [r.id, r.place, r.finishedAt]), [0, 1, 2, 3].map((s) => [game.left(s), game.done(s)]), game.paid(me)]);
  const before = kept();
  // This page has its results, so a bot drives on.
  me.bot = true;
  const watch = Watch.team(game, game.side(me));
  watch.tick(race);
  expect(watch.at).toBe(game.last(game.side(me)).id);
  let longest = 0;
  while (race.going && (longest += 1) < 400) {
    run(1);
    watch.tick(race);
  }
  expect(race.going).toBe(false);
  expect(kept()).toBe(before);
  // The last ones still push the others about for a while, and may even hit one that has stopped with a missile.
  run(24);
  const stopped = new Set<number>();
  for (let k = 0; k < 8; k++) {
    run(1);
    for (const r of race.racers) if (r.plunge?.done || Math.abs(r.vehicle.speed) < 3) stopped.add(r.id);
  }
  for (const r of race.racers) if (r.finishedAt === null) expect([r.progress >= race.goal, stopped.has(r.id)]).toEqual([true, true]);
  race.dispose();
});

test('at the bottom of a convoy people see their own team first, and then go on to anybody else on the way', () => {
  const race = new Race(trackOf('snowpark'), ['jeep'], 3, undefined, undefined, undefined, 'convoy');
  const game = convoyOf(race)!;
  while (race.time < 3) race.step();
  const [me] = race.racers;
  const side = game.side(me);
  me.finishedAt = race.time;
  const watch = Watch.team(game, side);
  expect(watch.tick(race)).toBe(true);
  expect(watch.at).toBe(game.last(side).id);
  const seen = [watch.at!];
  for (let i = 0; i < 18; i++) {
    watch.next(race);
    seen.push(watch.at!);
  }
  expect(new Set(seen).size).toBe(19);
  // From the last one of the team it goes on to the others.
  expect(game.side(race.racers[seen[1]])).not.toBe(side);
  for (const r of game.team(side)) r.finishedAt = race.time;
  const other = Watch.team(game, side);
  other.tick(race);
  expect(race.drives(race.racers[other.at!])).toBe(true);
  race.dispose();
});
