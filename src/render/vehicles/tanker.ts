import * as THREE from 'three';
import { SPECS } from '../../sim/vehicle';
import { Kit, mat, sides, type XYZ } from '../kit';
import { bodyOf, markOf, type Livery } from './livery';
import { axles, barredTail, chain, DARK, hazard, holed, IRON, lamp, onSide, PIPE, skull, spike, TANDEM, wheelOf } from './parts';

const RUST = '#7a4a2e';
const TRIM = '#5f5852';
/** The tank lies along the back: how high its middle is, how wide and how tall it is from there, and where it ends. */
const TANK = { y: 1.2, w: 1.06, h: 0.94, back: -3.12, front: 0.12 };

/** A place on the skin of the tank. `a` goes round from the left side over the top, and `out` is how far it stands off. */
const skin = (a: number, z: number, out = 0): XYZ => [Math.cos(a) * (TANK.w + out), TANK.y + Math.sin(a) * (TANK.h + out), z];

/** The tank itself: rings of steel plates, bands between them, and round ends. */
function tank(k: Kit, body: string, mark: string): void {
  const long = TANK.front - TANK.back;
  const across: XYZ = [Math.PI / 2, 0, 0];
  const mid = (z: number): THREE.Matrix4 => mat([0, TANK.y, z], across).scale(new THREE.Vector3(1, 1, TANK.h / TANK.w));
  const ring = (z: number, l: number, r: number, colour: string, finish: 'iron' | 'paint' | 'metal' = 'iron'): void =>
    void k.add(new THREE.CylinderGeometry(TANK.w * r, TANK.w * r, l, sides(28)), colour, finish, mid(z));
  // No two plates are of the same age.
  const plates = [body, RUST, body, IRON, body];
  plates.forEach((c, i) => ring(TANK.back + (long * (i + 0.5)) / plates.length, long / plates.length, 1, c));
  for (let i = 0; i <= plates.length; i++) ring(TANK.back + (long * i) / plates.length, 0.09, 1.03, TRIM);
  // A painted belt, which says from far away whose it is.
  ring(TANK.back + long * 0.5, long * 0.13, 1.008, mark, 'paint');
  for (const [z, s] of [[TANK.back, -1], [TANK.front, 1]]) {
    k.add(new THREE.SphereGeometry(TANK.w * 0.99, sides(24), 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.24, 1), body, 'iron', mat([0, TANK.y, z], [(s * Math.PI) / 2, 0, 0]).scale(new THREE.Vector3(1, 1, TANK.h / TANK.w)));
  }
  // Rivets along the bands.
  for (let i = 0; i <= plates.length; i++) for (let j = 0; j < 11; j++) {
    const a = (j / 10) * Math.PI * 1.1 - Math.PI * 0.05;
    k.ball(0.026, skin(a, TANK.back + (long * i) / plates.length, 0.035), '#a39c94', 'metal');
  }
}

