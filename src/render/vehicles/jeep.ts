import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import { bodyOf, markOf, type Livery } from './livery';
import { addWheel, axles, chain, DARK, hazard, holed, IRON, lamp, mesh, onSide, PIPE, seatedDriver, seats, skull, spike } from './parts';

/** A short, upright jeep in a cage, with mesh for windows, tusks, and a skull on its spare wheel. It is `empty` there when the spare wheel is one that can be lost. */
export function jeep(look: Livery, k = new Kit(true), bare = false, empty = false): Kit {
  const mark = markOf(look);
  const BODY = bodyOf(look);
  axles(k, 'jeep', 0.36);

  // The tub. Its bottom edge steps up over the wheels.
  const tub: XYZ[][] = [
    [[0.78, 0.22, -1.66], [0.84, 0.46, -1.68], [0.82, 0.86, -1.66]],
    [[0.78, 0.36, -0.86], [0.84, 0.5, -0.86], [0.82, 0.86, -0.86]],
    [[0.84, -0.08, -0.6], [0.88, 0.38, -0.6], [0.83, 0.86, -0.6]],
    [[0.84, -0.08, 0.56], [0.88, 0.38, 0.56], [0.83, 0.84, 0.56]],
    [[0.78, 0.3, 0.78], [0.82, 0.44, 0.78], [0.76, 0.8, 0.74]],
  ];
  k.hull(tub, [IRON, BODY], [1, 2, 3], 'iron');
  // A short flat bonnet that hangs over its sides.
  k.hull([
    [[0.72, 0.3, 0.74], [0.72, 0.68, 0.74]],
    [[0.62, 0.24, 1.66], [0.62, 0.6, 1.68]],
  ], [IRON], [], 'iron');
  const lid = (x: number, y: number, z: number): XYZ[] => [[x, y - 0.12, z], [x - 0.05, y, z], [0.32, y + 0.035, z], [0.28, y + 0.035, z], [0.24, y + 0.035, z], [0, y + 0.035, z]];
  const bonnet = [lid(0.8, 0.82, 0.72), lid(0.74, 0.76, 1.5), lid(0.68, 0.68, 1.74)];
  k.hull(bonnet, [BODY, BODY, null, DARK, null], [1], 'iron');
  k.hull(bonnet, [null, null, mark, null, mark]);
  k.sheet([0.76, 0.84, 0.72], [-0.76, 0.84, 0.72], [-0.72, 0.4, 0.74], [0.72, 0.4, 0.74], BODY, 'iron');

  // The cabin: a flat roof with the stripe on it, and mesh in all the windows.
  k.plate([1.42, 0.05, 1.12], [0, 1.45, -0.08], BODY, 'iron');
  k.plate([0.48, 0.053, 1.124], [0, 1.45, -0.08], mark, 'paint');
  for (const x of [-1, 1]) {
    mesh(k, x > 0 ? [[0.74, 0.86, 0.6], [0.03, 0.86, 0.62], [0.03, 1.4, 0.46], [0.68, 1.4, 0.44]] : [[-0.03, 0.86, 0.62], [-0.74, 0.86, 0.6], [-0.68, 1.4, 0.44], [-0.03, 1.4, 0.46]], 7, 6);
    mesh(k, [[x * 0.83, 0.88, 0.5], [x * 0.83, 0.88, -0.5], [x * 0.72, 1.4, -0.5], [x * 0.72, 1.4, 0.38]], 8, 5);
    // Flat wheel flares, bent like the lid of a crate and studded with spikes.
    for (const [z, d] of [[1.3, 1], [-1.3, -1]]) {
      const lip: [number, number][] = [[z + d * 0.62, 0.2], [z + d * 0.42, 0.46], [z - d * 0.4, 0.46], [z - d * 0.7, 0.04]];
      for (let i = 0; i < 3; i++) {
        const [[za, ya], [zb, yb]] = [lip[i], lip[i + 1]];
        const long = Math.hypot(zb - za, yb - ya);
        const tip = -Math.atan2((yb - ya) * Math.sign(zb - za), Math.abs(zb - za));
        k.plate([0.42, 0.04, long + 0.02], [x * 1.0, (ya + yb) / 2, (za + zb) / 2], '#5f5852', 'iron', [tip, 0, 0]);
        k.plate([0.04, 0.13, long + 0.06], [x * 1.215, (ya + yb) / 2 - 0.05, (za + zb) / 2], IRON, 'iron', [tip, 0, 0]);
      }
      for (const dz of [-0.32, 0, 0.32]) spike(k, [x * 1.22, 0.42, z + dz], 0.17, [0, 0, x * -Math.PI / 2]);
      for (const dz of [-0.18, 0.18]) spike(k, [x * 1.08, 0.47, z + dz], 0.12, [0, 0, 0]);
    }
    // Doors with diagonals, hinges and handles.
    hazard(k, onSide(x, [0.885, 0.4, -0.02], 0.03), 0.9, 0.78, mark, 3, -x);
    for (const y of [0.16, 0.62]) k.box([0.04, 0.09, 0.1], [x * 0.9, y, 0.48], '#6d655e', 'iron', [0, 0, 0], 0);
    k.box([0.04, 0.04, 0.17], [x * 0.915, 0.68, -0.34], '#8b8580', 'metal', [0, 0, 0], 0);
    // Cage.
    k.tube([[x * 0.8, 0.8, 0.66], [x * 0.73, 1.44, 0.44], [x * 0.72, 1.5, -1.22], [x * 0.78, 0.84, -1.62]], 0.05, PIPE, 'iron', 0.12);
    k.tube([[x * 0.84, 0.84, -0.58], [x * 0.73, 1.48, -0.56]], 0.05, PIPE, 'iron');
    k.tube([[x * 0.73, 1.44, -0.62], [x * 0.79, 0.88, -1.52]], 0.036, PIPE, 'iron');
    chain(k, [x * 0.86, 0.8, -0.66], [x * 0.85, 0.8, -1.52], 0.14);
    // Mirrors on arms.
    k.tube([[x * 0.82, 0.86, 0.62], [x * 1.02, 0.9, 0.62], [x * 1.04, 1.04, 0.62]], 0.02, DARK, 'iron', 0.05);
    k.plate([0.19, 0.2, 0.06], [x * 1.05, 1.1, 0.62], '#5f5852', 'iron');
    // Silencer below the door.
    holed(k, [x * 0.92, -0.17, -0.02], 0.085, 0.62, [Math.PI / 2, 0, 0], 3);
    k.tube([[x * 0.86, -0.12, 0.62], [x * 0.92, -0.17, 0.46], [x * 0.92, -0.17, -0.5], [x * 0.84, -0.1, -0.66]], 0.05, '#5f5852', 'iron', 0.08);
    // Round lamps in the wings, behind wire.
    lamp(k, 0.15, [x * 0.46, 0.46, 1.74], '#ffe2a0');
    k.plate([0.08, 0.08, 0.05], [x * 0.7, 0.64, 1.66], '#d06a14', 'paint');
    k.cyl(0.1, 0.06, [x * 0.7, 0.62, -1.7], '#1a1919', 'iron', [Math.PI / 2, 0, 0], 14);
    k.cyl(0.078, 0.05, [x * 0.7, 0.62, -1.725], '#ff1d10', 'glow', [Math.PI / 2, 0, 0], 14);
    for (const t of [-0.03, 0.03]) {
      k.box([0.2, 0.012, 0.014], [x * 0.7, 0.62 + t, -1.76], '#4a433e', 'metal', [0, 0, 0], 0);
      k.box([0.012, 0.2, 0.014], [x * 0.7 + t, 0.62, -1.76], '#4a433e', 'metal', [0, 0, 0], 0);
    }
    // Tusks, unless something else is bolted on there.
    if (bare) continue;
    k.cyl(0.1, 0.1, [x * 0.52, 0.12, 2.0], '#3a3431', 'iron', [Math.PI / 2, 0, 0], 10);
    const tusk: XYZ[] = [[0.52, 0.12, 2.03], [0.54, 0.04, 2.22], [0.52, 0.04, 2.38], [0.47, 0.12, 2.5]];
    const size = [0.075, 0.06, 0.04, 0.006];
    for (let i = 0; i < 3; i++) {
      const [a, b] = [new THREE.Vector3(...tusk[i]), new THREE.Vector3(...tusk[i + 1])];
      a.x *= x;
      b.x *= x;
      const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      k.add(new THREE.CylinderGeometry(size[i + 1], size[i], a.distanceTo(b) + 0.02, 9), '#a58a66', 'iron', new THREE.Matrix4().compose(a.lerp(b, 0.5), turn, new THREE.Vector3(1, 1, 1)));
    }
  }
  for (const z of [-0.56, -1.2]) k.tube([[-0.73, 1.49, z], [0.73, 1.49, z]], 0.045, PIPE, 'iron');
  for (const x of [-1, 1]) k.tube([[x * 0.72, 1.48, -1.22], [0, 1.2, -1.42]], 0.032, PIPE, 'iron');
  // Four big lamps along the front of the roof.
  k.tube([[-0.66, 1.54, 0.4], [0.66, 1.54, 0.4]], 0.028, PIPE, 'iron');
  for (const x of [-0.51, -0.17, 0.17, 0.51]) {
    lamp(k, 0.125, [x, 1.69, 0.42], '#ffe2a0');
    k.ball(0.13, [x, 1.69, 0.38], '#4a433e', 'iron', [1, 1, 0.7]);
  }
  // The tube that its missiles come out of, on two feet.
  k.cyl(0.15, 1.3, [0, 1.7, -0.36], IRON, 'iron', [Math.PI / 2, 0, 0], 14);
  for (const z of [-0.98, -0.36, 0.26]) k.cyl(0.175, 0.09, [0, 1.7, z], z > 0 ? mark : '#5f5852', z > 0 ? 'paint' : 'iron', [Math.PI / 2, 0, 0], 14);
  k.cyl(0.12, 0.02, [0, 1.7, 0.3], '#070606', 'matte', [Math.PI / 2, 0, 0], 14);
  k.cyl(0.07, 0.16, [0, 1.7, 0.32], '#ff7a12', 'paint', [Math.PI / 2, 0, 0], 12, 0.01);
  for (const z of [-0.76, 0.06]) k.plate([0.3, 0.14, 0.08], [0, 1.52, z], PIPE, 'iron');
  // A tall pipe up one of the back posts.
  k.tube([[-0.84, 0.5, -1.2], [-0.92, 0.62, -1.3], [-0.92, 1.66, -1.34], [-0.94, 1.78, -1.52]], 0.062, '#7a6f66', 'iron', 0.1);
  holed(k, [-0.92, 1.18, -1.32], 0.09, 0.5, [0.03, 0, 0], 3);
  k.cyl(0.045, 0.02, [-0.943, 1.784, -1.53], '#050505', 'matte', [-2.15, 0, 0], 10);

  // The face: a slatted grille, and a winch with a hook in the bull bar.
  k.sheet([0.62, 0.64, 1.7], [-0.62, 0.64, 1.7], [-0.62, 0.2, 1.68], [0.62, 0.2, 1.68], BODY, 'iron');
  k.plate([0.56, 0.3, 0.03], [0, 0.46, 1.7], '#0c0c0c', 'matte');
  for (let i = 0; i < 6; i++) k.box([0.56, 0.022, 0.04], [0, 0.34 + i * 0.048, 1.73], '#6d655e', 'metal', [0, 0, 0], 0);
  k.plate([1.5, 0.3, 0.14], [0, 0.08, 1.9], IRON, 'iron');
  k.tube([[-0.4, 0.14, 1.96], [-0.38, 0.32, 1.98], [0.38, 0.32, 1.98], [0.4, 0.14, 1.96]], 0.045, PIPE, 'iron', 0.08);
  k.cyl(0.1, 0.42, [0, 0.08, 2.02], '#8b8580', 'metal', [0, 0, Math.PI / 2], 12);
  for (let i = -5; i <= 5; i++) k.add(new THREE.TorusGeometry(0.102, 0.013, 4, 12), '#3a3431', 'metal', mat([i * 0.036, 0.08, 2.02], [0, Math.PI / 2, 0]));
  for (const x of [-0.25, 0.25]) k.plate([0.05, 0.28, 0.26], [x, 0.08, 2.02], '#5f5852', 'iron');
  k.box([0.02, 0.16, 0.02], [0, -0.08, 2.1], '#8b8580', 'metal', [0, 0, 0], 0);
  k.add(new THREE.TorusGeometry(0.05, 0.018, 5, 10, Math.PI * 1.5), '#8b8580', 'metal', mat([0, -0.2, 2.1], [0, 0, -2.4]));

  // The back.
  k.sheet([-0.82, 0.86, -1.66], [0.82, 0.86, -1.66], [0.84, 0.46, -1.68], [-0.84, 0.46, -1.68], BODY, 'iron');
  k.sheet([-0.84, 0.46, -1.68], [0.84, 0.46, -1.68], [0.78, 0.18, -1.66], [-0.78, 0.18, -1.66], IRON, 'iron');
  // The spare wheel fills most of it, and a skull is bolted to its hub.
  if (!empty) {
    addWheel(k, 'jeep', mat([0, 0.76, -1.88], [0, Math.PI / 2, 0]).scale(new THREE.Vector3(0.74, 0.96, 0.96)));
    k.cyl(0.27, 0.06, [0, 0.76, -2.03], '#3a3431', 'iron', [Math.PI / 2, 0, 0], 16);
    skull(k, [0, 0.79, -2.05], 0.42, -1);
  }
  k.plate([1.6, 0.24, 0.14], [0, 0.06, -1.78], IRON, 'iron');
  // The racer's colour, where the others can see it from behind.
  for (const x of [-1, 1]) hazard(k, mat([x * 0.63, 0.34, -1.71], [0, Math.PI, 0]), 0.4, 0.26, mark, 2, x);
  k.plate([1.56, 0.06, 0.05], [0, 0.89, -1.68], mark, 'paint');
  k.plate([0.6, 0.22, 0.03], [0, 0.0, -1.87], '#5f5852', 'iron');
  for (let i = -3; i <= 3; i++) for (const y of [-0.045, 0.045]) k.cyl(0.02, 0.01, [i * 0.075, y, -1.888], '#050505', 'matte', [Math.PI / 2, 0, 0], 6);
  for (const x of [-0.5, 0.5]) k.add(new THREE.TorusGeometry(0.075, 0.024, 5, 12), '#8b8580', 'metal', mat([x, 0.0, -1.88]));

  // Inside.
  k.box([1.56, 0.08, 2.2], [0, 0.0, -0.4], '#252322', 'matte', [0, 0, 0], 0);
  k.box([1.1, 0.4, 0.8], [0, 0.4, -1.2], '#1d1c1c', 'matte', [0, 0, 0], 0);
  k.box([1.1, 0.4, 0.8], [0, 0.4, 1.2], '#1d1c1c', 'matte', [0, 0, 0], 0);
  k.box([1.5, 0.14, 0.24], [0, 0.76, 0.5], '#1a1919', 'matte', [0, 0, 0], 0.05);
  seats(k, 0.2, -0.2, 0.36);
  k.add(new THREE.TorusGeometry(0.16, 0.024, 6, 18), DARK, 'matte', mat([0.36, 0.72, 0.28], [-0.5, 0, 0]));
  seatedDriver(k, 'jeep', look, 1.0);
  return k;
}
