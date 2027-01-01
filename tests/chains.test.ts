import { beforeAll, describe, expect, it } from 'vitest';
import { Garage, keptFrom } from '../src/garage';
import { gearFrom } from '../src/sim/gear';
import { trackOf, type MapId } from '../src/sim/maps';
import { FIELDS, REACH } from '../src/sim/maps/yard';
import { initPhysics, Race } from '../src/sim/race';
import { raced } from '../src/sim/real';
import { RIDE } from '../src/sim/ride';
import { v3 } from '../src/sim/vec';
import { alwaysChained, CHAINS, chained, chainedTop, KINDS, type VehicleKind } from '../src/sim/vehicle';

beforeAll(initPhysics);

/** Those whose drivers can choose. */
const FREE = KINDS.filter((k) => !alwaysChained(k));

/** Drives on one of the grounds of the yard, or on the dirt beside it, and says how fast it is and how far it turned. */
function drive(kind: VehicleKind, ground: string | null, chains: boolean, steer: number, seconds: number, fast: number, oiled = 0): { speed: number; turned: number; up: number } {
  const race = new Race(trackOf('yard'), [kind], 5, undefined, undefined, undefined, 'test');
  const [r] = race.racers;
  race.equip(0, chains ? { tyres: 'chained' } : {});
  if (kind === 'bike') r.vehicle.ride = RIDE;
  else r.vehicle.pro = true;
  const f = FIELDS.find((q) => q.ground === (ground ?? 'mud'))!;
  // The dirt is beside the field.
  const [x, z] = [f.from - REACH + 6, ground ? f.z : f.z + 26];
  r.vehicle.place(v3(x, race.track.heightAt(x, z) + 1.1, z), Math.PI / 2, fast);
  r.vehicle.oiled = oiled;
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

  it.each(FREE)('bring a %s round a bend in mud more tightly, and it stays on its wheels', (kind) => {
    const [bare, on] = [false, true].map((c) => drive(kind, 'mud', c, -1, 1.2, 18));
    expect(on.turned).toBeGreaterThan(bare.turned * 1.08);
    expect(on.up).toBeGreaterThan(0.85);
  });

  it('cut through oil, but not as if it were not there', () => {
    const turned = (chains: boolean, oiled: number): number => drive('jeep', null, chains, -1, 1.2, 18, oiled).turned;
    expect(turned(true, 3)).toBeGreaterThan(turned(false, 3) * 1.4);
    expect(turned(true, 3)).toBeLessThan(turned(true, 0) * 0.95);
    // In mud they still do what they are for.
    expect(drive('jeep', 'mud', true, -1, 1.2, 18, 3).turned).toBeGreaterThan(drive('jeep', 'mud', false, -1, 1.2, 18, 3).turned * 1.3);
  });

  it('are always on a truck, and cost it nothing', () => {
    expect(chainedTop('truck')).toBe(1);
    const turned = (chains: boolean, oiled: number): number => drive('truck', null, chains, -1, 1.2, 18, oiled).turned;
    expect(turned(false, 0)).toBeCloseTo(turned(true, 0));
    expect(turned(false, 3)).toBeGreaterThan(drive('tanker', null, false, -1, 1.2, 18, 3).turned * 1.3);
  });

  it('do not go along to another vehicle that never asked for them', () => {
    const race = new Race(trackOf('yard'), ['truck'], 5, undefined, undefined, undefined, 'test');
    race.recast(race.racers[0], 'jeep');
    expect(race.racers[0].vehicle.chained).toBe(false);
    race.dispose();
  });

  it.each(KINDS)('do not tip a %s over on dry dirt', (kind) => {
    for (const fast of [12, 20, 28]) expect(drive(kind, null, true, -1, 1.2, fast).up, `at ${fast}`).toBeGreaterThan(0.6);
  });

  it.each(FREE)('cost a %s speed with a boost of its own as well, but not on a strip', (kind) => {
    const fastest = (chains: boolean, set: (r: Race['racers'][number]) => void): number => {
      const race = new Race(trackOf('yard'), [kind], 5, undefined, undefined, undefined, 'test');
      const [r] = race.racers;
      race.equip(0, chains ? { tyres: 'chained' } : {});
      if (kind === 'bike') r.vehicle.ride = RIDE;
      else r.vehicle.pro = true;
      r.vehicle.place(v3(-150, race.track.heightAt(-150, 0) + 1.1, 0), Math.PI / 2, 24);
      let most = 0;
      for (let i = 0; i < 120; i++) {
        r.controls.throttle = 1;
        set(r);
        race.step();
        most = Math.max(most, r.vehicle.speed);
      }
      race.dispose();
      return most;
    };
    const own = [false, true].map((c) => fastest(c, (r) => (r.controls.boost = true)));
    expect(own[1]).toBeLessThan(own[0] - 1.5);
    const strip = [false, true].map((c) => fastest(c, (r) => Object.assign(r.vehicle, { nitro: 1, nitroTop: 1.2 })));
    expect(Math.abs(strip[1] - strip[0])).toBeLessThan(1.5);
  });

  it.each(FREE)('cost a %s its top speed', (kind) => {
    const top = (chains: boolean): number => {
      const race = new Race(trackOf('canyon'), [kind], 5, 1, 1);
      const { vehicle, controls } = race.racers[0];
      race.equip(0, chains ? { tyres: 'chained' } : {});
      // Straight down the first road, from close to the top speed with chains.
      const p = race.track.sampleAt(race.track.main, race.track.startS);
      vehicle.place(v3(p.x, p.y + 1.1, p.z), Math.atan2(p.tx, p.tz), vehicle.spec.vmax * chainedTop(kind) * 0.9);
      race.time = 1;
      for (let i = 0; i < 150; i++) {
        controls.throttle = 1;
        race.step();
      }
      const { speed } = vehicle;
      race.dispose();
      return speed;
    };
    const [bare, on] = [top(false), top(true)];
    const vmax = raced(kind).top / 3.6;
    expect(on).toBeLessThan(bare - 0.5);
    expect(on).toBeLessThan(vmax * (chainedTop(kind) + 0.04));
  });

  // A strip still throws everybody as far, so that nobody with chains falls into a gap.
  it.each((['canyon', 'jungle', 'cauldron'] as MapId[]).flatMap((map) => KINDS.map((kind) => [kind, map] as const)))('let a %s get round %s, jumps and all', (kind, map) => {
    const lap = (chains: boolean, seed: number): { done: number | null; reset: number } => {
      // The driver of a bot, in a vehicle that drives as those of people do.
      const race = new Race(trackOf(map), [kind], seed, 1, 1);
      const [r] = race.racers;
      race.equip(0, chains ? { tyres: 'chained' } : {});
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
    // Whether one tanker goes over the edge is luck, so this counts the falls of three laps together.
    let [falls, may] = [0, 0];
    for (const seed of [1, 3, 5]) {
      const [bare, on] = [lap(false, seed), lap(true, seed)];
      expect(on.done, `seed ${seed}`).not.toBeNull();
      falls += on.reset;
      // Whoever gets stuck in the river has no resets, but has not done better for it.
      may += bare.reset + (bare.done === null ? 2 : 1);
    }
    expect(falls).toBeLessThanOrEqual(may);
  }, 180_000);

  it('are free, stay on, come off again, and reach the others', () => {
    const kept = new Map<string, string>();
    const g = new Garage({ getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, v) });
    const told: unknown[] = [];
    g.onWear = (gear) => told.push(gear);
    g.mount('tyres', 'chained');
    expect(g.shown).toEqual({ tyres: 'chained' });
    expect(keptFrom(kept.get('wallet')!).fits).toEqual({ jeep: { tyres: 'chained' } });
    expect(g.kept.dollars).toBe(0);
    g.mount('tyres', null);
    expect(told).toEqual([{ tyres: 'chained' }, {}]);
    expect(gearFrom({ tyres: 'chained', sides: 'chains' })).toEqual({ tyres: 'chained', sides: 'chains' });
    expect(gearFrom({ tyres: 'chains' })).toEqual({});
  });
});
