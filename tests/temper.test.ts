import { beforeAll, expect, test, vi } from 'vitest';
import { Edges } from '../src/sim/edges';
import { Hunts } from '../src/sim/hunt';
import { Quick } from '../src/sim/quick';
import { BITES, CAST, type Bite } from '../src/sim/cast';
import { trackOf } from '../src/sim/maps';
import { DT, initPhysics, Race, type RaceEvent, type Racer } from '../src/sim/race';
import { dot, len, sub } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';
import { HOME, racing } from './network';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

const idOf = (name: string): number => CAST.findIndex((c) => c.name === name);
/** A race that is under way, with a person in it who stands still, and all twenty on the grid. */
function begun(bite: Bite = 'carnage', people: VehicleKind[] = ['jeep']): Race {
  const race = new Race(trackOf('canyon'), people, 3, 3, undefined, bite);
  // Before this they leave each other alone.
  race.time = 40;
  return race;
}
/** Puts somebody on the road, `d` metres behind the start line. */
function put(race: Race, r: Racer, s: number, lane: number, speed: number): void {
  const { track } = race;
  const p = track.sampleAt(track.main, s);
  const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
  r.vehicle.place({ x, y: track.heightAt(x, z) + 1, z }, Math.atan2(p.tx, p.tz), speed);
  Object.assign(r, { s, route: track.main, progress: s - track.startS, wait: 0 });
}
/** Everybody else goes to the far side of the lap. */
const alone = (race: Race, ...keep: Racer[]): void => race.racers.forEach((r) => {
  if (!keep.includes(r)) put(race, r, 1900 - r.id * 12, 0, 0);
});

test('the bots know on which side of the road the ground falls away', () => {
  const track = trackOf('canyon');
  const edges = Edges.of(track);
  let deep = 0;
  for (const route of [track.main, ...track.branches]) for (const p of route.samples) {
    edges.at(route, p.s).forEach((peril, i) => {
      expect(peril >= 0 && peril <= 1).toBe(true);
      if (peril < 1) return;
      deep++;
      const fall = (out: number): number => {
        const lane = (p.half + out) * (i ? 1 : -1);
        return p.y - track.heightAt(p.x - p.tz * lane, p.z + p.tx * lane);
      };
      expect(Math.max(...[2.5, 5, 8].map(fall))).toBeGreaterThan(5.5);
    });
  }
  expect(deep).toBeGreaterThan(20);
});

test('a hot temper goes after whoever is ahead, and a calm one does not', () => {
  const race = begun();
  const me = race.racers[0];
  const after = (name: string): boolean => {
    const r = race.racers[idOf(name)];
    alone(race, me, r);
    put(race, me, 340, 0, 15);
    put(race, r, 322, 0, 18);
    const hunts = new Hunts(race);
    for (let i = 0; i < 10; i++) {
      race.step();
      if (hunts.of(r)?.prey === me) return true;
    }
    return false;
  };
  expect(after('Bulldozer Al')).toBe(true);
  expect(after('Granny Grenade')).toBe(true);
  expect(after('Couch Spud')).toBe(false);
  expect(after('Soft Biscuit')).toBe(false);
  race.dispose();
});

test('bots ram each other much more in carnage than in an easy race, and get to the finish all the same', () => {
  const rams = (['easy', 'carnage'] as const).map((bite) => {
    let [n, rages] = [0, 0];
    // One race can have twice as many as the next, so a few of them say too little.
    for (const seed of [2, 3, 4, 5, 6, 7, 8, 9]) {
      const race = new Race(trackOf('canyon'), [], seed, 2, undefined, bite);
      const last = new Map<number, number>();
      while (race.time < 260 && race.racers.some((r) => r.finishedAt === null)) {
        race.step();
        for (const r of race.racers) {
          if (r.vehicle.impact < 2 || r.vehicle.cleanLanding || race.time - (last.get(r.id) ?? -9) < 1) continue;
          // Somebody drove into them, and not the other way round.
          const rammed = race.racers.some((o) => {
            if (o === r || race.damage.armour(r, o) === null) return false;
            const way = sub(r.vehicle.pos, o.vehicle.pos);
            const [theirs, mine] = [dot(o.vehicle.expected, way), -dot(r.vehicle.expected, way)];
            return theirs > mine && theirs + mine > len(way);
          });
          if (!rammed) continue;
          last.set(r.id, race.time);
          n++;
        }
        rages += race.events.filter((e) => e.type === 'rage').length;
        race.events = [];
      }
      expect(race.racers.every((r) => r.finishedAt !== null)).toBe(true);
      race.dispose();
    }
    return { n, rages };
  });
  // It is about 1.5 times as many over these eight races, but any three of them can be a good deal off that.
  expect(rams[1].n).toBeGreaterThan(rams[0].n * 1.25);
  expect(rams[0].rages).toBe(0);
  expect(rams[1].rages).toBeGreaterThan(3);
}, 720_000);

