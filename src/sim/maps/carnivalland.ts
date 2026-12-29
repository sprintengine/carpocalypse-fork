import { fbm, smoothstep } from '../noise';
import { LOW, POND } from './carnivalroute';
import { carnivalWays } from './carnivalways';
import { squares } from './squares';

let spots: ReturnType<typeof squares> | null = null;
/** The points of all roads, with half of their width. */
const roads = (): ReturnType<typeof squares> => squares(carnivalWays().flatMap((w) => w.points.map(([x, z]) => [x, z, w.half])));

/** Lawns between the roads, the duck pond, and dark hills round the whole fair. */
export function carnivalLand(x: number, z: number): number {
  spots ??= roads();
  let edge = 60;
  const near = spots(x, z);
  for (let i = 0; i < near.length; i += 3) {
    const [dx, dz] = [near[i] - x, near[i + 1] - z];
    edge = Math.min(edge, Math.sqrt(dx * dx + dz * dz) - near[i + 2]);
  }
  const lawn = LOW - 0.35 + smoothstep(1.5, 9, edge) * (0.7 + fbm(x * 0.03, z * 0.03));
  const rim = smoothstep(36, 60, edge) * smoothstep(190, 300, Math.max(Math.abs(z) * 1.2, Math.abs(x) * 0.76)) * 26;
  const pond = smoothstep(POND.r, POND.r - 9, Math.hypot(x - POND.x, (z - POND.z) * POND.flat)) * POND.deep;
  return lawn + rim * (0.8 + fbm(x * 0.02, z * 0.02) * 0.5) - pond;
}
