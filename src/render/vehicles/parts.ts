import * as THREE from 'three';
import { BIKE_POSE, PARTS, PART_SIZE, SEAT_POSE, type Part } from '../../sim/ragdoll';
import { SPECS, type VehicleKind } from '../../sim/vehicle';
import { Kit, mat, sides, type Finish, type XYZ } from '../kit';
import type { Livery } from './livery';

/** Armour, and the pipes of cages and bumpers. */
export const IRON = '#4d4844';
export const PIPE = '#3a3634';
export const DARK = '#25262a';
export const RUBBER = '#1c1b1c';

export const RIM = '#6e6660';

/** A fat tyre with deep, chunky tread that wraps over its shoulders, on a rim with bolts. */
export function addWheel(k: Kit, kind: VehicleKind, at = new THREE.Matrix4()): Kit {
  const R = SPECS[kind].wheelR;
  const moto = kind === 'bike';
  const W = { jeep: 0.44, bike: 0.24, buggy: 0.48, truck: 0.66 }[kind];
  const h = W / 2;
  const put = (g: THREE.BufferGeometry, c: string, f: Finish, m: THREE.Matrix4): void => void k.add(g, c, f, at.clone().multiply(m));
  const across: [number, number, number] = [0, 0, Math.PI / 2];
  const rim = moto ? 0.74 : 0.55;
  const prof = [
    [rim, -0.62], [rim + 0.06, -0.86], [0.76, -1.0], [0.86, -0.97], [0.915, -0.74], [0.935, -0.35], [0.94, 0], [0.935, 0.35], [0.915, 0.74], [0.86, 0.97], [0.76, 1.0], [rim + 0.06, 0.86], [rim, 0.62],
  ].map(([r, x]) => new THREE.Vector2(r * R, x * h));
  put(new THREE.LatheGeometry(prof, sides(28)), RUBBER, 'matte', mat([0, 0, 0], across));
  const n = moto ? 18 : 15;
  for (let i = 0; i < n; i++) {
    for (const side of [-1, 1]) {
      const turn = mat([0, 0, 0], [((i + (side > 0 ? 0.5 : 0)) / n) * Math.PI * 2, 0, 0]);
      const block = (w: number, tall: number, long: number, x: number, r: number, tilt: number, skew: number): void =>
        put(new THREE.BoxGeometry(w, tall, long), '#29272a', 'matte', turn.clone().multiply(mat([side * x * h, r * R, 0], [0, side * skew, -side * tilt])));
      block(h * 0.62, R * 0.12, R * (moto ? 0.16 : 0.25), 0.36, 0.945, 0.04, 0.3);
      // The shoulder blocks lean outwards, which gives the tyre its rounded, knobbly outline.
      block(h * 0.46, R * 0.13, R * (moto ? 0.15 : 0.27), 0.84, 0.89, 0.62, 0);
    }
  }
  if (moto) {
    // Solid steel discs with holes, like the wheels of an old army bike.
    for (const side of [-1, 1]) {
      put(new THREE.TorusGeometry(R * 0.73, 0.03, sides(6), sides(22)), RIM, 'iron', mat([side * h * 0.55, 0, 0], [0, Math.PI / 2, 0]));
      put(new THREE.CylinderGeometry(R * 0.72, R * 0.72, 0.02, 20), '#3d3834', 'iron', mat([side * h * 0.4, 0, 0], across));
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        put(new THREE.CylinderGeometry(R * 0.13, R * 0.13, 0.012, 10), '#0b0b0b', 'matte', mat([side * (h * 0.4 + 0.008), Math.cos(a) * R * 0.46, Math.sin(a) * R * 0.46], across));
      }
      put(new THREE.CylinderGeometry(R * 0.4, R * 0.4, 0.012, 18), '#8b8580', 'metal', mat([side * (h * 0.4 + 0.03), 0, 0], across));
    }
    put(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 8), RIM, 'iron', mat([0, 0, 0], across));
    return k;
  }
  put(new THREE.CylinderGeometry(R * 0.56, R * 0.56, W * 0.5, sides(18)), '#1d1c1c', 'matte', mat([0, 0, 0], across));
  for (const side of [-1, 1]) {
    // A steel ring clamps the tyre to the rim, with bolts all round.
    put(new THREE.TorusGeometry(R * 0.55, R * 0.07, sides(6), sides(20)), RIM, 'iron', mat([side * h * 0.8, 0, 0], [0, Math.PI / 2, 0]));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      put(new THREE.CylinderGeometry(R * 0.028, R * 0.028, 0.05, 5), '#a39c94', 'metal', mat([side * (h * 0.8 + R * 0.06), Math.cos(a) * R * 0.56, Math.sin(a) * R * 0.56], across));
    }
    // A dished face with holes between the spokes.
    put(new THREE.CylinderGeometry(R * 0.25, R * 0.36, 0.05, 14), '#4a433e', 'iron', mat([side * h * 0.6, 0, 0], [0, 0, -side * Math.PI / 2]));
    for (let i = 0; i < 6; i++) {
      const turn = mat([side * h * 0.62, 0, 0], [(i / 6) * Math.PI * 2, 0, 0]);
      put(new THREE.BoxGeometry(0.06, R * 0.32, R * 0.2), '#4a433e', 'iron', turn.clone().multiply(mat([0, R * 0.4, 0], [0, 0, side * -0.18])));
      put(new THREE.CylinderGeometry(R * 0.035, R * 0.035, 0.05, 6), '#a39c94', 'metal', turn.clone().multiply(mat([side * 0.02, R * 0.2, 0], across)));
    }
    put(new THREE.CylinderGeometry(R * 0.1, R * 0.15, 0.12, 8), RIM, 'iron', mat([side * h * 0.74, 0, 0], [0, 0, -side * Math.PI / 2]));
  }
  return k;
}

