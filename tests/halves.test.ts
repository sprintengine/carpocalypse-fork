import { beforeAll, expect, test, vi } from 'vitest';
import { HILL } from '../src/sim/hill';
import { HILLS } from '../src/sim/hills';
import { trackOf } from '../src/sim/maps';
import { navOf } from '../src/sim/nav';
import { rng } from '../src/sim/noise';
import { initPhysics, Race } from '../src/sim/race';
import { teamOf } from '../src/sim/teams';
import { v3 } from '../src/sim/vec';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(initPhysics);

test.each(['ember', 'frost'] as const)('bots know the same ways on both halves of %s', (id) => {
  const nav = navOf(trackOf(id));
  const r = rng(5);
  const some = (): [number, number] => [(r() * 2 - 1) * nav.reach[0] * 0.8, (r() * 2 - 1) * nav.reach[1] * 0.8];
  let [same, all] = [0, 0];
  for (let i = 0; i < 40; i++) {
    let [x, z] = some();
    // Every other place lies on the line between two squares.
    if (i % 2) [x, z] = [Math.round(x / 5) * 5, Math.round(z / 5) * 5];
    const [way, twin] = [nav.to(x, z, true), nav.to(-x, -z, true)];
    for (let k = 0; k < 25; k++, all++) {
      const [u, v] = some();
      const [there, here] = [nav.path(way, u, v, 120), nav.path(twin, -u, -v, 120)];
      same += Number(there.length === here.length && there.every(([a, b], n) => Math.hypot(a + here[n][0], b + here[n][1]) < 1e-6));
    }
  }
  // The ground itself is not quite the same on both, so a few ways are not either.
  expect(same / all).toBeGreaterThan(0.8);
});

test('both teams get over the jumps of Ember Pit equally well', () => {
  const track = trackOf('ember');
  // The way there leads over a jump. It is the north one for blue and the south one for purple.
  const [far] = HILLS.get(track.map)!.sides;
  const times = [0, 1].map((team) => {
    const s = team ? 1 : -1;
    const all: number[] = [];
    for (let seed = 100; seed < 112; seed++) {
      const race = new Race(track, [], seed, undefined, undefined, undefined, 'hill');
      const [x, z] = [far.x * s, far.z * s];
      Object.assign(race.hill!, { round: Array(8).fill(v3(x, track.heightAt(x, z), z)) });
      race.racers.forEach((r) => (r.bot = teamOf(r.id) === team));
      // Everybody starts a little beside their place, and elsewhere each time. Otherwise all of these matches are the same, and a single bot that slips decides it.
      for (const { id, vehicle: { body } } of race.racers) {
        const { x: a, y, z: b } = body.translation();
        body.setTranslation({ x: a + Math.sin(seed * 12.9 + id * 78.2 + 1) * 0.8, y, z: b + Math.sin(seed * 12.9 + id * 78.2 + 2) * 0.8 }, true);
      }
      race.time = 0.01;
      const there = new Set<number>();
      while (race.time < HILL.stays && there.size < 5) {
        race.step();
        race.events = [];
        for (const { id, bot, vehicle: { pos } } of race.racers) {
          if (!bot || there.has(id) || Math.hypot(pos.x - x, pos.z - z) > HILL.radius + 4) continue;
          there.add(id);
          all.push(race.time);
        }
      }
      race.dispose();
    }
    // Now and then one of them slips into the lava.
    expect(all.length, `team ${team}`).toBeGreaterThanOrEqual(12 * 5 * 0.9);
    return all.reduce((a, b) => a + b, 0) / all.length;
  });
  expect(Math.abs(times[0] - times[1])).toBeLessThan(1.5);
  expect(Math.max(...times)).toBeLessThan(20);
});
