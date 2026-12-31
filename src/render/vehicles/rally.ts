import { Kit, type XYZ } from '../kit';
import type { RallyCar } from '../../sim/rallycars';
import { RALLY } from '../../sim/rallycars';
import { body, cabin, eye, flap, flared, mirrors, on, patch, pipe, plateNumber, pod, wing, type Body, type Cabin, type Rim } from './rallykit';

/** The four cars of the rally. Each has the shape of a famous one, and colours, a number and a name of its own. */

const DARK = '#141416';
const RED_LIGHT = '#ff2214';
const hub = (car: RallyCar, r: number): Body['wheels'] => ({ y: RALLY[car].wheelY + 0.03, r, at: [RALLY[car].rear, RALLY[car].front] });
/** How far the side of a body is from the middle. */
const skin = (b: Body) => (z: number): number => on(b.wide, z) + flared(b, z);
const lines = (k: Kit, n: number, at: XYZ, size: XYZ, step: XYZ, colour = '#0b0b0c'): void => {
  for (let i = 0; i < n; i++) k.box(size, [at[0] + step[0] * i, at[1] + step[1] * i, at[2] + step[2] * i], colour, 'matte', [0, 0, 0], 0);
};

/** A blue saloon with golden wheels, a scoop on the bonnet and a high wing. */
function tempest(k: Kit): void {
  const [BLUE, GOLD, YELLOW] = ['#1a3fb0', '#d9a527', '#f5d21a'];
  const b: Body = {
    tail: -2.12, nose: 2.1, cabin: [-1.16, 0.86], wheels: hub('tempest', 0.47),
    sill: [[-2.12, -0.22], [-1.7, -0.4], [1.75, -0.42], [2.1, -0.36]],
    wide: [[-2.12, 0.7], [-1.95, 0.8], [-1.2, 0.86], [0.9, 0.86], [1.7, 0.82], [1.98, 0.72], [2.1, 0.6]],
    edge: [[-2.12, 0.34], [-1.1, 0.33], [0.9, 0.27], [1.7, 0.16], [2.1, 0.02]],
    deck: [[-2.12, 0.38], [-1.16, 0.38], [0.86, 0.34], [1.6, 0.25], [1.95, 0.15], [2.1, 0.06]],
    flare: { out: 0.085, long: 0.64, top: 0.24, boxy: false },
  };
  body(k, b, () => BLUE);
  const c: Cabin = { screen: [0.76, 0.33, 0.9], front: [0.58, 0.74, 0.2], back: [0.57, 0.73, -0.72], foot: [0.72, 0.36, -1.3], bow: 0.1, post: -0.34, end: -0.98 };
  cabin(k, c, BLUE);
  const x = skin(b);
  // A bright swoosh along the doors, and the number in front of it.
  patch(k, [[-1.95, 0.02], [-0.72, -0.12], [0.7, -0.2], [0.72, -0.12], [-0.7, 0.0], [-1.95, 0.24]], x, YELLOW);
  patch(k, [[-0.7, -0.3], [0.8, -0.36], [0.8, -0.31], [-0.7, -0.23]], x, YELLOW);
  plateNumber(k, '7', [0.32, 0.06], 0.32, x);
  // The scoop, two vents and the pins of the bonnet.
  k.box([0.5, 0.1, 0.4], [0, 0.345, 1.02], BLUE, 'paint', [0.13, 0, 0], 0.04);
  k.box([0.42, 0.055, 0.02], [0, 0.34, 1.226], '#070708', 'matte', [0, 0, 0], 0);
  for (const s of [1, -1]) {
    lines(k, 4, [s * 0.44, 0.3, 1.02], [0.18, 0.012, 0.03], [0, -0.013, 0.07]);
    // Slim lamps beside the grille, and one large round one in each corner of the bumper.
    k.box([0.32, 0.12, 0.05], [s * 0.45, 0.02, 2.085], '#ffeec0', 'glow', [-0.25, s * 0.22, 0], 0.02);
    k.box([0.36, 0.155, 0.05], [s * 0.45, 0.018, 2.07], DARK, 'matte', [-0.25, s * 0.22, 0], 0.02);
    eye(k, 0.115, [s * 0.47, -0.2, 2.13], GOLD);
    k.box([0.3, 0.15, 0.04], [s * 0.56, 0.17, -2.12], RED_LIGHT, 'glow', [0, 0, 0], 0.01);
    k.box([0.34, 0.19, 0.03], [s * 0.56, 0.17, -2.11], DARK, 'matte', [0, 0, 0], 0);
    // The feet of the wing.
    k.box([0.05, 0.28, 0.2], [s * 0.5, 0.5, -1.9], BLUE, 'paint', [-0.2, 0, 0], 0.015);
  }
  k.box([0.42, 0.12, 0.03], [0, 0.03, 2.1], '#0a0a0b', 'matte', [-0.2, 0, 0], 0);
  k.box([0.44, 0.02, 0.04], [0, 0.03, 2.115], '#b9b6ae', 'metal', [-0.2, 0, 0], 0);
  k.box([0.62, 0.17, 0.04], [0, -0.22, 2.1], '#0a0a0b', 'matte', [0, 0, 0], 0);
  lines(k, 3, [0, -0.27, 2.122], [0.6, 0.014, 0.01], [0, 0.05, 0], '#3a3a3d');
  k.box([1.4, 0.06, 0.14], [0, -0.37, 2.08], DARK, 'matte', [0, 0, 0], 0.02);
  wing(k, [0, 0.65, -1.94], [1.42, 0.26], BLUE, { high: 0.16, long: 0.3, colour: YELLOW, low: 0.05 });
  // The scoop on the roof, the aerial, and the exhaust.
  k.box([0.34, 0.08, 0.22], [0, 0.815, 0.08], BLUE, 'paint', [0.1, 0, 0], 0.03);
  k.box([0.28, 0.045, 0.01], [0, 0.82, 0.192], '#060607', 'matte', [0, 0, 0], 0);
  k.tube([[0.3, 0.77, -0.5], [0.3, 1.12, -0.72]], 0.007, DARK);
  k.box([0.7, 0.13, 0.03], [0, -0.06, -2.13], '#f2f0e8', 'paint', [0, 0, 0], 0);
  pipe(k, 0.06, [-0.5, -0.3, -2.12]);
  mirrors(k, 0.84, 0.42, 0.62, BLUE);
  flap(k, 0.8, RALLY.tempest.rear - 0.56, '#c9202a', -0.42);
  flap(k, 0.8, RALLY.tempest.front - 0.56, '#c9202a', -0.42);
}

