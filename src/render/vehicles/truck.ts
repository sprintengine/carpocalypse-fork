import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import { SPECS } from '../../sim/vehicle';
import { bodyOf, markOf, type Livery } from './livery';
import { axles, barredTail, chain, DARK, hazard, holed, IRON, lamp, onSide, PIPE, skull, spike, TRUCK_WHEEL } from './parts';

/** Where the two back axles are. The physics has one, halfway between them. */
export const TANDEM: [number, number] = [-0.86, -2.22];

/** The hinge of the bumper that throws people into the air, in metres from the middle of the truck. */
export const HINGE = { y: 0.1, z: 2.35 };
/** That bumper: a heavy bar on two arms, which reaches past whatever else is bolted on in front. The hinge is at zero. */
export function bumper(look: Livery, k = new Kit(true)): Kit {
  for (const x of [-1, 1]) {
    k.cyl(0.13, 0.16, [x * 1.62, 0, 0], '#6d655e', 'metal', [0, 0, Math.PI / 2], 12);
    k.box([0.5, 0.12, 0.12], [x * 1.38, 0, -0.02], '#3a3431', 'iron', [0, 0, 0], 0);
    k.tube([[x * 1.62, 0, 0], [x * 1.62, -0.4, 0.3], [x * 1.62, -0.5, 1.06]], 0.075, PIPE, 'iron', 0.12);
    k.plate([0.14, 0.34, 0.24], [x * 1.62, -0.46, 1.04], bodyOf(look), 'iron');
    spike(k, [x * 1.69, -0.46, 1.04], 0.24, [0, 0, x * -Math.PI / 2], 0.07);
  }
  k.plate([3.24, 0.24, 0.13], [0, -0.48, 1.06], IRON, 'iron');
  hazard(k, mat([0, -0.48, 1.13]), 2.9, 0.19, markOf(look), 9);
  k.tube([[-1.62, -0.34, 1.05], [1.62, -0.34, 1.05]], 0.045, '#8b8580', 'metal');
  return k;
}

