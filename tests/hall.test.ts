import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { Hall } from '../src/net/hall';
import type { Send } from '../src/net/room';
import type { Ask, Tell } from '../src/net/wire';
import { teamOf } from '../src/sim/flags';
import { mapsFor, type MapId } from '../src/sim/maps';
import { initPhysics, type Race } from '../src/sim/race';
import type { Choice } from '../src/net/ballot';
import { HOME, Friend, Network, WIFI } from './network';

/** What the next open match begins with. Without this it is drawn by lot. */
const first = vi.hoisted((): { is: { mode: string; map: string } | null } => ({ is: null }));
vi.mock(import('../src/net/ballot'), async (real) => {
  const all = await real();
  return { ...all, anything: () => (first.is as Choice | null) ?? all.anything() };
});

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);
beforeEach(() => {
  first.is = { mode: 'race', map: 'canyon' };
});

type Told<T extends Tell['t']> = Extract<Tell, { t: T }>;
/** A hall on a clock that the test moves. */
function hall(races = 20) {
  let now = 1000;
  const h = new Hall(() => now, { races });
  const run = (seconds: number): void => {
    for (let t = 0; t < seconds; t += 0.05) {
      now += 50;
      h.tick();
    }
  };
  const come = (code?: string, more: { map?: MapId; name?: string; match?: string; token?: string } = {}, from = 'home') => {
    const told: Tell[] = [];
    const send: Send = (d) => void (typeof d === 'string' && told.push(JSON.parse(d) as Tell));
    const no = h.join(send, { t: 'join', kind: 'jeep', code, ...more }, from);
    const last = <T extends Tell['t']>(t: T): Told<T> => told.filter((m): m is Told<T> => m.t === t).at(-1)!;
    return { no, told, send, last, ask: (ask: Exclude<Ask, { t: 'join' }>) => h.hear(send, ask), room: () => last('room') };
  };
  return { h, run, come };
}

test('each person starts in a party of their own, and a code brings friends into it', () => {
  const { h, come } = hall();
  const [a, b] = [come(), come()];
  expect(a.room()).toMatchObject({ code: expect.stringMatching(/^[A-Z]{6}$/) as string, match: null, mates: [true] });
  expect(b.room().code).not.toBe(a.room().code);
  const c = come(a.room().code.toLowerCase());
  expect(a.room()).toMatchObject({ kinds: { length: 2 }, mates: [true, true] });
  expect(c.room().code).toBe(a.room().code);
  expect(come('*ABCDEF').no).toBe('gone');
  expect(h.rooms.size).toBe(2);
});

test('somebody alone who looks for a match gets a race with bots within 20 seconds, and at once when they are ready', () => {
  const { run, come } = hall();
  const a = come();
  a.ask({ t: 'find' });
  expect(a.room()).toMatchObject({ match: expect.any(String) as string, left: 20_000 });
  run(20.1);
  expect(a.last('start').kinds).toHaveLength(1);
  const { come: come2, run: run2 } = hall();
  const b = come2();
  b.ask({ t: 'find' });
  b.ask({ t: 'ready' });
  run2(0.1);
  expect(b.last('start')).toBeDefined();
});

test('two parties that look for a match end up in the same one, and can go apart again', () => {
  const { h, run, come } = hall();
  first.is = { mode: 'flags', map: 'ember' };
  const [a, b] = [come('MUM', { map: 'jungle' }), come('MUM')];
  const c = come('DAD', { map: 'frost' });
  b.ask({ t: 'bots', bots: 'easy' });
  b.ask({ t: 'harm', harm: 'full' });
  a.ask({ t: 'find' });
  run(0.6);
  expect(c.last('playing')).toEqual({ t: 'playing', people: 2 });
  c.ask({ t: 'find' });
  expect(h.rooms.size).toBe(1);
  expect(b.room()).toMatchObject({ code: 'MUM', kinds: { length: 3 }, mates: [true, true, false], map: 'ember', mode: 'flags', bots: 'easy', harm: 'looks' });
  expect(c.room()).toMatchObject({ code: 'DAD', you: 2, mates: [false, false, true], match: b.room().match });
  // A friend with the code finds the party in its match.
  const d = come('MUM');
  expect(d.room()).toMatchObject({ code: 'MUM', match: b.room().match, mates: [true, true, false, true] });
  // Back in their own room, they play what they had picked there.
  b.ask({ t: 'apart' });
  expect(a.room()).toMatchObject({ code: 'MUM', match: null, kinds: { length: 3 }, left: null, map: 'jungle', bots: 'easy', harm: 'full' });
  expect(c.room()).toMatchObject({ code: 'DAD', kinds: { length: 1 } });
  c.ask({ t: 'leave' });
  expect([...h.rooms.keys()]).toEqual(['MUM']);
});

