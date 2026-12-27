import { afterEach, beforeAll, expect, test } from 'vitest';
import { endOf, newsOf, opens } from '../src/heisthud';
import { HEIST, heistOf, RAM, WORTH, type Heist, type Hit } from '../src/sim/heist';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race, waitOf, type RaceEvent, type Racer } from '../src/sim/race';
import { add, dot, len, mul, sub, v3 } from '../src/sim/vec';
import { MISSILE, MOVES } from '../src/sim/moves';
import { SPECS, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);
let race: Race;
let game: Heist;
let on = false;
const end = (): void => {
  if (on) race.dispose();
  on = false;
};
afterEach(end);

const make = (people: VehicleKind[] = ['jeep'], seed = 5): Heist => {
  end();
  race = new Race(trackOf('scrapyard'), people, seed, undefined, undefined, undefined, 'heist');
  on = true;
  return (game = heistOf(race)!);
};
const run = (seconds: number, until: () => boolean = () => false): RaceEvent[] => {
  race.events = [];
  for (let t = 0; t < seconds && !until(); t += DT) race.step();
  return race.events;
};
/** The round is on, and everybody but these is out of the way, where nothing touches them. */
const clear = (...but: Racer[]): void => {
  race.time = Math.max(race.time, game.from);
  for (const r of race.racers) if (!but.includes(r)) {
    r.vehicle.body.setEnabled(false);
    // Nor do they shoot from there.
    r.charge = -Infinity;
  }
};
/** Puts somebody on the main road at this place, going this fast. */
const put = (r: Racer, s: number, speed = 0, lane = 0): void => {
  const { p } = game.road.on(s);
  const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
  r.vehicle.place(v3(x, race.track.roadY(p, x, z) + 1.1, z), Math.atan2(p.tx, p.tz), speed);
  Object.assign(r, { route: race.track.main, s: p.s, progress: p.s - race.track.startS });
};
const others = (): Racer[] => race.racers.filter((r) => !game.isTanker(r));
/** Ends this round and goes on to the next one. */
const next = (): void => {
  const { round } = game;
  if (game.ended === null) game['end']('late');
  run(HEIST.rest + 1, () => game.round > round);
};
/** Takes the tanker past checkpoints, one after the other. */
const pass = (n: number): void => {
  for (let i = 0; i < n; i++) {
    put(game.tanker, game.road.haul.checkpoints[game.passed]);
    race.step();
  }
};

test('one tanker with a heavy weight starts against nine others, none of whom has one', () => {
  make(['tanker', 'bike']);
  expect(race.racers).toHaveLength(HEIST.size);
  expect(race.racers.filter((r) => r.vehicle.kind === 'tanker')).toEqual([game.tanker]);
  // Whatever they have picked, everybody else has the rockets.
  expect(others().every((r) => r.vehicle.kind === 'jeep')).toBe(true);
  expect(race.racers.map((r) => game.heavy(r))).toEqual(race.racers.map((r) => r === game.tanker));
  // The tanker has a clear start.
  for (const r of others()) expect(len(sub(r.vehicle.pos, game.tanker.vehicle.pos))).toBeGreaterThan(35);
});

test.each([[1], [2], [3], [5]])('with %i people, each round has another driver, and people drive before bots do', (n) => {
  make(Array.from({ length: n }, (_, i) => (['jeep', 'bike', 'truck', 'buggy'] as const)[i % 4]), n);
  const drivers = [game.driver];
  for (let i = 1; i < HEIST.rounds; i++) {
    next();
    drivers.push(game.driver);
    expect(race.racers.map((r) => r.vehicle.kind)).toEqual(race.racers.map((r) => (r.id === game.driver ? 'tanker' : 'jeep')));
    expect(game.whole).toBe(1);
  }
  expect(new Set(drivers).size).toBe(HEIST.rounds);
  expect(drivers.slice(0, n).every((id) => id < n)).toBe(true);
  expect(drivers.slice(n).every((id) => id >= n)).toBe(true);
  next();
  run(HEIST.rest + 1);
  expect(race.racers.every((r) => r.finishedAt !== null)).toBe(true);
});

