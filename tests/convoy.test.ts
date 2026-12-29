import { afterEach, beforeAll, expect, test } from 'vitest';
import { earned } from '../src/garage';
import { bodyOf, livery } from '../src/render/vehicles/livery';
import { Watch, through } from '../src/watch';
import { convoyOf, HELP, LAST_CALL, type Convoy } from '../src/sim/convoy';
import { CREW, CREW_PAINT, CREWS, gone, seats } from '../src/sim/crew';
import { wrecked } from '../src/sim/damage';
import { mapsFor, trackOf, type MapId } from '../src/sim/maps';
import { racing } from '../src/sim/out';
import { DT, initPhysics, Race, waitOf, type RaceEvent, type Racer } from '../src/sim/race';
import { waveAt } from '../src/sim/surf';
import { add, len, sub, v3 } from '../src/sim/vec';
import { KINDS, SPECS, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);
let race: Race;
let game: Convoy;
let on = false;
const end = (): void => {
  if (on) race.dispose();
  on = false;
  HELP.on = true;
};
afterEach(end);

const make = (people: VehicleKind[] = ['jeep'], map: MapId = 'snowpark', sides?: number[], seed = 5): Racer => {
  end();
  race = new Race(trackOf(map), people, seed, undefined, undefined, undefined, 'convoy', sides);
  on = true;
  game = convoyOf(race)!;
  return race.racers[0];
};
const run = (seconds: number): RaceEvent[] => {
  race.events = [];
  for (let t = 0; t < seconds; t += DT) race.step();
  return race.events;
};
/** Puts somebody on the road, so many metres from the start line, going this fast. */
const put = (r: Racer, metres: number, speed = 0, lane = 0): void => {
  const { track } = race;
  const p = track.ahead(track.main, track.startS, metres, []);
  const route = track.routes.find((q) => q.samples.includes(p))!;
  const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
  r.vehicle.place(v3(x, track.roadY(p, x, z) + 1.1, z), Math.atan2(p.tx, p.tz), speed);
  Object.assign(r, { route, s: p.s, progress: p.s - track.startS });
};
/** Everybody else is out of the way, and does not stamp the ground next to those who are left. */
const clear = (...but: Racer[]): void => {
  for (const r of race.racers) if (!but.includes(r)) (r.vehicle.body.setEnabled(false), race.equip(r.id, {}));
};
const crew = (kind: VehicleKind, side = 0): Racer => game.team(side).find((r) => r.vehicle.kind === kind)!;
const crews = (): VehicleKind[][] => CREWS.map((_, side) => game.team(side).map((r) => r.vehicle.kind).sort());
/** Only puts everybody in order, so that nobody gets back to where their vehicle stands. */
const rank = (): void => {
  for (let i = 0; i < 4; i++) race['rank']();
};
const ALL = [...KINDS].sort();

test('people play it on the two maps that go one way', () => {
  expect(mapsFor('convoy').sort()).toEqual(['snowpark', 'stormcoast']);
});

test.each([[[]], [['jeep']], [['bike', 'bike', 'bike', 'bike']], [['tanker', 'truck', 'jeep', 'buggy', 'bike']]] as [VehicleKind[]][])('every team has one of each vehicle, with %j at the wheel', (people) => {
  make(people);
  expect(crews()).toEqual(CREWS.map(() => ALL));
  expect(race.racers.slice(0, people.length).map((r) => r.vehicle.kind)).toEqual(people);
  // Nobody is there twice.
  const names = race.racers.map((r) => race.castOf(r.id).name);
  expect(new Set(names).size).toBe(20);
  for (const r of race.racers) {
    expect(race.castOf(r.id).kind).toBe(r.vehicle.kind);
    if (r.mind) expect(race.castOf(r.id)).toBe(r.mind);
    expect(livery(r.colour).paint).toBe(CREWS[game.side(r)].colour);
  }
});

test('the teams have paints of their own, which leave those of everybody else as they were', () => {
  const paints = CREWS.map((_, side) => livery(CREW_PAINT + side));
  expect(paints.map((p) => p.paint)).toEqual(CREWS.map((c) => c.colour));
  expect(new Set(paints.map(bodyOf)).size).toBe(4);
  expect(livery(CREW_PAINT - 1).paint).toBe('#4f7d5c');
});