export function drawPart(k: Kit, part: Part, m: THREE.Matrix4, look: Livery): void {
  const s = PART_SIZE[part];
  const put = (g: THREE.BufferGeometry, c: string, at: [number, number, number], f: Finish = 'matte', rot: [number, number, number] = [0, 0, 0]): void => {
    k.add(g, c, f, m.clone().multiply(mat(at, rot)));
  };
  const leather = '#1f1d1d';
  const pants = '#2c2a2a';
  if (part === 'torso') {
    put(new THREE.CapsuleGeometry(0.2, 0.28, 4, 12).scale(1.12, 1, 0.82), leather, [0, 0.04, 0]);
    put(new THREE.SphereGeometry(0.19, 12, 8).scale(1.05, 0.7, 0.9), pants, [0, -0.24, 0]);
    // The colours are on the back, where the others can see them.
    put(new THREE.BoxGeometry(0.3, 0.34, 0.03), look.paint, [0, 0.08, -0.165], 'paint');
    put(new THREE.BoxGeometry(0.09, 0.35, 0.034), look.trim, [0, 0.08, -0.167], 'paint');
    put(new THREE.BoxGeometry(0.28, 0.24, 0.05), '#4d4844', [0, 0.12, 0.15], 'metal');
  } else if (part === 'head') {
    put(new THREE.SphereGeometry(0.215, sides(18), sides(12)).scale(0.95, 1.02, 1.1), '#3a3634', [0, 0.04, 0], 'metal');
    put(new THREE.TorusGeometry(0.215, 0.04, 4, 14, Math.PI * 1.1).scale(1, 1, 1.3), look.paint, [0, 0.04, -0.015], 'paint', [0, -Math.PI / 2, 0]);
    put(new THREE.SphereGeometry(0.16, 14, 8).scale(1.08, 0.5, 0.7), '#2a0d08', [0, 0.05, 0.145], 'glass');
    // A steel jaw with slits, and a crest of spikes.
    put(new THREE.BoxGeometry(0.23, 0.13, 0.16), '#6a635d', [0, -0.09, 0.17], 'metal', [0.2, 0, 0]);
    for (const x of [-0.07, -0.025, 0.025, 0.07]) put(new THREE.BoxGeometry(0.014, 0.09, 0.02), '#0b0b0b', [x, -0.08, 0.25], 'matte', [0.2, 0, 0]);
    for (let i = 0; i < 5; i++) {
      const a = 0.75 - i * 0.42;
      put(new THREE.ConeGeometry(0.03, 0.15, 5), '#a39c94', [0, 0.05 + Math.cos(a) * 0.29, Math.sin(a) * 0.29 - 0.02], 'metal', [a, 0, 0]);
    }
  } else if (part.startsWith('hand')) {
    put(new THREE.CapsuleGeometry(s.r, s.l * 0.6, 3, 8), leather, [0, -0.03, 0]);
    put(new THREE.CylinderGeometry(0.088, 0.078, 0.13, 8), '#5f5852', [0, 0.02, 0], 'metal');
    put(new THREE.SphereGeometry(0.085, 8, 6), DARK, [0, s.l / 2, 0]);
  } else if (part.startsWith('shin')) {
    put(new THREE.CapsuleGeometry(0.095, s.l * 0.6, 3, 8), leather, [0, 0.02, 0]);
    put(new THREE.BoxGeometry(0.13, 0.26, 0.05), '#5f5852', [0, 0, 0.085], 'metal');
    put(new THREE.BoxGeometry(0.13, 0.11, 0.31), '#171616', [0, s.l / 2, 0.07]);
    put(new THREE.BoxGeometry(0.14, 0.04, 0.33), '#0c0c0c', [0, s.l / 2 + 0.06, 0.07]);
  } else {
    const arm = part.startsWith('arm');
    put(new THREE.CapsuleGeometry(s.r, s.l * 0.72, 3, 8), arm ? leather : pants, [0, 0, 0]);
    if (arm) {
      // Shoulder armour, cut from an old tyre and studded.
      put(new THREE.SphereGeometry(0.13, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), look.paint, [0, -0.1, 0], 'paint', [Math.PI, 0, 0]);
      const out = part.endsWith('L') ? 1 : -1;
      for (const z of [-0.07, 0.07]) put(new THREE.ConeGeometry(0.025, 0.13, 5), '#a39c94', [out * 0.1, -0.2, z], 'metal', [0, 0, Math.PI - out * 0.6]);
    }
  }
}

