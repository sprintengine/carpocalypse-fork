import * as THREE from 'three';
import { Kit, mat, type Finish, type XYZ } from '../kit';
import { bodyOf, markOf, type Livery } from './livery';
import { chain, DARK, holed, IRON, lamp, spike } from './parts';

/** Everything here is drawn round the engine, and this moves it so that both wheels are as far from the middle, as the physics has them. */
export const SHIFT = -0.29;
/** Where its wheels are, and how large and wide they are, the width compared with a wheel of the bike. The back one is fat, and the front one is far out. */
export const FRONT = { y: -0.28, z: 1.5, r: 0.44, wide: 0.8 };
export const BACK = { y: -0.18, z: -0.92, r: 0.54, wide: 1.95 };
/** Where the flames come out when it hops, seen from the middle of the vehicle. */
export const PIPES = { x: 0.345, y: -0.36, z: -1.2 };
/** The fork leans back by almost 45 degrees. */
export const RAKE = -0.76;
const LONG = 1.5;
/** What the black one has in place of chrome, also on its wheels. */
export const BLACK = '#232226';
/** Chrome, the bodywork, the tank, and the iron of the engine. On the black one all of it is black, and only a few small discs keep the paint. */
const metals = (look: Livery, black: boolean): { CHROME: string; BODY: string; TANK: string; CASE: string; SKIN: Finish } =>
  // Its bodywork shines like its pipes, because paint would rust and show brown edges.
  black ? { CHROME: BLACK, BODY: '#141316', TANK: '#0f0e11', CASE: '#1d1c1f', SKIN: 'metal' } : { CHROME: '#b9b4ad', BODY: bodyOf(look), TANK: markOf(look), CASE: '#4a4542', SKIN: 'paint' };

/** A mudguard: a strip that follows the tyre round, from one angle to another. */
function guard(k: Kit, colour: string, y: number, z: number, r: number, w: number, a: number, b: number, skin: Finish, n = 12): void {
  const rows: XYZ[][] = Array.from({ length: n }, (_, i) => {
    const t = a + ((b - a) * i) / (n - 1);
    const on = (x: number, far: number): XYZ => [x, y + Math.cos(t) * far, z + Math.sin(t) * far];
    return [on(w, r - 0.16), on(w * 0.85, r), on(0, r + 0.035)];
  });
  k.hull(rows, [colour, colour], [], skin);
}

