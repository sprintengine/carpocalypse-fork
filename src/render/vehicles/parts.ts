import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { BIKE_POSE, PARTS, PART_SIZE, SEAT_POSE, SEATS, type Part } from '../../sim/ragdoll';
import { isBig, SPECS, type VehicleKind } from '../../sim/vehicle';
import { Kit, mat, sides, type Finish, type XYZ } from '../kit';
import { markOf, type Livery } from './livery';

/** Bodywork of dark, scorched steel. */
export const BODY = '#6c6d70';
/** Armour, and the pipes of cages and bumpers. */
export const IRON = '#6f6963';
export const PIPE = '#3a3634';
export const DARK = '#25262a';
export const RUBBER = '#1c1b1c';

export const RIM = '#6e6660';

/** The truck and the tanker have six smaller wheels where the physics has four. */
const BIG_WHEEL = 0.68;
/** How large the wheels of each vehicle look. */
export const wheelOf = (kind: VehicleKind): number => (isBig(kind) ? BIG_WHEEL : SPECS[kind].wheelR);
/** Where the two back axles of those two are. The physics has one, halfway between them. */
export const TANDEM: Partial<Record<VehicleKind, [number, number]>> = { truck: [-0.86, -2.22], tanker: [-1.24, -2.7] };

/** How wide the tyres are, in metres. */
export const TYRE_W: Record<VehicleKind, number> = { jeep: 0.44, bike: 0.24, buggy: 0.48, truck: 0.66, tanker: 0.66 };

/** Snow chains round a tyre from `addWheel`: a loop on each side wall, and one long chain that zigzags between them over the tread. */
export function addChains(k: Kit, kind: VehicleKind): Kit {
  const R = wheelOf(kind);
  const h = TYRE_W[kind] / 2;
  const size = { jeep: 0.041, bike: 0.028, buggy: 0.041, truck: 0.052, tanker: 0.052 }[kind];
  const links: THREE.BufferGeometry[] = [];
  // Every second link stands on its edge, half sunk into the rubber. Little of it shows, so a small bar will do.
  const flat = new THREE.TorusGeometry(size * 0.8, size * 0.3, 3, sides(6)).scale(0.95, 1.9, 1).toNonIndexed();
  const edge = new THREE.BoxGeometry(size * 0.55, size * 2.7, size * 1.3).translate(0, 0, size * -0.3).toNonIndexed();
  /** Lays links along a line. `at` gives the place and the way out of the rubber, for 0 to 1. */
  const lay = (long: number, at: (t: number) => [THREE.Vector3, THREE.Vector3]): void => {
    const n = Math.round(long / (size * 4.9)) * 2;
    for (let i = 0; i < n; i++) {
      const [[p], [mid, out], [q]] = [at(i / n), at((i + 0.5) / n), at((i + 1) / n)];
      const along = q.sub(p).normalize();
      const across = along.clone().cross(out).normalize();
      links.push((i % 2 ? edge : flat).clone().applyMatrix4(new THREE.Matrix4().makeBasis(across, along, across.clone().cross(along)).setPosition(mid)));
    }
  };
  /** A place on the tyre: `x` across it, `r` from its middle, and the angle `a` round it. */
  const on = (x: number, r: number, a: number): THREE.Vector3 => new THREE.Vector3(x, Math.cos(a) * r, Math.sin(a) * r);
  const [wall, low] = [h + size * 0.3, R * 0.78];
  for (const side of [-1, 1]) lay(low * Math.PI * 2, (t) => [on(side * wall, low, t * Math.PI * 2), new THREE.Vector3(side, 0, 0)]);
  // It rests on the corners of the shoulder blocks and then on the tread.
  const [cos, sin, lift] = [Math.cos(0.62), Math.sin(0.62), size * 0.4];
  const half = [[wall, low], [h * (0.84 + 0.23 * cos) + R * 0.065 * sin + lift, R * (0.89 + 0.065 * cos) - h * 0.23 * sin + lift * 0.6], [h * 0.6, R * 1.005 + lift]];
  const over = new THREE.CatmullRomCurve3([...half.map(([x, r]) => [-x, r]), [0, R * 1.005 + lift], ...half.reverse()].map(([x, r]) => new THREE.Vector3(x, r, 0)), false, 'centripetal');
  const runs = 12;
  const step = (Math.PI * 2) / runs;
  for (let i = 0; i < runs; i++) {
    const way = i % 2 ? -1 : 1;
    lay(Math.hypot(over.getLength(), step * R), (t) => {
      const [p, d, a] = [over.getPointAt(t), over.getTangentAt(t), (i + (way > 0 ? t : 1 - t)) * step];
      return [on(p.x, p.y, a), on(-d.y, d.x, a)];
    });
  }
  // They are one shape, so that they do not vanish at a distance like other small things.
  return k.add(mergeGeometries(links), '#b5afa6', 'metal');
}

