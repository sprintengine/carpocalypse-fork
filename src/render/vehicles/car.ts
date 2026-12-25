import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import { bodyOf, markOf, type Livery } from './livery';
import { chain, coilover, DARK, hazard, holed, IRON, onSide, PIPE, roundTail, seatedDriver, seats, skull, spike } from './parts';

/** A wedge-shaped muscle car that sits high above four fat tyres, with its axles on show. */
export function car(look: Livery, k = new Kit(true), bare = false): Kit {
  const mark = markOf(look);
  const BODY = bodyOf(look);

  // The sides and the flat tops, from the tail to the nose. The bottom edge jumps up over each wheel.
  const sides: XYZ[][] = [
    [[0.84, 0.24, -1.92], [0.98, 0.48, -1.96], [0.86, 0.76, -1.86]],
    [[1.02, 0.4, -1.68], [1.13, 0.55, -1.66], [0.88, 0.82, -1.6]],
    [[1.1, 0.45, -1.35], [1.17, 0.6, -1.35], [0.88, 0.86, -1.3]],
    [[1.06, 0.38, -1.02], [1.12, 0.54, -0.98], [0.86, 0.84, -0.95]],
    [[0.93, -0.06, -0.72], [0.97, 0.42, -0.66], [0.84, 0.8, -0.6]],
    [[0.9, -0.08, 0.1], [0.93, 0.36, 0.1], [0.82, 0.74, 0.1]],
    [[0.9, -0.06, 0.88], [0.94, 0.34, 0.84], [0.82, 0.7, 0.8]],
    [[1.06, 0.38, 1.2], [1.12, 0.52, 1.18], [0.84, 0.7, 1.15]],
    [[1.08, 0.42, 1.55], [1.13, 0.54, 1.55], [0.84, 0.69, 1.55]],
    [[1.0, 0.26, 1.96], [1.05, 0.46, 1.96], [0.82, 0.65, 1.94]],
    [[0.88, 0.16, 2.08], [0.94, 0.38, 2.12], [0.8, 0.58, 2.1]],
  ];
  k.hull(sides, [IRON, BODY], [2, 4, 6, 8], 'iron');
  const top = (r: XYZ[], bulge: number): XYZ[] => {
    const [x, y, z] = r[2];
    return [[x, y, z], [0.36, y + bulge, z], [0.32, y + bulge, z], [0.27, y + bulge, z], [0, y + bulge, z]];
  };
  // One broad stripe from nose to tail, with a thin one on each side.
  const deck = (rows: XYZ[][], first: string[]): void => {
    k.hull(rows, [...first, null, DARK, null], [], 'iron');
    k.hull(rows, [...first.map(() => null), mark, null, mark]);
  };
  deck([0, 1, 2, 3].map((i) => top(sides[i], 0.02)), [BODY]);
  deck([6, 7, 8, 9, 10].map((i) => top(sides[i], 0.05)), [BODY]);

  // The cabin: a riveted roof on slim posts, open at the sides.
  const roof: XYZ[][] = [
    [[0.6, 1.24, -0.62], [0.52, 1.3, -0.6], [0.36, 1.32, -0.6], [0.32, 1.32, -0.6], [0.27, 1.32, -0.6], [0, 1.32, -0.6]],
    [[0.62, 1.26, -0.1], [0.54, 1.33, -0.1], [0.36, 1.35, -0.1], [0.32, 1.35, -0.1], [0.27, 1.35, -0.1], [0, 1.35, -0.1]],
    [[0.58, 1.2, 0.22], [0.5, 1.26, 0.24], [0.36, 1.28, 0.25], [0.32, 1.28, 0.25], [0.27, 1.28, 0.25], [0, 1.28, 0.25]],
  ];
  deck(roof, [BODY, BODY]);
  // Broad posts at the back, which run down into the tail like the fins of an old coupe.
  k.hull([[[0.86, 0.84, -1.66], [0.72, 0.86, -1.66]], [[0.62, 1.24, -0.62], [0.5, 1.31, -0.62]]], [BODY], [], 'iron');
  k.hull([[[0.87, 0.84, -1.66], [0.63, 1.24, -0.64]], [[0.85, 0.8, -0.72], [0.635, 1.25, -0.52]]], [BODY], [], 'iron');
  for (const x of [-1, 1]) {
    k.tube([[x * 0.8, 0.69, 0.82], [x * 0.57, 1.23, 0.23]], 0.045, IRON, 'iron');
    k.tube([[x * 0.84, 0.76, -0.4], [x * 0.61, 1.26, -0.34]], 0.035, IRON, 'iron');
    // Lifting eyes on the roof.
    for (const z of [0.1, -0.52]) {
      k.box([0.1, 0.05, 0.14], [x * 0.46, 1.33, z], '#5f5852', 'iron', [0, 0, 0], 0);
      k.add(new THREE.TorusGeometry(0.045, 0.014, 5, 8), '#8b8580', 'metal', mat([x * 0.46, 1.38, z], [0, Math.PI / 2, 0]));
    }
    // The cross in the back window.
    k.tube([[x * 0.6, 0.86, -1.18], [x * -0.48, 1.24, -0.68]], 0.03, PIPE, 'iron');
    k.tube([[x * 0.64, 0.86, -1.2], [x * 0.52, 1.26, -0.66]], 0.035, PIPE, 'iron');
    // Mirrors.
    k.tube([[x * 0.82, 0.74, 0.56], [x * 0.98, 0.84, 0.56]], 0.018, DARK);
    k.plate([0.17, 0.12, 0.1], [x * 1.02, 0.88, 0.55], DARK, 'iron', [0, x * 0.2, 0]);
    // Slats over the engine, and in the front wings.
    for (let i = 0; i < 5; i++) k.box([0.28, 0.02, 0.05], [x * 0.55, 0.885 - i * 0.012, -1.42 - i * 0.075], '#0d0d0e', 'matte', [0.5, 0, 0], 0);
    k.plate([0.03, 0.2, 0.34], [x * 0.945, 0.54, 0.76], '#5f5852', 'iron', [0, 0, x * 0.3]);
    for (let i = 0; i < 4; i++) k.box([0.03, 0.15, 0.04], [x * 0.962, 0.54, 0.65 + i * 0.075], '#080808', 'matte', [0.35, 0, x * 0.3], 0);
    hazard(k, onSide(x, [0.94, 0.17, 0.06], -0.06), 0.98, 0.44, mark, 4, -x);
    k.box([0.03, 0.035, 0.15], [x * 0.925, 0.56, -0.32], '#8b8580', 'metal', [0, 0, x * 0.28], 0);
    // Fat side pipes with holes in their shields, and two square ends each.
    k.tube([[x * 0.8, 0.0, 0.98], [x * 0.98, -0.12, 0.82], [x * 1.0, -0.13, 0.5]], 0.065, '#7a6f66', 'iron', 0.08);
    holed(k, [x * 1.0, -0.13, 0.16], 0.085, 0.72, [Math.PI / 2, 0, 0], 3);
    for (const dy of [-0.045, 0.055]) {
      k.box([0.13, 0.085, 0.42], [x * 1.0, -0.13 + dy, -0.36], '#7a6f66', 'iron', [0, 0, 0], 0);
      k.box([0.1, 0.06, 0.01], [x * 1.0, -0.13 + dy, -0.573], '#050505', 'matte', [0, 0, 0], 0);
    }
    chain(k, [x * 0.66, 1.22, -0.64], [x * 1.0, 0.76, -1.24], 0.1);
    chain(k, [x * 1.0, 0.76, -1.24], [x * 0.98, 0.72, -1.72], 0.12);
  }
  k.tube([[-0.68, 0.88, -1.3], [0.68, 0.88, -1.3]], 0.035, PIPE, 'iron');
  // Wire mesh behind the cross.
  for (let i = -5; i <= 5; i++) k.box([0.008, 0.46, 0.008], [i * 0.095, 1.03, -0.88], '#141414', 'matte', [0.95, 0, 0], 0);
  for (let i = 0; i < 4; i++) k.box([1.08 - i * 0.05, 0.008, 0.008], [0, 0.92 + i * 0.09, -1.03 + i * 0.12], '#141414', 'matte', [0, 0, 0], 0);

  // The tail: a dark panel with four round lights, below the edge of the deck.
  const tail: XYZ[] = [[-0.86, 0.76, -1.86], [0.86, 0.76, -1.86], [0.98, 0.48, -1.96], [-0.98, 0.48, -1.96], [-0.84, 0.24, -1.92], [0.84, 0.24, -1.92]];
  k.sheet(tail[0], tail[1], tail[2], tail[3], BODY, 'iron');
  k.sheet(tail[3], tail[2], tail[5], tail[4], IRON, 'iron');
  k.plate([0.54, 0.28, 0.03], [0, 0.62, -1.925], mark, 'paint', [0.34, 0, 0]);
  for (const x of [-0.34, 0.34]) k.plate([0.04, 0.28, 0.03], [x, 0.62, -1.925], mark, 'paint', [0.34, 0, 0]);
  for (const x of [-1, 1]) {
    k.plate([0.48, 0.25, 0.07], [x * 0.62, 0.61, -1.93], '#131212', 'iron', [0.3, 0, 0]);
    for (const dx of [0.5, 0.74]) roundTail(k, x * dx, 0.6, -1.985, 0.085);
    // Drilled brackets that hold the bumper.
    k.plate([0.2, 0.26, 0.05], [x * 0.3, 0.24, -2.02], IRON, 'iron');
    for (const dx of [-0.05, 0.05]) for (const dy of [-0.07, 0, 0.07]) k.cyl(0.018, 0.01, [x * 0.3 + dx, 0.24 + dy, -2.048], '#050505', 'matte', [Math.PI / 2, 0, 0], 8);
  }
  k.tube([[-0.98, 0.42, -1.86], [-0.9, 0.34, -2.06], [-0.36, 0.34, -2.08], [-0.3, 0.41, -2.08], [0.3, 0.41, -2.08], [0.36, 0.34, -2.08], [0.9, 0.34, -2.06], [0.98, 0.42, -1.86]], 0.042, '#6d625a', 'iron', 0.05);

  // The nose: a wide grille between four round lamps, with a guard round each pair.
  k.sheet([0.8, 0.58, 2.1], [-0.8, 0.58, 2.1], [-0.94, 0.38, 2.12], [0.94, 0.38, 2.12], '#1a1919', 'iron');
  k.sheet([0.94, 0.38, 2.12], [-0.94, 0.38, 2.12], [-0.88, 0.16, 2.08], [0.88, 0.16, 2.08], '#1a1919', 'iron');
  k.plate([1.66, 0.07, 0.12], [0, 0.6, 2.1], BODY, 'iron');
  k.plate([0.54, 0.072, 0.122], [0, 0.6, 2.1], mark, 'paint');
  k.plate([1.74, 0.09, 0.12], [0, 0.2, 2.1], BODY, 'iron');
  for (let i = 0; i < 6; i++) k.box([0.74, 0.02, 0.05], [0, 0.28 + i * 0.055, 2.13], '#6d655e', 'metal', [0, 0, 0], 0);
  for (const x of [-1, 1]) {
    for (const dx of [0.5, 0.72]) {
      k.cyl(0.09, 0.05, [x * dx, 0.4, 2.13], '#ffe2a0', 'glow', [Math.PI / 2, 0, 0], 16);
      k.add(new THREE.TorusGeometry(0.1, 0.018, 5, 16), '#5f5852', 'iron', mat([x * dx, 0.4, 2.15]));
    }
    k.tube([[x * 0.39, 0.56, 2.14], [x * 0.39, 0.42, 2.22], [x * 0.39, 0.22, 2.14]], 0.022, PIPE, 'iron', 0.05);
    for (const y of [0.35, 0.45]) k.tube([[x * 0.39, y, 2.2], [x * 0.84, y, 2.2], [x * 0.92, y, 2.08]], 0.014, PIPE, 'iron', 0.04);
    // The ram, with a skull in the middle and two long spikes on each side, unless there is a bigger one.
    if (bare) continue;
    const ram: [XYZ, XYZ, XYZ, XYZ] = [[0, 0.14, 2.4], [0, -0.3, 2.46], [x * 0.86, -0.22, 2.12], [x * 0.96, 0.08, 2.12]];
    if (x > 0) k.sheet(...ram, IRON, 'iron', true);
    else k.sheet(ram[1], ram[0], ram[3], ram[2], IRON, 'iron', true);
    k.sheet(...(x > 0 ? [[0, 0.14, 2.4], [0.96, 0.08, 2.12], [0.9, 0.14, 1.96], [0, 0.2, 2.1]] : [[-0.96, 0.08, 2.12], [0, 0.14, 2.4], [0, 0.2, 2.1], [-0.9, 0.14, 1.96]]) as [XYZ, XYZ, XYZ, XYZ], '#5f5852', 'iron', true);
    for (const [dx, y, z] of [[0.36, -0.1, 2.31], [0.6, -0.06, 2.22]]) spike(k, [x * dx, y, z], 0.3, [Math.PI / 2 - 0.1, 0, x * -0.2]);
  }
  if (!bare) skull(k, [0, -0.04, 2.42], 0.4);

  // Three trumpets under a scoop on the bonnet.
  k.plate([0.5, 0.06, 0.5], [0, 0.78, 1.2], '#2a2827', 'iron', [0.03, 0, 0]);
  k.box([0.46, 0.12, 0.4], [0, 0.86, 1.18], '#6d655e', 'iron', [0.03, 0, 0], 0.03);
  k.plate([0.6, 0.05, 0.52], [0, 0.945, 1.2], BODY, 'iron', [0.03, 0, 0]);
  for (const x of [-0.15, 0, 0.15]) {
    k.add(new THREE.TorusGeometry(0.056, 0.016, 5, 12), '#8b8580', 'metal', mat([x, 0.865, 1.41]));
    k.cyl(0.05, 0.03, [x, 0.865, 1.395], '#050505', 'matte', [Math.PI / 2, 0, 0], 10);
  }

  // Floor, inner walls and dashboard.
  k.box([1.5, 0.08, 1.7], [0, -0.06, 0.05], '#252322', 'matte', [0, 0, 0], 0);
  k.box([1.1, 0.34, 1.0], [0, 0.42, -1.36], '#1d1c1c', 'matte', [0, 0, 0], 0);
  k.box([1.1, 0.4, 1.1], [0, 0.26, 1.42], '#1d1c1c', 'matte', [0, 0, 0], 0);
  k.box([1.56, 0.16, 0.26], [0, 0.64, 0.7], '#1a1919', 'matte', [0, 0, 0], 0.05);
  k.box([1.5, 0.66, 0.05], [0, 0.42, -0.86], '#1a1919', 'matte', [0, 0, 0], 0);
  seats(k, 0.06, -0.22, 0.34);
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
  seatedDriver(k, 'buggy', look, 1.02);
  return k;
}
