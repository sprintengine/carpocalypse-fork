import { afterEach, beforeAll, expect, test } from 'vitest';
import { endOf, newsOf, opens, tieOf } from '../src/heisthud';
import { HEIST, heistOf, RAM, SIDES, WORTH, type Heist, type Hit } from '../src/sim/heist';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race, waitOf, type RaceEvent, type Racer } from '../src/sim/race';
import { add, dot, len, mul, sub, v3 } from '../src/sim/vec';
import { MISSILE, MOVES } from '../src/sim/moves';
import { besides } from '../src/sim/shove';
import { FIGHT, teamOf } from '../src/sim/teams';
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
const foes = (): Racer[] => race.racers.filter((r) => game.attacks(r));
const guards = (): Racer[] => race.racers.filter((r) => game.guards(r));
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

test('two teams of five: one tanker with a heavy weight and four who guard it, against five others', () => {
  make(['tanker', 'bike']);
  expect(race.racers).toHaveLength(FIGHT.size * 2);
  expect([guards().length, foes().length]).toEqual([4, 5]);
  expect(race.racers.filter((r) => r.vehicle.kind === 'tanker')).toEqual([game.tanker]);
  // Whatever they have picked, everybody else has the rockets.
  expect(others().every((r) => r.vehicle.kind === 'jeep')).toBe(true);
  expect(race.racers.map((r) => game.heavy(r))).toEqual(race.racers.map((r) => r === game.tanker));
  // The tanker has a clear start, and its own team is around it.
  for (const r of foes()) expect(len(sub(r.vehicle.pos, game.tanker.vehicle.pos))).toBeGreaterThan(35);
  for (const r of guards()) expect(len(sub(r.vehicle.pos, game.tanker.vehicle.pos))).toBeLessThan(15);
  // Two of them stand right behind it, side by side.
  run(0.1);
  expect(guards().map((r) => besides(game.tanker, r)).filter((q) => q.ahead < 0 && q.aside < 0 && q.along < 3)).toHaveLength(2);
  // Everybody on a team has its colour.
  for (const r of race.racers) expect(r.colour).toBe(SIDES[teamOf(r.id)].paint);
});

test('seven people make teams of four and three, and thirteen make two of seven', () => {
  const size = (n: number): number[] => {
    make(Array.from({ length: n }, () => 'jeep' as const));
    return [0, 1].map((team) => race.racers.filter((r) => teamOf(r.id) === team).length).concat(race.racers.filter((r) => !r.bot && !teamOf(r.id)).length);
  };
  expect(size(7)).toEqual([5, 5, 4]);
  expect(size(13)).toEqual([7, 7, 7]);
});

