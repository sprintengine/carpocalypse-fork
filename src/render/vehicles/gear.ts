import * as THREE from 'three';
import type { VehicleKind } from '../../sim/vehicle';
import type { Gear, Outfit } from '../../sim/gear';
import { Kit, mat, sides, type XYZ } from '../kit';
import type { Role } from '../../sim/addons';
import { fitOut, ramPlate } from './addons';
import { BACK as REAR } from './chopper';
import type { RideName } from './rides';
import { markOf, type Livery } from './livery';
import { BODY, chain, hazard, IRON, onSide, PIPE, skull, spike, wheelOf } from './parts';

const BONE = '#d8c7a0';
const CHAIN = '#b3aaa0';

/** Where things go on each vehicle, in metres. All of it is the same on both sides. */
interface Fit {
  /** The middle of the front, half its width, and how tall a ram is there. */
  front: { y: number; z: number; w: number; h: number };
  /** The door: how far out it is, its middle, how long and how tall. */
  side: { x: number; y: number; z: number; long: number; tall: number };
  /** The chain hangs from one point after the other. */
  hooks: XYZ[];
  /** The edge that carries spikes, from the back to the front. */
  edge: [XYZ, XYZ];
  /** How tall the spikes are. */
  tall: number;
  flag: XYZ;
  /** On the bonnet, with its size. */
  trophy: { at: XYZ; size: number };
}
const FIT: Record<Exclude<VehicleKind, 'bike'>, Fit> = {
  jeep: {
    front: { y: 0.1, z: 2.12, w: 1.02, h: 0.42 },
    side: { x: 0.95, y: 0.4, z: -0.02, long: 1.1, tall: 0.74 },
    hooks: [[0.96, 0.78, 0.62], [1.0, 0.8, -0.62], [0.96, 0.82, -1.62]],
    edge: [[0.72, 1.52, -1.1], [0.7, 1.49, 0.3]],
    tall: 0.34,
    flag: [0.76, 0.9, -1.62],
    trophy: { at: [0, 0.92, 1.46], size: 0.5 },
  },
  buggy: {
    front: { y: -0.04, z: 2.3, w: 1.06, h: 0.38 },
    side: { x: 1.0, y: 0.2, z: 0.06, long: 1.2, tall: 0.5 },
    hooks: [[0.98, 0.66, 0.86], [0.96, 0.78, -0.62], [1.14, 0.72, -1.7]],
    edge: [[0.72, 1.06, -1.1], [0.56, 1.3, 0.14]],
    tall: 0.3,
    flag: [0.72, 0.84, -1.62],
    trophy: { at: [0, 0.84, 1.72], size: 0.46 },
  },
  truck: {
    front: { y: 0.12, z: 2.84, w: 1.4, h: 0.6 },
    side: { x: 1.06, y: 0.76, z: 0.06, long: 1.0, tall: 0.8 },
    hooks: [[1.05, 1.12, 0.6], [1.24, 1.12, -0.74], [1.24, 1.12, -1.74], [1.24, 1.12, -2.7]],
    edge: [[1.15, 1.12, -2.64], [1.15, 1.12, -0.86]],
    tall: 0.42,
    flag: [1.02, 1.1, -2.66],
    trophy: { at: [0, 1.44, 1.94], size: 0.6 },
  },
  tanker: {
    front: { y: 0.1, z: 3.42, w: 1.36, h: 0.6 },
    side: { x: 1.04, y: 0.74, z: 1.1, long: 0.9, tall: 0.8 },
    hooks: [[1.02, 1.1, 1.55], [1.16, 0.98, 0.1], [1.16, 0.98, -1.45], [1.16, 0.98, -3.0]],
    edge: [[0.66, 2.16, -2.85], [0.66, 2.16, -0.05]],
    tall: 0.42,
    flag: [0.98, 1.0, -3.0],
    trophy: { at: [0, 1.5, 2.6], size: 0.62 },
  },
};

