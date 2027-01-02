import * as THREE from 'three';
import { clamp, noise, smoothstep } from '../sim/noise';
import { weld } from './weld';

/** What a cow is doing: it stands, eats, or runs, for which there are two pictures that take turns. */
export const POSES = ['stand', 'graze', 'run', 'leap'] as const;
export type Pose = (typeof POSES)[number];
/** Black and white, brown and white, all black, and all red. */
export const COATS = 4;

type V = [number, number, number];
const ball = (p: V, c: V, r: V): number => {
  const k = Math.hypot((p[0] - c[0]) / r[0], (p[1] - c[1]) / r[1], (p[2] - c[2]) / r[2]);
  return (k - 1) * Math.min(...r);
};
/** A rod between two points, as thick as `r` at the first one and `q` at the second. */
const rod = (p: V, a: V, b: V, r: number, q: number): number => {
  const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const t = clamp(((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / (x * x + y * y + z * z), 0, 1);
  return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t, p[2] - a[2] - z * t) - r - (q - r) * t;
};
const melt = (a: number, b: number, k: number): number => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * k) / 4;
};

/** The joints of a leg from the hip to the hoof, seen from the side. */
type Leg = [top: [number, number], knee: [number, number], foot: [number, number]];
const STILL: Leg[] = [[[0.95, 0.52], [0.52, 0.55], [0.06, 0.52]], [[0.95, 0.52], [0.52, 0.5], [0.06, 0.44]], [[1.0, -0.66], [0.56, -0.78], [0.06, -0.72]], [[1.0, -0.66], [0.56, -0.72], [0.06, -0.64]]];
const LEGS: Record<Pose, Leg[]> = {
  stand: STILL, graze: STILL,
  run: [[[0.95, 0.52], [0.62, 0.84], [0.3, 1.12]], [[0.95, 0.52], [0.6, 0.72], [0.22, 0.98]], [[1.0, -0.66], [0.66, -1.0], [0.34, -1.32]], [[1.0, -0.66], [0.6, -0.92], [0.24, -1.2]]],
  leap: [[[0.95, 0.52], [0.58, 0.42], [0.36, 0.1]], [[0.95, 0.52], [0.56, 0.5], [0.26, 0.22]], [[1.0, -0.66], [0.64, -0.42], [0.28, -0.22]], [[1.0, -0.66], [0.6, -0.52], [0.2, -0.36]]],
};