test('the tanker wins at the zone, but only after all the checkpoints', () => {
  make();
  const t = game.tanker;
  clear(t);
  run(0.1);
  const { checkpoints, zone } = game.road.haul;
  put(t, zone.s);
  run(0.2);
  expect([game.ended, game.missed]).toEqual([null, true]);
  // The second one does not count before the first one.
  put(t, checkpoints[1]);
  run(0.1);
  expect(game.passed).toBe(0);
  pass(checkpoints.length);
  expect(game.passed).toBe(checkpoints.length);
  expect(game.points[t.id]).toBeCloseTo(WORTH.way, 5);
  put(t, zone.s);
  const events = run(0.1);
  expect(game.how).toBe('home');
  expect(events.filter((e) => e.type === 'tanker').map((e) => e.type === 'tanker' && e.what)).toEqual(['home']);
  expect(game.points[t.id]).toBeCloseTo(WORTH.way + WORTH.home, 5);
});

test('after three minutes the attackers have won the round', () => {
  make();
  clear(game.tanker);
  race.time = game.from + HEIST.limit - 0.5;
  run(0.3);
  expect(game.ended).toBeNull();
  run(0.5);
  expect(game.how).toBe('late');
  expect(game.points[game.driver]).toBe(0);
});

/** Drives into the tanker from one side, this much faster than it. */
const ram = (from: 'side' | 'front' | 'behind', speed: number): Hit[] => {
  make(['jeep', 'jeep']);
  const hits: Hit[] = [];
  game.watch = (hit) => hits.push(hit);
  const t = game.tanker;
  const [r] = others();
  clear(t, r);
  for (const o of [t, r]) {
    o.bot = false;
    Object.assign(o.controls, { throttle: 0, brake: 0, steer: 0, boost: false });
  }
  put(t, game.road.haul.checkpoints[0] - 60);
  run(0.6);
  hits.length = 0;
  // Nothing can touch whoever has only just been put there.
  for (const o of [t, r]) o.vehicle.ghost = false;
  const { fwd, pos } = t.vehicle;
  const way = from === 'side' ? v3(-fwd.z, 0, fwd.x) : mul(fwd, from === 'front' ? 1 : -1);
  const at = add(pos, mul(way, 9));
  r.vehicle.place(v3(at.x, race.track.heightAt(at.x, at.z) + 1.1, at.z), Math.atan2(-way.x, -way.z), speed);
  run(9 / speed + 0.5, () => hits.length > 0);
  return hits;
};

test('a ram costs the tanker health, more of it from the side than from the front, and the attacker gets it as points', () => {
  const [side] = ram('side', 18);
  expect(side).toMatchObject({ what: 'ram', from: 'side' });
  expect(game.health).toBeCloseTo(HEIST.health - side.n, 5);
  expect(game.points[side.by!.id]).toBeCloseTo(side.n, 5);
  const [front] = ram('front', 18);
  expect(front.from).toBe('front');
  expect(side.n).toBeGreaterThan(front.n * 1.5);
  expect(ram('behind', 18)[0].from).toBe('behind');
});

test('leaning on the tanker does nothing', () => {
  expect(ram('side', RAM.least * 0.7)).toEqual([]);
});

test('a bomb below the tanker takes fifty, and the last hit brings more points and ends the round', () => {
  make();
  const [a, b] = others();
  clear(game.tanker);
  run(0.1);
  game.bombed(game.tanker, 1, a, 'bomb');
  expect(game.health).toBe(HEIST.health - HEIST.bomb);
  // Nobody hurts themselves for points, and nobody gets more than there is left.
  game.bombed(game.tanker, 1, game.tanker, 'bomb');
  expect(game.health).toBe(HEIST.health - HEIST.bomb);
  game.health = 20;
  game.bombed(game.tanker, 1, b, 'bomb');
  expect(game.how).toBe('blown');
  expect([a, b].map((r) => game.points[r.id])).toEqual([HEIST.bomb, 20 + WORTH.last]);
  const events = run(0.1);
  expect(events.some((e) => e.type === 'tanker' && e.what === 'blown')).toBe(true);
  expect(game.tanker.vehicle.crewed).toBe(false);
  // It stays there until the next round.
  const at = { ...game.tanker.vehicle.pos };
  run(HEIST.rest - 1);
  expect(game.round).toBe(1);
  expect(Math.hypot(game.tanker.vehicle.pos.x - at.x, game.tanker.vehicle.pos.z - at.z)).toBeLessThan(40);
});

