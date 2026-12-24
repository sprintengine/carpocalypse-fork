import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import type { Livery } from './livery';
import { coilover, DARK, IRON, PIPE, skull, spike } from './parts';

/** A low motorbike built round a big V-twin, with armour on its flanks. */
export function bike(look: Livery): Kit {
  const k = new Kit(true);
  const { paint, trim } = look;
  // Frame.
  for (const x of [-0.09, 0.09]) k.tube([[x * 0.4, 0.66, 0.46], [x, 0.36, 0.34], [x, -0.18, 0.3], [x, -0.2, -0.3], [x, 0.42, -0.42]], 0.028, PIPE, 'iron', 0.08);
  // The engine: two finned cylinders in a V on a round case.
  k.cyl(0.17, 0.26, [0, -0.02, -0.04], '#55504b', 'iron', [0, 0, Math.PI / 2], 14);
  k.cyl(0.13, 0.32, [0, -0.02, -0.04], '#8b8580', 'metal', [0, 0, Math.PI / 2], 12);
  k.cyl(0.11, 0.3, [0, -0.04, -0.26], IRON, 'iron', [0, 0, Math.PI / 2], 12);
  for (const lean of [0.42, -0.42]) {
    const m = mat([0, 0.02, -0.02], [lean, 0, 0]);
    k.add(new THREE.CylinderGeometry(0.085, 0.085, 0.36, 10), '#3a3634', 'iron', m.clone().multiply(mat([0, 0.22, 0])));
    for (let i = 0; i < 6; i++) k.add(new THREE.CylinderGeometry(0.118, 0.118, 0.014, 12), '#8b8580', 'metal', m.clone().multiply(mat([0, 0.13 + i * 0.038, 0])));
    k.add(new THREE.BoxGeometry(0.2, 0.08, 0.17), '#a39c94', 'metal', m.clone().multiply(mat([0, 0.39, 0])));
  }
  // Two exhausts on the right and one on the left, all open at the end and hot inside.
  const pipe = (pts: XYZ[]): void => {
    k.tube(pts, 0.04, '#6b5f55', 'iron', 0.08);
    const [x, y, z] = pts[pts.length - 1];
    k.cyl(0.055, 0.34, [x, y - 0.045, z + 0.16], '#8b8580', 'metal', [-1.3, 0, 0], 10);
    k.cyl(0.036, 0.012, [x, y + 0.002, z - 0.012], '#ff6a1a', 'glow', [-1.3, 0, 0], 10);
  };
  pipe([[-0.1, 0.24, 0.16], [-0.2, 0.1, 0.24], [-0.21, -0.12, 0], [-0.21, 0.06, -0.86]]);
  pipe([[-0.1, 0.24, -0.12], [-0.21, 0.14, -0.1], [-0.21, 0.06, -0.3], [-0.21, 0.2, -0.86]]);
  pipe([[0.1, 0.24, 0.16], [0.2, 0.1, 0.24], [0.21, -0.12, 0], [0.21, 0.1, -0.86]]);
  // Swing arm, chain and springs.
  for (const x of [-0.155, 0.155]) {
    k.box([0.045, 0.09, 0.6], [x, -0.24, -0.48], IRON, 'iron', [-0.1, 0, 0], 0.02);
    coilover(k, [x, -0.24, -0.62], [x * 0.8, 0.42, -0.44]);
  }
  k.box([0.02, 0.05, 0.66], [0.185, -0.17, -0.44], '#2f2b28', 'iron', [-0.1, 0, 0], 0);

  // Tank, with a stripe down the middle, and flat plates on the knees.
  const tank: XYZ[][] = [
    [[0.1, 0.44, -0.02], [0.13, 0.56, -0.04], [0.045, 0.68, -0.04], [0, 0.69, -0.04]],
    [[0.15, 0.42, 0.22], [0.19, 0.58, 0.22], [0.05, 0.76, 0.2], [0, 0.77, 0.2]],
    [[0.09, 0.5, 0.48], [0.12, 0.6, 0.48], [0.045, 0.72, 0.44], [0, 0.73, 0.44]],
  ];
  k.hull(tank, [IRON, null, null], [], 'iron');
  k.hull(tank, [null, paint, trim]);
  k.cyl(0.04, 0.03, [0, 0.77, 0.26], '#a39c94', 'metal', [0, 0, 0], 8);
  // Seat, and a tail that ends in a skull.
  k.box([0.24, 0.1, 0.52], [0, 0.6, -0.3], '#171515', 'matte', [0.05, 0, 0], 0.045);
  k.hull([
    [[0.13, 0.62, -1.06], [0.1, 0.74, -1.08], [0, 0.76, -1.08]],
    [[0.17, 0.42, -0.66], [0.13, 0.64, -0.68], [0, 0.67, -0.68]],
    [[0.14, 0.4, -0.36], [0.12, 0.58, -0.36], [0, 0.6, -0.36]],
  ], [paint, trim]);
  k.sheet([-0.1, 0.74, -1.08], [0.1, 0.74, -1.08], [0.13, 0.62, -1.06], [-0.13, 0.62, -1.06], IRON, 'iron');
  k.box([0.17, 0.045, 0.02], [0, 0.71, -1.09], '#ff1d10', 'glow', [0, 0, 0], 0);
  skull(k, [0, 0.55, -1.0], 0.2, -1);
  for (const x of [-1, 1]) {
    // Plates over the back wheel, with spikes.
    k.plate([0.02, 0.24, 0.4], [x * 0.2, 0.4, -0.62], IRON, 'iron', [0.15, 0, x * -0.08]);
    k.plate([0.024, 0.08, 0.34], [x * 0.203, 0.44, -0.62], paint, 'paint', [0.15, 0, x * -0.08]);
    for (const z of [-0.5, -0.74]) spike(k, [x * 0.21, 0.36, z], 0.13, [0, 0, x * -Math.PI / 2]);
    // Radiator guards and footrests.
    k.plate([0.02, 0.26, 0.2], [x * 0.16, 0.36, 0.38], IRON, 'iron', [0.3, x * 0.3, 0]);
    k.box([0.18, 0.035, 0.09], [x * 0.24, -0.1, -0.1], '#3a3634', 'iron', [0, 0, 0], 0);
  }
  return k;
}