/** A long, low motorbike with a V of two cylinders, a tank like a drop and a low seat. */
export function chopper(look: Livery, black: boolean, k = new Kit(true)): Kit {
  const mark = markOf(look);
  const { CHROME, BODY, TANK, CASE, SKIN } = metals(look, black);
  const head: XYZ = [0, 0.84, 0.44];
  // The frame: one long line from the steering head down to the back axle, and two rails under the engine.
  k.tube([head, [0, 0.62, 0.08], [0, 0.3, -0.36], [0, 0.26, -0.5]], 0.042, BODY, SKIN, 0.1);
  k.cyl(0.062, 0.26, [0, 0.8, 0.46], IRON, 'iron', [RAKE, 0, 0], 12);
  for (const x of [-1, 1]) {
    k.tube([[x * 0.04, 0.76, 0.47], [x * 0.13, 0.1, 0.62], [x * 0.14, -0.34, 0.5], [x * 0.15, -0.36, -0.3], [x * 0.25, BACK.y, BACK.z]], 0.03, BODY, SKIN, 0.14);
    k.tube([[x * 0.05, 0.32, -0.34], [x * 0.2, 0.14, -0.5], [x * 0.25, BACK.y, BACK.z]], 0.028, BODY, SKIN, 0.1);
    k.cyl(0.07, 0.05, [x * 0.27, BACK.y, BACK.z], CHROME, 'metal', [0, 0, Math.PI / 2], 12);
  }
  // The engine: a V of two fat cylinders on a chrome case.
  k.box([0.26, 0.28, 0.62], [0, -0.17, 0.12], CASE, 'iron', [0, 0, 0], 0.07);
  for (const lean of [0.42, -0.42]) {
    const m = mat([0, -0.1, 0.14], [lean, 0, 0]);
    k.add(new THREE.CylinderGeometry(0.1, 0.1, 0.44, 12), '#201e1d', 'iron', m.clone().multiply(mat([0, 0.26, 0])));
    for (let i = 0; i < 8; i++) k.add(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 14), CHROME, 'metal', m.clone().multiply(mat([0, 0.14 + i * 0.035, 0])));
    k.add(new THREE.CylinderGeometry(0.115, 0.148, 0.1, 12), CHROME, 'metal', m.clone().multiply(mat([0, 0.47, 0])));
    for (const x of [-1, 1]) k.add(new THREE.CylinderGeometry(0.014, 0.014, 0.4, 6), CHROME, 'metal', m.clone().multiply(mat([x * 0.12, 0.24, 0.1])));
  }
  for (const x of [-1, 1]) {
    k.cyl(0.15, 0.05, [x * 0.15, -0.17, 0.26], CHROME, 'metal', [0, 0, Math.PI / 2], 18);
    k.cyl(0.06, 0.03, [x * 0.19, -0.17, 0.26], mark, 'paint', [0, 0, Math.PI / 2], 10);
    k.cyl(0.115, 0.05, [x * 0.15, -0.2, -0.08], CHROME, 'metal', [0, 0, Math.PI / 2], 16);
  }
  k.cyl(0.115, 0.08, [-0.2, 0.18, 0.14], CHROME, 'metal', [0, 0, Math.PI / 2], 18);
  k.cyl(0.07, 0.02, [-0.245, 0.18, 0.14], mark, 'paint', [0, 0, Math.PI / 2], 14);
  // Two pipes on each side sweep down and run back past the wheel.
  for (const x of [-1, 1]) {
    for (const [up, back] of [[0, 0], [0.12, 0.16]]) {
      k.tube([[x * 0.12, 0.2 + up * 0.4, 0.42 - back * 1.9], [x * 0.24, 0.14 + up, 0.52 - back * 1.6], [x * 0.29, -0.3 + up, 0.36 - back], [x * 0.33, -0.36 + up, -0.45]], 0.04, CHROME, 'metal', 0.1);
      holed(k, [x * 0.345, -0.345 + up + 0.02, -0.92 + back], 0.058, 0.95 - back, [-Math.PI / 2 + 0.05, 0, 0], 4, black ? CASE : undefined);
      k.cyl(0.045, 0.02, [x * 0.345, -0.3 + up, -1.4 + back * 1.5], '#ff6a1a', 'glow', [Math.PI / 2, 0, 0], 10);
    }
    k.cyl(0.022, 0.26, [x * 0.25, -0.08, 0.62], CHROME, 'metal', [0, 0, Math.PI / 2], 8);
    k.cyl(0.036, 0.13, [x * 0.33, -0.08, 0.62], '#171616', 'matte', [0, 0, Math.PI / 2], 8);
  }
  chain(k, [0.2, -0.08, -0.12], [0.2, BACK.y + 0.13, BACK.z], 0, 0.022);
  chain(k, [0.2, -0.3, -0.12], [0.2, BACK.y - 0.13, BACK.z], 0.02, 0.022);
  // A long tank like a drop, which climbs to the steering head.
  const tank: [number, number, number, number, number][] = [[-0.24, 0.36, 0.42, 0.05, 0.47], [-0.1, 0.38, 0.5, 0.13, 0.6], [0.06, 0.45, 0.6, 0.19, 0.74], [0.2, 0.55, 0.7, 0.18, 0.85], [0.31, 0.65, 0.77, 0.12, 0.89], [0.39, 0.73, 0.8, 0.05, 0.88]];
  k.hull(tank.map(([z, low, mid, w, top]): XYZ[] => [[w * 0.7, low, z], [w, mid, z], [w * 0.6, top - 0.03, z], [0, top, z]]), [TANK, TANK, TANK], [], SKIN);
  // A low seat like a shell, a fat mudguard close to the wheel, and a short bar that ends in a point.
  k.box([0.34, 0.09, 0.4], [0, 0.33, -0.44], '#171515', 'matte', [0.08, 0, 0], 0.04);
  k.box([0.3, 0.17, 0.08], [0, 0.42, -0.65], '#171515', 'matte', [-0.35, 0, 0], 0.035);
  guard(k, BODY, BACK.y, BACK.z, BACK.r + 0.08, 0.27, -1.45, 0.62, SKIN);
  k.box([0.2, 0.07, 0.03], [0, BACK.y + 0.12, BACK.z - 0.64], '#ff1d10', 'glow', [0.2, 0, 0], 0);
  k.tube([[-0.29, 0.02, -0.95], [-0.2, 0.62, -1.0], [-0.13, 0.98, -1.1], [0, 1.2, -1.16], [0.13, 0.98, -1.1], [0.2, 0.62, -1.0], [0.29, 0.02, -0.95]], 0.02, CHROME, 'metal', 0.1);
  spike(k, [0, 1.2, -1.16], 0.2, [-0.25, 0, 0]);
  return k;
}

/** The fork and the bars. The middle of the front wheel is at zero. */
export function chopperFront(look: Livery, black: boolean, k = new Kit(true)): Kit {
  const { CHROME, BODY, SKIN } = metals(look, black);
  const [cos, sin] = [Math.cos(RAKE), Math.sin(RAKE)];
  const on = (x: number, up: number, out = 0): XYZ => [x, up * cos - out * sin, up * sin + out * cos];
  for (const x of [-0.14, 0.14]) {
    k.cyl(0.034, LONG, on(x, LONG / 2), CHROME, 'metal', [RAKE, 0, 0], 12);
    k.cyl(0.05, 0.62, on(x, 0.3), CHROME, 'metal', [RAKE, 0, 0], 12);
  }
  for (const up of [1.24, 1.5]) k.plate([0.4, 0.06, 0.15], on(0, up), BODY, SKIN, [RAKE, 0, 0]);
  const [, y, z] = on(0, 1.52);
  const bar: XYZ[] = [[0.42, y + 0.28, z - 0.4], [0.31, y + 0.5, z - 0.2], [0.24, y + 0.22, z - 0.04], [0.09, y, z]];
  k.tube([...bar, ...bar.map(([x, h, d]): XYZ => [-x, h, d]).reverse()], 0.022, CHROME, 'metal', 0.09);
  for (const x of [-1, 1]) {
    k.tube([[x * 0.425, y + 0.27, z - 0.415], [x * 0.38, y + 0.36, z - 0.32]], 0.035, '#171616', 'matte');
    k.cyl(0.009, 0.16, [x * 0.33, y + 0.56, z - 0.2], CHROME, 'metal', [0, 0, x * -0.3], 6);
    k.cyl(0.06, 0.02, [x * 0.36, y + 0.65, z - 0.2], DARK, 'metal', [Math.PI / 2, 0, 0], 14);
  }
  const [, ly, lz] = on(0, 1.2, 0.16);
  k.ball(0.13, [0, ly, lz - 0.05], CHROME, 'metal', [1, 1, 1.3]);
  lamp(k, 0.11, [0, ly, lz + 0.08], '#ffe2a0');
  guard(k, BODY, 0, 0, FRONT.r + 0.07, 0.12, -1.35, 0.35, SKIN, 9);
  return k;
}
