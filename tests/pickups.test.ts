import { beforeAll, expect, test, vi } from 'vitest';
import { readMine, readNews, writeMine, writeNews } from '../src/net/wire';
import { mapsFor, trackOf, type MapId } from '../src/sim/maps';
import { DOOM, PICKUP, pieceAt, type Pickup } from '../src/sim/pickups';
import { DT, initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { len, sub } from '../src/sim/vec';
import { HOME, MOBILE, racing, WIFI } from './network';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(() => initPhysics());

const maps = mapsFor('race');

/** Puts somebody on the road at a place on the first lap. */
function put(race: Race, r: Racer, s: number, lane = 0, speed = 0): void {
  const { track } = race;
  const route = track.net ? track.routes.find((q) => s >= q.s0 && s <= q.s1)! : track.main;
  const p = track.sampleAt(route, s);
  r.vehicle.place(race['roadPoint'](p, lane, 1), Math.atan2(p.tx, p.tz), speed);
  Object.assign(r, { s: p.s, route, progress: p.s - track.startS, wait: 0, burn: 0 });
}
/** A race that is under way. Everybody except the first few has finished and stands out of the way. */
function begun(map: MapId = 'canyon', people = 2): Race {
  const race = new Race(trackOf(map), Array(people).fill('jeep'), 3, 3);
  race.time = PICKUP.doom.from + 1;
  for (const r of race.racers.slice(people)) Object.assign(r, { finishedAt: 0, remote: true });
  for (const r of race.racers.slice(people)) r.vehicle.body.setEnabled(false);
  return race;
}
const step = (race: Race, seconds: number, each: () => void = () => {}): RaceEvent[] => {
  const seen: RaceEvent[] = [];
  for (let t = 0; t < seconds; t += DT) {
    race.step();
    each();
    seen.push(...race.events);
    race.events = [];
  }
  return seen;
};
const find = (race: Race, what: Pickup): number => race.pickups!.places.findIndex((p) => p.what === what);
/** Puts somebody right on top of one of them. */
function onto(race: Race, r: Racer, i: number): void {
  const q = race.pickups!.places[i];
  const p = race.track.sampleAt(q.route, q.s);
  r.vehicle.place({ x: q.x, y: q.y + 1, z: q.z }, Math.atan2(p.tx, p.tz), 0);
  Object.assign(r, { s: q.s, route: q.route, progress: q.s - race.track.startS, wait: 0, burn: 0 });
}

test.each(maps)('there are some of both on %s, on solid road and away from each other', (map) => {
  const race = new Race(trackOf(map), [], 1);
  const { places } = race.pickups!;
  expect(places.filter((p) => p.what === 'charge').length).toBeGreaterThan(2);
  expect(places.filter((p) => p.what === 'doom').length).toBeGreaterThan(0);
  for (const p of places) {
    const q = race.track.sampleAt(p.route, p.s);
    expect(q.solid).toBe(true);
    expect(Math.abs(p.lane)).toBeLessThan(q.half - 2);
    expect(Math.abs(p.y - race.track.floorAt(p.x, p.y + 1, p.z))).toBeLessThan(0.6);
    for (const o of places) if (o !== p) expect(Math.hypot(o.x - p.x, o.z - p.z)).toBeGreaterThan(35);
  }
  race.dispose();
});

test('only races have them', () => {
  for (const mode of ['flags', 'infected'] as const) {
    const race = new Race(trackOf(mapsFor(mode)[0]), [], 1, undefined, undefined, undefined, mode);
    expect(race.pickups).toBeNull();
    race.dispose();
  }
});

test('a refill fills the special move of one of two who touch it together, and is away for a while', () => {
  const race = begun();
  const [a, b] = race.racers;
  const i = find(race, 'charge');
  a.charge = b.charge = 0;
  onto(race, a, i);
  onto(race, b, i);
  // The second one is a little further away.
  const { x, y, z } = b.vehicle.pos;
  const p = race.track.sampleAt(race.track.main, race.pickups!.places[i].s);
  b.vehicle.place({ x: x - p.tx * 1.5, y: y + 2, z: z - p.tz * 1.5 }, Math.atan2(p.tx, p.tz), 0);
  const seen = step(race, DT);
  expect(seen.filter((e) => e.type === 'pickup')).toMatchObject([{ id: a.id, what: 'charge' }]);
  expect(a.charge).toBe(1);
  expect(b.charge).toBeLessThan(0.1);
  expect(race.pickups!.up(i)).toBe(false);
  race.time += PICKUP.charge.again + 0.1;
  expect(race.pickups!.up(i)).toBe(true);
  race.dispose();
});

test('whoever leads cannot take a disaster, and somebody further back can', () => {
  const race = begun();
  const [a, b] = race.racers;
  const i = find(race, 'doom');
  const { s } = race.pickups!.places[i];
  put(race, b, s - 200);
  onto(race, a, i);
  step(race, 0.1);
  expect(a.holds).toBe(false);
  expect(race.pickups!.up(i)).toBe(true);
  put(race, a, s + 200);
  onto(race, b, i);
  step(race, 0.1);
  expect(b.holds).toBe(true);
  expect(race.pickups!.up(i)).toBe(false);
  race.dispose();
});

test('the button calls down the disaster first, and then uses the special move as before', () => {
  const race = begun();
  const [a, b] = race.racers;
  put(race, a, 300, 0, 25);
  put(race, b, 420, 0, 25);
  a.charge = 1;
  a.holds = true;
  a.controls.move = true;
  let seen = step(race, 0.1);
  expect(seen.some((e) => e.type === 'strike' && e.id === a.id)).toBe(true);
  expect(seen.some((e) => e.type === 'move')).toBe(false);
  expect(a).toMatchObject({ charge: 1, holds: false });
  a.controls.move = true;
  seen = step(race, 0.1);
  expect(seen.some((e) => e.type === 'move')).toBe(true);
  race.dispose();
});

test('with nobody far enough ahead the button is the special move, and the disaster is kept', () => {
  const race = begun();
  const [a, b] = race.racers;
  put(race, a, 300, 0, 20);
  put(race, b, 300 + DOOM.gap / 2, 0, 20);
  Object.assign(a, { charge: 1, holds: true });
  a.controls.move = true;
  const seen = step(race, 0.1);
  expect(seen.some((e) => e.type === 'move')).toBe(true);
  expect(a.holds).toBe(true);
  expect(race.pickups!.strike).toBeNull();
  race.dispose();
});

test.each(maps)('on %s it slows down a leader who drives on, without a wreck, and never whoever called it', (map) => {
  let [hits, calls] = [0, 0];
  for (const s of [0.2, 0.35, 0.5, 0.65]) {
    const race = begun(map);
    const [a, b] = race.racers;
    const at = race.track.length * s;
    put(race, a, at - 90, 0, 24);
    put(race, b, at, 0, 24);
    a.bot = b.bot = true;
    // Neither of them sees it coming.
    race.pickups!.lane = (_r, lane) => lane;
    a.holds = true;
    race.pickups!.call(a);
    let least = Infinity;
    let hit = false;
    const seen = step(race, 9, () => {
      const { strike } = race.pickups!;
      hit ||= race.events.some((e) => e.type === 'crushed');
      if (hit) least = Math.min(least, len(b.vehicle.body.linvel()));
      if (strike) calls = Math.max(calls, strike.n);
    });
    const crushed = seen.filter((e) => e.type === 'crushed');
    expect(crushed.every((e) => e.type === 'crushed' && e.id === b.id && e.by === a.id)).toBe(true);
    expect(crushed.length).toBeLessThan(2);
    if (crushed.length) {
      hits++;
      expect(least).toBeLessThan(14);
    }
    expect(race.pickups!.strike).toBeNull();
    race.dispose();
  }
  expect(calls).toBe(1);
  expect(hits).toBeGreaterThan(1);
});

test('one side of the road stays free, so whoever sees the marks gets through', () => {
  for (const s of [300, 700, 1300]) {
    const race = begun();
    const [a, b] = race.racers;
    put(race, a, s - 100, 0, 24);
    put(race, b, s, 0, 24);
    a.holds = true;
    race.pickups!.call(a);
    step(race, DT);
    for (const q of race.pickups!.strike!.pieces) {
      const lane = (q.to.z - q.p.z) * q.p.tx - (q.to.x - q.p.x) * q.p.tz;
      // A jeep fits between a piece and the edge of the road.
      expect(Math.abs(q.free - lane) - 1.7 - 1.1).toBeGreaterThan(0.1);
      expect(Math.abs(q.free)).toBeLessThan(q.p.half - 1);
    }
    race.dispose();
  }
});

test('on the narrow roads of the jungle there is room beside the trees, too', () => {
  const race = begun('jungle');
  const { track } = race;
  let narrow = 0;
  for (let s = 0; s < track.length; s += 40) for (const open of [1, -1]) {
    const call = { n: 1, by: 0, since: 0, route: 0, s, far: 60, pace: 25, open };
    for (const q of race.pickups!['plan'](call)) {
      if (q.p.half < 4) narrow++;
      const free = { x: q.p.x - q.p.tz * q.free, z: q.p.z + q.p.tx * q.free };
      for (const k of [-1, 0, 1]) {
        const [x, z] = [q.to.x + q.along.x * k, q.to.z + q.along.z * k];
        expect(Math.hypot(x - free.x, z - free.z)).toBeGreaterThan(0.8 + 0.9 + 1.1);
      }
    }
  }
  expect(narrow).toBeGreaterThan(0);
  race.dispose();
});

test('pressing twice does not use up the special move while the server has not answered', () => {
  const race = begun();
  const [a, b] = race.racers;
  put(race, a, 300, 0, 25);
  put(race, b, 420, 0, 25);
  race.judge = false;
  Object.assign(a, { charge: 1, holds: true });
  a.controls.move = true;
  step(race, 0.1);
  a.controls.move = true;
  expect(step(race, 0.1).some((e) => e.type === 'move')).toBe(false);
  expect(a.calls).toBeGreaterThan(0);
  expect(race.pickups!.ready(a)).toBe(true);
  race.dispose();
});

test('others believe a second move right after the first one when there was a refill in between', () => {
  const race = begun();
  const a = race.racers[0];
  put(race, a, 300, 0, 25);
  a.remote = true;
  race.moves.hear(a, { uses: 1, whom: [], spent: false }, false);
  step(race, 0.3);
  race.moves.hear(a, { uses: 2, whom: [], spent: false }, false);
  expect(step(race, DT).some((e) => e.type === 'move')).toBe(false);
  const taken = race.pickups!.taken.map((q) => ({ ...q }));
  taken[find(race, 'charge')] = { at: race.time, by: a.id, uses: 2 };
  // One message may tell of the refill and of the move after it.
  race.pickups!.expect({ taken, call: null });
  race.moves.hear(a, { uses: 3, whom: [], spent: false }, false);
  expect(race.events.some((e) => e.type === 'move')).toBe(true);
  race.dispose();
});

test('a bot whose call does not begin at once waits, also when there is nobody left to call it on', () => {
  const race = begun();
  const [a, b] = race.racers;
  a.bot = true;
  put(race, a, 300, 0, 20);
  put(race, b, 310, 0, 20);
  a.holds = true;
  for (let i = 0; i < 60; i++) {
    a.calls = 1;
    race.step();
  }
  expect(a.holds).toBe(true);
  expect(race.pickups!.wise(a)).toBe(false);
  race.dispose();
});

test('a refill from while a bot stood in for somebody is there when they come back', () => {
  const { net, friends: [f] } = racing([HOME, HOME]);
  net.run(6);
  const server = [...net.rooms.values()][0]['race']!;
  for (const race of [server, f.race!]) race.moves.wise = () => false;
  f.dead = true;
  net.run(4.5);
  // The bot has used the move, and has driven through a refill after that.
  const r = server.racers[f.you];
  Object.assign(r, { charge: 1, uses: (r.uses + 1) % 16 });
  server.pickups!.taken[find(server, 'charge')] = { at: server.time, by: f.you, uses: r.uses };
  f.race!.racers[f.you].charge = 0;
  f.dead = false;
  f.cut();
  net.run(3);
  expect(f.race!.racers[f.you].charge).toBe(1);
});

test('every disaster can still be called down after somebody has taken it', () => {
  for (const map of maps) {
    const race = begun(map);
    const { track } = race;
    const [a, b] = race.racers;
    if (!track.round) for (const p of race.pickups!.places) if (p.what === 'doom') expect(track.length - p.s).toBeGreaterThan(700);
    a.progress = track.distance(3) - 600;
    b.progress = track.distance(3) - 500;
    expect(race.pickups!.mayTake(a, 'doom')).toBe(false);
    race.dispose();
  }
});

test('a move that arrives just after a refill does not use it up', () => {
  const race = begun();
  const a = race.racers[0];
  a.remote = true;
  race.pickups!['give'](a, find(race, 'charge'));
  const hear = (uses: number, spent: boolean): boolean => {
    race.moves.hear(a, { uses, whom: [], spent }, false);
    return step(race, DT).some((e) => e.type === 'move');
  };
  expect(hear(1, false)).toBe(true);
  expect(a.charge).toBe(1);
  expect(hear(2, true)).toBe(true);
  expect(a.charge).toBeLessThan(0.1);
  // One refill is good for one move, whatever their computer says.
  expect(hear(3, false)).toBe(false);
  for (let n = 0; n < 100; n++) step(race, DT);
  race.pickups!['give'](a, find(race, 'charge'));
  expect(hear(4, false)).toBe(true);
  expect(hear(5, false)).toBe(true);
  expect(hear(6, false)).toBe(false);
  // A move that did come out of the refill uses it up at once.
  for (let n = 0; n < 100; n++) step(race, DT);
  race.pickups!['give'](a, find(race, 'charge'));
  expect(hear(7, true)).toBe(true);
  expect(a.charge).toBeLessThan(0.1);
  // It can also be from the refill before.
  for (let n = 0; n < 100; n++) step(race, DT);
  for (let n = 0; n < 2; n++) race.pickups!['give'](a, find(race, 'charge'));
  expect(hear(8, true)).toBe(true);
  expect(a.charge).toBe(1);
  expect(hear(9, true)).toBe(true);
  expect(a.charge).toBeLessThan(0.1);
  // No message takes so long.
  for (let n = 0; n < 100; n++) step(race, DT);
  race.pickups!['give'](a, find(race, 'charge'));
  for (let n = 0; n < 100; n++) step(race, DT);
  expect(hear(10, false)).toBe(true);
  expect(a.charge).toBeLessThan(0.1);
  race.dispose();
});

test('the button is for the special move while the leader is on a shortcut that is too narrow for a disaster', () => {
  const race = begun('jungle');
  const { track } = race;
  const [a, b] = race.racers;
  const thin = (q: (typeof track.branches)[number]): number => Math.min(...q.samples.map((p) => p.half));
  const trunk = track.branches.reduce((m, q) => (thin(q) < thin(m) ? q : m));
  Object.assign(a, { holds: true, charge: 1, progress: 1000 });
  Object.assign(b, { route: trunk, s: trunk.s0 + 20, progress: 1200 });
  race.pickups!['target'] = () => b;
  race.pickups!['looked'] = null;
  expect(race.pickups!['seek'](a, b)).toBe(null);
  expect(race.pickups!.ready(a)).toBe(false);
  // On the road again it is for the disaster.
  Object.assign(b, { route: track.main, s: 100 });
  race.pickups!['looked'] = null;
  expect(race.pickups!.ready(a)).toBe(true);
  race.dispose();
});

test('a refill that somebody got while the connection was down still counts', () => {
  const race = begun();
  const a = race.racers[0];
  a.charge = 0;
  const taken = race.pickups!.taken.map((q) => ({ ...q }));
  taken[find(race, 'charge')] = { at: race.time - 1.5, by: a.id, uses: a.uses };
  const hear = (uses: number): void => {
    race.pickups!.expect({ taken, call: null });
    race.pickups!.hear({ taken, call: null }, race.racers.map((r) => (r === a ? uses : r.uses)), true);
  };
  hear(a.uses);
  expect(a.charge).toBe(1);
  expect(race.events.some((e) => e.type === 'pickup')).toBe(false);
  // It does not count when the bot that stood in for them has used it since.
  a.charge = 0;
  taken[find(race, 'charge')] = { at: race.time - 1.2, by: a.id, uses: 1 };
  hear(2);
  expect(a.charge).toBe(0);
  // It does when the bot had used the move before that, which this computer has not heard of.
  taken[find(race, 'charge')] = { at: race.time - 1.3, by: a.id, uses: 2 };
  hear(2);
  expect(a.charge).toBe(1);
  // And it does when they had used it themselves just before the refill, and the server heard of that just after it.
  Object.assign(a, { charge: 0, uses: 3, used: 1.6 });
  taken[find(race, 'charge')] = { at: race.time - 1.5, by: a.id, uses: 2 };
  hear(3);
  expect(a.charge).toBe(1);
  race.dispose();
});

test('none comes down behind the finish, or together with the one of the map', () => {
  const race = begun('canyon');
  const [a, b] = race.racers;
  const { track } = race;
  a.holds = true;
  put(race, a, 300);
  put(race, b, 420);
  expect(race.pickups!.ready(a)).toBe(true);
  const { s } = race.calamity!.plan.meets(track.main);
  const near = track.distance(3) - track.length + ((s - track.startS + track.length) % track.length) - 200;
  Object.assign(b, { progress: near });
  expect(race.pickups!.ready(a)).toBe(false);
  race.calamity!.since = 0;
  race.time = 100;
  expect(race.pickups!.ready(a)).toBe(true);
  b.progress = track.distance(3) - 200;
  expect(race.pickups!.ready(a)).toBe(false);
  race.dispose();
});

test('it is over before whoever called it gets there', () => {
  const race = begun();
  const [a, b] = race.racers;
  put(race, a, 340 - DOOM.gap - 10, 0, 26);
  put(race, b, 340, 0, 26);
  a.bot = b.bot = true;
  a.holds = true;
  race.pickups!.call(a);
  let begun_ = false;
  step(race, 8, () => {
    const s = race.pickups!.strike;
    if (!s) return;
    begun_ = true;
    for (const q of s.pieces) if (pieceAt(q, race.pickups!.age)) expect(len(sub(a.vehicle.pos, q.to))).toBeGreaterThan(5);
  });
  expect(begun_).toBe(true);
  race.dispose();
});

test('the messages carry all of it', () => {
  const race = begun();
  const [a, b] = race.racers;
  put(race, a, 300, 0, 20);
  put(race, b, 420, 0, 20);
  const told = () => readNews(writeNews(race).buffer as ArrayBuffer);
  expect(told().pickups!.call).toBeNull();
  expect(told().pickups!.taken).toHaveLength(race.pickups!.places.length);
  expect(told().racers).toHaveLength(race.racers.length);
  a.holds = true;
  a.calls = 1;
  expect(readMine(writeMine(a, 1, 2, 3))!.me).toMatchObject({ holds: true, calls: true, armed: true });
  expect(told().racers.map((r) => r.moving.holds)).toEqual(race.racers.map((r) => r === a));
  a.calls = 0;
  race.pickups!.call(a);
  race.pickups!.taken[1] = { at: 12.5, by: 3, uses: 7 };
  step(race, DT);
  const { call, taken } = told().pickups!;
  expect(taken[1]).toEqual({ at: 12.5, by: 3, uses: 7 });
  expect(call).toMatchObject({ n: 1, by: 0, route: 0 });
  // Everybody works out the same places from it.
  const other = begun();
  other.time = race.time;
  other.pickups!.hear({ call, taken }, other.racers.map((r) => r.uses), false);
  expect(other.pickups!.strike!.pieces.map((q) => q.to)).toEqual(race.pickups!.strike!.pieces.map((q) => q.to));
  other.dispose();
  race.dispose();
});

test('online the server gives it to one of them, and everybody sees the same disaster', () => {
  const { net, friends } = racing([WIFI, MOBILE]);
  net.run(8);
  const server = [...net.rooms.values()][0]['race']!;
  const [a, b] = friends;
  const events: RaceEvent[][] = [[], []];
  // The tests throw the events away with each frame, so this listens before that.
  friends.forEach((f, i) => {
    const { give, hit } = f.race!.pickups! as unknown as { give: (...a: unknown[]) => void; hit: (...a: unknown[]) => void };
    Object.assign(f.race!.pickups!, {
      give: (...q: unknown[]) => (events[i].push({ type: 'pickup' } as RaceEvent), give.apply(f.race!.pickups, q)),
      hit: (...q: unknown[]) => (events[i].push({ type: 'crushed' } as RaceEvent), hit.apply(f.race!.pickups, q)),
    });
  });
  // The first friend takes a refill.
  const i = find(server, 'charge');
  server.pickups!.taken[i] = { at: server.time, by: a.you, uses: server.racers[a.you].uses };
  // The bot that drives for them would use the move at once.
  a.race!.moves.wise = () => false;
  a.race!.racers[a.you].charge = 0;
  net.run(0.4);
  expect(a.race!.racers[a.you].charge).toBe(1);
  for (const f of friends) expect(f.race!.pickups!.up(i)).toBe(false);
  expect(events.map((e) => e.filter((q) => q.type === 'pickup').length)).toEqual([1, 1]);
  // The last of the two has a disaster and presses the button, however slow the connection is.
  server.time = Math.max(server.time, 5);
  const back = server.standings.filter((r) => r.id === a.you || r.id === b.you).at(-1)!;
  const f = friends.find((q) => q.you === back.id)!;
  // None of the bots calls one down meanwhile.
  for (const race of [server, ...friends.map((q) => q.race!)]) race.pickups!.wise = () => false;
  back.holds = true;
  net.run(0.4);
  const me = f.race!.racers[f.you];
  expect(me.holds).toBe(true);
  expect(friends.find((q) => q !== f)!.race!.racers[f.you].holds).toBe(true);
  for (let n = 0; n < 40 && !f.race!.pickups!.ready(me); n++) net.run(0.25);
  expect(f.race!.pickups!.ready(me)).toBe(true);
  f.race!.pickups!.call(me);
  // A lost packet can hold up either way.
  for (let n = 0; n < 40 && friends.some((q) => !q.race!.pickups!.strike); n++) net.run(0.05);
  const { strike } = server.pickups!;
  expect(strike).toMatchObject({ by: f.you });
  expect(me.holds).toBe(false);
  for (const q of friends) {
    expect(q.race!.pickups!.strike!.pieces.map((p) => p.to)).toEqual(strike!.pieces.map((p) => p.to));
    expect(Math.abs(q.race!.pickups!.age - server.pickups!.age)).toBeLessThan(0.35);
  }
  net.run(8);
  // It does not begin again with late news.
  expect(server.pickups!.strike?.n ?? null).not.toBe(strike!.n);
  for (const q of friends) expect(q.race!.pickups!.strike?.n ?? null).not.toBe(strike!.n);
});
