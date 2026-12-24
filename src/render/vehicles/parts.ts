import * as THREE from 'three';
import { BIKE_POSE, PARTS, PART_SIZE, SEAT_POSE, type Part } from '../../sim/ragdoll';
import { SPECS, type VehicleKind } from '../../sim/vehicle';
import { Kit, mat, type Finish, type XYZ } from '../kit';
import type { Livery } from './livery';

/** Armour, and the pipes of cages and bumpers. */
export const IRON = '#4d4844';
export const PIPE = '#3a3634';
export const DARK = '#25262a';
export const RUBBER = '#1c1b1c';
export const STEEL = '#8b9096';
export const GOLD = '#d99a2b';

export const RIM = '#6e6660';

/** A fat tyre with deep, chunky tread that wraps over its shoulders, on a rim with bolts. */
export function addWheel(k: Kit, kind: VehicleKind, at = new THREE.Matrix4()): Kit {
  const R = SPECS[kind].wheelR;
  const moto = kind === 'bike';
  const W = { jeep: 0.44, bike: 0.17, buggy: 0.48, truck: 0.66 }[kind];
  const h = W / 2;
  const put = (g: THREE.BufferGeometry, c: string, f: Finish, m: THREE.Matrix4): void => void k.add(g, c, f, at.clone().multiply(m));
  const across: [number, number, number] = [0, 0, Math.PI / 2];
  const rim = moto ? 0.74 : 0.55;
  const prof = [
    [rim, -0.62], [rim + 0.06, -0.86], [0.76, -1.0], [0.86, -0.97], [0.915, -0.74], [0.935, -0.35], [0.94, 0], [0.935, 0.35], [0.915, 0.74], [0.86, 0.97], [0.76, 1.0], [rim + 0.06, 0.86], [rim, 0.62],
  ].map(([r, x]) => new THREE.Vector2(r * R, x * h));
  put(new THREE.LatheGeometry(prof, 28), RUBBER, 'matte', mat([0, 0, 0], across));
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
    put(new THREE.TorusGeometry(R * 0.73, 0.03, 6, 26), GOLD, 'metal', mat([0, 0, 0], [0, Math.PI / 2, 0]));
    for (let i = 0; i < 8; i++) for (const x of [-0.03, 0.03]) put(new THREE.BoxGeometry(0.014, R * 1.42, 0.014), '#d5d8dc', 'metal', mat([x, 0, 0], [((i + (x > 0 ? 0.5 : 0)) / 8) * Math.PI, 0, 0]));
    put(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10), STEEL, 'metal', mat([0, 0, 0], across));
    put(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 20), '#b9bdc2', 'metal', mat([0.075, 0, 0], across));
    return k;
  }
  put(new THREE.CylinderGeometry(R * 0.56, R * 0.56, W * 0.5, 18), '#1d1c1c', 'matte', mat([0, 0, 0], across));
  for (const side of [-1, 1]) {
    // A steel ring clamps the tyre to the rim, with bolts all round.
    put(new THREE.TorusGeometry(R * 0.55, R * 0.07, 6, 20), RIM, 'iron', mat([side * h * 0.8, 0, 0], [0, Math.PI / 2, 0]));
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

/** A wheel arch that follows the round of the tyre. */
export function arch(k: Kit, x: number, z: number, y: number, r: number, wide: number, squash = 0.82): void {
  const outer: [number, number][] = [];
  const inner: [number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const a = -0.12 + (i / 10) * (Math.PI + 0.24);
    outer.push([z + Math.cos(a) * r, y + Math.sin(a) * r * squash]);
    inner.unshift([z + Math.cos(a) * (r - 0.09), y + Math.sin(a) * (r - 0.09) * squash]);
  }
  k.profile([...outer, ...inner], wide, '#36363a', 'matte', x, 0.03);
  for (let i = 1; i < 6; i++) {
    const a = (i / 6) * Math.PI;
    k.add(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 6), '#7b7d82', 'metal', mat([x + Math.sign(x) * (wide / 2 + 0.005), y + Math.sin(a) * (r - 0.045) * squash, z + Math.cos(a) * (r - 0.045)], [0, 0, Math.PI / 2]));
  }
}

/** A tail light behind a wire guard. */
export function tail(k: Kit, x: number, y: number, z: number, w: number, h: number): void {
  k.box([w + 0.07, h + 0.07, 0.09], [x, y, z], DARK, 'matte', [0, 0, 0], 0.03);
  k.box([w, h, 0.05], [x, y, z - 0.045], '#ff3a1c', 'glow', [0, 0, 0], 0.03);
  k.box([w * 0.75, h * 0.24, 0.02], [x, y - h * 0.3, z - 0.068], '#ffb02e', 'glow', [0, 0, 0], 0.01);
  for (const t of [-0.25, 0.25]) k.box([0.014, h + 0.05, 0.016], [x + t * w, y, z - 0.09], DARK);
  for (const t of [-0.28, 0.12]) k.box([w + 0.05, 0.014, 0.016], [x, y + t * h, z - 0.09], DARK);
}

