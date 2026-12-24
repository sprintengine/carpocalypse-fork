import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import type { Livery } from './livery';
import { axles, barredTail, DARK, IRON, lamp, lightBar, PIPE, skull, spike } from './parts';

/** A heavy hauler behind a plough, with a skull on its face and an armoured bed full of fuel. */
export function truck(look: Livery): Kit {
  const k = new Kit(true);
  const { paint, trim } = look;
  axles(k, 'truck', 0.6);
  k.box([1.2, 0.26, 4.5], [0, 0.06, 0], '#2a2726', 'matte', [0, 0, 0], 0);

  // The long bonnet.
  const bonnet: XYZ[][] = [
    [[0.8, 0.3, 0.6], [0.88, 0.72, 0.6], [0.72, 1.14, 0.6], [0.24, 1.22, 0.6], [0, 1.22, 0.6]],
    [[0.72, 0.28, 1.6], [0.78, 0.7, 1.6], [0.64, 1.06, 1.6], [0.24, 1.14, 1.6], [0, 1.14, 1.6]],
    [[0.62, 0.24, 2.36], [0.66, 0.66, 2.38], [0.56, 0.98, 2.34], [0.24, 1.05, 2.34], [0, 1.05, 2.34]],
  ];
  k.hull(bonnet, [IRON, null, null, null], [1], 'iron');
  k.hull(bonnet, [null, paint, paint, trim], [1]);
  // The cab: steep sides and a low armoured roof.
  const cab: XYZ[][] = [
    [[0.94, 0.02, -0.76], [1.0, 0.66, -0.76], [0.96, 1.14, -0.76]],
    [[0.94, 0.02, 0.66], [1.0, 0.66, 0.66], [0.92, 1.12, 0.66]],
  ];
  k.hull(cab, [IRON, null], [], 'iron');
  k.hull(cab, [null, paint]);
  const roof: XYZ[][] = [
    [[0.96, 1.14, -0.76], [0.8, 1.68, -0.7], [0.72, 1.8, -0.66], [0.24, 1.84, -0.66], [0, 1.84, -0.66]],
    [[0.94, 1.13, -0.42], [0.8, 1.68, -0.42], [0.72, 1.8, -0.42], [0.24, 1.84, -0.42], [0, 1.84, -0.42]],
    [[0.93, 1.12, 0.36], [0.78, 1.66, 0.14], [0.7, 1.77, 0.12], [0.24, 1.81, 0.14], [0, 1.81, 0.14]],
  ];
  k.hull([roof[0], roof[1]], [paint, null, null, null]);
  k.hull(roof, [null, paint, paint, trim], [1]);
  // Dark glass behind steel plates.
  k.profile([[-0.68, 1.1], [0.6, 1.1], [0.16, 1.72], [-0.62, 1.74]], 1.54, '#160d0a', 'glass', 0, 0.02);
  for (const [y, z] of [[1.22, 0.54], [1.62, 0.25]]) k.plate([1.62, 0.13, 0.04], [0, y, z], IRON, 'iron', [-0.62, 0, 0]);
  for (const x of [-0.78, -0.27, 0.27, 0.78]) k.plate([0.07, 0.68, 0.045], [x, 1.42, 0.4], IRON, 'iron', [-0.62, 0, 0]);
  k.plate([1.66, 0.7, 0.05], [0, 1.44, -0.74], IRON, 'iron');
  k.plate([1.0, 0.16, 0.06], [0, 1.52, -0.75], '#080808', 'matte');

  for (const x of [-1, 1]) {
    // A sheet with a slot over each side window, and a stripe on the door.
    k.plate([0.04, 0.4, 0.72], [x * 0.91, 1.36, -0.08], IRON, 'iron', [0, 0, x * 0.28]);
    k.plate([0.05, 0.09, 0.5], [x * 0.915, 1.4, -0.1], '#080808', 'matte', [0, 0, x * 0.28]);
    k.plate([0.04, 0.16, 1.24], [x * 0.99, 0.86, -0.05], trim, 'paint', [0, 0, x * 0.1]);
    k.plate([0.05, 0.42, 1.0], [x * 1.0, 0.34, -0.05], '#6b625b', 'iron', [0, 0, x * -0.08]);
    k.plate([0.24, 0.3, 0.06], [x * 1.16, 1.24, 0.66], DARK, 'iron');
    k.tube([[x * 0.92, 1.12, 0.62], [x * 1.12, 1.2, 0.64]], 0.022, DARK);
    // Mudguards made of three flat sheets each.
    for (const [z, d] of [[1.62, 1], [-1.62, -1]]) {
      const lip: [number, number][] = [[z + d * 0.96, 0.24], [z + d * 0.62, 0.68], [z - d * 0.5, 0.72], [z - d * 0.86, 0.36]];
      for (let i = 0; i < 3; i++) {
        const [[za, ya], [zb, yb]] = [lip[i], lip[i + 1]];
        k.plate([0.68, 0.045, Math.hypot(zb - za, yb - ya) + 0.03], [x * 1.16, (ya + yb) / 2, (za + zb) / 2], IRON, 'iron', [-Math.atan2((yb - ya) * Math.sign(zb - za), Math.abs(zb - za)), 0, 0]);
      }
      k.plate([0.04, 0.13, 1.14], [x * 1.5, 0.66, z - d * -0.06], d > 0 ? paint : IRON, d > 0 ? 'paint' : 'iron');
    }
    // Two tall stacks on each side, with fire inside.
    for (const [z, y] of [[-0.88, 2.16], [-1.06, 2.02]]) {
      k.cyl(0.075, y - 0.6, [x * 0.94, (y + 0.6) / 2, z], '#6b5f55', 'iron', [0, 0, 0], 10);
      k.cyl(0.1, 0.55, [x * 0.94, 1.34, z], '#8b8580', 'metal', [0, 0, 0], 10);
      k.cyl(0.06, 0.02, [x * 0.94, y + 0.005, z], '#ff6a1a', 'glow', [0, 0, 0], 10);
    }
    // The bed: armoured walls that lean outwards, with spikes on top.
    k.sheet(...(x > 0
      ? [[0.98, 0.5, -1.14], [0.98, 0.5, -2.42], [1.08, 1.16, -2.46], [1.08, 1.16, -1.14]]
      : [[-0.98, 0.5, -2.42], [-0.98, 0.5, -1.14], [-1.08, 1.16, -1.14], [-1.08, 1.16, -2.46]]) as [XYZ, XYZ, XYZ, XYZ], paint, 'paint', true);
    k.plate([0.04, 0.3, 0.9], [x * 1.055, 0.86, -1.78], '#6b625b', 'iron', [0, 0, x * -0.15]);
    k.tube([[x * 1.08, 1.17, -1.14], [x * 1.08, 1.17, -2.46]], 0.04, PIPE, 'iron');
    for (const z of [-1.3, -1.6, -1.9, -2.2]) spike(k, [x * 1.08, 1.18, z], 0.24, [0, 0, x * -0.35]);
    barredTail(k, x * 0.82, 0.82, -2.48, 0.2, 0.36);
    // Fuel drums.
    for (const z of [-1.44, -2.04]) {
      k.cyl(0.26, 0.74, [x * 0.42, 0.88, z], x > 0 === z > -1.7 ? '#7d2418' : '#4d4f36', 'iron', [0, 0, 0], 14);
      for (const y of [0.72, 1.04]) k.add(new THREE.TorusGeometry(0.262, 0.016, 5, 16), '#2f2b28', 'iron', mat([x * 0.42, y, z], [Math.PI / 2, 0, 0]));
    }
    // Lamps, and the arms of the plough.
    k.plate([0.3, 0.24, 0.1], [x * 0.84, 0.86, 2.3], '#171616', 'iron');
    lamp(k, 0.1, [x * 0.84, 0.86, 2.37]);
    k.box([0.12, 0.16, 0.6], [x * 0.5, 0.12, 2.36], '#3a3431', 'iron', [0, 0, 0], 0);
    k.sheet(...(x > 0
      ? [[0, 0.5, 2.86], [0, -0.22, 2.98], [1.24, -0.18, 2.5], [1.24, 0.38, 2.42]]
      : [[0, -0.22, 2.98], [0, 0.5, 2.86], [-1.24, 0.38, 2.42], [-1.24, -0.18, 2.5]]) as [XYZ, XYZ, XYZ, XYZ], IRON, 'iron', true);
    for (const t of [0.12, 0.4, 0.68, 0.94]) k.tube([[x * 1.24 * t, 0.49 - 0.12 * t, 2.87 - 0.44 * t], [x * 1.24 * t, -0.21, 2.99 - 0.47 * t]], 0.032, '#6b625b', 'iron');
    for (const t of [0.25, 0.6, 0.95]) spike(k, [x * 1.24 * t, 0.46 - 0.1 * t, 2.86 - 0.44 * t], 0.24, [0.6, 0, 0]);
  }
  // Floor of the bed, tailgate and bumper.
  k.box([1.94, 0.08, 1.34], [0, 0.5, -1.78], '#252322', 'matte', [0, 0, 0], 0);
  k.plate([2.06, 0.62, 0.06], [0, 0.82, -2.45], paint, 'paint');
  k.plate([0.9, 0.5, 0.07], [0, 0.82, -2.46], IRON, 'iron');
  skull(k, [0, 0.86, -2.5], 0.46, -1);
  k.tube([[-1.02, 1.17, -2.46], [1.02, 1.17, -2.46]], 0.04, PIPE, 'iron');
  k.plate([2.12, 0.26, 0.2], [0, 0.24, -2.52], IRON, 'iron');
  // Warning stripes on the bumper.
  for (let i = -3; i <= 3; i++) k.plate([0.14, 0.262, 0.205], [i * 0.3, 0.24, -2.52], trim, 'paint');
  for (const x of [-0.6, 0.6]) k.add(new THREE.TorusGeometry(0.1, 0.028, 5, 12), '#8b837b', 'metal', mat([x, 0.1, -2.64], [0, Math.PI / 2, 0]));
  // The face.
  k.sheet([0.6, 0.99, 2.35], [-0.6, 0.99, 2.35], [-0.66, 0.24, 2.38], [0.66, 0.24, 2.38], '#131212', 'iron');
  for (let i = -5; i <= 5; i++) k.box([0.035, 0.66, 0.03], [i * 0.11, 0.64, 2.39], '#8b8580', 'metal', [0, 0, 0], 0);
  skull(k, [0, 0.74, 2.45], 0.6);
  lightBar(k, 1.97, 0.06, [-0.57, -0.19, 0.19, 0.57], 0.125);
  // The blower on the bonnet.
  k.plate([0.52, 0.12, 0.6], [0, 1.18, 1.5], IRON, 'iron', [0.09, 0, 0]);
  k.box([0.36, 0.2, 0.5], [0, 1.32, 1.5], '#8d8a86', 'metal', [0.09, 0, 0], 0.04);
  k.plate([0.42, 0.13, 0.34], [0, 1.47, 1.48], paint, 'paint', [0.09, 0, 0]);
  k.plate([0.35, 0.085, 0.02], [0, 1.46, 1.655], '#0a0a0a', 'matte', [0.09, 0, 0]);
  return k;
}
