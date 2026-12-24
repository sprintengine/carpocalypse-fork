import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import type { Livery } from './livery';
import { coilover, DARK, IRON, PIPE, roundTail, seatedDriver, seats } from './parts';

/** A wedge-shaped muscle car that sits high above four fat tyres, with its axles on show. */
export function car(look: Livery): Kit {
  const k = new Kit(true);
  const { paint, trim } = look;

  // The sides and the flat tops, from the tail to the nose. The bottom edge jumps up over each wheel.
  const sides: XYZ[][] = [
    [[0.84, 0.24, -1.92], [0.98, 0.48, -1.96], [0.86, 0.76, -1.86]],
    [[1.02, 0.4, -1.68], [1.13, 0.55, -1.66], [0.88, 0.82, -1.6]],
    [[1.1, 0.45, -1.35], [1.17, 0.6, -1.35], [0.88, 0.86, -1.3]],
    [[1.06, 0.38, -1.02], [1.12, 0.54, -0.98], [0.86, 0.84, -0.95]],
    [[0.93, -0.06, -0.72], [0.97, 0.42, -0.66], [0.84, 0.8, -0.6]],
    [[0.9, -0.08, 0.1], [0.93, 0.36, 0.1], [0.82, 0.74, 0.1]],
    [[0.9, -0.06, 0.88], [0.94, 0.34, 0.84], [0.82, 0.7, 0.8]],
    [[1.02, 0.36, 1.2], [1.08, 0.47, 1.18], [0.82, 0.68, 1.15]],
    [[1.06, 0.4, 1.55], [1.1, 0.48, 1.55], [0.8, 0.62, 1.55]],
    [[0.98, 0.28, 1.92], [1.02, 0.38, 1.95], [0.78, 0.52, 1.92]],
    [[0.74, 0.06, 2.12], [0.8, 0.24, 2.22], [0.7, 0.38, 2.16]],
  ];
  // Bare armour below, and paint only above the crease.
  k.hull(sides, [IRON, null], [2, 4, 6, 8], 'iron');
  k.hull(sides, [null, paint], [4, 6]);
  const top = (r: XYZ[], bulge: number): XYZ[] => {
    const [x, y, z] = r[2];
    return [[x, y, z], [0.27, y + bulge, z], [0.21, y + bulge, z], [0, y + bulge, z]];
  };
  k.hull([0, 1, 2, 3].map((i) => top(sides[i], 0.02)), [paint, DARK, trim]);
  k.hull([6, 7, 8, 9, 10].map((i) => top(sides[i], 0.04)), [paint, DARK, trim]);

  // The cabin: a riveted roof on slim posts, open at the sides.
  const roof: XYZ[][] = [
    [[0.6, 1.24, -0.62], [0.52, 1.3, -0.6], [0.27, 1.32, -0.6], [0.21, 1.32, -0.6], [0, 1.32, -0.6]],
    [[0.62, 1.26, -0.1], [0.54, 1.33, -0.1], [0.27, 1.35, -0.1], [0.21, 1.35, -0.1], [0, 1.35, -0.1]],
    [[0.58, 1.2, 0.22], [0.5, 1.26, 0.24], [0.27, 1.28, 0.25], [0.21, 1.28, 0.25], [0, 1.28, 0.25]],
  ];
  k.hull(roof, [paint, paint, DARK, trim]);
  // Broad posts at the back, which run down into the tail like the fins of an old coupe.
  k.hull([[[0.84, 0.83, -1.3], [0.72, 0.85, -1.32]], [[0.62, 1.24, -0.62], [0.5, 1.3, -0.62]]], [paint]);
  k.hull([[[0.85, 0.83, -1.3], [0.62, 1.24, -0.62]], [[0.84, 0.8, -0.6], [0.63, 1.25, -0.46]]], [paint]);
  for (const x of [-1, 1]) {
    k.tube([[x * 0.8, 0.69, 0.82], [x * 0.57, 1.23, 0.23]], 0.045, IRON, 'iron');
    k.tube([[x * 0.84, 0.76, -0.4], [x * 0.61, 1.26, -0.34]], 0.035, IRON, 'iron');
    k.tube([[x * 0.5, 1.24, 0.2], [x * 0.5, 1.4, 0.1], [x * 0.5, 1.4, -0.5], [x * 0.5, 1.28, -0.6]], 0.025, DARK, 'iron', 0.05);
    // The cross in the back window.
    k.tube([[x * 0.6, 0.86, -1.18], [x * -0.48, 1.24, -0.68]], 0.03, PIPE, 'iron');
    k.tube([[x * 0.64, 0.86, -1.2], [x * 0.52, 1.26, -0.66]], 0.035, PIPE, 'iron');
    // Mirrors.
    k.tube([[x * 0.82, 0.74, 0.56], [x * 0.98, 0.84, 0.56]], 0.018, DARK);
    k.plate([0.17, 0.12, 0.1], [x * 1.02, 0.88, 0.55], DARK, 'iron', [0, x * 0.2, 0]);
    // Slats over the engine, and a dark scoop behind each door.
    for (let i = 0; i < 5; i++) k.box([0.34, 0.02, 0.05], [x * 0.52, 0.87 - i * 0.008, -1.34 - i * 0.075], '#0d0d0e', 'matte', [0.5, 0, 0], 0);
    k.plate([0.03, 0.16, 0.34], [x * 0.965, 0.6, -0.62], '#0d0d0e', 'iron', [0, 0, x * 0.35]);
    // An extra sheet of armour, bolted over the door.
    k.plate([0.04, 0.3, 0.8], [x * 0.945, 0.15, 0.1], '#6b625b', 'iron', [0, x * -0.02, x * -0.06]);
    k.plate([0.045, 0.12, 0.9], [x * 0.915, 0.55, 0.1], trim, 'paint', [0, x * -0.02, x * 0.28]);
    // Side pipes that end in front of the back wheels.
    k.tube([[x * 0.82, -0.02, 0.86], [x * 1.0, -0.1, 0.7], [x * 1.02, -0.1, -0.4], [x * 1.1, -0.04, -0.62]], 0.055, '#6b5f55', 'iron', 0.1);
    k.cyl(0.035, 0.02, [x * 1.1, -0.036, -0.63], '#050505', 'matte', [Math.PI / 2, 0, 0], 10);
  }
  k.tube([[-0.66, 0.87, -1.24], [0.66, 0.87, -1.24]], 0.035, PIPE, 'iron');
  // Wire mesh behind the cross.
  for (let i = -5; i <= 5; i++) k.box([0.008, 0.46, 0.008], [i * 0.095, 1.03, -0.88], '#141414', 'matte', [0.95, 0, 0], 0);
  for (let i = 0; i < 4; i++) k.box([1.08 - i * 0.05, 0.008, 0.008], [0, 0.92 + i * 0.09, -1.03 + i * 0.12], '#141414', 'matte', [0, 0, 0], 0);

  // The tail: a dark panel with four round lights, below the edge of the deck.
  const tail: XYZ[] = [[-0.86, 0.76, -1.86], [0.86, 0.76, -1.86], [0.98, 0.48, -1.96], [-0.98, 0.48, -1.96], [-0.84, 0.24, -1.92], [0.84, 0.24, -1.92]];
  k.sheet(tail[0], tail[1], tail[2], tail[3], paint);
  k.sheet(tail[3], tail[2], tail[5], tail[4], IRON, 'iron');
  k.plate([0.42, 0.26, 0.03], [0, 0.62, -1.925], trim, 'paint', [0.34, 0, 0]);
  for (const x of [-1, 1]) {
    k.plate([0.52, 0.25, 0.07], [x * 0.58, 0.61, -1.93], '#131212', 'iron', [0.3, 0, 0]);
    for (const dx of [0.45, 0.7]) roundTail(k, x * dx, 0.6, -1.985, 0.085);
    // Drilled brackets that hold the bumper.
    k.plate([0.2, 0.26, 0.05], [x * 0.3, 0.24, -2.02], IRON, 'iron');
    for (const dx of [-0.05, 0.05]) for (const dy of [-0.07, 0, 0.07]) k.cyl(0.018, 0.01, [x * 0.3 + dx, 0.24 + dy, -2.048], '#050505', 'matte', [Math.PI / 2, 0, 0], 8);
  }
  k.tube([[-0.98, 0.42, -1.86], [-0.9, 0.34, -2.06], [-0.36, 0.34, -2.08], [-0.3, 0.41, -2.08], [0.3, 0.41, -2.08], [0.36, 0.34, -2.08], [0.9, 0.34, -2.06], [0.98, 0.42, -1.86]], 0.042, '#6d625a', 'iron', 0.05);

  // The nose: a slotted grille, lamps behind bars, and a ram.
  k.sheet([0.7, 0.38, 2.16], [-0.7, 0.38, 2.16], [-0.8, 0.24, 2.22], [0.8, 0.24, 2.22], '#131212', 'iron');
  k.sheet([0.8, 0.24, 2.22], [-0.8, 0.24, 2.22], [-0.74, 0.06, 2.12], [0.74, 0.06, 2.12], IRON, 'iron');
  for (const x of [-1, 1]) {
    for (const dx of [0.44, 0.64]) {
      k.cyl(0.075, 0.05, [x * dx, 0.31, 2.2], '#fff0c0', 'glow', [Math.PI / 2, 0, 0], 14);
      k.add(new THREE.TorusGeometry(0.082, 0.014, 5, 16), IRON, 'iron', mat([x * dx, 0.31, 2.225]));
    }
    k.tube([[x * 0.5, 0.02, 1.95], [x * 0.52, 0.06, 2.34], [x * 0.5, 0.4, 2.3], [x * 0.4, 0.5, 2.08]], 0.035, PIPE, 'iron', 0.07);
    k.sheet(...(x > 0 ? [[0, 0.2, 2.5], [0, -0.12, 2.42], [0.92, -0.06, 2.18], [0.92, 0.12, 2.24]] : [[0, -0.12, 2.42], [0, 0.2, 2.5], [-0.92, 0.12, 2.24], [-0.92, -0.06, 2.18]]) as [XYZ, XYZ, XYZ, XYZ], IRON, 'iron', true);
  }
  for (let i = -3; i <= 3; i++) k.box([0.03, 0.12, 0.03], [i * 0.085, 0.31, 2.21], '#6d625a', 'metal', [-0.4, 0, 0], 0);

  // The blower that sticks out of the bonnet.
  k.plate([0.5, 0.16, 0.56], [0, 0.76, 1.24], IRON, 'iron', [0.08, 0, 0]);
  k.box([0.34, 0.2, 0.44], [0, 0.92, 1.22], '#8d8a86', 'metal', [0.08, 0, 0], 0.04);
  for (let i = 0; i < 5; i++) k.box([0.38, 0.018, 0.4], [0, 0.86 + i * 0.035, 1.22], '#6f6c69', 'metal', [0.08, 0, 0], 0);
  k.plate([0.4, 0.13, 0.3], [0, 1.07, 1.2], paint, 'paint', [0.08, 0, 0]);
  k.plate([0.34, 0.085, 0.02], [0, 1.06, 1.355], '#0a0a0a', 'iron', [0.08, 0, 0]);
  k.cyl(0.075, 0.05, [0, 0.8, 1.55], '#9a9692', 'metal', [Math.PI / 2, 0, 0], 14);

  // Floor, inner walls and dashboard.
  k.box([1.5, 0.08, 1.7], [0, -0.06, 0.05], '#252322', 'matte', [0, 0, 0], 0);
  k.box([1.1, 0.34, 1.0], [0, 0.42, -1.36], '#1d1c1c', 'matte', [0, 0, 0], 0);
  k.box([1.1, 0.4, 1.1], [0, 0.26, 1.42], '#1d1c1c', 'matte', [0, 0, 0], 0);
  k.box([1.56, 0.16, 0.26], [0, 0.64, 0.7], '#1a1919', 'matte', [0, 0, 0], 0.05);
  k.box([1.5, 0.66, 0.05], [0, 0.42, -0.86], '#1a1919', 'matte', [0, 0, 0], 0);
  seats(k, 0.06, -0.22, 0.34);
  seatedDriver(k, [0.34, 0.16, -0.26], look, 1.02);
  k.add(new THREE.TorusGeometry(0.16, 0.024, 6, 18), DARK, 'matte', mat([0.34, 0.56, 0.3], [-0.5, 0, 0]));

  // Axles, arms and springs.
  for (const z of [1.55, -1.35]) {
    const back = z < 0 ? -1 : 1;
    k.cyl(0.05, 1.7, [0, -0.32, z], '#4a433e', 'iron', [0, 0, Math.PI / 2], 10);
    k.cyl(0.19, 0.3, [0, -0.3, z], IRON, 'iron', [0, 0, Math.PI / 2], 10);
    k.cyl(0.15, 0.36, [0, -0.3, z], '#4a433e', 'iron', [Math.PI / 2, 0, 0], 8);
    k.plate([0.9, 0.09, 0.1], [0, 0.12, z + back * 0.2], IRON, 'iron');
    for (const x of [-1, 1]) {
      k.cyl(0.085, 0.06, [x * 0.16, -0.3, z], '#6d625a', 'iron', [0, 0, Math.PI / 2], 8);
      for (const dz of [-0.24, 0.24]) {
        k.tube([[x * 0.3, -0.16, z + dz], [x * 0.9, -0.38, z + dz * 0.3]], 0.034, '#5a524b', 'iron');
        k.tube([[x * 0.34, 0.08, z + dz], [x * 0.88, -0.22, z + dz * 0.3]], 0.028, '#5a524b', 'iron');
      }
      coilover(k, [x * 0.76, -0.36, z + back * 0.16], [x * 0.54, 0.34, z + back * 0.2]);
    }
  }
  return k;
}
