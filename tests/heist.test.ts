import { afterEach, beforeAll, expect, test } from 'vitest';
import { endOf, jobOf, newsOf, opens, tieOf, type Told } from '../src/heisthud';
import { CREW, CREW_PAINT } from '../src/sim/crew';
import { HEIST, heistOf, RAM, WORTH, type Heist, type Hit } from '../src/sim/heist';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race, RACERS, waitOf, type RaceEvent, type Racer } from '../src/sim/race';
import { add, dot, mul, sub, v3 } from '../src/sim/vec';
import { MISSILE, MOVES } from '../src/sim/moves';
import { besides } from '../src/sim/shove';
import { newTank, type Tank } from '../src/sim/tank';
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

const make = (people: VehicleKind[] = ['jeep'], seed = 5, sides?: number[]): Heist => {
  end();
  race = new Race(trackOf('scrapyard'), people, seed, undefined, undefined, undefined, 'heist', sides);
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
/** The tanker of the team of the first racer, who drives it, and those who play with them and against them in Jeeps. */
const own = (): Tank => game.own(race.racers[0]);
const mine = (): Racer => game.at(own());
const mates = (): Racer[] => race.racers.filter((r) => game.own(r) === own() && r !== mine());
const foes = (): Racer[] => race.racers.filter((r) => game.own(r) !== own() && !game.isTanker(r));
const rivals = (): Tank[] => game.tanks.filter((t) => t !== own());
/** Ends this round, with this team as the winner, and goes on to the next one. */
const next = (team = 0): void => {
  const { round } = game;
  if (game.ended === null) game['home'](game.tanks[team]);
  run(HEIST.rest + 1, () => game.round > round);
};
/** Takes a tanker past checkpoints, one after the other. */
const pass = (t: Tank, n: number): void => {
  for (let i = 0; i < n; i++) {
    put(game.at(t), game.road.haul.checkpoints[t.passed]);
    race.step();
  }
};

test('four teams of five: each has one heavy tanker and four Jeeps, all in its colour', () => {
  make(['tanker', 'bike']);
  expect(race.racers).toHaveLength(RACERS);
  for (const t of game.tanks) {
    const crew = race.racers.filter((r) => game.own(r) === t);
    expect(crew).toHaveLength(CREW);
    expect(crew.filter((r) => r.vehicle.kind === 'tanker')).toEqual([game.at(t)]);
    // Whatever they have picked, everybody else has the rockets.
    expect(crew.filter((r) => r.vehicle.kind === 'jeep')).toHaveLength(CREW - 1);
    for (const r of crew) {
      expect(r.colour).toBe(CREW_PAINT + t.team);
      expect(game.heavy(r)).toBe(r === game.at(t));
    }
  }
});

test('all tankers start side by side with their Jeeps right behind them, and over the rounds no team keeps its lane', () => {
  for (const seed of [1, 2, 3]) {
    make(['jeep'], seed);
    const lanes: string[][] = [];
    for (let round = 0; round < HEIST.rounds; round++) {
      const { p } = game.road.on(game.road.haul.start);
      const at = (r: Racer): { along: number; across: number } => {
        const [dx, dz] = [r.vehicle.pos.x - p.x, r.vehicle.pos.z - p.z];
        return { along: dx * p.tx + dz * p.tz, across: dz * p.tx - dx * p.tz };
      };
      lanes.push(game.tanks.map((t) => at(game.at(t)).across.toFixed(1)));
      for (const t of game.tanks) {
        const q = at(game.at(t));
        expect(Math.abs(q.along)).toBeLessThan(0.5);
        expect(Math.abs(q.across)).toBeLessThan(p.half - 1.2);
        // Nobody stands beside a tanker, or before it.
        for (const r of race.racers) if (game.own(r) === t && !game.isTanker(r)) {
          expect(at(r).along).toBeLessThan(-6);
          expect(Math.abs(at(r).across - q.across)).toBeLessThan(1);
        }
      }
      expect(new Set(lanes.at(-1)).size).toBe(4);
      if (round < HEIST.rounds - 1) next();
    }
    for (let team = 0; team < 4; team++) expect(new Set(lanes.map((l) => l[team])).size).toBe(HEIST.rounds);
  }
});

test.each([[1], [2], [5], [9], [16]])('with %i people, somebody else on each team drives in each round, and people do before bots', (n) => {
  const sides = Array.from({ length: n }, (_, i) => i % 4);
  make(Array.from({ length: n }, (_, i) => (['jeep', 'bike', 'truck', 'buggy'] as const)[i >> 2]), n, sides);
  const drivers = [game.tanks.map((t) => t.driver)];
  for (let i = 1; i < HEIST.rounds; i++) {
    next(i % 4);
    drivers.push(game.tanks.map((t) => t.driver));
    expect(race.racers.map((r) => r.vehicle.kind)).toEqual(race.racers.map((r) => (game.at(game.own(r)) === r ? 'tanker' : 'jeep')));
    expect(game.tanks.every((t) => game.whole(t) === 1)).toBe(true);
  }
  game.tanks.forEach((t, i) => {
    const all = drivers.map((d) => d[i]);
    expect(new Set(all).size).toBe(HEIST.rounds);
    const people = race.racers.filter((r) => !r.bot && game.own(r) === t).length;
    // First all the people, and then the bots.
    expect(all.map((id) => id < n)).toEqual(all.map((_, k) => k < people));
  });
  next();
  run(HEIST.rest + 1);
  expect(race.racers.every((r) => r.finishedAt !== null)).toBe(true);
});

test('the first tanker at the zone wins the round, but only after all the checkpoints', () => {
  make();
  const t = own();
  clear(mine());
  run(0.1);
  const { checkpoints, zone } = game.road.haul;
  put(mine(), zone.s);
  run(0.2);
  expect([game.ended, game.missed(t)]).toEqual([null, true]);
  // The second one does not count before the first one.
  put(mine(), checkpoints[1]);
  run(0.1);
  expect(t.passed).toBe(0);
  pass(t, checkpoints.length);
  expect(t.passed).toBe(checkpoints.length);
  expect(game.points[t.driver]).toBeCloseTo(WORTH.way, 5);
  put(mine(), zone.s);
  const events = run(0.1);
  expect([game.why, game.took, t.fate]).toEqual(['home', t.team, 'home']);
  expect(game.tally.map((q) => q.won)).toEqual(game.tanks.map((q) => +(q === t)));
  expect(events.filter((e) => e.type === 'tanker').map((e) => e.type === 'tanker' && e.what)).toEqual(['home']);
  expect(game.points[t.driver]).toBeCloseTo(WORTH.way + WORTH.home, 5);
});

test('a tanker that left out a checkpoint on a short cut got no further than that, so it neither leads nor wins', () => {
  make();
  clear(...game.tanks.map((t) => game.at(t)));
  const [cheat, fair] = game.tanks;
  const { checkpoints, start } = game.road.haul;
  for (const t of [cheat, fair]) pass(t, 1);
  put(game.at(cheat), checkpoints[2] + 60);
  put(game.at(fair), checkpoints[1] - 10);
  race.step();
  pass(fair, 1);
  put(game.at(fair), checkpoints[1] + 40);
  race.step();
  expect([game.missed(cheat), game.far(cheat), game.lead]).toEqual([true, checkpoints[1] - start, fair]);
  for (const t of game.tanks) game['blow'](t);
  expect([game.why, game.took]).toEqual(['gone', fair.team]);
});

test('without any tanker at the zone the one that got furthest wins, also when it has blown up', () => {
  make();
  clear(...game.tanks.map((t) => game.at(t)));
  const [a, b, c, d] = game.tanks;
  [a, b, c, d].forEach((t, i) => put(game.at(t), 300 + i * 50));
  race.step();
  game['blow'](d);
  expect(game.ended).toBeNull();
  for (const t of [a, b]) game['blow'](t);
  // The last one drives on, and could still win.
  expect(game.left).toEqual([c]);
  game['blow'](c);
  expect([game.why, game.took]).toEqual(['gone', d.team]);
  next();
  clear(...game.tanks.map((t) => game.at(t)));
  put(game.at(b), 500);
  race.time = game.from + HEIST.limit - 0.5;
  run(0.3);
  expect(game.ended).toBeNull();
  run(0.5);
  expect([game.why, game.took]).toEqual(['late', b.team]);
});

test('most rounds win the match, then the longest way of all three tankers, and then the points', () => {
  const ends = (...rounds: [winner: number, metres: number[]][]): void => {
    make();
    rounds.forEach(([winner, metres], i) => {
      clear();
      game.tanks.forEach((t, k) => put(game.at(t), game.road.haul.start + metres[k]));
      game['home'](game.tanks[winner]);
      if (i < HEIST.rounds - 1) next();
    });
  };
  ends([1, [100, 200, 300, 400]], [1, [100, 200, 900, 400]], [3, [100, 200, 900, 400]]);
  expect(game.table[0]).toBe(1);
  expect(game.done).toBe(true);
  // One round each for three of them, and the last of those got further when it did not win.
  ends([0, [0, 100, 700, 400]], [1, [0, 100, 700, 400]], [2, [0, 100, 0, 400]]);
  expect(game.table).toEqual([2, 1, 0, 3]);
  ends([0, [0, 100, 100, 0]], [1, [100, 0, 100, 0]], [2, [100, 100, 0, 0]]);
  game.points.fill(0);
  const best = race.racers.find((r) => game.side(r) === 1)!;
  game.points[best.id] = 50;
  game.points[race.racers.find((r) => game.side(r) === 3)!.id] = 400;
  expect(game.table).toEqual([1, 0, 2, 3]);
  run(HEIST.rest + 0.5);
  // The whole team that won comes first, and everybody on it is paid for that.
  expect(race.standings.slice(0, CREW).every((r) => game.side(r) === 1)).toBe(true);
  expect(race.standings[0]).toBe(best);
  expect(race.standings.slice(0, CREW).map((r) => game.paid(r))).toEqual([1, 1, 1, 1, 1]);
  expect(game.paid(race.standings[CREW])).toBeGreaterThan(1);
});

test('whoever drove a tanker that blew up is back in a Jeep after three seconds, near the leading one, and only until the next round', () => {
  make();
  const [t] = [own()];
  const lead = rivals()[1];
  const r = mine();
  clear(r, game.at(lead));
  put(r, 300, 20);
  put(game.at(lead), 600, 20);
  run(0.1);
  t.last = game.at(lead).id;
  t.health = 1;
  game['take'](t, 5, { by: foes()[0], what: 'ram', from: null });
  const events = run(0.1);
  expect(t.fate).toBe('blown');
  expect(events.some((e) => e.type === 'tanker' && e.what === 'blown' && e.id === r.id)).toBe(true);
  expect(r.vehicle.crewed).toBe(false);
  run(HEIST.wait - 0.5);
  expect(game.isTanker(r)).toBe(true);
  run(0.6);
  expect([game.isTanker(r), r.vehicle.kind, r.vehicle.crewed]).toEqual([false, 'jeep', true]);
  const gap = game.at(lead).progress - r.progress;
  expect(gap).toBeGreaterThan(10);
  expect(gap).toBeLessThan(80);
  // What is left of the way still counts, and nothing hits it any more.
  expect(game.far(t)).toBeGreaterThan(200);
  expect(game.left).not.toContain(t);
  next();
  expect(game.tanks.every((q) => game.at(q).vehicle.kind === 'tanker' && !q.jeep)).toBe(true);
});

/** Somebody of another team drives into the tanker from one side, this much faster than it. */
const ram = (from: 'side' | 'front' | 'behind', speed: number, by: () => Racer = () => foes()[0], long = 0.5): { hits: Hit[]; r: Racer } => {
  make(['jeep', 'jeep']);
  const hits: Hit[] = [];
  const t = mine();
  const r = by();
  clear(t, r);
  for (const o of [t, r]) {
    o.bot = false;
    Object.assign(o.controls, { throttle: 0, brake: 0, steer: 0, boost: false });
  }
  put(t, game.road.haul.checkpoints[0] - 60);
  put(r, game.road.haul.checkpoints[0] - 100);
  run(0.6);
  game.watch = (hit) => hits.push(hit);
  // Nothing can touch whoever has only just been put there.
  for (const o of [t, r]) o.vehicle.ghost = false;
  const { fwd, pos } = t.vehicle;
  const way = from === 'side' ? v3(-fwd.z, 0, fwd.x) : mul(fwd, from === 'front' ? 1 : -1);
  const at = add(pos, mul(way, 9));
  r.vehicle.place(v3(at.x, race.track.heightAt(at.x, at.z) + 1.1, at.z), Math.atan2(-way.x, -way.z), speed);
  run(9 / speed + long, () => long <= 0.5 && hits.some((h) => h.what === 'ram'));
  return { hits, r };
};
const rams = (hits: Hit[]): Hit[] => hits.filter((h) => h.what === 'ram');

test('a ram costs a tanker health, more of it from the side than from the front, and whoever did it gets it as points', () => {
  const { hits, r } = ram('side', 18);
  const [side] = rams(hits);
  expect(side).toMatchObject({ by: r, from: 'side', team: own().team });
  expect(own().health).toBeLessThan(HEIST.health - side.n + 1);
  expect(game.points[r.id]).toBeCloseTo(HEIST.health - own().health, 5);
  const [front] = rams(ram('front', 18).hits);
  expect(front.from).toBe('front');
  expect(side.n).toBeGreaterThan(front.n * 1.5);
  expect(rams(ram('behind', 18).hits)[0].from).toBe('behind');
});

test('two tankers that ram each other both pay for it', () => {
  const { hits } = ram('side', 16, () => game.at(rivals()[0]));
  expect(new Set(rams(hits).map((h) => h.team))).toEqual(new Set([own().team, rivals()[0].team]));
});

test('a tanker that drives into a Jeep of another team wrecks it', () => {
  make(['jeep', 'jeep']);
  const [t, r] = [mine(), foes()[0]];
  clear(t, r);
  for (const o of [t, r]) o.bot = false;
  put(t, 200, 25);
  put(r, 225);
  const { pos } = r.vehicle;
  const { p } = game.road.on(225);
  r.vehicle.place(pos, Math.atan2(p.tx, p.tz) + Math.PI / 2, 0);
  for (const o of [t, r]) o.vehicle.ghost = false;
  run(3.5, () => !r.vehicle.crewed);
  expect(r.vehicle.crewed).toBe(false);
  expect(t.vehicle.crewed).toBe(true);
  expect(game.points[t.id]).toBe(WORTH.wreck);
});

/** Somebody leans on the tanker from behind with all they have, for some seconds. */
const lean = (r: Racer | null, speed: number, seconds: number): { top: number; end: number; lost: number } => {
  const t = mine();
  clear(...(r ? [t, r] : [t]));
  t.bot = false;
  put(t, 90, speed);
  if (r) {
    r.bot = false;
    put(r, 90 - 5.4, speed + 1);
    r.vehicle.ghost = false;
  }
  t.vehicle.ghost = false;
  let top = 0;
  for (let time = 0; time < seconds; time += DT) {
    for (const o of r ? [t, r] : [t]) Object.assign(o.controls, { throttle: 1, brake: 0, steer: 0, boost: o === r });
    race.step();
    top = Math.max(top, t.vehicle.speed);
  }
  return { top, end: t.vehicle.speed, lost: HEIST.health - own().health };
};

test('whoever presses against the tanker of another team never makes it faster, and it loses health all the time', () => {
  for (const speed of [8, 23]) {
    make(['jeep', 'jeep']);
    const alone = lean(null, speed, 3);
    make(['jeep', 'jeep']);
    const r = foes()[0];
    const pressed = lean(r, speed, 3);
    expect(pressed.top, `from ${speed} m/s`).toBeLessThan(alone.top + 0.1);
    expect(pressed.end).toBeLessThan(alone.end - 1);
    expect(pressed.lost).toBeGreaterThan(RAM.press);
    expect(game.points[r.id]).toBeCloseTo(pressed.lost, 5);
    expect([own().push, own().pushers.length]).toEqual([0, 0]);
    make(['jeep', 'jeep']);
    const pushed = lean(mates()[0], speed, 3);
    expect(pushed.top).toBeGreaterThan(alone.top + 0.5);
    expect(pushed.lost).toBe(0);
  }
});

test('a bomb below a tanker takes fifty, nobody hurts their own, and the last hit brings more points', () => {
  make();
  const [a, b] = foes();
  const t = own();
  clear(mine());
  run(0.1);
  game.bombed(mine(), 1, a, 'bomb');
  expect(t.health).toBe(HEIST.health - HEIST.bomb);
  // Nobody hurts themselves for points, and nobody gets more than there is left.
  game.bombed(mine(), 1, mine(), 'bomb');
  game.bombed(mine(), 1, mates()[0], 'bomb');
  expect(t.health).toBe(HEIST.health - HEIST.bomb);
  t.health = 20;
  game.bombed(mine(), 1, b, 'bomb');
  expect(t.fate).toBe('blown');
  expect([a, b].map((r) => game.points[r.id])).toEqual([HEIST.bomb, 20 + WORTH.last]);
});

test('being put back on the road costs a tanker a tenth of its health, also when it only stands still', () => {
  make();
  const t = mine();
  clear(t);
  put(t, game.road.haul.checkpoints[0] - 80);
  run(0.1);
  race.reset(t);
  run(0.1);
  expect(own().health).toBeCloseTo(HEIST.health * (1 - HEIST.reset), 5);
  t.bot = false;
  Object.assign(t.controls, { throttle: 0, brake: 0, steer: 0, boost: false });
  // First it waits, as after every reset.
  run(waitOf('tanker') + HEIST.still.seconds + 1);
  expect(own().health).toBeCloseTo(HEIST.health * (1 - 2 * HEIST.reset), 5);
});

test('whoever is wrecked is back right behind their own tanker after three seconds, and as fast as it is', () => {
  make(['jeep']);
  const t = mine();
  const r = mates()[0];
  r.bot = false;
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

test('without a tanker of their own, people come back behind the leading one, and it is in front of them', () => {
  make(['jeep']);
  const lead = game.at(rivals()[0]);
  const r = mates()[0];
  r.bot = false;
  clear(lead, r);
  lead.remote = true;
  put(lead, 700);
  put(r, 760);
  run(0.2);
  Object.assign(own(), { fate: 'blown', metres: 10, jeep: true });
  race.throwRider(r);
  run(HEIST.wait + 1, () => r.vehicle.crewed && !r.wait);
  const back = lead.progress - r.progress;
  expect(back).toBeGreaterThan(20);
  // A rocket reaches it from there.
  expect(back).toBeLessThan(MISSILE.far);
  expect(dot(r.vehicle.fwd, sub(lead.vehicle.pos, r.vehicle.pos))).toBeGreaterThan(0);
});

test('some of the wrecked bots lie in wait beside the road ahead, and never in the way of the leading tanker', () => {
  make([], 6);
  const lead = game.at(rivals()[0]);
  clear(lead);
  const { zone, checkpoints } = game.road.haul;
  let seen = 0;
  for (let at = 300; at < zone.s - 60; at += 120) {
    put(lead, at, 20);
    for (const r of race.racers) if (!game.isTanker(r)) {
      r.wait = 0;
      race.reset(r);
      if (r.progress - lead.progress < 20) continue;
      seen++;
      const { p } = game.road.on(r.progress + race.track.startS);
      expect(Math.hypot(p.x - r.vehicle.pos.x, p.z - r.vehicle.pos.z), `at ${at}`).toBeGreaterThan(3);
    }
  }
  expect(checkpoints.length).toBeGreaterThan(0);
  expect(seen).toBeGreaterThan(20);
});

/** The tanker and somebody of another team drive, and nobody else is there. The tanker is `far` metres ahead. */
const chase = (far: number): { t: Racer; r: Racer } => {
  make(['jeep', 'jeep']);
  const [t, r] = [mine(), foes()[0]];
  clear(t, r);
  for (const o of [t, r]) o.bot = false;
  put(t, 200, 20);
  put(r, 200 - far, 20);
  run(0.1);
  for (const o of [t, r]) Object.assign(o.controls, { throttle: 1, brake: 0, steer: 0, boost: false });
  r.charge = t.charge = 1;
  return { t, r };
};

test('a rocket takes health from the tanker of another team, and flies past every teammate on its way', () => {
  const { t, r } = chase(40);
  const mate = race.racers.find((o) => o !== r && game.friends(o, r) && !game.isTanker(o))!;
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
    return HEIST.health - own().health;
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
  make(['jeep', 'bike', 'truck', 'jeep', 'bike', 'truck'], 5, [0, 0, 0, 1, 1, 1]);
  const [t] = game.tanks;
  expect(t.next).toBe(-1);
  game['end']('late');
  const { next: named } = t;
  expect(named).not.toBe(t.driver);
  expect([race.racers[named].bot, game.side(race.racers[named])]).toEqual([false, 0]);
  run(1);
  expect(t.next).toBe(named);
  // A bot has taken over from them, and others of the team are still there.
  race.racers[named].bot = true;
  run(0.1);
  const other = t.next;
  expect([named, t.driver]).not.toContain(other);
  expect(race.racers[other].bot).toBe(false);
  run(HEIST.rest, () => game.round === 2);
  expect(t.driver).toBe(other);
  next();
  game['end']('late');
  // There is nobody after the last one.
  expect([game.round, t.next]).toEqual([HEIST.rounds, -1]);
});

test('a driver who touches nothing pays nothing until the bot takes over, and pays for standing still once they have', () => {
  const idle = (touch: number): { health: number; bot: boolean } => {
    make(['jeep']);
    game.sit(mine());
    // Reading what to do is not sleeping.
    run(game.from - race.time - 0.05);
    clear(mine());
    Object.assign(mine(), { bot: false });
    for (let time = 0; time < HEIST.still.seconds + 1.2; time += DT) {
      game.nap!.tick(touch >= 0 && time >= touch && time < touch + 0.1);
      if (!mine().bot) Object.assign(mine().controls, { throttle: 0, brake: 0, steer: 0, boost: false });
      race.step();
    }
    return { health: own().health, bot: mine().bot };
  };
  expect(idle(-1)).toEqual({ health: HEIST.health, bot: false });
  expect(idle(0).health).toBeCloseTo(HEIST.health * (1 - HEIST.reset), 5);
  // The bot gets its time as well, and drives off.
  make(['jeep']);
  game.sit(mine());
  const nap = game.nap!;
  clear(mine());
  mine().bot = false;
  for (let time = 0; time < 20; time += DT) {
    nap.tick(false);
    race.step();
  }
  expect([mine().bot, own().health]).toEqual([true, HEIST.health]);
});

test('bots play it: tankers of all teams pass checkpoints and are hit from more than one direction, and nobody leans on one for long', () => {
  make([], 3);
  const hits: Hit[] = [];
  game.watch = (hit) => hits.push(hit);
  const leans = race.racers.map(() => 0);
  let [longest, passed] = [0, 0];
  run(200, () => {
    for (const r of race.racers) {
      const on = race['ambush']!.after(r) && game.tanks.some((t) => t.pressers.includes(r));
      leans[r.id] = on ? leans[r.id] + DT : 0;
      longest = Math.max(longest, leans[r.id]);
    }
    passed = game.tanks.reduce((n, t) => n + t.passed, 0);
    return game.ended !== null;
  });
  expect(game.ended).not.toBeNull();
  expect(passed).toBeGreaterThan(8);
  expect(new Set(hits.map((h) => h.team)).size).toBe(4);
  expect(new Set(rams(hits).map((h) => h.from)).size).toBeGreaterThan(1);
  expect(longest).toBeLessThan(6);
});

test('some bots of every team stay with their tanker, and the others go for different ones, more of them once it is gone', () => {
  make([], 4);
  run(game.from - race.time + 4);
  const after = (t: Tank): (Tank | null)[] => race.racers.filter((r) => game.own(r) === t && !game.isTanker(r)).map((r) => race['ambush']!.after(r));
  const { lead } = game;
  for (const t of game.tanks) {
    const all = after(t);
    expect(all).not.toContain(t);
    const stay = all.filter((q) => q === null).length;
    if (t === lead) expect(stay).toBeGreaterThan(1);
    expect(stay).toBeGreaterThan(0);
    expect(stay).toBeLessThan(4);
  }
  const t = game.tanks.find((q) => q !== lead)!;
  game['blow'](t);
  run(HEIST.wait + 1);
  expect(after(t).filter((q) => q && q !== t)).toHaveLength(CREW);
  expect(new Set(after(t)).size).toBeGreaterThan(1);
});

test('two bots drive right behind their tanker and push it, and one of them makes room for a person', () => {
  make([], 4);
  const t = game.tanks[2];
  const crew = race.racers.filter((r) => game.own(r) === t && !game.isTanker(r));
  const behind = (): Racer[] => crew.filter((r) => race['ambush']!.with(t).placeOf(r) >= 0);
  // The other teams leave them alone.
  clear(game.at(t), ...crew);
  let much = 0;
  run(20, () => (much += +(t.pushers.length > 0) * DT) < 0);
  expect(much).toBeGreaterThan(8);
  expect(behind()).toHaveLength(2);
  // A person drives into one of the two places.
  const [a, b] = behind();
  const me = crew.find((r) => r !== a && r !== b)!;
  me.bot = false;
  const at = besides(game.at(t), a);
  me.vehicle.place(add(a.vehicle.pos, mul(at.fwd, -1)), Math.atan2(at.fwd.x, at.fwd.z), game.at(t).vehicle.speed);
  run(0.5, () => behind().includes(me));
  expect(behind()).toContain(me);
  expect(behind()).toHaveLength(2);
});

test('whoever takes over from a bot starts with no points', () => {
  make();
  const [a] = foes();
  game.points[a.id] = 90;
  game.anew(a.id);
  expect(game.points[a.id]).toBe(0);
});

/** Puts `n` of its own team behind the tanker or beside it, and lets everybody drive on for a while. It answers how fast the tanker gets, and what it did meanwhile. */
const pushed = (n: number, from: 'behind' | 'side' = 'behind', faster = 0): { top: number; tilt: number; high: number; turn: number; t: Racer; by: Racer[] } => {
  make(['jeep']);
  const t = mine();
  const by = mates().slice(0, n);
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
    expect([own().health, t.vehicle.crewed, t.vehicle.lost]).toEqual([HEIST.health, true, 0]);
    for (const r of by) {
      expect([r.vehicle.crewed, r.vehicle.lost]).toEqual([true, 0]);
      expect(game.points[r.id]).toBeGreaterThan(1);
      // It stays behind the tanker, and not in it.
      expect(besides(t, r).along).toBeGreaterThan(-0.4);
      expect(t.progress - r.progress).toBeLessThan(9);
    }
  }
});

/** An attacker `far` metres behind the tanker, and one of its own team in between. */
const shield = (far = 40): { t: Racer; r: Racer; mate: Racer } => {
  const { t, r } = chase(far);
  const mate = mates()[0];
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
  expect(own().health).toBe(HEIST.health);
  expect(game.points[mate.id]).toBeGreaterThanOrEqual(WORTH.catch);
  expect(game.points[r.id]).toBe(0);
});