/** A short white coupe with square wings, a shovel for a chin and a wing as large as a door. */
function valkyrie(k: Kit): void {
  const [WHITE, RED, GREY, AMBER] = ['#ece8dc', '#c41f22', '#3a3532', '#e39a1c'];
  const b: Body = {
    tail: -1.86, nose: 2.02, cabin: [-1.2, 0.74], wheels: hub('valkyrie', 0.48),
    sill: [[-1.86, -0.2], [-1.6, -0.38], [1.7, -0.42], [2.02, -0.42]],
    wide: [[-1.86, 0.78], [-1.7, 0.8], [0.9, 0.82], [1.8, 0.8], [2.02, 0.77]],
    edge: [[-1.86, 0.38], [-1.1, 0.38], [0.75, 0.32], [1.85, 0.2], [2.02, 0.12]],
    deck: [[-1.86, 0.42], [-1.2, 0.42], [0.74, 0.37], [1.85, 0.25], [2.02, 0.17]],
    flare: { out: 0.14, long: 0.68, top: 0.2, boxy: true },
  };
  body(k, b, (j, z) => (j < 5 && z < -1.42 ? RED : WHITE));
  const c: Cabin = { screen: [0.74, 0.36, 0.76], front: [0.6, 0.8, 0.2], back: [0.6, 0.8, -0.72], foot: [0.72, 0.41, -1.3], bow: 0.06, post: -0.34, end: -0.98 };
  cabin(k, c, WHITE);
  const x = skin(b);
  // Broad bars that lean back over the doors.
  for (const [z, w, colour] of [[-0.56, 0.17, GREY], [-0.36, 0.17, AMBER]] as [number, number, string][]) patch(k, [[z - 0.1, -0.36], [z + w - 0.1, -0.36], [z + w + 0.12, 0.3], [z + 0.12, 0.3]], x, colour);
  plateNumber(k, '4', [0.3, 0.03], 0.36, x);
  for (const s of [1, -1]) {
    for (const [dx, colour] of [[0.52, GREY], [0.4, AMBER], [0.28, RED]] as [number, string][]) k.box([0.1, 0.008, 1.02], [s * dx, on(b.deck, 1.28) + 0.004, 1.28], colour, 'paint', [0.115, 0, 0], 0);
    // Two square lamps on each side, below the edge of the bonnet, and gills behind the front wheels.
    for (const dx of [0.34, 0.6]) {
      k.box([0.22, 0.17, 0.03], [s * dx, -0.02, 2.045], '#fff1c2', 'glow', [0, 0, 0], 0.01);
      k.box([0.25, 0.2, 0.03], [s * dx, -0.02, 2.035], '#77736c', 'metal', [0, 0, 0], 0.01);
    }
    k.box([0.09, 0.1, 0.04], [s * 0.79, -0.02, 2.02], '#ff8a1c', 'glow', [0, 0, 0], 0.01);
    lines(k, 4, [s * (0.965), 0.1, 0.78], [0.02, 0.02, 0.2], [0, -0.07, 0]);
    // Fins hold the wing, and the lights sit between them.
    k.box([0.035, 0.62, 0.6], [s * 0.8, 0.62, -1.72], WHITE, 'paint', [0, 0, 0], 0.01);
    k.box([0.04, 0.12, 0.6], [s * 0.8, 0.86, -1.72], RED, 'paint', [0, 0, 0], 0);
    k.box([0.4, 0.13, 0.03], [s * 0.5, 0.14, -1.875], RED_LIGHT, 'glow', [0, 0, 0], 0.01);
    // Skirts between the wheels.
    k.box([0.12, 0.09, 1.3], [s * 0.88, -0.38, 0.05], WHITE, 'paint', [0, 0, 0], 0.02);
  }
  k.box([0.36, 0.17, 0.03], [0, -0.02, 2.04], '#0b0b0c', 'matte', [0, 0, 0], 0);
  // The chin: a deep shovel with a flat blade that reaches from wing to wing.
  k.box([1.84, 0.26, 0.24], [0, -0.32, 2.08], WHITE, 'paint', [0.1, 0, 0], 0.03);
  k.box([1.98, 0.04, 0.5], [0, -0.17, 2.12], WHITE, 'paint', [0.06, 0, 0], 0.015);
  k.box([1.98, 0.042, 0.1], [0, -0.183, 2.32], RED, 'paint', [0.06, 0, 0], 0.015);
  for (const s of [1, -1]) k.box([0.03, 0.26, 0.52], [s * 0.98, -0.25, 2.1], WHITE, 'paint', [0, 0, 0], 0);
  k.box([1.1, 0.14, 0.02], [0, -0.33, 2.21], '#0a0a0b', 'matte', [0.1, 0, 0], 0);
  // The back is one large grille, because the radiators are there.
  k.box([1.16, 0.2, 0.03], [0, -0.06, -1.87], '#0b0b0c', 'matte', [0, 0, 0], 0);
  lines(k, 5, [0, -0.14, -1.892], [1.14, 0.014, 0.012], [0, 0.04, 0], '#4a4a4d');
  wing(k, [0, 0.93, -1.74], [1.6, 0.5], WHITE, null, 0.2);
  k.box([1.58, 0.05, 0.05], [0, 1.0, -1.97], RED, 'paint', [0, 0, 0], 0);
  k.box([1.56, 0.03, 0.3], [0, 0.56, -1.86], WHITE, 'paint', [-0.12, 0, 0], 0.01);
  pipe(k, 0.075, [0.42, -0.28, -1.86]);
  mirrors(k, 0.8, 0.46, 0.5, WHITE);
  k.tube([[0.2, 0.84, -0.6], [0.2, 1.15, -0.85]], 0.007, DARK);
  flap(k, 0.86, RALLY.valkyrie.rear - 0.57, GREY, -0.4);
}

