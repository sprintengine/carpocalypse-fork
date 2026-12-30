import { beforeAll, expect, test, vi } from 'vitest';
import { MAP_IDS, modesOf, trackOf } from '../src/sim/maps';
import { initPhysics, Race } from '../src/sim/race';
import { KINDS, SPECS } from '../src/sim/vehicle';

vi.setConfig({ testTimeout: 120_000 });
beforeAll(() => initPhysics());

const GAS = { throttle: 1, brake: 0, steer: 0, handbrake: false };

test.each(MAP_IDS.flatMap((map) => modesOf(map).map((mode) => [map, mode] as const)))('everybody stands still until the start on %s in %s, and then gets away', (map, mode) => {
  const race = new Race(trackOf(map), [...KINDS], 3, 1, undefined, 'carnage', mode);
  const { racers } = race;
  // The first step may give somebody another vehicle, in another place.
  race.step();
  const spots = racers.map((r) => ({ ...r.vehicle.body.worldCom() }));
  let rest: number[] | null = null;
  while (race.time < -0.02) {
    // Whoever holds the gas down already gets no further.
    for (const r of racers) if (!r.bot) Object.assign(r.controls, GAS);
    race.step();
    racers.forEach((r, i) => {
      const { body, wheels } = r.vehicle;
      const pos = body.worldCom();
      expect(Math.hypot(pos.x - spots[i].x, pos.z - spots[i].z), `${r.vehicle.kind} ${i}`).toBeLessThan(0.005);
      for (const w of wheels) expect(Math.abs(w.spin)).toBeLessThan(0.1);
      if (rest) expect(Math.abs(pos.y - rest[i]), `${r.vehicle.kind} ${i} goes up and down`).toBeLessThan(0.02);
    });
    // The springs have come to rest well before the start.
    if (race.time > -1.5) rest ??= racers.map((r) => r.vehicle.body.worldCom().y);
  }
  const begun = race.time;
  // In a heist everybody waits a little longer.
  while (race.time < begun + 6) {
    for (const r of racers) if (!r.bot) Object.assign(r.controls, GAS);
    race.step();
  }
  // Nobody is left stuck.
  const free = racers.filter((r) => !race.rules?.held(r));
  expect(free.length).toBeGreaterThan(0);
  expect(racers.filter((r) => r.vehicle.still)).toHaveLength(0);
  expect(free.filter((r) => Math.hypot(r.vehicle.pos.x - spots[r.id].x, r.vehicle.pos.z - spots[r.id].z) > 3).length).toBeGreaterThan(free.length * 0.6);
  race.dispose();
});

test.each(MAP_IDS.filter((map) => !trackOf(map).map.arena))('no two tankers start inside each other on %s', (map) => {
  const race = new Race(trackOf(map), Array(20).fill('tanker'), 1);
  // They only know which way they face after a step.
  race.step();
  const long = 2 * SPECS.tanker.half.z;
  for (const a of race.racers) {
    for (const b of race.racers) {
      const { pos, fwd } = a.vehicle;
      const [x, z] = [b.vehicle.pos.x - pos.x, b.vehicle.pos.z - pos.z];
      const across = Math.abs(x * fwd.z - z * fwd.x);
      if (a !== b && across < 3) expect(Math.abs(x * fwd.x + z * fwd.z)).toBeGreaterThan(long + 0.4);
    }
  }
  race.dispose();
});