/** A war rig: an armoured hauler with a bare engine in its nose, and a tank of oil on its back that opens behind. */
export function tanker(look: Livery, k = new Kit(true), bare = false): Kit {
  const mark = markOf(look);
  const BODY = bodyOf(look);
  const spec = SPECS.tanker;
  axles(k, 'tanker', 0.4, [spec.front, ...TANDEM.tanker!], spec.wheelR - wheelOf('tanker'));
  for (const x of [-0.42, 0.42]) k.box([0.2, 0.28, 6.0], [x, 0.06, -0.1], '#2a2726', 'matte', [0, 0, 0], 0);
  tank(k, BODY, mark);

  // The nose, with its lid gone.
  const nose: XYZ[][] = [
    [[0.82, 0.22, 1.62], [0.84, 0.74, 1.62], [0.74, 1.12, 1.62], [0.42, 1.16, 1.62]],
    [[0.66, 0.2, 2.5], [0.68, 0.7, 2.5], [0.6, 1.06, 2.5], [0.4, 1.1, 2.5]],
    [[0.56, 0.18, 3.04], [0.57, 0.66, 3.04], [0.52, 1.0, 3.02], [0.38, 1.04, 3.0]],
  ];
  k.hull(nose, [IRON, BODY, BODY], [1], 'iron');
  k.box([0.84, 0.5, 1.36], [0, 0.82, 2.3], '#1a1818', 'matte', [0, 0, 0], 0);
  // Eight cylinders and a blower that stands out above them.
  for (const x of [-1, 1]) {
    k.box([0.26, 0.2, 1.1], [x * 0.24, 1.14, 2.28], '#8b8580', 'metal', [0, 0, x * -0.6], 0.03);
    for (let i = 0; i < 4; i++) k.tube([[x * 0.36, 1.12, 1.88 + i * 0.27], [x * 0.7, 1.24, 1.84 + i * 0.27], [x * 0.96, 1.42 + i * 0.03, 1.68 + i * 0.27], [x * 1.04, 1.86 + i * 0.04, 1.54 + i * 0.27]], 0.058, i % 2 ? '#6d655e' : '#8b8580', 'iron', 0.12);
    for (let i = 0; i < 4; i++) k.cyl(0.042, 0.02, [x * 1.04, 1.862 + i * 0.04, 1.54 + i * 0.27], '#ff6a1a', 'glow', [-0.3, 0, 0], 8);
  }
  k.box([0.4, 0.26, 0.74], [0, 1.32, 2.26], '#a39c94', 'metal', [0, 0, 0], 0.05);
  for (let i = 0; i < 5; i++) k.box([0.42, 0.03, 0.05], [0, 1.46, 1.98 + i * 0.14], '#5a524b', 'iron', [0, 0, 0], 0);
  k.box([0.46, 0.22, 0.42], [0, 1.58, 2.24], mark, 'paint', [0, 0, 0], 0.05);
  k.plate([0.38, 0.14, 0.02], [0, 1.6, 2.46], '#080808', 'matte');
  k.cyl(0.15, 0.08, [0, 1.3, 2.68], '#5a524b', 'iron', [Math.PI / 2, 0, 0], 14);

  // The cab: low, narrow and shut, with slits to look through.
  const cab: XYZ[][] = [
    [[0.95, 0.02, 0.4], [0.98, 0.72, 0.4], [0.95, 1.18, 0.4]],
    [[0.95, -0.04, 0.9], [0.98, 0.72, 0.9], [0.94, 1.18, 0.9]],
    [[0.95, -0.04, 1.62], [0.98, 0.72, 1.62], [0.9, 1.18, 1.62]],
  ];
  k.hull(cab, [IRON, BODY], [1], 'iron');
  const roof: XYZ[][] = [
    [[0.95, 1.18, 0.4], [0.82, 1.74, 0.4], [0.7, 1.86, 0.42], [0, 1.9, 0.42]],
    [[0.9, 1.18, 1.56], [0.78, 1.7, 1.16], [0.68, 1.81, 1.12], [0, 1.85, 1.14]],
  ];
  k.hull(roof, [null, BODY, BODY], [], 'iron');
  k.hull([[[0.9, 1.18, 1.64], [0, 1.18, 1.64]], [[0.74, 1.17, 1.6], [0, 1.18, 1.6]]], [BODY], [], 'iron');
  k.profile([[0.46, 1.16], [1.54, 1.16], [1.14, 1.76], [0.46, 1.78]], 1.54, '#0d0b0b', 'glass', 0, 0.02);
  for (let i = 0; i < 6; i++) k.plate([1.54 - i * 0.03, 0.055, 0.05], [0, 1.25 + i * 0.085, 1.53 - i * 0.058], TRIM, 'iron', [0.1, 0, 0]);
  // A scoop of armour over the slits.
  k.plate([1.62, 0.05, 0.36], [0, 1.85, 1.26], IRON, 'iron', [0.24, 0, 0]);

  for (const x of [-1, 1]) {
    k.tube([[x * 0.88, 1.2, 1.58], [x * 0.76, 1.76, 1.17]], 0.05, BODY, 'iron');
    for (let i = 0; i < 4; i++) k.plate([0.03, 0.04, 0.72 - i * 0.07], [x * (0.93 - i * 0.03), 1.27 + i * 0.11, 0.86 - i * 0.02], TRIM, 'iron', [0, 0, x * 0.26]);
    hazard(k, onSide(x, [0.985, 0.72, 1.12], 0.02), 0.8, 0.5, mark, 3, -x);
    // Wings over the front wheels, with lamps on their ends.
    const lip: [number, number][] = [[2.98, 0.42], [2.6, 0.62], [1.74, 0.66], [1.3, -0.1]];
    for (let i = 0; i < 3; i++) {
      const [[za, ya], [zb, yb]] = [lip[i], lip[i + 1]];
      const tip = Math.atan2(yb - ya, za - zb);
      k.plate([0.62, 0.05, Math.hypot(zb - za, yb - ya) + 0.03], [x * 1.04, (ya + yb) / 2, (za + zb) / 2], TRIM, 'iron', [tip, 0, 0]);
      k.plate([0.045, 0.17, Math.hypot(zb - za, yb - ya) + 0.06], [x * 1.36, (ya + yb) / 2 - 0.05, (za + zb) / 2], BODY, 'iron', [tip, 0, 0]);
    }
    for (const y of [0.62, 0.86]) lamp(k, 0.105, [x * 0.82, y, 2.98], '#ffe2a0');
    k.tube([[x * 0.82, 0.5, 2.94], [x * 0.82, 0.98, 2.94]], 0.03, PIPE, 'iron');
    // Drums of spare fuel behind the cab, and boards along the tank.
    k.cyl(0.24, 0.6, [x * 1.02, 0.18, 0.62], '#7d2418', 'iron', [Math.PI / 2, 0, 0], 14);
    for (const z of [0.44, 0.8]) k.cyl(0.25, 0.05, [x * 1.02, 0.18, z], TRIM, 'iron', [Math.PI / 2, 0, 0], 14);
    k.plate([0.36, 0.06, 2.9], [x * 1.12, 0.5, -1.62], TRIM, 'iron');
    k.plate([0.05, 0.2, 2.96], [x * 1.3, 0.46, -1.62], BODY, 'iron');
    hazard(k, onSide(x, [1.33, 0.46, -1.62]), 2.8, 0.15, mark, 9, -x);
    for (const z of [-0.28, -1.97, -3.02]) k.tube([[x * 1.26, 0.5, z], [x * 1.22, 1.02, z], [x * 1.0, 1.56, z]], 0.035, PIPE, 'iron', 0.1);
    chain(k, [x * 1.25, 1.0, -0.3], [x * 1.25, 1.0, -1.95], 0.26, 0.05);
    chain(k, [x * 1.25, 1.0, -1.99], [x * 1.25, 1.0, -3.0], 0.2, 0.05);
    // Spikes that keep boarders away, all along the flank.
    for (let i = 0; i < 7; i++) spike(k, skin(x > 0 ? 0.42 : Math.PI - 0.42, TANK.back + 0.26 + i * 0.45), 0.34, [0, 0, x * -1.15], 0.055);
    // A rail along the top.
    const rail = (z: number, up: number): XYZ => [x * 0.4, TANK.y + TANK.h * 0.93 + up, z];
    k.tube([rail(-3.0, 0), rail(-3.0, 0.24), rail(0, 0.24), rail(0, 0)], 0.026, PIPE, 'iron', 0.08);
    for (const z of [-2.25, -1.5, -0.75]) k.tube([rail(z, 0), rail(z, 0.24)], 0.022, PIPE, 'iron');
    // One tall stack on each side of the cab.
    k.tube([[x * 0.9, 0.5, 0.3], [x * 1.04, 0.72, 0.26], [x * 1.04, 2.42, 0.26], [x * 1.08, 2.62, 0.06]], 0.09, '#8b8580', 'iron', 0.12);
    holed(k, [x * 1.04, 1.62, 0.26], 0.135, 1.1, [0, 0, 0], 3);
    k.cyl(0.07, 0.02, [x * 1.081, 2.626, 0.054], '#ff6a1a', 'glow', [-2.3, 0, 0], 10);
    barredTail(k, x * 0.94, 0.44, -3.2, 0.34, 0.2);
    // The ram in front: two blades that meet in a point.
    const blade = (t: number, up: number): XYZ => [x * 1.3 * t, up > 0 ? 0.16 + t * 0.24 : -0.62, (up > 0 ? 3.3 : 3.52) - t * 0.42];
    const c: [XYZ, XYZ, XYZ, XYZ] = [blade(0, 1), blade(0, -1), blade(1, -1), blade(1, 1)];
    if (x > 0) k.sheet(...c, IRON, 'iron', true);
    else k.sheet(c[1], c[0], c[3], c[2], IRON, 'iron', true);
    k.tube([blade(0, 1), blade(1, 1)], 0.05, TRIM, 'iron');
    k.tube([blade(0, -1), blade(1, -1)], 0.055, '#6d655e', 'iron');
    for (const t of [0.3, 0.62, 0.94]) {
      const [lo, hi] = [blade(t, -1), blade(t, 1)];
      spike(k, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2], 0.42, [Math.PI / 2, 0, x * -0.3], 0.08);
    }
    k.box([0.12, 0.14, 0.7], [x * 0.46, -0.1, 2.75], '#3a3431', 'iron', [0, 0, 0], 0);
  }

  // The grille.
  k.plate([1.0, 0.78, 0.1], [0, 0.6, 3.04], '#0c0c0c', 'matte');
  k.plate([1.16, 0.1, 0.16], [0, 1.02, 3.05], TRIM, 'iron');
  for (let i = -3; i <= 3; i++) k.box([0.035, 0.74, 0.05], [i * 0.135, 0.6, 3.11], '#6d655e', 'metal', [0, 0, 0], 0);
  if (!bare) skull(k, [0, 0.36, 3.3], 0.5);

  // Hatches on top of the tank, and a ladder up its back.
  for (const z of [-2.5, -0.62]) {
    k.cyl(0.3, 0.16, [0, TANK.y + TANK.h + 0.04, z], TRIM, 'iron', [0, 0, 0], 16);
    k.cyl(0.24, 0.06, [0, TANK.y + TANK.h + 0.14, z], DARK, 'iron', [0, 0, 0], 16);
    k.add(new THREE.TorusGeometry(0.13, 0.022, 6, 14), mark, 'paint', mat([0, TANK.y + TANK.h + 0.22, z], [Math.PI / 2, 0, 0]));
  }
  for (const x of [-0.72, -0.4]) k.tube([[x, 0.4, -3.3], [x, 1.85, -3.36], [x, 2.12, -3.0]], 0.026, PIPE, 'iron', 0.1);
  for (let i = 0; i < 6; i++) k.box([0.32, 0.03, 0.03], [-0.56, 0.52 + i * 0.25, -3.31 - i * 0.008], '#8b8580', 'metal', [0, 0, 0], 0);
  // The valve that lets the oil out: a pipe with a wheel on it, a wide lip below, and what has run down before.
  k.cyl(0.2, 0.34, [0.1, 0.72, -3.38], '#5a524b', 'iron', [Math.PI / 2, 0, 0], 14);
  k.cyl(0.27, 0.07, [0.1, 0.72, -3.36], '#8b8580', 'metal', [Math.PI / 2, 0, 0], 14);
  k.tube([[0.1, 0.72, -3.5], [0.1, 0.5, -3.6], [0.1, 0.16, -3.6]], 0.15, '#5a524b', 'iron', 0.12);
  k.cyl(0.15, 0.14, [0.1, 0.14, -3.6], '#8b8580', 'metal', [0, 0, 0], 14, 0.24);
  k.cyl(0.13, 0.02, [0.1, 0.066, -3.6], '#050405', 'metal', [0, 0, 0], 14);
  k.add(new THREE.TorusGeometry(0.19, 0.028, 6, 18), '#c4201a', 'paint', mat([0.1, 1.06, -3.46]));
  for (let i = 0; i < 3; i++) k.box([0.36, 0.028, 0.028], [0.1, 1.06, -3.46], '#c4201a', 'paint', [0, 0, (i * Math.PI) / 3], 0);
  k.cyl(0.03, 0.34, [0.1, 0.9, -3.42], '#8b8580', 'metal', [0, 0, 0], 8);
  k.plate([2.3, 0.22, 0.12], [0, 0.18, -3.2], IRON, 'iron');
  hazard(k, mat([0, 0.18, -3.27], [0, Math.PI, 0]), 2.1, 0.16, mark, 7, 1);
  for (const [x, l] of [[0.3, 0.7], [0.42, 0.45], [-0.1, 0.55]]) k.box([0.07, l, 0.012], [x, 1.0 - l / 2 + 0.3, -3.36], '#0b090a', 'metal', [0, 0, 0], 0);
  return k;
}
