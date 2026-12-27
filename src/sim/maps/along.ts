import type { P } from './map';

/** Finds places along a road that is made of points, and builds straight solid things beside it. */

/** How far along a row of points each of them is. */
export function farOf(points: readonly P[]): number[] {
  let d = 0;
  return points.map(([x, z], i) => (d += i ? Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) : 0));
}

/** A place on a road and the way that it goes there. Its right is at [-tz, tx]. */
export interface Spot { x: number; y: number; z: number; tx: number; tz: number }
/** The place `d` metres along a road, as high as the road is there. */
export function along(points: readonly P[]): (d: number) => Spot {
  const far = farOf(points);
  const at = (d: number): number[] => {
    const i = Math.min(points.length - 2, Math.max(0, far.findIndex((f) => f > d) - 1));
    const t = (d - far[i]) / (far[i + 1] - far[i]);
    return [0, 1, 2].map((k) => points[i][k] + (points[i + 1][k] - points[i][k]) * t);
  };
  return (d) => {
    const [[x, z, y], [ax, az], [bx, bz]] = [at(d), at(d - 1), at(d + 1)];
    const l = Math.hypot(bx - ax, bz - az);
    return { x, y, z, tx: (bx - ax) / l, tz: (bz - az) / l };
  };
}

/** A block. `a` and `b` are its ends, `left` and `right` how far beside them its sides are. */
export const block = (a: Spot, b: Spot, left: number, right: number, low: number, high: number): Float32Array =>
  new Float32Array([a, b].flatMap((p) => [left, right].flatMap((o) => [low, high].flatMap((y) => [p.x - p.tz * o, p.y + y, p.z + p.tx * o]))));

/** Circles close together along a stretch of a road, for something above it that is `r` metres wide to both sides. */
export function circles(at: (d: number) => Spot, from: number, to: number, r: number): { x: number; z: number; r: number }[] {
  const n = Math.ceil((to - from) / 4);
  return Array.from({ length: n + 1 }, (_, i) => { const { x, z } = at(from + ((to - from) * i) / n); return { x, z, r }; });
}