/** The forks, bars and mask, which turn with the steering. */
export function bikeFront(look: Livery): Kit {
  const k = new Kit(true);
  const { paint, trim } = look;
  // The origin is the middle of the front wheel, and the forks lean back from it.
  for (const x of [-0.17, 0.17]) {
    k.cyl(0.036, 0.62, [x, 0.3, -0.09], '#a39c94', 'metal', [-0.32, 0, 0], 8);
    k.cyl(0.054, 0.54, [x, 0.74, -0.235], IRON, 'iron', [-0.32, 0, 0], 8);
  }
  for (const [y, z] of [[0.66, -0.2], [0.96, -0.31]]) k.plate([0.44, 0.06, 0.13], [0, y, z], IRON, 'iron', [-0.32, 0, 0]);
  k.tube([[-0.44, 1.1, -0.44], [-0.18, 1.08, -0.34], [0.18, 1.08, -0.34], [0.44, 1.1, -0.44]], 0.022, DARK, 'iron');
  for (const x of [-1, 1]) {
    k.cyl(0.034, 0.14, [x * 0.38, 1.092, -0.415], '#171616', 'matte', [0, 0, Math.PI / 2], 8);
    // Steel guards in front of the hands.
    k.plate([0.2, 0.15, 0.02], [x * 0.4, 1.1, -0.3], IRON, 'iron', [-0.2, x * 0.3, 0]);
    spike(k, [x * 0.5, 1.1, -0.34], 0.16, [0.3, 0, x * -1.2]);
  }
  // Mudguard and mask.
  k.hull([
    [[0.17, 0.4, -0.3], [0.13, 0.5, -0.32], [0, 0.53, -0.32]],
    [[0.17, 0.47, 0.05], [0.13, 0.56, 0.05], [0, 0.59, 0.05]],
    [[0.13, 0.34, 0.42], [0.09, 0.4, 0.46], [0, 0.42, 0.47]],
  ], [paint, trim], []);
  k.plate([0.36, 0.3, 0.03], [0, 0.86, -0.13], paint, 'paint', [-0.32, 0, 0]);
  k.plate([0.1, 0.302, 0.034], [0, 0.86, -0.13], trim, 'paint', [-0.32, 0, 0]);
  skull(k, [0, 0.84, -0.06], 0.3);
  for (const x of [-1, 1]) k.cyl(0.05, 0.05, [x * 0.13, 0.68, -0.05], '#fff0c0', 'glow', [Math.PI / 2, 0, 0], 10);
  for (const x of [-0.13, 0, 0.13]) spike(k, [x, 1.0, -0.17], 0.17, [-0.25, 0, x * -2]);
  return k;
}