test('whatever people have picked for themselves, they get the match that is open, also one that votes for its next game', () => {
  const { h, come, run } = hall();
  const a = come(undefined, { map: 'ember' });
  a.ask({ t: 'find' });
  const b = come(undefined, { map: 'frost' });
  b.ask({ t: 'find' });
  expect(b.room()).toMatchObject({ match: a.room().match, map: 'canyon', mode: 'race' });
  for (const p of [a, b]) p.ask({ t: 'ready' });
  run(1);
  const { race } = [...h.rooms.values()][0] as unknown as { race: Race };
  for (const r of race.racers.slice(0, 2)) r.finishedAt = race.time;
  run(6);
  expect(a.room()).toMatchObject({ racing: false, ballot: { chosen: null } });
  const c = come();
  c.ask({ t: 'find' });
  expect(c.room()).toMatchObject({ match: a.room().match, racing: false, ballot: { chosen: null } });
});

test('two small matches become one while people vote, and every party stays together', () => {
  const { h, come, run } = hall();
  const race = (p: { room: () => Told<'room'> }): Race => h.rooms.get(p.room().match!)!['race']!;
  const a = come();
  a.ask({ t: 'find' });
  a.ask({ t: 'ready' });
  run(2);
  // Nobody can come into this race any more, so the others get a match of their own.
  race(a).racers[5].progress = race(a).goal * 0.9;
  const [b, c] = [come('MUM'), come('MUM')];
  b.ask({ t: 'find' });
  for (const p of [b, c]) p.ask({ t: 'ready' });
  run(2);
  expect(b.room().match).not.toBe(a.room().match);
  for (const p of [a, b, c]) race(p).racers[p.last('start').you].finishedAt = 1;
  run(4);
  expect(h.rooms.size).toBe(2);
  run(3);
  expect(h.rooms.size).toBe(1);
  expect(a.room()).toMatchObject({ match: b.room().match, racing: false, kinds: { length: 3 }, mates: [false, false, true] });
  expect(b.room().mates).toEqual([true, true, false]);
  // Those who came last have time to vote as well.
  expect(a.room().left).toBeGreaterThan(18_000);
  a.ask({ t: 'vote', n: 1 });
  expect(b.room().ballot!.votes).toEqual([-1, -1, 1]);
});

test('a party only goes to a race in which each of them gets a vehicle, and whoever has lost the connection gets none', () => {
  const { h, come, run } = hall();
  const a = come();
  a.ask({ t: 'find' });
  a.ask({ t: 'ready' });
  run(2);
  const race = h.rooms.get(a.room().match!)!['race']!;
  const [b, c] = [come('MUM'), come('MUM')];
  h.lost(c.send);
  // One bot is left, and they are two.
  for (const r of race.racers.slice(2)) r.finishedAt = 1;
  b.ask({ t: 'find' });
  expect(b.room()).toMatchObject({ racing: false, kinds: { length: 2 } });
  for (const r of race.racers.slice(2)) r.finishedAt = null;
  b.ask({ t: 'apart' });
  b.ask({ t: 'find' });
  expect(b.room()).toMatchObject({ match: a.room().match, racing: true });
  expect(b.last('start')).toBeDefined();
  expect(race.late.size).toBe(1);
});

