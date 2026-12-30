import * as THREE from 'three';
import type { Addon, Role } from '../../sim/addons';
import type { Frame } from '../../sim/gear';
import { KINDS, specOf, type VehicleKind } from '../../sim/vehicle';
import { Kit, mat, sides, type XYZ } from '../kit';
import { BODY, DARK, hazard, IRON, PIPE, TYRE_W, wheelOf } from './parts';

/** Everything here is built around zero, one metre wide or a little less, with its foot at zero and its front towards z. */
type Build = (k: Kit, mark: string) => void;

const CHROME = '#cfd3d8';
const RED = '#d3261c';

/** Three glowing coils in a cradle, with thick cables. */
const charger: Build = (k) => {
  k.plate([0.92, 0.12, 0.62], [0, 0.06, 0], BODY, 'iron');
  for (const x of [-0.3, 0, 0.3]) {
    k.cyl(0.095, 0.4, [x, 0.32, 0], '#37e0ff', 'glow', [0, 0, 0], 12);
    for (const y of [0.16, 0.26, 0.36, 0.46]) k.add(new THREE.TorusGeometry(0.115, 0.024, sides(6), sides(14)), '#c98a3a', 'metal', mat([x, y, 0], [Math.PI / 2, 0, 0]));
    k.cyl(0.13, 0.07, [x, 0.54, 0], DARK, 'iron', [0, 0, 0], 12);
  }
  for (const z of [-0.26, 0.26]) k.tube([[-0.42, 0.1, z], [-0.42, 0.62, z * 0.9], [0.42, 0.62, z * 0.9], [0.42, 0.1, z]], 0.03, PIPE, 'iron');
  k.tube([[0.3, 0.57, 0], [0.42, 0.72, 0.06], [0.52, 0.3, 0.16], [0.46, 0, 0.24]], 0.032, '#1b8fc4', 'paint');
  k.tube([[-0.3, 0.57, 0], [-0.42, 0.72, 0.06], [-0.52, 0.3, 0.16], [-0.46, 0, 0.24]], 0.032, '#1b8fc4', 'paint');
};

/** A drum of fuel on its side, held down by two straps. */
const tank: Build = (k) => {
  const lie: XYZ = [0, 0, Math.PI / 2];
  k.cyl(0.27, 0.9, [0, 0.32, 0], '#1f6fd6', 'paint', lie, 22);
  for (const x of [-0.45, 0.45]) k.cyl(0.24, 0.06, [x, 0.32, 0], CHROME, 'metal', lie, 22);
  for (const x of [-0.24, 0.24]) k.cyl(0.285, 0.08, [x, 0.32, 0], CHROME, 'metal', lie, 22);
  k.cyl(0.075, 0.1, [0, 0.62, 0], CHROME, 'metal', [0, 0, 0], 10);
  for (const x of [-0.24, 0.24]) k.plate([0.1, 0.12, 0.5], [x, 0.05, 0], PIPE, 'iron');
  k.tube([[0.5, 0.32, 0], [0.6, 0.3, 0.02], [0.58, 0.06, 0.12]], 0.03, PIPE, 'iron');
};

/** Points of a flat star around zero. */
function star(r: number): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const [a, d] = [(i * Math.PI) / 5, i % 2 ? r * 0.42 : r];
    if (i) s.lineTo(Math.sin(a) * d, Math.cos(a) * d);
    else s.moveTo(0, d);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

/** A blower with an open mouth, and a star like on the car of a stuntman. */
const daredevil: Build = (k) => {
  k.plate([0.66, 0.2, 0.7], [0, 0.1, 0], CHROME, 'metal');
  for (let i = 0; i < 5; i++) k.plate([0.7, 0.025, 0.04], [0, 0.04 + i * 0.036, 0.35], PIPE, 'iron');
  k.box([0.6, 0.3, 0.66], [0, 0.36, 0], '#1d49c4', 'paint', [0, 0, 0], 0.07);
  k.plate([0.5, 0.2, 0.03], [0, 0.37, 0.33], '#0c0b0c', 'matte');
  for (const x of [-0.13, 0.13]) k.cyl(0.085, 0.05, [x, 0.37, 0.345], CHROME, 'metal', [Math.PI / 2, 0, 0], 12);
  k.add(star(0.23), '#ffffff', 'paint', mat([0, 0.516, -0.04], [-Math.PI / 2, 0, 0]));
  for (const x of [-1, 1]) k.add(star(0.13), '#ffffff', 'paint', mat([x * 0.305, 0.36, 0], [0, (x * Math.PI) / 2, 0]));
};

