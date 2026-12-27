import { describe, expect, it } from 'vitest';
import { nearestOf } from '../src/sim/nearest';
import { rng } from '../src/sim/noise';

/** A winding line, and a few points that lie anywhere. */
const r = rng(5);
const points = Array.from({ length: 200 }, (_, i): [number, number] => (i % 40 ? [i * 2, Math.sin(i / 9) * 60] : [r() * 400, r() * 200 - 100]));
const wide = points.map(() => r() * 20);
const slow = (x: number, z: number, discs?: number[], least = -Infinity): number =>
  points.map((p, i) => Math.max(least, Math.sqrt((p[0] - x) ** 2 + (p[1] - z) ** 2) - (discs?.[i] ?? 0))).reduce((b, d, i, all) => (d < all[b] ? i : b), 0);

describe('finding the nearest point', () => {
  it.each([['points', undefined, undefined], ['discs', wide, undefined], ['discs that count as one place inside', wide, 0]])('finds the same one as a look at all of them, for %s', (_, discs, least) => {
    const find = nearestOf(points, discs, least);
    for (let i = 0; i < 3000; i++) {
      const [x, z] = [r() * 700 - 150, r() * 500 - 250];
      expect(find(x, z)).toBe(slow(x, z, discs, least));
    }
  });

  it('takes the first of two that are equally near, whatever it was asked before', () => {
    const find = nearestOf([[-1, 0], [1, 0], [50, 0]]);
    expect(find(1, 0)).toBe(1);
    expect(find(0, 0)).toBe(0);
  });
});
