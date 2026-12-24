import * as THREE from 'three';
import { BIKE_POSE, PARTS, type Part } from '../sim/ragdoll';
import { SPECS, type VehicleKind } from '../sim/vehicle';
import { soil, type Dirt } from './body';
import { Kit } from './kit';
import { bike, bikeFront } from './vehicles/bike';
import { car } from './vehicles/car';
import { jeep } from './vehicles/jeep';
import { LIVERIES, livery } from './vehicles/livery';
import { addWheel, drawPart, partMatrix } from './vehicles/parts';
import { truck } from './vehicles/truck';

export { LIVERIES, livery };

const cache = new Map<string, THREE.Group>();
/** Twenty racers share a few designs, so each one is built once and then cloned. */
function cached(key: string, build: () => THREE.Group): THREE.Group {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = build()));
  return g.clone();
}

const wheelModel = (kind: VehicleKind): THREE.Group => cached(`wheel-${kind}`, () => addWheel(new Kit(true), kind).build());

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