/** A fat tyre with deep, chunky tread that wraps over its shoulders, on a rim with bolts. `steel` is another colour for the rim and the spokes of a bike. A `torn` tyre has popped: only its beads and a few rags of tread hang on the rim. */
export function addWheel(k: Kit, kind: VehicleKind, at = new THREE.Matrix4(), steel?: string, torn = false): Kit {
  const R = wheelOf(kind);
  const moto = kind === 'bike';
  const W = TYRE_W[kind];
  const h = W / 2;
  const put = (g: THREE.BufferGeometry, c: string, f: Finish, m: THREE.Matrix4): void => void k.add(g, c, f, at.clone().multiply(m));
  const across: [number, number, number] = [0, 0, Math.PI / 2];
  const rim = moto ? 0.74 : 0.55;
  const prof = [
    [rim, -0.62], [rim + 0.06, -0.86], [0.76, -1.0], [0.86, -0.97], [0.915, -0.74], [0.935, -0.35], [0.94, 0], [0.935, 0.35], [0.915, 0.74], [0.86, 0.97], [0.76, 1.0], [rim + 0.06, 0.86], [rim, 0.62],
  ].map(([r, x]) => new THREE.Vector2(r * R, x * h));
  if (torn) {
    for (const side of [-1, 1]) put(new THREE.TorusGeometry(R * (rim + 0.03), R * 0.045, 4, sides(20)), RUBBER, 'matte', mat([side * h * 0.72, 0, 0], [0, Math.PI / 2, 0]));
    // No two rags are alike, and one long one slaps on the road.
    for (const [a, r, long, lift, x] of [[0.2, 0.78, 0.5, 0.35, 0.1], [1.1, 0.72, 0.34, -0.25, -0.3], [2.0, 0.84, 0.66, 0.6, 0.2], [3.1, 0.74, 0.4, 0.3, -0.1], [3.9, 0.76, 0.3, -0.5, 0.35], [4.7, 0.8, 0.5, 0.45, -0.2], [5.5, 0.73, 0.42, 0.2, 0.15]])
      put(new THREE.BoxGeometry(W * (0.45 + 0.3 * Math.abs(Math.sin(a * 5))), R * 0.05, R * long), RUBBER, 'matte', mat([0, 0, 0], [a, 0, 0]).multiply(mat([x * h, R * Math.max(r, rim + 0.05), 0], [lift, x, 0])));
  } else put(new THREE.LatheGeometry(prof, sides(28)), RUBBER, 'matte', mat([0, 0, 0], across));
  const n = torn ? 0 : moto ? 18 : 15;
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
    put(new THREE.TorusGeometry(R * 0.73, 0.028, sides(6), sides(24)), steel ?? RIM, steel ? 'metal' : 'iron', mat([0, 0, 0], [0, Math.PI / 2, 0]));
    for (let i = 0; i < 12; i++) for (const x of [-0.035, 0.035]) put(new THREE.BoxGeometry(0.009, R * 1.44, 0.009), steel ?? '#8b8580', 'metal', mat([x, 0, 0], [((i + (x > 0 ? 0.5 : 0)) / 12) * Math.PI, 0, 0]));
    // A brake disc with holes.
    put(new THREE.CylinderGeometry(R * 0.36, R * 0.36, 0.012, sides(18)), steel ?? '#8b8580', 'metal', mat([0.085, 0, 0], across));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      put(new THREE.CylinderGeometry(R * 0.035, R * 0.035, 0.014, 5), '#0b0b0b', 'matte', mat([0.086, Math.cos(a) * R * 0.29, Math.sin(a) * R * 0.29], across));
    }
    put(new THREE.CylinderGeometry(0.055, 0.055, 0.24, 8), steel ?? RIM, 'iron', mat([0, 0, 0], across));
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
    for (let i = 0; i < 5; i++) {
      const turn = mat([side * h * 0.62, 0, 0], [(i / 5) * Math.PI * 2, 0, 0]);
      put(new THREE.BoxGeometry(0.07, R * 0.34, R * 0.2), '#4a433e', 'iron', turn.clone().multiply(mat([0, R * 0.4, 0], [0, 0, side * -0.18])));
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
  const leather = '#1c1a1a';
  const pants = '#242222';
  const steel = '#57534f';
  const mark = markOf(look);
  if (part === 'torso') {
    put(new THREE.CapsuleGeometry(0.2, 0.28, 4, 12).scale(1.12, 1, 0.82), leather, [0, 0.04, 0]);
    put(new THREE.SphereGeometry(0.19, 12, 8).scale(1.05, 0.7, 0.9), pants, [0, -0.24, 0]);
    put(new THREE.CylinderGeometry(0.2, 0.2, 0.07, 10).scale(1.08, 1, 0.86), '#3a2a1e', [0, -0.16, 0]);
    // Plates on the back and chest, chains across the back, and pouches on the belt.
    put(new THREE.BoxGeometry(0.32, 0.16, 0.05), steel, [0, 0.2, -0.15], 'iron', [-0.12, 0, 0]);
    put(new THREE.BoxGeometry(0.27, 0.13, 0.05), steel, [0, 0.04, -0.165], 'iron');
    put(new THREE.BoxGeometry(0.28, 0.22, 0.05), steel, [0, 0.12, 0.15], 'iron');
    for (const x of [-1, 1]) {
      put(new THREE.BoxGeometry(0.03, 0.46, 0.02), '#8b8580', [0, 0.1, -0.2], 'metal', [0, 0, x * 0.72]);
      put(new THREE.BoxGeometry(0.11, 0.12, 0.08), '#3a2a1e', [x * 0.12, -0.17, -0.18]);
    }
  } else if (part === 'head') {
    put(new THREE.SphereGeometry(0.2, sides(18), sides(12)).scale(0.95, 1.04, 1.12), '#6a6560', [0, 0.05, -0.01], 'iron');
    put(new THREE.TorusGeometry(0.2, 0.05, 4, 14, Math.PI * 0.95).scale(1, 1.02, 0.95), mark, [0, 0.05, -0.02], 'paint', [0, -Math.PI / 2, 0]);
    put(new THREE.BoxGeometry(0.27, 0.05, 0.14), '#050505', [0, 0.05, 0.16], 'matte');
    put(new THREE.BoxGeometry(0.29, 0.04, 0.16), steel, [0, 0.1, 0.155], 'iron', [0.25, 0, 0]);
    // The mask is the lower half of a skull.
    put(new THREE.BoxGeometry(0.25, 0.1, 0.14), '#8a7f72', [0, -0.02, 0.165], 'iron', [0.1, 0, 0]);
    put(new THREE.BoxGeometry(0.19, 0.12, 0.14), '#8a7f72', [0, -0.11, 0.155], 'iron', [0.2, 0, 0]);
    put(new THREE.ConeGeometry(0.025, 0.05, 3), '#070606', [0, -0.01, 0.24], 'matte');
    for (const x of [-0.06, -0.03, 0, 0.03, 0.06]) put(new THREE.BoxGeometry(0.008, 0.09, 0.02), '#0b0b0b', [x, -0.095, 0.222], 'matte', [0.2, 0, 0]);
  } else if (part.startsWith('hand')) {
    put(new THREE.CapsuleGeometry(s.r, s.l * 0.6, 3, 8), leather, [0, -0.03, 0]);
    put(new THREE.CylinderGeometry(0.09, 0.075, 0.19, 7), steel, [0, 0, 0], 'iron');
    put(new THREE.SphereGeometry(0.085, 8, 6), leather, [0, s.l / 2, 0]);
  } else if (part.startsWith('shin')) {
    put(new THREE.CapsuleGeometry(0.095, s.l * 0.6, 3, 8), leather, [0, 0.02, 0]);
    put(new THREE.BoxGeometry(0.14, 0.24, 0.05), steel, [0, 0.03, 0.085], 'iron');
    put(new THREE.SphereGeometry(0.105, 8, 6), steel, [0, -0.17, 0.03], 'iron');
    put(new THREE.BoxGeometry(0.13, 0.12, 0.31), '#1d1917', [0, s.l / 2, 0.07]);
    put(new THREE.BoxGeometry(0.14, 0.04, 0.33), '#0c0c0c', [0, s.l / 2 + 0.07, 0.07]);
  } else {
    const arm = part.startsWith('arm');
    put(new THREE.CapsuleGeometry(s.r, s.l * 0.72, 3, 8), arm ? leather : pants, [0, 0, 0]);
    if (!arm) return;
    // Broad shoulder plates with stripes and spikes.
    const out = part.endsWith('L') ? 1 : -1;
    [0.165, 0.158, 0.15].forEach((r, i) => {
      put(new THREE.CylinderGeometry(r - 0.02, r, 0.075, 10, 1).scale(1, 1, 0.95), i === 1 ? '#1d1c1c' : mark, [0, -0.02 - (2 - i) * 0.072 + 0.0, 0], 'paint', [Math.PI, 0, 0]);
    });
    put(new THREE.SphereGeometry(0.128, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.5, 0.95), steel, [0, -0.2, 0], 'iron', [Math.PI, 0, 0]);
    for (const [y, z] of [[-0.19, -0.07], [-0.19, 0.07], [-0.08, 0], [-0.21, 0]]) put(new THREE.ConeGeometry(0.022, 0.14, 5), '#a39c94', [out * 0.13, y, z], 'metal', [0, 0, Math.PI + out * 1.1]);
  }
}