const bolt = (k: Kit, at: XYZ, r = 0.045, rot: XYZ = [Math.PI / 2, 0, 0]): void => void k.cyl(r, 0.05, at, '#a39c94', 'metal', rot, 6);

/** A horn or a claw: a bent cone through some points. */
function horn(k: Kit, pts: XYZ[], r: number, colour: string): void {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const n = 6;
  for (let i = 0; i < n; i++) {
    const [a, b] = [curve.getPoint(i / n), curve.getPoint((i + 1) / n)];
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    const wide = (t: number): number => r * (1 - t) ** 0.7 + 0.004;
    k.add(new THREE.CylinderGeometry(wide((i + 1) / n), wide(i / n), a.distanceTo(b) * 1.06, sides(9)), colour, 'iron', new THREE.Matrix4().compose(a.lerp(b, 0.5), turn, new THREE.Vector3(1, 1, 1)));
  }
}

/** A long steel spike on a round foot. */
function tooth(k: Kit, at: XYZ, long: number, rot: XYZ): void {
  const m = mat(at, rot);
  k.add(new THREE.CylinderGeometry(long * 0.2, long * 0.25, long * 0.2, sides(9)), IRON, 'iron', m.clone().multiply(mat([0, long * 0.1, 0])));
  k.add(new THREE.ConeGeometry(long * 0.18, long, sides(9)), '#b9afa4', 'metal', m.multiply(mat([0, long * 0.65, 0])));
}

function front(k: Kit, what: NonNullable<Gear['front']>, { y, z, w, h }: Fit['front'], mark: string): void {
  if (what === 'bar') {
    // A thick beam with a block on each end.
    k.plate([w * 1.7, h, 0.2], [0, y, z], IRON, 'iron');
    hazard(k, mat([0, y, z + 0.115]), w * 1.5, h * 0.84, mark, 4);
    for (const x of [-1, 1]) {
      k.plate([w * 0.26, h * 1.3, 0.34], [x * w * 0.94, y, z], BODY, 'iron');
      for (const dy of [-0.36, 0.36]) bolt(k, [x * w * 0.94, y + dy * h, z + 0.18]);
      k.tube([[x * w * 0.4, y + h * 0.4, z - 0.02], [x * w * 0.4, y + h * 1.5, z], [x * w * 0.36, y + h * 1.6, z - 0.4]], 0.06, PIPE, 'iron', 0.1);
      tooth(k, [x * w * 0.94, y, z + 0.17], h * 0.8, [Math.PI / 2, 0, 0]);
    }
  } else if (what === 'wedge') {
    // Two arms that meet in a point, with teeth along the top.
    const deep = w * 0.55;
    const turn = Math.atan2(deep, w);
    for (const x of [-1, 1]) {
      const at = (t: number, dy: number, out = 0): XYZ => [x * w * t, y + dy, z + deep * (1 - t) + out];
      k.plate([Math.hypot(w, deep) + 0.06, h * 0.62, 0.14], at(0.5, 0), IRON, 'iron', [0, x * turn, 0]);
      hazard(k, mat(at(0.52, 0, 0.09), [0, x * turn, 0]), w * 0.92, h * 0.46, mark, 3, x);
      for (const t of [0.24, 0.56, 0.88]) tooth(k, at(t, h * 0.28), h * 0.75, [0.5, 0, x * -0.3]);
      k.box([0.12, 0.12, 0.7], [x * w * 0.5, y, z + 0.06], PIPE, 'iron', [0, 0, 0], 0);
    }
    tooth(k, [0, y, z + deep], h * 1.1, [Math.PI / 2, 0, 0]);
  } else {
    // A hollow blade that scoops from the ground up.
    const low = y - h * 0.9;
    const steps: [number, number][] = [[y + h * 0.95, 0.24], [y + h * 0.4, 0.04], [y - h * 0.3, 0.08], [low, 0.36]];
    for (let i = 0; i < 3; i++) {
      const [[ya, za], [yb, zb]] = [steps[i], steps[i + 1]];
      const long = Math.hypot(ya - yb, za - zb);
      const tip = Math.atan2(za - zb, ya - yb);
      const at: XYZ = [0, (ya + yb) / 2, z + (za + zb) / 2];
      k.plate([w * 2.1, long + 0.03, 0.07], at, IRON, 'iron', [tip, 0, 0]);
      if (i < 2) hazard(k, mat([at[0], at[1], at[2] + 0.05], [tip, 0, 0]), w * 1.86, long * 0.96, mark, 5);
    }
    k.plate([w * 2.14, 0.09, 0.12], [0, low, z + 0.37], '#b9afa4', 'metal');
    k.tube([[-w * 1.05, y + h * 0.97, z + 0.24], [w * 1.05, y + h * 0.97, z + 0.24]], 0.06, PIPE, 'iron');
    for (const x of [-1, 1]) {
      k.plate([0.08, h * 1.9, 0.42], [x * w * 1.06, y, z + 0.18], BODY, 'iron');
      for (const dy of [-0.6, 0, 0.6]) bolt(k, [x * (w * 1.06 + 0.05), y + dy * h, z + 0.18], 0.045, [0, 0, Math.PI / 2]);
      k.box([0.12, 0.12, 0.6], [x * w * 0.5, y, z - 0.2], PIPE, 'iron', [0, 0, 0], 0);
    }
  }
}