test('a new match begins with any game, on a map that fits it', () => {
  first.is = null;
  for (let i = 0; i < 30; i++) {
    const { come } = hall();
    const a = come();
    a.ask({ t: 'find' });
    const { map, mode, left } = a.room();
    expect(mapsFor(mode)).toContain(map);
    expect(left).toBe(20_000);
  }
});

test('in an open match nobody picks the map alone', () => {
  const { come } = hall();
  const a = come(undefined, { map: 'canyon' });
  a.ask({ t: 'find' });
  a.ask({ t: 'swap', n: 0, map: 'ember', mode: 'flags' });
  a.ask({ t: 'add', map: 'ember', mode: 'flags' });
  a.ask({ t: 'bots', bots: 'easy' });
  expect(a.room()).toMatchObject({ map: 'canyon', mode: 'race', bots: 'carnage' });
});

test('whoever arrives late has time to pick a vehicle, but nobody can put off the start for ever', () => {
  const { come, run } = hall();
  const a = come();
  a.ask({ t: 'find' });
  run(18);
  come().ask({ t: 'find' });
  expect(a.room().left).toBeGreaterThan(9_000);
  for (let i = 0; i < 4; i++) {
    run(8);
    if (!a.last('start')) come().ask({ t: 'find' });
  }
  expect(a.last('start')).toBeDefined();
});

test('somebody who comes during a race can take over a bot, and everybody hears of it', () => {
  const { h, come, run } = hall();
  const a = come(undefined, { map: 'canyon' });
  a.ask({ t: 'find' });
  a.ask({ t: 'ready' });
  run(8);
  const b = come(undefined, { name: 'Zoë' });
  b.ask({ t: 'find' });
  expect(b.room()).toMatchObject({ racing: true, match: a.room().match });
  const { you, late, kinds } = b.last('start');
  expect(kinds).toHaveLength(1);
  expect(you).toBeGreaterThan(0);
  expect(late).toEqual([you]);
  expect(a.last('late')).toEqual({ t: 'late', id: you, name: 'Zoë', face: '', fit: {} });
  expect(b.last('start').seed).toBe(a.last('start').seed);
  // They cannot jump twice, and the party cannot walk off with the race.
  b.ask({ t: 'jump' });
  b.ask({ t: 'apart' });
  expect(b.last('sorry')).toMatchObject({ why: 'racing' });
  expect(b.told.filter((m) => m.t === 'start')).toHaveLength(1);
  expect(b.room().match).toBe(a.room().match);
  // Near the end it is not worth it any more, and they are told so without asking.
  const c = come(b.room().code);
  expect(c.room().late).toBe(true);
  const race = [...h.rooms.values()][0]['race']!;
  race.racers[5].progress = race.track.distance(race.laps) * 0.9;
  run(2);
  expect(c.room().late).toBe(false);
  c.ask({ t: 'jump' });
  expect(c.last('start')).toBeUndefined();
  // Whoever looks for a match now gets a new one, which starts sooner than the next race there.
  const d = come();
  d.ask({ t: 'find' });
  expect(d.room()).toMatchObject({ racing: false, kinds: { length: 1 } });
});

test('in a match between teams a party stays together, and the teams stay equally big', () => {
  first.is = { mode: 'flags', map: 'ember' };
  const teams = (sizes: number[]): number[][] => {
    const { come, run } = hall();
    const all = sizes.flatMap((n, i) => Array.from({ length: n }, () => ({ i, p: come(`PARTY${i}`, { map: 'ember' }) })));
    for (const i of sizes.keys()) all.find((x) => x.i === i)!.p.ask({ t: 'find' });
    for (const { p } of all) p.ask({ t: 'ready' });
    run(0.1);
    return sizes.map((_, i) => all.filter((x) => x.i === i).map((x) => teamOf(x.p.last('start').you)));
  };
  expect(teams([2, 2]).map((t) => new Set(t).size)).toEqual([1, 1]);
  expect(teams([1, 1, 2]).at(-1)!).toSatisfy((t: number[]) => t[0] === t[1]);
  const [three, one] = teams([3, 1]);
  expect([...three, ...one].filter((t) => t === 0)).toHaveLength(2);
});

