import type * as THREE from 'three';
import { FLOOR } from '../sim/maps/scrapyard';
import { BOX, CAR, isPile, PILES } from '../sim/maps/scraps';
import type { Prop } from '../sim/props';
import type { Track } from '../sim/track';
import { SUN_DIR, type Shade } from './rock';
import { buildPiles, scrapMaterial } from './scrap';
import { buildGoal } from './scrapgoal';
import { buildLandmarks } from './scrapmarks';

/** What is drawn here. The usual batches draw the rest, because those things have to vanish when somebody hits them. */
export const OWN = [...Object.keys(PILES), 'washer', 'press', 'exit', 'tank', 'crane', 'portal', 'shelter'];

/** How much of the sun gets past the piles, for each corner of the ground. The live shadows cover only what is near, and people see the long ones from far away. */
export function scrapShade(track: Track, props: Prop[]): { sun: Float32Array; sky: Float32Array } {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const top = new Float32Array(track.heights.length).fill(-Infinity);
  const corner = (x: number, z: number): number => {
    const [i, j] = [Math.round((x + halfX) / cell), Math.round((z + halfZ) / cell)];
    return i < 0 || j < 0 || i > nx || j > nz ? -1 : i * (nz + 1) + j;
  };
  for (const p of props) {
    if (!isPile(p.kind)) continue;
    const size = p.kind.startsWith('box') ? BOX : CAR;
    for (let d = -size.long; d <= size.long; d += 1) for (const w of [-size.wide * 0.6, size.wide * 0.6]) {
      const k = corner(p.x + Math.sin(p.yaw) * d + Math.cos(p.yaw) * w, p.z + Math.cos(p.yaw) * d - Math.sin(p.yaw) * w);
      if (k >= 0) top[k] = Math.max(top[k], p.y + size.high * PILES[p.kind]);
    }
  }
  const flat = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  const [dx, dz, up] = [SUN_DIR.x / flat, SUN_DIR.z / flat, SUN_DIR.y / flat];
  const sun = new Float32Array(top.length);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const k = i * (nz + 1) + j;
    let open = 1;
    for (let d = 1.5; d < 16 && open > 0; d += 1.5) {
      const q = corner(i * cell - halfX + dx * d, j * cell - halfZ + dz * d);
      if (q >= 0) open = Math.min(open, 0.5 + (track.heights[k] + d * up - top[q]) / (0.6 + d * 0.06));
    }
    sun[k] = Math.max(0, open);
  }
  return { sun, sky: new Float32Array(top.length).fill(1) };
}

/** The piles, the landmarks and the evacuation zone. `piles` are batches that can be left out where they are far away. */
export function scrapThings(props: Prop[], shade: Shade, phone: boolean): { piles: THREE.InstancedMesh[]; add: THREE.Object3D[]; glow: THREE.Object3D[]; tick: (t: number) => void } {
  const material = scrapMaterial();
  const piles = buildPiles(props, shade, material, phone);
  const marks = buildLandmarks(props, FLOOR, material, phone);
  const goal = buildGoal(props, FLOOR, material, phone);
  return {
    piles, add: [...piles, ...marks.add, ...goal.add], glow: goal.glow,
    tick: (t) => {
      marks.tick(t);
      goal.tick(t);
    },
  };
}