function flanks(k: Kit, what: NonNullable<Gear['sides']>, { side: s, hooks }: Fit, mark: string): void {
  for (const x of [-1, 1]) {
    if (what === 'plates') {
      // Two sheets of scrap on top of each other, with teeth that point outwards.
      const { long, tall } = s;
      k.plate([0.06, tall, long * 0.66], [x * (s.x + 0.03), s.y, s.z - long * 0.2], IRON, 'iron', [0.05, 0, 0]);
      k.plate([0.06, tall * 0.8, long * 0.56], [x * (s.x + 0.09), s.y + 0.03, s.z + long * 0.26], BODY, 'iron', [-0.07, 0, 0]);
      hazard(k, onSide(x, [s.x + 0.075, s.y - 0.02, s.z - long * 0.24]), long * 0.5, tall * 0.7, mark, 2, -x);
      for (const [dy, dz] of [[-0.3, 0.06], [0.3, 0.06], [-0.3, 0.46], [0.3, 0.46]]) bolt(k, [x * (s.x + 0.13), s.y + dy * tall, s.z + dz * long], 0.04, [0, 0, Math.PI / 2]);
      for (const dz of [0.16, 0.36]) tooth(k, [x * (s.x + 0.1), s.y + 0.03, s.z + dz * long], 0.24, [0, 0, x * -Math.PI / 2]);
    } else if (what === 'chains') {
      hooks.forEach(([hx, y, z], i) => {
        k.plate([0.07, 0.18, 0.18], [x * hx, y, z], BODY, 'iron');
        bolt(k, [x * (hx + 0.05), y, z], 0.05, [0, 0, Math.PI / 2]);
        const out = 0.06;
        const next = hooks[i + 1];
        if (next) chain(k, [x * (hx + out), y - 0.04, z], [x * (next[0] + out), next[1] - 0.04, next[2]], 0.3, 0.08, CHAIN);
        // The loose end.
        chain(k, [x * (hx + out), y - 0.06, z], [x * (hx + out), y - 0.5, z], 0, 0.08, CHAIN);
      });
    }
  }
}

function roof(k: Kit, what: NonNullable<Gear['top']>, { edge: [a, b], tall, flag: f }: Fit, mark: string): void {
  if (what === 'flag') return flag(k, f, 1.7, mark);
  const n = what === 'spikes' ? 6 : 5;
  const slope = Math.atan2(b[1] - a[1], b[2] - a[2]);
  for (const x of [-1, 1]) {
    const mid = a.map((v, i) => (v + b[i]) / 2) as XYZ;
    k.plate([0.12, 0.07, Math.hypot(b[2] - a[2], b[1] - a[1]) + 0.12], [x * mid[0], mid[1], mid[2]], IRON, 'iron', [-slope, 0, 0]);
    for (let i = 0; i < n; i++) {
      const [px, y, z] = a.map((v, j) => v + ((b[j] - v) * i) / (n - 1)) as XYZ;
      if (what === 'spikes') tooth(k, [x * px, y, z], tall, [0, 0, x * -0.3]);
      // Claws curve backwards.
      else horn(k, [[x * px, y, z], [x * (px + tall * 0.12), y + tall * 0.8, z - tall * 0.08], [x * (px + tall * 0.1), y + tall * 1.35, z - tall * 0.75]], tall * 0.24, '#4a3d33');
    }
  }
}