test('no team starts in front: each row has the same vehicle of all four', () => {
  for (const seed of [1, 2, 3, 4]) {
    make([], 'snowpark', undefined, seed);
    const rows = [...new Set(race.racers.map((r) => r.progress))].map((at) => race.racers.filter((r) => r.progress === at));
    expect(rows).toHaveLength(CREW);
    for (const row of rows) {
      expect(row.map((r) => game.side(r)).sort()).toEqual([0, 1, 2, 3]);
      expect(new Set(row.map((r) => r.vehicle.kind)).size).toBe(1);
    }
    const spots = race.racers.map((r) => r.vehicle.pos);
    spots.forEach((p, i) => spots.slice(i + 1).forEach((q) => expect(len(sub(p, q))).toBeGreaterThan(3.5)));
  }
});

test('friends are on one team, and a party of more than five fills the next one', () => {
  const party = (name: string, ...kinds: VehicleKind[]): { party: string; kind: VehicleKind }[] => kinds.map((kind) => ({ party: name, kind }));
  expect(seats(party('A', 'jeep', 'bike', 'tanker'))).toEqual([{ side: 0, kind: 'jeep' }, { side: 0, kind: 'bike' }, { side: 0, kind: 'tanker' }]);
  const seven = seats(party('A', 'jeep', 'bike', 'tanker', 'truck', 'buggy', 'jeep', 'jeep'));
  expect(seven.map((s) => s.side)).toEqual([0, 0, 0, 0, 0, 1, 1]);
  // Strangers do not end up together, and a pair never goes apart.
  const mixed = seats([...party('A', 'jeep'), ...party('B', 'jeep'), ...party('C', 'jeep', 'jeep'), ...party('D', 'jeep')]);
  expect(new Set([mixed[0], mixed[1], mixed[2], mixed[4]].map((s) => s.side)).size).toBe(4);
  expect(mixed[2].side).toBe(mixed[3].side);
  // Twenty people fill it, whatever their parties are, and every vehicle is there four times.
  for (const sizes of [[20], [3, 3, 3, 3, 3, 3, 2], [4, 4, 4, 4, 4], [6, 6, 6, 2], Array.from({ length: 20 }, () => 1)]) {
    const all = seats(sizes.flatMap((n, i) => party(String(i), ...Array.from({ length: n }, () => 'jeep' as const))));
    expect(new Set(all.map((s) => `${s.side} ${s.kind}`)).size).toBe(20);
  }
});

test('whoever came first keeps the vehicle, and nobody loses theirs to somebody who has to take another one', () => {
  const all = seats((['jeep', 'jeep', 'bike', 'jeep'] as const).map((kind) => ({ party: 'A', kind })));
  expect(all[0].kind).toBe('jeep');
  expect(all[2].kind).toBe('bike');
  expect(new Set(all.map((s) => s.kind)).size).toBe(4);
});

test('teammates cannot hurt each other with a ram or a bomb, and others can', () => {
  for (const [side, broken] of [[0, false], [1, true]] as const) {
    const r = make();
    const by = crew('truck', side);
    clear(r, by);
    while (race.time < 16) race.step();
    put(r, 60);
    put(by, 46, 34);
    race.events = [];
    let hit = false;
    for (let t = 0; t < 1; t += DT) {
      race.step();
      hit ||= r.vehicle.impact > 8;
    }
    expect(hit).toBe(true);
    expect(!!r.vehicle.lost || !r.vehicle.crewed).toBe(broken);
  }
  for (const [side, off] of [[0, false], [1, true]] as const) {
    const r = make();
    const by = crew('truck', side);
    clear(r, by);
    while (race.time < 16) race.step();
    put(r, 200);
    put(by, 260);
    race.bombs.drop(by);
    Object.assign(race.bombs.list[0], { age: 1, lies: true, vel: v3(), pos: add(r.vehicle.pos, v3(0, -0.6, 0)) });
    const events = run(0.2);
    expect(events.some((e) => e.type === 'blast')).toBe(off);
    expect(!!r.vehicle.lost || !r.vehicle.crewed).toBe(off);
  }
});

test('the tanker fills the boost of teammates near it, and of nobody else', () => {
  const r = make();
  const [tanker, other] = [crew('tanker'), crew('jeep', 1)];
  clear(r, tanker, other);
  while (race.time < 1) race.step();
  const gain = (who: Racer, metres: number): number => {
    put(tanker, 520);
    put(who, 520 + metres, 0, 3);
    Object.assign(who, { fuel: 0.2, bot: false });
    who.controls.boost = false;
    run(1);
    return who.fuel - 0.2;
  };
  expect(gain(r, 12)).toBeCloseTo(0.07, 2);
  expect(game.fills(r)).toBe(tanker);
  expect(gain(r, 60)).toBe(0);
  expect(game.fills(r)).toBeNull();
  expect(gain(other, 12)).toBe(0);
  expect(game.fills(tanker)).toBeNull();
  // A wreck fills nobody.
  put(r, 312);
  put(tanker, 300);
  race.throwRider(tanker);
  expect(game.fills(r)).toBeNull();
});