test('a rocket goes for one of those who guard the tanker when they are much nearer', () => {
  const { t, r, mate } = shield(75);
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
  const others = mates().filter((o) => o !== mate);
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
  expect(own().health).toBe(HEIST.health);
});

test('teams can wreck each other, and whoever does it gets points', () => {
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

// Two teams with people: Ada, Cleo and Eve are Yellow, and Ben and Dan are Red. Ada and Ben drive.
const called = (id: number): string => ['Ada', 'Ben', 'Cleo', 'Dan', 'Eve'][id];
const match = (first: Partial<Tank> = {}, second: Partial<Tank> = {}, more: Partial<Told> = {}): Told => ({
  tanks: [{ ...newTank(0), driver: 0, next: 2, passed: 2, ...first }, { ...newTank(1), driver: 1, next: 3, ...second }], why: null, took: null, side: (id) => id % 2, ...more,
});

test('after a round everybody reads which team has won, why, and who drives next', () => {
  const end = (mine: number, why: Heist['why'], took: number, next = 2): string[] => {
    const { won, good, why: how, next: then } = endOf(mine, match({ next }, { next: next < 0 ? -1 : 3 }, { why, took }), called);
    return [won, String(good), how, then];
  };
  expect(end(0, 'home', 0)).toEqual(['Your team wins the round!', 'true', 'You reached the finish first', 'Next: Cleo drives your tanker']);
  expect(end(3, 'home', 0)).toEqual(['Yellow wins the round!', 'false', 'Ada reached the finish first', 'Next: you drive the tanker!']);
  expect(end(1, 'gone', 1)).toEqual(['Your team wins the round!', 'true', 'All four tankers blew up. Your tanker got furthest', 'Next: Dan drives your tanker']);
  expect(end(0, 'late', 1, -1)).toEqual(['Red wins the round!', 'false', 'Out of time. The Red tanker got furthest', 'That was the last round']);
});

test('a tie is explained, and a clear score is not', () => {
  const tally = [{ won: 1, metres: 900 }, { won: 1, metres: 800 }, { won: 1, metres: 700 }, { won: 0, metres: 990 }];
  expect(tieOf([0, 1, 2, 3], tally)).toBe('Rounds are tied 1 : 1. Yellow wins because its tankers got further');
  expect(tieOf([1, 0, 2, 3], [tally[1], tally[1], tally[2], tally[3]])).toBe('Rounds are tied 1 : 1. Red wins with more points');
  expect(tieOf([0, 1, 2, 3], [{ won: 2, metres: 5 }, ...tally.slice(1)])).toBe('');
});

test('everybody reads in plain words what they have to do, and what has become of each tanker', () => {
  const said = (mine: number, e: Parameters<typeof newsOf>[0], game = match()): string | undefined => newsOf(e, mine, game, called, 6)?.text;
  const [yellow, red] = [0, 1].map((id) => ({ id, at: v3() }));
  const begins = { type: 'round', what: 'begins', ...yellow } as const;
  expect(said(0, begins)).toBe('You drive the tanker!\nFirst to the finish wins');
  expect(said(1, begins)).toMatch(/You drive/);
  expect(said(2, begins)).toBe('Protect your tanker!\nBlow up the others');
  const blown = { type: 'tanker', what: 'blown', ...red } as const;
  const lost = match({}, { fate: 'blown', last: 2 });
  expect(said(2, blown, lost)).toBe('You blew up the Red tanker!');
  expect(said(0, blown, lost)).toBe('The Red tanker blew up!');
  expect(said(3, blown, lost)).toBe('Your tanker blew up!');
  // Without a tanker there is only one thing left to do, also for its driver once they have a Jeep.
  expect([jobOf(3, lost), jobOf(1, match({}, { fate: 'blown', jeep: true }))]).toEqual(['hunts', 'hunts']);
  expect([0, 2, 3].map((id) => said(id, { type: 'tanker', what: 'home', ...yellow }))).toEqual(['You reached the finish!', 'Your tanker reached the finish!', 'The Yellow tanker reached the finish!']);
  expect(said(0, { type: 'tanker', what: 'passed', ...yellow })).toMatch(/4 checkpoints/);
  expect(said(2, { type: 'round', what: 'ends', ...yellow }, match({}, {}, { why: 'late', took: 0 }))).toMatch(/Out of time/);
});

test('whoever pushes or catches a rocket hears of it, and so does their own driver, but nobody else', () => {
  const said = (mine: number, e: { type: 'push' } | { type: 'tanker'; what: 'saved' }): string | undefined => newsOf({ ...e, id: 2, at: v3() }, mine, match(), called, 6)?.text;
  expect([0, 1, 2, 4].map((id) => said(id, { type: 'push' }))).toEqual(['Your team is pushing you!', undefined, 'You are pushing your tanker!', undefined]);
  expect([0, 1, 2, 4].map((id) => said(id, { type: 'tanker', what: 'saved' }))).toEqual(['Cleo blocked a rocket for you', undefined, 'You blocked a rocket!', undefined]);
});

test('whoever plays alone is told before the first round what to do, and only then', () => {
  make();
  expect(opens(race, game)).toBe(true);
  // With friends, the news from the server say it.
  race.judge = false;
  expect(opens(race, game)).toBe(false);
  race.judge = true;
  run(game.from - race.time + 0.1);
  expect(opens(race, game)).toBe(false);
});
