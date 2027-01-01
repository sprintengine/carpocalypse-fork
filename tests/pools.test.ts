import { expect, test } from 'vitest';
import { MAPS } from '../src/sim/maps';
import { Track } from '../src/sim/track';

const WITH = ['jungle', 'stormcoast', 'carnival'] as const;

test('puddles lie on the inside of bends, and leave a dry way past', () => {
  for (const id of ['stormcoast', 'carnival'] as const) {
    const track = new Track(MAPS[id]);
    track.truly(true);
    expect(track.pools.length).toBe(MAPS[id].puddles);
    for (const pool of track.pools) {
      const samples = track.routes.find((r) => r.name === pool.route)!.samples;
      for (const d of pool.dips.slice(3, -3)) {
        const p = samples.reduce((a, b) => (Math.hypot(a.x - d.x, a.z - d.z) < Math.hypot(b.x - d.x, b.z - d.z) ? a : b));
        expect(track.patchAt(d.x, track.heightAt(d.x, d.z), d.z)?.water).toBe(true);
        expect(track.patchAt(p.x, p.y, p.z)).toBeNull();
      }
    }
  }
});

test('the other race maps and the cars of before have none', () => {
  for (const id of ['canyon', 'snowpark', 'cauldron', 'runaway'] as const) {
    const track = new Track(MAPS[id]);
    track.truly(true);
    for (const p of track.main.samples) for (const o of [-p.half - 4, 0, p.half + 4]) expect(track.patchAt(p.x - p.tz * o, p.y, p.z + p.tx * o)).toBeNull();
  }
  for (const id of WITH) {
    const track = new Track(MAPS[id]);
    for (const p of track.main.samples) expect(track.patchAt(p.x, p.y, p.z)).toBeNull();
  }
});

test('a tyre beside the road is on the grass, and one on a bridge is on neither', () => {
  for (const id of WITH) {
    const track = new Track(MAPS[id]);
    track.truly(true);
    const beside = track.main.samples.filter((p) => p.solid && !p.deck).map((p) => track.patchAt(p.x - p.tz * (p.half + 5), p.y, p.z + p.tx * (p.half + 5))?.name);
    expect(beside.filter((n) => n === 'Grass').length / beside.length).toBeGreaterThan(0.6);
    for (const p of track.main.samples) if (p.deck) expect(track.patchAt(p.x, p.y, p.z)).toBeNull();
  }
});