test('being put back on the road costs the tanker a tenth of its health, also when it only stands still', () => {
  make();
  const t = game.tanker;
  clear(t);
  put(t, game.road.haul.checkpoints[0] - 80);
  run(0.1);
  race.reset(t);
  run(0.1);
  expect(game.health).toBeCloseTo(HEIST.health * (1 - HEIST.reset), 5);
  t.bot = false;
  Object.assign(t.controls, { throttle: 0, brake: 0, steer: 0, boost: false });
  // First it waits, as after every reset.
  run(waitOf('tanker') + HEIST.still.seconds + 1);
  expect(game.health).toBeCloseTo(HEIST.health * (1 - 2 * HEIST.reset), 5);
});

test('a wrecked bot is back after three seconds, ahead of the tanker and out of its way', () => {
  for (const seed of [1, 2, 3, 4]) {
    make(['jeep'], seed);
    const t = game.tanker;
    const r = others()[0];
    clear(t, r);
    t.remote = true;
    put(t, 700);
    put(r, 640);
    run(0.2);
    race.throwRider(r);
    run(1);
    expect(r.vehicle.crewed).toBe(false);
    run(HEIST.wait, () => r.vehicle.crewed && !r.wait);
    expect(r.vehicle.crewed && !r.wait).toBe(true);
    const ahead = r.progress - t.progress;
    expect(ahead).toBeGreaterThan(80);
    expect(ahead).toBeLessThan(240);
    // The tanker comes along the middle of the main road.
    const way = Array.from({ length: 120 }, (_, i) => game.road.on(700 + i * 3).p);
    expect(Math.min(...way.map((p) => Math.hypot(p.x - r.vehicle.pos.x, p.z - r.vehicle.pos.z)))).toBeGreaterThan(5);
  }
});

test('near the end of the road a wrecked bot is still ahead of the tanker, and never in its way', () => {
  make([], 6);
  const t = game.tanker;
  clear(t);
  const { zone, checkpoints } = game.road.haul;
  for (let at = checkpoints.at(-1)! - 60; at < zone.s - 4; at += 12) for (const speed of [0, 30]) {
    put(t, at, speed);
    // With nine of them on the way, not everybody gets the best place.
    for (const r of others()) {
      race.reset(r);
      const [lead, far] = [r.progress - t.progress, len(sub(r.vehicle.pos, t.vehicle.pos))];
      expect(lead, `tanker at ${at}`).toBeGreaterThan(at < zone.s - 40 ? 25 : 12);
      expect(far, `tanker at ${at}`).toBeGreaterThan(at < zone.s - 40 ? 40 : 12);
      const { p } = game.road.on(r.progress + race.track.startS);
      expect(Math.hypot(p.x - r.vehicle.pos.x, p.z - r.vehicle.pos.z)).toBeGreaterThan(3);
      r.wait = 0;
    }
  }
});

/** Both of them drive, and nobody else is there. The tanker is `far` metres ahead. */
const chase = (far: number): { t: Racer; r: Racer } => {
  make(['jeep', 'jeep']);
  const [t, r] = [game.tanker, others().find((o) => !o.bot)!];
  clear(t, r);
  for (const o of [t, r]) o.bot = false;
  put(t, 200, 20);
  put(r, 200 - far, 20);
  run(0.1);
  for (const o of [t, r]) Object.assign(o.controls, { throttle: 1, brake: 0, steer: 0, boost: false });
  r.charge = t.charge = 1;
  return { t, r };
};

test('people start behind the tanker, and come back behind it, with the tanker in front of them', () => {
  for (const seed of [1, 2, 3]) {
    make(['jeep', 'bike', 'truck', 'buggy'], seed);
    const t = game.tanker;
    const people = others().filter((r) => !r.bot);
    const back = (r: Racer): number => t.progress - r.progress;
    for (const r of people) {
      expect(back(r)).toBeGreaterThan(30);
      expect(back(r)).toBeLessThan(70);
    }
    const [r] = people;
    clear(t, r);
    t.remote = true;
    put(t, 700);
    put(r, 760);
    run(0.2);
    race.throwRider(r);
    run(HEIST.wait + 1, () => r.vehicle.crewed && !r.wait);
    expect(back(r)).toBeGreaterThan(20);
    // A rocket reaches it from there.
    expect(back(r)).toBeLessThan(MISSILE.far);
    expect(dot(r.vehicle.fwd, sub(t.vehicle.pos, r.vehicle.pos))).toBeGreaterThan(0);
  }
});

