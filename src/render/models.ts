import * as THREE from 'three';
import { BIKE_POSE, PARTS, type Part } from '../sim/ragdoll';
import { SPECS, type VehicleKind } from '../sim/vehicle';
import { soil, type Dirt } from './body';
import { Kit, mat } from './kit';
import { car } from './vehicles/car';
import { LIVERIES, livery, type Livery } from './vehicles/livery';
import { addWheel, arch, DARK, drawPart, GOLD, lamp, partMatrix, seatedDriver, seats, STEEL, tail, underside } from './vehicles/parts';

export { LIVERIES, livery };

const cache = new Map<string, THREE.Group>();
/** Twenty racers share a few designs, so each one is built once and then cloned. */
function cached(key: string, build: () => THREE.Group): THREE.Group {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = build()));
  return g.clone();
}

const wheelModel = (kind: VehicleKind): THREE.Group => cached(`wheel-${kind}`, () => addWheel(new Kit(true), kind).build());

function jeep(look: Livery): Kit {
  const k = new Kit(true);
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
    for (const y of [0.18, 0.4]) k.box([0.03, 0.05, 0.13], [x * 0.85, y, 0.56], '#6c6e73', 'metal');
    k.box([0.05, 0.12, 0.05], [x * 0.68, 0.6, 1.42], DARK);
    k.box([0.03, 0.22, 0.3], [x * 0.85, 0.2, -1.56], '#6c6e73', 'metal', [0, 0, 0], 0.01);
    for (const y of [0.13, 0.27]) k.ball(0.018, [x * 0.87, y, -1.48], '#b6b9be', 'metal');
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
    for (const x of [-0.5, 0.5]) k.add(new THREE.TorusGeometry(0.08, 0.025, 6, 12), '#c8ccd0', 'metal', mat([x, -0.04, z + d * 0.14], [0, Math.PI / 2, 0]));
  }
  // Spare wheel on the tailgate, with the bracket that holds it.
  k.box([0.5, 0.12, 0.16], [-0.1, 0.62, -1.84], '#4c4d52');
  addWheel(k, 'jeep', mat([-0.1, 0.62, -2.03], [0, Math.PI / 2, 0]).scale(new THREE.Vector3(0.68, 0.86, 0.86)));
  for (const x of [-0.71, 0.71]) tail(k, x, 0.5, -1.8, 0.17, 0.24);
  k.tube([[0.72, 0.7, 0.3], [0.82, 1.55, 0.22]], 0.012, DARK);
  // Snorkel beside the windscreen, and a winch in the front bumper.
  k.tube([[-0.74, 0.55, 1.0], [-0.86, 0.66, 0.86], [-0.8, 1.3, 0.46]], 0.045, DARK, 'matte', 0.1);
  k.box([0.14, 0.13, 0.12], [-0.8, 1.36, 0.48], DARK);
  k.cyl(0.07, 0.42, [0, 0.03, 2.1], '#8d8f94', 'metal', [0, 0, Math.PI / 2], 10);
  return k;
}

function truck(look: Livery): Kit {
  const k = new Kit(true);
  underside(k, 'truck');
  k.box([1.3, 0.24, 4.4], [0, 0.0, 0], '#3a3836');
  // Bonnet, cab and bed.
  k.profile([[0.62, 0.12], [2.38, 0.12], [2.42, 0.82], [2.2, 0.96], [0.62, 1.08]], 1.86, look.paint, 'paint', 0, 0.09);
  k.box([0.8, 0.12, 0.85], [0, 1.06, 1.45], '#33343a', 'matte', [0.08, 0, 0]);
  k.profile([[-0.72, 0.12], [0.72, 0.12], [0.72, 1.06], [-0.72, 1.06]], 1.92, look.paint, 'paint', 0, 0.07);
  k.profile([[-0.66, 1.02], [0.72, 1.02], [0.24, 1.74], [-0.56, 1.74]], 1.62, '#1d2d3d', 'glass', 0, 0.06);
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
    k.cyl(0.075, 1.3, [x * 0.92, 1.3, -0.78], '#c4c8cd', 'metal', [0, 0, 0], 12);
    k.cyl(0.095, 0.5, [x * 0.92, 1.2, -0.78], '#54555b', 'paint', [0, 0, 0], 12);
    for (const z of [-0.85, -1.35, -1.85, -2.3]) k.ball(0.022, [x * 0.97, 1.02, z], '#b6b9be', 'metal');
    k.box([0.4, 0.2, 0.06], [x * 0.68, 0.68, 2.42], DARK);
    k.box([0.32, 0.13, 0.05], [x * 0.68, 0.68, 2.46], '#fff0b8', 'glow');
    tail(k, x * 0.84, 0.72, -2.45, 0.15, 0.3);
  }
  k.box([1.86, 0.62, 0.1], [0, 0.72, -2.4], look.paint, 'paint');
  k.box([1.7, 0.08, 1.6], [0, 0.42, -1.56], '#3f3b38');
  k.box([0.92, 0.34, 0.06], [0, 0.66, 2.42], DARK);
  for (let i = 0; i < 4; i++) k.box([0.88, 0.035, 0.05], [0, 0.54 + i * 0.08, 2.46], '#a9acb1', 'metal', [0, 0, 0], 0.012);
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