test('a match is over when everybody has left, and the server only runs so many races', () => {
  const { h, come, run } = hall(1);
  const [a, b] = [come('AAA'), come('BBB')];
  for (const p of [a, b]) {
    p.ask({ t: 'ready' });
  }
  run(4);
  expect([a, b].filter((p) => p.last('start'))).toHaveLength(1);
  expect(b.room().left).toBeGreaterThan(0);
  a.ask({ t: 'leave' });
  run(6);
  expect(b.last('start')).toBeDefined();
  const c = come();
  c.ask({ t: 'find' });
  expect(h.rooms.size).toBe(2);
  h.lost(c.send);
  run(25);
  expect(h.rooms.size).toBe(1);
});

test('a party can leave when one of them has lost the connection in the race, and look for a match after a private one', () => {
  const { h, come, run } = hall();
  const [a, b, c] = [come('MUM'), come('MUM'), come('DAD')];
  a.ask({ t: 'find' });
  c.ask({ t: 'find' });
  for (const p of [a, b, c]) p.ask({ t: 'ready' });
  run(3);
  a.ask({ t: 'back' });
  h.lost(b.send);
  a.ask({ t: 'apart' });
  expect(a.last('sorry')).toMatchObject({ why: 'racing' });
  run(21);
  a.ask({ t: 'apart' });
  expect(a.room()).toMatchObject({ match: null, racing: false, kinds: { length: 2 } });
  a.ask({ t: 'find' });
  expect(a.room()).toMatchObject({ match: c.room().match, racing: true });
  expect(a.last('start').seed).toBe(c.last('start').seed);
});

test('rooms count for the address of whoever opens them, and one address cannot take every race', () => {
  const { come, run } = hall(5);
  const host = come(undefined, {}, 'host');
  host.ask({ t: 'find' });
  const others = Array.from({ length: 5 }, () => come(undefined, {}, 'far'));
  for (const p of others) {
    p.ask({ t: 'find' });
    p.ask({ t: 'apart' });
    p.ask({ t: 'ready' });
  }
  host.ask({ t: 'ready' });
  run(0.2);
  expect(others.filter((p) => p.last('start'))).toHaveLength(3);
  expect(others.at(-1)!.room()).toMatchObject({ busy: true });
  expect(host.last('start')).toBeDefined();
});

test('a match comes back with its people after the server has restarted', () => {
  const net = new Network();
  const [a, b] = [new Friend(net, HOME), new Friend(net, WIFI)];
  for (const f of [a, b]) f.link.open();
  net.run(1);
  for (const f of [a, b]) {
    f.link.find();
    net.run(1);
  }
  const { match } = a.link.lobby!;
  expect(b.link.lobby!.match).toBe(match);
  for (const r of net.rooms.values()) r.close();
  net.rooms.clear();
  for (const f of [a, b]) f.cut();
  net.run(6);
  for (const f of [a, b]) expect(f.link.lobby).toMatchObject({ match, kinds: { length: 2 } });
  expect(a.link.lobby!.code).not.toBe(b.link.lobby!.code);
});

test('somebody who jumps in drives the vehicle on, and everybody sees it in the same place', () => {
  const net = new Network();
  const [a, b] = [new Friend(net, HOME), new Friend(net, WIFI)];
  a.link.open();
  net.run(1);
  a.link.find();
  net.run(1);
  a.link.ready();
  net.run(12);
  b.link.open();
  net.run(1);
  b.link.find();
  net.run(1);
  b.link.jump();
  net.run(5);
  const server = [...net.rooms.values()][0]['race']!;
  const r = server.racers[b.you];
  expect(b.you).toBeGreaterThan(0);
  expect(r).toMatchObject({ remote: true, bot: false });
  const at = [a.race!, b.race!, server].map((x) => x.racers[b.you].vehicle.pos);
  for (const p of at) expect(Math.hypot(p.x - at[1].x, p.z - at[1].z)).toBeLessThan(4);
  expect(b.race!.racers[b.you].progress).toBeGreaterThan(20);
  expect(b.race!.time).toBeCloseTo(server.time, 0);
});

