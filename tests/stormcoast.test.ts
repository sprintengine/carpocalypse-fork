import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { readMine, readNews, writeMine, writeNews } from '../src/net/wire';
import { RACES } from '../src/music';
import { mapsFor, trackOf } from '../src/sim/maps';
import { beside, onCoast } from '../src/sim/maps/coastroute';
import { stormcoast } from '../src/sim/maps/stormcoast';
import { buildProps, shapeOf } from '../src/sim/props';
import { initPhysics, Race } from '../src/sim/race';
import { frontAt, HOLE, holeAt, levelAt, LIP, onBeach, shapeAt, WAVE, waveAt, washed, type Beach } from '../src/sim/surf';
import { WATER_Y, type Route, type Sample, type Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';
import { warning } from '../src/seasign';
import { hold, KINDS, start } from './leap';
import { mistakes } from './maps/check';
import { TEXT } from '../src/text';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 240_000, hookTimeout: 60_000 });

let track: Track;
let beaches: Beach[];
beforeAll(async () => {
  await initPhysics();
  track = trackOf('stormcoast');
  beaches = stormcoast.shore!.beaches;
});
const net = stormcoast.net!;
/** The coast road where the waves come. */
const LOW = ['main 18', 'main 21'];
const route = (name: string): Route => track.routes.find((r) => r.name === name)!;
/** A moment at which the water has stood on this beach for so many seconds. */
const when = (b: Beach, since: number): number => 5 * WAVE.every - WAVE.lasts + since - b.ahead;
/** Puts a vehicle on a road, `d` metres along it. */
function put(race: Race, id: number, name: string, d: number, lane = 0, speed = 0): Sample {
  const r = race.racers[id];
  const ro = route(name);
  const p = ro.samples[Math.round(d / ro.step)];
  r.vehicle.place(v3(p.x - p.tz * lane, p.y + 0.9, p.z + p.tx * lane), Math.atan2(p.tx, p.tz), speed);
  r.route = ro;
  r.s = p.s;
  return p;
}
function alone(kind: VehicleKind, name: string, d: number, time: number, lane = 0, speed = 0): Race {
  const race = new Race(track, [kind], 3, 1, 1);
  race.time = time;
  race.racers[0].bot = false;
  put(race, 0, name, d, lane, speed);
  return race;
}