/** Six short pipes that are red with heat. */
const redline: Build = (k) => {
  k.plate([0.6, 0.18, 0.86], [0, 0.09, 0], RED, 'paint');
  for (let i = 0; i < 6; i++) k.plate([0.5, 0.03, 0.05], [0, 0.19, -0.35 + i * 0.14], DARK, 'iron');
  for (const x of [-1, 1]) for (const z of [-0.28, 0, 0.28]) {
    k.tube([[x * 0.24, 0.1, z], [x * 0.38, 0.16, z], [x * 0.44, 0.34, z - 0.04], [x * 0.46, 0.5, z - 0.1]], 0.06, '#8d4a35', 'metal');
    k.cyl(0.066, 0.12, [x * 0.46, 0.52, z - 0.11], '#ff4a1a', 'glow', [-0.35, 0, 0], 10);
  }
};

/** Two round bombs with fuses, in a cradle. */
const rack: Build = (k) => {
  for (const z of [-0.2, 0.2]) k.tube([[-0.5, 0.34, z], [-0.5, 0.06, z], [0.5, 0.06, z], [0.5, 0.34, z]], 0.035, '#e2a21b', 'paint');
  for (const x of [-0.5, 0, 0.5]) k.box([0.05, 0.05, 0.46], [x, x ? 0.32 : 0.06, 0], '#e2a21b', 'paint', [0, 0, 0], 0);
  for (const x of [-0.24, 0.24]) {
    k.ball(0.22, [x, 0.3, 0], '#17161a', 'paint');
    k.cyl(0.07, 0.07, [x, 0.52, 0], CHROME, 'metal', [0, 0, 0], 10);
    k.tube([[x, 0.54, 0], [x + 0.03, 0.62, 0], [x + 0.1, 0.66, 0.02]], 0.016, '#d9c49a', 'matte');
    k.ball(0.035, [x + 0.11, 0.67, 0.02], '#ffb21f', 'glow');
  }
};

/** A large rear wing on two struts, with a flap below it. */
const wings: Build = (k, mark) => {
  for (const x of [-0.3, 0.3]) k.plate([0.035, 0.5, 0.2], [x, 0.24, 0.02], DARK, 'iron', [0.2, 0, 0]);
  k.box([1.24, 0.05, 0.38], [0, 0.5, -0.06], mark, 'paint', [0.18, 0, 0], 0.024);
  k.box([1.16, 0.035, 0.18], [0, 0.34, 0.1], '#f2efe8', 'paint', [0.1, 0, 0], 0);
  for (const x of [-1, 1]) {
    k.plate([0.03, 0.32, 0.52], [x * 0.63, 0.45, -0.03], '#f2efe8', 'paint');
    k.plate([0.034, 0.08, 0.52], [x * 0.63, 0.56, -0.03], mark, 'paint');
  }
};

/** The red horseshoe that everybody knows. */
const magnet: Build = (k) => {
  k.plate([0.4, 0.1, 0.3], [0, 0.05, 0], BODY, 'iron');
  const [r, thick] = [0.24, 0.1];
  k.add(new THREE.TorusGeometry(r, thick, sides(10), sides(18), Math.PI), RED, 'paint', mat([0, 0.38, 0], [0, 0, Math.PI]));
  for (const x of [-r, r]) {
    k.cyl(thick, 0.2, [x, 0.48, 0], RED, 'paint', [0, 0, 0], 14);
    k.cyl(thick * 1.02, 0.15, [x, 0.65, 0], '#e8e6e1', 'metal', [0, 0, 0], 14);
  }
  for (const [x, y] of [[-0.02, 0.76], [0.04, 0.82]]) k.box([0.22, 0.02, 0.02], [x, y, 0], '#8fe6ff', 'glow', [0, 0, x * 8], 0);
};

