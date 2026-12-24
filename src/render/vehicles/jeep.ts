import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import type { Livery } from './livery';
import { addWheel, axles, barredTail, can, DARK, IRON, lamp, lightBar, PIPE, seatedDriver, seats, spike } from './parts';

/** A square army jeep with bolted armour, a cage, and a rack of supplies on the roof. */
export function jeep(look: Livery): Kit {
  const k = new Kit(true);
  const { paint, trim } = look;
  axles(k, 'jeep', 0.36);

  // The tub. Its bottom edge steps up over the back wheels.
  const tub: XYZ[][] = [
    [[0.8, 0.3, -1.78], [0.88, 0.5, -1.78], [0.84, 0.78, -1.76]],
    [[0.8, 0.36, -0.86], [0.88, 0.5, -0.86], [0.84, 0.78, -0.86]],
    [[0.84, -0.06, -0.62], [0.9, 0.38, -0.62], [0.84, 0.76, -0.62]],
    [[0.84, -0.06, 0.6], [0.9, 0.36, 0.6], [0.82, 0.72, 0.6]],
    [[0.8, 0.3, 0.8], [0.84, 0.44, 0.8], [0.76, 0.72, 0.8]],
  ];
  k.hull(tub, [IRON, null], [1, 2, 3], 'iron');
  k.hull(tub, [null, paint], [2, 3]);
  // The bonnet, which gets narrower towards the nose.
  const nose: XYZ[][] = [
    [[0.76, 0.3, 0.8], [0.76, 0.66, 0.8], [0.66, 0.76, 0.8], [0.2, 0.8, 0.8], [0, 0.8, 0.8]],
    [[0.64, 0.24, 1.76], [0.64, 0.58, 1.78], [0.56, 0.67, 1.76], [0.2, 0.7, 1.76], [0, 0.7, 1.76]],
  ];
  k.hull(nose, [paint, paint, paint, trim]);
  k.hull([[[0.84, 0.78, -0.86], [0.7, 0.79, -0.86]], [[0.82, 0.72, 0.6], [0.7, 0.73, 0.6]]], [paint]);

  for (const x of [-1, 1]) {
    // Flat mudguards with a bent front and back.
    for (const [z, d] of [[1.3, 1], [-1.3, -1]]) {
      const lip: [number, number][] = [[z + d * 0.72, 0.1], [z + d * 0.5, 0.42], [z - d * 0.42, 0.45], [z - d * 0.66, 0.2]];
      for (let i = 0; i < 3; i++) {
        const [[za, ya], [zb, yb]] = [lip[i], lip[i + 1]];
        const long = Math.hypot(zb - za, yb - ya);
        k.plate([0.5, 0.035, long + 0.02], [x * 0.98, (ya + yb) / 2, (za + zb) / 2], IRON, 'iron', [-Math.atan2((yb - ya) * Math.sign(zb - za), Math.abs(zb - za)), 0, 0]);
      }
      k.plate([0.03, 0.1, 0.9], [x * 1.235, 0.4, z], IRON, 'iron');
    }
    // Armour on the door, with a slot, and a stripe.
    k.plate([0.045, 0.34, 0.86], [x * 0.925, 0.16, 0], '#6b625b', 'iron');
    k.plate([0.04, 0.13, 1.0], [x * 0.895, 0.56, 0], trim, 'paint', [0, 0, x * 0.14]);
    k.plate([0.04, 0.4, 0.62], [x * 0.79, 1.02, -0.3], IRON, 'iron', [0, 0, x * 0.13]);
    k.plate([0.045, 0.07, 0.42], [x * 0.792, 1.06, -0.3], '#080808', 'matte', [0, 0, x * 0.13]);
    // Step bar.
    k.tube([[x * 0.84, -0.06, 0.66], [x * 1.04, -0.14, 0.52], [x * 1.04, -0.14, -0.52], [x * 0.84, -0.06, -0.66]], 0.05, PIPE, 'iron', 0.1);
    // Cage.
    k.tube([[x * 0.74, 0.7, 0.62], [x * 0.68, 1.36, 0.32], [x * 0.68, 1.42, -1.1], [x * 0.76, 0.74, -1.66]], 0.055, PIPE, 'iron', 0.12);
    k.tube([[x * 0.8, 0.74, -0.66], [x * 0.68, 1.4, -0.62]], 0.05, PIPE, 'iron');
    k.tube([[x * 0.76, 0.78, -1.6], [x * 0.68, 1.38, -0.68]], 0.035, PIPE, 'iron');
    // Exhausts that rise behind the cab.
    k.tube([[x * 0.86, 0.3, -0.72], [x * 0.98, 0.5, -0.76], [x * 0.98, 1.5, -0.8], [x * 1.0, 1.6, -0.92]], 0.05, '#6b5f55', 'iron', 0.08);
    k.cyl(0.075, 0.5, [x * 0.98, 1.02, -0.78], '#3a3431', 'iron', [0, 0, 0], 10);
    k.plate([0.2, 0.15, 0.05], [x * 1.0, 0.92, 0.56], DARK, 'iron');
    k.tube([[x * 0.76, 0.8, 0.58], [x * 0.96, 0.9, 0.56]], 0.018, DARK);
    barredTail(k, x * 0.72, 0.56, -1.82, 0.17, 0.22);
    // Slits cut in the plate where the windscreen was.
    k.plate([0.6, 0.09, 0.05], [x * 0.33, 1.08, 0.5], '#080808', 'matte', [-0.42, 0, 0]);
  }
  // The windscreen is one sheet of steel above the slits and one below.
  k.plate([1.38, 0.22, 0.035], [0, 0.88, 0.575], IRON, 'iron', [-0.42, 0, 0]);
  k.plate([1.34, 0.13, 0.035], [0, 1.23, 0.42], paint, 'paint', [-0.42, 0, 0]);
  for (const x of [-0.66, 0, 0.66]) k.plate([0.07, 0.4, 0.04], [x, 1.08, 0.5], IRON, 'iron', [-0.42, 0, 0]);
  for (const z of [-0.62, -1.1]) k.tube([[-0.68, 1.41, z], [0.68, 1.41, z]], 0.045, PIPE, 'iron');
  // Roof rack with cans, a rolled cover and lamps.
  k.plate([1.36, 0.04, 0.96], [0, 1.44, -0.16], paint, 'paint');
  k.plate([0.36, 0.045, 0.97], [0, 1.443, -0.16], trim, 'paint');
  for (const x of [-0.62, 0.62]) k.tube([[x, 1.46, 0.28], [x, 1.58, 0.24], [x, 1.58, -0.6], [x, 1.46, -0.64]], 0.02, PIPE, 'iron', 0.04);
  can(k, [-0.4, 1.55, -0.46], '#8e2318', 0.1);
  can(k, [-0.4, 1.55, -0.08], '#5b5d3a', -0.06);
  k.cyl(0.12, 0.74, [0.22, 1.58, -0.36], '#4b4234', 'matte', [0, 0, Math.PI / 2], 10);
  for (const x of [0, 0.44]) k.add(new THREE.TorusGeometry(0.124, 0.012, 4, 12), '#171616', 'matte', mat([x, 1.58, -0.36], [0, Math.PI / 2, 0]));
  lightBar(k, 1.57, 0.3, [-0.5, -0.17, 0.17, 0.5], 0.105);

  // The face: seven slots, round lamps, and a bull bar with spikes.
  k.sheet([0.64, 0.62, 1.78], [-0.64, 0.62, 1.78], [-0.64, 0.2, 1.8], [0.64, 0.2, 1.8], IRON, 'iron');
  for (let i = -3; i <= 3; i++) k.box([0.055, 0.3, 0.03], [i * 0.1, 0.43, 1.8], '#080808', 'matte', [0, 0, 0], 0);
  for (const x of [-0.5, 0.5]) lamp(k, 0.115, [x, 0.45, 1.83]);
  k.plate([1.76, 0.26, 0.16], [0, 0.06, 1.98], IRON, 'iron');
  k.plate([0.5, 0.262, 0.165], [0, 0.06, 1.98], trim, 'paint');
  for (const x of [-0.74, -0.44, 0.44, 0.74]) spike(k, [x, 0.06, 2.05], 0.26, [Math.PI / 2, 0, 0]);
  k.tube([[-0.68, 0.14, 2.02], [-0.6, 0.6, 2.06], [0.6, 0.6, 2.06], [0.68, 0.14, 2.02]], 0.04, PIPE, 'iron');
  for (const x of [-0.25, 0.25]) k.tube([[x, 0.16, 2.04], [x, 0.6, 2.06]], 0.03, PIPE, 'iron');

  // The back: a spare wheel, and a bumper with a stripe.
  k.sheet([-0.84, 0.78, -1.76], [0.84, 0.78, -1.76], [0.88, 0.5, -1.78], [-0.88, 0.5, -1.78], paint);
  k.sheet([-0.88, 0.5, -1.78], [0.88, 0.5, -1.78], [0.8, 0.22, -1.78], [-0.8, 0.22, -1.78], IRON, 'iron');
  addWheel(k, 'jeep', mat([0, 0.72, -1.98], [0, Math.PI / 2, 0]).scale(new THREE.Vector3(0.62, 0.8, 0.8)));
  k.plate([1.74, 0.22, 0.14], [0, 0.04, -1.9], IRON, 'iron');
  for (const x of [-0.62, 0.62]) k.plate([0.3, 0.222, 0.145], [x, 0.04, -1.9], trim, 'paint');
  for (const x of [-0.4, 0.4]) k.add(new THREE.TorusGeometry(0.075, 0.022, 5, 12), '#8b837b', 'metal', mat([x, -0.04, -2.0], [0, Math.PI / 2, 0]));

  // Inside.
  k.box([1.56, 0.08, 2.4], [0, 0.0, -0.4], '#252322', 'matte', [0, 0, 0], 0);
  k.box([1.1, 0.4, 0.9], [0, 0.4, -1.3], '#1d1c1c', 'matte', [0, 0, 0], 0);
  k.box([1.1, 0.4, 0.9], [0, 0.4, 1.25], '#1d1c1c', 'matte', [0, 0, 0], 0);
  k.box([1.5, 0.14, 0.24], [0, 0.7, 0.52], '#1a1919', 'matte', [0, 0, 0], 0.05);
  seats(k, 0.16, -0.2, 0.36);
  seatedDriver(k, [0.36, 0.28, -0.24], look, 1.02);
  k.add(new THREE.TorusGeometry(0.16, 0.024, 6, 18), DARK, 'matte', mat([0.36, 0.68, 0.28], [-0.5, 0, 0]));
  return k;
}