test('whoever rams a bot may be hunted for it, but never by more than two and never in an easy race', () => {
  const angry = (bite: Bite): RaceEvent[] => {
    const race = begun(bite);
    for (let i = 0; i < 30; i++) for (const r of race.racers.slice(1)) race.feuds.wrong(r, race.racers[0], 1);
    const { events } = race;
    race.dispose();
    return events.filter((e) => e.type === 'rage');
  };
  const rages = angry('carnage');
  expect(rages).toHaveLength(2);
  expect(rages.every((e) => e.type === 'rage' && e.at === 0)).toBe(true);
  expect(angry('easy')).toHaveLength(0);
});

test('a bot knows who rammed it, also while it leans on somebody else', () => {
  const race = begun('carnage', ['jeep', 'jeep']);
  const [idle, me, tank] = [race.racers[0], race.racers[1], race.racers[idOf('Wrecking Paul')]];
  alone(race, idle, me, tank);
  const { z } = tank.vehicle.spec.half;
  put(race, tank, 320, 0, 0);
  put(race, idle, 320 + z + idle.vehicle.spec.half.z + 0.02, 0, 0);
  put(race, me, 311, 0, 20);
  const blamed = vi.spyOn(race.feuds, 'wrong');
  for (let i = 0; i < 40 && !blamed.mock.calls.length; i++) race.step();
  expect(blamed.mock.calls[0]?.slice(0, 2).map((r) => (r as Racer).id)).toEqual([tank.id, me.id]);
  race.dispose();
});

test('a hot temper sees red sooner than a calm one', () => {
  const times = (name: string): number => {
    let n = 0;
    const race = begun();
    const r = race.racers[idOf(name)];
    for (let i = 0; i < 200; i++) {
      race.feuds.wrong(r, race.racers[0], 0.5);
      if (r.fury) n++;
      r.fury = null;
    }
    race.dispose();
    return n;
  };
  expect(times('Wrecking Paul')).toBeGreaterThan(times('Soft Biscuit') * 2);
});

test('a furious bot catches the person who rammed it, and is content once they are a wreck', () => {
  const race = begun();
  const [me, tank] = [race.racers[0], race.racers[idOf('Wrecking Paul')]];
  alone(race, me, tank);
  put(race, me, 330, 0, 14);
  put(race, tank, 290, 3, 14);
  const had = tank.fuel;
  race.feuds.start(tank, 0);
  // Anger gives nobody any boost.
  expect(tank.fuel).toBe(had);
  let hit = false;
  for (let t = 0; t < 12 && !hit; t += DT) {
    me.controls.throttle = 0.35;
    race.step();
    hit = me.vehicle.impact > 2 && race.damage.armour(me, tank) !== null;
  }
  expect(hit).toBe(true);
  tank.fury ??= { at: 0, left: 5 };
  if (!me.ragdoll) race.throwRider(me);
  race.step();
  expect(tank.fury).toBeNull();
  race.dispose();
});

test('a furious bot waits for whoever is still behind it', () => {
  const race = begun();
  const [me, bonk] = [race.racers[0], race.racers[idOf('Headbutt Hank')]];
  alone(race, me, bonk);
  put(race, me, 300, 0, 16);
  put(race, bonk, 350, 0, 25);
  race.feuds.start(bonk, 0);
  for (let t = 0; t < 1.5; t += DT) {
    me.controls.throttle = 0.4;
    race.step();
  }
  expect(bonk.vehicle.speed).toBeLessThan(16);
  race.dispose();
});