/** A tool box, a jack and a wrench shaped like a cross. */
const jack: Build = (k) => {
  k.box([0.72, 0.28, 0.34], [0, 0.16, 0], RED, 'paint', [0, 0, 0], 0.03);
  k.plate([0.74, 0.05, 0.36], [0, 0.31, 0], CHROME, 'metal');
  k.tube([[-0.18, 0.33, 0], [-0.16, 0.44, 0], [0.16, 0.44, 0], [0.18, 0.33, 0]], 0.025, PIPE, 'iron');
  for (const x of [-0.22, 0.22]) k.plate([0.08, 0.1, 0.03], [x, 0.28, 0.18], CHROME, 'metal');
  for (const turn of [Math.PI / 4, -Math.PI / 4]) k.cyl(0.026, 0.62, [0, 0.24, -0.2], CHROME, 'metal', [0, 0, turn], 8);
  k.cyl(0.1, 0.24, [0.5, 0.14, 0], '#e2a21b', 'paint', [0, 0, 0], 12);
  k.cyl(0.05, 0.2, [0.5, 0.34, 0], CHROME, 'metal', [0, 0, 0], 10);
};

const BUILD: Partial<Record<Addon, Build>> = { charger, tank, daredevil, redline, rack, wings, magnet, jack };

type Shape = VehicleKind | Exclude<Frame, 'black'>;
/** Where the engine parts and the body parts go on each vehicle, how large they are there, and how far they lean back. The bike has the engine parts on both sides. */
const SPOTS: Record<Shape, { engine: { at: XYZ; size: number; lean?: number }; body: { at: XYZ; size: number; lean?: number } }> = {
  jeep: { engine: { at: [0, 0.86, 1.02], size: 0.72 }, body: { at: [0, 1.52, -1.2], size: 1 } },
  buggy: { engine: { at: [0, 0.66, 1.3], size: 0.74, lean: 0.1 }, body: { at: [0, 0.88, -1.45], size: 1.05 } },
  truck: { engine: { at: [0, 1.28, 1.42], size: 0.86 }, body: { at: [0, 1.0, -2.2], size: 1.35 } },
  tanker: { engine: { at: [0, 2.14, -0.35], size: 1.05 }, body: { at: [0, 2.16, -2.3], size: 1.3 } },
  bike: { engine: { at: [0.17, -0.06, 0.12], size: 0.36 }, body: { at: [0, 0.66, -0.86], size: 0.56 } },
  chopper: { engine: { at: [0.18, -0.1, 0.2], size: 0.38 }, body: { at: [0, 0.6, -1.2], size: 0.56 } },
  superbike: { engine: { at: [0.22, -0.2, 0.08], size: 0.34 }, body: { at: [0, 0.64, -0.92], size: 0.56 } },
  warhog: { engine: { at: [0.3, -0.32, 0.12], size: 0.38 }, body: { at: [0, 0.4, -0.98], size: 0.6 } },
  hellhound: { engine: { at: [0.24, -0.24, 0.08], size: 0.38 }, body: { at: [0, 0.66, -0.92], size: 0.56 } },
};

