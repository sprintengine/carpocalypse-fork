import * as THREE from 'three';
import { BIKE_POSE, PARTS, PART_SIZE, SEAT_POSE, type Part } from '../sim/ragdoll';
import { SPECS, type VehicleKind } from '../sim/vehicle';
import { soil, type Dirt } from './body';
import { Kit, mat } from './kit';

const DARK = '#25262a';
const RUBBER = '#2b2a2b';
const STEEL = '#8b9096';
const GOLD = '#d99a2b';

/** The paint and clothes of each racer. The first few are the colours in the concept art. */
export const LIVERIES: { paint: string; trim: string; shirt: string }[] = [
  { paint: '#ff7a12', trim: '#ffffff', shirt: '#d8262c' }, { paint: '#ffc414', trim: '#26282c', shirt: '#d8262c' },
  { paint: '#12a5a8', trim: '#ff7a12', shirt: '#ffc414' }, { paint: '#e0262b', trim: '#ffffff', shirt: '#2f6fe0' },
  { paint: '#2f74ea', trim: '#ffffff', shirt: '#ff7a12' }, { paint: '#7ac22a', trim: '#26282c', shirt: '#7a3fd0' },
  { paint: '#f04f9a', trim: '#ffffff', shirt: '#12a5a8' }, { paint: '#8445d8', trim: '#ffc414', shirt: '#7ac22a' },
  { paint: '#f4f1e8', trim: '#e0262b', shirt: '#e0262b' }, { paint: '#33c4ea', trim: '#26282c', shirt: '#ffc414' },
  // These come out only when more than ten people race.
  { paint: '#2b2d33', trim: '#ffc414', shirt: '#ffc414' }, { paint: '#8a1538', trim: '#f4f1e8', shirt: '#33c4ea' },
  { paint: '#1d3b8f', trim: '#ffc414', shirt: '#f04f9a' }, { paint: '#0f6b3a', trim: '#ffffff', shirt: '#ff7a12' },
  { paint: '#8b5a2b', trim: '#f4f1e8', shirt: '#7ac22a' }, { paint: '#c9b6f2', trim: '#8445d8', shirt: '#2f74ea' },
  { paint: '#ffb08a', trim: '#8a1538', shirt: '#12a5a8' }, { paint: '#8f98a3', trim: '#e0262b', shirt: '#e0262b' },
  { paint: '#a8f0c8', trim: '#0f6b3a', shirt: '#8445d8' }, { paint: '#6b7a1e', trim: '#ffc414', shirt: '#ff7a12' },
];
export const livery = (i: number): (typeof LIVERIES)[number] => LIVERIES[i % LIVERIES.length];

const cache = new Map<string, THREE.Group>();
/** Twenty racers share a few designs, so each one is built once and then cloned. */
function cached(key: string, build: () => THREE.Group): THREE.Group {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = build()));
  return g.clone();
}

const RIM = '#a8906a';

/** A fat tyre with deep, chunky tread that wraps over its shoulders, on a rim with bolts. */
function addWheel(k: Kit, kind: VehicleKind, at = new THREE.Matrix4()): Kit {
  const R = SPECS[kind].wheelR;
  const moto = kind === 'bike';
  const W = { jeep: 0.44, bike: 0.17, buggy: 0.48, truck: 0.66 }[kind];
  const h = W / 2;
  const put = (g: THREE.BufferGeometry, c: string, f: 'paint' | 'matte', m: THREE.Matrix4): void => void k.add(g, c, f, at.clone().multiply(m));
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
        put(new THREE.BoxGeometry(w, tall, long), '#39373a', 'matte', turn.clone().multiply(mat([side * x * h, r * R, 0], [0, side * skew, -side * tilt])));
      block(h * 0.62, R * 0.12, R * (moto ? 0.16 : 0.25), 0.36, 0.945, 0.04, 0.3);
      // The shoulder blocks lean outwards, which gives the tyre its rounded, knobbly outline.
      block(h * 0.46, R * 0.13, R * (moto ? 0.15 : 0.27), 0.84, 0.89, 0.62, 0);
    }
  }
  if (moto) {
    put(new THREE.TorusGeometry(R * 0.73, 0.03, 6, 26), GOLD, 'paint', mat([0, 0, 0], [0, Math.PI / 2, 0]));
    for (let i = 0; i < 8; i++) for (const x of [-0.03, 0.03]) put(new THREE.BoxGeometry(0.014, R * 1.42, 0.014), '#d5d8dc', 'paint', mat([x, 0, 0], [((i + (x > 0 ? 0.5 : 0)) / 8) * Math.PI, 0, 0]));
    put(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10), STEEL, 'paint', mat([0, 0, 0], across));
    put(new THREE.CylinderGeometry(0.15, 0.15, 0.015, 20), '#b9bdc2', 'paint', mat([0.075, 0, 0], across));
    return k;
  }
  put(new THREE.CylinderGeometry(R * 0.56, R * 0.56, W * 0.5, 22), '#37373a', 'matte', mat([0, 0, 0], across));
  for (const side of [-1, 1]) {
    put(new THREE.TorusGeometry(R * 0.55, R * 0.055, 7, 24), RIM, 'paint', mat([side * h * 0.8, 0, 0], [0, Math.PI / 2, 0]));
    // A dished face with holes between the spokes.
    put(new THREE.CylinderGeometry(R * 0.27, R * 0.36, 0.05, 16), RIM, 'paint', mat([side * h * 0.62, 0, 0], [0, 0, -side * Math.PI / 2]));
    for (let i = 0; i < 8; i++) {
      const turn = mat([side * h * 0.66, 0, 0], [(i / 8) * Math.PI * 2, 0, 0]);
      put(new THREE.BoxGeometry(0.06, R * 0.3, R * 0.15), RIM, 'paint', turn.clone().multiply(mat([0, R * 0.42, 0], [0, 0, side * -0.18])));
      if (i % 2) put(new THREE.CylinderGeometry(R * 0.035, R * 0.035, 0.05, 6), '#4a4a4e', 'paint', turn.clone().multiply(mat([side * 0.02, R * 0.23, 0], across)));
    }
    put(new THREE.CylinderGeometry(R * 0.12, R * 0.15, 0.1, 12), DARK, 'paint', mat([side * h * 0.72, 0, 0], [0, 0, -side * Math.PI / 2]));
  }
  return k;
}