describe('the roads', () => {
  test('have no mistakes, and none has an arch, whose feet would stand in the coast road', () => {
    expect(mistakes(track)).toEqual([]);
    expect(net.ways.every((w) => w.mark === 'none')).toBe(true);
  });

  test('are the ones of the design', () => {
    expect(net.finish).toBe(4952.5);
    expect(net.ways).toHaveLength(42);
    expect(net.ways.filter((w) => w.gap)).toHaveLength(6);
    expect(stormcoast.skulls).toBe(3);
    expect(stormcoast.grip!(0, 0)).toBe(0.9);
    // The middle point of some roads, how long they are, and where their bridges begin and end.
    const drawn: [name: string, half: number, long: number, mid: [number, number, number], deck?: [number, number]][] = [
      ['main 1', 6.5, 375, [-513, 64.5, 141.6]], ['main 3', 6.5, 172, [-76, 121.8, 121.7]], ['main 8', 6.5, 225, [393.2, 193.1, 85]],
      ['main 14', 6.5, 347, [867.7, -56.4, 33.5]], ['main 18', 6.5, 265, [204.5, -249.4, 3.2]], ['main 23', 6.5, 155, [-852.5, -269.1, 3.2]],
      ['ledge 1', 3.6, 94, [-115, 120.6, 121.8]], ['needles 1', 3.8, 260, [-27, 210.8, 95]], ['cave 1', 5, 337, [345.6, 160.6, 83.8]],
      ['dry road 1', 4.5, 274, [203, -216.3, 11], [70, 225]], ['wreck', 4.5, 262, [-53.8, -246.1, 11], [62, 160]],
      ['dry road 2', 4.5, 266, [-495.9, -226.6, 11], [65, 165]], ['pier', 3.8, 272, [-53.4, -285.6, 7.7], [40, 232]],
    ];
    for (const [name, half, long, mid, deck] of drawn) {
      const w = net.ways.find((q) => q.name === name)!;
      expect(w.half, name).toBe(half);
      w.points[w.points.length >> 1].forEach((v, i) => expect(v, name).toBeCloseTo(mid[i], 0));
      let far = 0;
      for (let i = 1; i < w.points.length; i++) far += Math.hypot(w.points[i][0] - w.points[i - 1][0], w.points[i][1] - w.points[i - 1][1]);
      expect(Math.abs(far - long), name).toBeLessThan(1);
      if (deck) deck.forEach((d, i) => expect(Math.abs(w.deck![i] - d), name).toBeLessThan(1));
      else expect(w.deck).toBeUndefined();
    }
  });

  test('wind, with hairpins, and are straight for long only before the big jumps', () => {
    /** How far a road turns on its way over the next `reach` metres, in degrees. */
    const turns = (r: Route, reach: number): number[] => r.samples.map((p, i) => {
      const n = Math.round(reach / r.step);
      let sum = 0;
      for (let k = i; k < Math.min(r.samples.length - 1, i + n); k++) { const [a, b] = [r.samples[k], r.samples[k + 1]]; sum += Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz); }
      return (Math.abs(sum) * 180) / Math.PI;
    });
    const coast = track.routes.filter((r) => r.name.startsWith('main'));
    // A road is drawn again and again through one hairpin, so every road counts once.
    expect(track.routes.filter((r) => Math.max(...turns(r, 100)) > 150).length).toBeGreaterThanOrEqual(8);
    const all = track.routes.flatMap((r) => r.samples.slice(1).map((p, i) => Math.acos(Math.min(1, p.tx * r.samples[i].tx + p.tz * r.samples[i].tz))));
    const long = track.routes.reduce((sum, r) => sum + r.samples.at(-1)!.d, 0);
    expect((all.reduce((a, b) => a + b, 0) * 180) / Math.PI / (long / 100)).toBeGreaterThan(65);
    for (const r of coast) {
      if (r.samples.some((p) => !p.solid) || r.name === 'main 23') continue;
      let [from, longest] = [0, 0];
      const near = turns(r, 20);
      r.samples.forEach((p, i) => { if (near[i] > 3) from = p.d; longest = Math.max(longest, p.d - from); });
      expect(longest, r.name).toBeLessThan(170);
    }
  });

  test('have another way beside every narrow one, and the two soon meet again', () => {
    for (const w of net.ways.filter((q) => !q.name.startsWith('main') && !q.start)) {
      const [a, b] = [net.places[w.from], net.places[w.to]];
      const beside = net.ways.filter((q) => q.name.startsWith('main') && net.places[q.from] >= a && net.places[q.to] <= b);
      expect(beside.reduce((sum, q) => sum + net.places[q.to] - net.places[q.from], 0), w.name).toBe(b - a);
      expect(beside.every((q) => q.half > 6), w.name).toBe(true);
      expect(b - a, w.name).toBeLessThan(370);
    }
  });

  test('are as high as the ground under them', () => {
    for (const r of track.routes) for (const p of r.samples) {
      if (p.solid && !p.deck) expect(Math.abs(track.heightAt(p.x, p.z) - p.y), `${r.name} at ${p.d.toFixed()}`).toBeLessThan(1.4);
    }
  });

  test('that are bridges carry vehicles, also where they lie on a ship', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    expect(track.decks.length).toBeGreaterThanOrEqual(5);
    for (const d of track.decks) for (const p of d.samples.slice(1, -1)) {
      const hit = race.world.castRay(new RAPIER.Ray(v3(p.x, p.y + 3, p.z), v3(0, -1, 0)), 9, true);
      expect(Math.abs(hit!.timeOfImpact - 3), `at ${p.x.toFixed()}, ${p.z.toFixed()}`).toBeLessThan(0.2);
      expect(track.deckAt(p.x, p.y + 1, p.z)).not.toBeNull();
    }
    race.dispose();
  });

  test('can be picked for a race, and have music', () => {
    expect(mapsFor('race')).toContain('stormcoast');
    expect(RACES.stormcoast.length).toBeGreaterThan(1);
  });
});

