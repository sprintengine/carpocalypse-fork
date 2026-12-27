import { fbm, lerp, smoothstep } from '../noise';
import { byRails, HALF, RAIL_Y } from './runawayroute';
import { runawayWays } from './runawayways';

const CELL = 32;
type Spot = [x: number, z: number, half: number, y: number | null];
const key = (i: number, j: number): number => i * 1000 + j;

let spots: Map<number, Spot[]> | null = null;
/** The points of all roads by squares. A bridge says nothing about how high the ground is. */
function roads(): Map<number, Spot[]> {
  const map = new Map<number, Spot[]>();
  for (const w of runawayWays()) {
    for (const [x, z, y] of w.points) {
      const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
      const spot: Spot = [x, z, w.half, w.deck ? null : y];
      const list = map.get(k);
      if (list) list.push(spot);
      else map.set(k, [spot]);
    }
  }
  return map;
}

/** Red ground between the roads, with mesas on it, a level bed for the rails, and cliffs round everything. */
export function runawayLand(x: number, z: number): number {
  spots ??= roads();
  let [edge, sum, all] = [60, 0, 0];
  const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
  for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) for (const [a, b, half, y] of spots.get(key(i + u, j + v)) ?? []) {
    const d = Math.hypot(a - x, b - z);
    edge = Math.min(edge, d - half);
    if (y === null || d > 62) continue;
    // A road fades out before it is out of sight, or there would be steps in the ground.
    const w = smoothstep(62, 44, d) / (d + 3) ** 3;
    sum += y * w;
    all += w;
  }
  const near = all > 1e-9 ? sum / all : RAIL_Y;
  const rim = smoothstep(16, 40, edge) * smoothstep(0.86, 0.95, Math.max(Math.abs(z) / HALF[1], Math.abs(x) / HALF[0])) * 30;
  const mesa = smoothstep(18, 34, edge) * smoothstep(0.1, 0.35, fbm(x * 0.012 + 7, z * 0.012)) * 13;
  const ground = lerp(near, 13, smoothstep(30, 60, edge)) - 0.35 + smoothstep(1.5, 9, edge) * (1.2 + fbm(x * 0.03, z * 0.03) * 1.6) + rim * (0.8 + fbm(x * 0.02, z * 0.02) * 0.5) + mesa;
  // The bed stops where a road dives below the rails. A bridge of steel carries them there.
  const bed = smoothstep(9, 4, Math.abs(byRails(x, z)[1])) * smoothstep(4, 9, edge);
  return lerp(ground, RAIL_Y - 0.2, bed);
}
