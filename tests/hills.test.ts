import { beforeAll, expect, test, vi } from 'vitest';
import { teamOf } from '../src/sim/flags';
import { HILL } from '../src/sim/hill';
import { HILLS, roundOf, twinOf, type Spot } from '../src/sim/hills';
import { mapsFor, trackOf } from '../src/sim/maps';
import { navOf } from '../src/sim/nav';
import { initPhysics, Race } from '../src/sim/race';
import { KINDS } from '../src/sim/vehicle';
import { v3 } from '../src/sim/vec';

vi.setConfig({ testTimeout: 180_000 });
beforeAll(initPhysics);

const maps = mapsFor('hill');
const same = (a: Spot, b: Spot): boolean => a.x === b.x && a.z === b.z;
const twins = (a: Spot, b: Spot): boolean => a.x + b.x === 0 && a.z + b.z === 0;

test('the hill is played on the three arenas, and each has places of its own', () => {
  expect(maps).toEqual(['ember', 'frost', 'gulch']);
  for (const id of maps) expect(HILLS.get(trackOf(id).map)!.sides.length).toBeGreaterThanOrEqual(3);
});

test.each(maps)('there is room for the ring everywhere on %s, on level ground that nothing happens to', (id) => {
  const track = trackOf(id);
  const nav = navOf(track);
  const arena = track.map.arena!;
  const { middle, sides } = HILLS.get(track.map)!;
  const { radius } = HILL;
  for (const s of [middle, ...sides].flatMap((p) => [p, twinOf(p)])) {
    const at = `${id} ${s.x} ${s.z}`;
    // Nobody who drives along the edge of the ring touches a wall or lava.
    expect(nav.roomAt(s.x, s.z), at).toBeGreaterThan(radius + 1.5);
    expect(nav.good(s.x, s.z), at).toBe(true);
    const heights: number[] = [];
    for (let r = 0; r <= radius; r++) for (let a = 0; a < 24; a++) {
      const [x, z] = [s.x + r * Math.cos((a * Math.PI) / 12), s.z + r * Math.sin((a * Math.PI) / 12)];
      // Paths that flood, thin ice, ramps and jumps are kinds of their own.
      expect(['open', 'ice'], at).toContain(arena.kind(x, z));
      expect(['open', 'ice'], at).toContain(nav.kindAt(x, z));
      expect(nav.roughAt(x, z), at).toBe(false);
      heights.push(track.heightAt(x, z));
      const steep = Math.hypot(track.heightAt(x + 1, z) - track.heightAt(x - 1, z), track.heightAt(x, z + 1) - track.heightAt(x, z - 1)) / 2;
      // From here on a shore counts as a slope into the lava.
      expect(steep, at).toBeLessThan(0.3);
    }
    expect(Math.max(...heights) - Math.min(...heights), at).toBeLessThan(2);
    for (const v of arena.vents) expect(Math.hypot(v.x - s.x, v.z - s.z), at).toBeGreaterThan(v.radius + radius + 3);
    for (const h of arena.holes ?? []) expect(Math.hypot(h.x - s.x, h.z - s.z), at).toBeGreaterThan(h.radius + radius + 3);
    // Nobody has to wait for the lava to go.
    for (const b of arena.bases) {
      expect(nav.costAt(nav.to(s.x, s.z, true), b.x, b.z), at).toBeLessThan(Infinity);
      expect(Math.hypot(b.x - s.x, b.z - s.z), at).toBeGreaterThan(b.radius + radius + 10);
    }
  }
});

test('over a whole round neither team is nearer, whatever the seed is', () => {
  for (const id of maps) {
    const track = trackOf(id);
    const nav = navOf(track);
    const { middle } = HILLS.get(track.map)!;
    const [blue, purple] = track.map.arena!.bases;
    const starts = [0, 0];
    for (let seed = 0; seed < 200; seed++) {
      const round = roundOf(track.map, seed);
      expect(round).toHaveLength(8);
      expect(roundOf(track.map, seed)).toEqual(round);
      // The first and the last one are near the middle, and each of the others comes right before or after its twin.
      expect(same(round[0], middle) || twins(round[0], middle)).toBe(true);
      expect(twins(round[0], round[7])).toBe(true);
      for (const i of [1, 3, 5]) expect(twins(round[i], round[i + 1])).toBe(true);
      expect(new Set(round.map(({ x, z }) => `${x} ${z}`)).size).toBe(8);
      const nearer = round.map((s) => Math.sign(Math.hypot(s.x - blue.x, s.z - blue.z) - Math.hypot(s.x - purple.x, s.z - purple.z)));
      expect(nearer.reduce((a, b) => a + b, 0)).toBeCloseTo(0);
      // It never comes to the side of one team three times in a row.
      expect(nearer.slice(1, 7).join().replaceAll(',', '')).not.toMatch(/(?:-1){3}|(?<!-)1(?:(?<!-)1){2}/);
      starts[nearer[1] < 0 ? 0 : 1]++;
      if (seed > 5) continue;
      const cost = (b: Spot): number => round.reduce((n, s) => n + nav.costAt(nav.to(s.x, s.z, true), b.x, b.z), 0);
      expect(cost(blue) / cost(purple)).toBeCloseTo(1, 1);
    }
    expect(Math.min(...starts)).toBeGreaterThan(70);
  }
});

test.each(maps)('every vehicle of both teams gets to every place on %s', (id) => {
  const track = trackOf(id);
  const { middle, sides } = HILLS.get(track.map)!;
  // Two of the same kind sit in a row, so both teams have one of each.
  const kinds = KINDS.flatMap((k) => [k, k]);
  expect(kinds).toHaveLength(10);
  // The other half of the arena is the same for the other team.
  for (const s of [middle, ...sides]) for (const team of [0, 1]) {
    const race = new Race(track, kinds, 5, undefined, undefined, undefined, 'hill');
    const spot = v3(s.x, track.heightAt(s.x, s.z), s.z);
    Object.assign(race.hill!, { round: Array(8).fill(spot) });
    race.racers.forEach((r) => (r.bot = teamOf(r.id) === team));
    race.time = 0.01;
    const there = new Set<string>();
    while (race.time < HILL.stays && there.size < 5) {
      race.step();
      race.events = [];
      // No more than a few fit into the ring, so whoever stands beside it could get in as well.
      for (const r of race.racers) if (r.bot && Math.hypot(r.vehicle.pos.x - s.x, r.vehicle.pos.z - s.z) < HILL.radius + 4) there.add(r.vehicle.kind);
    }
    expect([...there].sort(), `${s.x} ${s.z} for team ${team}`).toEqual([...KINDS].sort());
    race.dispose();
  }
});