describe('the scenery', () => {
  test('is in the way of no boulder, and neither is a bridge', () => {
    // Nothing but the roads and what is solid is in this world.
    const world = new RAPIER.World(v3());
    for (const h of stormcoast.solids!) world.createCollider(RAPIER.ColliderDesc.convexHull(h)!);
    world.step();
    const places = new Set<number>();
    // These seeds pick the three places.
    for (const seed of [1, 4, 8]) {
      const race = new Race(track, [], seed);
      const { plan } = race.calamity!;
      if (plan.kind !== 'boulder') throw new Error('no boulder');
      places.add(Math.round(plan.meets(track.main).s));
      for (let t = 0; t < plan.breaks; t += 0.05) {
        const { a, r } = plan.at(t)!;
        const { point, isInside } = world.projectPoint(new RAPIER.Vector3(a.x, a.y, a.z), true)!;
        expect(isInside ? 0 : Math.hypot(point.x - a.x, point.y - a.y, point.z - a.z) - r, `a hull, seed ${seed}`).toBeGreaterThan(4);
        for (const d of track.decks) for (const p of d.samples) expect(Math.hypot(p.x - a.x, p.z - a.z) - p.half - r, `a bridge, seed ${seed}`).toBeGreaterThan(4);
      }
      race.dispose();
    }
    expect(places.size).toBe(3);
    world.free();
  });

  test('stands on no road, and nothing hangs low over one', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    // Whatever a ray meets first has to be the road, or the ground or the planks of another road that climbs away from it.
    for (const r of track.routes) for (const p of r.samples) {
      if (!p.solid) continue;
      for (const lane of [-0.95, -0.65, -0.35, 0, 0.35, 0.65, 0.95]) {
        const [x, z] = [p.x - p.tz * p.half * lane, p.z + p.tx * p.half * lane];
        const down = race.world.castRay(new RAPIER.Ray(v3(x, p.y + 5, z), v3(0, -1, 0)), 9, true);
        const top = p.y + 5 - (down?.timeOfImpact ?? 9);
        const under = Math.max(p.y, p.deck ? p.y : track.heightAt(x, z), track.deckAt(x, top + 0.1, z) ?? p.y);
        expect(top - under, `above ${r.name} at ${p.d.toFixed()}`).toBeLessThan(0.5);
      }
    }
    race.dispose();
  });

  test('that is solid leaves room beside the roads', () => {
    const solid = buildProps(track).filter((p) => !['no', 'breaks'].includes(shapeOf(track, p.kind).solid));
    expect(solid.length).toBeGreaterThan(50);
    for (const p of solid) for (const r of track.routes) for (const q of r.samples) {
      if (!q.solid || Math.abs(q.x - p.x) > 20) continue;
      expect(Math.hypot(q.x - p.x, q.z - p.z) - q.half, `${p.kind} at ${p.x.toFixed()}, ${p.z.toFixed()}, beside ${r.name}`).toBeGreaterThan(['ledge', 'hut'].includes(p.kind) ? 7 : 5);
    }
  });

  test('shows the edge wherever the land falls away beside a road', () => {
    const stones = buildProps(track).filter((p) => ['stone', 'marker', 'lamp', 'arrows', 'leap'].includes(p.kind));
    let [drops, bare] = [0, 0];
    for (const r of track.routes) for (const p of r.samples) for (const side of [-1, 1]) {
      const at = (o: number): [number, number] => [p.x - p.tz * side * (p.half + o), p.z + p.tx * side * (p.half + o)];
      if (!p.solid || p.deck || p.d < 30 || p.d > r.samples.at(-1)!.d - 30 || track.edgeAt(...at(3)) < 2.5 || track.heightAt(...at(7)) > p.y - 5) continue;
      drops++;
      const [x, z] = at(1);
      if (!stones.some((s) => Math.hypot(s.x - x, s.z - z) < 6.5)) bare++;
    }
    expect(drops).toBeGreaterThan(500);
    expect(bare / drops).toBeLessThan(0.03);
    // Boards with arrows stand at every hairpin, and others before both of the big jumps.
    expect(stones.filter((s) => s.kind === 'arrows').length).toBeGreaterThan(30);
    for (const name of ['main 8', 'main 16']) expect(stones.filter((s) => s.kind === 'leap' && route(name).samples.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 12)).length, name).toBeGreaterThanOrEqual(5);
  });

  test('lets the caves through from one end to the other', () => {
    for (const [i, name] of ['cave 1', 'cave 2'].entries()) for (const lane of [-3.4, 3.4]) {
      const race = alone(i % 2 ? 'tanker' : 'truck', name, 60, 1, lane, 24);
      const me = race.racers[0];
      me.bot = true;
      let least = Infinity;
      while (race.time < 25 && me.route.name === name) {
        race.step();
        least = Math.min(least, race.time > 2 ? me.vehicle.speed : Infinity);
        expect(race.events.filter((e) => e.type === 'reset')).toEqual([]);
        race.events = [];
      }
      expect(me.route.name, name).not.toBe(name);
      expect(least, name).toBeGreaterThan(8);
      race.dispose();
    }
  });
});

