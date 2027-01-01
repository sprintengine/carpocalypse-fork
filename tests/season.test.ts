import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { trackOf } from '../src/sim/maps';
import { initPhysics, LAPS, Race, type Racer } from '../src/sim/race';
import { Rally } from '../src/sim/rally';
import { finishStage, LATE, lateBy, LONG, mend, MINUTES, newSeason, nextStage, PAR, POINTS, readSeason, rivals, SERVICE, shareAt, STAGES, table, toMend } from '../src/sim/season';
import { add, rotate, v3, yawQ } from '../src/sim/vec';
import { G_WORLD } from '../src/sim/vehicle';
import { fresh, PARTS, REPAIRS, SOUND, type Parts } from '../src/sim/wear';

vi.setConfig({ testTimeout: 60_000 });
beforeAll(initPhysics);

const carOf = (race: Race, r: Racer): Parts => (race.rules as Rally).car(r).parts;
/** A rally of one person on the canyon, some way down the road, at this speed. */
function drive(speed: number, parts?: Parts): { race: Race; r: Racer; yaw: number } {
  const track = trackOf('canyon');
  const race = new Race(track, ['jeep'], 1, LAPS, undefined, 'carnage', 'rally');
  race.harm = true;
  const [r] = race.racers;
  if (parts) (race.rules as Rally).bring(r, parts);
  while (race.time < 2.5) race.step();
  const p = track.sampleAt(track.main, track.startS + 20);
  const yaw = Math.atan2(p.tx, p.tz);
  Object.assign(r, { s: p.s, progress: 20 });
  r.vehicle.place(v3(p.x, track.heightAt(p.x, p.z) + 1, p.z), yaw, speed);
  return { race, r, yaw };
}
/** They hit a wall that stands that far to the left of their middle. */
function crash(aside = 0): { race: Race; r: Racer } {
  const { race, r, yaw } = drive(13);
  const at = add(r.vehicle.pos, rotate(yawQ(yaw), v3(aside, 0, 7)));
  const wall = race.world.createCollider(RAPIER.ColliderDesc.cuboid(1, 3, 0.5).setTranslation(at.x, at.y, at.z).setRotation(yawQ(yaw)).setCollisionGroups(G_WORLD));
  for (let i = 0; i < 50; i++) race.step();
  race.world.removeCollider(wall, true);
  return { race, r };
}

describe('the car in a rally', () => {
  test('stays broken after a crash, also when it is put back on the road', () => {
    const { race, r } = crash();
    const parts = carOf(race, r);
    expect(parts.radiator).toBeGreaterThan(SOUND);
    expect(parts.engine).toBeGreaterThan(0.05);
    expect(parts.gearbox).toBeLessThan(0.05);
    const was = { ...parts };
    for (let i = 0; i < 60 * 15; i++) race.step();
    race.reset(r);
    for (let i = 0; i < 60 * 3; i++) race.step();
    for (const part of PARTS) expect(parts[part], part).toBeGreaterThanOrEqual(was[part]);
    race.dispose();
  });

  test('has bent steering after a hit on a front wheel, and pulls to that side', () => {
    const { race, r } = crash(1.7);
    const parts = carOf(race, r);
    expect(parts.steering).toBeGreaterThan(0.05);
    expect(parts.side).toBe(1);
    race.dispose();
  });

  test('is slower with broken parts, and just as fast with parts that are only a little worn', () => {
    const go = (parts: Parts): number => {
      // Already rolling, because away from a stand the tyres hold the car back and not the engine.
      const { race, r } = drive(18, parts);
      for (let i = 0; i < 60 * 3; i++) {
        r.controls.throttle = 1;
        race.step();
      }
      const { speed } = r.vehicle;
      race.dispose();
      return speed;
    };
    const worn = fresh();
    for (const part of PARTS) worn[part] = SOUND - 0.05;
    const whole = go(fresh());
    expect(go(worn)).toBeCloseTo(whole, 5);
    expect(go({ ...fresh(), engine: 0.9 })).toBeLessThan(whole * 0.8);
    expect(go({ ...fresh(), gearbox: 0.9 })).toBeLessThan(whole * 0.95);
  });

  test('needs longer to brake with worn brakes', () => {
    const stop = (parts: Parts): number => {
      const { race, r } = drive(22, parts);
      const from = { ...r.vehicle.pos };
      for (let i = 0; i < 60 * 6 && (!i || r.vehicle.speed > 1); i++) {
        r.controls.brake = 1;
        race.step();
      }
      const { x, z } = r.vehicle.pos;
      race.dispose();
      return Math.hypot(x - from.x, z - from.z);
    };
    expect(stop({ ...fresh(), brakes: 1 })).toBeGreaterThan(stop(fresh()) * 1.3);
  });

  test('gets a lost wheel back only from the co-driver, who takes a while', () => {
    const { race, r } = drive(0);
    r.vehicle.lost = 1;
    for (let i = 0; i < 60 * 12; i++) race.step();
    expect(r.vehicle.lost).toBe(1);
    race.reset(r);
    expect(r.wait).toBeGreaterThan(REPAIRS.wheel);
    expect(r.vehicle.lost).toBe(0);
    race.dispose();
  });

  test('can still reach the finish of every stage when half of everything is gone', () => {
    for (const id of STAGES) {
      const race = new Race(trackOf(id), [], 1, LAPS, undefined, 'carnage', 'rally', undefined, undefined, { who: 0, car: 'tempest', fit: {}, seed: 1, time: 0 });
      race.harm = true;
      const [r] = race.racers;
      const parts = fresh();
      for (const part of PARTS) parts[part] = 0.5;
      (race.rules as Rally).bring(r, parts);
      while (r.finishedAt === null && race.time < 420) race.step();
      expect(r.finishedAt, id).toBeGreaterThan(PAR[id]!.at(-1)! * 1.02);
      race.dispose();
    }
  });
});

