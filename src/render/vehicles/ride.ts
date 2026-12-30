import * as THREE from 'three';
import type { Pose } from '../../sim/ragdoll';
import { mat, sides, type Finish, type Kit, type XYZ } from '../kit';
import type { Livery } from './livery';
/** A bike that people can buy, and that drives exactly like the usual one. */
export interface Ride {
  /** Its wheels: how large and how wide they are, in metres, and where they stand. They are only for the eye. */
  front: Tread;
  back: Tread;
  /** How the driver sits on it. */
  pose: Pose;
  body: (look: Livery, k?: Kit) => Kit;
  /** What turns with the handlebars. The middle of the front wheel is at zero. */
  fork: (look: Livery, k?: Kit) => Kit;
}
interface Tread { r: number; wide: number; z: number }
/** Blackened steel, or the paint of a bot. */
export const shell = (l: Livery): string => l.body ?? '#3b3a3e';
/** How far their forks lean back. */
export const RAKE = -0.46;
/** Along the fork: across, up along it and out in front of it. */
export const on = (x: number, up: number, out = 0): XYZ => [x, up * Math.cos(RAKE) - out * Math.sin(RAKE), up * Math.sin(RAKE) + out * Math.cos(RAKE)];
/** A bar with a square section from one point to another. `up` is the way its height points. */
export function beam(k: Kit, a: XYZ, b: XYZ, w: number, h: number, c: string, f: Finish, up: XYZ = [0, 1, 0]): void {
  const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const z = q.clone().sub(p);
  const l = z.length();
  z.normalize();
  const x = new THREE.Vector3(...up).cross(z).normalize();
  const y = z.clone().cross(x);
  const m = new THREE.Matrix4().makeBasis(x, y, z).setPosition(p.lerp(q, 0.5));
  if (f === 'glow' || f === 'matte') k.add(new THREE.BoxGeometry(w, h, l), c, f, m);
  else k.plate([w, h, l], [0, 0, 0], c, f, [0, 0, 0], m);
}
/** A tooth from `a` to its point `b`. */
export function fang(k: Kit, a: XYZ, b: XYZ, w: number, c = '#8b837b', f: Finish = 'metal', seg = 5): void {
  const [p, q] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const d = q.clone().sub(p);
  const l = d.length();
  k.add(new THREE.ConeGeometry(w, l, seg), c, f, new THREE.Matrix4().compose(p.lerp(q, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()), new THREE.Vector3(1, 1, 1)));
}
/** A mudguard round a tyre, from one angle to another, with a point at its end. */
export function guard(k: Kit, c: string, y: number, z: number, r: number, w: number, a: number, b: number, f: Finish = 'iron', n = 8, tip = 0.3): void {
  const rows: XYZ[][] = Array.from({ length: n }, (_, i) => {
    const t = a + ((b - a) * i) / (n - 1);
    const s = i === 0 ? tip : 1;
    const at = (x: number, far: number): XYZ => [x * s, y + Math.cos(t) * far, z + Math.sin(t) * far];
    return [at(w, r - 0.1), at(w * 0.8, r), at(0, r + 0.03)];
  });
  k.hull(rows, [c, c], [], f);
}
/** Does the same on the left and on the right. */
export const both = (f: (x: number) => void): void => {
  f(1);
  f(-1);
};
/** A fat road tyre with slanted grooves, on a cast wheel with thick spokes and a disc on both sides. Of a `torn` tyre only the beads and a few rags are left. */
export function roadWheel(k: Kit, { r: R, wide: W }: Tread, torn = false): Kit {
  const spokes = 5;
  const steel = '#4a4644';
  const h = W / 2, across = mat([0, 0, 0], [0, 0, Math.PI / 2]);
  const prof = [[0.66, -0.7], [0.72, -0.94], [0.82, -1], [0.92, -0.86], [0.975, -0.5], [1, 0], [0.975, 0.5], [0.92, 0.86], [0.82, 1], [0.72, 0.94], [0.66, 0.7]].map(([r, x]) => new THREE.Vector2(r * R, x * h));
  if (torn) {
    for (const s of [-1, 1]) k.add(new THREE.TorusGeometry(R * 0.7, R * 0.04, 4, sides(20)), '#1c1b1c', 'matte', mat([s * h * 0.74, 0, 0], [0, Math.PI / 2, 0]));
    for (const [a, long, lift, x] of [[0.3, 0.5, 0.35, 0.1], [1.4, 0.36, -0.3, -0.3], [2.4, 0.62, 0.55, 0.2], [3.6, 0.4, 0.3, -0.1], [4.5, 0.32, -0.45, 0.3], [5.5, 0.46, 0.4, -0.2]])
      k.add(new THREE.BoxGeometry(W * (0.45 + 0.3 * Math.abs(Math.sin(a * 5))), R * 0.05, R * long), '#1c1b1c', 'matte', mat([0, 0, 0], [a, 0, 0]).multiply(mat([x * h, R * 0.77, 0], [lift, x, 0])));
  } else k.add(new THREE.LatheGeometry(prof, sides(32)), '#1c1b1c', 'matte', across);
  const n = torn ? 0 : 16;
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const a = ((i + (s > 0 ? 0.5 : 0)) / n) * Math.PI * 2;
    const p = (x: number, r: number, d: number): XYZ => [x * h * s, Math.cos(a + d) * r * R, Math.sin(a + d) * r * R];
    beam(k, p(0.08, 1.0, 0), p(0.52, 0.975, 0.1), 0.02, 0.012, '#050505', 'matte', [0, Math.cos(a), Math.sin(a)]);
    beam(k, p(0.52, 0.975, 0.1), p(0.9, 0.905, 0.22), 0.026, 0.014, '#050505', 'matte', [0, Math.cos(a), Math.sin(a)]);
  }
  k.add(new THREE.CylinderGeometry(R * 0.67, R * 0.67, W * 0.72, sides(26), 1, true), '#2a2827', 'iron', across);
  k.add(new THREE.CylinderGeometry(R * 0.64, R * 0.64, W * 0.72, sides(26), 1, true).scale(-1, 1, 1), '#2a2827', 'matte', across);
  for (const s of [-1, 1]) {
    k.add(new THREE.TorusGeometry(R * 0.67, R * 0.035, sides(6), sides(26)), '#8b837b', 'metal', mat([s * h * 0.74, 0, 0], [0, Math.PI / 2, 0]));
    k.add(new THREE.RingGeometry(R * 0.26, R * 0.44, sides(24)), '#8b8580', 'metal', mat([s * h * 0.62, 0, 0], [0, (s * Math.PI) / 2, 0]));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      k.add(new THREE.CircleGeometry(R * 0.022, 6), '#0b0b0b', 'matte', mat([s * (h * 0.62 + 0.003), Math.cos(a) * R * 0.35, Math.sin(a) * R * 0.35], [0, (s * Math.PI) / 2, 0]));
    }
  }
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2, b = a + 0.42;
    for (const t of [a, b]) beam(k, [0, Math.cos(a + 0.2) * R * 0.12, Math.sin(a + 0.2) * R * 0.12], [0, Math.cos(t) * R * 0.68, Math.sin(t) * R * 0.68], W * 0.42, R * 0.085, steel, 'iron', [0, -Math.sin(t), Math.cos(t)]);
  }
  k.cyl(R * 0.17, W * 0.95, [0, 0, 0], steel, 'iron', [0, 0, Math.PI / 2], 14);
  return k;
}