/** What glows on a vehicle for each way to play it: red heat, cold light and a poisonous violet. */
const GLOW: Record<Role, { hot: string; core: string }> = {
  smash: { hot: '#ff2408', core: '#ff8a3c' },
  race: { hot: '#25c8ff', core: '#d8f8ff' },
  trick: { hot: '#b23bff', core: '#efb0ff' },
};
/** The side that carries the light of a way: how far out it is, its middle, how long and how tall. */
const FLANK: Record<Shape, { x: number; y: number; z: number; long: number; tall: number }> = {
  jeep: { x: 0.97, y: 0.4, z: 0, long: 1.5, tall: 0.5 },
  buggy: { x: 1.02, y: 0.2, z: 0, long: 1.6, tall: 0.4 },
  truck: { x: 1.09, y: 0.7, z: 0.1, long: 1.5, tall: 0.6 },
  tanker: { x: 1.07, y: 0.7, z: 1.1, long: 1.4, tall: 0.6 },
  bike: { x: 0.24, y: 0.3, z: 0.1, long: 0.6, tall: 0.24 },
  chopper: { x: 0.27, y: 0.24, z: 0.1, long: 0.7, tall: 0.24 },
  superbike: { x: 0.285, y: 0.06, z: 0.2, long: 0.4, tall: 0.24 },
  warhog: { x: 0.34, y: 0.46, z: 0.2, long: 0.5, tall: 0.18 },
  hellhound: { x: 0.31, y: -0.02, z: 0.1, long: 0.62, tall: 0.24 },
};

/** Where the pipes of these end. */
const ENDS: Partial<Record<Shape, XYZ>> = { superbike: [0.24, 0.52, -1.06], warhog: [0.44, -0.3, -1.06], hellhound: [0.3, 0.7, -1.08] };

/** Shows from every side how somebody plays: hot gashes, a long line of light or rings, and an engine and pipes that glow. The shapes differ too, for whoever cannot tell the colours apart. */
function stoke(k: Kit, shape: Shape, role: Role): void {
  const { hot, core } = GLOW[role];
  const { at: [ex, ey, ez], size, lean = 0 } = SPOTS[shape].engine;
  for (const s of ex ? [1, -1] : [1]) k.box([ex ? 0.05 : size * 1.02, size * 0.09, size * 0.8], [s * ex, ey + size * (shape === 'buggy' ? 0.14 : 0.05), ez], hot, 'glow', [lean, 0, 0], 0);
  const { x, y, z, long, tall } = FLANK[shape];
  const end = ENDS[shape];
  const kind = (KINDS as string[]).includes(shape) ? (shape as VehicleKind) : 'bike';
  const { half, boxY } = specOf(kind, shape === 'chopper');
  const thin = tall * 0.13;
  for (const s of [-1, 1]) {
    if (role === 'smash') for (let i = 0; i < 4; i++) {
      const at = z + (i / 3 - 0.5) * long * 0.8;
      k.box([0.03, tall * (i % 2 ? 0.8 : 1), thin * 1.5], [s * x, y, at], hot, 'glow', [0.5, 0, 0], 0);
      k.box([0.04, tall * (i % 2 ? 0.5 : 0.65), thin * 0.6], [s * x, y, at], core, 'glow', [0.5, 0, 0], 0);
    }
    if (role === 'race') {
      k.box([0.03, thin, long * 1.15], [s * x, y - tall * 0.42, z], hot, 'glow', [0, 0, 0], 0);
      k.box([0.03, thin * 0.7, long * 0.7], [s * x, y - tall * 0.08, z - long * 0.2], core, 'glow', [0, 0, 0], 0);
    }
    if (role === 'trick') for (let i = 0; i < 3; i++) {
      const r = tall * 0.32;
      k.add(new THREE.TorusGeometry(r, thin * 0.5, sides(6), sides(18)), i === 1 ? core : hot, 'glow', mat([s * x, y, z + (i - 1) * r * 2.5], [0, Math.PI / 2, 0]));
    }
    // The ends of the pipes, right where the flames come out.
    const wide = kind === 'bike' ? 0.12 : half.x * 0.5;
    const r = kind === 'bike' ? 0.06 : 0.13;
    // The bed of the truck is longer than what the physics know of it.
    const back: XYZ = end ? [s * end[0], end[1], end[2]] : [s * wide, boxY - 0.12, shape === 'truck' ? -3.02 : -half.z - 0.08];
    k.cyl(r * 1.25, 0.3, back, PIPE, 'iron', [Math.PI / 2, 0, 0], 14);
    k.add(new THREE.TorusGeometry(r, r * 0.3, sides(6), sides(16)), hot, 'glow', mat([back[0], back[1], back[2] - 0.15]));
    k.cyl(r * 0.8, 0.03, [back[0], back[1], back[2] - 0.15], role === 'race' ? hot : core, 'glow', [Math.PI / 2, 0, 0], 12);
  }
}

