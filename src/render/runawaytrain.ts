import * as THREE from 'three';
import { clamp, noise, rng, smoothstep } from '../sim/noise';
import type { Race } from '../sim/race';
import { type Car, TRAIN } from '../sim/railway';
import type { Track } from '../sim/track';
import { v3, type V3 } from '../sim/vec';
import { Cloth, joined, one } from './carnivalkit';
import { sheet as coloured } from './coastkit';
import type { Particles } from './fx';
import { dusty, TONE } from './runawaykit';

const { PI, sin, cos, abs, random } = Math;
/** What follows the engine. The last one is where the crew sleeps. */
type Kind = 'engine' | 'coal' | 'box' | 'tank' | 'flat' | 'caboose';
const ORDER_OF: Kind[] = ['engine', 'coal', 'box', 'tank', 'coal', 'flat', 'box', 'box', 'coal', 'tank', 'tank', 'box', 'flat', 'coal', 'box', 'caboose'];
const kindOf = (k: number): Kind => ORDER_OF[Math.min(k, ORDER_OF.length - 1)];
/** Faded paint. */
const PAINT = ['#b5432b', '#d79a2f', '#3f8b8d', '#7f8a46', '#b5432b', '#c9b58c', '#4c7299', '#d79a2f'];
/** The wheels that drive the engine: where they are along it, how big, and how far their pins are from their middle. */
const WHEEL = { at: [2.55, 0.55, -1.45], r: 0.92, pin: 0.42, side: 0.98 };

/** A sheet that takes the colour of the cloth. */
function sheet(...from: Parameters<typeof coloured>): THREE.BufferGeometry {
  const g = coloured(...from);
  g.deleteAttribute('color');
  return g;
}

/** What is below every car: a frame, two bogies with four wheels each, and hooks. */
function frame(k: Cloth, colour = '#3b3230'): Cloth {
  k.box([2.5, 0.34, 11.7], [0, 1.02, 0], colour).box([0.42, 0.42, 12.9], [0, 0.92, 0], '#2a2525');
  for (const z of [-4.1, 4.1]) {
    for (const s of [-1, 1]) {
      k.box([0.16, 0.3, 2.7], [s * 1.12, 0.56, z], '#2e2928').box([0.2, 0.42, 0.7], [s * 1.14, 0.66, z], '#4a403c');
      for (const w of [-0.95, 0.95]) k.add(new THREE.CylinderGeometry(0.46, 0.46, 0.14, 12).rotateZ(PI / 2), '#59504c', 0, new THREE.Matrix4().makeTranslation(s * 0.85, 0.46, z + w)).add(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 8).rotateZ(PI / 2), '#8d8580', 0, new THREE.Matrix4().makeTranslation(s * 0.87, 0.46, z + w));
    }
  }
  return k;
}