export function drawPart(k: Kit, part: Part, m: THREE.Matrix4, look: Livery): void {
  const s = PART_SIZE[part];
  const put = (g: THREE.BufferGeometry, c: string, at: [number, number, number], f: Finish = 'matte', rot: [number, number, number] = [0, 0, 0]): void => {
    k.add(g, c, f, m.clone().multiply(mat(at, rot)));
  };
  const pants = '#46474f';
  if (part === 'torso') {
    put(new THREE.CapsuleGeometry(0.2, 0.28, 5, 14).scale(1.12, 1, 0.82), look.shirt, [0, 0.04, 0]);
    put(new THREE.SphereGeometry(0.19, 14, 10).scale(1.05, 0.7, 0.9), pants, [0, -0.24, 0]);
    put(new THREE.CapsuleGeometry(0.13, 0.18, 4, 10).scale(1.15, 1, 0.75), look.paint, [0, 0.06, -0.2]);
  } else if (part === 'head') {
    put(new THREE.SphereGeometry(0.215, 20, 16).scale(0.95, 1.02, 1.1), '#f7f5ef', [0, 0.04, 0], 'paint');
    put(new THREE.SphereGeometry(0.218, 20, 8, 0, Math.PI * 2, 0, 0.5).scale(0.95, 1.02, 1.1), look.paint, [0, 0.045, 0], 'paint');
    put(new THREE.BoxGeometry(0.075, 0.34, 0.4), look.paint, [0, 0.1, -0.055], 'paint');
    put(new THREE.SphereGeometry(0.16, 16, 10).scale(1.08, 0.62, 0.7), '#1c2b3c', [0, 0.05, 0.14], 'glass');
    put(new THREE.BoxGeometry(0.24, 0.1, 0.16), '#f7f5ef', [0, -0.09, 0.17], 'paint', [0.2, 0, 0]);
    put(new THREE.BoxGeometry(0.27, 0.025, 0.2), look.trim, [0, 0.19, 0.22], 'paint', [-0.18, 0, 0]);
  } else if (part.startsWith('hand')) {
    put(new THREE.CapsuleGeometry(s.r, s.l * 0.6, 4, 10), look.shirt, [0, -0.03, 0]);
    put(new THREE.SphereGeometry(0.085, 10, 8), DARK, [0, s.l / 2, 0]);
  } else if (part.startsWith('shin')) {
    put(new THREE.CapsuleGeometry(0.095, s.l * 0.6, 4, 10), '#e9e6de', [0, 0.02, 0]);
    put(new THREE.BoxGeometry(0.13, 0.11, 0.31), '#dedad0', [0, s.l / 2, 0.07]);
    put(new THREE.BoxGeometry(0.14, 0.04, 0.33), DARK, [0, s.l / 2 + 0.06, 0.07]);
  } else {
    put(new THREE.CapsuleGeometry(s.r, s.l * 0.72, 4, 10), part.startsWith('arm') ? look.shirt : pants, [0, 0, 0]);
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

export function underside(k: Kit, kind: VehicleKind): void {
  const s = SPECS[kind];
  for (const z of [s.front, s.rear]) {
    k.cyl(0.075, s.wheelX * 2 - 0.3, [0, s.wheelY + 0.05, z], '#55504c', 'matte', [0, 0, Math.PI / 2], 10);
    k.ball(0.18, [0, s.wheelY + 0.05, z], '#55504c');
    for (const x of [-1, 1]) {
      const px = x * (s.wheelX - 0.36);
      k.cyl(0.035, 0.6, [px, s.wheelY + 0.34, z], '#d8dadd', 'metal', [0, 0, x * 0.18], 8);
      for (let i = 0; i < 5; i++) {
        k.add(new THREE.TorusGeometry(0.085, 0.024, 6, 12), '#e02c26', 'paint', mat([px - x * 0.018 * i, s.wheelY + 0.18 + i * 0.085, z], [Math.PI / 2, 0, 0]));
      }
    }
  }
  k.box([0.5, 0.16, s.front - s.rear - 0.4], [0, s.wheelY + 0.16, (s.front + s.rear) / 2], '#3c3a3a');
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
  for (let i = 0; i < turns; i++) put(new THREE.TorusGeometry(0.078, 0.021, 5, 11), '#c4201a', 'matte', [0, long * (0.25 + (i / turns) * 0.7), 0], [Math.PI / 2 + 0.16, 0, 0]);
}

/** A round red light with a steel ring. */
export function roundTail(k: Kit, x: number, y: number, z: number, r: number): void {
  k.cyl(r, 0.05, [x, y, z], '#ff1d10', 'glow', [Math.PI / 2, 0, 0], 16);
  k.cyl(r * 0.45, 0.02, [x, y, z - 0.026], '#ff7a50', 'glow', [Math.PI / 2, 0, 0], 12);
  k.add(new THREE.TorusGeometry(r * 1.1, r * 0.17, 5, 18), '#4a433e', 'iron', mat([x, y, z - 0.02]));
}