/** A torn flag on a pole, which streams backwards and inwards, so that people behind can see it too. */
function flag(k: Kit, [x, y, z]: XYZ, tall: number, mark: string): void {
  k.cyl(0.028, tall, [x, y + tall / 2, z], PIPE, 'iron', [0, 0, 0], 7);
  k.ball(0.055, [x, y + tall, z], '#a39c94', 'metal');
  // It waves a little, and it is cut in five strips.
  const at = (t: number, up: boolean): XYZ => [x - t * 0.7 + Math.sin(t * 5) * 0.07, y + tall - 0.08 - (up ? 0 : 0.5) + (up ? -0.05 : 0.07) * t, z - 0.03 - t * 0.7];
  for (let i = 0; i < 5; i++) {
    const [p, q] = [i / 5, (i + 1) / 5];
    const colour = i % 2 ? '#1c1a1a' : mark;
    const c: [XYZ, XYZ, XYZ, XYZ] = [at(q, false), at(p, false), at(p, true), at(q, true)];
    if (i === 4) {
      // The end is a swallowtail.
      const [lo, hi] = [at(q, false), at(q, true)];
      const notch: XYZ = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, at(p, true)[2] - 0.03];
      for (const tri of [[at(p, false), notch, lo], [at(p, true), hi, notch], [at(p, false), at(p, true), notch]]) {
        for (const o of [[0, 1, 2], [0, 2, 1]]) k.add(new THREE.BufferGeometry().setFromPoints(o.map((j) => new THREE.Vector3(...tri[j]))), colour, 'matte');
      }
      continue;
    }
    k.sheet(...c, colour, 'matte');
    k.sheet(c[1], c[0], c[3], c[2], colour, 'matte');
  }
}

/** Two bull's horns that sweep out and up. */
function bull(k: Kit, [x, y, z]: XYZ, size: number): void {
  k.cyl(size * 0.17, size * 0.9, [x, y, z], '#4a3d33', 'iron', [0, 0, Math.PI / 2], 9);
  for (const s of [-1, 1]) {
    k.cyl(size * 0.2, size * 0.14, [x + s * size * 0.42, y, z], '#6d655e', 'metal', [0, 0, Math.PI / 2], 9);
    horn(k, [[x + s * size * 0.45, y, z], [x + s * size * 1.05, y + size * 0.06, z + size * 0.08], [x + s * size * 1.4, y + size * 0.45, z + size * 0.16], [x + s * size * 1.3, y + size * 0.95, z + size * 0.2]], size * 0.17, BONE);
  }
}

/** With the way to play that shows on it. */
export type Dressed = Outfit & { role?: Role };

/** Puts the gear on a car. This comes before the car itself, because whatever comes last flies out with the driver. */
export function dress(k: Kit, kind: VehicleKind, gear: Dressed, look: Livery): Kit {
  const mark = markOf(look);
  fitOut(k, kind, gear, mark);
  if (kind === 'bike') return dressBike(k, gear, mark);
  const fit = FIT[kind];
  if (gear.body === 'ram') ramPlate(k, fit.front, mark);
  else if (gear.front) front(k, gear.front, fit.front, mark);
  if (gear.sides) flanks(k, gear.sides, fit, mark);
  if (gear.top) roof(k, gear.top, fit, mark);
  if (gear.fury) rage(k, fit);
  const { at, size } = fit.trophy;
  if (gear.trophy === 'horns') bull(k, at, size);
  if (gear.trophy === 'skull') {
    k.box([size * 0.5, size * 0.5, size * 0.3], [at[0], at[1] - size * 0.2, at[2] - size * 0.2], '#3a3431', 'iron', [0, 0, 0], 0);
    skull(k, [at[0], at[1] + size * 0.3, at[2]], size, 1, BONE);
  }
  return k;
}