test('a rocket takes a lot of health from the tanker, and flies past every other Jeep on its way', () => {
  const { t, r } = chase(40);
  const mate = others().find((o) => o !== r)!;
  mate.vehicle.body.setEnabled(true);
  put(mate, 180, 20);
  mate.bot = false;
  const hits: Hit[] = [];
  game.watch = (hit) => hits.push(hit);
  expect(race.moves.target(r)).toBe(t);
  const was = { ...mate.vehicle.body.linvel() };
  r.controls.move = true;
  const seen = run(2, () => hits.length > 0);
  expect(hits).toMatchObject([{ n: HEIST.rocket, by: r, what: 'rocket' }]);
  expect(game.points[r.id]).toBe(HEIST.rocket);
  expect(seen.filter((e) => e.type === 'struck').map((e) => e.id)).toEqual([t.id]);
  expect(mate.vehicle.body.linvel().y).toBeLessThan(was.y + 2);
  expect(mate.vehicle.lost).toBe(0);
});

test('the rocket is ready again sooner than in a race, and only here', () => {
  const { r } = chase(150);
  r.controls.move = true;
  run(0.1);
  expect(r.charge).toBeLessThan(0.1);
  run(HEIST.reload + 0.2);
  expect(r.charge).toBe(1);
  expect(HEIST.reload).toBeLessThan(MOVES.jeep.again);
  const plain = new Race(trackOf('canyon'), ['jeep'], 1);
  plain.time = 1;
  plain.racers[0].charge = 0;
  for (let t = 0; t < HEIST.reload; t += DT) plain.step();
  expect(plain.racers[0].charge).toBeCloseTo(HEIST.reload / MOVES.jeep.again, 1);
  plain.dispose();
});

test('oil that the driver lets out while a rocket comes stops it, and too early or without any it hits', () => {
  const shot = (oil: number | null): number => {
    const { t, r } = chase(45);
    r.controls.move = true;
    for (let time = 0; time < 2.5; time += DT) {
      if (oil !== null && time >= oil && time < oil + DT) t.controls.move = true;
      race.step();
    }
    return HEIST.health - game.health;
  };
  expect(shot(null)).toBe(HEIST.rocket);
  expect(shot(0.3)).toBe(0);
  // At the last moment it blows up close behind the tanker, and that costs nothing either.
  expect(shot(1.3)).toBe(0);
});

test('the tanker is slower than in a race, whoever drives it, a boost still helps, and a Jeep is faster', () => {
  const top = (who: 't' | 'r', boost: boolean): number => {
    const pair = chase(60);
    const o = pair[who];
    o.fuel = 1;
    // It goes straight on for a while from there.
    put(o, 100, 24);
    let most = 0;
    for (let time = 0; time < 4; time += DT) {
      Object.assign(o.controls, { throttle: 1, boost });
      race.step();
      most = Math.max(most, o.vehicle.speed);
    }
    return most;
  };
  const [plain, fast] = [top('t', false), top('t', true)];
  expect(plain).toBeLessThan(SPECS.tanker.vmax * 0.9);
  expect(fast).toBeGreaterThan(plain * 1.12);
  expect(top('r', false)).toBeGreaterThan(plain * 1.15);
});

test('once a round is over it is known who drives next, and it stays so unless they leave', () => {
  make(['jeep', 'jeep', 'jeep']);
  expect(game.next).toBe(-1);
  game['end']('late');
  const { next: named } = game;
  expect(named).not.toBe(game.driver);
  expect(race.racers[named].bot).toBe(false);
  run(1);
  expect(game.next).toBe(named);
  // A bot has taken over from them, and the third one is still there.
  race.racers[named].bot = true;
  run(0.1);
  const other = game.next;
  expect([named, game.driver]).not.toContain(other);
  expect(race.racers[other].bot).toBe(false);
  run(HEIST.rest, () => game.round === 2);
  expect(game.driver).toBe(other);
  next();
  game['end']('late');
  // There is nobody after the last one.
  expect([game.round, game.next]).toEqual([3, -1]);
});

test('a driver who touches nothing pays nothing until the bot takes over, and pays for standing still once they have', () => {
  const idle = (touch: number): { health: number; bot: boolean } => {
    make(['jeep']);
    game.sit(game.tanker);
    // Reading what to do is not sleeping.
    run(game.from - race.time - 0.05);
    clear(game.tanker);
    Object.assign(game.tanker, { bot: false });
    for (let time = 0; time < HEIST.still.seconds + 1.2; time += DT) {
      game.nap!.tick(touch >= 0 && time >= touch && time < touch + 0.1);
      if (!game.tanker.bot) Object.assign(game.tanker.controls, { throttle: 0, brake: 0, steer: 0, boost: false });
      race.step();
    }
    return { health: game.health, bot: game.tanker.bot };
  };
  expect(idle(-1)).toEqual({ health: HEIST.health, bot: false });
  expect(idle(0).health).toBeCloseTo(HEIST.health * (1 - HEIST.reset), 5);
  // The bot gets its time as well, and drives off.
  make(['jeep']);
  game.sit(game.tanker);
  const nap = game.nap!;
  clear(game.tanker);
  game.tanker.bot = false;
  for (let time = 0; time < 20; time += DT) {
    nap.tick(false);
    race.step();
  }
  expect([game.tanker.bot, game.health]).toEqual([true, HEIST.health]);
});

