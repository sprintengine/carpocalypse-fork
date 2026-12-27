import * as THREE from 'three';
import { Kit, mat, type XYZ } from '../kit';
import { bodyOf, markOf, type Livery } from './livery';
import { chain, DARK, hazard, holed, IRON, lamp, onSide, PIPE, spike } from './parts';

/** Where the nozzles of its jets are. */
export const JETS = { x: 0.33, y: 0.08, z: -0.62 };

const CHROME = '#b9b4ad';
/** How far the fork leans back, in radians. */
const RAKE = -0.52;

/** A mudguard that follows its tyre: `r` is how far it is from the axle and `w` half its width. It runs from the angle `a` behind to `b` in front, where 0 is straight up. */
function guard(k: Kit, colour: string, y: number, z: number, r: number, w: number, a: number, b: number): void {
  const rows: XYZ[][] = Array.from({ length: 10 }, (_, i) => {
    const t = a + ((b - a) * i) / 9;
    const on = (x: number, far: number): XYZ => [x, y + Math.cos(t) * far, z + Math.sin(t) * far];
    return [on(w, r - 0.13), on(w * 0.85, r), on(0, r + 0.03)];
  });
  k.hull(rows, [colour, colour], [], 'paint');
}

/** A long, low chopper: a big V-twin on show, a tank like a drop, two long pipes and a tall bar behind the seat. */
export function bike(look: Livery, k = new Kit(true)): Kit {
  const mark = markOf(look);
  const BODY = bodyOf(look);
  // Frame: a backbone from the steering head to the seat, and two rails that cradle the engine and end at the back axle.
  k.tube([[0, 0.78, 0.3], [0, 0.6, 0.02], [0, 0.52, -0.36], [0, 0.5, -0.7]], 0.04, PIPE, 'iron', 0.08);
  k.cyl(0.055, 0.2, [0, 0.74, 0.26], IRON, 'iron', [RAKE, 0, 0], 12);
  for (const x of [-0.12, 0.12]) k.tube([[x * 0.35, 0.68, 0.28], [x, 0.1, 0.44], [x, -0.2, 0.36], [x, -0.22, -0.3], [x * 1.3, -0.28, -0.74]], 0.026, PIPE, 'iron', 0.1);

  // The engine: two finned cylinders in a V on a round case.
  k.box([0.24, 0.24, 0.5], [0, -0.06, 0.02], '#55504b', 'iron', [0, 0, 0], 0.06);
  for (const lean of [0.4, -0.4]) {
    const m = mat([0, 0.0, 0.03], [lean, 0, 0]);
    k.add(new THREE.CylinderGeometry(0.085, 0.09, 0.4, 12), '#2b2928', 'iron', m.clone().multiply(mat([0, 0.24, 0])));
    for (let i = 0; i < 7; i++) k.add(new THREE.CylinderGeometry(0.128, 0.128, 0.014, 14), CHROME, 'metal', m.clone().multiply(mat([0, 0.13 + i * 0.034, 0])));
    k.add(new THREE.CylinderGeometry(0.1, 0.125, 0.09, 12), CHROME, 'metal', m.clone().multiply(mat([0, 0.41, 0])));
    for (const x of [-1, 1]) k.add(new THREE.CylinderGeometry(0.013, 0.013, 0.36, 6), CHROME, 'metal', m.clone().multiply(mat([x * 0.1, 0.22, 0.09])));
  }
  for (const x of [-1, 1]) {
    k.cyl(0.13, 0.05, [x * 0.14, -0.05, 0.12], CHROME, 'metal', [0, 0, Math.PI / 2], 16);
    k.cyl(0.05, 0.03, [x * 0.175, -0.05, 0.12], mark, 'paint', [0, 0, Math.PI / 2], 10);
    k.cyl(0.095, 0.05, [x * 0.14, -0.09, -0.16], '#8b8580', 'metal', [0, 0, Math.PI / 2], 14);
  }
  // A round air filter sits between the cylinders on the right.
  k.cyl(0.1, 0.07, [-0.17, 0.24, 0.03], CHROME, 'metal', [0, 0, Math.PI / 2], 18);
  k.cyl(0.062, 0.02, [-0.212, 0.24, 0.03], mark, 'paint', [0, 0, Math.PI / 2], 14);

  // One long pipe on each side, low down, with holes in its end and fire in its mouth.
  for (const x of [-1, 1]) {
    k.tube([[x * 0.1, 0.27, 0.24], [x * 0.18, 0.18, 0.38], [x * 0.21, -0.14, 0.34], [x * 0.225, -0.19, 0.0], [x * 0.235, -0.17, -0.5]], 0.038, CHROME, 'metal', 0.09);
    holed(k, [x * 0.235, -0.15, -0.86], 0.058, 0.74, [-Math.PI / 2 + 0.06, 0, 0], 4);
    k.cyl(0.044, 0.02, [x * 0.235, -0.128, -1.232], '#ff6a1a', 'glow', [Math.PI / 2, 0, 0], 10);
    // The pegs are far in front.
    k.cyl(0.022, 0.2, [x * 0.24, 0.05, 0.3], CHROME, 'metal', [0, 0, Math.PI / 2], 8);
    k.cyl(0.034, 0.12, [x * 0.3, 0.05, 0.3], '#171616', 'matte', [0, 0, Math.PI / 2], 8);
  }
  // A jet on each side of the back wheel, which lifts the bike when it jumps.
  for (const x of [-1, 1]) {
    k.box([0.2, 0.05, 0.09], [x * 0.2, 0.4, JETS.z], PIPE, 'iron', [0, 0, 0], 0);
    k.cyl(0.075, 0.34, [x * JETS.x, 0.38, JETS.z], '#8b8580', 'metal', [0, 0, 0], 12);
    k.ball(0.075, [x * JETS.x, 0.55, JETS.z], mark, 'paint');
    k.cyl(0.085, 0.13, [x * JETS.x, 0.15, JETS.z], '#3a3634', 'iron', [0, 0, 0], 12, 0.05);
    k.cyl(0.066, 0.02, [x * JETS.x, 0.088, JETS.z], '#ff6a1a', 'glow', [0, 0, 0], 12);
  }
  // Chain and sprocket.
  k.cyl(0.13, 0.014, [0.17, -0.3, -0.74], '#6d655e', 'metal', [0, 0, Math.PI / 2], 16);
  chain(k, [0.17, -0.0, -0.18], [0.17, -0.18, -0.74], 0.0, 0.018);
  chain(k, [0.17, -0.14, -0.18], [0.17, -0.42, -0.74], 0.02, 0.018);

  // The tank: round and fat in front, and thin where it meets the seat.
  const tank: XYZ[][] = [
    [[0.03, 0.56, -0.2], [0.05, 0.6, -0.2], [0.03, 0.64, -0.2], [0, 0.65, -0.2]],
    [[0.09, 0.52, -0.08], [0.12, 0.6, -0.08], [0.07, 0.69, -0.08], [0, 0.71, -0.08]],
    [[0.14, 0.5, 0.06], [0.19, 0.61, 0.06], [0.12, 0.74, 0.06], [0, 0.78, 0.06]],
    [[0.13, 0.53, 0.2], [0.18, 0.65, 0.2], [0.12, 0.78, 0.19], [0, 0.82, 0.19]],
    [[0.05, 0.63, 0.31], [0.07, 0.7, 0.31], [0.05, 0.77, 0.3], [0, 0.79, 0.3]],
  ];
  k.hull(tank, [mark, mark, mark]);
  for (const x of [-1, 1]) hazard(k, onSide(x, [0.19, 0.6, 0.12], 0.0), 0.2, 0.13, look.trim, 2, -x);
  k.cyl(0.04, 0.03, [0, 0.82, 0.13], CHROME, 'metal', [0, 0, 0], 12);

  // A low seat with a step, a fat mudguard, and a tall bar behind them that leans back.
  k.box([0.3, 0.1, 0.36], [0, 0.6, -0.32], '#171515', 'matte', [-0.06, 0, 0], 0.045);
  k.box([0.22, 0.09, 0.28], [0, 0.6, -0.61], '#171515', 'matte', [-0.12, 0, 0], 0.04);
  guard(k, BODY, -0.2, -0.74, 0.58, 0.17, -1.4, 0.45);
  k.box([0.14, 0.07, 0.03], [0, 0.08, -1.31], '#ff1d10', 'glow', [0.45, 0, 0], 0);
  k.tube([[-0.17, 0.2, -0.8], [-0.13, 0.72, -0.86], [-0.1, 1.12, -0.95], [0, 1.26, -0.98], [0.1, 1.12, -0.95], [0.13, 0.72, -0.86], [0.17, 0.2, -0.8]], 0.017, CHROME, 'metal', 0.06);
  k.box([0.17, 0.24, 0.05], [0, 0.98, -0.89], '#171515', 'matte', [-0.2, 0, 0], 0.024);
  spike(k, [0, 1.27, -0.98], 0.14, [-0.2, 0, 0]);
  return k;
}