/** An open car with sloping ends and a heap of coal. */
function coal(phone: boolean): THREE.BufferGeometry {
  const k = frame(new Cloth());
  for (const s of [-1, 1]) {
    k.box([0.12, 1.85, 11.6], [s * 1.5, 2.1, 0], '#ffffff', one()).box([0.26, 0.2, 11.8], [s * 1.53, 3.05, 0], '#d8d0c8', one());
    k.box([2.95, 1.85, 0.12], [0, 2.1, s * 5.75], '#ffffff', one()).box([3.2, 0.2, 0.24], [0, 3.05, s * 5.8], '#d8d0c8', one());
    for (let i = 0; i < 8; i++) k.box([0.13, 1.8, 0.2], [s * 1.6, 2.08, -5.1 + i * 1.457], '#c4bbb3', one());
    k.box([0.05, 0.5, 2.6], [s * 1.58, 2.3, 0], '#f2e6cc');
  }
  const [rows, cols] = phone ? [10, 4] : [22, 7];
  const heap = sheet(rows, cols, (i, j) => {
    const [z, x] = [(i / rows) * 2 - 1, (j / cols) * 2 - 1];
    const lump = noise(i * 1.7, j * 2.3) * 0.22;
    return [-x * 1.45, 2.75 + (1 - x * x) * (1 - z ** 6) * (0.75 + 0.3 * cos(z * 9)) + lump * (abs(x) < 1 ? 1 : 0), z * 5.68];
  }).toNonIndexed();
  heap.deleteAttribute('normal');
  heap.computeVertexNormals();
  return joined(k.add(heap, '#1a181d'));
}
/** A closed car of boards with a sliding door on each side and a walk on its roof. */
function box(): THREE.BufferGeometry {
  const k = frame(new Cloth());
  k.box([2.9, 2.55, 11.6], [0, 2.46, 0], '#ffffff', one());
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) if (abs(i - 4) > 0.5) k.box([0.12, 2.5, 0.15], [s * 1.47, 2.46, -5.6 + i * 1.4], '#cdc4bb', one());
    k.box([0.13, 2.3, 2.5], [s * 1.5, 2.36, 0], '#e9dccb', one());
    for (const t of [-1, 1]) k.box([0.08, 3.1, 0.15], [s * 1.58, 2.36, 0], '#b7aca2', one(), [t * 0.82, 0, 0]);
    k.box([0.1, 0.12, 5.6], [s * 1.52, 3.6, 1.2], '#3a3230').box([0.2, 0.16, 11.7], [s * 1.46, 1.24, 0], '#3a3230');
    k.box([0.06, 0.55, 2.1], [s * 1.49, 2.95, -3.55], '#f2e6cc');
    // The ladder at one end.
    for (let i = 0; i < 6; i++) k.box([0.05, 0.05, 0.5], [s * 1.6, 1.5 + i * 0.4, 5.2], '#2e2928');
  }
  // The roof is a low arch.
  const n = 6;
  const roof = sheet(1, n, (i, j) => { const a = (j / n) * 2 - 1; return [-a * 1.62, 3.74 + (1 - a * a) * 0.42, i ? 5.95 : -5.95]; }).toNonIndexed();
  k.add(roof, '#8e8a84');
  for (const s of [-1, 1]) k.box([2.9, 0.3, 0.1], [0, 3.8, s * 5.8], '#ffffff', one());
  return joined(k.box([0.62, 0.08, 11.6], [0, 4.23, 0], TONE.pale));
}
/** A long boiler with bands round it and a dome on top. */
function tank(phone: boolean): THREE.BufferGeometry {
  const k = frame(new Cloth());
  const seg = phone ? 12 : 20;
  const lie = new THREE.Matrix4().makeRotationX(PI / 2).setPosition(0, 2.62, 0);
  k.turned([[0, -5.75], [0.9, -5.6], [1.38, -5.15], [1.45, -4.8], [1.45, 4.8], [1.38, 5.15], [0.9, 5.6], [0, 5.75]].reverse() as [number, number][], seg, '#ffffff', '#ffffff', one(), false, 1, lie);
  for (const z of [-4.4, -1.6, 1.6, 4.4]) k.add(new THREE.CylinderGeometry(1.49, 1.49, 0.16, seg, 1, true), '#3a3230', 0, new THREE.Matrix4().makeRotationX(PI / 2).setPosition(0, 2.62, z));
  k.rod(0.62, [0, 3.8, 0], [0, 4.45, 0], '#ffffff', one(), 12).rod(0.7, [0, 4.42, 0], [0, 4.55, 0], '#3a3230', 0, 12);
  for (const s of [-1, 1]) {
    k.box([0.1, 0.06, 10.8], [s * 1.5, 3.1, 0], '#d8d0c8').box([0.3, 0.9, 0.5], [s * 1, 1.5, 4.2], '#3a3230').box([0.3, 0.9, 0.5], [s * 1, 1.5, -4.2], '#3a3230');
    k.rod(0.04, [s * 1.1, 1.3, 0.5], [s * 0.7, 4.2, 0.5], '#d8d0c8', 0, 4).rod(0.04, [s * 1.1, 1.3, -0.5], [s * 0.7, 4.2, -0.5], '#d8d0c8', 0, 4);
    k.box([0.04, 0.7, 2.5], [s * 1.46, 2.62, 2.95], '#f2e6cc');
  }
  return joined(k);
}
/** A flat car with a load of tree trunks between its stakes, and crates behind them. */
function flat(phone: boolean): THREE.BufferGeometry {
  const k = frame(new Cloth()).box([3, 0.2, 11.7], [0, 1.28, 0], '#ffffff', one());
  const r = rng(12);
  const rows = [[-1.02, -0.34, 0.34, 1.02], [-0.68, 0, 0.68], [-0.34, 0.34]];
  rows.forEach((list, j) => list.forEach((x) => {
    const [a, b] = [-0.9 - r() * 0.35, 5.3 + r() * 0.4];
    k.rod(0.335, [x, 1.72 + j * 0.58, a], [x, 1.72 + j * 0.58, b], ['#6e4a30', '#7d5638', '#5f3f2a'][Math.floor(r() * 3)], 0, phone ? 6 : 9);
    for (const z of [a - 0.01, b + 0.01]) k.rod(0.27, [x, 1.72 + j * 0.58, z - 0.01], [x, 1.72 + j * 0.58, z + 0.01], '#dcb383', 0, phone ? 6 : 9);
  }));
  for (const s of [-1, 1]) for (const z of [-0.3, 2.2, 4.7]) k.box([0.12, 1.9, 0.14], [s * 1.44, 2.2, z], '#3a3230');
  for (const z of [0.9, 3.6]) k.box([2.6, 0.05, 0.12], [0, 3.2, z], '#c9b58c');
  k.box([2.5, 1.8, 2], [0, 2.3, -4.55], '#a97b4d').box([2.2, 1.35, 1.7], [-0.1, 2.06, -2.45], '#c2935f');
  for (const x of [-1.2, 1.2]) k.box([0.14, 1.84, 2.06], [x, 2.3, -4.55], '#7d5638');
  for (const y of [1.5, 3.1]) k.box([2.56, 0.16, 2.06], [0, y, -4.55], '#7d5638');
  return joined(k);
}
/** The red car at the end, with windows, a high seat on its roof and two lamps behind. */
function caboose(): THREE.BufferGeometry {
  const k = frame(new Cloth()).box([2.8, 2.3, 9], [0, 2.4, 0], '#b8281b');
  k.box([3.2, 0.16, 11.6], [0, 3.62, 0], '#3a3230').box([2.3, 1, 2.6], [0, 4.1, 0.6], '#b8281b').box([2.7, 0.14, 3], [0, 4.65, 0.6], '#3a3230').box([3, 0.18, 11.7], [0, 1.28, 0], '#5b3b25');
  for (const s of [-1, 1]) {
    for (const z of [-3, -1, 1, 3]) k.box([0.06, 0.85, 0.95], [s * 1.4, 2.75, z], TONE.white).box([0.08, 0.65, 0.75], [s * 1.41, 2.75, z], '#2a3a42');
    k.box([0.06, 0.5, 1.9], [s * 1.16, 4.15, 0.6], '#2a3a42').box([0.05, 0.16, 8.9], [s * 1.41, 1.9, 0], TONE.yellow);
    for (const x of [-1.35, 1.35]) k.rod(0.05, [x, 1.3, s * 5.7], [x, 3.6, s * 5.7], TONE.yellow, 0, 5);
    k.rod(0.05, [-1.35, 2.3, s * 5.7], [1.35, 2.3, s * 5.7], TONE.yellow, 0, 5).box([0.34, 0.34, 0.2], [s * 1.1, 3.2, -5.75], '#ff2a12', 3);
  }
  return joined(k);
}

