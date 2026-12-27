import { fbm, lerp, smoothstep } from '../noise';
import { POND } from './carnivalroute';
import { carnivalWays } from './carnivalways';

const CELL = 32;
type Spot = [x: number, z: number, half: number, y: number | null];
const key = (i: number, j: number): number => i * 1000 + j;

let spots: Map<number, Spot[]> | null = null;
/** The points of all roads by squares. A road on stilts says nothing about how high the ground is. */
function roads(): Map<number, Spot[]> {
  const map = new Map<number, Spot[]>();
  for (const w of carnivalWays()) {
    for (const [x, z, y] of w.points) {
      const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
      const list = map.get(k);
      const spot: Spot = [x, z, w.half, w.deck ? null : y];
      if (list) list.push(spot);
      else map.set(k, [spot]);
    }
  }
  return map;
}

/** Lawns between the roads, the duck pond, and dark hills round the whole fair. */
export function carnivalLand(x: number, z: number): number {
  spots ??= roads();
  let [edge, sum, all] = [60, 0, 0];
  const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
  for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) for (const [a, b, half, y] of spots.get(key(i + u, j + v)) ?? []) {
    const d = Math.hypot(a - x, b - z);
    edge = Math.min(edge, d - half);
    if (y === null) continue;
    const w = 1 / (d + 3) ** 3;
    sum += y * w;
    all += w;
  }
  const lawn = lerp(all ? sum / all : 10, 11, smoothstep(30, 60, edge)) - 0.35 + smoothstep(1.5, 9, edge) * (1.1 + fbm(x * 0.03, z * 0.03));
  const rim = smoothstep(36, 60, edge) * smoothstep(190, 300, Math.max(Math.abs(z) * 1.2, Math.abs(x) * 0.76)) * 26;
  const pond = smoothstep(POND.r, POND.r - 9, Math.hypot(x - POND.x, (z - POND.z) * POND.flat)) * POND.deep;
  return lawn + rim * (0.8 + fbm(x * 0.02, z * 0.02) * 0.5) - pond;
}