/** How far a point is from the skin, when it is negative inside. The cow looks along +z and is 1.5 metres high. */
function skin(pose: Pose, legs: boolean): (p: V) => number {
  const down = pose === 'graze';
  const run = pose === 'run' || pose === 'leap';
  const poll: V = down ? [0, 0.52, 1.34] : run ? [0, 1.5, 1.36] : [0, 1.52, 1.2];
  const nose: V = down ? [0, 0.13, 1.56] : run ? [0, 1.3, 1.78] : [0, 1.27, 1.6];
  return ([x, y, z]) => {
    const p: V = [Math.abs(x), y, z];
    let d = ball(p, [0, 1.06, -0.08], [0.37, 0.4, 0.86]);
    d = melt(d, ball(p, [0, 0.92, 0.0], [0.39, 0.37, 0.62]), 0.12);
    // The hips and the shoulders stick out, and the back is straight.
    d = melt(d, ball(p, [0.13, 1.17, -0.68], [0.2, 0.25, 0.27]), 0.14);
    d = melt(d, ball(p, [0.14, 1.06, 0.56], [0.19, 0.34, 0.26]), 0.14);
    d = melt(d, rod(p, [0, 1.36, -0.72], [0, 1.37, 0.5], 0.075, 0.09), 0.16);
    d = melt(d, rod(p, [0, 1.16, 0.62], poll, 0.235, 0.125), 0.16);
    d = melt(d, rod(p, [0, 0.9, 0.66], [0, (poll[1] + 0.9) / 2 - 0.08, 1.0], 0.1, 0.07), 0.14);
    d = melt(d, rod(p, poll, nose, 0.135, 0.085), 0.05);
    d = melt(d, ball(p, nose, [0.1, 0.085, 0.09]), 0.04);
    d = melt(d, rod(p, [0.1, poll[1] + 0.05, poll[2] - 0.02], [0.29, poll[1] + 0.03, poll[2] - 0.05], 0.045, 0.035), 0.03);
    d = melt(d, ball(p, [0, 0.62, -0.42], [0.17, 0.13, 0.19]), 0.06);
    if (legs) {
      for (const [i, [hip, knee, foot]] of LEGS[pose].entries()) {
        if ((i % 2 ? -1 : 1) * x < -0.05) continue;
        const [front, side] = [i < 2, i < 2 ? 0.17 : 0.19];
        d = melt(d, rod(p, [side, ...hip], [side, ...knee], front ? 0.12 : 0.16, 0.062), 0.08);
        d = melt(d, rod(p, [side, ...knee], [side, ...foot], 0.058, 0.045), 0.03);
        d = melt(d, rod(p, [side, foot[0] + 0.04, foot[1]], [side, foot[0] - 0.03, foot[1] + 0.03], 0.055, 0.07), 0.02);
      }
    }
    // The tail, which stands out behind it when it runs.
    const tip: V = run ? [0, 1.25, -1.5] : [0, 0.58, -1.0];
    d = melt(d, rod(p, [0, 1.33, -0.88], tip, 0.035, 0.022), 0.03);
    return melt(d, ball(p, tip, [0.05, 0.13, 0.05]), 0.03);
  };
}

/** The colour at a place on the hide. */
function hide(coat: number, [x, y, z]: V, nose: V, out: THREE.Color): void {
  const [white, dark, red] = ['#e9e4da', '#1d1a19', '#7a3a1c'];
  const spot = noise(x * 1.5 + coat * 7 + 3.1, z * 1.7 + 11) + 0.55 * noise(z * 2.3 + 5, y * 2.6 + coat * 3);
  out.set(coat === 2 ? dark : coat === 3 ? red : dark);
  if (coat < 2) {
    out.set(coat ? red : dark).lerp(new THREE.Color(white), smoothstep(0.02, 0.07, spot));
    // White feet and a white blaze on the face.
    if (y < 0.5 && z < 1) out.lerp(new THREE.Color(white), 0.95);
    if (z > nose[2] - 0.5 && Math.abs(x) < 0.05) out.set(white);
  }
  if (Math.hypot(x, y - 0.6, z + 0.42) < 0.19 && y < 0.64) out.set('#d79a8c');
  const near = Math.hypot(x, y - nose[1], z - nose[2] - 0.04);
  if (near < 0.11) out.lerp(new THREE.Color(coat === 2 ? '#3a3130' : '#c48d80'), 0.9);
  if (y < 0.1 && z < 1) out.set('#2b2521');
  out.multiplyScalar(0.92 + 0.12 * noise(x * 19, z * 19 + y * 23));
}