/** The shins point down, so their boots need turning the right way round. */
export function partMatrix(pose: typeof BIKE_POSE, part: Part): THREE.Matrix4 {
  const { p, q } = pose[part];
  return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(q.x, q.y, q.z, q.w), new THREE.Vector3(1, 1, 1));
}

export function seatedDriver(k: Kit, at: [number, number, number], look: Livery, scale = 1.12): void {
  const base = mat(at).scale(new THREE.Vector3(scale, scale, scale));
  // Nobody can see the lower legs, and they would stick out below.
  for (const part of PARTS) if (!part.startsWith('shin')) drawPart(k, part, base.clone().multiply(partMatrix(SEAT_POSE, part)), look);
}

export function seats(k: Kit, y: number, z: number, dx: number): void {
  for (const x of [-dx, dx]) {
    k.box([0.5, 0.14, 0.5], [x, y, z], '#3b3a3f', 'matte', [0, 0, 0], 0.06);
    k.box([0.5, 0.72, 0.16], [x, y + 0.36, z - 0.27], '#3b3a3f', 'matte', [-0.14, 0, 0], 0.07);
    k.box([0.3, 0.2, 0.15], [x, y + 0.8, z - 0.33], '#3b3a3f', 'matte', [-0.14, 0, 0], 0.07);
    for (const d of [-0.1, 0.1]) k.box([0.055, 0.6, 0.02], [x + d, y + 0.4, z - 0.175], '#d8262c', 'matte', [-0.14, 0, 0], 0.008);
  }
}