/** The long fork, tall bars, lamps and mudguard, which turn with the steering. */
export function bikeFront(look: Livery, k = new Kit(true)): Kit {
  const BODY = bodyOf(look);
  // The origin is the middle of the front wheel, and the forks lean back from it. `up` is how far along them something is.
  const [cos, sin] = [Math.cos(RAKE), Math.sin(RAKE)];
  const on = (x: number, up: number, out = 0): XYZ => [x, up * cos - out * sin, up * sin + out * cos];
  for (const x of [-0.15, 0.15]) {
    k.cyl(0.028, 1.2, on(x, 0.6), CHROME, 'metal', [RAKE, 0, 0], 10);
    k.cyl(0.044, 0.5, on(x, 0.22), CHROME, 'metal', [RAKE, 0, 0], 12);
    k.cyl(0.05, 0.36, on(x, 0.92), BODY, 'paint', [RAKE, 0, 0], 12);
  }
  for (const up of [0.8, 1.16]) k.plate([0.4, 0.05, 0.12], on(0, up), IRON, 'iron', [RAKE, 0, 0]);
  // The bars go up as high as the head of the rider, and then back to the hands.
  const bar: XYZ[] = [[0.44, 1.7, -0.68], [0.3, 1.74, -0.54], [0.24, 1.3, -0.58], [0.09, 1.06, -0.58]];
  k.tube([...bar, ...bar.map(([x, y, z]): XYZ => [-x, y, z]).reverse()], 0.02, CHROME, 'metal', 0.07);
  for (const x of [-1, 1]) {
    k.cyl(0.032, 0.15, [x * 0.4, 1.711, -0.64], '#171616', 'matte', [0, x * 0.785, Math.PI / 2], 8);
    k.tube([[x * 0.31, 1.73, -0.5], [x * 0.42, 1.7, -0.55]], 0.01, '#8b8580', 'metal');
    // Round mirrors, and a small lamp on each side of the big one.
    k.cyl(0.009, 0.16, [x * 0.33, 1.8, -0.55], CHROME, 'metal', [0, 0, x * -0.3], 6);
    k.cyl(0.06, 0.02, [x * 0.36, 1.89, -0.55], DARK, 'metal', [Math.PI / 2, 0, 0], 14);
    lamp(k, 0.05, [x * 0.23, 0.84, -0.3], '#ffe2a0');
  }
  k.box([0.5, 0.03, 0.03], [0, 0.84, -0.37], CHROME, 'metal', [0, 0, 0], 0);
  k.ball(0.14, [0, 0.95, -0.38], CHROME, 'metal', [1, 1, 1.1]);
  lamp(k, 0.12, [0, 0.95, -0.27], '#ffe2a0');
  // A mudguard that hugs the wheel, with a row of spikes.
  guard(k, BODY, 0, 0, 0.5, 0.15, -1.5, 0.75);
  for (const t of [0.6, 0.25, -0.1]) spike(k, [0, Math.cos(t) * 0.52, Math.sin(t) * 0.52], 0.09, [t, 0, 0]);
  return k;
}