/** Lays a net over the skin. Every square of the grid that the skin goes through gets one corner, so the shape is smooth. */
function net(f: (p: V) => number, lo: V, hi: V, step: number): { pos: number[]; idx: number[] } {
  const n = lo.map((v, i) => Math.ceil((hi[i] - v) / step) + 1);
  const at = (i: number, j: number, k: number): number => (i * n[1] + j) * n[2] + k;
  const d = new Float32Array(n[0] * n[1] * n[2]);
  for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) d[at(i, j, k)] = f([lo[0] + i * step, lo[1] + j * step, lo[2] + k * step]);
  const own = new Int32Array(d.length).fill(-1);
  const [pos, idx]: number[][] = [[], []];
  const EDGES = [0, 1, 2].flatMap((axis) => [0, 1].flatMap((a) => [0, 1].map((b) => { const from: V = [0, 0, 0]; from[(axis + 1) % 3] = a; from[(axis + 2) % 3] = b; return [axis, from] as const; })));
  for (let i = 0; i < n[0] - 1; i++) for (let j = 0; j < n[1] - 1; j++) for (let k = 0; k < n[2] - 1; k++) {
    let [x, y, z, c] = [0, 0, 0, 0];
    for (const [axis, [a, b, e]] of EDGES) {
      const u = d[at(i + a, j + b, k + e)];
      const v = d[at(i + a + Number(axis === 0), j + b + Number(axis === 1), k + e + Number(axis === 2))];
      if (u < 0 === v < 0) continue;
      const t = u / (u - v);
      x += a + (axis === 0 ? t : 0); y += b + (axis === 1 ? t : 0); z += e + (axis === 2 ? t : 0);
      c++;
    }
    if (!c) continue;
    own[at(i, j, k)] = pos.length / 3;
    pos.push(lo[0] + (i + x / c) * step, lo[1] + (j + y / c) * step, lo[2] + (k + z / c) * step);
  }
  const quad = (a: number, b: number, c: number, e: number, turn: boolean): void => void (turn ? idx.push(a, c, b, b, c, e) : idx.push(a, b, c, b, e, c));
  for (let i = 1; i < n[0] - 1; i++) for (let j = 1; j < n[1] - 1; j++) for (let k = 1; k < n[2] - 1; k++) {
    const inside = d[at(i, j, k)] < 0;
    if (inside !== d[at(i + 1, j, k)] < 0) quad(own[at(i, j - 1, k - 1)], own[at(i, j, k - 1)], own[at(i, j - 1, k)], own[at(i, j, k)], !inside);
    if (inside !== d[at(i, j + 1, k)] < 0) quad(own[at(i - 1, j, k - 1)], own[at(i - 1, j, k)], own[at(i, j, k - 1)], own[at(i, j, k)], !inside);
    if (inside !== d[at(i, j, k + 1)] < 0) quad(own[at(i - 1, j - 1, k)], own[at(i, j - 1, k)], own[at(i - 1, j, k)], own[at(i, j, k)], !inside);
  }
  return { pos, idx };
}

/** The shape and the colours of a cow. */
export function cowGeometry(pose: Pose, coat: number, phone: boolean): THREE.BufferGeometry {
  const f = skin(pose, true);
  const { pos, idx } = net(f, [-0.5, -0.08, -1.7], [0.5, 1.75, 1.95], phone ? 0.075 : 0.042);
  const nose: V = pose === 'graze' ? [0, 0.13, 1.56] : pose === 'stand' ? [0, 1.27, 1.6] : [0, 1.3, 1.78];
  const poll: V = pose === 'graze' ? [0, 0.52, 1.34] : pose === 'stand' ? [0, 1.52, 1.2] : [0, 1.5, 1.36];
  const [nor, col]: number[][] = [[], []];
  const c = new THREE.Color();
  for (let i = 0; i < pos.length; i += 3) {
    const p: V = [pos[i], pos[i + 1], pos[i + 2]];
    const e = 0.02;
    const g = new THREE.Vector3(f([p[0] + e, p[1], p[2]]) - f([p[0] - e, p[1], p[2]]), f([p[0], p[1] + e, p[2]]) - f([p[0], p[1] - e, p[2]]), f([p[0], p[1], p[2] + e]) - f([p[0], p[1], p[2] - e])).normalize();
    nor.push(g.x, g.y, g.z);
    hide(coat, p, nose, c);
    // It is darker below the belly and between the legs.
    c.multiplyScalar(0.72 + 0.28 * smoothstep(-0.9, 0.3, g.y)).toArray(col, i);
  }
  // The eyes.
  for (const s of [-1, 1]) {
    const eye = new THREE.SphereGeometry(0.032, 8, 6).translate(s * 0.112, poll[1] * 0.62 + nose[1] * 0.38 + 0.035, poll[2] * 0.62 + nose[2] * 0.38);
    const from = pos.length / 3;
    pos.push(...eye.attributes.position.array);
    nor.push(...eye.attributes.normal.array);
    for (let i = 0; i < eye.attributes.position.count; i++) col.push(0.008, 0.006, 0.006);
    idx.push(...Array.from(eye.index!.array, (v) => v + from));
  }
  const geo = new THREE.BufferGeometry();
  for (const [name, list] of [['position', pos], ['normal', nor], ['color', col]] as const) geo.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
  geo.setIndex(idx);
  return geo;
}

