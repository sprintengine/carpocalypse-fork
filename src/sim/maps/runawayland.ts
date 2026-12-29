import { clamp, fbm, lerp, smoothstep } from '../noise';
import { farOf } from './along';
import { carve, inGorge, toRiver } from './runawaygorge';
import { byRails, HALF, onRails, RAIL_Y, railLength, SWAY } from './runawayroute';
import { runawayWays } from './runawayways';
import { MINE, mineEnds } from './runawayworks';
import { squares } from './squares';

let spots: ReturnType<typeof squares> | null = null;
/**
 * The points of all roads and of the rails: where they are, half of their width, their height, and how much of the ridge over
 * the mine there is. A bridge, a hole, and a road in the gorge say nothing about how high the ground beside them is, so they
 * have no height.
 */
function roads(): ReturnType<typeof squares> {
  const [from, to] = mineEnds();
  const all = runawayWays().flatMap((w) => {
    const far = farOf(w.points);
    const gaps = [...(w.gap ? [w.gap] : []), ...(w.gaps ?? [])];
    return w.points.map(([x, z, y], i) => {
      const d = far[i];
      const free = (w.deck && d > w.deck[0] && d < w.deck[1]) || gaps.some((g) => g.slope === undefined && d > g.d && d < g.d + g.length);
      const deep = w.name === MINE.road ? smoothstep(from + 2, from + 8, d) * smoothstep(to - 2, to - 8, d) : 0;
      return [x, z, w.half, free || (y < RAIL_Y - 0.5 && inGorge(x, z, 2)) ? NaN : y, deep];
    });
  });
  for (let u = 0; u < railLength(); u += 4) { const { x, z } = onRails(u); if (!inGorge(x, z)) all.push([x, z, 2, RAIL_Y, 0]); }
  return squares(all);
}

/** One layer of rock above the other: broad ledges, and a steep wall between each of them and the next. `h` may be anything, and every layer is `each` metres thick. */
function ledges(h: number, each: number): number {
  const i = Math.floor(h / each);
  const t = h / each - i;
  return (i + t * 0.22 + smoothstep(0.66, 0.92, t) * 0.78) * each;
}

/** Walls of rock between two parts of the lap that come close to each other, so that nobody drives straight across, and round the slot canyon. Each goes from one place to another one. */
const WALLS: readonly (readonly [ax: number, az: number, bx: number, bz: number])[] = [[-278, 155, -200, 155], [73, -76, 73, -22], [88, 120, 134, 120], [114, 82, 140, 80], [140, 80, 165, 62], [165, 62, 235, 62], [262, -108, 273, -136], [309, -135, 309, -188], [307, -194, 74, -194], [194, -169, 194, -190]];
/** How far a place is from the middle of a wall. */
function off([ax, az, bx, bz]: (typeof WALLS)[number], x: number, z: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

/** Red ground between the roads, with mesas on it, a level bed for the rails, a gorge with a river, and cliffs round everything. */
export function runawayLand(x: number, z: number): number {
  spots ??= roads();
  const beside = spots(x, z);
  /** The ground beside a road is as high as the lowest one that is so near, so a road above another one lies on the edge of a cliff. */
  let low = Infinity;
  for (let i = 0; i < beside.length; i += 5) {
    const [dx, dz, y] = [beside[i] - x, beside[i + 1] - z, beside[i + 3]];
    if (y < low && dx * dx + dz * dz < FOOT.to * FOOT.to) low = y;
  }
  let edge = 60;
  let sum = 0;
  let all = 0;
  let mine = 60;
  let under = 0;
  for (let i = 0; i < beside.length; i += 5) {
    const dx = beside[i] - x;
    const dz = beside[i + 1] - z;
    const d = Math.sqrt(dx * dx + dz * dz);
    const half = beside[i + 2];
    const y = beside[i + 3];
    edge = Math.min(edge, d - half);
    if (y !== y) continue;
    if (beside[i + 4] > 0 && d < mine) {
      mine = d;
      under = beside[i + 4];
    }
    if (d > 62) continue;
    // A road fades out before it is out of sight, or there would be steps in the ground.
    const w = (smoothstep(62, 44, d) * (1 + smoothstep(FOOT.to, FOOT.from, d) * Math.exp(Math.min(14, 14 - (y - low) * 1.5)))) / ((d + 3) * (d + 3) * (d + 3));
    sum += y * w;
    all += w;
  }
  const near = all > 1e-9 ? sum / all : RAIL_Y;
  // The land ends in walls, and mesas stand wherever there is room for them. Both are made of layers.
  const wild = fbm(x * 0.012 + 7, z * 0.012);
  const out = Math.max(Math.abs(z) / HALF[1], Math.abs(x) / HALF[0]) + fbm(x * 0.02 + 31, z * 0.02) * 0.05;
  const rim = smoothstep(16, 44, edge) * smoothstep(0.83, 0.97, out) * (34 + wild * 16);
  const mesa = smoothstep(15, 36, edge) * smoothstep(0.02, 0.42, wild) * 25 * smoothstep(8, 40, toRiver(x, z)[0] - toRiver(x, z)[1]);
  const wall = Math.max(...WALLS.map((w) => smoothstep(9, 4, off(w, x, z)))) * smoothstep(2.5, 8, edge) * 15;
  const high = Math.max(rim, mesa, wall);
  const rough = fbm(x * 0.09, z * 0.09);
  // The timber of the mine holds a ridge that reaches to its roof.
  const ridge = under * smoothstep(MINE.half + 0.4, MINE.half + 3.4, mine) * smoothstep(26, 9, mine) * (MINE.high + 0.6 + rough * 1.6);
  const ground = lerp(near, RAIL_Y + 2, smoothstep(34, 60, edge)) - 0.35 + smoothstep(1.5, 9, edge) * (0.8 + fbm(x * 0.03, z * 0.03) * 1.6) + ledges(Math.max(0, high + rough * clamp(high, 0, 3)), 8.5) + ridge;
  // The bed of the rails stops at the gorge, and a bridge of steel carries them there.
  const bed = Math.abs(z) > SWAY.wide + 12 ? 0 : smoothstep(9, 4, Math.abs(byRails(x, z)[1]));
  return carve(x, z, lerp(ground, RAIL_Y - 0.2, bed));
}
/** A lower road counts up to here for how high the ground is, and less from `from` on, in metres from its middle. */
const FOOT = { from: 20, to: 31 };
