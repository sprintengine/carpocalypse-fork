import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { readMine, readNews, writeMine, writeNews } from '../src/net/wire';
import { RACES } from '../src/music';
import { mapsFor, trackOf } from '../src/sim/maps';
import { beside, onCoast } from '../src/sim/maps/coastroute';
import { stormcoast } from '../src/sim/maps/stormcoast';
import { buildProps, shapeOf } from '../src/sim/props';
import { initPhysics, Race } from '../src/sim/race';
import { frontAt, HOLE, holeAt, onBeach, WAVE, waveAt, washed, type Beach } from '../src/sim/surf';
import { WATER_Y, type Route, type Sample, type Track } from '../src/sim/track';
import { v3 } from '../src/sim/vec';
import type { VehicleKind } from '../src/sim/vehicle';
import { mistakes } from './maps/check';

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
    expect(net.finish).toBe(7215);
    expect(net.ways).toHaveLength(47);
    expect(net.ways.filter((w) => w.gap)).toHaveLength(11);
    expect(stormcoast.skulls).toBe(3);
    expect(stormcoast.grip!(0, 0)).toBe(0.65);
    // The middle point of some roads, how long they are, and where their bridges begin and end.
    const drawn: [name: string, half: number, long: number, mid: [number, number, number], deck?: [number, number]][] = [
      ['main 1', 9, 330, [-686.5, 164.4, 141]], ['main 5', 9, 480, [424.1, 524.4, 102]], ['main 9', 9, 460, [1733.8, 250.9, 34.9]],
      ['main 12', 9, 590, [643.8, -29.7, 3.2]], ['main 16', 9, 480, [-479, -494.1, 6.7]], ['main 19', 9, 172, [-1659.3, -522.8, 3.2]],
      ['lamp road', 4.5, 380, [-376.4, 314.4, 134.9], [73, 311]], ['cape out', 4.5, 409, [1493.5, 545.3, 60.1], [74, 338]],
      ['dry road 1', 5, 600, [639.2, -3.5, 11.2], [80, 531]], ['wreck', 4.5, 491, [26.3, -3.4, 17.5], [77, 423]],
      ['dry road 2', 5, 602, [-972.1, -374.7, 11.2], [81, 532]], ['cave 1', 5, 392, [457.5, 465.3, 99.2]], ['pier', 5, 434, [98.9, -10.2, 13], [87, 339]],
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

  test('are as high as the ground under them', () => {
    for (const r of track.routes) for (const p of r.samples) {
      if (p.solid && !p.deck) expect(Math.abs(track.heightAt(p.x, p.z) - p.y), `${r.name} at ${p.d.toFixed()}`).toBeLessThan(1.4);
    }
  });

  test('that are bridges carry vehicles, also where they lie on a ship', () => {
    const race = new Race(track, [], 1, 1, 0);
    race.step();
    expect(track.decks.length).toBeGreaterThanOrEqual(10);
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
      expect(Math.hypot(q.x - p.x, q.z - p.z) - q.half, `${p.kind} at ${p.x.toFixed()}, ${p.z.toFixed()}, beside ${r.name}`).toBeGreaterThan(5);
    }
  });

  test('lets the caves through from one end to the other', () => {
    for (const [i, name] of ['cave 1', 'cave 2', 'cave 3'].entries()) for (const lane of [-3.4, 3.4]) {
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
  test('come every 22 seconds to both beaches, 9 seconds apart, and can be seen for 5 seconds before', () => {
    expect(beaches.map((b) => [b.from, b.to])).toEqual([[4430, 4790], [6430, 6790]]);
    beaches.forEach((b, i) => {
      expect(b.ahead).toBe(i * 9);
      const states = Array.from({ length: 220 }, (_, k) => waveAt(b, 200 + k * 0.1).state);
      expect(states.filter((s) => s === 1).length).toBeCloseTo(50, -1);
      expect(states.filter((s) => s === 2).length).toBeCloseTo(50, -1);
      // The sea draws back first. Then it stands on the whole road.
      expect(frontAt(b, -WAVE.warn / 2)).toBeGreaterThan(b.shore + 20);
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
        if (wet) expect(r.name).toBe(b.fork === 'causeway' ? 'main 12' : 'main 17');
        if (along > 1 && along < b.long - 1 && Math.abs(side) < 1) expect(wet || p.y > WATER_Y + 5, r.name).toBe(true);
      }
    }
  });

  test('do nothing to the dry road, and slow down whoever is on the low one', () => {
    for (const b of beaches) {
      const [low, dry] = [b.fork === 'causeway' ? 'main 12' : 'main 17', b.dry];
      const wave = (name: string, since: number): { hit: boolean; speed: number } => {
        const race = alone('jeep', name, 300, when(b, since), 0, 26);
        const me = race.racers[0];
        me.controls.throttle = 1;
        let hit = false;
        for (let i = 0; i < 90; i++) {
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
      const race = alone(kind, 'main 12', 300, when(b, 0.8), 3, 20);
      for (let i = 0; i < 60; i++) race.step();
      const { x, z } = race.racers[0].vehicle.pos;
      race.dispose();
      return 3 - onBeach(b, x, z)[1];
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
          put(race, r.id, 'main 11', 420, (r.id % 3) - 1, 26);
          r.vehicle.speed = 26;
          r.branchPick[at] = -1;
        }
        race.surf!.look();
        n += race.racers.filter((r) => out[r.branchPick[at]].name === b.dry).length;
        race.dispose();
      }
      return n / 120;
    };
    // They need about eight seconds to the beach, and fourteen more over it.
    expect(dry(when(b, -14))).toBeGreaterThan(0.55);
    expect(dry(when(b, WAVE.lasts + 0.5 - 8))).toBeLessThan(0.45);
  });

  test('and the blowholes are the same on two machines, also for a racer whom another one drives', () => {
    const [b] = beaches;
    const [here, there] = [0, 1].map(() => alone('jeep', 'main 12', 300, when(b, 0.8), 2, 22));
    there.racers[0].remote = true;
    for (let i = 0; i < 40; i++) for (const race of [here, there]) race.step();
    const [p, q] = [here, there].map((race) => race.racers[0].vehicle.pos);
    expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeLessThan(0.5);
    for (const race of [here, there]) expect(race.events.filter((e) => e.type === 'wave')).toHaveLength(1);
    for (const race of [here, there]) race.dispose();
  });
});

describe('the sea', () => {
  test('gives back whoever falls into it at once', () => {
    const race = alone('jeep', 'main 14', 100, 30);
    const me = race.racers[0];
    const b = onCoast(5250);
    const [x, z] = beside(5250, 60);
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

test('twenty bots reach the harbour, and the first of them takes three and a half to four and a half minutes', () => {
  const race = new Race(track, [], 5);
  while (race.time < 400 && race.racers.some((r) => r.finishedAt === null)) {
    race.step();
    race.events = [];
  }
  const times = race.racers.map((r) => r.finishedAt ?? Infinity);
  expect(Math.max(...times)).toBeLessThan(340);
  expect(Math.min(...times)).toBeGreaterThan(210);
  expect(Math.min(...times)).toBeLessThan(270);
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