test('whoever is wrecked comes back beside the nearest teammate ahead, and waits for a shorter time', () => {
  const r = make();
  const [near, far, foe] = [crew('bike'), crew('truck'), crew('buggy', 2)];
  clear(r, near, far, foe);
  while (race.time < 1) race.step();
  r.bot = false;
  const wreck = (gap: number): number => {
    put(r, 300);
    race.throwRider(r);
    while (r.ragdoll) {
      put(near, 300 + gap);
      put(far, 300 + gap + 40);
      put(foe, 320);
      race.step();
    }
    return r.progress;
  };
  let from = race.time;
  const beside = wreck(80);
  expect(Math.abs(beside - 380)).toBeLessThan(16);
  expect(race.time - from).toBeCloseTo(wrecked('jeep') * HELP.wait, 1);
  expect(len(sub(r.vehicle.pos, near.vehicle.pos))).toBeGreaterThan(3.5);
  run(3);
  // Nobody is near, so it is like in a race.
  from = race.time;
  const alone = wreck(HELP.reach + 60);
  expect(alone).toBeLessThan(330);
  expect(race.time - from).toBeCloseTo(wrecked('jeep'), 1);
  run(3);
  // Whoever fell off the road has nothing to lie in, so they wait for a shorter time on it.
  put(r, 300);
  put(near, 380);
  r.trouble = 9;
  race.reset(r);
  expect(r.progress).toBeGreaterThan(360);
  expect(r.wait).toBe(waitOf('jeep') * HELP.wait);
  run(3);
  // And the button takes nobody anywhere.
  put(r, 300);
  put(near, 380);
  race.reset(r);
  expect(r.progress).toBeLessThan(310);
  expect(r.wait).toBe(waitOf('jeep'));
});

test('it does not pay to crash: a wreck costs more time than the way to the furthest teammate who helps', () => {
  // They come back six metres behind the teammate, and getting up to speed again costs at least two more seconds.
  for (const kind of KINDS) expect((HELP.reach - 6) / SPECS[kind].vmax).toBeLessThan(wrecked(kind) * HELP.wait + 2);
});

test.each(['snowpark', 'stormcoast'] as const)('coming back beside a teammate is safe everywhere on %s', (map) => {
  const r = make(['jeep'], map);
  const mate = crew('bike');
  clear(r, mate);
  while (race.time < 1) race.step();
  const { track } = race;
  const roads = track.routes.filter((q) => !q.start);
  let helped = 0;
  for (let i = 0; i < 260; i++) {
    // Another moment for the sea each time.
    race.time = 20 + i * 1.7;
    const route = roads[i % roads.length];
    const p = route.samples[Math.floor(((i * 37) % 101) / 101 * (route.samples.length - 1))];
    if (p.s - track.startS < 150 || track.length - p.s < 60) continue;
    mate.vehicle.place(v3(p.x, track.roadY(p, p.x, p.z) + 1.1, p.z), Math.atan2(p.tx, p.tz), 0);
    Object.assign(mate, { route, s: p.s, progress: p.s - track.startS, offTrack: -1, ragdoll: null, wait: 0, burn: 0 });
    mate.vehicle.crewed = true;
    const was = p.s - 80;
    const own = track.routes.find((q) => q.s0 <= was && q.s1 >= was)!;
    Object.assign(r, { route: own, s: was, progress: was - track.startS, wait: 0, burn: 0, trouble: 9 });
    race.reset(r);
    if (r.s < was + 8) continue;
    helped++;
    const { pos } = r.vehicle;
    const q = track.sampleAt(r.route, r.s);
    expect(q.solid).toBe(true);
    expect(Math.hypot(pos.x - q.x, pos.z - q.z)).toBeLessThan(q.half);
    expect(track.lavaAt(pos.x, pos.z)).toBeLessThan(pos.y);
    expect(len(sub(pos, mate.vehicle.pos))).toBeGreaterThan(4);
    // Nobody comes back over a gap, and the widest ones are forty metres.
    expect(r.s).toBeLessThanOrEqual(mate.s + (p.solid ? 30 : 50));
    for (const b of track.map.shore?.beaches ?? []) if (r.s > b.from && r.s < b.to && pos.y < 6) expect(waveAt(b, race.time + r.wait + 0.5).state).not.toBe(2);
    // They stand on the road, and are neither in a wall nor in the air.
    const before = r.vehicle.pos;
    r.trouble = 0;
    for (let k = 0; k < 30; k++) race.world.step();
    expect(len(sub(r.vehicle.pos, before))).toBeLessThan(2.5);
  }
  expect(helped).toBeGreaterThan(80);
});