describe('the season', () => {
  test('knows how long each stage is and how fast a bot is there', () => {
    expect(STAGES.length).toBeGreaterThanOrEqual(3);
    for (const id of STAGES) {
      expect(PAR[id], id).toHaveLength(11);
      expect([...PAR[id]!].sort((a, b) => a - b)).toEqual(PAR[id]);
      const race = new Race(trackOf(id), ['jeep'], 1, LAPS, undefined, 'carnage', 'rally');
      expect(Math.abs(race.goal / 1000 - LONG[id]!), id).toBeLessThan(0.06);
      race.dispose();
      expect(shareAt(id, 0)).toBe(0);
      expect(shareAt(id, 1)).toBe(1);
      expect(shareAt(id, 2)).toBe(1);
    }
  });

  test('has the same rivals every time, and they are faster on a harder level', () => {
    const sum = (bite: 'easy' | 'carnage'): number => rivals(newSeason(4, bite)).reduce((n, r) => n + r.times.reduce((a, b) => a + b), 0);
    expect(rivals(newSeason(4, 'hard'))).toEqual(rivals(newSeason(4, 'hard')));
    expect(new Set(rivals(newSeason(4, 'hard')).map((r) => r.who)).size).toBe(9);
    expect(sum('carnage')).toBeLessThan(sum('easy'));
  });

  test('gives points for each stage, and the total time decides between two with the same', () => {
    const s = newSeason(3, 'medium');
    s.car = 'tempest';
    for (const id of STAGES) {
      expect(nextStage(s)).toBe(id);
      expect(finishStage(s, 60, fresh()).place).toBe(1);
    }
    expect(nextStage(s)).toBeNull();
    const rows = table(s);
    expect(rows).toHaveLength(10);
    expect(rows[0]).toMatchObject({ who: null, points: POINTS[0] * STAGES.length, total: 60 * STAGES.length });
    rows.slice(1).forEach((r, i) => expect(rows[i].points > r.points || (rows[i].points === r.points && rows[i].total <= r.total)).toBe(true));
  });

  test('has not enough minutes for a wreck, and whoever takes more starts the next stage late', () => {
    const s = newSeason(3, 'medium');
    s.car = 'tempest';
    const broken = fresh();
    for (const part of PARTS) broken[part] = 1;
    s.parts = { ...broken };
    for (const part of PARTS) expect(toMend(s, part), 'before the first stage').toBe(0);
    finishStage(s, 170, broken);
    expect(PARTS.reduce((n, p) => n + toMend(s, p), 0)).toBeGreaterThan(SERVICE * 2);
    mend(s, 'gearbox');
    mend(s, 'gearbox');
    expect(s.worked).toBe(MINUTES.gearbox);
    expect(s.parts.gearbox).toBe(0);
    expect(lateBy(s)).toBe(0);
    mend(s, 'engine');
    expect(s.parts.engine).toBeGreaterThan(SOUND);
    expect(toMend(s, 'engine')).toBe(0);
    const late = (MINUTES.gearbox + MINUTES.engine - SERVICE) * LATE;
    expect(lateBy(s)).toBe(late);
    finishStage(s, 170, s.parts);
    expect(s.times).toEqual([170, 170 + late]);
    expect(s.worked).toBe(0);
    expect(toMend(s, 'engine')).toBeGreaterThan(0);
  });

  test('is kept, and whatever is no season is thrown away', () => {
    const s = newSeason(3, 'medium');
    s.car = 'stiletto';
    finishStage(s, 170, { ...fresh(), tyres: 0.3 });
    expect(readSeason(JSON.stringify(s))).toEqual(s);
    const bad = [null, '', '{}', '7', 'null', JSON.stringify({ ...s, car: 'horse' }), JSON.stringify({ ...s, times: [1, 2, 3, 4, 5, 6, 7, 8, 9] }), JSON.stringify({ ...s, parts: { ...s.parts, engine: 4 } }), JSON.stringify({ ...s, bite: 'toString' })];
    for (const text of bad) expect(readSeason(text), String(text)).toBeNull();
  });
});