/** A long-nosed hauler on six wheels, with a plough in front and an open bed behind. */
export function truck(look: Livery, k = new Kit(true), bare = false): Kit {
  const mark = markOf(look);
  const BODY = bodyOf(look);
  const spec = SPECS.truck;
  axles(k, 'truck', 0.5, [spec.front, ...TANDEM], spec.wheelR - TRUCK_WHEEL);
  k.box([1.0, 0.24, 5.0], [0, 0.06, -0.2], '#2a2726', 'matte', [0, 0, 0], 0);

  // The long bonnet, up to a tall square grille.
  const bonnet: XYZ[][] = [
    [[0.8, 0.3, 0.66], [0.84, 0.8, 0.66], [0.72, 1.2, 0.66], [0.36, 1.27, 0.66], [0.32, 1.27, 0.66], [0.27, 1.27, 0.66], [0, 1.28, 0.66]],
    [[0.62, 0.26, 1.7], [0.64, 0.76, 1.7], [0.58, 1.14, 1.7], [0.36, 1.21, 1.7], [0.32, 1.21, 1.7], [0.27, 1.21, 1.7], [0, 1.22, 1.7]],
    [[0.54, 0.22, 2.36], [0.55, 0.72, 2.36], [0.53, 1.1, 2.34], [0.36, 1.16, 2.33], [0.32, 1.16, 2.33], [0.27, 1.16, 2.33], [0, 1.17, 2.33]],
  ];
  k.hull(bonnet, [IRON, BODY, BODY, null, DARK, null], [1], 'iron');
  k.hull(bonnet, [null, null, null, mark, null, mark], [1]);

  // The cab.
  const cab: XYZ[][] = [
    [[0.94, 0.46, -0.54], [0.97, 0.7, -0.54], [0.94, 1.16, -0.54]],
    [[0.94, 0.36, -0.3], [0.97, 0.7, -0.3], [0.94, 1.16, -0.3]],
    [[0.94, -0.02, 0.0], [0.97, 0.7, 0.0], [0.93, 1.16, 0.0]],
    [[0.94, -0.02, 0.66], [0.97, 0.7, 0.66], [0.9, 1.16, 0.66]],
  ];
  k.hull(cab, [IRON, BODY], [2], 'iron');
  const roof: XYZ[][] = [
    [[0.93, 1.16, -0.54], [0.78, 1.7, -0.5], [0.7, 1.8, -0.48], [0, 1.84, -0.48]],
    [[0.92, 1.16, -0.36], [0.78, 1.7, -0.36], [0.7, 1.8, -0.36], [0, 1.84, -0.36]],
    [[0.9, 1.16, 0.6], [0.76, 1.68, 0.2], [0.68, 1.77, 0.18], [0, 1.81, 0.2]],
  ];
  k.hull([roof[0], roof[1]], [BODY, null, null], [], 'iron');
  k.hull(roof, [null, BODY, BODY], [1], 'iron');
  k.hull([[[0.9, 1.16, 0.66], [0, 1.16, 0.66]], [[0.72, 1.27, 0.64], [0, 1.28, 0.64]]], [BODY], [], 'iron');
  k.profile([[-0.46, 1.14], [0.58, 1.14], [0.18, 1.72], [-0.44, 1.74]], 1.5, '#0d0b0b', 'glass', 0, 0.02);
  // Slats instead of a windscreen, and posts beside them.
  for (let i = 0; i < 7; i++) k.plate([1.5 - i * 0.03, 0.05, 0.05], [0, 1.24 + i * 0.07, 0.56 - i * 0.053], '#5f5852', 'iron', [0.1, 0, 0]);
  k.plate([1.6, 0.6, 0.05], [0, 1.46, -0.52], BODY, 'iron');
  k.plate([1.0, 0.24, 0.06], [0, 1.52, -0.53], '#080808', 'matte');

  for (const x of [-1, 1]) {
    k.tube([[x * 0.86, 1.18, 0.64], [x * 0.74, 1.74, 0.21]], 0.05, BODY, 'iron');
    for (let i = 0; i < 5; i++) k.plate([0.03, 0.035, 0.6 - i * 0.06], [x * (0.91 - i * 0.026), 1.24 + i * 0.085, 0.0 - i * 0.02], '#5f5852', 'iron', [0, 0, x * 0.28]);
    hazard(k, onSide(x, [0.985, 0.76, 0.06], 0.02), 0.84, 0.6, mark, 3, -x);
    k.box([0.04, 0.04, 0.2], [x * 0.98, 1.09, -0.26], '#8b8580', 'metal', [0, 0, 0], 0);
    // Slats in the bonnet.
    for (let i = 0; i < 4; i++) k.box([0.03, 0.17, 0.05], [x * 0.8, 1.0, 0.84 + i * 0.1], '#080808', 'matte', [0.3, x * -0.17, x * 0.3], 0);
    k.plate([0.03, 0.1, 0.6], [x * 0.655, 0.98, 1.62], '#141313', 'iron', [0, x * -0.12, x * 0.16]);
    // Angular wings over the front wheels, with lamps on their ends.
    const lip: [number, number][] = [[2.3, 0.56], [2.06, 0.62], [1.2, 0.68], [0.72, -0.06]];
    for (let i = 0; i < 3; i++) {
      const [[za, ya], [zb, yb]] = [lip[i], lip[i + 1]];
      const tip = Math.atan2(yb - ya, za - zb);
      k.plate([0.66, 0.05, Math.hypot(zb - za, yb - ya) + 0.03], [x * 1.0, (ya + yb) / 2, (za + zb) / 2], '#5f5852', 'iron', [tip, 0, 0]);
      k.plate([0.045, 0.16, Math.hypot(zb - za, yb - ya) + 0.06], [x * 1.33, (ya + yb) / 2 - 0.05, (za + zb) / 2], BODY, 'iron', [tip, 0, 0]);
    }
    k.plate([0.54, 0.3, 0.2], [x * 0.88, 0.78, 2.24], BODY, 'iron');
    k.plate([0.46, 0.21, 0.02], [x * 0.88, 0.78, 2.35], '#0c0c0c', 'matte');
    for (const dx of [-0.11, 0.11]) k.box([0.18, 0.16, 0.03], [x * 0.88 + dx, 0.78, 2.36], '#ffe2a0', 'glow', [0, 0, 0], 0);
    for (const t of [-0.05, 0.05]) k.box([0.5, 0.014, 0.02], [x * 0.88, 0.78 + t, 2.4], '#4a433e', 'metal', [0, 0, 0], 0);
    for (const t of [-0.2, -0.1, 0, 0.1, 0.2]) k.box([0.014, 0.24, 0.02], [x * 0.88 + t, 0.78, 2.4], '#4a433e', 'metal', [0, 0, 0], 0);
    k.tube([[x * 0.9, 1.1, 0.62], [x * 1.14, 1.16, 0.72], [x * 1.16, 1.3, 0.72]], 0.02, DARK, 'iron', 0.05);
    k.plate([0.2, 0.24, 0.06], [x * 1.18, 1.38, 0.72], '#5f5852', 'iron');
    // A tank and a tool box between the wheels.
    holed(k, [x * 0.98, -0.12, 0.44], 0.16, 0.46, [Math.PI / 2, 0, 0], 3);
    k.plate([0.3, 0.3, 0.1], [x * 0.98, -0.1, 0.12], '#5f5852', 'iron');
    // One tall stack on each side, behind a shield with holes.
    k.tube([[x * 0.86, 0.5, -0.62], [x * 0.98, 0.66, -0.68], [x * 0.98, 2.2, -0.68], [x * 1.0, 2.36, -0.86]], 0.085, '#8b8580', 'iron', 0.12);
    holed(k, [x * 0.98, 1.46, -0.68], 0.125, 1.0, [0, 0, 0], 3);
    k.cyl(0.066, 0.02, [x * 1.001, 2.366, -0.868], '#ff6a1a', 'glow', [-2.3, 0, 0], 10);
    // The bed: plank walls whose lower edge follows the wheels, and chains with hooks.
    const wall: [number, number][] = [[-0.76, 0.42], [-1.02, 0.56], [-1.3, 0.42], [-1.78, 0.42], [-2.02, 0.56], [-2.42, 0.56], [-2.7, 0.42]];
    for (let i = 0; i + 1 < wall.length; i++) {
      const [[za, ya], [zb, yb]] = [wall[i], wall[i + 1]];
      const c: [XYZ, XYZ, XYZ, XYZ] = [[x * 1.12, ya, za], [x * 1.12, yb, zb], [x * 1.14, 1.06, zb], [x * 1.14, 1.06, za]];
      if (x > 0) k.sheet(...c, BODY, 'iron', true);
      else k.sheet(c[1], c[0], c[3], c[2], BODY, 'iron', true);
    }
    for (const y of [0.76, 0.92]) k.box([0.012, 0.018, 1.92], [x * 1.138, y, -1.73], '#0c0c0c', 'matte', [0, 0, 0], 0);
    k.plate([0.1, 0.07, 2.0], [x * 1.13, 1.09, -1.73], '#5f5852', 'iron');
    for (const z of [-0.84, -1.72, -2.62]) {
      k.plate([0.06, 0.6, 0.1], [x * 1.15, 0.82, z], '#5f5852', 'iron');
      k.add(new THREE.TorusGeometry(0.075, 0.024, 5, 10, Math.PI * 1.5), '#8b8580', 'metal', mat([x * 1.2, 0.62, z], [0, Math.PI / 2, 0]).multiply(mat([0, 0, 0], [0, 0, -2.4])));
    }
    chain(k, [x * 1.19, 1.0, -0.86], [x * 1.19, 1.0, -1.7], 0.2, 0.042);
    chain(k, [x * 1.19, 1.0, -1.74], [x * 1.19, 1.0, -2.6], 0.2, 0.042);
    barredTail(k, x * 0.88, 0.6, -2.76, 0.34, 0.22);
    k.plate([0.16, 0.3, 0.06], [x * 0.42, 0.4, -2.76], '#5f5852', 'iron');
    // The plough: two hollow blades that meet in a point.
    const blade = (t: number, up: number): XYZ => [x * 1.28 * t, up > 0 ? 0.26 + t * 0.3 : -0.62, (up > 0 ? 2.64 : 2.86) - t * 0.46];
    const c: [XYZ, XYZ, XYZ, XYZ] = [blade(0, 1), blade(0, -1), blade(1, -1), blade(1, 1)];
    if (x > 0) k.sheet(...c, IRON, 'iron', true);
    else k.sheet(c[1], c[0], c[3], c[2], IRON, 'iron', true);
    for (const [a, b] of [[0.3, 0.46], [0.58, 0.74], [0.84, 0.98]]) {
      // Stripes lean outwards on both blades.
      const lift = (p: XYZ): XYZ => [p[0] + x * 0.004, p[1], p[2] + 0.012];
      const mid = (t: number, h: number): XYZ => {
        const [lo, hi] = [blade(t, -1), blade(t, 1)];
        return lift([lo[0], lo[1] + (hi[1] - lo[1]) * h, lo[2] + (hi[2] - lo[2]) * h]);
      };
      const s: [XYZ, XYZ, XYZ, XYZ] = [mid(a - 0.12, 0.9), mid(a, 0.12), mid(b, 0.12), mid(b - 0.12, 0.9)];
      if (x > 0) k.sheet(...s, mark, 'paint');
      else k.sheet(s[1], s[0], s[3], s[2], mark, 'paint');
    }
    k.tube([blade(0, 1), blade(1, 1)], 0.045, '#5f5852', 'iron');
    k.tube([blade(0, -1), blade(1, -1)], 0.05, '#6d655e', 'iron');
    k.tube([blade(1, 1), blade(1, -1)], 0.04, '#5f5852', 'iron');
    k.box([0.1, 0.14, 0.9], [x * 0.46, -0.08, 2.2], '#3a3431', 'iron', [0, 0, 0], 0);
    spike(k, [x * 0.34, 0.12, 2.6], 0.36, [Math.PI / 2, 0, x * -0.25], 0.085);
    // Lamps on the roof.
    lamp(k, 0.09, [x * 0.5, 1.92, 0.1], '#ffe2a0');
    k.tube([[x * 0.72, 1.86, 0.1], [x * 0.72, 1.9, -0.44], [x * 0.2, 1.92, -0.46]], 0.024, PIPE, 'iron', 0.08);
    // The cage behind the cab, with a cross.
    k.tube([[x * 0.72, 0.6, -0.9], [x * 0.7, 1.7, -0.84], [x * 0.7, 1.6, -1.04], [x * 0.8, 1.06, -1.44]], 0.045, PIPE, 'iron', 0.08);
    k.tube([[x * 0.7, 1.64, -1.0], [x * -0.74, 0.98, -1.06]], 0.045, '#5f5852', 'iron');
  }
  for (const [y, z] of [[1.66, -1.0], [1.06, -1.44]]) k.tube([[-0.74, y, z], [0.74, y, z]], 0.045, PIPE, 'iron');
  for (const x of [-0.24, 0, 0.24]) k.ball(0.035, [x, 1.85, 0.12], '#ff8a1c', 'glow');
  if (!bare) skull(k, [0, 0.02, 2.76], 0.46);

  // The grille.
  k.plate([1.12, 0.94, 0.12], [0, 0.72, 2.36], '#0c0c0c', 'matte');
  for (const x of [-0.56, 0.56]) k.plate([0.1, 1.04, 0.18], [x, 0.7, 2.37], '#5f5852', 'iron');
  k.plate([1.22, 0.1, 0.18], [0, 1.18, 2.37], '#5f5852', 'iron');
  for (let i = -3; i <= 3; i++) k.box([0.035, 0.88, 0.05], [i * 0.135, 0.7, 2.44], '#6d655e', 'metal', [0, 0, 0], 0);
  spike(k, [0, 1.2, 2.3], 0.16, [0, 0, 0]);

  // Floor of the bed, tailgate, and a shackle.
  k.box([2.2, 0.08, 1.94], [0, 0.6, -1.73], '#252322', 'matte', [0, 0, 0], 0);
  k.plate([2.26, 0.56, 0.06], [0, 0.8, -2.72], BODY, 'iron');
  k.plate([2.34, 0.08, 0.1], [0, 1.09, -2.72], '#5f5852', 'iron');
  hazard(k, mat([0, 0.86, -2.77], [0, Math.PI, 0]), 1.2, 0.36, mark, 3, 1);
  k.plate([2.1, 0.2, 0.12], [0, 0.42, -2.7], IRON, 'iron');
  k.add(new THREE.TorusGeometry(0.11, 0.034, 6, 12), '#8b8580', 'metal', mat([0, 0.26, -2.8]));
  // What it carries: a drum, a tyre and a crate.
  k.cyl(0.25, 0.66, [-0.5, 0.97, -1.96], '#7d2418', 'iron', [0, 0, 0], 14);
  k.cyl(0.25, 0.66, [-0.5, 0.97, -2.44], '#4d4f36', 'iron', [0, 0, 0], 14);
  k.plate([0.8, 0.42, 0.7], [0.5, 0.86, -2.2], '#5a4a38', 'iron', [0, 0.12, 0]);
  return k;
}