/** A low red wedge. The windscreen goes round like the visor of a helmet, and the engine is behind the seats. */
function stiletto(k: Kit): void {
  const [RED, CREAM, BLACK, GOLD] = ['#c8161d', '#f0ead8', '#17171a', '#cf9d2b'];
  const b: Body = {
    tail: -1.84, nose: 1.92, cabin: [-0.62, 0.62], wheels: hub('stiletto', 0.47),
    sill: [[-1.84, -0.12], [-1.6, -0.34], [1.6, -0.42], [1.92, -0.36]],
    wide: [[-1.84, 0.78], [-1.5, 0.84], [-0.4, 0.8], [0.4, 0.78], [1.2, 0.78], [1.7, 0.7], [1.92, 0.58]],
    edge: [[-1.84, 0.3], [-1.1, 0.32], [-0.4, 0.26], [0.6, 0.2], [1.3, 0.09], [1.92, -0.14]],
    deck: [[-1.84, 0.33], [-1.2, 0.4], [-0.62, 0.42], [0.62, 0.3], [1.3, 0.16], [1.92, -0.12]],
    flare: { out: 0.13, long: 0.66, top: 0.2, boxy: false },
  };
  body(k, b, (j) => (j < 1 ? BLACK : RED));
  const c: Cabin = { screen: [0.74, 0.27, 0.46], front: [0.52, 0.66, 0.0], back: [0.54, 0.65, -0.5], foot: [0.64, 0.38, -1.36], bow: 0.4, post: -0.42, end: -0.44 };
  cabin(k, c, RED, RED);
  const x = skin(b);
  patch(k, [[-1.8, 0.02], [-0.6, -0.06], [0.62, -0.1], [1.82, -0.22], [1.82, -0.14], [0.62, 0.02], [-0.6, 0.08], [-1.8, 0.2]], x, CREAM);
  plateNumber(k, '1', [0.2, 0.0], 0.34, x);
  k.box([0.44, 0.008, 1.18], [0, on(b.deck, 1.22) + 0.018, 1.23], CREAM, 'paint', [0.22, 0, 0], 0);
  // Slats over the engine instead of a back window.
  for (let i = 0; i < 6; i++) k.box([1.04 - i * 0.02, 0.022, 0.15], [0, 0.64 - i * 0.045, -0.62 - i * 0.13], BLACK, 'paint', [0.1, 0, 0], 0);
  k.box([0.98, 0.14, 0.84], [0, 0.44, -0.96], '#0c0c0d', 'matte', [0.2, 0, 0], 0);
  // The hoop over the roof, and the tail that turns up.
  k.box([1.02, 0.03, 0.24], [0, 0.78, -0.42], RED, 'paint', [-0.14, 0, 0], 0.012);
  for (const s of [1, -1]) {
    k.box([0.03, 0.15, 0.22], [s * 0.5, 0.71, -0.42], RED, 'paint', [0, 0, s * -0.12], 0);
    // Two round lights on each side of the tail.
    for (const dx of [0.42, 0.66]) k.cyl(0.085, 0.04, [s * dx, 0.12, -1.855], RED_LIGHT, 'glow', [Math.PI / 2, 0, 0], 18), k.cyl(0.1, 0.03, [s * dx, 0.12, -1.848], '#8b8782', 'metal', [Math.PI / 2, 0, 0], 18);
    // The lamps have popped up.
    k.box([0.26, 0.13, 0.2], [s * 0.46, 0.1, 1.42], RED, 'paint', [0.1, 0, 0], 0.03);
    k.box([0.2, 0.09, 0.012], [s * 0.46, 0.1, 1.526], '#fff1c2', 'glow', [0, 0, 0], 0);
    lines(k, 3, [s * 0.835, 0.2, -0.62], [0.02, 0.02, 0.24], [0, -0.055, 0]);
  }
  wing(k, [0, 0.41, -1.83], [1.6, 0.26], RED, null, 0.42);
  pod(k, 4, 0.115, [0, -0.02, 1.86], BLACK);
  k.box([1.1, 0.05, 0.2], [0, -0.38, 1.86], BLACK, 'matte', [0, 0, 0], 0.02);
  k.box([1.1, 0.16, 0.03], [0, -0.04, -1.85], '#0b0b0c', 'matte', [0, 0, 0], 0);
  for (const s of [1, -1]) for (const dx of [0.09, 0.2]) pipe(k, 0.042, [s * dx, -0.16, -1.86]);
  mirrors(k, 0.76, 0.36, 0.3, RED);
  k.tube([[-0.3, 0.7, -0.2], [-0.3, 0.98, -0.42]], 0.007, DARK);
  flap(k, 0.86, RALLY.stiletto.rear - 0.55, GOLD, -0.4);
}

