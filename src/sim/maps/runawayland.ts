import { clamp, fbm, lerp, smoothstep } from '../noise';
import { farOf } from './along';
import { byRails, HALF, RAIL_Y } from './runawayroute';
import { runawayWays } from './runawayways';
import { MINE, mineEnds } from './runawayworks';

const CELL = 32;
/** `deep` is how much of the ridge over the mine there is. */
type Spot = [x: number, z: number, half: number, y: number | null, deep: number];
const key = (i: number, j: number): number => i * 1000 + j;

let spots: Map<number, Spot[]> | null = null;
/** The points of all roads by squares. A bridge says nothing about how high the ground is. */
function roads(): Map<number, Spot[]> {
  const map = new Map<number, Spot[]>();
  const [from, to] = mineEnds();
  for (const w of runawayWays()) {
    const far = w.name === MINE.road ? farOf(w.points) : null;
    for (const [i, [x, z, y]] of w.points.entries()) {
      const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
      const deep = far ? smoothstep(from + 2, from + 8, far[i]) * smoothstep(to - 2, to - 8, far[i]) : 0;
      const spot: Spot = [x, z, w.half, w.deck ? null : y, deep];
      const list = map.get(k);
      if (list) list.push(spot);
      else map.set(k, [spot]);
    }
  }
  return map;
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
  let [edge, low, sum, all, mine, under] = [60, 60, 0, 0, 60, 0];
  const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
  for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) for (const [a, b, half, y, deep] of spots.get(key(i + u, j + v)) ?? []) {
    const d = Math.hypot(a - x, b - z);
    edge = Math.min(edge, d - half);
    if (y === null) continue;
    low = Math.min(low, d - half);
    if (deep > 0 && d < mine) [mine, under] = [d, deep];
    if (d > 62) continue;
    // A road fades out before it is out of sight, or there would be steps in the ground.
    const w = smoothstep(62, 44, d) / (d + 3) ** 3;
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
  // The bed stops where a road dives below the rails. A bridge of steel carries them there.
  const bed = smoothstep(9, 4, Math.abs(byRails(x, z)[1])) * smoothstep(4, 9, low);
  return lerp(ground, RAIL_Y - 0.2, bed);
}