/** The shins point down, so their boots need turning the right way round. */
export function partMatrix(pose: typeof BIKE_POSE, part: Part): THREE.Matrix4 {
  const { p, q } = pose[part];
  return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), new THREE.Quaternion(q.x, q.y, q.z, q.w), new THREE.Vector3(1, 1, 1));
}

/** Puts the driver in. This comes last, because whatever is added after it leaves with the driver. */
export function seatedDriver(k: Kit, kind: keyof typeof SEATS, look: Livery, scale: number): void {
  k.crew();
  const { x, y, z } = SEATS[kind];
  const base = mat([x, y, z]).scale(new THREE.Vector3(scale, scale, scale));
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
export function axles(k: Kit, kind: VehicleKind, up: number, places = [SPECS[kind].front, SPECS[kind].rear], low = 0): void {
  const s = SPECS[kind];
  const big = s.wheelR / 0.55;
  const y = s.wheelY + 0.02 - low;
  const inner = s.wheelX - 0.3 * big;
  for (const z of places) {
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
export function skull(k: Kit, at: XYZ, size: number, way = 1, colour = '#7d7265'): void {
  const m = mat(at, [0, way > 0 ? 0 : Math.PI, 0]).scale(new THREE.Vector3(size, size, size));
  const put = (g: THREE.BufferGeometry, c: string, f: Finish, p: XYZ, rot?: XYZ): void => void k.add(g, c, f, m.clone().multiply(mat(p, rot)));
  put(faceted(new THREE.IcosahedronGeometry(0.42, 1).scale(1.05, 0.92, 0.55)), colour, 'iron', [0, 0.16, 0]);
  put(new THREE.BoxGeometry(0.5, 0.3, 0.3), colour, 'iron', [0, -0.2, 0.04]);
  put(new THREE.BoxGeometry(0.4, 0.14, 0.26), '#665c51', 'iron', [0, -0.42, 0.03]);
  for (const x of [-1, 1]) {
    put(new THREE.CylinderGeometry(0.13, 0.11, 0.12, 7), '#080606', 'matte', [x * 0.19, 0.08, 0.2], [Math.PI / 2, 0, x * 0.3]);
    put(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 7), '#ff4a12', 'glow', [x * 0.19, 0.08, 0.27], [Math.PI / 2, 0, 0]);
  }
  put(new THREE.ConeGeometry(0.07, 0.14, 3), '#080606', 'matte', [0, -0.1, 0.17], [0, 0, 0]);
  for (let i = -3; i <= 3; i++) put(new THREE.BoxGeometry(0.012, 0.18, 0.02), '#0b0908', 'matte', [i * 0.06, -0.32, 0.19]);
}

/** Diagonal warning stripes on a dark sheet. The sheet looks along the z axis of `m` and has its middle there. */
export function hazard(k: Kit, m: THREE.Matrix4, w: number, h: number, colour: string, stripes = 3, slant = 1): void {
  k.plate([w, h, 0.03], [0, 0, 0], '#3f3f41', 'iron', [0, 0, 0], m);
  const step = (w + h) / (stripes * 2);
  for (let i = 0; i < stripes; i++) {
    // Cut the band between two diagonals out of the sheet, a little inside its edges.
    const [a, b] = [(2 * i + 0.5) * step, (2 * i + 1.5) * step];
    const [W, H] = [w * 0.94, h * 0.92];
    let shape: [number, number][] = [[0, 0], [W, 0], [W, H], [0, H]];
    for (const [side, at] of [[1, a], [-1, b]]) {
      const cut: [number, number][] = [];
      const off = (p: [number, number]): number => side * (p[0] + p[1] - at);
      shape.forEach((p, j) => {
        const q = shape[(j + 1) % shape.length];
        const [dp, dq] = [off(p), off(q)];
        if (dp >= 0) cut.push(p);
        if (dp * dq < 0) cut.push([p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)]);
      });
      shape = cut;
    }
    if (shape.length < 3) continue;
    const g = new THREE.ShapeGeometry(new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x - W / 2, y - H / 2))));
    // A mirrored copy would face the wrong way, so its corners are put in the other order.
    if (slant < 0) g.scale(-1, 1, 1).setIndex([...g.index!.array].reverse());
    k.add(g, colour, 'paint', m.clone().multiply(mat([0, 0, 0.0175])));
  }
}