/** The engine: a long black boiler with bands of brass, a red cab and frame, and a red cow-catcher in front. */
function engine(phone: boolean): THREE.BufferGeometry {
  const k = new Cloth();
  const seg = phone ? 14 : 24;
  const lying = (z: number, y = 2.55): THREE.Matrix4 => new THREE.Matrix4().makeRotationX(PI / 2).setPosition(0, y, z);
  const drum = (r: number, z: number, long: number, colour: string, glow = 0, r2 = r): void => void k.add(new THREE.CylinderGeometry(r2, r, long, seg), colour, glow, lying(z));
  // The boiler, its smoke box and the round door in front.
  drum(1.16, 1.35, 6.3, '#1f1d21');
  drum(1.27, 4.55, 1.6, '#29262b');
  drum(1.2, 5.4, 0.12, '#38343a');
  drum(0.98, 5.48, 0.16, '#1f1d21', 0, 0.9);
  k.rod(0.16, [0, 2.55, 5.5], [0, 2.55, 5.68], TONE.brass, 0.15, 8).box([1.2, 0.09, 0.05], [0, 2.55, 5.58], TONE.brass, 0.1);
  for (const z of [3.7, 2.2, 0.7, -0.8]) drum(1.2, z, 0.13, TONE.brass, 0.12);
  // The frame, with a red edge that can be seen from far away.
  k.box([2.1, 0.42, 11.4], [0, 1.3, 0], '#262226');
  for (const s of [-1, 1]) {
    k.box([0.55, 0.12, 7.4], [s * 1.36, 1.72, 1.9], '#2c282c').box([0.08, 0.26, 7.5], [s * 1.64, 1.66, 1.9], TONE.red);
    // The cylinders with their bright lids.
    k.rod(0.48, [s * 1.32, 0.98, 3.75], [s * 1.32, 0.98, 5.05], '#29262b', 0, 14).rod(0.5, [s * 1.32, 0.98, 5.03], [s * 1.32, 0.98, 5.13], TONE.brass, 0.1, 14).rod(0.5, [s * 1.32, 0.98, 3.68], [s * 1.32, 0.98, 3.76], TONE.brass, 0.1, 14);
    k.rod(0.055, [s * 0.95, 3.35, 5.1], [s * 0.95, 3.35, -1.4], TONE.brass, 0.1, 5).rod(0.09, [s * 1.1, 2.9, 4.2], [s * 1.36, 1.7, 4.4], '#29262b', 0, 6);
    // Small wheels in front of the big ones and below the cab.
    for (const [z, r] of [[4.9, 0.46], [3.9, 0.46], [-3.3, 0.52], [-4.6, 0.52]]) k.add(new THREE.CylinderGeometry(r, r, 0.16, 14).rotateZ(PI / 2), '#8f1f14', 0, new THREE.Matrix4().makeTranslation(s * 0.84, r, z)).add(new THREE.CylinderGeometry(r * 0.4, r * 0.4, 0.22, 10).rotateZ(PI / 2), TONE.brass, 0, new THREE.Matrix4().makeTranslation(s * 0.86, r, z));
  }
  // A tall chimney that opens at the top, two domes, a bell and a whistle.
  k.turned([[0.62, 3.6], [0.38, 3.85], [0.36, 4.45], [0.72, 5.15], [0.74, 5.28], [0.6, 5.28], [0.42, 4.8], [0, 4.75]], seg, '#232024', '#232024', 0, false, 1, new THREE.Matrix4().makeTranslation(0, 0, 4.45));
  k.add(new THREE.TorusGeometry(0.72, 0.075, 6, seg).rotateX(PI / 2), TONE.brass, 0.12, new THREE.Matrix4().makeTranslation(0, 5.2, 4.45));
  for (const [z, r] of [[2.75, 0.56], [0.15, 0.6]]) k.turned([[r, 3.5], [r, 4], [r * 0.8, 4.28], [r * 0.4, 4.42], [0, 4.46]], seg, TONE.brass, TONE.brass, 0.1, false, 1, new THREE.Matrix4().makeTranslation(0, 0, z));
  k.box([0.7, 0.07, 0.07], [0, 4.35, 1.45], '#29262b').turned([[0.27, 3.88], [0.2, 4.05], [0.1, 4.26], [0, 4.3]], 12, TONE.brass, TONE.brass, 0.12, false, 1, new THREE.Matrix4().makeTranslation(0, 0, 1.45));
  for (const x of [-0.32, 0.32]) k.box([0.07, 0.8, 0.07], [x, 4, 1.45], '#29262b');
  k.rod(0.07, [0.3, 3.6, -0.75], [0.3, 4.35, -0.75], TONE.brass, 0.12, 6);
  // The lamp on the smoke box shines at noon as well.
  k.box([0.75, 0.75, 0.6], [0, 4.1, 5.32], TONE.red).add(new THREE.CylinderGeometry(0.3, 0.3, 0.12, 14).rotateX(PI / 2), '#fff2c0', 4, new THREE.Matrix4().makeTranslation(0, 4.1, 5.66)).box([0.86, 0.1, 0.7], [0, 4.5, 5.32], TONE.brass, 0.1);
  // The cow-catcher: slanted bars that meet in the middle.
  for (let i = -6; i <= 6; i++) k.rod(0.075, [i * 0.235, 1.3, 5.62], [i * 0.29, 0.13, 6.62 - abs(i) * 0.115], i % 2 ? '#e8402c' : TONE.red, 0.05, 5);
  k.box([3.1, 0.34, 0.3], [0, 1.38, 5.6], TONE.red);
  for (const s of [-1, 1]) k.box([1.92, 0.14, 0.14], [s * 0.87, 0.16, 6.27], TONE.red, 0.05, [0, s * 0.38, 0]).box([0.5, 0.22, 0.05], [s * 1.1, 1.38, 5.77], TONE.white);
  // The cab, with windows on all sides, and a roof that reaches over the coal behind it.
  k.box([3, 0.14, 7.6], [0, 1.58, -3.7], '#29262b');
  for (const s of [-1, 1]) {
    k.box([0.1, 1.15, 2.5], [s * 1.45, 2.2, -2.75], TONE.red).box([0.1, 0.42, 2.5], [s * 1.45, 3.92, -2.75], TONE.red);
    for (const z of [-1.58, -2.75, -3.92]) k.box([0.12, 1.2, 0.16], [s * 1.45, 3.2, z], TONE.red);
    k.box([0.05, 0.12, 2.5], [s * 1.51, 2.72, -2.75], TONE.brass, 0.1).box([0.05, 0.6, 1.5], [s * 1.51, 2.15, -2.75], '#f0c04a', 0.05);
  }
  k.box([2.9, 1.15, 0.1], [0, 2.2, -1.52], TONE.red).box([2.9, 0.42, 0.1], [0, 3.92, -1.52], TONE.red).box([2.8, 1.5, 0.08], [0, 2.4, -1.6], '#171416');
  const roof = sheet(1, 8, (i, j) => { const a = (j / 8) * 2 - 1; return [-a * 1.72, 4.1 + (1 - a * a) * 0.5, i ? -1.2 : -4.5]; }).toNonIndexed();
  k.add(roof, '#29262b').box([3.44, 0.12, 0.1], [0, 4.1, -1.2], TONE.brass, 0.1);
  // The coal that it burns.
  k.box([2.9, 1.7, 2.1], [0, 2.4, -5.1], '#232024').box([3, 0.16, 2.2], [0, 3.25, -5.1], TONE.red);
  const heap = new THREE.IcosahedronGeometry(1, 1);
  k.add(heap, '#17151a', 0, new THREE.Matrix4().makeScale(1.35, 0.55, 0.95).setPosition(0, 3.25, -5.1));
  return joined(k);
}
/** One big wheel with spokes and a pin, seen from the left of the engine. */
function driver(phone: boolean): THREE.BufferGeometry {
  const { r, pin } = WHEEL;
  const k = new Cloth();
  const side = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.rotateZ(PI / 2);
  k.add(new THREE.TorusGeometry(r - 0.07, 0.085, 6, phone ? 16 : 26).rotateY(PI / 2), '#b9b4ae');
  k.add(side(new THREE.CylinderGeometry(r - 0.1, r - 0.1, 0.07, phone ? 14 : 22)), '#7a1910').add(side(new THREE.CylinderGeometry(0.2, 0.2, 0.26, 10)), TONE.brass, 0.05);
  for (let i = 0; i < 8; i++) k.box([0.13, r * 0.85, 0.11], [0, (cos((i / 8) * 2 * PI) * r) / 2.1, (sin((i / 8) * 2 * PI) * r) / 2.1], TONE.red, 0.04, [(i / 8) * 2 * PI, 0, 0]);
  // A weight across from the pin.
  k.box([0.15, 0.34, 0.95], [0, -r * 0.6, 0], '#c62b1c').add(side(new THREE.CylinderGeometry(0.09, 0.09, 0.36, 8)), '#d9d4ce', 0, new THREE.Matrix4().makeTranslation(0.12, pin, 0));
  return joined(k);
}
/** The bar that joins the big wheels, and the one that pushes them. */
function rod(): THREE.BufferGeometry {
  const long = WHEEL.at[0] - WHEEL.at[2];
  const k = new Cloth().box([0.09, 0.2, long + 0.4], [0, 0, 0], '#cfd2d2');
  for (const z of WHEEL.at) k.add(new THREE.CylinderGeometry(0.17, 0.17, 0.14, 10).rotateZ(PI / 2), TONE.brass, 0.08, new THREE.Matrix4().makeTranslation(0, 0, z - WHEEL.at[1]));
  return joined(k);
}

