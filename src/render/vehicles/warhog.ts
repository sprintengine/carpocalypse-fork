import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import { pose } from '../../sim/ragdoll';
import { v3 } from '../../sim/vec';
import { markOf } from './livery';
import { chain, holed, IRON, lamp, PIPE, spike } from './parts';
import { beam, both, fang, guard, on, RAKE, shell, type Ride } from './ride';
const front = { r: 0.45, wide: 0.34, z: 0.98 }, back = { r: 0.52, wide: 0.54, z: -0.86 };
const Y = back.r - 0.72;
/** A broad cruiser with an engine that sticks out on both sides, six pipes, and lamps that scowl over a jaw of steel teeth. */
export const warhog: Ride = {
  front, back,
  pose: pose(v3(0, 0.5, -0.42), {
    torso: v3(0, 1, 0.55), head: v3(0, 1, 0.3),
    armL: v3(0.75, -0.8, 0.75), armR: v3(-0.75, -0.8, 0.75), handL: v3(0.18, -0.06, 1), handR: v3(-0.18, -0.06, 1),
    thighL: v3(0.55, -0.12, 1), thighR: v3(-0.55, -0.12, 1), shinL: v3(0.05, -1, 0.25), shinR: v3(-0.05, -1, 0.25),
  }),
  body(l, k = new Kit(true)) {
    const B = shell(l), M = markOf(l), STEEL = '#8b8580';
    // One thick frame tube over the engine and two below it.
    both((x) => {
      k.tube([[x * 0.05, 0.6, 0.52], [x * 0.17, 0.1, 0.56], [x * 0.18, -0.42, 0.42], [x * 0.18, -0.42, -0.3], [x * 0.2, 0.2, -0.5]], 0.04, PIPE, 'iron', 0.12);
      beam(k, [x * 0.26, -0.2, -0.28], [x * 0.37, Y, back.z - 0.08], 0.06, 0.16, B, 'iron');
      k.cyl(0.09, 0.06, [x * 0.41, Y, back.z], STEEL, 'metal', [0, 0, Math.PI / 2], 8);
      spike(k, [x * 0.43, Y, back.z], 0.16, [0, 0, x * -Math.PI / 2]);
    });
    // The engine: four fat cylinders in a V across the bike, which stick out on both sides.
    k.box([0.36, 0.34, 0.74], [0, -0.22, 0.04], '#2a2827', 'iron', [0, 0, 0], 0.07);
    both((x) => {
      for (const z of [-0.12, 0.22]) {
        const m = mat([x * 0.1, -0.08, z], [0, 0, x * -0.75]);
        k.add(new THREE.CylinderGeometry(0.12, 0.12, 0.34, 12), '#201e1d', 'iron', m.clone().multiply(mat([0, 0.17, 0])));
        for (let i = 0; i < 6; i++) k.add(new THREE.CylinderGeometry(0.155, 0.155, 0.018, 14), STEEL, 'metal', m.clone().multiply(mat([0, 0.1 + i * 0.04, 0])));
        k.add(new THREE.BoxGeometry(0.24, 0.09, 0.27), '#2a2829', 'iron', m.clone().multiply(mat([0, 0.38, 0])));
        k.add(new THREE.BoxGeometry(0.05, 0.02, 0.24), M, 'paint', m.clone().multiply(mat([0, 0.43, 0])));
      }
      k.cyl(0.16, 0.06, [x * 0.2, -0.28, -0.22], STEEL, 'metal', [0, 0, Math.PI / 2], 16);
      k.cyl(0.12, 0.06, [x * 0.2, -0.28, 0.26], IRON, 'iron', [0, 0, Math.PI / 2], 14);
      k.box([0.18, 0.035, 0.12], [x * 0.33, -0.34, 0.0], PIPE, 'iron', [0, 0, 0], 0);
      // Three pipes on each side, cut off at a slant.
      for (const i of [0, 1, 2]) {
        const [y, z] = [-0.38 + i * 0.13, -0.86 + i * 0.12];
        k.tube([[x * 0.3, 0.06, 0.34 - i * 0.2], [x * 0.41, -0.06 + i * 0.03, 0.38 - i * 0.22], [x * 0.42, y, 0.1 - i * 0.12], [x * 0.43, y, z + 0.34]], 0.042, '#7a6f66', 'iron', 0.09);
        holed(k, [x * 0.44, y + 0.03, z + 0.1], 0.062, 0.56, [-1.45, 0, 0], 3);
        k.cyl(0.048, 0.02, [x * 0.44, y + 0.065, z - 0.182], '#ff6a1a', 'glow', [-1.45, 0, 0], 10);
      }
      // Jets below the seat.
      k.box([0.2, 0.05, 0.08], [x * 0.22, 0.34, -0.62], PIPE, 'iron', [0, 0, 0], 0);
      k.cyl(0.075, 0.3, [x * 0.33, 0.31, -0.62], '#4a4542', 'iron', [0, 0, 0], 10);
      k.cyl(0.09, 0.1, [x * 0.33, 0.145, -0.62], PIPE, 'iron', [0, 0, 0], 10, 0.05);
      k.cyl(0.062, 0.02, [x * 0.33, 0.088, -0.62], '#ff6a1a', 'glow', [0, 0, 0], 10);
    });
    // A tank as broad as a bull's neck, split by a spine of steel, with a scoop.
    const tank: XYZ[][] = [
      [[0.1, 0.32, -0.24], [0.13, 0.4, -0.24], [0.06, 0.47, -0.24], [0, 0.48, -0.24]],
      [[0.2, 0.3, -0.04], [0.25, 0.46, -0.04], [0.15, 0.6, -0.04], [0, 0.62, -0.04]],
      [[0.26, 0.32, 0.22], [0.33, 0.52, 0.22], [0.2, 0.7, 0.2], [0, 0.73, 0.2]],
      [[0.22, 0.4, 0.46], [0.27, 0.56, 0.46], [0.15, 0.71, 0.43], [0, 0.73, 0.43]],
      [[0.1, 0.5, 0.58], [0.13, 0.58, 0.58], [0.07, 0.67, 0.55], [0, 0.68, 0.55]],
    ];
    k.hull(tank, [B, B, B], [2], 'iron');
    k.hull(tank.map((r) => [[0.06, r[3][1] + 0.012, r[3][2]], [0, r[3][1] + 0.02, r[3][2]]] as XYZ[]), [M]);
    both((x) => {
      k.plate([0.03, 0.2, 0.4], [x * 0.3, 0.32, 0.26], '#2a2829', 'iron', [0, x * 0.05, x * 0.25]);
      for (const i of [0, 1, 2]) beam(k, [x * 0.325, 0.25, 0.14 + i * 0.1], [x * 0.3, 0.38, 0.2 + i * 0.1], 0.02, 0.03, '#ff2a0a', 'glow', [0, 0, 1]);
    });
    k.box([0.36, 0.1, 0.4], [0, 0.36, -0.44], '#171515', 'matte', [0.1, 0, 0], 0.045);
    k.box([0.3, 0.18, 0.09], [0, 0.46, -0.68], '#171515', 'matte', [-0.4, 0, 0], 0.04);
    guard(k, B, Y, back.z, back.r + 0.06, 0.34, -1.35, 0.55, 'iron', 9, 0.7);
    guard(k, M, Y, back.z, back.r + 0.075, 0.06, -1.3, 0.0, 'paint', 7, 1);
    for (const t of [-1.15, -0.85, -0.55, -0.25]) both((x) => spike(k, [x * 0.2, Y + Math.cos(t) * (back.r + 0.05), back.z + Math.sin(t) * (back.r + 0.05)], 0.17, [t - 0.3, 0, x * -0.3]));
    k.box([0.4, 0.05, 0.03], [0, Y + 0.16, back.z - 0.6], '#ff1d10', 'glow', [0.2, 0, 0], 0);
    chain(k, [0.29, -0.08, -0.26], [0.32, Y + 0.16, back.z], 0, 0.026);
    chain(k, [0.29, -0.34, -0.26], [0.32, Y - 0.16, back.z], 0.01, 0.026);
    return k;
  },
  fork(l, k = new Kit(true)) {
    const B = shell(l), M = markOf(l);
    both((x) => {
      k.cyl(0.05, 1.0, on(x * 0.23, 0.5), '#8b8580', 'metal', [RAKE, 0, 0], 12);
      k.cyl(0.07, 0.56, on(x * 0.23, 0.28), '#1d1c1e', 'metal', [RAKE, 0, 0], 12);
      beam(k, on(x * 0.29, 0.04), on(x * 0.29, 0.54), 0.03, 0.16, B, 'iron', [0, 0, 1]);
      spike(k, on(x * 0.24, 0), 0.14, [0, 0, x * -Math.PI / 2]);
      k.tube([on(x * 0.05, 1.04, -0.02), on(x * 0.3, 1.06, -0.05), on(x * 0.62, 0.98, -0.2)], 0.03, PIPE, 'iron', 0.08);
      beam(k, on(x * 0.45, 1.022, -0.12), on(x * 0.62, 0.98, -0.2), 0.065, 0.065, '#171616', 'matte');
      k.plate([0.24, 0.17, 0.03], on(x * 0.54, 1.0, -0.05), B, 'iron', [-0.3, x * 0.35, 0]);
      for (const d of [-0.07, 0, 0.07]) spike(k, on(x * (0.54 + d), 1.0, -0.02), 0.12, [Math.PI / 2 - 0.1, 0, 0]);
    });
    for (const up of [0.66, 1.0]) k.plate([0.6, 0.08, 0.17], on(0, up), IRON, 'iron', [RAKE, 0, 0]);
    // The face: two lamps under one heavy brow, over a jaw of bars.
    k.hull([
      [[0.24, 0.58, -0.3], [0.3, 0.8, -0.34], [0.2, 1.0, -0.38], [0, 1.04, -0.38]],
      [[0.22, 0.56, -0.02], [0.29, 0.76, -0.04], [0.19, 0.94, -0.08], [0, 0.96, -0.06]],
    ], [B, B, B], [], 'iron');
    k.box([0.46, 0.34, 0.03], [0, 0.74, -0.05], '#0d0b0b', 'matte', [0, 0, 0], 0);
    both((x) => {
      lamp(k, 0.09, [x * 0.145, 0.77, 0.0], '#ff5a14');
      beam(k, [x * -0.01, 0.785, 0.07], [x * 0.3, 0.935, -0.02], 0.2, 0.09, B, 'iron');
      beam(k, [x * 0.1, 0.885, 0.05], [x * 0.29, 0.978, -0.01], 0.06, 0.014, M, 'paint');
      for (const i of [0, 1, 2]) fang(k, [x * (0.04 + i * 0.075), 0.7, 0.02], [x * (0.04 + i * 0.07), 0.5 + i * 0.03, 0.08], 0.03, '#a39c94', 'metal', 4);
      for (const i of [0, 1]) fang(k, [x * (0.08 + i * 0.075), 0.5, 0.03], [x * (0.08 + i * 0.07), 0.62, 0.06], 0.024, '#a39c94', 'metal', 4);
      fang(k, [x * 0.27, 0.92, -0.06], [x * 0.42, 1.1, -0.2], 0.045);
    });
    k.plate([0.5, 0.06, 0.12], [0, 0.49, 0.0], IRON, 'iron');
    guard(k, B, 0, 0, front.r + 0.06, 0.23, -1.0, 0.5, 'iron', 7, 0.6);
    return k;
  },
};