/** What only the furious ones have: a chain across the nose, one that drags behind each corner, long spikes low on the sides, and burning eyes in the grille. */
function rage(k: Kit, { front: f, side: s, hooks }: Fit): void {
  const y = f.y + f.h * 0.9;
  chain(k, [-f.w * 0.9, y, f.z + 0.12], [f.w * 0.9, y, f.z + 0.12], 0.22, 0.09, CHAIN);
  const [hx, hy, hz] = hooks[hooks.length - 1];
  for (const x of [-1, 1]) {
    chain(k, [x * hx * 0.8, hy - 0.25, hz - 0.25], [x * hx * 0.9, hy - 0.95, hz - 0.75], 0.1, 0.08, CHAIN);
    for (const t of [-0.42, 0, 0.42]) tooth(k, [x * s.x, s.y - s.tall * 0.55, s.z + t * s.long], 0.42, [0.35, 0, x * -1.35]);
    k.plate([0.3, 0.13, 0.05], [x * f.w * 0.46, y + 0.12, f.z - 0.06], '#120c0b', 'iron', [0, 0, x * 0.42]);
    k.box([0.24, 0.07, 0.04], [x * f.w * 0.46, y + 0.12, f.z - 0.02], '#ff2a0a', 'glow', [0, 0, x * 0.42], 0);
  }
}

function dressBike(k: Kit, gear: Outfit, mark: string): Kit {
  if (gear.sides === 'plates') {
    for (const x of [-1, 1]) {
      k.plate([0.03, 0.36, 0.5], [x * 0.24, 0.18, 0.2], BODY, 'iron', [0.2, 0, x * -0.1]);
      hazard(k, onSide(x, [0.262, 0.18, 0.2], 0.1), 0.4, 0.26, mark, 2, -x);
      for (const dz of [0.04, 0.36]) spike(k, [x * 0.25, 0.32, dz], 0.16, [0, 0, x * -1.2]);
    }
  } else if (gear.sides === 'chains') {
    for (const x of [-1, 1]) {
      chain(k, [x * 0.16, 0.6, 0.4], [x * 0.24, 0.0, 0.1], 0.1, 0.055, CHAIN);
      chain(k, [x * 0.2, 0.52, 0.3], [x * 0.22, 0.42, -0.5], 0.28, 0.055, CHAIN);
      chain(k, [x * 0.16, 0.58, -0.66], [x * 0.18, 0.2, -0.7], 0, 0.055, CHAIN);
    }
  }
  if (gear.fury) {
    for (const x of [-1, 1]) {
      chain(k, [x * 0.2, 0.4, -0.6], [x * 0.24, -0.15, -1.05], 0.08, 0.055, CHAIN);
      for (const z of [-0.25, 0.1]) tooth(k, [x * 0.2, 0.1, z], 0.3, [0.3, 0, x * -1.3]);
    }
  }
  if (gear.top === 'flag') flag(k, [0, 0.68, -1.0], 1.35, mark);
  else if (gear.top) {
    // Along the tail, where the bike has nothing but a small light.
    for (let i = 0; i < 3; i++) {
      const [y, z] = [0.68 + i * 0.03, -0.76 - i * 0.18];
      for (const x of [-1, 1]) {
        if (gear.top === 'spikes') tooth(k, [x * 0.09, y, z], 0.2, [-0.4, 0, x * -0.6]);
        else horn(k, [[x * 0.08, y, z], [x * 0.18, y + 0.16, z - 0.04], [x * 0.2, y + 0.24, z - 0.2]], 0.045, '#4a3d33');
      }
    }
  }
  return k;
}