describe('the waves', () => {
  test('come every 32 seconds to both beaches, 16 seconds apart, and can be seen for 5 seconds before', () => {
    expect(beaches.map((b) => [b.from, b.to])).toEqual([[3635, 3797.5], [4480, 4632.5]]);
    beaches.forEach((b, i) => {
      expect(b.ahead).toBe(i * 16);
      const states = Array.from({ length: WAVE.every * 10 }, (_, k) => waveAt(b, 200 + k * 0.1).state);
      expect(states.filter((s) => s === 1).length).toBeCloseTo(50, -1);
      expect(states.filter((s) => s === 2).length).toBeCloseTo(50, -1);
      // The sea draws back first. Then it stands on the whole road.
      expect(frontAt(b, -WAVE.warn / 2)).toBeGreaterThan(b.shore + 15);
      expect(frontAt(b, 1)).toBeLessThan(-b.half);
      // Before the race and right after the start nothing is on the road.
      expect(waveAt(b, 0).state).toBe(0);
    });
  });

  test('wash over the low road there, and over no other road', () => {
    for (const b of beaches) {
      const time = when(b, 2);
      for (const r of track.routes) for (const p of r.samples) if (p.solid) {
        const wet = washed(b, time, p.x, p.y + 0.6, p.z);
        const [along, side] = onBeach(b, p.x, p.z);
        if (wet) expect(r.name).toBe(b.fork === 'causeway' ? LOW[0] : LOW[1]);
        if (along > 1 && along < b.long - 1 && Math.abs(side) < 1) expect(wet || p.y > WATER_Y + 5, r.name).toBe(true);
      }
    }
  });

  test('do nothing to the dry road, and slow down whoever is on the low one', () => {
    for (const b of beaches) {
      const [low, dry] = [b.fork === 'causeway' ? LOW[0] : LOW[1], b.dry];
      const wave = (name: string, since: number): { hit: boolean; speed: number } => {
        const race = alone('jeep', name, 125, when(b, since), 0, 26);
        const me = race.racers[0];
        let hit = false;
        for (let i = 0; i < 90; i++) {
          hold(me, route(name), () => true);
          race.step();
          hit ||= race.events.some((e) => e.type === 'wave');
          race.events = [];
        }
        const { speed } = me.vehicle;
        race.dispose();
        return { hit, speed };
      };
      expect(wave(low, 0.8)).toMatchObject({ hit: true });
      expect(wave(low, 0.8).speed).toBeLessThan(18);
      expect(wave(low, -4.5).hit).toBe(false);
      expect(wave(low, -4.5).speed).toBeGreaterThan(20);
      expect(wave(dry, 0.8).hit).toBe(false);
      expect(wave(dry, 0.8).speed).toBeGreaterThan(20);
    }
  });

  test('push a bike harder than a tanker, and always towards the land', () => {
    const [b] = beaches;
    const pushed = (kind: VehicleKind): number => {
      const race = alone(kind, LOW[0], 125, when(b, 0.8));
      const [me] = race.racers;
      // The road bends, so they start straight along the beach.
      me.vehicle.place({ ...me.vehicle.pos }, Math.atan2(b.tx, b.tz), 20);
      const side = (): number => onBeach(b, me.vehicle.pos.x, me.vehicle.pos.z)[1];
      const from = side();
      for (let i = 0; i < 60; i++) race.step();
      const far = from - side();
      race.dispose();
      return far;
    };
    expect(pushed('tanker')).toBeGreaterThan(0.1);
    expect(pushed('bike')).toBeGreaterThan(pushed('tanker') * 1.5);
  });

  test('make most bots choose the dry road, but only when one would catch them', () => {
    const [b] = beaches;
    const dry = (time: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const race = new Race(track, [], seed);
        race.time = time;
        const at = Object.keys(net.places).indexOf(b.fork);
        const out = net.ways.filter((w) => w.from === b.fork);
        for (const r of race.racers) {
          put(race, r.id, 'main 17', 130, (r.id % 3) - 1, 26);
          r.vehicle.speed = 26;
          r.branchPick[at] = -1;
        }
        race.surf!.look();
        n += race.racers.filter((r) => out[r.branchPick[at]].name === b.dry).length;
        race.dispose();
      }
      return n / 120;
    };
    // They need about four seconds to the beach, and eight more over it.
    expect(dry(when(b, -8))).toBeGreaterThan(0.55);
    expect(dry(when(b, WAVE.lasts + 0.5 - 4))).toBeLessThan(0.45);
  });

  test('catch a bit less than half of the people who stay on the low road, and seldom twice', () => {
    const all: { kind: VehicleKind; pace: number; wet: number }[] = [];
    for (const kind of KINDS) {
      // They drive over the dry road once. Then it is easy to say what a wave would have done at any other time.
      const drives = beaches.map((b) => {
        const race = new Race(track, [kind], 3, 1, 1);
        const low = route(b.fork === 'causeway' ? LOW[0] : LOW[1]);
        const me = start(race, low, 0, 26);
        const line: { t: number; x: number; y: number; z: number }[] = [];
        while (race.time < 60 && hold(me, low, () => false) < low.samples.at(-1)!.d - 20) {
          race.surf!.step = () => {};
          race.step();
          line.push({ t: race.time, ...me.vehicle.pos });
        }
        race.dispose();
        return line;
      });
      // From one fork to the other careful people average about 22 m/s, most bots 26 and the quick ones 30.
      for (const pace of [22, 26, 30]) {
        const way = (net.places[beaches[1].fork] - net.places[beaches[0].fork]) / pace;
        all.push(...Array.from({ length: 256 }, (_, i) => {
          const wet = beaches.map((b, k) => drives[k].some(({ t, x, y, z }) => washed(b, 5 * WAVE.every + (i / 256) * WAVE.every + k * way + t, x, y, z)));
          return { kind, pace, wet: Number(wet[0]) + 2 * Number(wet[1]) };
        }));
      }
    }
    for (const kind of KINDS) for (const pace of [22, 26, 30]) for (const bit of [1, 2]) {
      const share = all.filter((v) => v.kind === kind && v.pace === pace && v.wet & bit).length / 256;
      expect(share, `${kind} at ${pace}`).toBeGreaterThan(0.33);
      expect(share, `${kind} at ${pace}`).toBeLessThan(0.5);
    }
    // The two beaches are out of step: whoever keeps going gets wet at one of them or at none.
    for (const pace of [22, 26, 30]) {
      const share = (wet: number): number => all.filter((v) => v.pace === pace && v.wet === wet).length / all.filter((v) => v.pace === pace).length;
      expect(share(3), `at ${pace}`).toBeLessThan(0.05);
      expect(share(0), `at ${pace}`).toBeGreaterThan(0.15);
    }
  });

  test('push only where the drawn water stands on the road, up to the last moment', () => {
    for (const b of beaches) for (let since = -WAVE.warn - 1; since < WAVE.lasts + 1; since += 1 / 30) for (let side = -b.half; side <= b.half; side += 0.5) {
      const along = b.long / 2;
      const [x, z] = [b.x + b.tx * along - b.tz * side, b.z + b.tz * along + b.tx * side];
      const time = when(b, since);
      const road = 3.2 - WATER_Y;
      const drawn = levelAt(b, waveAt(b, time).since, side) - road;
      if (washed(b, time, x, 3.8, z)) expect(drawn, `${since.toFixed(2)} s at ${side} m`).toBeGreaterThan(0.1);
      // The other way round there may be only a thin film of water, or the thin edge of the front.
      else if (side > frontAt(b, since) + LIP) expect(drawn, `${since.toFixed(2)} s at ${side} m`).toBeLessThan(0.35);
    }
    expect(shapeAt(-WAVE.warn - 1)).toEqual({ crest: 0, level: 0 });
    expect(shapeAt(WAVE.lasts)).toEqual({ crest: 0, level: 0 });
  });

  test('and the blowholes are the same on two machines, also for a racer whom another one drives', () => {
    const [b] = beaches;
    const [here, there] = [0, 1].map(() => alone('jeep', LOW[0], 125, when(b, 0.8), 2, 22));
    there.racers[0].remote = true;
    for (let i = 0; i < 40; i++) for (const race of [here, there]) race.step();
    const [p, q] = [here, there].map((race) => race.racers[0].vehicle.pos);
    expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.5);
    for (const race of [here, there]) expect(race.events.filter((e) => e.type === 'wave')).toHaveLength(1);
    for (const race of [here, there]) race.dispose();
  });
});