const wheelModel = (kind: VehicleKind): THREE.Group => cached(`wheel-${kind}`, () => addWheel(new Kit(), kind).build());

/** A wheel arch that follows the round of the tyre. */
function arch(k: Kit, x: number, z: number, y: number, r: number, wide: number, squash = 0.82): void {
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
    k.add(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 6), '#7b7d82', 'paint', mat([x + Math.sign(x) * (wide / 2 + 0.005), y + Math.sin(a) * (r - 0.045) * squash, z + Math.cos(a) * (r - 0.045)], [0, 0, Math.PI / 2]));
  }
}

/** A tail light behind a wire guard. */
function tail(k: Kit, x: number, y: number, z: number, w: number, h: number): void {
  k.box([w + 0.07, h + 0.07, 0.09], [x, y, z], DARK, 'matte', [0, 0, 0], 0.03);
  k.box([w, h, 0.05], [x, y, z - 0.045], '#ff3a1c', 'glow', [0, 0, 0], 0.03);
  k.box([w * 0.75, h * 0.24, 0.02], [x, y - h * 0.3, z - 0.068], '#ffb02e', 'glow', [0, 0, 0], 0.01);
  for (const t of [-0.25, 0.25]) k.box([0.014, h + 0.05, 0.016], [x + t * w, y, z - 0.09], DARK);
  for (const t of [-0.28, 0.12]) k.box([w + 0.05, 0.014, 0.016], [x, y + t * h, z - 0.09], DARK);
}