/** Puts a sheet on the side of a vehicle: `x` is 1 for left and -1 for right, and `lean` tips its top inwards. */
export const onSide = (x: number, at: XYZ, lean = 0): THREE.Matrix4 => mat([x * at[0], at[1], at[2]], [0, 0, x * lean]).multiply(mat([0, 0, 0], [0, (x * Math.PI) / 2, 0]));

/** A chain that hangs between two points. */
export function chain(k: Kit, a: XYZ, b: XYZ, sag: number, size = 0.032, colour = '#6d655e'): void {
  const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
  const at = (t: number): THREE.Vector3 => from.clone().lerp(to, t).add(new THREE.Vector3(0, -sag * 4 * t * (1 - t), 0));
  const n = Math.max(4, Math.round((from.distanceTo(to) + sag) / (size * 2.3)));
  for (let i = 0; i < n; i++) {
    const [p, q] = [at(i / n), at((i + 1) / n)];
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    const m = new THREE.Matrix4().compose(p.lerp(q, 0.5), turn, new THREE.Vector3(1, 1, 1));
    k.add(new THREE.TorusGeometry(size, size * 0.32, 4, 7).scale(0.75, 1.45, 1), colour, 'metal', m.multiply(mat([0, 0, 0], [0, (i % 2) * (Math.PI / 2), 0])));
  }
}

