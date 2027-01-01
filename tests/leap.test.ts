import { beforeAll, describe, expect, test, vi } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { carnival } from '../src/sim/maps/carnival';
import { runaway } from '../src/sim/maps/runaway';
import { scrapyard } from '../src/sim/maps/scrapyard';
import { stormcoast } from '../src/sim/maps/stormcoast';
import { REAL_GAMES } from '../src/sim/real';
import { initPhysics, Race } from '../src/sim/race';
import { v3 } from '../src/sim/vec';
import { holes, KINDS, leap } from './leap';

// Physics takes a while on a busy machine.
vi.setConfig({ testTimeout: 240_000, hookTimeout: 60_000 });
beforeAll(() => initPhysics());

const LEAPS = [['stormcoast', stormcoast], ['scrapyard', scrapyard], ['carnival', carnival], ['runaway', runaway]] as const;
const all = LEAPS.flatMap(([id, map]) => map.net!.ways.flatMap((w) => holes(w).map((_, i) => [id, w.name, i] as const)));

/** Nobody races on the scrapyard. The heist is played there, with the cars of before. */
const games = [...REAL_GAMES];
const carsOf = (id: string): void => void (id === 'scrapyard' ? REAL_GAMES.clear() : games.forEach((g) => REAL_GAMES.add(g)));

describe('the leaps', () => {
  test('are the six of the coast, the three of the scrapyard, the two of the fair and the six of the canyon with the train', () => {
    expect(all.filter(([id]) => id === 'stormcoast')).toHaveLength(6);
    expect(all.filter(([id]) => id === 'scrapyard')).toHaveLength(3);
    expect(all.filter(([id]) => id === 'carnival')).toHaveLength(2);
    expect(all.filter(([id]) => id === 'runaway').map(([, name]) => name)).toEqual(['main 2', 'main 8', 'main 8', 'flyover', 'mine', 'big drop']);
  });

  test.each(all)('of %s: whoever drives the %s flat out without a boost lands with room to spare, in every vehicle', (id, name, hole) => {
    carsOf(id);
    for (const kind of KINDS) {
      const { fast, spare, back } = leap(trackOf(id), name, kind, hole);
      expect(back, `${kind} at ${fast.toFixed()} m/s`).toBe(false);
      expect(spare, `${kind} at ${fast.toFixed()} m/s`).toBeGreaterThan(2);
    }
  });

  test.each(all.filter(([id]) => id === 'runaway' || id === 'stormcoast'))('of %s: whoever drives the %s flat out lands on the road also in the rain, in every vehicle', (id, name, hole) => {
    carsOf(id);
    for (const kind of KINDS) {
      const { fast, spare, back } = leap(trackOf(id), name, kind, hole, true);
      expect(back, `${kind} at ${fast.toFixed()} m/s`).toBe(false);
      expect(spare, `${kind} at ${fast.toFixed()} m/s`).toBeGreaterThan(1);
    }
  });

  test.each(['main 8', 'main 16'])('of the coast road over the coves (%s) leave four metres to spare, also for the heavy ones', (name) => {
    for (const kind of KINDS) expect(leap(trackOf('stormcoast'), name, kind).spare, kind).toBeGreaterThan(4);
  });

  test.each(all)('of %s: bots land on the road behind the %s', (id, name, hole) => {
    carsOf(id);
    const track = trackOf(id);
    const route = track.routes.find((r) => r.name === name)!;
    const { d: lip, length } = holes(track.net!.ways.find((w) => w.name === name)!)[hole];
    for (const kind of KINDS) {
      const race = new Race(track, [kind], 3, 1, 1);
      const [me] = race.racers;
      // They are in the middle of the planks, and as fast as after a slow bend.
      const p = route.samples.find((q) => q.d > lip - 60)!;
      race.time = 0.01;
      me.bot = true;
      me.vehicle.place(v3(p.x, p.y + 0.9, p.z), Math.atan2(p.tx, p.tz), 22);
      Object.assign(me, { route, s: p.s, progress: p.s - track.startS, far: -Infinity, farAt: race.time });
      let landed = false;
      while (race.time < 25 && !landed) {
        race.step();
        expect(race.events.filter((e) => e.type === 'reset'), kind).toEqual([]);
        race.events = [];
        const { pos, grounded } = me.vehicle;
        const at = track.routes.flatMap((r) => r.samples).reduce((a, q) => (q.solid && Math.hypot(q.x - pos.x, q.y - pos.y, q.z - pos.z) < Math.hypot(a.x - pos.x, a.y - pos.y, a.z - pos.z) ? q : a), route.samples[0]);
        const beyond = me.route !== route || at.d > lip + length;
        landed = !!grounded && beyond && Math.hypot(at.x - pos.x, at.z - pos.z) < at.half;
      }
      expect(landed, kind).toBe(true);
      race.dispose();
    }
  });
});
