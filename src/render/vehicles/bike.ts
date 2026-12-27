import { Kit, type XYZ } from '../kit';
import { bodyOf, markOf, type Livery } from './livery';
import { chain, coilover, DARK, hazard, holed, IRON, lamp, onSide, PIPE, spike } from './parts';

/** Where the nozzles of its jets are. */
export const JETS = { x: 0.33, y: 0.08, z: -0.62 };

/** A tall scrambler with its engine and chain on show, and a warning on its tank. */
export function bike(look: Livery, k = new Kit(true)): Kit {
  const mark = markOf(look);
  const BODY = bodyOf(look);
  // Frame.
  k.tube([[0, 0.72, 0.42], [0, 0.6, 0.2], [0, 0.52, -0.36], [0, 0.62, -0.7]], 0.04, PIPE, 'iron', 0.08);
  for (const x of [-0.1, 0.1]) k.tube([[x * 0.4, 0.62, 0.44], [x, 0.3, 0.38], [x, -0.18, 0.26], [x, -0.2, -0.28], [x, 0.46, -0.36]], 0.026, PIPE, 'iron', 0.08);
  // The engine: one tall finned cylinder on a round case.
  k.box([0.24, 0.26, 0.42], [0, -0.02, -0.02], IRON, 'iron', [0, 0, 0], 0.05);
  for (const x of [-1, 1]) {
    k.cyl(0.115, 0.05, [x * 0.135, -0.04, 0.06], '#6d655e', 'iron', [0, 0, Math.PI / 2], 14);
    k.cyl(0.07, 0.06, [x * 0.14, -0.04, 0.06], '#8b8580', 'metal', [0, 0, Math.PI / 2], 10);
    k.cyl(0.08, 0.05, [x * 0.135, -0.05, -0.17], '#55504b', 'iron', [0, 0, Math.PI / 2], 12);
  }
  k.box([0.17, 0.34, 0.2], [0, 0.26, 0.06], '#3a3634', 'iron', [0.14, 0, 0], 0.02);
  for (let i = 0; i < 8; i++) k.box([0.25, 0.013, 0.27], [0, 0.15 + i * 0.032, 0.05 + i * 0.004], '#6d655e', 'metal', [0.14, 0, 0], 0);
  k.box([0.22, 0.07, 0.23], [0, 0.43, 0.09], '#55504b', 'iron', [0.14, 0, 0], 0.02);
  // A skid plate with holes.
  k.plate([0.3, 0.03, 0.52], [0, -0.22, 0.02], '#5f5852', 'iron');
  for (const x of [-1, 1]) {
    k.plate([0.02, 0.13, 0.5], [x * 0.155, -0.17, 0.02], '#5f5852', 'iron', [0, 0, x * -0.15]);
    for (const z of [-0.16, -0.05, 0.06, 0.17]) k.cyl(0.028, 0.012, [x * 0.172, -0.17, z], '#070606', 'matte', [0, 0, Math.PI / 2], 7);
  }
  // Two pipes curl round the engine and end high beside the seat.
  for (const x of [-1, 1]) {
    k.tube([[x * 0.06, 0.36, 0.2], [x * 0.14, 0.26, 0.38], [x * 0.17, -0.02, 0.32], [x * 0.18, 0.1, 0.0], [x * 0.17, 0.3, -0.4], [x * 0.13, 0.4, -0.62]], 0.034, '#7a6f66', 'iron', 0.07);
    holed(k, [x * 0.12, 0.5, -0.86], 0.06, 0.42, [-1.2, 0, 0], 3);
    k.cyl(0.042, 0.02, [x * 0.12, 0.58, -1.062], '#ff6a1a', 'glow', [-1.2, 0, 0], 10);
    // Swing arm, footrests.
    k.plate([0.045, 0.1, 0.56], [x * 0.155, -0.25, -0.5], BODY, 'iron', [-0.12, 0, 0]);
    k.box([0.18, 0.035, 0.09], [x * 0.24, -0.1, -0.1], '#3a3634', 'iron', [0, 0, 0], 0);
  }
  // A jet on each side of the back wheel, which lifts the bike when it jumps.
  for (const x of [-1, 1]) {
    k.box([0.2, 0.05, 0.09], [x * 0.2, 0.42, JETS.z], PIPE, 'iron', [0, 0, 0], 0);
    k.cyl(0.075, 0.34, [x * JETS.x, 0.38, JETS.z], '#8b8580', 'metal', [0, 0, 0], 12);
    k.ball(0.075, [x * JETS.x, 0.55, JETS.z], markOf(look), 'paint');
    k.cyl(0.085, 0.13, [x * JETS.x, 0.15, JETS.z], '#3a3634', 'iron', [0, 0, 0], 12, 0.05);
    k.cyl(0.066, 0.02, [x * JETS.x, 0.088, JETS.z], '#ff6a1a', 'glow', [0, 0, 0], 12);
  }
  coilover(k, [0.1, -0.16, -0.5], [0.09, 0.42, -0.34]);
  coilover(k, [-0.1, -0.16, -0.5], [-0.09, 0.42, -0.34]);
  // Chain and sprocket.
  k.cyl(0.13, 0.014, [0.19, -0.3, -0.74], '#6d655e', 'metal', [0, 0, Math.PI / 2], 16);
  chain(k, [0.19, -0.02, -0.18], [0.19, -0.18, -0.74], 0.0, 0.018);
  chain(k, [0.19, -0.12, -0.18], [0.19, -0.42, -0.74], 0.02, 0.018);

  // The tank.
  const tank: XYZ[][] = [
    [[0.08, 0.5, -0.1], [0.12, 0.6, -0.12], [0.06, 0.69, -0.12], [0, 0.7, -0.12]],
    [[0.15, 0.46, 0.06], [0.18, 0.62, 0.06], [0.1, 0.77, 0.06], [0, 0.79, 0.06]],
    [[0.15, 0.48, 0.3], [0.18, 0.64, 0.3], [0.1, 0.79, 0.28], [0, 0.81, 0.28]],
    [[0.07, 0.58, 0.46], [0.09, 0.67, 0.47], [0.05, 0.76, 0.45], [0, 0.77, 0.45]],
  ];
  k.hull(tank, [mark, mark, mark]);
  for (const x of [-1, 1]) hazard(k, onSide(x, [0.178, 0.585, 0.18], 0.0), 0.3, 0.17, mark, 2, -x);
  k.cyl(0.045, 0.03, [0, 0.815, 0.2], '#8b8580', 'metal', [0, 0, 0], 10);
  // Seat, and a long tail like a blade.
  k.box([0.22, 0.09, 0.56], [0, 0.61, -0.36], '#171515', 'matte', [0.04, 0, 0], 0.04);
  k.hull([
    [[0.02, 0.76, -1.22], [0, 0.78, -1.22]],
    [[0.12, 0.64, -0.92], [0, 0.72, -0.94]],
    [[0.13, 0.56, -0.56], [0, 0.65, -0.58]],
  ], [BODY], [1], 'iron');
  k.box([0.14, 0.04, 0.03], [0, 0.63, -1.0], '#ff1d10', 'glow', [0, 0, 0], 0);
  for (const z of [-0.78, -0.94]) spike(k, [0, 0.68 - (z + 0.78) * 0.3, z], 0.1, [-0.5, 0, 0]);
  return k;
}