function drawPart(k: Kit, part: Part, m: THREE.Matrix4, look: (typeof LIVERIES)[number]): void {
  const s = PART_SIZE[part];
  const put = (g: THREE.BufferGeometry, c: string, at: [number, number, number], f: 'paint' | 'matte' = 'matte', rot: [number, number, number] = [0, 0, 0]): void => {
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
    put(new THREE.SphereGeometry(0.16, 16, 10).scale(1.08, 0.62, 0.7), '#1c2b3c', [0, 0.05, 0.14], 'paint');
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
function partMatrix(pose: typeof BIKE_POSE, part: Part): THREE.Matrix4 {
  const { p, q } = pose[part];
  return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(q.x, q.y, q.z, q.w), new THREE.Vector3(1, 1, 1));
}

function seatedDriver(k: Kit, at: [number, number, number], look: (typeof LIVERIES)[number], scale = 1.12): void {
  const base = mat(at).scale(new THREE.Vector3(scale, scale, scale));
  for (const part of PARTS) drawPart(k, part, base.clone().multiply(partMatrix(SEAT_POSE, part)), look);
}

function seats(k: Kit, y: number, z: number, dx: number): void {
  for (const x of [-dx, dx]) {
    k.box([0.5, 0.14, 0.5], [x, y, z], '#3b3a3f', 'matte', [0, 0, 0], 0.06);
    k.box([0.5, 0.72, 0.16], [x, y + 0.36, z - 0.27], '#3b3a3f', 'matte', [-0.14, 0, 0], 0.07);
    k.box([0.3, 0.2, 0.15], [x, y + 0.8, z - 0.33], '#3b3a3f', 'matte', [-0.14, 0, 0], 0.07);
    for (const d of [-0.1, 0.1]) k.box([0.055, 0.6, 0.02], [x + d, y + 0.4, z - 0.175], '#d8262c', 'matte', [-0.14, 0, 0], 0.008);
  }
}

function lamp(k: Kit, r: number, at: [number, number, number], colour = '#fff3c4'): void {
  k.cyl(r * 1.22, 0.1, [at[0], at[1], at[2] - 0.03], DARK, 'matte', [Math.PI / 2, 0, 0], 16);
  k.cyl(r, 0.04, [at[0], at[1], at[2] + 0.03], colour, 'glow', [Math.PI / 2, 0, 0], 16);
  k.add(new THREE.TorusGeometry(r * 1.12, r * 0.14, 6, 18), '#5d5f65', 'paint', mat([at[0], at[1], at[2] + 0.04]));
  k.box([0.014, r * 2.1, 0.014], [at[0], at[1], at[2] + 0.075], DARK);
  k.box([r * 2.1, 0.014, 0.014], [at[0], at[1], at[2] + 0.075], DARK);
}

function underside(k: Kit, kind: VehicleKind): void {
  const s = SPECS[kind];
  for (const z of [s.front, s.rear]) {
    k.cyl(0.075, s.wheelX * 2 - 0.3, [0, s.wheelY + 0.05, z], '#55504c', 'matte', [0, 0, Math.PI / 2], 10);
    k.ball(0.18, [0, s.wheelY + 0.05, z], '#55504c');
    for (const x of [-1, 1]) {
      const px = x * (s.wheelX - 0.36);
      k.cyl(0.035, 0.6, [px, s.wheelY + 0.34, z], '#d8dadd', 'paint', [0, 0, x * 0.18], 8);
      for (let i = 0; i < 5; i++) {
        k.add(new THREE.TorusGeometry(0.085, 0.024, 6, 12), '#e02c26', 'paint', mat([px - x * 0.018 * i, s.wheelY + 0.18 + i * 0.085, z], [Math.PI / 2, 0, 0]));
      }
    }
  }
  k.box([0.5, 0.16, s.front - s.rear - 0.4], [0, s.wheelY + 0.16, (s.front + s.rear) / 2], '#3c3a3a');
}

function jeep(look: (typeof LIVERIES)[number]): Kit {
  const k = new Kit();
  underside(k, 'jeep');
  // Tub: high sides at the back, a door dip, then the scuttle.
  for (const x of [-1, 1]) {
    k.profile([[-1.75, 0.02], [0.72, 0.02], [0.72, 0.72], [0.45, 0.72], [0.32, 0.46], [-0.42, 0.46], [-0.6, 0.74], [-1.75, 0.74]], 0.14, look.paint, 'paint', x * 0.76);
    k.box([0.03, 0.05, 0.16], [x * 0.85, 0.36, -0.28], DARK);
    // Lightning stripe on the door.
    k.box([0.02, 0.09, 0.66], [x * 0.84, 0.24, 0.02], look.trim, 'paint', [0.5, 0, 0], 0.01);
    k.box([0.02, 0.09, 0.5], [x * 0.84, 0.2, 0.34], look.trim, 'paint', [0.5, 0, 0], 0.01);
    for (const z of [1.3, -1.3]) arch(k, x * 1.0, z, -0.16, 0.76, 0.42);
    // Door hinges, a bonnet catch, corner plates and a step.
    for (const y of [0.18, 0.4]) k.box([0.03, 0.05, 0.13], [x * 0.85, y, 0.56], '#6c6e73', 'paint');
    k.box([0.05, 0.12, 0.05], [x * 0.68, 0.6, 1.42], DARK);
    k.box([0.03, 0.22, 0.3], [x * 0.85, 0.2, -1.56], '#6c6e73', 'paint', [0, 0, 0], 0.01);
    for (const y of [0.13, 0.27]) k.ball(0.018, [x * 0.87, y, -1.48], '#b6b9be', 'paint');
    k.tube([[x * 0.9, -0.12, 0.62], [x * 1.04, -0.2, 0.5], [x * 1.04, -0.2, -0.5], [x * 0.9, -0.12, -0.62]], 0.045, DARK, 'paint', 0.08);
    k.box([0.1, 0.09, 1.3], [x * 0.95, -0.02, 0], DARK);
  }
  k.box([1.5, 0.1, 2.5], [0, 0.04, -0.5], '#4b4540');
  k.box([1.6, 0.72, 0.12], [0, 0.38, -1.72], look.paint, 'paint');
  k.box([1.34, 0.42, 1.12], [0, 0.42, 1.2], look.paint, 'paint', [0.03, 0, 0], 0.1);
  k.box([1.5, 0.56, 0.2], [0, 0.42, 0.68], look.paint, 'paint');
  k.box([0.5, 0.06, 0.6], [0, 0.65, 1.2], DARK, 'matte', [0.03, 0, 0]);
  k.box([1.36, 0.46, 0.1], [0, 0.4, 1.78], look.paint, 'paint');
  for (let i = -3; i <= 3; i++) k.box([0.06, 0.3, 0.05], [i * 0.11, 0.42, 1.83], DARK);
  for (const x of [-0.53, 0.53]) lamp(k, 0.13, [x, 0.44, 1.84]);
  k.box([1.4, 0.1, 0.3], [0, 0.72, 0.5], DARK);
  // Windscreen frame and roll cage.
  k.tube([[-0.72, 0.7, 0.62], [-0.68, 1.3, 0.38], [0.68, 1.3, 0.38], [0.72, 0.7, 0.62]], 0.045, DARK, 'paint');
  for (const x of [-0.7, 0.7]) {
    k.tube([[x, 0.6, -1.6], [x, 1.42, -1.1], [x, 1.46, -0.45], [x, 1.32, 0.38]], 0.068, DARK, 'paint', 0.2);
    k.tube([[x, 0.4, -0.5], [x, 1.45, -0.5]], 0.068, DARK, 'paint');
    k.tube([[x, 0.62, -1.5], [x, 1.4, -0.58]], 0.045, DARK, 'paint');
    for (const [y, z] of [[1.45, -0.5], [1.4, -1.1]]) k.ball(0.092, [x, y, z], '#46474c', 'paint');
    k.box([0.22, 0.16, 0.06], [x * 1.38, 0.88, 0.6], DARK);
  }
  for (const z of [-0.5, -1.1]) k.tube([[-0.7, 1.44, z], [0.7, 1.44, z]], 0.055, DARK, 'paint');
  seats(k, 0.22, -0.18, 0.36);
  k.add(new THREE.TorusGeometry(0.17, 0.025, 6, 18), DARK, 'matte', mat([0.36, 0.72, 0.3], [-0.5, 0, 0]));
  seatedDriver(k, [0.36, 0.36, -0.22], look);
  // Bumpers, tail lights and tow loops.
  for (const [z, d] of [[1.98, 1], [-1.88, -1]]) {
    k.box([1.72, 0.22, 0.24], [0, 0.02, z], '#3a3836', 'matte', [0, 0, 0], 0.07);
    for (const x of [-0.5, 0.5]) k.add(new THREE.TorusGeometry(0.08, 0.025, 6, 12), '#c8ccd0', 'paint', mat([x, -0.04, z + d * 0.14], [0, Math.PI / 2, 0]));
  }
  // Spare wheel on the tailgate, with the bracket that holds it.
  k.box([0.5, 0.12, 0.16], [-0.1, 0.62, -1.84], '#4c4d52');
  addWheel(k, 'jeep', mat([-0.1, 0.62, -2.03], [0, Math.PI / 2, 0]).scale(new THREE.Vector3(0.68, 0.86, 0.86)));
  for (const x of [-0.71, 0.71]) tail(k, x, 0.5, -1.8, 0.17, 0.24);
  k.tube([[0.72, 0.7, 0.3], [0.82, 1.55, 0.22]], 0.012, DARK);
  // Snorkel beside the windscreen, and a winch in the front bumper.
  k.tube([[-0.74, 0.55, 1.0], [-0.86, 0.66, 0.86], [-0.8, 1.3, 0.46]], 0.045, DARK, 'matte', 0.1);
  k.box([0.14, 0.13, 0.12], [-0.8, 1.36, 0.48], DARK);
  k.cyl(0.07, 0.42, [0, 0.03, 2.1], '#8d8f94', 'paint', [0, 0, Math.PI / 2], 10);
  return k;
}

function buggy(look: (typeof LIVERIES)[number]): Kit {
  const k = new Kit();
  const pipe = '#54555b';
  k.box([1.0, 0.09, 2.5], [0, -0.08, 0], '#403d3b');
  k.profile([[1.95, 0.02], [2.0, 0.14], [1.0, 0.5], [0.62, 0.54], [0.62, 0.02]], 0.92, look.paint, 'paint', 0, 0.06);
  k.box([0.34, 0.03, 0.95], [0, 0.42, 1.25], look.trim, 'paint', [0.35, 0, 0], 0.01);
  k.box([0.66, 0.17, 0.06], [0, 0.09, 1.99], DARK);
  for (let i = -3; i <= 3; i++) k.box([0.014, 0.15, 0.02], [i * 0.085, 0.09, 2.03], '#77797e', 'paint');
  k.tube([[-0.42, -0.02, 1.95], [-0.36, -0.06, 2.16], [0.36, -0.06, 2.16], [0.42, -0.02, 1.95]], 0.04, pipe, 'paint');
  // Tail wing on two posts.
  k.profile([[-1.98, 1.02], [-1.42, 0.9], [-1.42, 0.93], [-1.96, 1.08]], 1.3, look.paint, 'paint', 0, 0.012);
  for (const x of [-1, 1]) {
    k.profile([[-0.75, 0.0], [0.6, 0.0], [0.6, 0.3], [0.1, 0.34], [-0.75, 0.56]], 0.07, look.paint, 'paint', x * 0.72, 0.03);
    k.profile([[-1.75, 0.34], [-0.85, 0.26], [-0.8, 0.62], [-1.55, 0.62]], 0.07, look.paint, 'paint', x * 0.6, 0.03);
    // Cage: a long hoop from the nose over the driver to the tail.
    k.tube([[x * 0.44, 0.24, 1.7], [x * 0.68, 0.5, 0.72], [x * 0.6, 1.24, 0.08], [x * 0.6, 1.3, -0.62], [x * 0.5, 0.62, -1.7]], 0.045, pipe, 'paint', 0.14);
    k.tube([[x * 0.7, 0.0, -0.66], [x * 0.6, 1.3, -0.62]], 0.045, pipe, 'paint');
    k.tube([[x * 0.72, 0.06, 0.66], [x * 0.6, 1.26, -0.5]], 0.035, pipe, 'paint');
    k.tube([[x * 0.72, 0.0, -0.62], [x * 0.55, 0.6, -1.65]], 0.035, pipe, 'paint');
    lamp(k, 0.12, [x * 0.5, 0.36, 1.78]);
    tail(k, x * 0.46, 0.5, -1.76, 0.15, 0.13);
    k.box([0.03, 0.26, 0.6], [x * 0.66, 1.0, -1.7], look.trim, 'paint', [0, 0, 0], 0.012);
    k.tube([[x * 0.5, 0.6, -1.62], [x * 0.5, 0.98, -1.68]], 0.03, pipe, 'paint');
    k.tube([[x * 0.6, 1.28, -0.6], [x * 0.66, 0.14, 0.6]], 0.03, pipe, 'paint');
    k.box([0.02, 0.2, 0.26], [x * 0.77, 0.2, 0.14], look.trim, 'paint', [0, 0, 0], 0.008);
    for (const [y, z] of [[0.5, 0.72], [1.24, 0.08], [1.3, -0.62]]) k.ball(0.07, [x * (y > 1 ? 0.6 : 0.68), y, z], '#6a6c72', 'paint');
    // Long suspension arms.
    for (const z of [1.55, -1.35]) {
      k.tube([[x * 0.4, 0.04, z - 0.28], [x * 0.98, -0.28, z]], 0.035, '#6a625c');
      k.tube([[x * 0.4, 0.04, z + 0.28], [x * 0.98, -0.28, z]], 0.035, '#6a625c');
      const m = mat([x * 0.72, 0.14, z], [0, 0, x * 0.55]);
      k.add(new THREE.CylinderGeometry(0.04, 0.04, 0.75, 8), '#d8dadd', 'paint', m);
      for (let i = 0; i < 6; i++) k.add(new THREE.TorusGeometry(0.088, 0.025, 6, 12), '#e02c26', 'paint', m.clone().multiply(mat([0, -0.2 + i * 0.085, 0], [Math.PI / 2, 0, 0])));
    }
  }
  k.tube([[-0.6, 1.28, -0.62], [0.6, 1.28, -0.62]], 0.045, pipe, 'paint');
  k.tube([[-0.6, 1.24, 0.06], [0.6, 1.24, 0.06]], 0.045, pipe, 'paint');
  k.box([1.16, 0.04, 0.68], [0, 1.31, -0.28], look.paint, 'paint');
  // Engine on show at the back.
  for (let i = 0; i < 5; i++) k.box([0.68, 0.025, 0.6], [0, 0.12 + i * 0.075, -1.28], '#7b7e84', 'paint', [0, 0, 0], 0.008);
  k.cyl(0.17, 0.08, [0, 0.24, -1.68], '#8d8f94', 'paint', [Math.PI / 2, 0, 0], 16);
  k.cyl(0.08, 0.1, [0.24, 0.12, -1.68], '#8d8f94', 'paint', [Math.PI / 2, 0, 0], 12);
  k.box([0.6, 0.44, 0.7], [0, 0.26, -1.28], '#4a4b50');
  for (const x of [-0.2, 0.2]) {
    k.cyl(0.1, 0.24, [x, 0.6, -1.25], '#c9302c', 'paint');
    k.cyl(0.06, 0.7, [x, 0.42, -1.75], '#c4c8cd', 'paint', [Math.PI / 2 + 0.35, 0, 0], 12, 0.09);
  }
  seats(k, 0.08, -0.2, 0.32);
  seatedDriver(k, [0.32, 0.22, -0.24], look);
  k.add(new THREE.TorusGeometry(0.16, 0.025, 6, 18), DARK, 'matte', mat([0.32, 0.56, 0.28], [-0.5, 0, 0]));
  return k;
}

function truck(look: (typeof LIVERIES)[number]): Kit {
  const k = new Kit();
  underside(k, 'truck');
  k.box([1.3, 0.24, 4.4], [0, 0.0, 0], '#3a3836');
  // Bonnet, cab and bed.
  k.profile([[0.62, 0.12], [2.38, 0.12], [2.42, 0.82], [2.2, 0.96], [0.62, 1.08]], 1.86, look.paint, 'paint', 0, 0.09);
  k.box([0.8, 0.12, 0.85], [0, 1.06, 1.45], '#33343a', 'matte', [0.08, 0, 0]);
  k.profile([[-0.72, 0.12], [0.72, 0.12], [0.72, 1.06], [-0.72, 1.06]], 1.92, look.paint, 'paint', 0, 0.07);
  k.profile([[-0.66, 1.02], [0.72, 1.02], [0.24, 1.74], [-0.56, 1.74]], 1.62, '#1d2d3d', 'paint', 0, 0.06);
  k.box([1.6, 0.1, 0.92], [0, 1.77, -0.16], look.paint, 'paint', [0, 0, 0], 0.05);
  for (const x of [-1, 1]) {
    k.tube([[x * 0.8, 1.04, 0.76], [x * 0.77, 1.76, 0.27]], 0.055, look.paint, 'paint');
    k.box([0.09, 0.72, 0.13], [x * 0.79, 1.4, -0.22], look.paint, 'paint');
    k.box([0.09, 0.72, 0.13], [x * 0.79, 1.4, -0.6], look.paint, 'paint');
    k.box([0.12, 0.72, 1.7], [x * 0.9, 0.74, -1.58], look.paint, 'paint');
    k.box([0.03, 0.1, 1.0], [x * 0.975, 0.62, 0.12], look.trim, 'paint', [0.42, 0, 0], 0.01);
    k.box([0.03, 0.1, 0.8], [x * 0.975, 0.6, 0.62], look.trim, 'paint', [0.42, 0, 0], 0.01);
    k.box([0.03, 0.05, 0.2], [x * 0.98, 0.9, -0.42], DARK);
    k.box([0.26, 0.24, 0.08], [x * 1.12, 1.18, 0.66], DARK);
    for (const z of [1.62, -1.62]) arch(k, x * 1.12, z, -0.1, 1.04, 0.46, 0.86);
    // Step bars, bed rails, exhaust stacks, door handles and rivets.
    k.tube([[x * 0.92, 0.0, 0.56], [x * 1.14, -0.1, 0.44], [x * 1.14, -0.1, -0.44], [x * 0.92, 0.0, -0.56]], 0.055, DARK, 'paint', 0.1);
    k.tube([[x * 0.9, 1.1, -0.95], [x * 0.9, 1.2, -1.02], [x * 0.9, 1.2, -2.24], [x * 0.9, 1.1, -2.32]], 0.04, DARK, 'paint', 0.05);
    k.cyl(0.075, 1.3, [x * 0.92, 1.3, -0.78], '#c4c8cd', 'paint', [0, 0, 0], 12);
    k.cyl(0.095, 0.5, [x * 0.92, 1.2, -0.78], '#54555b', 'paint', [0, 0, 0], 12);
    for (const z of [-0.85, -1.35, -1.85, -2.3]) k.ball(0.022, [x * 0.97, 1.02, z], '#b6b9be', 'paint');
    k.box([0.4, 0.2, 0.06], [x * 0.68, 0.68, 2.42], DARK);
    k.box([0.32, 0.13, 0.05], [x * 0.68, 0.68, 2.46], '#fff0b8', 'glow');
    tail(k, x * 0.84, 0.72, -2.45, 0.15, 0.3);
  }
  k.box([1.86, 0.62, 0.1], [0, 0.72, -2.4], look.paint, 'paint');
  k.box([1.7, 0.08, 1.6], [0, 0.42, -1.56], '#3f3b38');
  k.box([0.92, 0.34, 0.06], [0, 0.66, 2.42], DARK);
  for (let i = 0; i < 4; i++) k.box([0.88, 0.035, 0.05], [0, 0.54 + i * 0.08, 2.46], '#a9acb1', 'paint', [0, 0, 0], 0.012);
  k.box([1.5, 0.05, 0.03], [0, 0.46, -2.46], look.trim, 'paint', [0, 0, 0], 0.01);
  // Load in the bed.
  k.box([0.62, 0.5, 0.75], [-0.42, 0.7, -1.3], '#e2312b', 'matte', [0, 0.1, 0]);
  k.box([0.62, 0.42, 0.7], [0.38, 0.66, -1.3], '#ffc62a', 'matte', [0, -0.08, 0]);
  k.box([1.3, 0.34, 0.55], [0, 0.62, -2.0], '#3c3e45', 'matte');
  // Roll bar with lamps, bull bar and bumpers.
  k.tube([[-0.82, 0.9, -0.86], [-0.78, 1.92, -0.8], [0.78, 1.92, -0.8], [0.82, 0.9, -0.86]], 0.06, DARK, 'paint', 0.16);
  for (const x of [-0.54, -0.18, 0.18, 0.54]) lamp(k, 0.12, [x, 1.94, 0.24]);
  k.box([2.1, 0.3, 0.34], [0, 0.1, 2.58], '#3a3836', 'matte', [0, 0, 0], 0.08);
  k.tube([[-0.58, 0.14, 2.72], [-0.5, 0.94, 2.66], [0.5, 0.94, 2.66], [0.58, 0.14, 2.72]], 0.055, DARK, 'paint');
  for (const x of [-0.3, 0.3]) lamp(k, 0.12, [x, 0.46, 2.74]);
  k.box([2.0, 0.24, 0.3], [0, 0.1, -2.56], '#3a3836', 'matte', [0, 0, 0], 0.08);
  return k;
}

function bike(look: (typeof LIVERIES)[number]): Kit {
  const k = new Kit();
  // Frame and engine.
  k.tube([[0, 0.62, 0.52], [0, 0.42, 0.2], [0, -0.12, 0.22], [0, -0.14, -0.24], [0, 0.44, -0.4]], 0.04, '#3b3c42', 'paint', 0.08);
  k.box([0.24, 0.3, 0.34], [0, 0.04, 0.0], '#6e7278', 'paint');
  k.cyl(0.1, 0.28, [0, 0.0, -0.06], '#a2a7ad', 'paint', [0, 0, Math.PI / 2]);
  k.box([0.17, 0.22, 0.22], [0, 0.24, 0.08], '#8b9096', 'paint', [0.25, 0, 0]);
  k.tube([[-0.1, 0.22, 0.2], [-0.16, -0.08, 0.26], [-0.16, 0.0, -0.2], [-0.16, 0.3, -0.42]], 0.032, '#b9bec4', 'paint', 0.07);
  k.cyl(0.075, 0.5, [-0.17, 0.42, -0.62], '#c4c8cd', 'paint', [-1.2, 0, 0], 12, 0.085);
  // Swing arm.
  for (const x of [-0.12, 0.12]) k.box([0.045, 0.08, 0.66], [x, -0.18, -0.46], '#c4c8cd', 'paint', [-0.28, 0, 0], 0.02);
  k.cyl(0.03, 0.4, [0, 0.16, -0.32], '#e02c26', 'paint', [0.5, 0, 0], 8);
  // Cooling fins, footrests, a chain and the rear mudguard's number plate.
  for (let i = 0; i < 4; i++) k.box([0.22, 0.016, 0.26], [0, 0.17 + i * 0.045, 0.09], '#c4c8cd', 'paint', [0.25, 0, 0], 0.005);
  k.box([0.02, 0.035, 0.7], [0.12, -0.1, -0.4], '#55565b', 'paint', [-0.28, 0, 0], 0.006);
  k.box([0.16, 0.15, 0.02], [0, 0.66, -1.1], look.trim, 'paint', [0.5, 0, 0], 0.01);
  k.box([0.09, 0.05, 0.03], [0, 0.72, -1.13], '#ff3a1c', 'glow', [0.3, 0, 0], 0.01);
  k.cyl(0.04, 0.05, [0, 0.72, 0.28], '#c4c8cd', 'paint', [0, 0, 0], 10);
  // Seat, tank and side panels.
  k.box([0.2, 0.1, 0.86], [0, 0.6, -0.3], DARK, 'matte', [0.07, 0, 0], 0.045);
  k.profile([[0.08, 0.44], [0.46, 0.42], [0.44, 0.68], [0.12, 0.64]], 0.26, look.paint, 'paint', 0, 0.05);
  for (const x of [-1, 1]) {
    k.profile([[0.62, 0.5], [0.3, 0.68], [0.06, 0.56], [0.24, 0.24], [0.42, 0.14]], 0.035, look.paint, 'paint', x * 0.17, 0.012);
    k.box([0.012, 0.07, 0.3], [x * 0.195, 0.46, 0.34], look.trim, 'paint', [0.7, 0, 0], 0.004);
    k.profile([[-0.2, 0.52], [-0.74, 0.64], [-0.5, 0.4], [-0.22, 0.32]], 0.03, look.trim, 'paint', x * 0.13, 0.01);
    k.box([0.14, 0.03, 0.09], [x * 0.22, -0.08, -0.1], STEEL);
  }
  k.profile([[-0.5, 0.6], [-1.12, 0.78], [-1.14, 0.82], [-0.5, 0.7]], 0.2, look.paint, 'paint', 0, 0.015);
  return k;
}

/** The front forks, bars and mudguard, which turn with the steering. */
function bikeFront(look: (typeof LIVERIES)[number]): Kit {
  const k = new Kit();
  // The origin is the middle of the front wheel, and the forks lean back from it.
  for (const x of [-0.13, 0.13]) {
    k.cyl(0.032, 0.62, [x, 0.3, -0.09], '#c4c8cd', 'paint', [-0.32, 0, 0], 10);
    k.cyl(0.043, 0.5, [x, 0.76, -0.24], GOLD, 'paint', [-0.32, 0, 0], 10);
  }
  k.box([0.34, 0.06, 0.12], [0, 0.94, -0.3], DARK);
  k.tube([[-0.42, 1.1, -0.42], [-0.16, 1.06, -0.34], [0.16, 1.06, -0.34], [0.42, 1.1, -0.42]], 0.022, DARK, 'paint');
  for (const x of [-0.36, 0.36]) k.cyl(0.034, 0.14, [x, 1.09, -0.4], '#3a3a3e', 'matte', [0, 0, Math.PI / 2], 8);
  k.profile([[0.55, 0.42], [0.2, 0.54], [-0.32, 0.48], [-0.32, 0.51], [0.2, 0.59], [0.57, 0.45]], 0.17, look.paint, 'paint', 0, 0.012);
  k.box([0.24, 0.27, 0.05], [0, 0.86, -0.12], look.trim, 'paint', [-0.32, 0, 0]);
  k.box([0.13, 0.1, 0.04], [0, 0.85, -0.08], '#fff3c4', 'glow', [-0.32, 0, 0]);
  return k;
}

export interface VehicleModel {
  root: THREE.Group;
  /** The bike body leans inside the root. Everything else stays level with it. */
  tilt: THREE.Group;
  wheels: { mount: THREE.Group; spin: THREE.Group }[];
  /** 0 is clean and 1 is caked in mud. */
  dirt: Dirt;
  fork: THREE.Group | null;
}

export function buildVehicle(kind: VehicleKind, colour: number): VehicleModel {
  const look = livery(colour);
  const root = new THREE.Group();
  const dirt = { value: 0.15 };
  const tilt = new THREE.Group();
  root.add(tilt);
  const make = { jeep, buggy, truck, bike }[kind];
  tilt.add(cached(`${kind}-${colour % LIVERIES.length}`, () => make(look).build()));
  const wheels: VehicleModel['wheels'] = [];
  const s = SPECS[kind];
  const spots: [number, number][] = kind === 'bike'
    ? [[0, s.front], [0, s.rear]]
    : [[s.wheelX, s.front], [-s.wheelX, s.front], [s.wheelX, s.rear], [-s.wheelX, s.rear]];
  let fork: THREE.Group | null = null;
  soil(tilt, dirt, false);
  const rolling = new THREE.Group();
  for (const [x, z] of spots) {
    const mount = new THREE.Group();
    mount.position.set(x, s.wheelY, z);
    const spin = wheelModel(kind);
    rolling.add(spin);
    if (kind === 'bike' && z > 0) {
      fork = mount;
      const bars = cached(`fork-${colour % LIVERIES.length}`, () => bikeFront(look).build());
      soil(bars, dirt, false);
      mount.add(bars);
    }
    tilt.add(mount);
    wheels.push({ mount, spin });
  }
  soil(rolling, dirt, true);
  for (const w of wheels) w.mount.add(w.spin);
  return { root, tilt, wheels, fork, dirt };
}

/** Ten separate body parts, which either sit on the bike or follow the ragdoll. */
export function buildRider(colour: number): Record<Part, THREE.Group> {
  const out = {} as Record<Part, THREE.Group>;
  for (const part of PARTS) {
    out[part] = cached(`rider-${part}-${colour % LIVERIES.length}`, () => {
      const k = new Kit();
      drawPart(k, part, new THREE.Matrix4(), livery(colour));
      return k.build();
    });
  }
  return out;
}

/** The whole rider in one piece, for when they are on the bike. It costs two draw calls instead of twenty. */
export function buildSeatedRider(colour: number): THREE.Group {
  return cached(`seated-${colour % LIVERIES.length}`, () => {
    const k = new Kit();
    for (const part of PARTS) drawPart(k, part, partMatrix(BIKE_POSE, part), livery(colour));
    return k.build();
  });
}