test('everybody in a room hears that a bot has lost its temper', () => {
  const { net, friends } = racing([HOME, HOME]);
  const heard: [number, number, number][] = [];
  friends.forEach((f, i) => (f.link.onRage = (id, at) => heard.push([i, id, at])));
  net.run(6);
  const [race] = [...net.rooms.values()].map((r) => (r as unknown as { race: Race | null }).race).filter((r) => r !== null);
  race.feuds.start(race.racers[5], 1);
  net.run(0.5);
  expect(heard).toEqual(expect.arrayContaining([[0, 5, 1], [1, 5, 1]]));
});

test('a grudge ends with its time, with a new driver, and never begins with somebody far away', () => {
  const race = begun();
  const [me, spud] = [race.racers[0], race.racers[idOf('Couch Spud')]];
  alone(race, me, spud);
  put(race, me, 340, 0, 15);
  put(race, spud, 322, 0, 18);
  const hunts = new Hunts(race);
  const after = (): boolean => {
    for (let i = 0; i < 10; i++) {
      race.time += DT;
      if (hunts.of(spud)?.prey === me) return true;
    }
    return false;
  };
  race.feuds.start(spud, 0);
  expect(after()).toBe(true);
  spud.fury = null;
  for (let i = 0; i < 10; i++) {
    race.time += DT;
    hunts.of(spud);
  }
  expect(after()).toBe(false);
  race.feuds.start(spud, 0);
  Object.assign(spud, { bot: false, remote: true });
  race.step();
  expect(spud.fury).toBeNull();
  const tank = race.racers[idOf('Wrecking Paul')];
  put(race, tank, 1500, 0, 0);
  for (let i = 0; i < 50; i++) race.feuds.wrong(tank, me, 1);
  expect(tank.fury).toBeNull();
  race.dispose();
});

test.each(['cauldron', 'jungle', 'snowpark'] as const)('everybody gets to the finish of %s in carnage', (map) => {
  const race = new Race(trackOf(map), [], 1, 2);
  while (race.time < 330 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    race.events = [];
  }
  expect(race.racers.filter((r) => r.finishedAt === null)).toHaveLength(0);
  race.dispose();
});

test('in carnage a bot waits for nobody, and in an easy race it waits for people', () => {
  const pace = (bite: Bite): number => {
    const race = begun(bite);
    const r = race.racers[idOf('Sunday Marge')];
    r.progress = race.racers[0].progress + 200;
    race.step();
    // They have the car of everybody else, so all that changes is how much they give.
    expect(r.vehicle.boost).toBe(1);
    const effort = race['bots']['effort'][r.id];
    race.dispose();
    return effort;
  };
  expect(pace('carnage')).toBe(1);
  expect(pace('easy')).toBeLessThan(0.8);
});

test('alone on the road a bot is faster in carnage, also without the slower car of an easy race', () => {
  const lap = (bite: Bite): number => {
    const race = new Race(trackOf('jungle'), ['jeep'], 1, 1, 1, bite);
    const [r] = race.racers;
    r.bot = true;
    r.skill = 1;
    Object.defineProperty(r.vehicle, 'boost', { get: () => 1, set: () => {} });
    while (race.time < 200 && r.finishedAt === null) {
      race.step();
      race.events = [];
    }
    race.dispose();
    return race.time;
  };
  expect(lap('carnage')).toBeLessThan(lap('easy') * 0.98);
});

test('each level drives closer to the limit than the one before it, and only an easy race waits for people', () => {
  const effort = BITES.map((bite) => {
    const race = begun(bite);
    const [marge, al] = [race.racers[idOf('Sunday Marge')], race.racers[idOf('Bulldozer Al')]];
    marge.progress = race.racers[0].progress + 200;
    al.progress = race.racers[0].progress - 200;
    race.step();
    const { effort } = race['bots'] as unknown as { effort: number[] };
    const both = [effort[marge.id], effort[al.id]];
    race.dispose();
    return both;
  });
  const [ahead, behind] = [effort.map((e) => e[0]), effort.map((e) => e[1])];
  for (let i = 1; i < BITES.length; i++) expect(behind[i]).toBeGreaterThan(behind[i - 1]);
  expect(ahead[0]).toBeLessThan(behind[0]);
  expect(ahead.slice(1)).toEqual(behind.slice(1));
});