describe('the sign', () => {
  /** What somebody hears while they drive towards a beach at this pace. A wave comes when they have been on the way for `at` seconds. */
  const hears = (b: Beach, pace: number, at: number, from = 230): { said: string[]; left: number[]; wet: boolean; close: boolean } => {
    const race = new Race(track, ['jeep'], 3, 1, 1);
    const me = race.racers[0];
    me.vehicle.speed = pace;
    const [said, left]: [string[], number[]] = [[], []];
    let [wet, close] = [false, false];
    const begins = when(b, 0) - at;
    for (let t = 0; t < 60; t += 0.1) {
      me.s = net.places[b.fork] - from + pace * t;
      me.route = track.main;
      race.time = begins + t;
      const say = warning(race, 0);
      if (say?.fork === b.fork && !said.includes(say.words)) {
        said.push(say.words);
        left.push((net.places[b.fork] - me.s) / pace);
      }
      if (me.s < b.from || me.s > b.to) continue;
      wet ||= waveAt(b, race.time).state === 2;
      close ||= [-0.4, 0.4].some((d) => waveAt(b, race.time + d).state === 2);
    }
    race.dispose();
    return { said, left, wet, close };
  };

  test('tells people to leave only when a wave would catch them, and early enough to choose', () => {
    let [caught, spared] = [0, 0];
    for (const b of beaches) for (const pace of [20, 28, 36]) for (let at = 0; at < WAVE.every; at += 1) {
      const { said, left, wet, close } = hears(b, pace, at);
      // Whoever misses the water by a hair may be warned or not.
      if (close && !wet) continue;
      const why = `${pace} m/s, water after ${at} s`;
      if (wet) {
        caught++;
        expect(said[0], why).toBe(TEXT.signs.coast.fork);
        // Four seconds are plenty to read four words and to steer.
        expect(left[0], why).toBeGreaterThan(4);
      } else {
        spared++;
        expect(said, why).toEqual([]);
      }
    }
    expect(Math.min(caught, spared)).toBeGreaterThan(40);
  });

  test('has other words for those who are past the fork, and none for those on the dry road', () => {
    const [b] = beaches;
    // They come out of nowhere behind the fork, so nobody could tell them before.
    const { said } = hears(b, 28, 4, -60);
    expect(said).toEqual([TEXT.signs.coast.road]);
    const race = new Race(track, ['jeep'], 3, 1, 1);
    const [me] = race.racers;
    me.vehicle.speed = 28;
    me.s = b.from - 5;
    race.time = when(b, -3);
    me.route = route(LOW[0]);
    expect(warning(race, 0)?.words).toBe(TEXT.signs.coast.road);
    me.route = route(b.dry);
    expect(warning(race, 0)).toBeNull();
    race.dispose();
  });
});