/** What turns with the handlebars of a bike. The middle of the front wheel is at zero. */
export function dressFork(k: Kit, gear: Gear, look: Livery): Kit {
  const mark = markOf(look);
  if (gear.body === 'ram') ramPlate(k, { y: 0.72, z: -0.02, w: 0.3, h: 0.3 }, mark);
  else if (gear.front === 'bar') {
    // A square shield round the lamp.
    for (const y of [0.74, 1.12]) k.plate([0.6, 0.12, 0.05], [0, y, -0.1], BODY, 'iron', [-0.1, 0, 0]);
    for (const x of [-1, 1]) {
      k.plate([0.13, 0.46, 0.05], [x * 0.25, 0.93, -0.11], mark, 'paint', [-0.1, 0, 0]);
      tooth(k, [x * 0.25, 1.16, -0.12], 0.22, [0.2, 0, x * -0.2]);
      tooth(k, [x * 0.28, 0.93, -0.08], 0.2, [Math.PI / 2, 0, x * -0.3]);
    }
    tooth(k, [0, 1.16, -0.12], 0.26, [0.2, 0, 0]);
  } else if (gear.front === 'wedge') {
    for (const x of [-1, 1]) {
      k.plate([0.36, 0.34, 0.035], [x * 0.16, 0.6, 0.02], BODY, 'iron', [-0.25, x * 0.7, 0]);
      hazard(k, mat([x * 0.17, 0.6, 0.045], [-0.25, x * 0.7, 0]), 0.28, 0.24, mark, 2, x);
    }
    for (const [y, long] of [[0.5, 0.34], [0.68, 0.26]]) tooth(k, [0, y, 0.12], long, [Math.PI / 2 - 0.1, 0, 0]);
  } else if (gear.front === 'plough') {
    k.plate([0.72, 0.34, 0.04], [0, 0.64, 0.06], IRON, 'iron', [-0.35, 0, 0]);
    hazard(k, mat([0, 0.64, 0.09], [-0.35, 0, 0]), 0.64, 0.28, mark, 3);
    for (const x of [-0.3, -0.1, 0.1, 0.3]) tooth(k, [x, 0.8, 0.0], 0.17, [0.3, 0, x * -0.6]);
  }
  if (gear.trophy === 'skull') skull(k, [0, 1.0, 0.02], 0.4, 1, BONE);
  if (gear.trophy === 'horns') bull(k, [0, 1.12, -0.14], 0.26);
  return k;
}

/**
 * Where the parts of the bike go on the other bikes. What turns with the handlebars moves up and forwards by this much: the shield that their face
 * looks through, the other things in front, the ram and the trophy. What is on the sides stands `wide` times as far out, and moves too, and what is on the tail also leans back.
 */
const MOVED: Record<RideName, Record<'bar' | 'nose' | 'ram' | 'trophy' | 'plates' | 'chains', [up: number, ahead: number]> & { wide: number; tail: XYZ; flag: XYZ }> = {
  superbike: { bar: [-0.2, 0.12], nose: [-0.02, 0.3], ram: [-0.1, 0.24], trophy: [-0.1, -0.08], wide: 1.28, plates: [-0.14, 0.02], chains: [-0.14, 0.02], tail: [-0.1, 0, 0.42], flag: [0, 0.7, -1.02] },
  warhog: { bar: [-0.16, 0.16], nose: [-0.06, 0.1], ram: [-0.1, 0.06], trophy: [-0.1, 0.04], wide: 1.5, plates: [0.22, 0], chains: [0, 0], tail: [-0.27, -0.08, -0.3], flag: [0, 0.3, -1.12] },
  hellhound: { bar: [-0.22, 0.2], nose: [-0.02, 0.36], ram: [-0.1, 0.3], trophy: [-0.12, 0], wide: 1.42, plates: [-0.12, -0.04], chains: [-0.1, 0], tail: [-0.2, 0.06, 0.55], flag: [0, 0.66, -1.08] },
};