test('bots keep their special moves for a few rivals, whether those are people or not, and for whoever made them furious', () => {
  const race = begun();
  const rusty = race.racers[idOf('Rusty Nails')];
  // Somebody `o` drives 25 m ahead of a jeep that has its missile ready.
  const fires = (o: Racer): boolean => {
    alone(race, rusty, o);
    put(race, rusty, 322, 0, 20);
    put(race, o, 347, 0, 20);
    // The nose only turns with the next step.
    race.step();
    rusty.charge = 1;
    for (let i = 0; i < 10; i++) {
      race.time += DT;
      if (race.moves.wise(rusty, () => true, rusty.fury ? race.racers[rusty.fury.at] : null)) return true;
    }
    return false;
  };
  const at = (off: number): Racer => race.racers.find((o) => o.bot && o !== rusty && (o.id + rusty.id) % 4 === off)!;
  expect(fires(at(0))).toBe(true);
  expect(fires(at(1))).toBe(false);
  // It makes no difference who of them is a person.
  for (const off of [0, 1]) {
    const o = at(off);
    o.bot = false;
    expect(fires(o)).toBe(!off);
    o.bot = true;
  }
  rusty.fury = { at: at(1).id, left: 9 };
  expect(fires(at(1))).toBe(true);
  race.dispose();
});

test('a bot that is put back beside a branch stays on the main road, also after a wreck', () => {
  const race = begun();
  const { track } = race;
  const i = track.branches.findIndex((b) => !b.start);
  const r = race.racers[idOf('Sunday Marge')];
  /** Whether it still wants the branch, so many metres after the two have parted. */
  const wants = (after: number, wreck: boolean): boolean => {
    put(race, r, track.branches[i].s0 + after, 0, 0);
    r.progress = r.s - track.startS;
    r.branchPick[i] = 1;
    if (wreck) race.throwRider(r);
    if (r.ragdoll) r.ragdoll.age = 99;
    race.reset(r);
    return r.branchPick[i] === 1;
  };
  for (const wreck of [false, true]) {
    expect(wants(60, wreck)).toBe(false);
    expect(wants(-20, wreck)).toBe(true);
  }
  race.dispose();
});

test('the crowd stays on the road after the start, on slippery roads too', () => {
  // A single bump at the first bend can take three of them along, so it looks at several starts.
  for (const [map, most, starts] of [['snowpark', 5, 3], ['canyon', 1.5, 8]] as const) {
    let off = 0;
    for (let seed = 1; seed <= starts; seed++) {
      const race = new Race(trackOf(map), [], seed);
      const back = new Set<number>();
      while (race.time < 17) {
        race.step();
        for (const e of race.events) if (e.type === 'reset') back.add(e.id);
        race.events = [];
      }
      off += back.size;
      race.dispose();
    }
    expect(off / starts, map).toBeLessThan(most);
  }
});

test('nobody hunts right after the start, and nobody follows somebody off the road', () => {
  const race = begun();
  const me = race.racers[0];
  const r = race.racers[idOf('Bulldozer Al')];
  const hunts = (time: number, lane: number): boolean => {
    race.time = time;
    alone(race, me, r);
    put(race, me, 340, lane, 15);
    put(race, r, 322, 0, 18);
    const all = new Hunts(race);
    for (let i = 0; i < 10; i++) {
      race.step();
      if (all.of(r)?.prey === me) return true;
    }
    return false;
  };
  expect(hunts(40, 0)).toBe(true);
  expect(hunts(8, 0)).toBe(false);
  const { half } = race.track.sampleAt(race.track.main, 340);
  expect(hunts(40, half + 1)).toBe(false);
  race.dispose();
});

test('in carnage bots pick the road that is faster, and in an easy race any of them', () => {
  const share = (bite: Bite): number => {
    const race = new Race(trackOf('runaway'), [], 3, 3, undefined, bite);
    const { net } = race.track;
    const at = Object.keys(net!.places).indexOf('bridge');
    const out = net!.ways.filter((w) => w.from === 'bridge');
    const quick = Quick.of(race.track);
    race.time = 60;
    let [best, all] = [0, 0];
    for (let i = 0; i < 30; i++) for (const r of race.racers) {
      race['bots'].pickBranches(r);
      best += +(quick.way(out[r.branchPick[at]].name) === 0);
      all++;
    }
    race.dispose();
    return best / all;
  };
  expect(share('carnage')).toBeGreaterThan(0.6);
  expect(share('easy')).toBeLessThan(0.55);
});