test('the first team with all five at the bottom wins, and the match ends soon after that', () => {
  const r = make();
  clear();
  while (race.time < 1) race.step();
  const [mine, others] = [game.team(0), game.team(1)];
  // Four of the own team are there first, but the fifth is slow.
  for (const q of mine.slice(0, 4)) q.finishedAt = 10;
  mine[4].progress = 900;
  others.forEach((q) => (q.progress = 1200));
  run(0.2);
  expect(game.placeOf(1)).toBe(1);
  expect(game.last(0)).toBe(mine[4]);
  expect([game.over, through(race, r.id, true), game.done(0)]).toEqual([false, false, null]);
  others.forEach((q, i) => (q.finishedAt = 20 + i));
  race.time = 24.5;
  run(0.1);
  expect([game.done(1), game.over]).toEqual([24, false]);
  mine[4].progress = 3000;
  race.time = 24 + LAST_CALL - 0.05;
  run(0.2);
  expect([game.over, race.settled, through(race, r.id, true), through(race, others[0].id, true)]).toEqual([true, true, true, true]);
  // From now on nothing changes, although they drive on.
  const table = game.table;
  expect(table.slice(0, 2)).toEqual([1, 0]);
  const left = game.left(0);
  game.team(2).forEach((q) => (q.progress = race.goal + 5));
  run(0.2);
  expect([game.table, game.left(0), game.done(2)]).toEqual([table, left, null]);
  expect(race.standings.slice(0, 5).every((q) => game.side(q) === 1)).toBe(true);
});

test('the match is over at once when everybody is there', () => {
  make();
  race.racers.forEach((r, i) => (r.finishedAt = 10 + i * 0.1));
  expect(game.over).toBe(true);
});

test('the places do not jump to and fro between teams that are side by side', () => {
  make();
  clear();
  while (race.time < 0.5) race.step();
  CREWS.forEach((_, side) => game.team(side).forEach((r) => (r.progress = 100 - side * 20)));
  rank();
  expect(game.table).toEqual([0, 1, 2, 3]);
  game.team(1).forEach((r) => (r.progress = 105));
  rank();
  expect(game.table).toEqual([0, 1, 2, 3]);
  game.team(1).forEach((r) => (r.progress = 110));
  rank();
  expect(game.table).toEqual([1, 0, 2, 3]);
});

test('nobody of the first team gets anything from the road, and a disaster comes down on another team', () => {
  make();
  clear();
  while (race.time < 25) race.step();
  CREWS.forEach((_, side) => game.team(side).forEach((r, i) => Object.assign(r, { progress: 1000 - side * 200 + i * 10, s: race.track.startS + 1000 - side * 200 + i * 10, wait: 0 })));
  rank();
  const pickups = race.pickups!;
  /** Nobody is down, whatever became of those who stand in the air. */
  const up = (): void => {
    for (const r of race.racers) Object.assign(r, { wait: 0, burn: 0 });
  };
  up();
  for (const r of race.racers) expect(pickups.mayTake(r, 'charge')).toBe(game.side(r) !== 0);
  const caller = game.team(1)[0];
  expect(game.side(pickups.target(caller)!)).toBe(0);
  // When their own team leads, it is for the next one.
  game.team(0).forEach((r) => (r.progress = 1500));
  game.team(0)[0].progress = 200;
  rank();
  expect(game.side(race.standings[0])).toBe(1);
  expect(game.side(pickups.target(game.team(0)[0])!)).toBe(1);
});

test('bots leave their own team alone, like the tankers of the others, and the quick ones wait a little', () => {
  make([], 'snowpark');
  const hunts = race['bots']['hunts'];
  for (let t = 0; t < 60; t += DT) {
    race.step();
    for (const r of race.racers) {
      const prey = hunts['hunts'][r.id]?.prey;
      if (prey) expect(game.side(prey)).not.toBe(game.side(r));
      if (r.fury) expect(game.side(race.racers[r.fury.at])).not.toBe(game.side(r));
    }
  }
  expect(game.prize(crew('tanker'))).toBeGreaterThan(game.prize(crew('truck')));
  expect(game.prize(crew('jeep'))).toBe(0);
  const [quick, slow] = [crew('bike'), crew('tanker')];
  for (const r of game.team(0)) r.progress = 1000;
  slow.progress = 700;
  expect(game.pace(quick)).toBeLessThan(0.9);
  expect(game.pace(slow)).toBe(1);
  slow.finishedAt = 1;
  expect(game.pace(quick)).toBe(1);
});