test('everybody sees the pictures of the others, also of somebody who jumps in, and only pictures that exist', () => {
  const { h, come, run } = hall();
  const told: Tell[] = [];
  const send: Send = (d) => void (typeof d === 'string' && told.push(JSON.parse(d) as Tell));
  h.join(send, { t: 'join', kind: 'jeep', code: 'MUM', face: 'wolf' }, 'home');
  const b = come('MUM');
  b.ask({ t: 'face', face: '<img>' as 'cat' });
  expect(b.room().faces).toEqual(['wolf', '']);
  b.ask({ t: 'face', face: 'cat' });
  expect(b.room().faces).toEqual(['wolf', 'cat']);
  h.hear(send, { t: 'ready' });
  b.ask({ t: 'ready' });
  run(5.1);
  expect(b.last('start').faces).toEqual(['wolf', 'cat']);
  const c = come('MUM');
  c.ask({ t: 'face', face: 'frog' });
  c.ask({ t: 'jump' });
  const { you, faces } = c.last('start');
  expect(b.last('late')).toMatchObject({ id: you, face: 'frog' });
  expect(faces[you]).toBe('frog');
  expect(faces.filter(Boolean)).toHaveLength(3);
});

test.each([
  ['at once', 0, 0],
  ['after a slow start', 0, 2],
  ['after a stop on the way', 0.5, 2],
])('whoever jumps in knows the fences that are down and the bombs on the road, %s', (_, run, slow) => {
  const net = new Network();
  const a = new Friend(net, HOME);
  a.link.open();
  net.run(1);
  a.link.find();
  net.run(1);
  a.link.ready();
  net.run(8);
  const server = [...net.rooms.values()].find((r) => r.racing)!['race']!;
  const b = new Friend(net, HOME, 'bike');
  // Whoever comes with a code can look around first.
  b.link.open(a.link.lobby!.code);
  net.run(1);
  const fences = server.props.flatMap((p, i) => (p.kind === 'fence' ? [i] : []));
  const told: number[] = [];
  b.link.onFences = (broken) => void told.push(...broken);
  const drop = (id: number): void => {
    server.bombs.drop(server.racers[id]);
    // High up nobody drives into it.
    Object.assign(server.bombs.list.at(-1)!, { lies: true, pos: { x: 0, y: 500 + id, z: 0 } });
  };
  drop(4);
  server.broken.add(fences[0]);
  b.hidden = !run;
  b.link.jump();
  net.run(run || 0.2);
  expect(b.race).not.toBeNull();
  b.hidden = true;
  net.run(slow / 2);
  drop(5);
  // The one in the vehicle that they get has just dropped one too.
  drop(b.you);
  server.broken.add(fences[1]);
  net.run(slow / 2);
  b.hidden = false;
  net.run(1.5);
  const high = (r: Race): number[][] => r.bombs.list.filter((x) => x.pos.y > 400).map((x) => [x.owner, x.pos.y]).sort((x, y) => x[0] - y[0]);
  expect(high(server)).toHaveLength(3);
  expect(high(b.race!)).toEqual(high(server));
  // The one that they get may have been the first to drop one, and then two of them have the same owner.
  const ages = (r: Race): number[] => r.bombs.list.filter((x) => x.pos.y > 400).map((x) => x.age).sort((x, y) => x - y);
  ages(b.race!).forEach((age, i) => expect(Math.abs(age - ages(server)[i])).toBeLessThan(0.3));
  expect([...b.race!.broken]).toEqual(expect.arrayContaining(fences.slice(0, 2)));
  expect(told).toEqual(expect.arrayContaining(fences.slice(0, 2)));
});
