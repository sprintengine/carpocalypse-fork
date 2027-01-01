import type { Fit } from '../src/sim/addons';
import { beforeAll, expect, test, vi } from 'vitest';
import { readMine, readNews, writeMine, writeNews } from '../src/net/wire';
import { mapsFor, trackOf, type MapId } from '../src/sim/maps';
import { DOOM, PICKUP, pieceAt, type Pickup } from '../src/sim/pickups';
import { type Moving, DT, initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { RIDE } from '../src/sim/ride';
import { len, sub } from '../src/sim/vec';
import { HEFT, SADDLE } from '../src/sim/weight';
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
  // Where they drew their places at the start says nothing any more.
  race['order'].sort((a, b) => b.progress - a.progress);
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

test.each(maps)('there are some of each kind on %s, on solid road and away from each other', (map) => {
  const race = new Race(trackOf(map), [], 1);
  const { places } = race.pickups!;
  expect(places.filter((p) => p.what === 'charge').length).toBeGreaterThan(2);
  for (const what of ['doom', 'gold'] as const) expect(places.filter((p) => p.what === what).length).toBeGreaterThan(0);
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

test('the road gives one bomb to whoever has none, and none to a repair kit', () => {
  const race = begun();
  const [a, b] = race.racers;
  const i = find(race, 'bomb');
  const get = (fit: Fit, armed: boolean): boolean => {
    race.equip(b.id, fit);
    b.armed = armed;
    race.time += PICKUP.bomb.again + 1;
    put(race, a, race.pickups!.places[i].s + 200);
    onto(race, b, i);
    step(race, 0.1);
    return race.time - (race.pickups!.taken[i].at ?? -99) < 1;
  };
  expect(get({}, true)).toBe(false);
  expect(get({ body: 'jack' }, false)).toBe(false);
  expect(b.armed).toBe(false);
  expect(get({}, false)).toBe(true);
  expect(b).toMatchObject({ armed: true, spare: false });
  race.dispose();
});

test('whoever takes the first bomb of a race can drop it at once, with no boost left', () => {
  const race = begun();
  const [a, b] = race.racers;
  const i = find(race, 'bomb');
  race.time = PICKUP.bomb.from;
  b.armed = false;
  put(race, a, race.pickups!.places[i].s + 200);
  onto(race, b, i);
  step(race, 0.1);
  expect(b.armed).toBe(true);
  b.fuel = 0;
  expect(race.bombs.ready(b)).toBe(true);
  b.controls.bomb = true;
  step(race, 0.1);
  expect(race.bombs.list).toMatchObject([{ owner: b.id }]);
  expect(b.armed).toBe(false);
  race.dispose();
});

test.each(['charge', 'gold', 'doom'] as const)('whoever is in first place drives through a %s without getting it, and the next one gets it', (what) => {
  const race = begun();
  const [a, b] = race.racers;
  const i = find(race, what);
  // Nobody has finished yet.
  for (const r of race.racers) r.finishedAt = null;
  Object.assign(a, { charge: 0, fuel: 0 });
  put(race, b, race.pickups!.places[i].s - 100);
  put(race, a, race.pickups!.places[i].s - 50);
  step(race, DT);
  onto(race, a, i);
  step(race, 0.1);
  expect(race.standings[0]).toBe(a);
  expect(race.pickups!.up(i)).toBe(true);
  expect(a).toMatchObject({ gold: 0, holds: false, fills: 0 });
  // No bot in front steers for one either.
  Object.assign(a, { s: a.s - 30 });
  for (let lap = 0; lap < 7; lap++) expect(race.pickups!.wish(a, lap)).toBe(null);
  put(race, a, race.pickups!.places[i].s + 200);
  onto(race, b, i);
  step(race, 0.1);
  expect(race.pickups!.taken[i].by).toBe(b.id);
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
  // On the fair, 0.5 is in the spiral, where the road above keeps everything off for a while.
  for (const s of [0.2, 0.35, map === 'carnival' ? 0.45 : 0.5, 0.65]) {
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
    const seen = step(race, 11, () => {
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
      expect(least).toBeLessThan(16);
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
  race.moves.hear(a, { uses: 1, whom: [], seen: 0 }, false);
  step(race, 0.3);
  race.moves.hear(a, { uses: 2, whom: [], seen: 0 }, false);
  expect(step(race, DT).some((e) => e.type === 'move')).toBe(false);
  // One message may tell of the refill and of the move after it.
  race.pickups!.refill(a, { fills: 1, move: { uses: 3, whom: [], seen: 1 } } as unknown as Moving, false, false);
  race.moves.hear(a, { uses: 3, whom: [], seen: 1 }, false);
  expect(a.charge).toBe(0);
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
  r.uses = (r.uses + 1) % 16;
  server.pickups!['give'](r, find(server, 'charge'));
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
  const give = (): void => race.pickups!['give'](a, find(race, 'charge'));
  const hear = (uses: number, seen: number): boolean => {
    race.moves.hear(a, { uses, whom: [], seen }, false);
    return step(race, DT).some((e) => e.type === 'move');
  };
  give();
  expect(hear(1, 0)).toBe(true);
  expect(a.charge).toBe(1);
  expect(hear(2, 1)).toBe(true);
  expect(a.charge).toBeLessThan(0.1);
  // One refill is good for one move, whatever their computer says.
  expect(hear(3, 0)).toBe(false);
  expect(hear(4, 9)).toBe(false);
  step(race, 2);
  give();
  expect(hear(5, 1)).toBe(true);
  expect(hear(6, 1)).toBe(true);
  expect(hear(7, 1)).toBe(false);
  // A move that did come out of the refill uses it up at once, and it can also be from the one before.
  step(race, 2);
  give();
  give();
  expect(hear(8, 3)).toBe(true);
  expect(a.charge).toBe(1);
  expect(hear(9, 4)).toBe(true);
  expect(a.charge).toBeLessThan(0.1);
  // The one before may have been late, too.
  step(race, 2);
  give();
  expect(hear(10, 4)).toBe(true);
  step(race, 2);
  give();
  expect(hear(11, 5)).toBe(true);
  expect(a.charge).toBe(1);
  expect(hear(12, 6)).toBe(true);
  expect(a.charge).toBeLessThan(0.1);
  // Two moves can come in one message.
  step(race, 2);
  give();
  give();
  expect(hear(14, 8)).toBe(true);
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

test('whoever drives here gets a refill from the server once, and only while it is not used', () => {
  const race = begun();
  const a = race.racers[0];
  const hear = (fills: number, seen: number, all = false): number => {
    a.charge = 0;
    race.pickups!.refill(a, { fills, move: { uses: a.uses, whom: [], seen } } as unknown as Moving, true, all);
    return a.charge;
  };
  expect(hear(1, 0)).toBe(1);
  expect(hear(1, 0)).toBe(0);
  // The bot that stood in for them has used this one already.
  expect(hear(2, 2)).toBe(0);
  // They have used their move, and the server has not heard of that yet.
  expect(hear(3, 2)).toBe(1);
  race.moves['use'](a, []);
  expect(hear(3, 2)).toBe(0);
  expect(a.seen).toBe(3);
  expect(hear(4, 2)).toBe(1);
  // However many they collect without using one, old news does not undo their next move.
  race.moves['use'](a, []);
  for (let n = 5; n < 25; n++) expect(hear(n % 16, Math.max(4, n - 7) % 16)).toBe(1);
  race.moves['use'](a, []);
  expect(hear(8, 1)).toBe(0);
  expect(a.seen).toBe(8);
  // A page that has just come knows nothing.
  Object.assign(a, { fills: 0, seen: 0 });
  expect(hear(12, 12, true)).toBe(0);
  Object.assign(a, { fills: 0, seen: 0 });
  expect(hear(12, 11, true)).toBe(1);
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
  expect(readMine(writeMine(a, 1, 2, 3))!.me).toMatchObject({ holds: true, calls: true, armed: false });
  expect(told().racers.map((r) => r.moving.holds)).toEqual(race.racers.map((r) => r === a));
  a.calls = 0;
  race.pickups!.call(a);
  race.pickups!.taken[1] = { at: 12.5, by: 3 };
  step(race, DT);
  const { call, taken } = told().pickups!;
  expect(taken[1]).toEqual({ at: 12.5, by: 3 });
  expect(call).toMatchObject({ n: 1, by: 0, route: 0 });
  // Everybody works out the same places from it.
  const other = begun();
  other.time = race.time;
  other.pickups!.hear({ call, taken }, false);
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
    const { tell, hit } = f.race!.pickups! as unknown as { tell: (...a: unknown[]) => void; hit: (...a: unknown[]) => void };
    Object.assign(f.race!.pickups!, {
      tell: (...q: unknown[]) => (events[i].push({ type: 'pickup' } as RaceEvent), tell.apply(f.race!.pickups, q)),
      hit: (...q: unknown[]) => (events[i].push({ type: 'crushed' } as RaceEvent), hit.apply(f.race!.pickups, q)),
    });
  });
  // The first friend takes a refill.
  const i = find(server, 'charge');
  server.pickups!.taken[i] = { at: server.time, by: a.you };
  server.pickups!['give'](server.racers[a.you], i);
  // The bot that drives for them would use the move at once.
  a.race!.moves.wise = () => false;
  a.race!.racers[a.you].charge = 0;
  net.run(0.4);
  expect(a.race!.racers[a.you].charge).toBe(1);
  // The news of it can get lost once.
  for (let n = 0; n < 40 && friends.some((q) => q.race!.pickups!.up(i)); n++) net.run(0.05);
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
  // They may be too close to the front to call one down, so they hold back until somebody is far enough ahead.
  for (let n = 0; n < 400 && !f.race!.pickups!.ready(me); n++) {
    const { x, y, z } = me.vehicle.body.linvel();
    me.vehicle.body.setLinvel({ x: x * 0.8, y, z: z * 0.8 }, true);
    net.run(0.05);
  }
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

const KINDS = ['jeep', 'bike', 'buggy', 'truck', 'tanker'] as const;
test.each(KINDS)('the golden arrows fill the boost of a %s, and it stays golden until a full one is used up', (kind) => {
  const race = new Race(trackOf('snowpark'), [kind], 3, 3, 1);
  race.time = PICKUP.gold.from + 1;
  const [a] = race.racers;
  a.fuel = 0.1;
  onto(race, a, find(race, 'gold'));
  expect(step(race, 0.1).filter((e) => e.type === 'pickup')).toMatchObject([{ id: a.id, what: 'gold' }]);
  expect(a).toMatchObject({ fuel: 1, gold: 1 });
  // It stays golden while nobody uses it, and earning more boost does not make it last longer.
  put(race, a, 300, 0, 20);
  Object.assign(a, { fuel: 1, gold: 1 });
  Object.assign(a.controls, { throttle: 0, boost: false, move: false });
  step(race, 1, () => Object.assign(a.controls, { throttle: 0, boost: false, move: false }));
  expect(a.gold).toBe(1);
  let used = 0;
  for (let i = 0; i < 40 && a.gold; i++) {
    put(race, a, 300, 0, 20);
    a.fuel = 1;
    step(race, 0.25, () => {
      Object.assign(a.controls, { throttle: 1, boost: true, move: false });
      if (a.vehicle.lit) used += DT;
    });
  }
  expect(a.gold).toBe(0);
  expect(used).toBeGreaterThan(a.vehicle.spec.boost.seconds * 0.9);
  expect(used).toBeLessThan(a.vehicle.spec.boost.seconds + 0.5);
  step(race, DT);
  expect(a.vehicle.blazing).toBe(false);
  race.dispose();
});

test.each(KINDS)('a golden boost makes a %s of a person faster than a normal one', (kind) => {
  const fastest = (gold: number): number => {
    const race = new Race(trackOf('yard'), [kind], 5, undefined, undefined, undefined, 'test');
    const [a] = race.racers;
    const v = a.vehicle;
    if (kind === 'bike') Object.assign(v, { ride: RIDE, weight: SADDLE });
    else Object.assign(v, { pro: true, weight: HEFT });
    v.place({ x: -200, y: race.track.heightAt(-200, -8) + 1, z: -8 }, Math.PI / 2, v.spec.vmax * 0.9);
    let best = 0;
    step(race, 1.7, () => {
      Object.assign(a, { fuel: 1, gold });
      Object.assign(a.controls, { throttle: 1, boost: true });
      best = Math.max(best, v.speed);
    });
    race.dispose();
    return best;
  };
  const [plain, gold] = [fastest(0), fastest(1)];
  expect(gold - plain, `${plain} and ${gold}`).toBeGreaterThan(3);
});

test('in a race a bot gets as much out of a golden boost as a person', () => {
  const race = new Race(trackOf('canyon'), ['jeep'], 1, 3, 2);
  step(race, 0.1);
  for (const r of race.racers) r.vehicle.golden = true;
  const [me, bot] = race.racers.map((r) => r.vehicle['ownTop']);
  expect(me).toBe(1.5);
  expect(bot).toBe(1.5);
  race.dispose();
});

test('online whoever takes the golden arrows gets them once, and the others see that the boost is golden', () => {
  const { net, friends } = racing([WIFI, MOBILE]);
  net.run(8);
  const server = [...net.rooms.values()][0]['race']!;
  const [a, b] = friends;
  const me = a.race!.racers[a.you];
  me.fuel = 0;
  const i = find(server, 'gold');
  server.pickups!.taken[i] = { at: server.time, by: a.you };
  server.pickups!['give'](server.racers[a.you], i);
  const golden = (): boolean[] => [me, server.racers[a.you], b.race!.racers[a.you]].map((r) => r.gold > 0);
  for (let n = 0; n < 40 && golden().includes(false); n++) net.run(0.05);
  expect(golden()).toEqual([true, true, true]);
  expect(b.race!.racers[b.you].gold).toBe(0);
  // Once it is used up it stays used up, whatever older messages say.
  me.gold = 0;
  net.run(1);
  expect(golden()).toEqual([false, false, false]);
});

test.each([['a short stall', 1.5, 'dead'], ['a hidden page', 1.5, 'hidden'], ['a stall in which a bot drives for them', 4, 'dead']] as const)('golden arrows that somebody takes during %s still fill their boost', (_, seconds, how) => {
  const { net, friends } = racing([WIFI, HOME]);
  net.run(8);
  const server = [...net.rooms.values()][0]['race']!;
  const [a] = friends;
  const me = a.race!.racers[a.you];
  a[how] = true;
  net.run(seconds - 0.4);
  Object.assign(me, { fuel: 0.1, gold: 0 });
  // Nobody uses any of it before the test has looked.
  for (const race of [server, a.race!]) race['light'] = () => {};
  const i = find(server, 'gold');
  server.pickups!.taken[i] = { at: server.time, by: a.you };
  server.pickups!['give'](server.racers[a.you], i);
  net.run(0.4);
  a[how] = false;
  net.run(1);
  expect(me.gold).toBe(1);
  expect(me.fuel).toBeGreaterThan(0.95);
});