test('whoever plays alone is told before the first round who drives, and only then', () => {
  make();
  expect(opens(race, game)).toBe(true);
  // With friends, the news from the server say it.
  race.judge = false;
  expect(opens(race, game)).toBe(false);
  race.judge = true;
  run(game.from - race.time + 0.1);
  expect(opens(race, game)).toBe(false);
});

test('bots play it: the tanker passes checkpoints, and it is hit from more than one direction', () => {
  make([], 3);
  const hits: Hit[] = [];
  game.watch = (hit) => hits.push(hit);
  let most = 0;
  run(60, () => {
    most = Math.max(most, game.passed);
    return game.ended !== null;
  });
  expect(most).toBeGreaterThan(1);
  expect(new Set(hits.filter((h) => h.what === 'ram').map((h) => h.from)).size).toBeGreaterThan(1);
  expect(new Set(hits.map((h) => h.by?.id)).size).toBeGreaterThan(2);
});

test('whoever takes over from a bot starts with no points', () => {
  make();
  const [a] = others();
  game.points[a.id] = 90;
  game.anew(a.id);
  expect(game.points[a.id]).toBe(0);
});

test('whoever has the most points wins', () => {
  make();
  const [a, b] = others();
  Object.assign(game.points, { [a.id]: 30, [b.id]: 80 });
  game.round = HEIST.rounds;
  game['end']('late');
  run(HEIST.rest + 0.5);
  expect(race.standings.slice(0, 2)).toEqual([b, a]);
  expect(b.place).toBe(1);
});

test('after a round everybody reads who has won, why, and who drives next', () => {
  const called = (id: number): string => ['Ada', 'Ben', 'Cleo'][id];
  const end = (mine: number, how: Heist['how'], last: number, next: number): string[] => {
    const { won, good, why, next: then } = endOf(mine, { driver: 0, how, last, next }, called);
    return [won, String(good), why, then];
  };
  expect(end(1, 'blown', 2, 1)).toEqual(['The attackers win!', 'true', 'Cleo blew it up', 'Next: you drive the tanker!']);
  expect(end(0, 'blown', 2, 1)).toEqual(['The attackers win!', 'false', 'Cleo blew it up', 'Next: Ben drives the tanker']);
  expect(end(2, 'home', 1, 1)).toEqual(['The tanker wins!', 'false', 'Ada got to the green light', 'Next: Ben drives the tanker']);
  expect(end(0, 'home', 1, -1).slice(0, 3)).toEqual(['The tanker wins!', 'true', 'You got to the green light']);
  expect(end(2, 'late', 1, 1)[2]).toMatch(/too slow/);
});

test('everybody reads in plain words which side they are on, and how the round ended', () => {
  const called = (id: number): string => ['Ada', 'Ben', 'Cleo'][id];
  const said = (mine: number, e: Parameters<typeof newsOf>[0], how: Heist['how'] = null, last = -1): string | undefined => newsOf(e, mine, { driver: 0, how, last, passed: 2 }, called, 6)?.text;
  const e = { id: 0, at: v3() };
  expect(said(0, { type: 'round', what: 'begins', ...e })).toMatch(/You drive the tanker/);
  expect(said(1, { type: 'round', what: 'begins', ...e })).toMatch(/Blow up the tanker/);
  expect(said(1, { type: 'tanker', what: 'blown', ...e }, 'blown', 1)).toMatch(/You blew it up/);
  expect(said(2, { type: 'tanker', what: 'blown', ...e }, 'blown', 1)).toMatch(/Ben blew it up/);
  expect(said(1, { type: 'tanker', what: 'home', ...e }, 'home')).toMatch(/got away/);
  expect(said(0, { type: 'tanker', what: 'passed', ...e })).toMatch(/5 green lights/);
  expect(said(1, { type: 'round', what: 'ends', ...e }, 'late')).toMatch(/Out of time/);
});