describe('the sea', () => {
  test('gives back whoever falls into it at once', () => {
    const race = alone('jeep', LOW[1], 100, 30);
    const me = race.racers[0];
    const b = onCoast(4600);
    const [x, z] = beside(4600, 60);
    expect(track.heightAt(x, z)).toBeLessThan(WATER_Y - 1);
    me.vehicle.place(v3(x, WATER_Y + 0.5, z), Math.atan2(b.tx, b.tz), 0);
    let back = Infinity;
    for (let i = 0; i < 120 && back === Infinity; i++) {
      race.step();
      if (race.events.some((e) => e.type === 'reset')) back = i / 60;
      race.events = [];
    }
    expect(back).toBeLessThan(1.5);
    race.dispose();
  });

  test('puts a wreck back once, also onto a pier with deep water below it', () => {
    const pier = track.routes.find((r) => r.name === 'pier')!;
    for (const side of [-1, 1]) for (const d of [65, 105]) {
      const p = pier.samples.find((q) => q.d >= d)!;
      const race = new Race(track, ['jeep'], 3, 9, 1);
      race.time = 30;
      const me = start(race, pier, d, 0);
      me.bot = false;
      me.vehicle.place(v3(p.x - p.tz * side * (p.half + 7), p.y + 1, p.z + p.tx * side * (p.half + 7)), 0, 0);
      let back = 0;
      for (let i = 0; i < 480; i++) {
        if (i === 40) race.throwRider(me);
        race.step();
        const now = race.events.filter((e) => e.type === 'reset').length;
        expect(now, `${d} ${side}`).toBeLessThan(2);
        back += now;
        race.events = [];
      }
      expect(back, `${d} ${side}`).toBeGreaterThan(0);
      race.dispose();
    }
  });

  test('throws up whoever stands on a blowhole, but only while it blows', () => {
    const { holes } = stormcoast.shore!;
    expect(holes).toHaveLength(4);
    for (const h of holes) {
      const name = track.routes.find((r) => ['blowholes', 'last holes'].includes(r.name) && r.samples.some((p) => Math.hypot(p.x - h.x, p.z - h.z) < 2))!.name;
      const { d } = route(name).samples.reduce((a, p) => (Math.hypot(p.x - h.x, p.z - h.z) < Math.hypot(a.x - h.x, a.z - h.z) ? p : a));
      let time = 40;
      while (holeAt(h, time).state !== 1) time += 0.05;
      // It blows up to 1.5 seconds later, so one second after that they are in the air.
      const race = alone('jeep', name, d, time);
      const start = race.racers[0].vehicle.pos.y;
      let high = 0;
      let early = 0;
      for (let i = 0; i < 60 * 2.6; i++) {
        race.step();
        const up = race.racers[0].vehicle.pos.y - start;
        if (holeAt(h, race.time).state === 1) early = Math.max(early, up);
        high = Math.max(high, up);
      }
      expect(early).toBeLessThan(1);
      expect(high).toBeGreaterThan(3);
      expect(HOLE.every).toBe(7);
      race.dispose();
    }
  });
});