test.each([[1], [2], [3], [5], [8]])('with %i people, the teams swap sides after each round, and people drive before bots do', (n) => {
  make(Array.from({ length: n }, (_, i) => (['jeep', 'bike', 'truck', 'buggy'] as const)[i % 4]), n);
  const drivers = [game.driver];
  for (let i = 1; i < HEIST.rounds; i++) {
    next();
    drivers.push(game.driver);
    expect(race.racers.map((r) => r.vehicle.kind)).toEqual(race.racers.map((r) => (r.id === game.driver ? 'tanker' : 'jeep')));
    expect(game.whole).toBe(1);
  }
  expect(drivers.map(teamOf)).toEqual([0, 1, 0, 1]);
  expect(new Set(drivers).size).toBe(HEIST.rounds);
  for (const team of [0, 1]) {
    const people = race.racers.filter((r) => !r.bot && teamOf(r.id) === team).length;
    expect(drivers.filter((id) => teamOf(id) === team && id < n)).toHaveLength(Math.min(2, people));
  }
  // Whoever plays alone drives first, then attacks, and then guards the one who drives.
  if (n === 1) expect(drivers[0]).toBe(0);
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
  const [r] = foes();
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
  const [a, b] = foes();
  clear(game.tanker);
  run(0.1);
  game.bombed(game.tanker, 1, a, 'bomb');
  expect(game.health).toBe(HEIST.health - HEIST.bomb);
  // Nobody hurts themselves for points, and nobody gets more than there is left.
  game.bombed(game.tanker, 1, game.tanker, 'bomb');
  game.bombed(game.tanker, 1, guards()[0], 'bomb');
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

test('a wrecked attacker is back after three seconds: a bot ahead of the tanker or behind it, and never in its way', () => {
  const seen = { ahead: 0, behind: 0 };
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    make(['jeep'], seed);
    const t = game.tanker;
    const r = foes()[0];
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
    if (ahead < 0) {
      seen.behind++;
      expect(ahead).toBeLessThan(-25);
      continue;
    }
    seen.ahead++;
    expect(ahead).toBeGreaterThan(80);
    expect(ahead).toBeLessThan(240);
    // The tanker comes along the middle of the main road.
    const way = Array.from({ length: 120 }, (_, i) => game.road.on(700 + i * 3).p);
    expect(Math.min(...way.map((p) => Math.hypot(p.x - r.vehicle.pos.x, p.z - r.vehicle.pos.z)))).toBeGreaterThan(5);
  }
  expect(Math.min(seen.ahead, seen.behind)).toBeGreaterThan(0);
});

test('whoever guards the tanker is back right behind it after three seconds, and as fast as it is', () => {
  make(['jeep', 'jeep', 'jeep']);
  const t = game.tanker;
  const r = guards()[0];
  clear(t, r);
  put(t, 300, 22);
  put(r, 280, 22);
  run(0.2);
  race.throwRider(r);
  let gone = 0;
  run(HEIST.wait + 1, () => {
    gone += DT;
    return r.vehicle.crewed;
  });
  expect(gone).toBeGreaterThan(HEIST.wait - 0.3);
  expect(gone).toBeLessThan(HEIST.wait + 0.3);
  expect(r.wait).toBe(0);
  run(0.1);
  expect(t.progress - r.progress).toBeGreaterThan(5);
  expect(t.progress - r.progress).toBeLessThan(25);
  expect(r.vehicle.speed).toBeGreaterThan(t.vehicle.speed * 0.8);
});

test('near the end of the road a wrecked bot is still ahead of the tanker, and never in its way', () => {
  make([], 6);
  const t = game.tanker;
  clear(t);
  const { zone, checkpoints } = game.road.haul;
  for (let at = checkpoints.at(-1)! - 60; at < zone.s - 4; at += 12) for (const speed of [0, 30]) {
    put(t, at, speed);
    // With all of them on the way, not everybody gets the best place.
    for (const r of foes()) {
      do {
        r.wait = 0;
        race.reset(r);
      } while (r.progress < t.progress);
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
  const [t, r] = [game.tanker, foes().find((o) => !o.bot)!];
  clear(t, r);
  for (const o of [t, r]) o.bot = false;
  put(t, 200, 20);
  put(r, 200 - far, 20);
  run(0.1);
  for (const o of [t, r]) Object.assign(o.controls, { throttle: 1, brake: 0, steer: 0, boost: false });
  r.charge = t.charge = 1;
  return { t, r };
};

test('people who attack start behind the tanker, and come back behind it, with the tanker in front of them', () => {
  for (const seed of [1, 2, 3]) {
    make(['jeep', 'bike', 'truck', 'buggy'], seed);
    const t = game.tanker;
    const people = foes().filter((r) => !r.bot);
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

test('a rocket takes a lot of health from the tanker, and flies past every other attacker on its way', () => {
  const { t, r } = chase(40);
  const mate = foes().find((o) => o !== r)!;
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
  make(Array.from({ length: 6 }, () => 'jeep' as const));
  expect(game.next).toBe(-1);
  game['end']('late');
  const { next: named } = game;
  expect(named).not.toBe(game.driver);
  expect(race.racers[named].bot).toBe(false);
  expect(teamOf(named)).toBe(1);
  run(1);
  expect(game.next).toBe(named);
  // A bot has taken over from them, and others of the team are still there.
  race.racers[named].bot = true;
  run(0.1);
  const other = game.next;
  expect([named, game.driver]).not.toContain(other);
  expect(race.racers[other].bot).toBe(false);
  run(HEIST.rest, () => game.round === 2);
  expect(game.driver).toBe(other);
  next();
  next();
  game['end']('late');
  // There is nobody after the last one.
  expect([game.round, game.next]).toEqual([4, -1]);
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
  // Two rounds, so that both teams attack once.
  run(300, () => {
    most = Math.max(most, game.passed);
    return game.round === 2 && game.ended !== null;
  });
  expect(most).toBeGreaterThan(1);
  expect(new Set(hits.filter((h) => h.what === 'ram').map((h) => h.from)).size).toBeGreaterThan(1);
  expect(new Set(hits.map((h) => h.by?.id)).size).toBeGreaterThan(2);
});

test('whoever takes over from a bot starts with no points', () => {
  make();
  const [a] = foes();
  game.points[a.id] = 90;
  game.anew(a.id);
  expect(game.points[a.id]).toBe(0);
});

/** Ends all four rounds: `how` each of them went, and how far the tanker was then, in metres from where it started. */
const match = (...rounds: [how: 'home' | 'blown' | 'late', metres?: number, health?: number][]): void => {
  make();
  rounds.forEach(([how, metres = 300, health = 100], i) => {
    clear();
    put(game.tanker, game.road.haul.start + metres);
    game.health = health;
    game['end'](how);
    if (i < HEIST.rounds - 1) next();
  });
};

test('the team that brings more tankers home wins, whoever has the most points', () => {
  match(['home'], ['blown'], ['blown'], ['late']);
  expect(game.tally.map((t) => t.won)).toEqual([3, 1]);
  expect(game.won).toBe(0);
  const [a, b] = [0, 1].map((team) => race.racers.filter((r) => teamOf(r.id) === team));
  game.points.fill(0);
  Object.assign(game.points, { [a[2].id]: 30, [b[1].id]: 80 });
  run(HEIST.rest + 0.5);
  expect(race.standings.slice(0, 5).map((r) => teamOf(r.id))).toEqual([0, 0, 0, 0, 0]);
  expect(race.standings[0]).toBe(a[2]);
  expect(race.standings[5]).toBe(b[1]);
});

test('with as many rounds each, the team whose tankers got further wins, and then the one with more health left', () => {
  match(['home'], ['home'], ['blown', 400], ['blown', 900]);
  expect(game.tally.map((t) => t.won)).toEqual([2, 2]);
  expect(game.won).toBe(1);
  match(['home', 0, 90], ['home', 0, 40], ['home', 0, 10], ['home', 0, 50]);
  expect(game.tally.map((t) => t.metres)[0]).toBe(game.tally[1].metres);
  expect(game.won).toBe(0);
  match(['home', 0, 90], ['home', 0, 90], ['home', 0, 10], ['home', 0, 10]);
  expect(game.won).toBe('draw');
});

/** Puts `n` of its own team behind the tanker or beside it, and lets everybody drive on for a while. It answers how fast the tanker gets, and what it did meanwhile. */
const pushed = (n: number, from: 'behind' | 'side' = 'behind', faster = 0): { top: number; tilt: number; high: number; turn: number; t: Racer; by: Racer[] } => {
  make(Array.from({ length: 10 }, () => 'jeep' as const));
  const t = game.tanker;
  const by = guards().slice(0, n);
  clear(t, ...by);
  for (const o of [t, ...by]) o.bot = false;
  put(t, 90, 22);
  by.forEach((r, i) => (from === 'side' ? put(r, 90, 22, i ? -2.25 : 2.25) : put(r, 90 - 5.6 - faster * 0.3, 22 + faster, n > 1 ? (i ? -1.3 : 1.3) : 0)));
  for (const o of by) o.vehicle.ghost = false;
  const out = { top: 0, tilt: 1, high: 0, turn: 0, t, by };
  const { p } = game.road.on(90);
  const above = t.vehicle.pos.y - p.y;
  for (let time = 0; time < 4; time += DT) {
    for (const o of [t, ...by]) Object.assign(o.controls, { throttle: 1, brake: 0, steer: 0, boost: false });
    race.step();
    const v = t.vehicle;
    out.top = Math.max(out.top, v.speed);
    out.tilt = Math.min(out.tilt, v.up.y);
    out.high = Math.max(out.high, v.pos.y - race.track.heightAt(v.pos.x, v.pos.z) - above);
    out.turn = Math.max(out.turn, Math.abs(v.fwd.x * p.tz - v.fwd.z * p.tx));
  }
  return out;
};

test('whoever pushes the tanker of their team from behind makes it faster, two of them more, and from the side it helps less', () => {
  const [alone, one, two, side] = [pushed(0).top, pushed(1).top, pushed(2).top, pushed(1, 'side').top];
  expect(one).toBeGreaterThan(alone * 1.05);
  expect(two).toBeGreaterThan(one * 1.02);
  // There is a limit, however many of them push.
  for (const n of [2, 4]) expect(pushed(n).top).toBeLessThan(alone * 1.17);
  expect(side).toBeGreaterThan(alone);
  expect(side).toBeLessThan(one);
});

test('a hard push neither lifts nor turns the tanker, costs nobody anything, and brings points', () => {
  for (const n of [1, 2]) {
    const { t, by, tilt, high, turn } = pushed(n, 'behind', 14);
    expect(tilt).toBeGreaterThan(0.98);
    expect(high).toBeLessThan(0.5);
    expect(turn).toBeLessThan(0.05);
    expect([game.health, t.vehicle.crewed, t.vehicle.lost]).toEqual([HEIST.health, true, 0]);
    for (const r of by) {
      expect([r.vehicle.crewed, r.vehicle.lost]).toEqual([true, 0]);
      expect(game.points[r.id]).toBeGreaterThan(1);
      // It stays behind the tanker, and not in it.
      expect(besides(t, r).along).toBeGreaterThan(-0.4);
      expect(t.progress - r.progress).toBeLessThan(9);
    }
  }
});

test('an attacker behind the tanker does not help it', () => {
  const { t, r } = chase(6);
  run(1);
  expect(t.progress - r.progress).toBeLessThan(12);
  expect([game.push, game.pushers.length]).toEqual([0, 0]);
});

/** An attacker `far` metres behind the tanker, and one of its own team in between. */
const shield = (far = 40): { t: Racer; r: Racer; mate: Racer } => {
  const { t, r } = chase(far);
  const mate = guards()[0];
  mate.bot = false;
  mate.vehicle.body.setEnabled(true);
  put(t, 200, 20);
  put(mate, 200 - 5.6, 20);
  mate.vehicle.ghost = false;
  // It takes a moment until nothing is safe any more.
  mate.charge = -Infinity;
  Object.assign(mate.controls, { throttle: 1, brake: 0, steer: 0, boost: false });
  return { t, r, mate };
};

test('whoever drives right behind the tanker catches the rocket for it, and gets points for that', () => {
  const { t, r, mate } = shield();
  // The attacker still aims at the tanker, because the other one is not much nearer.
  expect(race.moves.target(r)).toBe(t);
  r.controls.move = true;
  const seen = run(2, () => !race.moves.missiles.length && r.used < 5 && r.used > 0.1);
  expect(seen.filter((e) => e.type === 'struck').map((e) => e.id)).toEqual([mate.id]);
  expect(seen.some((e) => e.type === 'tanker' && e.what === 'saved' && e.id === mate.id)).toBe(true);
  expect(game.health).toBe(HEIST.health);
  expect(game.points[mate.id]).toBeGreaterThanOrEqual(WORTH.catch);
  expect(game.points[r.id]).toBe(0);
});

test('a rocket goes for one of those who guard the tanker when they are much nearer', () => {
  const { t, r, mate } = shield(70);
  put(mate, 150, 20);
  mate.vehicle.ghost = false;
  expect(race.moves.target(r)).toBe(mate);
  // Whoever guards the tanker never aims at it, and neither do two on one team aim at each other.
  expect(race.moves.target(mate)).toBeNull();
  put(r, 175, 20);
  expect(race.moves.target(mate)).toBe(r);
  expect(race.foes(mate, t)).toBe(false);
});

test('nobody on a team can hurt a teammate: not with a rocket, a bomb, a ram or the oil', () => {
  const { t, mate } = shield();
  run(3.5);
  // The oil of the tanker is right below them.
  t.charge = 1;
  t.controls.move = true;
  run(1.5);
  expect(race.moves.pools.length).toBeGreaterThan(3);
  expect(mate.vehicle.oiled).toBe(0);
  const others = guards().filter((o) => o !== mate);
  const [a] = others;
  a.vehicle.body.setEnabled(true);
  a.bot = false;
  put(a, mate.progress + race.track.startS - 12, 30);
  a.vehicle.ghost = false;
  a.charge = 1;
  a.controls.move = true;
  race.bombs.blast(mate.vehicle.pos, a, undefined, 1, 8, 1);
  run(1.5);
  expect([mate, a].map((r) => [r.vehicle.crewed, r.vehicle.lost])).toEqual([[true, 0], [true, 0]]);
  expect(game.health).toBe(HEIST.health);
});

test('the two teams can wreck each other, and whoever does it gets points', () => {
  const { r, mate } = shield();
  run(3.5);
  for (const [by, prey] of [[r, mate], [mate, r]]) {
    const was = game.points[by.id];
    race.bombs.blast(prey.vehicle.pos, by, prey, 0.65, 6, 0.45);
    expect(prey.vehicle.lost).not.toBe(0);
    // One more takes the second wheel. It is another corner.
    race.throwRider(prey);
    run(0.1);
    expect(game.points[by.id]).toBeGreaterThanOrEqual(was + WORTH.wreck);
  }
});

test('two bots drive right behind the tanker and push it, and one of them makes room for a person', () => {
  make([], 4);
  const { escorts } = race['ambush']!;
  const behind = (): Racer[] => guards().filter((r) => escorts.placeOf(r) >= 0);
  run(game.from - race.time + 4);
  let much = 0;
  run(20, () => (much += +(game.pushers.length > 0) * DT) < 0);
  expect(much).toBeGreaterThan(8);
  expect(behind()).toHaveLength(2);
  // A person drives into one of the two places.
  const [a, b] = behind();
  const me = guards().find((r) => r !== a && r !== b)!;
  me.bot = false;
  const at = besides(game.tanker, a);
  me.vehicle.place(add(a.vehicle.pos, mul(at.fwd, -1)), Math.atan2(at.fwd.x, at.fwd.z), game.tanker.vehicle.speed);
  run(0.1);
  expect(behind()).toContain(me);
  expect(behind()).toHaveLength(2);
});

// Ada, Cleo and Eve are one team here, and Ben and Dan the other one.
const called = (id: number): string => ['Ada', 'Ben', 'Cleo', 'Dan', 'Eve'][id];

test('after a round everybody reads which team has won, why, and what they do next', () => {
  const end = (mine: number, how: Heist['how'], last: number, next: number): string[] => {
    const { won, good, why, next: then } = endOf(mine, { driver: 0, how, last, next, took: how === 'home' ? 0 : 1 }, called);
    return [won, String(good), why, then];
  };
  expect(end(1, 'blown', 3, 1)).toEqual(['Your team wins the round!', 'true', 'Dan blew it up', 'Next: you drive the tanker!']);
  expect(end(3, 'blown', 3, 1)).toEqual(['Your team wins the round!', 'true', 'You blew it up', 'Next: you protect the tanker, Ben drives']);
  expect(end(2, 'blown', 3, 1)).toEqual(['Red wins the round!', 'false', 'Dan blew it up', 'Next: you blow up their tanker']);
  expect(end(0, 'home', 1, -1).slice(0, 3)).toEqual(['Your team wins the round!', 'true', 'You got to the green light']);
  expect(end(4, 'home', 1, 1).slice(0, 3)).toEqual(['Your team wins the round!', 'true', 'Ada got to the green light']);
  expect(end(1, 'late', 1, 1)[2]).toMatch(/too slow/);
});

test('a tie is explained, and a clear score is not', () => {
  const [a, b] = [{ won: 1, metres: 900, health: 10 }, { won: 1, metres: 800, health: 90 }];
  expect(tieOf(0, [a, b])).toBe('1 : 1, but Blue got further');
  expect(tieOf(1, [a, { ...b, metres: 900 }])).toMatch(/Red had more health left/);
  expect(tieOf('draw', [a, a])).toMatch(/just as far/);
  expect(tieOf(0, [{ ...a, won: 2 }, b])).toBe('');
});

test('everybody reads in plain words what they have to do, and how the round ended', () => {
  const said = (mine: number, e: Parameters<typeof newsOf>[0], how: Heist['how'] = null, last = -1): string | undefined => newsOf(e, mine, { driver: 0, how, last, passed: 2 }, called, 6)?.text;
  const e = { id: 0, at: v3() };
  expect(said(0, { type: 'round', what: 'begins', ...e })).toBe('You drive the tanker!\nGet to the green light');
  expect(said(2, { type: 'round', what: 'begins', ...e })).toBe('Protect your tanker!\nPush it from behind');
  expect(said(1, { type: 'round', what: 'begins', ...e })).toBe('Blow up their tanker!');
  expect(said(1, { type: 'tanker', what: 'blown', ...e }, 'blown', 1)).toMatch(/You blew it up/);
  expect(said(3, { type: 'tanker', what: 'blown', ...e }, 'blown', 1)).toMatch(/Ben blew it up/);
  expect(said(2, { type: 'tanker', what: 'blown', ...e }, 'blown', 1)).toMatch(/Your tanker blew up/);
  expect(said(1, { type: 'tanker', what: 'home', ...e }, 'home')).toMatch(/got away/);
  expect(said(2, { type: 'tanker', what: 'home', ...e }, 'home')).toMatch(/Your tanker made it/);
  expect(said(0, { type: 'tanker', what: 'passed', ...e })).toMatch(/5 green lights/);
  expect(said(1, { type: 'round', what: 'ends', ...e }, 'late')).toMatch(/Out of time/);
});

test('whoever pushes or catches a rocket hears of it, and so does the driver, but not the attackers', () => {
  const said = (mine: number, e: { type: 'push' } | { type: 'tanker'; what: 'saved' }): string | undefined => newsOf({ ...e, id: 2, at: v3() }, mine, { driver: 0, how: null, last: -1, passed: 0 }, called, 6)?.text;
  expect([0, 1, 2, 4].map((id) => said(id, { type: 'push' }))).toEqual(['Your team pushes you!', undefined, 'Push!', undefined]);
  expect([0, 1, 2, 4].map((id) => said(id, { type: 'tanker', what: 'saved' }))).toEqual(['Cleo caught a rocket for you', undefined, 'You caught a rocket!', undefined]);
});