/** The same for the other bikes. */
export function dressRide(k: Kit, on: RideName, gear: Dressed, look: Livery): Kit {
  const { wide, plates, chains, tail, flag: at } = MOVED[on];
  const mark = markOf(look);
  fitOut(k, on, gear, mark);
  const [y, z] = gear.sides === 'plates' ? plates : chains;
  k.placed(mat([0, y, z]).scale(new THREE.Vector3(wide, 1, 1)), () => dressBike(k, { sides: gear.sides, fury: gear.fury }, mark));
  if (gear.top === 'flag') flag(k, at, 1.35, mark);
  // The tail leans back round its front end.
  else if (gear.top) k.placed(mat([0, 0.68 + tail[0], -0.76 + tail[1]], [tail[2], 0, 0]).multiply(mat([0, -0.68, 0.76])), () => dressBike(k, { top: gear.top }, mark));
  return k;
}

/** What turns with their handlebars. The middle of the front wheel is at zero. */
export function dressRideFork(k: Kit, on: RideName, { front: what, body, trophy }: Outfit, look: Livery): Kit {
  const moved = MOVED[on];
  const put = ([y, z]: [number, number], gear: Outfit): Kit => k.placed(mat([0, y, z]), () => dressFork(k, gear, look));
  put(moved[body === 'ram' ? 'ram' : what === 'bar' ? 'bar' : 'nose'], { front: what, body });
  return put(moved.trophy, { trophy });
}

/** The same for the chopper. What fits on its long mudguard and between its pipes is another set, and nothing on it is small. */
export function dressChopper(k: Kit, gear: Dressed, look: Livery): Kit {
  const mark = markOf(look);
  fitOut(k, 'chopper', gear, mark);
  for (const x of [-1, 1]) {
    if (gear.sides === 'plates') {
      k.plate([0.03, 0.34, 0.6], [x * 0.3, 0.16, 0.12], BODY, 'iron', [0.1, 0, x * -0.1]);
      hazard(k, onSide(x, [0.322, 0.16, 0.12], 0.1), 0.48, 0.24, mark, 2, -x);
      for (const dz of [-0.08, 0.32]) spike(k, [x * 0.31, 0.28, dz], 0.18, [0, 0, x * -1.2]);
    } else if (gear.sides === 'chains') {
      chain(k, [x * 0.12, 0.7, 0.44], [x * 0.24, 0.24, -0.42], 0.2, 0.055, CHAIN);
      chain(k, [x * 0.2, 0.5, -1.0], [x * 0.32, -0.05, -1.36], 0.12, 0.055, CHAIN);
    }
    if (gear.fury) {
      chain(k, [x * 0.3, -0.12, -1.4], [x * 0.36, -0.55, -1.75], 0.06, 0.055, CHAIN);
      for (const z of [0, 0.3]) spike(k, [x * 0.2, -0.3, z], 0.26, [0.2, 0, x * -1.35]);
    }
    if (gear.top === 'spikes' || gear.top === 'claws') for (const t of [-1.2, -0.85, -0.5, -0.15]) {
      const [y, z] = [REAR.y + Math.cos(t) * (REAR.r + 0.1), REAR.z + Math.sin(t) * (REAR.r + 0.1)];
      if (gear.top === 'spikes') spike(k, [x * 0.14, y, z], 0.22, [t, 0, x * -0.45]);
      else horn(k, [[x * 0.16, y, z], [x * 0.27, y + 0.17, z - 0.04], [x * 0.29, y + 0.25, z - 0.2]], 0.05, '#4a3d33');
    }
  }
  // From the top of the backrest.
  if (gear.top === 'flag') flag(k, [0, 1.16, -1.16], 1.1, mark);
  return k;
}