test('nobody is stranded who falls off a road: they are on one again soon, by themselves or put back', () => {
  let [falls, seconds, slow] = [0, 0, 0];
  // Nobody is put back behind the finish.
  for (const r of track.routes.filter((q) => q.name !== 'main 23')) for (let i = 16; i < r.samples.length - 8; i += 42) for (const side of [-1, 1]) {
    const p = r.samples[i];
    if (!p.solid) continue;
    const race = new Race(track, ['jeep'], 3, 1, 1);
    race.time = 30;
    const me = start(race, r, p.d, 0);
    const o = side * (p.half + 4);
    const [x, z] = [p.x - p.tz * o, p.z + p.tx * o];
    me.vehicle.place(v3(x, Math.max(p.y + 1, track.heightAt(x, z) + 1.2), z), Math.atan2(-p.tz * side + p.tx * 0.6, p.tx * side + p.tz * 0.6), 12);
    const from = race.time;
    // For a second they only roll on. Then they steer for the road, as well as they can.
    for (let back = false; !back && race.time < from + 20;) {
      const { pos, fwd } = me.vehicle;
      const to = track.sampleAt(me.route, me.s + 12);
      const [tx, tz] = [to.x - pos.x, to.z - pos.z];
      const steer = race.time < from + 1 ? 0 : Math.max(-1, Math.min(1, Math.atan2(tz * fwd.x - tx * fwd.z, tx * fwd.x + tz * fwd.z) * 2));
      Object.assign(me.controls, { throttle: 0.8, steer });
      race.step();
      back = race.events.some((e) => e.type === 'reset') || (race.time > from + 1 && me.offTrack < 0 && me.vehicle.grounded > 2 && me.vehicle.up.y > 0.7);
      race.events = [];
    }
    expect(race.time - from, `${r.name}, ${p.d.toFixed()} m along, side ${side}`).toBeLessThan(20);
    [falls, seconds, slow] = [falls + 1, seconds + race.time - from, slow + (race.time - from > 7 ? 1 : 0)];
    race.dispose();
  }
  expect(falls).toBeGreaterThan(150);
  expect(seconds / falls).toBeLessThan(4);
  expect(slow / falls).toBeLessThan(0.05);
});