/** The forks, bars, lamp and mudguard, which turn with the steering. */
export function bikeFront(look: Livery, k = new Kit(true)): Kit {
  const BODY = bodyOf(look);
  // The origin is the middle of the front wheel, and the forks lean back from it.
  for (const x of [-0.17, 0.17]) {
    k.cyl(0.04, 0.4, [x, 0.92, -0.3], '#b07a2a', 'metal', [-0.32, 0, 0], 10);
    k.cyl(0.05, 0.12, [x, 0.7, -0.225], IRON, 'iron', [-0.32, 0, 0], 10);
    k.cyl(0.035, 0.62, [x, 0.36, -0.115], '#b07a2a', 'metal', [-0.32, 0, 0], 10);
    k.plate([0.075, 0.56, 0.1], [x * 1.12, 0.26, -0.06], BODY, 'iron', [-0.32, 0, 0]);
  }
  for (const [y, z] of [[0.74, -0.24], [1.04, -0.34]]) k.plate([0.44, 0.06, 0.13], [0, y, z], IRON, 'iron', [-0.32, 0, 0]);
  k.tube([[-0.46, 1.1, -0.46], [-0.18, 1.1, -0.36], [0.18, 1.1, -0.36], [0.46, 1.1, -0.46]], 0.022, DARK, 'iron');
  for (const x of [-1, 1]) {
    k.cyl(0.034, 0.14, [x * 0.4, 1.095, -0.44], '#171616', 'matte', [0, 0, Math.PI / 2], 8);
    k.tube([[x * 0.32, 1.1, -0.38], [x * 0.46, 1.1, -0.33]], 0.01, '#8b8580', 'metal');
  }
  // One round lamp in a square guard.
  k.plate([0.32, 0.32, 0.1], [0, 0.92, -0.17], BODY, 'iron', [-0.1, 0, 0]);
  lamp(k, 0.115, [0, 0.92, -0.08], '#ffe2a0');
  // A long mudguard like a beak, with a row of spikes.
  const guard: XYZ[][] = [
    [[0.13, 0.52, -0.34], [0.08, 0.6, -0.36], [0, 0.62, -0.36]],
    [[0.16, 0.55, 0.02], [0.1, 0.64, 0.02], [0, 0.66, 0.02]],
    [[0.13, 0.48, 0.36], [0.08, 0.55, 0.36], [0, 0.57, 0.36]],
    [[0.02, 0.34, 0.66], [0.01, 0.36, 0.67], [0, 0.36, 0.67]],
  ];
  k.hull(guard, [BODY, BODY], [1, 2], 'iron');
  k.hull(guard.slice(1, 3).map((r) => [[0.045, r[2][1] + 0.004, r[2][2]], [0, r[2][1] + 0.006, r[2][2]]] as XYZ[]), [markOf(look)]);
  for (const [y, z] of [[0.64, 0.08], [0.6, 0.24], [0.54, 0.4], [0.46, 0.52]]) spike(k, [0, y, z], 0.1, [0.2, 0, 0]);
  return k;
}