/** A silencer or heat shield with rows of holes. */
export function holed(k: Kit, at: XYZ, r: number, long: number, rot: XYZ, rows = 3, colour = '#7a6f66'): void {
  const m = mat(at, rot);
  k.add(new THREE.CylinderGeometry(r, r, long, sides(12)), colour, 'iron', m);
  const n = Math.max(3, Math.round(long / (r * 0.75)));
  const round = rows * 3;
  for (let i = 0; i < n; i++) for (let j = 0; j < round; j++) {
    const a = ((j + (i % 2) / 2) / round) * Math.PI * 2;
    k.add(new THREE.CircleGeometry(r * 0.17, 6), '#070606', 'matte', m.clone().multiply(mat([Math.sin(a) * (r + 0.003), ((i + 0.5) / n - 0.5) * long * 0.9, Math.cos(a) * (r + 0.003)], [0, a, 0])));
  }
}

/** Wire mesh in a frame between four corners, anticlockwise from the lower left. */
export function mesh(k: Kit, c: [XYZ, XYZ, XYZ, XYZ], nx: number, ny: number): void {
  const [a, b, d, e] = c.map((p) => new THREE.Vector3(...p));
  const wire = (p: THREE.Vector3, q: THREE.Vector3): void => {
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize());
    k.add(new THREE.BoxGeometry(0.01, p.distanceTo(q), 0.01), '#1a1919', 'metal', new THREE.Matrix4().compose(p.clone().lerp(q, 0.5), turn, new THREE.Vector3(1, 1, 1)));
  };
  for (let i = 1; i < nx; i++) wire(a.clone().lerp(b, i / nx), e.clone().lerp(d, i / nx));
  for (let i = 1; i < ny; i++) wire(a.clone().lerp(e, i / ny), b.clone().lerp(d, i / ny));
  k.tube([c[0], c[1], c[2], c[3], c[0]], 0.026, PIPE, 'iron', 0.03);
}