/** A dark hatchback of today: wings with holes that let the air out, blades at every corner, and a wing on two floors. */
function basilisk(k: Kit): void {
  const [NIGHT, ACID, SMOKE, WHITE] = ['#25282d', '#b6e021', '#0f1012', '#e9ebe6'];
  const b: Body = {
    tail: -1.84, nose: 2.0, cabin: [-1.36, 0.82], wheels: hub('basilisk', 0.48),
    sill: [[-1.84, -0.16], [-1.65, -0.36], [1.7, -0.42], [2.0, -0.42]],
    wide: [[-1.84, 0.72], [-1.6, 0.82], [-0.5, 0.83], [0.9, 0.83], [1.65, 0.8], [1.9, 0.68], [2.0, 0.52]],
    edge: [[-1.84, 0.42], [-1.3, 0.42], [0.8, 0.32], [1.6, 0.18], [2.0, 0.0]],
    deck: [[-1.84, 0.46], [-1.36, 0.46], [0.82, 0.39], [1.5, 0.3], [1.86, 0.17], [2.0, 0.04]],
    flare: { out: 0.17, long: 0.63, top: 0.26, boxy: false },
  };
  body(k, b, (j, z) => (j === 0 ? SMOKE : z < -1.05 && j < 5 ? ACID : NIGHT));
  const c: Cabin = { screen: [0.74, 0.38, 0.88], front: [0.57, 0.79, 0.22], back: [0.55, 0.78, -1.18], foot: [0.66, 0.46, -1.74], bow: 0.12, post: -0.36, end: -1.2 };
  cabin(k, c, SMOKE, NIGHT);
  const x = skin(b);
  // Torn stripes over the doors, like scales.
  for (let i = 0; i < 4; i++) patch(k, [[-0.72 + i * 0.12, -0.34 + i * 0.03], [-0.58 + i * 0.12, -0.34 + i * 0.03], [-0.36 + i * 0.12, 0.3], [-0.42 + i * 0.12, 0.3]], x, i % 2 ? WHITE : ACID);
  plateNumber(k, '33', [0.34, 0.04], 0.3, x);
  k.box([0.3, 0.09, 0.22], [0, 0.86, 0.05], SMOKE, 'paint', [0.08, 0, 0], 0.03);
  k.box([0.24, 0.05, 0.012], [0, 0.865, 0.165], '#050506', 'matte', [0, 0, 0], 0);
  // Lets the hot air of the radiator out over the bonnet.
  k.box([0.72, 0.02, 0.34], [0, 0.32, 1.42], '#0a0a0b', 'matte', [0.2, 0, 0], 0);
  lines(k, 3, [0, 0.348, 1.3], [0.72, 0.012, 0.05], [0, -0.024, 0.11], NIGHT);
  for (const s of [1, -1]) {
    k.box([0.3, 0.075, 0.1], [s * 0.52, 0.1, 1.88], '#eaf4ff', 'glow', [-0.3, s * 0.42, 0], 0.02);
    k.box([0.34, 0.12, 0.1], [s * 0.52, 0.095, 1.865], '#0a0a0b', 'matte', [-0.3, s * 0.42, 0], 0.02);
    // Holes in the wings behind the front wheels and in front of the back ones, with bright edges.
    k.box([0.03, 0.34, 0.12], [s * 0.93, -0.08, 0.72], '#070708', 'matte', [0.1, s * 0.4, 0], 0);
    k.box([0.05, 0.36, 0.02], [s * 0.93, -0.08, 0.64], ACID, 'paint', [0.1, s * 0.4, 0], 0);
    k.box([0.05, 0.26, 0.16], [s * 0.93, 0.02, -0.64], '#070708', 'matte', [0, s * -0.4, 0], 0);
    k.box([0.14, 0.05, 1.5], [s * 0.86, -0.41, 0.06], SMOKE, 'matte', [0, 0, 0], 0.01);
    // Blades on the corners of the nose.
    for (const y of [-0.12, -0.26]) k.box([0.2, 0.018, 0.26], [s * 0.78, y, 1.92], ACID, 'paint', [-0.22, s * -0.3, s * 0.16], 0);
    k.box([0.05, 0.22, 0.1], [s * 0.7, 0.24, -1.85], RED_LIGHT, 'glow', [0, 0, s * 0.3], 0.01);
    // The posts between the two floors of the wing.
    k.box([0.03, 0.42, 0.26], [s * 0.34, 0.8, -1.72], SMOKE, 'paint', [-0.25, 0, 0], 0);
  }
  k.box([0.7, 0.08, 0.03], [0, 0.02, 2.0], '#0a0a0b', 'matte', [0, 0, 0], 0);
  k.box([1.0, 0.22, 0.04], [0, -0.2, 2.0], '#0a0a0b', 'matte', [0, 0, 0], 0);
  lines(k, 4, [0, -0.28, 2.024], [0.98, 0.012, 0.01], [0, 0.05, 0], '#45484d');
  k.box([1.62, 0.03, 0.3], [0, -0.42, 2.0], SMOKE, 'matte', [0, 0, 0], 0.01);
  wing(k, [0, 1.0, -1.82], [1.6, 0.32], NIGHT, { high: 0.42, long: 0.44, colour: ACID, low: 0.08 }, 0.22);
  wing(k, [0, 0.78, -1.8], [1.54, 0.24], SMOKE, null, 0.12);
  // Fins below the tail, and the exhaust between them.
  k.box([1.3, 0.2, 0.05], [0, -0.16, -1.86], SMOKE, 'matte', [-0.3, 0, 0], 0);
  for (const dx of [-0.48, -0.24, 0.24, 0.48]) k.box([0.02, 0.2, 0.26], [dx, -0.24, -1.88], SMOKE, 'matte', [0, 0, 0], 0);
  pipe(k, 0.075, [0, -0.16, -1.9]);
  mirrors(k, 0.8, 0.48, 0.58, ACID);
  k.tube([[0, 0.83, -0.8], [0, 1.08, -1.0]], 0.007, DARK);
  flap(k, 0.86, RALLY.basilisk.rear - 0.56, ACID, -0.42);
}

const MAKE: Record<RallyCar, (k: Kit) => void> = { tempest, valkyrie, stiletto, basilisk };
export function rallyCar(car: RallyCar, k = new Kit(true)): Kit {
  MAKE[car](k);
  return k;
}
const R = RALLY.tempest.wheelR;
export const RIMS: Record<RallyCar, Rim> = {
  tempest: { r: R, wide: 0.27, colour: '#cf9a22', spokes: 'many' },
  valkyrie: { r: R, wide: 0.31, colour: '#e8e4da', spokes: 'dish' },
  stiletto: { r: R, wide: 0.32, colour: '#cf9d2b', spokes: 'five' },
  basilisk: { r: R, wide: 0.29, colour: '#dfe2de', spokes: 'pairs' },
};