export function lamp(k: Kit, r: number, at: [number, number, number], colour = '#fff3c4'): void {
  k.cyl(r * 1.22, 0.1, [at[0], at[1], at[2] - 0.03], DARK, 'matte', [Math.PI / 2, 0, 0], 16);
  k.cyl(r, 0.04, [at[0], at[1], at[2] + 0.03], colour, 'glow', [Math.PI / 2, 0, 0], 16);
  k.add(new THREE.TorusGeometry(r * 1.12, r * 0.14, 6, 18), '#5d5f65', 'metal', mat([at[0], at[1], at[2] + 0.04]));
  k.box([0.014, r * 2.1, 0.014], [at[0], at[1], at[2] + 0.075], DARK);
  k.box([r * 2.1, 0.014, 0.014], [at[0], at[1], at[2] + 0.075], DARK);
}


/** A red spring round a damper, from the arm below to the frame above. */
export function coilover(k: Kit, low: XYZ, high: XYZ): void {
  const [a, b] = [new THREE.Vector3(...low), new THREE.Vector3(...high)];
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  const m = new THREE.Matrix4().compose(a, turn, new THREE.Vector3(1, 1, 1));
  const long = a.distanceTo(b);
  const put = (g: THREE.BufferGeometry, c: string, f: Finish, at: XYZ, rot?: XYZ): void => void k.add(g, c, f, m.clone().multiply(mat(at, rot)));
  put(new THREE.CylinderGeometry(0.032, 0.032, long, 8), '#a5a19c', 'metal', [0, long / 2, 0]);
  put(new THREE.CylinderGeometry(0.055, 0.055, long * 0.3, 8), IRON, 'iron', [0, long * 0.16, 0]);
  const turns = 7;
  for (let i = 0; i < turns; i++) put(new THREE.TorusGeometry(0.078, 0.021, sides(5), sides(11)), '#c4201a', 'matte', [0, long * (0.25 + (i / turns) * 0.7), 0], [Math.PI / 2 + 0.16, 0, 0]);
}

/** A round red light with a steel ring. */
export function roundTail(k: Kit, x: number, y: number, z: number, r: number): void {
  k.cyl(r, 0.05, [x, y, z], '#ff1d10', 'glow', [Math.PI / 2, 0, 0], 16);
  k.cyl(r * 0.45, 0.02, [x, y, z - 0.026], '#ff7a50', 'glow', [Math.PI / 2, 0, 0], 12);
  k.add(new THREE.TorusGeometry(r * 1.1, r * 0.17, 5, 18), '#4a433e', 'iron', mat([x, y, z - 0.02]));
}

/** Solid axles with a gear housing, links and springs. `up` is how high the springs reach. */
export function axles(k: Kit, kind: VehicleKind, up: number): void {
  const s = SPECS[kind];
  const big = s.wheelR / 0.55;
  const y = s.wheelY + 0.02;
  const inner = s.wheelX - 0.3 * big;
  for (const z of [s.front, s.rear]) {
    const back = z < 0 ? -1 : 1;
    k.cyl(0.06 * big, s.wheelX * 2 - 0.3, [0, y, z], '#4a433e', 'iron', [0, 0, Math.PI / 2], 10);
    k.cyl(0.2 * big, 0.3 * big, [0, y, z], IRON, 'iron', [0, 0, Math.PI / 2], 10);
    k.cyl(0.15 * big, 0.38 * big, [0, y, z], '#5a524b', 'iron', [Math.PI / 2, 0, 0], 8);
    for (const x of [-1, 1]) {
      for (const dx of [0.35, 0.8]) k.tube([[x * inner * dx, y + 0.02, z], [x * inner * dx * 0.8, y + 0.28 * big, z - back * 0.8]], 0.035 * big, '#5a524b', 'iron');
      coilover(k, [x * inner, y, z + back * 0.12], [x * inner * 0.86, up, z + back * 0.18]);
    }
  }
  k.box([0.6, 0.16, s.front - s.rear - 0.2], [0, y + 0.3, (s.front + s.rear) / 2], '#2a2726', 'matte', [0, 0, 0], 0);
}