/** What turns with its handlebars. The middle of the front wheel is at zero. */
export function dressChopperFork(k: Kit, gear: Outfit, look: Livery): Kit {
  const mark = markOf(look);
  if (gear.body === 'ram') ramPlate(k, { y: 0.74, z: -0.5, w: 0.3, h: 0.3 }, mark);
  else if (gear.front === 'bar') {
    for (const y of [0.76, 1.16]) k.plate([0.6, 0.1, 0.05], [0, y, -0.66], BODY, 'iron', [-0.1, 0, 0]);
    for (const x of [-1, 1]) {
      k.plate([0.13, 0.46, 0.05], [x * 0.25, 0.96, -0.67], mark, 'paint', [-0.1, 0, 0]);
      tooth(k, [x * 0.28, 0.96, -0.64], 0.2, [Math.PI / 2, 0, x * -0.3]);
    }
  } else if (gear.front === 'wedge') {
    for (const x of [-1, 1]) {
      k.plate([0.36, 0.34, 0.035], [x * 0.16, 0.66, -0.36], BODY, 'iron', [-0.5, x * 0.7, 0]);
      hazard(k, mat([x * 0.17, 0.665, -0.335], [-0.5, x * 0.7, 0]), 0.28, 0.24, mark, 2, x);
    }
    for (const [y, long] of [[0.58, 0.34], [0.76, 0.26]]) tooth(k, [0, y, -0.26 - (y - 0.58) * 0.5], long, [Math.PI / 2 - 0.4, 0, 0]);
  } else if (gear.front === 'plough') {
    k.plate([0.76, 0.36, 0.04], [0, 0.68, -0.38], IRON, 'iron', [-0.5, 0, 0]);
    hazard(k, mat([0, 0.68, -0.35], [-0.5, 0, 0]), 0.68, 0.3, mark, 3);
    for (const x of [-0.3, -0.1, 0.1, 0.3]) tooth(k, [x, 0.84, -0.46], 0.17, [0.1, 0, x * -0.6]);
  }
  for (const x of [-1, 1]) {
    if (gear.sides === 'chains') chain(k, [x * 0.17, 0.92, -0.86], [x * 0.17, 0.2, -0.16], 0.12, 0.05, CHAIN);
    if (gear.trophy === 'horns') horn(k, [[x * 0.08, 0.98, -0.72], [x * 0.34, 0.96, -0.62], [x * 0.56, 1.14, -0.52], [x * 0.52, 1.44, -0.38]], 0.075, BONE);
    if (gear.fury) for (const t of [-0.95, -0.5, -0.05]) spike(k, [x * 0.06, Math.cos(t) * 0.52, Math.sin(t) * 0.52], 0.16, [t, 0, x * -0.35]);
  }
  // The furious ones have both.
  if (gear.trophy === 'skull' || gear.fury) skull(k, gear.front ? [0, 1.0, -0.5] : [0, 0.62, -0.38], 0.34, 1, BONE);
  return k;
}

/** A blade that is bolted to the outside of a wheel and turns with it. `side` is 1 for the left and -1 for the right. */
export function saw(k: Kit, kind: VehicleKind, side: number): Kit {
  const R = wheelOf(kind);
  const x = side * ({ jeep: 0.24, bike: 0.13, buggy: 0.26, truck: 0.35, tanker: 0.35 }[kind]);
  const r = R * (kind === 'bike' ? 0.52 : 0.66);
  const n = 14;
  const shape = new THREE.Shape();
  for (let i = 0; i < n; i++) {
    const at = (t: number, far: number): [number, number] => [Math.cos(((i + t) / n) * Math.PI * 2) * far, Math.sin(((i + t) / n) * Math.PI * 2) * far];
    if (i) shape.lineTo(...at(0, r * 0.8));
    else shape.moveTo(...at(0, r * 0.8));
    shape.lineTo(...at(0.25, r));
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.03, bevelEnabled: false }).translate(0, 0, -0.015).rotateY(Math.PI / 2);
  k.add(g, '#b9b4ad', 'metal', mat([x, 0, 0]));
  k.cyl(r * 0.45, 0.07, [x, 0, 0], IRON, 'iron', [0, 0, Math.PI / 2], 12);
  tooth(k, [x + side * 0.02, 0, 0], R * 0.36, [0, 0, side * -Math.PI / 2]);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    bolt(k, [x + side * 0.03, Math.cos(a) * r * 0.33, Math.sin(a) * r * 0.33], 0.03, [0, 0, Math.PI / 2]);
  }
  return k;
}