/** How a car stands now: where it is, which way it points, and how it leans. A car that has left the rails lies on the ground as that is there. */
function pose(c: Car, track: Track, m: THREE.Matrix4): THREE.Matrix4 {
  const yaw = Math.atan2(c.tx, c.tz);
  m.makeRotationY(yaw);
  if (!c.off || c.tip < 0.001) return m.setPosition(c.x, c.y, c.z);
  const at = (d: number): number => track.floorAt(c.x + c.tx * d, c.y + 3, c.z + c.tz * d);
  const [front, back] = [at(5), at(-5)];
  const roll = (c.k % 2 ? 1 : -1) * c.tip * (c.k ? 0.30 : 0.24);
  turned.makeRotationX(-Math.atan2(front - back, 10) * c.tip);
  m.multiply(turned).multiply(turned.makeRotationZ(roll));
  // It lies on the wheels of one side, a little dug in.
  return m.setPosition(c.x, c.y + (Math.max((front + back) / 2, at(0)) - c.y) * smoothstep(0, 0.2, c.tip) + abs(sin(roll)) * 1.15 - c.tip * 0.22, c.z);
}
const turned = new THREE.Matrix4();

/** The whole train: one instanced mesh for each kind of car, and the wheels and the rods of the engine. */
export class TrainModel {
  readonly add: THREE.InstancedMesh[] = [];
  private readonly kinds = new Map<Kind, THREE.InstancedMesh>();
  private readonly wheels: THREE.InstancedMesh;
  private readonly rods: THREE.InstancedMesh;
  /** Where the engine is, for everybody who has to know how far away it is. */
  readonly at = new THREE.Vector3(0, -999, 0);
  private readonly m = new THREE.Matrix4();
  private readonly n = new THREE.Matrix4();
  private last = -1;
  private crash = 0;

