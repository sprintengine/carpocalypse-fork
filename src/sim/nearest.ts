/** How many points, one after the other, lie in one circle. */
const CHUNK = 12;

/**
 * Prepares to find the nearest of many points along some lines, and returns what finds its number. Of points that are
 * equally far away it is the first one. Points that follow each other lie in a circle together, so that most of them can
 * be left out at once.
 *
 * With `wide`, each point is a disc of that radius, and what counts is how far it is to its edge. Every place that is
 * nearer than `least` counts as that far away.
 */
export function nearestOf(points: readonly (readonly [x: number, z: number, ...rest: number[]])[], wide?: readonly number[], least = -Infinity): (x: number, z: number) => number {
  const n = points.length;
  const xs = Float64Array.from(points, (p) => p[0]);
  const zs = Float64Array.from(points, (p) => p[1]);
  const discs = Float64Array.from(points, (_, i) => wide?.[i] ?? 0);
  const circles = Math.ceil(n / CHUNK);
  const [cx, cz, cr] = Array.from({ length: 3 }, () => new Float64Array(circles));
  for (let c = 0; c < circles; c++) {
    const [from, to] = [c * CHUNK, Math.min(n, (c + 1) * CHUNK)];
    for (let i = from; i < to; i++) {
      cx[c] += xs[i] / (to - from);
      cz[c] += zs[i] / (to - from);
    }
    for (let i = from; i < to; i++) cr[c] = Math.max(cr[c], Math.sqrt((xs[i] - cx[c]) ** 2 + (zs[i] - cz[c]) ** 2) + discs[i]);
  }
  const far = (i: number, x: number, z: number): number => {
    const dx = xs[i] - x;
    const dz = zs[i] - z;
    return Math.max(least, Math.sqrt(dx * dx + dz * dz) - discs[i]);
  };
  /** The last answer. The next place is often close to the last one, and then this is almost the nearest one again. */
  let last = 0;
  return (x, z) => {
    // Nothing further away than this can be the answer. The little on top makes up for rounding.
    const most = far(last, x, z) + 1e-6;
    let best = last;
    let d = Infinity;
    for (let c = 0; c < circles; c++) {
      const dx = cx[c] - x;
      const dz = cz[c] - z;
      const reach = Math.min(d, most) + cr[c] + 1e-6;
      if (reach < 0 || dx * dx + dz * dz > reach * reach) continue;
      const to = Math.min(n, (c + 1) * CHUNK);
      for (let i = c * CHUNK; i < to; i++) {
        const q = far(i, x, z);
        if (q < d) {
          d = q;
          best = i;
        }
      }
    }
    return (last = best);
  };
}