function bike(look: Livery): Kit {
  const k = new Kit(true);
  // Frame and engine.
  k.tube([[0, 0.62, 0.52], [0, 0.42, 0.2], [0, -0.12, 0.22], [0, -0.14, -0.24], [0, 0.44, -0.4]], 0.04, '#3b3c42', 'paint', 0.08);
  k.box([0.24, 0.3, 0.34], [0, 0.04, 0.0], '#6e7278', 'metal');
  k.cyl(0.1, 0.28, [0, 0.0, -0.06], '#a2a7ad', 'metal', [0, 0, Math.PI / 2]);
  k.box([0.17, 0.22, 0.22], [0, 0.24, 0.08], '#8b9096', 'metal', [0.25, 0, 0]);
  k.tube([[-0.1, 0.22, 0.2], [-0.16, -0.08, 0.26], [-0.16, 0.0, -0.2], [-0.16, 0.3, -0.42]], 0.032, '#b9bec4', 'metal', 0.07);
  k.cyl(0.075, 0.5, [-0.17, 0.42, -0.62], '#c4c8cd', 'metal', [-1.2, 0, 0], 12, 0.085);
  // Swing arm.
  for (const x of [-0.12, 0.12]) k.box([0.045, 0.08, 0.66], [x, -0.18, -0.46], '#c4c8cd', 'metal', [-0.28, 0, 0], 0.02);
  k.cyl(0.03, 0.4, [0, 0.16, -0.32], '#e02c26', 'paint', [0.5, 0, 0], 8);
  // Cooling fins, footrests, a chain and the rear mudguard's number plate.
  for (let i = 0; i < 4; i++) k.box([0.22, 0.016, 0.26], [0, 0.17 + i * 0.045, 0.09], '#c4c8cd', 'metal', [0.25, 0, 0], 0.005);
  k.box([0.02, 0.035, 0.7], [0.12, -0.1, -0.4], '#55565b', 'paint', [-0.28, 0, 0], 0.006);
  k.box([0.16, 0.15, 0.02], [0, 0.66, -1.1], look.trim, 'paint', [0.5, 0, 0], 0.01);
  k.box([0.09, 0.05, 0.03], [0, 0.72, -1.13], '#ff3a1c', 'glow', [0.3, 0, 0], 0.01);
  k.cyl(0.04, 0.05, [0, 0.72, 0.28], '#c4c8cd', 'metal', [0, 0, 0], 10);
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
function bikeFront(look: Livery): Kit {
  const k = new Kit(true);
  // The origin is the middle of the front wheel, and the forks lean back from it.
  for (const x of [-0.13, 0.13]) {
    k.cyl(0.032, 0.62, [x, 0.3, -0.09], '#c4c8cd', 'metal', [-0.32, 0, 0], 10);
    k.cyl(0.043, 0.5, [x, 0.76, -0.24], GOLD, 'metal', [-0.32, 0, 0], 10);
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
  const make = { jeep, buggy: car, truck, bike }[kind];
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
      const k = new Kit(true);
      drawPart(k, part, new THREE.Matrix4(), livery(colour));
      return k.build();
    });
  }
  return out;
}

/** The whole rider in one piece, for when they are on the bike. It costs two draw calls instead of twenty. */
export function buildSeatedRider(colour: number): THREE.Group {
  return cached(`seated-${colour % LIVERIES.length}`, () => {
    const k = new Kit(true);
    for (const part of PARTS) drawPart(k, part, partMatrix(BIKE_POSE, part), livery(colour));
    return k.build();
  });
}

