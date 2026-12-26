import { beforeAll, describe, expect, it } from 'vitest';
import { Garage, keptFrom } from '../src/garage';
import { gearFrom } from '../src/sim/gear';
import { trackOf, type MapId } from '../src/sim/maps';
import { FIELDS, REACH } from '../src/sim/maps/yard';
import { initPhysics, Race } from '../src/sim/race';
import { v3 } from '../src/sim/vec';
import { CHAINS, chained, KINDS, SPECS, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);

/** Drives on one of the grounds of the yard, or on the dirt of its jumps, and says how fast it is and how far it turned. */
function drive(kind: VehicleKind, ground: string | null, chains: boolean, steer: number, seconds: number, fast: number): { speed: number; turned: number; up: number } {
  const race = new Race(trackOf('yard'), [kind], 5, undefined, undefined, undefined, 'test');
  const [r] = race.racers;
  race.fit([chains ? { tyres: 'chained' } : {}]);
  r.vehicle.pro = kind !== 'bike';
  const f = FIELDS.find((q) => q.ground === (ground ?? 'mud'))!;
  // The dirt is beside the field.
  const [x, z] = [f.from - REACH + 6, ground ? f.z : f.z + 26];
  r.vehicle.place(v3(x, race.track.heightAt(x, z) + 1.1, z), Math.PI / 2, fast);
  let [turned, up, was] = [0, 1, Math.PI / 2];
  for (let i = 0; i < seconds * 60; i++) {
    Object.assign(r.controls, { throttle: 1, steer });
    race.step();
    const { x: a, z: b } = r.vehicle.body.linvel();
    const way = Math.atan2(a, b);
    turned += Math.atan2(Math.sin(way - was), Math.cos(way - was));
    was = way;
    up = Math.min(up, r.vehicle.up.y);
  }
  const { x: a, z: b } = r.vehicle.body.linvel();
  race.dispose();
  return { speed: Math.hypot(a, b), turned: Math.abs(turned), up };
}

describe('chains on the tyres', () => {
  it('help everywhere, and the more the ground lacks', () => {
    const more = (grip: number): number => chained(grip) / grip;
    expect(more(1)).toBeCloseTo(1 + CHAINS.more);
    expect(more(0.76)).toBeGreaterThan(more(1));
    expect(more(0.34)).toBeGreaterThan(more(0.76));
    // Slippery ground is still worse than dirt.
    expect(chained(0.34)).toBeLessThan(chained(0.76));
    expect(chained(0.76)).toBeLessThan(chained(1));
  });

  it.each(KINDS)('bring a %s round a bend in mud more tightly, and it stays on its wheels', (kind) => {
    const [bare, on] = [false, true].map((c) => drive(kind, 'mud', c, -1, 1.2, 18));
    expect(on.turned).toBeGreaterThan(bare.turned * 1.08);
    expect(on.up).toBeGreaterThan(0.85);
  });

  it.each(KINDS)('cost a %s its top speed', (kind) => {
    const top = (chains: boolean): number => {
      const race = new Race(trackOf('canyon'), [kind], 5, 1, 1);
      const { vehicle, controls } = race.racers[0];
      race.fit([chains ? { tyres: 'chained' } : {}]);
      vehicle.pro = kind !== 'bike';
      // Straight down the first road, from a speed that it cannot hold.
      const p = race.track.sampleAt(race.track.main, race.track.startS);
      vehicle.place(v3(p.x, p.y + 1.1, p.z), Math.atan2(p.tx, p.tz), vehicle.spec.vmax * 0.8);
      race.time = 1;
      for (let i = 0; i < 90; i++) {
        controls.throttle = 1;
        race.step();
      }
      const { speed } = vehicle;
      race.dispose();
      return speed;
    };
    const [bare, on] = [top(false), top(true)];
    expect(on).toBeLessThan(bare - 1);
    expect(on).toBeLessThan(SPECS[kind].vmax * (CHAINS.top + 0.02));
  });

  // A strip still throws everybody as far, so that nobody with chains falls into a gap.
  it.each((['canyon', 'jungle', 'cauldron'] as MapId[]).flatMap((map) => KINDS.map((kind) => [kind, map] as const)))('let a %s get round %s, jumps and all', (kind, map) => {
    const lap = (chains: boolean): { done: number | null; reset: number } => {
      // The driver of a bot, in a vehicle that drives as those of people do.
      const race = new Race(trackOf(map), [kind], 5, 1, 1);
      const [r] = race.racers;
      race.fit([chains ? { tyres: 'chained' } : {}]);
      const { bots } = race as unknown as { bots: { drive: (q: typeof r) => void } };
      let reset = 0;
      for (let i = 0; i < 200 * 60 && r.finishedAt === null; i++) {
        if (race.time > 0) bots.drive(r);
        race.events = [];
        race.step();
        reset += race.events.filter((e) => e.type === 'reset' || e.type === 'thrown').length;
      }
      const done = r.finishedAt;
      race.dispose();
      return { done, reset };
    };
    const [bare, on] = [lap(false), lap(true)];
    expect(on.done).not.toBeNull();
    expect(on.reset).toBeLessThanOrEqual(bare.reset + 1);
  }, 60_000);

  it('are free, stay on, come off again, and reach the others', () => {
    const kept = new Map<string, string>();
    const g = new Garage({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) });
    const told: unknown[] = [];
    g.onWear = (gear) => told.push(gear);
    g.chain();
    expect(g.shown).toEqual({ tyres: 'chained' });
    expect(keptFrom(kept.get('garage')!).worn).toEqual({ tyres: 'chained' });
    expect(g.kept.points).toBe(0);
    g.chain();
    expect(told).toEqual([{ tyres: 'chained' }, {}]);
    expect(gearFrom({ tyres: 'chained', sides: 'chains' })).toEqual({ tyres: 'chained', sides: 'chains' });
    expect(gearFrom({ tyres: 'chains' })).toEqual({});
  });
});