export function spike(k: Kit, at: XYZ, long: number, rot: XYZ, r = long * 0.17): void {
  k.add(new THREE.ConeGeometry(r, long, 6), '#8b837b', 'metal', mat(at, rot).multiply(mat([0, long / 2, 0])));
}

/** A row of lamps on a bar, which shine forwards. */
export function lightBar(k: Kit, y: number, z: number, xs: number[], r: number): void {
  const end = Math.max(...xs) + r * 1.3;
  k.tube([[-end, y - r * 1.25, z - 0.03], [end, y - r * 1.25, z - 0.03]], 0.022, PIPE, 'iron');
  for (const x of xs) lamp(k, r, [x, y, z]);
}

/** A square red light behind bars. */
export function barredTail(k: Kit, x: number, y: number, z: number, w: number, h: number): void {
  k.plate([w + 0.08, h + 0.08, 0.08], [x, y, z], '#171616', 'iron');
  k.box([w, h, 0.03], [x, y, z - 0.045], '#ff1d10', 'glow', [0, 0, 0], 0);
  for (const t of [-0.3, 0, 0.3]) k.box([w + 0.06, 0.018, 0.02], [x, y + t * h, z - 0.075], '#4a433e', 'metal', [0, 0, 0], 0);
}

function faceted(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.computeVertexNormals();
  return g;
}

/** A steel skull, about one metre wide when `size` is 1. It faces forwards, or backwards when `way` is -1. */
export function skull(k: Kit, at: XYZ, size: number, way = 1): void {
  const m = mat(at, [0, way > 0 ? 0 : Math.PI, 0]).scale(new THREE.Vector3(size, size, size));
  const put = (g: THREE.BufferGeometry, c: string, f: Finish, p: XYZ, rot?: XYZ): void => void k.add(g, c, f, m.clone().multiply(mat(p, rot)));
  put(faceted(new THREE.IcosahedronGeometry(0.42, 1).scale(1.05, 0.92, 0.55)), '#7d7265', 'iron', [0, 0.16, 0]);
  put(new THREE.BoxGeometry(0.5, 0.3, 0.3), '#7d7265', 'iron', [0, -0.2, 0.04]);
  put(new THREE.BoxGeometry(0.4, 0.14, 0.26), '#665c51', 'iron', [0, -0.42, 0.03]);
  for (const x of [-1, 1]) {
    put(new THREE.CylinderGeometry(0.13, 0.11, 0.12, 7), '#080606', 'matte', [x * 0.19, 0.08, 0.2], [Math.PI / 2, 0, x * 0.3]);
    put(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 7), '#ff4a12', 'glow', [x * 0.19, 0.08, 0.27], [Math.PI / 2, 0, 0]);
  }
  put(new THREE.ConeGeometry(0.07, 0.14, 3), '#080606', 'matte', [0, -0.1, 0.17], [0, 0, 0]);
  for (let i = -3; i <= 3; i++) put(new THREE.BoxGeometry(0.012, 0.18, 0.02), '#0b0908', 'matte', [i * 0.06, -0.32, 0.19]);
}

/** A steel can for fuel, lying on its side. */
export function can(k: Kit, at: XYZ, colour: string, yaw = 0): void {
  k.plate([0.42, 0.17, 0.3], at, colour, 'paint', [0, yaw, 0]);
  k.box([0.05, 0.05, 0.14], [at[0] + 0.23, at[1], at[2]], DARK, 'iron', [0, yaw, 0], 0);
}