test('nobody gains by dropping from one leg of the stairs to the next, and the narrow hairpins are no such thing', () => {
  const cut = (from: number, to: number, kind: VehicleKind): void => {
    const race = alone(kind, 'main 1', 20, 60);
    const [r] = race.racers;
    const [a, b] = [onCoast(from), onCoast(to)];
    const [tx, tz] = [b.x - a.x, b.z - a.z].map((q) => q / Math.hypot(b.x - a.x, b.z - a.z));
    r.vehicle.place(v3(a.x, track.heightAt(a.x, a.z) + 0.9, a.z), Math.atan2(tx, tz), 22);
    const at = track.locateOn(a.x, track.heightAt(a.x, a.z), a.z, from, route('main 1'), undefined, 1e6);
    Object.assign(r, { route: at.route, s: at.p.s, progress: at.p.s - track.startS });
    const begins = r.progress;
    let back = false;
    for (let i = 0; i < 60 * 9 && !back; i++) {
      const { pos, fwd } = r.vehicle;
      const [x, z] = [b.x - pos.x, b.z - pos.z];
      r.controls.throttle = 1;
      r.controls.steer = Math.max(-1, Math.min(1, (fwd.x * z - fwd.z * x) / Math.hypot(x, z) * 3));
      race.step();
      back = race.events.some((e) => e.type === 'reset');
    }
    expect(back, `${kind} from ${from} to ${to}`).toBe(true);
    expect(r.progress - begins, `${kind} from ${from} to ${to}`).toBeLessThan(45);
    race.dispose();
  };
  for (const kind of ['bike', 'jeep'] as const) for (const [from, to] of [[670, 850], [685, 850], [2020, 2184], [2045, 2184]]) cut(from, to, kind);
  // Bots take the narrow ones and the wide ones, and are put back for neither.
  const race = new Race(track, [], 4);
  const skips = vi.spyOn(race as unknown as { skips: (r: unknown, ds: number) => boolean }, 'skips');
  while (race.time < 90) race.step();
  expect(race.racers.filter((r) => r.progress > 1000).length).toBeGreaterThan(10);
  expect(skips.mock.results.filter((q) => q.value).length).toBeLessThan(8);
  race.dispose();
});

test('whoever falls short of a leap comes back far enough before it to get over it', () => {
  for (const { name, gap } of net.ways.filter((w) => w.gap)) for (const past of [-4, 2, 8]) {
    const race = alone('buggy', name, gap!.d + past, 30);
    const { p } = race['spotFor'](race.racers[0]);
    // Whoever was most of the way over may also go on behind it.
    if (past < 3) expect(p.d, name).toBeLessThan(gap!.d - 50);
    else expect(p.d < gap!.d - 50 || p.d > gap!.d + gap!.length, name).toBe(true);
    race.dispose();
  }
});

test('twenty bots reach the harbour, and the first of them takes two minutes and forty seconds to three minutes and twenty seconds', () => {
  const race = new Race(track, [], 5);
  while (race.time < 400 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    race.events = [];
  }
  const times = race.racers.map((r) => r.finishedAt ?? Infinity);
  expect(Math.max(...times)).toBeLessThan(260);
  expect(Math.min(...times)).toBeGreaterThan(160);
  // From one seed to another it is between 165 and 194 seconds.
  expect(Math.min(...times)).toBeLessThan(200);
  // Behind the finish everybody stops on the road and stays out of the shed.
  for (let i = 0; i < 60 * 12; i++) race.step();
  for (const r of race.racers) expect(r.vehicle.speed, `racer ${r.id}`).toBeLessThan(4);
  race.dispose();
});

test('places at both ends of the coast survive the trip between computers', () => {
  const race = new Race(track, ['jeep'], 1, 1, 2);
  for (const [x, y, z] of [[-1809.25, 142.5, -603.75], [1809.5, 3.25, 603.5], [0, 0, 0]]) {
    race.racers[0].vehicle.body.setTranslation(v3(x, y, z), true);
    const mine = readMine(writeMine(race.racers[0], 0, 1, 1))!.me.pos;
    const news = readNews(writeNews(race).buffer as ArrayBuffer).racers[0].moving.pos;
    for (const p of [mine, news]) expect(Math.hypot(p.x - x, p.y - y, p.z - z)).toBeLessThan(0.05);
  }
  race.dispose();
});

test('maps without a shore have no sea that does anything', () => {
  const race = new Race(trackOf('snowpark'), [], 1);
  expect(race.surf).toBeNull();
  race.dispose();
});