/** What is left of one: a head, legs, ribs, and lumps of meat with some hide on them. */
export function chunkGeometry(what: number, coat: number): THREE.BufferGeometry {
  const parts: [THREE.BufferGeometry, string][] = [];
  const [fur, meat, bone] = [['#e9e4da', '#7a3a1c', '#1d1a19', '#7a3a1c'][coat], '#8e1512', '#e6dcc4'];
  const g = (geo: THREE.BufferGeometry, colour: string): void => void parts.push([geo, colour]);
  if (what === 0) {
    g(new THREE.CapsuleGeometry(0.13, 0.34, 4, 10).rotateX(Math.PI / 2), fur);
    g(new THREE.SphereGeometry(0.1, 10, 8).translate(0, -0.01, 0.3), '#c48d80');
    g(new THREE.SphereGeometry(0.125, 10, 8).scale(1, 1, 0.5).translate(0, 0, -0.27), meat);
    for (const s of [-1, 1]) g(new THREE.SphereGeometry(0.06, 8, 6).scale(1.7, 0.5, 1).translate(s * 0.19, 0.07, -0.16), fur);
  } else if (what === 1) {
    g(new THREE.CylinderGeometry(0.09, 0.05, 0.62, 9), fur);
    g(new THREE.CylinderGeometry(0.06, 0.07, 0.09, 9).translate(0, -0.34, 0), '#2b2521');
    g(new THREE.SphereGeometry(0.1, 9, 7).translate(0, 0.31, 0), meat);
    g(new THREE.CylinderGeometry(0.028, 0.028, 0.2, 7).translate(0, 0.44, 0), bone);
  } else if (what === 2) {
    for (let i = 0; i < 5; i++) g(new THREE.TorusGeometry(0.24, 0.022, 6, 12, Math.PI * 1.2).rotateY(Math.PI / 2).translate((i - 2) * 0.1, 0, 0), bone);
    g(new THREE.CapsuleGeometry(0.07, 0.42, 4, 8).rotateZ(Math.PI / 2).translate(0, 0.16, 0), meat);
  } else {
    const lump = new THREE.IcosahedronGeometry(0.2, 2);
    const p = lump.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 1 + 0.5 * noise(p.getX(i) * 7 + what, p.getY(i) * 7 + p.getZ(i) * 5); p.setXYZ(i, p.getX(i) * k * 1.3, p.getY(i) * k * 0.75, p.getZ(i) * k); }
    lump.computeVertexNormals();
    g(lump, meat);
    g(new THREE.SphereGeometry(0.19, 10, 6, 0, 6.3, 0, 1.1).scale(1.4, 0.75, 1.1).translate(0, 0.035, 0), fur);
  }
  const [pos, nor, col]: number[][] = [[], [], []];
  for (const [geo, colour] of parts) {
    const flat = geo.index ? geo.toNonIndexed() : geo;
    pos.push(...flat.attributes.position.array);
    nor.push(...flat.attributes.normal.array);
    const c = new THREE.Color(colour);
    for (let i = 0; i < flat.attributes.position.count; i++) col.push(c.r, c.g, c.b);
  }
  const geo = new THREE.BufferGeometry();
  for (const [name, list] of [['position', pos], ['normal', nor], ['color', col]] as const) geo.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
  return weld(geo);
}
