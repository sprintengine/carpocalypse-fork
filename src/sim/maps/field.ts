import type { Block } from '../arena';

/** Pieces that the arenas share. Whatever is built here is built a second time after half a turn around the middle. */
const { hypot, sin, cos, atan2, abs, min, max, PI } = Math;

/** How far a place is from the line between two points. */
export const away = (x: number, z: number, [a, b, c, d]: readonly number[]): number => {
  const t = max(0, min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)));
  return hypot(x - a - t * (c - a), z - b - t * (d - b));
};
/** The nearer one of two things that lie opposite each other. */
export const both = (f: (x: number, z: number) => number, x: number, z: number): number => min(f(x, z), f(-x, -z));
const off = (a: number, b: number): number => abs(atan2(sin(a - b), cos(a - b)));

export class Yard {
  readonly blocks: Block[] = [];

  constructor(private readonly ground: number) {}

  put(b: Block): void {
    this.blocks.push(b, { ...b, x: -b.x, z: -b.z, yaw: b.yaw + PI });
  }

  /** A ring of iron plates that lean outwards, with a wide entrance at the angle `front` and two small doors. `foot` is how high it stands. */
  fort(x: number, z: number, front: number, foot = this.ground): void {
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * PI * 2;
      if (off(a, front) < 0.5 || off(a, front + 1.75) < 0.27 || off(a, front - 1.75) < 0.27) continue;
      // Behind the base it is lower, where a ramp leads over it.
      const h = off(a, front + PI) < 0.5 ? 1.1 : 2.8;
      this.put({ x: x + 28 * cos(a), z: z + 28 * sin(a), y: foot + h - 0.4, yaw: PI / 2 - a, size: [3.4, h, 0.5], look: 'metal', tilt: 0.14 });
    }
  }

  wall([a, b, c, d]: readonly number[], foot = this.ground): void {
    this.put({ x: (a + c) / 2, z: (b + d) / 2, y: foot + 1.2, yaw: atan2(-(d - b), c - a), size: [hypot(c - a, d - b) / 2, 2, 0.8], look: 'metal' });
  }

  /** An iron ramp with a sharp lip. The place is that of the lip, and `way` is the direction in which it throws people. */
  leap([x, z, way, long, half, h]: readonly number[]): void {
    const slope = atan2(h, long);
    this.put({ x: x - (long / 2) * cos(way), z: z + (long / 2) * sin(way), y: this.ground + h / 2 - 0.35, yaw: way + PI / 2, size: [half, 0.3, hypot(long, h) / 2], look: 'ramp', tilt: -slope });
    // The edge bends down, so that somebody who comes from the other side and falls short slides up over it.
    this.put({ x: x + 0.75 * cos(way), z: z - 0.75 * sin(way), y: this.ground + h - 0.95, yaw: way + PI / 2, size: [half, 0.3, 1.1], look: 'ramp', tilt: 0.8 });
  }

  /** A cliff all around, where `rim` reaches 3. The bank in front of it is there to ride on. */
  close(rim: (x: number, z: number) => number): void {
    const EDGE = 96;
    const at = (a: number): [number, number] => {
      let [near, far] = [100, 300];
      while (far - near > 0.05) {
        const r = (near + far) / 2;
        if (rim(r * cos(a), r * sin(a)) < 3) near = r;
        else far = r;
      }
      return [near * cos(a), near * sin(a)];
    };
    for (let i = 0; i < EDGE / 2; i++) {
      const [[a, b], [c, d]] = [at((i / EDGE) * PI * 2), at(((i + 1) / EDGE) * PI * 2)];
      this.put({ x: (a + c) / 2, z: (b + d) / 2, y: this.ground + 30, yaw: atan2(-(d - b), c - a), size: [hypot(c - a, d - b) / 2 + 0.6, 34, 0.6], look: 'cliff' });
    }
  }
}

/** Round hills, as x, z, radius and height. */
export type Hill = readonly [x: number, z: number, radius: number, height: number];
/** Ramps that stand on their own, as x, z, the way they throw people, length, half width, height, and how long the slope behind the lip is, 16 when left out. */
export type Kick = readonly [x: number, z: number, way: number, long: number, half: number, height: number, back?: number];

const smooth = (a: number, b: number, v: number): number => {
  const t = max(0, min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const hillsAt = (hills: readonly Hill[], x: number, z: number): number => hills.reduce((y, [a, b, r, h]) => y + h * (1 - smooth(0, 1, hypot(x - a, z - b) / r)), 0);
/** The height of the highest ramp here. Behind the lip a ramp slopes down, and gets flatter towards its foot, so that whoever comes from the other side drives over it. */
export function kicksAt(kicks: readonly Kick[], x: number, z: number): number {
  let y = 0;
  for (const [a, b, way, long, half, h, back = 16] of kicks) {
    const [along, side] = [(x - a) * cos(way) - (z - b) * sin(way), abs((x - a) * sin(way) + (z - b) * cos(way))];
    if (along < 0 || along > long + back) continue;
    // The lip goes on for a metre, or the ground, which has a corner every two metres, would cut it off.
    const up = along < long ? (along / long) ** 1.6 : (1 - max(0, along - long - 1) / (back - 1)) ** 2;
    y = max(y, h * up * (1 - smooth(half, half + 3, side)));
  }
  return y;
}
/** Whether nothing that stands here is in the way of a ramp: neither where people drive up, nor where they land, which is wider the further they fly. */
export const clear = (kicks: readonly Kick[], x: number, z: number): boolean => kicks.every(([a, b, way, long, half]) => {
  const [along, side] = [(x - a) * cos(way) - (z - b) * sin(way), abs((x - a) * sin(way) + (z - b) * cos(way))];
  return along < -20 || along > long + 48 || side > half + 4 + max(0, along - long * 0.6) * 0.17;
});
export const twice = <T extends { x: number; z: number; yaw?: number }>(list: T[]): T[] => list.flatMap((q) => [q, { ...q, x: -q.x, z: -q.z, ...(q.yaw === undefined ? {} : { yaw: q.yaw + PI }) }]);