/** Puts what sits on the body of a vehicle in its place. The tyres are part of the wheels. */
export function fitOut(k: Kit, shape: Shape, { engine, body, role }: { engine?: Addon; body?: Addon; role?: Role }, mark: string): Kit {
  if (role) stoke(k, shape, role);
  for (const [what, slot] of [[engine, 'engine'], [body, 'body']] as const) {
    const build = what && BUILD[what];
    if (!build) continue;
    const { at: [x, y, z], size, lean = 0 } = SPOTS[shape][slot];
    for (const side of x ? [1, -1] : [1]) {
      const m = mat([side * x, y, z], [lean, x ? (side * Math.PI) / 2 : 0, 0]).scale(new THREE.Vector3(size, size, size));
      k.placed(m, () => build(k, mark));
    }
  }
  return k;
}

/** A thick steel plate across the nose. It takes the place of the other things that go there. */
export function ramPlate(k: Kit, { y, z, w, h }: { y: number; z: number; w: number; h: number }, mark: string): void {
  const tall = h * 1.5;
  k.plate([w * 2, tall, 0.14], [0, y, z + 0.18], IRON, 'iron', [-0.12, 0, 0]);
  k.plate([w * 1.4, tall * 0.62, 0.1], [0, y, z + 0.28], CHROME, 'metal', [-0.12, 0, 0]);
  hazard(k, mat([0, y, z + 0.335], [-0.12, 0, 0]), w * 1.3, tall * 0.52, mark, 5);
  for (const x of [-1, 1]) {
    // The ends are bent back, so that nobody slips off to the side.
    k.plate([w * 0.4, tall, 0.12], [x * w * 1.1, y, z + 0.1], BODY, 'iron', [-0.12, x * 0.75, 0]);
    k.box([0.14, 0.14, 0.6], [x * w * 0.5, y, z - 0.1], PIPE, 'iron', [0, 0, 0], 0);
    for (const dy of [-0.5, 0.5]) k.cyl(0.06, 0.08, [x * w * 0.84, y + dy * tall * 0.7, z + 0.27], '#a39c94', 'metal', [Math.PI / 2, 0, 0], 6);
  }
}

/** What shows on the wheel of `addWheel`. Solid tyres have a ring of holes instead of air, and soft ones a red band. */
export function addTyre(k: Kit, kind: VehicleKind, tyres: 'solid' | 'soft'): Kit {
  const R = wheelOf(kind);
  const h = TYRE_W[kind] / 2;
  const across: XYZ = [0, 0, Math.PI / 2];
  for (const side of [-1, 1]) {
    if (tyres === 'soft') {
      k.add(new THREE.RingGeometry(R * 0.72, R * 0.84, sides(30)), '#ff2d1f', 'paint', mat([side * h * 1.03, 0, 0], [0, (side * Math.PI) / 2, 0]));
      continue;
    }
    k.add(new THREE.RingGeometry(R * 0.6, R * 0.86, sides(30)), '#d8d4cc', 'paint', mat([side * h * 1.02, 0, 0], [0, (side * Math.PI) / 2, 0]));
    const n = kind === 'bike' ? 12 : 10;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      k.cyl(R * 0.085, 0.03, [side * h * 1.03, Math.cos(a) * R * 0.73, Math.sin(a) * R * 0.73], '#0e0d0e', 'matte', across, 8);
    }
  }
  return k;
}

/** One add-on without a vehicle, for its picture. */
export const alone = (k: Kit, a: Addon, mark: string): Kit => {
  if (a === 'ram') ramPlate(k, { y: 0, z: 0, w: 0.7, h: 0.36 }, mark);
  else BUILD[a]?.(k, mark);
  return k;
};
