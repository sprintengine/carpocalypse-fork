import { fbm, lerp, smoothstep } from '../noise';
import { LOW, POND, TOP } from './carnivalroute';
import { carnivalWays } from './carnivalways';
import type { XZ } from './lapline';

const CELL = 32;
type Spot = [x: number, z: number, half: number];
const key = (i: number, j: number): number => i * 1000 + j;

let spots: Map<number, Spot[]> | null = null;
/** The points of all roads by squares. */
function roads(): Map<number, Spot[]> {
  const map = new Map<number, Spot[]>();
  for (const w of carnivalWays()) for (const [x, z] of w.points) {
    const k = key(Math.floor(x / CELL), Math.floor(z / CELL));
    const list = map.get(k);
    if (list) list.push([x, z, w.half]);
    else map.set(k, [[x, z, w.half]]);
  }
  return map;
}

/** The edge of the hill. Its west side runs along the middle of the narrow road up, so that one side of that road is a wall and the other one a drop. */
const HILL: readonly XZ[] = [
  [212, 124], [207, 111], [184, 97], [187, 64], [214, 44], [228, 16], [222, -26], [222, -54], [238, -72], [260, -80], [268, -94], [268, -120], [300, -122], [332, -40], [322, 60], [300, 98], [262, 114], [240, 118],
];
/** How far a place is inside the edge of the hill. It is negative outside. */
function inside(x: number, z: number): number {
  let [near, within] = [Infinity, false];
  HILL.forEach(([ax, az], i) => {
    const [bx, bz] = HILL[(i + 1) % HILL.length];
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    near = Math.min(near, Math.hypot(ax + dx * t - x, az + dz * t - z));
    if (az > z !== bz > z && x < ax + (dx * (z - az)) / dz) within = !within;
  });
  return within ? near : -near;
}

/** Lawns between the roads, a hill with steep sides, the duck pond, and dark hills round the whole fair. */
export function carnivalLand(x: number, z: number): number {
  spots ??= roads();
  let edge = 60;
  const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
  for (let u = -2; u <= 2; u++) for (let v = -2; v <= 2; v++) for (const [a, b, half] of spots.get(key(i + u, j + v)) ?? []) edge = Math.min(edge, Math.hypot(a - x, b - z) - half);
  // Whoever comes too fast to the hairpin on the way up rolls out onto a lawn beside it, and inside it is a slope.
  const lawnBeside = Math.max(5 * smoothstep(32, 24, Math.hypot(x - 278, z - 134)) * smoothstep(268, 280, x), lerp(6.5, 2.5, smoothstep(120, 148, z)) * smoothstep(114, 118, z) * smoothstep(152, 148, z) * smoothstep(236, 242, x) * smoothstep(292, 286, x));
  // Its south end is lower, because the road is still on its way up there.
  const top = lerp(TOP, 17, smoothstep(30, 110, z));
  const lawn = Math.max(LOW + lawnBeside, lerp(LOW, top, smoothstep(-2.5, 2.5, inside(x, z)))) - 0.35 + smoothstep(1.5, 9, edge) * (0.7 + fbm(x * 0.03, z * 0.03));
  const rim = smoothstep(36, 60, edge) * smoothstep(190, 300, Math.max(Math.abs(z) * 1.2, Math.abs(x) * 0.76)) * 26;
  const pond = smoothstep(POND.r, POND.r - 9, Math.hypot(x - POND.x, (z - POND.z) * POND.flat)) * POND.deep;
  return lawn + rim * (0.8 + fbm(x * 0.02, z * 0.02) * 0.5) - pond;
}
