import { readFileSync, readdirSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import { slotsOf } from '../src/garage';
import { CAST } from '../src/sim/cast';
import { EVERY, HAUNTS, readGhost, writeGhost, type Haunt, type Trace } from '../src/sim/ghost';
import { mapsFor, trackOf, type MapId } from '../src/sim/maps';
import { DT, initPhysics, Race } from '../src/sim/race';
import { RALLY_KIND } from '../src/sim/rallycars';

beforeAll(initPhysics);

const fileOf = (map: string): ArrayBuffer => {
  const b = readFileSync(`src/ghosts/${map}.bin`);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
};
/** A race of somebody who stands still beside the ghost of this map. */
function against(map: MapId): Race {
  const race = new Race(trackOf(map), ['jeep'], HAUNTS[map]!.seed, undefined, undefined, undefined, 'rally', undefined, undefined, HAUNTS[map]!);
  race.phantom!.load(fileOf(map));
  return race;
}

test('a file keeps a race almost as it was', () => {
  const line = (i: number): Trace => ({ pos: { x: i * 1.5, y: 20 - i, z: -400 + i }, rot: { x: 0, y: 0.6, z: 0, w: 0.8 }, steer: -0.5, throttle: i ? 0 : 1, brake: i ? 1 : 0, handbrake: i === 1, boost: i === 2, progress: i * 40 - 8 });
  const lines = [0, 1, 2].map(line);
  readGhost(writeGhost(lines)).forEach((got, i) => {
    const was = lines[i];
    for (const k of ['x', 'y', 'z'] as const) expect(got.pos[k]).toBeCloseTo(was.pos[k], 1);
    for (const k of ['x', 'y', 'z', 'w'] as const) expect(got.rot[k]).toBeCloseTo(was.rot[k], 3);
    for (const k of ['steer', 'throttle', 'brake'] as const) expect(got[k]).toBeCloseTo(was[k], 3);
    expect([got.handbrake, got.boost]).toEqual([was.handbrake, was.boost]);
    expect(got.progress).toBeCloseTo(was.progress, 1);
  });
});

test('every road of the rally has a ghost, and there is no file too many', () => {
  expect(Object.keys(HAUNTS).sort()).toEqual([...mapsFor('rally')].sort());
  expect(readdirSync('src/ghosts').filter((f) => f.endsWith('.bin')).sort()).toEqual(Object.keys(HAUNTS).map((m) => `${m}.bin`).sort());
});

describe.each(Object.entries(HAUNTS) as [MapId, Haunt][])('the ghost of %s', (map, { who, fit, time, car }) => {
  test('goes all the way without a jump, in the time that people are told', () => {
    const lines = readGhost(fileOf(map));
    const race = against(map);
    const { goal } = race;
    race.dispose();
    const step = EVERY * DT;
    const over = lines.findIndex((l) => l.progress >= goal - 0.5);
    expect(over).toBeGreaterThan(0);
    expect(Math.abs(over * step - time)).toBeLessThan(0.2);
    // It never had to be put back on the road. Nothing drives 90 metres in a second.
    lines.slice(1).forEach(({ pos }, i) => expect(Math.hypot(pos.x - lines[i].pos.x, pos.y - lines[i].pos.y, pos.z - lines[i].pos.z)).toBeLessThan(90 * step));
    for (const slot of Object.keys(fit)) expect(car ? [] : slotsOf(CAST[who].kind)).toContain(slot);
  });

  test('does all of it again, whatever is on the road', () => {
    const race = against(map);
    const { racer } = race.phantom!;
    const lines = readGhost(fileOf(map));
    let far = 0;
    while (!racer.gone) {
      race.step();
      const line = lines[Math.round(race.time / DT) / EVERY];
      if (line && !racer.gone) far = Math.max(far, Math.hypot(line.pos.x - racer.vehicle.pos.x, line.pos.y - racer.vehicle.pos.y, line.pos.z - racer.vehicle.pos.z));
      if (racer.ragdoll || racer.vehicle.lost) break;
    }
    expect([racer.ragdoll, racer.vehicle.lost, racer.finishedAt]).toEqual([null, 0, race.phantom!.time]);
    expect(far).toBeLessThan(0.05);
    expect(race.racers[0].place).toBe(2);
    race.dispose();
  });

  test('drives by itself beside somebody who feels nothing of it', () => {
    const [race, alone] = [against(map), new Race(trackOf(map), ['jeep'], HAUNTS[map]!.seed, undefined, undefined, undefined, 'rally')];
    const [me] = race.racers;
    const ghost = race.phantom!.racer;
    expect([ghost.vehicle.kind, ghost.vehicle.car]).toEqual([car ? RALLY_KIND : CAST[who].kind, car]);
    while (race.time < 6) {
      for (const r of [race, alone]) {
        // Straight over the place where the ghost starts.
        Object.assign(r.racers[0].controls, { throttle: 1, steer: r.time > 0 && r.time < 0.4 ? 0.3 : 0 });
        r.step();
      }
    }
    expect(ghost.progress).toBeGreaterThan(30);
    expect(me.vehicle.pos.x).toBeCloseTo(alone.racers[0].vehicle.pos.x, 3);
    expect(me.vehicle.pos.z).toBeCloseTo(alone.racers[0].vehicle.pos.z, 3);
    expect(race.phantom!.behind(me)! > 0).toBe(me.progress < ghost.progress);
    race.dispose();
    alone.dispose();
  });
});

test('without its file a ghost is as fast as it says all the same', () => {
  const map = Object.keys(HAUNTS)[0] as MapId;
  const race = new Race(trackOf(map), ['jeep'], 1, undefined, undefined, undefined, 'rally', undefined, undefined, HAUNTS[map]!);
  race.phantom!.racer.gone = true;
  race.time = race.phantom!.time + 5;
  race.racers[0].finishedAt = race.time;
  race.step();
  expect([race.phantom!.racer.finishedAt, race.racers[0].place]).toEqual([race.phantom!.time, 2]);
  race.dispose();
});

test('whoever is at the finish before the ghost wins, and whoever comes later does not', () => {
  for (const early of [true, false]) {
    const race = against(Object.keys(HAUNTS)[0] as MapId);
    const [me] = race.racers;
    const { phantom } = race;
    // Nobody waits for all of the race here.
    race.time = phantom!.time + (early ? -1 : 1);
    me.finishedAt = race.time;
    race.step();
    expect(me.place).toBe(early ? 1 : 2);
    expect(Math.sign(phantom!.behind(me)!)).toBe(early ? -1 : 1);
    expect(race.rules!.worth(me)).toBe(early ? 1 : 0.5);
    expect(race.going).toBe(false);
    race.dispose();
  }
});