  constructor(private readonly track: Track, private readonly phone: boolean) {
    const [cars, metal] = [dusty({ both: true, rough: 0.72, dust: 0.5 }), dusty({ both: true, rough: 0.36, metal: 0.25, dust: 0.22 })];
    for (const m of [cars, metal]) m.shadowSide = THREE.DoubleSide;
    const shapes: Record<Kind, () => THREE.BufferGeometry> = { engine: () => engine(phone), coal: () => coal(phone), box, tank: () => tank(phone), flat: () => flat(phone), caboose };
    for (const kind of new Set(ORDER_OF)) this.kinds.set(kind, this.make(shapes[kind](), kind === 'engine' ? metal : cars, ORDER_OF.filter((k) => k === kind).length));
    this.wheels = this.make(driver(phone), metal, 6);
    this.rods = this.make(rod(), metal, 2);
  }

  private make(geo: THREE.BufferGeometry, mat: THREE.Material, n: number): THREE.InstancedMesh {
    for (const name of ['aOne', 'aTwo']) geo.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3));
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // The cars are all over the land, so the batch as a whole says little about what can be seen.
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.add.push(mesh);
    return mesh;
  }

  /** Puts everything where it is at this moment of the race. */
  draw(time: number, race: Race | null, fx: Particles, eye: THREE.Vector3): void {
    const { railway } = race ?? {};
    for (const m of this.add) m.visible = !!railway;
    if (!railway) return void this.at.set(0, -999, 0);
    const { times, jumps } = railway;
    const cars = times.cars(time, jumps);
    const dt = this.last < 0 || time < this.last || time - this.last > 0.25 ? 0 : time - this.last;
    const was = this.last;
    this.last = time;
    const count = new Map<Kind, number>();
    let head: Car | null = null;
    for (const c of cars) {
      const kind = kindOf(c.k);
      const i = count.get(kind) ?? 0;
      count.set(kind, i + 1);
      this.kinds.get(kind)!.setMatrixAt(i, pose(c, this.track, this.m));
      if (c.k === 0) head = c;
    }
    const near = (kind: Kind): boolean => cars.some((c) => kindOf(c.k) === kind && (c.x - eye.x) ** 2 + (c.z - eye.z) ** 2 < 130 ** 2);
    for (const [kind, mesh] of this.kinds) {
      mesh.count = count.get(kind) ?? 0;
      mesh.instanceMatrix.needsUpdate = true;
      // Shadows are only drawn near the camera, so a train that is far away needs none.
      mesh.castShadow = near(kind);
    }
    this.wheels.castShadow = this.rods.castShadow = near('engine');
    this.paint(cars);
    this.wheels.count = this.rods.count = 0;
    if (!head) {
      this.at.set(0, -999, 0);
    } else {
      this.at.set(head.x, head.y, head.z);
      this.running(head, jumps === null ? time : Math.min(time, jumps + 1.6));
      if (dt > 0) this.smoke(head, times.pace(time), dt, fx, eye, jumps !== null && time > jumps);
    }
    if (dt > 0) this.sparks(cars, time, was, jumps, dt, fx, eye);
  }

  private readonly shown = new Map<Kind, string>();
  /** Gives every car its colour. While some of them are in the mountain, the others move up in the batch. */
  private paint(cars: Car[]): void {
    const by = new Map<Kind, number[]>();
    for (const c of cars) by.set(kindOf(c.k), [...by.get(kindOf(c.k)) ?? [], c.k]);
    const colour = new THREE.Color();
    for (const [kind, list] of by) {
      const key = list.join();
      if (this.shown.get(kind) === key) continue;
      this.shown.set(kind, key);
      const tint = this.kinds.get(kind)!.geometry.attributes.aOne as THREE.InstancedBufferAttribute;
      list.forEach((k, i) => tint.setXYZ(i, ...(colour.set(kind === 'coal' ? ['#7b3f2c', '#4d5a61', '#8a6a3c'][k % 3] : PAINT[(k * 3) % PAINT.length]).toArray() as [number, number, number])));
      tint.needsUpdate = true;
    }
  }

  /** The big wheels turn as far as the engine goes, and the rods go round with their pins. */
  private running(head: Car, time: number): void {
    const far = TRAIN.pace * time + (TRAIN.more * time * time) / 2;
    const turn = far / WHEEL.r;
    pose(head, this.track, this.m);
    for (const s of [0, 1]) {
      const side = s ? 1 : -1;
      // The two sides are a quarter of a turn apart.
      const a = turn + (s * PI) / 2;
      WHEEL.at.forEach((z, i) => {
        this.n.makeRotationX(a);
        if (!s) this.n.multiply(turned.makeRotationY(PI));
        this.wheels.setMatrixAt(s * 3 + i, this.n.setPosition(side * WHEEL.side, WHEEL.r, z).premultiply(this.m));
      });
      this.rods.setMatrixAt(s, this.n.makeTranslation(side * (WHEEL.side + 0.27), WHEEL.r + cos(a) * WHEEL.pin, WHEEL.at[1] + sin(a) * WHEEL.pin).premultiply(this.m));
    }
    this.wheels.count = 6;
    this.rods.count = 2;
    this.wheels.instanceMatrix.needsUpdate = this.rods.instanceMatrix.needsUpdate = true;
  }

  private puff = 0;
  /** Thick puffs, one with each stroke. They shoot up high above the road before they spread, and are gone before the last car is there. */
  private smoke(head: Car, pace: number, dt: number, fx: Particles, eye: THREE.Vector3, wrecked: boolean): void {
    const far = Math.hypot(eye.x - head.x, eye.z - head.z);
    if (far > 330 || abs(head.x) > 478 || wrecked) return;
    const few = this.phone ? 0.5 : 1;
    this.puff += dt * (14 + pace * 0.5) * few;
    const [vx, vz] = [head.vx, head.vz];
    for (; this.puff > 1; this.puff--) {
      const at = v3(head.x + head.tx * 4.45, head.y + 5.5, head.z + head.tz * 4.45);
      const t = random();
      fx.emit(at, v3(vx * 0.62, 10 + random() * 3, vz * 0.62), { colour: t < 0.35 ? '#4b4442' : t < 0.7 ? '#7f7672' : '#d8d0c8', size: 2.1, life: 2.4, alpha: 0.74, grow: 2.2, spread: 0.7 });
    }
    if (random() < dt * 5 * few) for (const s of [-1, 1]) fx.emit(v3(head.x + head.tx * 4.9 - head.tz * s * 1.6, head.y + 0.8, head.z + head.tz * 4.9 + head.tx * s * 1.6), v3(vx * 0.8 - head.tz * s * 4, 0.6, vz * 0.8 + head.tx * s * 4), { colour: '#f4f0ea', size: 0.7, life: 0.7, alpha: 0.5, grow: 2.6 });
  }

  /** Dust and sparks: a few from the wheels of a train that is too fast, and a lot from one that has left the rails. */
  private sparks(cars: Car[], time: number, was: number, jumps: number | null, dt: number, fx: Particles, eye: THREE.Vector3): void {
    const few = this.phone ? 0.45 : 1;
    const times = (rate: number): number => Math.floor(rate * dt * few + random());
    const any = (n: number): number => (random() - 0.5) * 2 * n;
    const near = (c: { x: number; z: number }, far: number): boolean => (c.x - eye.x) ** 2 + (c.z - eye.z) ** 2 < far * far;
    const age = jumps === null ? -1 : time - jumps;
    if (age < 0) {
      this.crash = 0;
      const fast = smoothstep(23, 29, Math.hypot(cars[0]?.vx ?? 0, cars[0]?.vz ?? 0));
      for (const c of cars) if (near(c, 95) && abs(c.x) < 490) {
        const s = random() < 0.5 ? -1 : 1;
        const z = any(5);
        const at = v3(c.x + c.tx * z - c.tz * s * 0.95, c.y + 0.12, c.z + c.tz * z + c.tx * s * 0.95);
        if (fast > 0) for (let i = times(16 * fast); i > 0; i--) fx.emit(at, v3(c.vx * 0.55 - c.tz * s * 3, 1.5 + random() * 2.5, c.vz * 0.55 + c.tx * s * 3), { kind: 'glow', colour: random() < 0.5 ? '#ffd05a' : '#ff9a2e', size: 0.17, life: 0.45, alpha: 1, gravity: 12, grow: 0, spread: 1.4 });
        for (let i = times(1.6); i > 0; i--) fx.emit(at, v3(c.vx * 0.3 - c.tz * s * 2, 0.8, c.vz * 0.3 + c.tx * s * 2), { colour: '#e0a176', size: 1.2, life: 1.2, alpha: 0.28, grow: 2.4 });
      }
      return;
    }
    const first = was < jumps! && this.crash === 0;
    this.crash = 1;
    for (const c of cars) {
      if (!c.off || !near(c, 300)) continue;
      const v = Math.hypot(c.vx, c.vz);
      const side = (o: number, z: number, y: number): V3 => v3(c.x + c.tx * z - c.tz * o, this.track.floorAt(c.x, c.y + 3, c.z) + y, c.z + c.tz * z + c.tx * o);
      if (first) fx.burst(side(0, 5, 1), Math.round(30 * few), 12, 9, { kind: 'glow', colour: '#ffc04a', size: 0.4, life: 1, alpha: 1, gravity: 12, grow: -0.2 });
      if (v > 1.5) {
        // They plough through the road. The dust goes out to the sides, so that people still see where the cars are.
        const much = clamp(v / 20, 0.2, 1.3);
        for (let i = times(52 * much); i > 0; i--) { const s = random() < 0.5 ? -1 : 1; fx.emit(side(s * 1.7, any(6), 0.4), v3(c.vx * 0.35 - c.tz * s * (4 + random() * 5), 1.6 + random() * 2.6, c.vz * 0.35 + c.tx * s * (4 + random() * 5)), { colour: random() < 0.5 ? '#e8b487' : '#c98256', size: 2.7, life: 2, alpha: 0.55, grow: 2.2 }); }
        for (let i = times(110 * much); i > 0; i--) { const s = random() < 0.5 ? -1 : 1; fx.emit(side(s * 1.4, any(6), 0.3), v3(c.vx * 0.7 - c.tz * s * random() * 7, 2 + random() * 6, c.vz * 0.7 + c.tx * s * random() * 7), { kind: 'glow', colour: random() < 0.5 ? '#ffd05a' : '#ff8a22', size: 0.42, life: 0.9, alpha: 1, gravity: 12, grow: -0.2 }); }
        for (let i = times(26 * much); i > 0; i--) fx.emit(side(any(1.6), 5 - random() * 11, 1.4), v3(c.vx * 0.8 + any(4), 4 + random() * 6, c.vz * 0.8 + any(4)), { kind: 'drop', colour: random() < 0.5 ? '#26232a' : '#6e4a30', size: 0.42, life: 1.4, alpha: 1, gravity: 13, grow: 0 });
        continue;
      }
      if (c.k) {
        if (near(c, 150)) for (let i = times(1.8); i > 0; i--) fx.emit(side(any(1), any(4), 3), v3(0, 1.6, 0), { colour: '#8d857e', size: 1.1, life: 2, alpha: 0.28, grow: 2 });
        continue;
      }
      // The engine burns. Its smoke stands straight up, so that everybody sees from afar where it lies, and the road stays clear.
      for (let i = times(12); i > 0; i--) fx.emit(side(any(0.8), any(4), 3 + random()), v3(any(0.4), 8 + random() * 3, any(0.4)), { colour: random() < 0.7 ? '#2a2422' : '#57504c', size: 2.6, life: 3, alpha: 0.6, grow: 2.2, spread: 0.6 });
      if (near(c, 170)) {
        for (let i = times(26); i > 0; i--) fx.emit(side(any(1.1), any(4.6), 2.2 + random() * 1.5), v3(any(0.5), 3.4, any(0.5)), { kind: 'glow', colour: random() < 0.6 ? '#ff6a14' : '#ffb63a', size: 1.9, life: 0.5, alpha: 0.9, grow: -0.6, spread: 0.6 });
        for (let i = times(5); i > 0; i--) fx.emit(side(1.3, 5, 1.2), v3(-c.tz * 5 + any(1), 2.5, c.tx * 5 + any(1)), { colour: '#f4f0ea', size: 0.8, life: 1, alpha: 0.55, grow: 2.6 });
      }
    }
  }
}
