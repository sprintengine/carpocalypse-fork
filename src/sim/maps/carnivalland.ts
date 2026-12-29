import { fbm, lerp, smoothstep } from '../noise';
import { POND } from './carnivalroute';
import { carnivalWays } from './carnivalways';
import { squares } from './squares';

let spots: ReturnType<typeof squares> | null = null;
/** The points of all roads, with half of their width and their height. A road on stilts says nothing about how high the ground is, so it has no height. */
const roads = (): ReturnType<typeof squares> => squares(carnivalWays().flatMap((w) => w.points.map(([x, z, y]) => [x, z, w.half, w.deck ? NaN : y])));

/** Lawns between the roads, the duck pond, and dark hills round the whole fair. */
export function carnivalLand(x: number, z: number): number {
  spots ??= roads();
  let edge = 60;
  let sum = 0;
  let all = 0;
  const near = spots(x, z);
  for (let i = 0; i < near.length; i += 4) {
    const dx = near[i] - x;
    const dz = near[i + 1] - z;
    const d = Math.sqrt(dx * dx + dz * dz);
    edge = Math.min(edge, d - near[i + 2]);
    const y = near[i + 3];
    if (y !== y) continue;
    const w = 1 / ((d + 3) * (d + 3) * (d + 3));
    sum += y * w;
    all += w;
  }
  const lawn = lerp(all ? sum / all : 10, 11, smoothstep(30, 60, edge)) - 0.35 + smoothstep(1.5, 9, edge) * (1.1 + fbm(x * 0.03, z * 0.03));
  const rim = smoothstep(36, 60, edge) * smoothstep(190, 300, Math.max(Math.abs(z) * 1.2, Math.abs(x) * 0.76)) * 26;
  const pond = smoothstep(POND.r, POND.r - 9, Math.hypot(x - POND.x, (z - POND.z) * POND.flat)) * POND.deep;
  return lawn + rim * (0.8 + fbm(x * 0.02, z * 0.02) * 0.5) - pond;
}
