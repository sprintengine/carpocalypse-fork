import { clamp, fbm, lerp, smoothstep } from '../noise';
import { farOf } from './along';
import { byRails, HALF, RAIL_Y, SWAY } from './runawayroute';
import { runawayWays } from './runawayways';
import { MINE, mineEnds } from './runawayworks';
import { squares } from './squares';

let spots: ReturnType<typeof squares> | null = null;
/**
 * The points of all roads: where they are, half of their width, their height, and how much of the ridge over the mine there
 * is. A bridge says nothing about how high the ground is, so it has no height.
 */
function roads(): ReturnType<typeof squares> {
  const [from, to] = mineEnds();
  return squares(runawayWays().flatMap((w) => {
    const far = w.name === MINE.road ? farOf(w.points) : null;
    return w.points.map(([x, z, y], i) => {
      const deep = far ? smoothstep(from + 2, from + 8, far[i]) * smoothstep(to - 2, to - 8, far[i]) : 0;
      return [x, z, w.half, w.deck ? NaN : y, deep];
    });
  }));
}

/** One layer of rock above the other: broad ledges, and a steep wall between each of them and the next. `h` may be anything, and every layer is `each` metres thick. */
function ledges(h: number, each: number): number {
  const i = Math.floor(h / each);
  const t = h / each - i;
  return (i + t * 0.22 + smoothstep(0.66, 0.92, t) * 0.78) * each;
}

/** Red ground between the roads, with mesas on it, a level bed for the rails, and cliffs round everything. */
export function runawayLand(x: number, z: number): number {
  spots ??= roads();
  let edge = 60;
  let low = 60;
  let sum = 0;
  let all = 0;
  let mine = 60;
  let under = 0;
  const beside = spots(x, z);
  for (let i = 0; i < beside.length; i += 5) {
    const dx = beside[i] - x;
    const dz = beside[i + 1] - z;
    const d = Math.sqrt(dx * dx + dz * dz);
    const half = beside[i + 2];
    const y = beside[i + 3];
    edge = Math.min(edge, d - half);
    if (y !== y) continue;
    low = Math.min(low, d - half);
    if (beside[i + 4] > 0 && d < mine) {
      mine = d;
      under = beside[i + 4];
    }
    if (d > 62) continue;
    // A road fades out before it is out of sight, or there would be steps in the ground.
    const w = smoothstep(62, 44, d) / ((d + 3) * (d + 3) * (d + 3));
    sum += y * w;
    all += w;
  }
  const near = all > 1e-9 ? sum / all : RAIL_Y;
  // The land ends in walls, and mesas stand wherever there is room for them. Both are made of layers.
  const wild = fbm(x * 0.012 + 7, z * 0.012);
  const out = Math.max(Math.abs(z) / HALF[1], Math.abs(x) / HALF[0]) + fbm(x * 0.02 + 31, z * 0.02) * 0.05;
  const rim = smoothstep(16, 44, edge) * smoothstep(0.83, 0.97, out) * (34 + wild * 16);
  const mesa = smoothstep(15, 36, edge) * smoothstep(0.02, 0.42, wild) * 25;
  const rough = fbm(x * 0.09, z * 0.09);
  // The timber of the mine holds a ridge that reaches to its roof.
  const ridge = under * smoothstep(MINE.half + 0.4, MINE.half + 3.4, mine) * smoothstep(26, 9, mine) * (MINE.high + 0.6 + rough * 1.6);
  const ground = lerp(near, 13, smoothstep(30, 60, edge)) - 0.35 + smoothstep(1.5, 9, edge) * (1.2 + fbm(x * 0.03, z * 0.03) * 1.6) + ledges(Math.max(0, Math.max(rim, mesa) + rough * clamp(Math.max(rim, mesa), 0, 3)), 8.5) + ridge;
  if (Math.abs(z) > SWAY.wide + 12) return ground;
  // The bed stops where a road dives below the rails. A bridge of steel carries them there.
  const bed = smoothstep(9, 4, Math.abs(byRails(x, z)[1])) * smoothstep(4, 9, low);
  return lerp(ground, RAIL_Y - 0.2, bed);
}