test('everybody on a team earns the same place, and more for staying with the last one', () => {
  make();
  clear();
  while (race.time < 0.1) race.step();
  const [a, b, last] = game.team(0);
  game.team(0).forEach((r) => (r.progress = 500));
  b.progress = 900;
  last.progress = 460;
  run(3);
  expect([game.paid(a), game.paid(b)]).toEqual([game.paid(last), game.paid(last)]);
  expect(game.worth(last)).toBe(1);
  expect(game.worth(a)).toBe(1);
  expect(game.worth(b)).toBeLessThan(0.75);
  // The first one down in a losing team gets less than whoever helped in the winning one.
  const other = game.team(2)[0];
  other.finishedAt = 1;
  run(0.1);
  expect(earned(game.paid(other), 0, 2, game.worth(other))).toBeLessThan(earned(1, 0, 2, 0.7));
});

test('whoever is at the bottom watches the last one of their team', () => {
  const me = make();
  const mates = game.team(0);
  const watch = new Watch(() => (mates.some(racing) ? game.last(0) : undefined), (r) => racing(r) && mates.includes(r));
  mates.forEach((r, i) => (r.progress = 1000 + i));
  me.finishedAt = 5;
  const slow = mates[3];
  slow.progress = 300;
  expect([watch.tick(race), watch.at]).toEqual([true, slow.id]);
  for (let i = 0; i < 6; i++) {
    watch.next(race);
    expect(mates.map((r) => r.id)).toContain(watch.at);
    expect(watch.at).not.toBe(me.id);
  }
});

test('without the help, which only the balance check asks for, there is none of it', () => {
  const r = make();
  const tanker = crew('tanker');
  put(tanker, 300);
  put(r, 310);
  race.time = 1;
  expect(game.fills(r)).toBe(tanker);
  HELP.on = false;
  expect([game.fills(r), game.beside(tanker), race.mates(r, tanker)]).toEqual([null, null, false]);
});

test('a whole convoy gets to the bottom, and somebody of another team never lies on the road for ever', () => {
  make([], 'snowpark', undefined, 3);
  while (!race.settled && race.time < 330) race.step();
  expect(game.over).toBe(true);
  expect(game.team(game.table[0]).every((r) => r.finishedAt !== null)).toBe(true);
  expect(race.time).toBeGreaterThan(200);
  // The first one was not long before the last one.
  const at = game.team(game.table[0]).map((r) => r.finishedAt!);
  expect(Math.max(...at) - Math.min(...at)).toBeLessThan(60);
});

test('whoever does nothing is driven by a bot and earns nothing, and whoever drives earns everything', () => {
  const drive = (busy: (t: number) => boolean): Racer => {
    const me = make(['jeep']);
    game.sit(me);
    while (race.time < 60) {
      game.nap!.tick(busy(race.time));
      race.step();
    }
    return me;
  };
  const idle = drive(() => false);
  expect(idle.bot).toBe(true);
  expect(idle.progress).toBeGreaterThan(300);
  expect(game.worth(idle)).toBe(0);
  // Only one touch, during the countdown, is as good as none.
  const early = drive((t) => t < 0);
  expect(game.worth(early)).toBe(0);
  // On a straight road a phone needs a touch only now and then.
  const calm = drive((t) => Math.floor(t) % 8 === 0);
  expect(calm.bot).toBe(false);
  expect(game.worth(calm)).toBeGreaterThanOrEqual(0.7);
  const half = drive((t) => t < 30);
  expect(half.bot).toBe(true);
  expect(game.worth(half)).toBeGreaterThan(0.3);
  expect(game.worth(half)).toBeLessThan(0.55);
  // A page that loads itself again goes on from there, and whoever has only just come starts afresh.
  const { kept } = game.nap!;
  game.sit(half, 0, JSON.parse(JSON.stringify(kept)));
  expect(game.nap!.share(60)).toBeCloseTo(0.5, 1);
  game.sit(half, null);
  game.nap!.tick(true);
  expect(game.nap!.share(race.time + 5)).toBe(1);
});

test('a vehicle is gone for whoever comes after a friend who has it, and for nobody else', () => {
  const people = [{ party: 'A', kind: 'jeep' }, { party: 'A', kind: 'jeep' }, { party: 'B', kind: 'jeep' }, { party: 'A', kind: 'bike' }] as const;
  const [all, wishes] = [seats(people), people.map((p) => p.kind)];
  expect(all[1].kind).not.toBe('jeep');
  expect([0, 1, 2, 3].map((you) => [...gone(all, wishes, you)])).toEqual([[], [['jeep', 0]], [], [['jeep', 0]]]);
});
