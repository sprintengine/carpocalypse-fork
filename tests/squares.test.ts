import { expect, test } from 'vitest';
import { squares } from '../src/sim/maps/squares';
import { rng } from '../src/sim/noise';

test('every place that is near is in the list, with all of its numbers', () => {
  const r = rng(3);
  const places = Array.from({ length: 400 }, (_, i) => [r() * 600 - 300, r() * 600 - 300, i]);
  const near = squares(places, 10, 5);
  for (let i = 0; i < 200; i++) {
    const [x, z] = [r() * 640 - 320, r() * 640 - 320];
    const list = near(x, z);
    const got = Array.from({ length: list.length / 3 }, (_, k) => list[k * 3 + 2]);
    for (const [px, pz, id] of places) if (Math.hypot(px - x, pz - z) < 50) expect(got).toContain(id);
    for (const id of got) expect(Math.hypot(places[id][0] - x, places[id][1] - z)).toBeLessThan(86);
  }
});
