import * as THREE from 'three';
import { BIKE_POSE, CHOPPER_POSE, PARTS, SEAT_POSE, SEATS, type Part } from '../sim/ragdoll';
import { alwaysChained, specOf, type VehicleKind } from '../sim/vehicle';
import { soil, type Dirt, type Ill } from './body';
import { emptied, Kit } from './kit';
import { bike, bikeFront } from './vehicles/bike';
import { BACK, BLACK, chopper, chopperFront, FRONT, RAKE, SHIFT } from './vehicles/chopper';
import { car } from './vehicles/car';
import { jeep } from './vehicles/jeep';
import { PARTS_OF, PLACES, type Outfit, type PartName } from '../sim/gear';
import { roleOf, type Addon } from '../sim/addons';
import { addTyre, alone } from './vehicles/addons';
import { dress, dressChopper, dressChopperFork, dressFork, saw } from './vehicles/gear';
import { LIVERIES, livery } from './vehicles/livery';
import { embers } from './shreds';
import { addChains, addWheel, drawPart, partMatrix, TANDEM, TYRE_W, wheelOf } from './vehicles/parts';
import { hang, spareMount, spareWheel } from './vehicles/spare';
import { tanker } from './vehicles/tanker';
import { bumper, HINGE, truck } from './vehicles/truck';
import { hasVehicle } from './real/load';
import { limbs, seated, type Limbs } from './real/people';
import { MODEL } from './real/shell';
import { RealBody } from './real/vehicle';

export { LIVERIES, livery };

const cache = new Map<string, THREE.Group>();
/** Each design is built once and then cloned. */
function cached(key: string, build: () => THREE.Group): THREE.Group {
  let g = cache.get(key);
  if (!g) cache.set(key, (g = build()));
  return g.clone();
}

/** Bots come in many designs of a few megabytes each, so only the ones that were used last are kept: enough for one race. */
const KEEP = 20;
const dressed: string[] = [];
function remember(key: string): void {
  const i = dressed.indexOf(key);
  if (i >= 0) dressed.splice(i, 1);
  dressed.push(key);
  if (dressed.length > KEEP) cache.delete(dressed.shift()!);
}

const wheelModel = (kind: VehicleKind, tyres?: Outfit['tyres'], black = false, torn = false): THREE.Group => cached(`wheel-${kind}${torn ? '-torn' : tyres ? `-${tyres}` : ''}${black ? '-black' : ''}`, () => {
  const k = addWheel(new Kit(true), kind, undefined, black ? BLACK : undefined, torn);
  return (torn ? k : tyres === 'chained' ? addChains(k, kind) : tyres ? addTyre(k, kind, tyres) : k).build();
});
/** A wheel whose tyre can pop, and what shows that. */
function popping(kind: VehicleKind, tyres?: Outfit['tyres'], black = false): { wheel: THREE.Group; wear: Wear } {
  const [whole, rags] = [wheelModel(kind, tyres, black), wheelModel(kind, undefined, black, true)];
  rags.visible = false;
  const wheel = new THREE.Group().add(whole, rags);
  let glow: ReturnType<typeof embers> | null = null;
  return {
    wheel,
    wear: (torn, sunk, burnt) => {
      // Few tyres ever burn, so the glow is only made for those that do.
      if (burnt && !glow) wheel.add((glow = embers(wheelOf(kind), TYRE_W[kind], kind === 'bike' ? 0.76 : 0.62)));
      if (glow) {
        glow.visible = burnt > 0;
        glow.material.uniforms.uBurnt.value = burnt;
      }
      whole.visible = !torn;
      rags.visible = torn;
      const high = 1 - sunk / wheelOf(kind);
      whole.scale.set(1, high, high);
    },
  };
}
/** How a tyre looks: whether it is `torn` to rags, how many metres lower the wheel sits because of that, and how much the fire has eaten into it, from 0 to 1. */
type Wear = (torn: boolean, sunk: number, burnt: number) => void;

export interface VehicleModel {
  root: THREE.Group;
  /** The bike body leans inside the root. Everything else stays level with it. */
  tilt: THREE.Group;
  wheels: { mount: THREE.Group; spin: THREE.Group; wear: Wear[]; twin?: THREE.Group; /** What turns with the handlebars, where that is not the mount. */ steer?: THREE.Group; /** How often it turns while a wheel of the physics turns once. */ turns?: number; /** What the wheel hangs in, where that is not the mount. */ holds?: THREE.Group }[];
  /** 0 is clean and 1 is caked in mud. */
  dirt: Dirt;
  /** How green it is. */
  ill: Ill;
  fork: THREE.Group | null;
  /** How far the driver sits from the middle, where that is far enough to matter for what is above them. */
  seat: number;
  /** The bar in front of a truck that swings up around its hinge. */
  bumper: THREE.Group | null;
  /** The spare wheel that is worth a life, in a game that has them. */
  spare: THREE.Group | null;
  /** The meshes that the driver is a part of, with the whole shape and the one without them. */
  crew: { mesh: THREE.Mesh; whole: THREE.BufferGeometry; empty: THREE.BufferGeometry }[];
  /** The bodywork of the realistic look, which can bend. */
  real: RealBody | null;
}

/** The tyres are part of the wheels, so the body is the same with all of them. With `lives` there is a spare wheel at the back that can be lost. */
export function buildVehicle(kind: VehicleKind, colour: number, { tyres, move: _, pit: __, ...parts }: Outfit = {}, lives = false): VehicleModel {
  const gear = { ...parts, role: roleOf({ tyres, ...parts }) };
  if (hasVehicle(MODEL[kind]) && !(kind === 'bike' && gear.frame)) return buildReal(kind, colour, gear, tyres, lives);
  const rubber = alwaysChained(kind) ? 'chained' : tyres;
  const look = livery(colour);
  const worn = `${colour % LIVERIES.length}-${Object.values(gear).filter(Boolean).join('-')}`;
  // Only the jeep always has one, so it is the only one that looks different without it.
  const body = `${kind}-${worn}${lives && kind === 'jeep' ? '-empty' : ''}`;
  const root = new THREE.Group();
  const dirt = { value: 0.15 };
  const ill = { value: 0 };
  const tilt = new THREE.Group();
  root.add(tilt);
  const frame = kind === 'bike' ? gear.frame : undefined;
  const make = { jeep, buggy: car, truck, tanker, bike }[kind];
  const whole = cached(body, () => (frame ? chopper(look, frame === 'black', dressChopper(new Kit(true), gear, look)) : make(look, dress(new Kit(true), kind, gear, look), !!gear.front || gear.body === 'ram', lives)).build());
  if (frame) whole.position.z = SHIFT;
  tilt.add(whole);
  if (Object.values(gear).some(Boolean)) remember(body);
  let spare: THREE.Group | null = null;
  if (lives) {
    const holder = frame ? 'chopper' : kind;
    spare = cached(`spare-${holder}`, () => spareWheel(holder).build());
    spare.applyMatrix4(hang(holder));
    tilt.add(cached(`mount-${holder}`, () => spareMount(holder).build()), spare);
  }
  const wheels: VehicleModel['wheels'] = [];
  const s = specOf(kind, !!frame);
  const spots: [number, number][] = kind === 'bike'
    ? [[0, s.front], [0, s.rear]]
    : [[s.wheelX, s.front], [-s.wheelX, s.front], [s.wheelX, s.rear], [-s.wheelX, s.rear]];
  let fork: THREE.Group | null = null;
  soil(tilt, dirt, false, ill);
  const rolling = new THREE.Group();
  const blades = (spin: THREE.Group, side: number): void => {
    if (gear.sides === 'saws') spin.add(cached(`saw-${kind}-${side}`, () => saw(new Kit(true), kind, side).build()));
  };
  /** One wheel of the chopper. Both are larger than those of the physics, so they sit higher. The front one turns round the long fork, which leans back. */
  const ridden = (mount: THREE.Group, front: boolean): VehicleModel['wheels'][number] => {
    const { r, wide } = front ? FRONT : BACK;
    const part = r / s.wheelR;
    const { wheel: tyre, wear } = popping(kind, rubber, frame === 'black');
    tyre.scale.set(wide, part, part);
    const spin = new THREE.Group().add(tyre);
    if (gear.sides === 'saws') for (const side of [1, -1]) {
      const blade = cached(`saw-${kind}-${side}`, () => saw(new Kit(true), kind, side).build());
      blade.position.x = side * (front ? 0.08 : 0.17);
      spin.add(blade);
    }
    spin.position.y = r - s.wheelR;
    rolling.add(spin);
    tilt.add(mount);
    const turns = 1 / part;
    if (!front) return { mount, spin, turns, wear: [wear] };
    fork = mount;
    const leant = new THREE.Group();
    const steer = new THREE.Group();
    const level = new THREE.Group();
    leant.rotation.x = RAKE;
    level.rotation.x = -RAKE;
    mount.add(leant.add(steer.add(level)));
    leant.position.y = spin.position.y;
    spin.position.y = 0;
    const bars = cached(`fork-${worn}`, () => chopperFront(look, frame === 'black', dressChopperFork(new Kit(true), gear, look)).build());
    soil(bars, dirt, false, ill);
    level.add(bars);
    return { mount, spin, steer, turns, holds: level, wear: [wear] };
  };
  for (const [x, z] of spots) {
    const mount = new THREE.Group();
    mount.position.set(x, s.wheelY, z);
    if (frame) {
      wheels.push(ridden(mount, z > 0));
      continue;
    }
    const { wheel: spin, wear } = popping(kind, rubber);
    // A bike has room for a blade on both sides of its wheels.
    for (const side of x ? [Math.sign(x)] : [1, -1]) blades(spin, side);
    rolling.add(spin);
    if (kind === 'bike' && z > 0) {
      fork = mount;
      const bars = cached(`fork-${worn}`, () => bikeFront(look, dressFork(new Kit(true), gear, look)).build());
      soil(bars, dirt, false, ill);
      mount.add(bars);
    }
    tilt.add(mount);
    wheels.push({ mount, spin, wear: [wear] });
  }
  let bar: THREE.Group | null = null;
  if (kind === 'truck') {
    bar = cached(`bumper-${colour % LIVERIES.length}`, () => bumper(look).build());
    bar.position.set(0, HINGE.y, HINGE.z);
    soil(bar, dirt, false, ill);
    tilt.add(bar);
  }
  const pair = TANDEM[kind];
  if (pair) {
    // Its wheels are smaller than those of the physics, so they sit lower. The two at the back are one wheel there.
    wheels.forEach((w, i) => {
      w.spin.position.y = wheelOf(kind) - s.wheelR;
      if (i < 2) return;
      w.spin.position.z = pair[0] - s.rear;
      const hub = new THREE.Group();
      hub.position.z = pair[1] - pair[0];
      const { wheel: twin, wear } = popping(kind, rubber);
      w.wear.push(wear);
      blades(twin, Math.sign(w.mount.position.x));
      // It turns with the other one, because the two share one matrix.
      twin.matrixAutoUpdate = false;
      twin.matrix = w.spin.matrix;
      hub.add(twin);
      w.twin = twin;
      rolling.add(hub);
    });
  }
  soil(rolling, dirt, true, ill);
  for (const w of wheels) (w.holds ?? w.mount).add(w.spin);
  if (pair) rolling.children.slice().forEach((hub, i) => wheels[i + 2].mount.add(hub));
  const crew: VehicleModel['crew'] = [];
  tilt.traverse((o) => {
    if (o instanceof THREE.Mesh && o.userData.empty !== undefined) crew.push({ mesh: o, whole: o.geometry, empty: emptied(o.geometry, o.userData.empty as number) });
  });
  return { root, tilt, wheels, fork, seat: frame ? -0.5 : 0, bumper: bar, dirt, ill, spare, crew, real: null };
}

/** The same vehicle with the realistic look. What people and bots have added to it is as before. */
function buildReal(kind: VehicleKind, colour: number, gear: Parameters<typeof dress>[2], tyres: Outfit['tyres'], lives: boolean): VehicleModel {
  const look = livery(colour);
  const s = specOf(kind);
  const [dirt, ill] = [{ value: 0.15 }, { value: 0 }];
  const [root, tilt] = [new THREE.Group(), new THREE.Group()];
  root.add(tilt);
  // Its own spare wheel makes way for the one that is worth a life. A ram or a saw goes where the bumper is.
  const real = new RealBody(kind, look, ill, s, lives && kind === 'jeep' ? ['spare'] : []);
  tilt.add(real.group);
  if (Object.values(gear).some(Boolean)) {
    const worn = `real-${kind}-${colour % LIVERIES.length}-${Object.values(gear).filter(Boolean).join('-')}`;
    tilt.add(cached(worn, () => dress(new Kit(true), kind, gear, look).build()));
    remember(worn);
  }
  let spare: THREE.Group | null = null;
  if (lives) {
    spare = cached(`spare-${kind}`, () => spareWheel(kind).build());
    spare.applyMatrix4(hang(kind));
    tilt.add(cached(`mount-${kind}`, () => spareMount(kind).build()), spare);
  }
  const spots: [number, number][] = kind === 'bike' ? [[0, s.front], [0, s.rear]] : [[s.wheelX, s.front], [-s.wheelX, s.front], [s.wheelX, s.rear], [-s.wheelX, s.rear]];
  const rolling = new THREE.Group();
  const wheels: VehicleModel['wheels'] = [];
  for (const [x, z] of spots) {
    const mount = new THREE.Group();
    mount.position.set(x, s.wheelY, z);
    tilt.add(mount);
    wheels.push({ mount, spin: new THREE.Group(), wear: [] });
  }
  const rubber = tyres && tyres !== 'soft' ? tyres : undefined;
  for (const w of real.wheels) {
    const at = wheels[w.mount];
    const { r, home } = w.hub;
    const hub = new THREE.Group();
    // These wheels are smaller than those of the physics, so they sit lower and turn more often.
    hub.position.set(home[0] - at.mount.position.x, r - s.wheelR, w.hub.z - at.mount.position.z);
    at.mount.add(hub);
    hub.add(w.spin, w.still);
    at.turns = s.wheelR / r;
    if (gear.sides === 'saws') for (const side of home[0] ? [Math.sign(home[0])] : [1, -1]) {
      const blade = cached(`saw-${kind}-${side}`, () => saw(new Kit(true), kind, side).build());
      blade.scale.setScalar(r / wheelOf(kind));
      w.spin.add(blade);
    }
    if (rubber === 'chained') {
      const chain = cached(`chain-${kind}`, () => addChains(new Kit(true), kind).build());
      const part = r / wheelOf(kind);
      chain.scale.setScalar(part);
      w.spin.add(chain);
    }
    if (!at.spin.parent && !at.twin && at.spin.children.length === 0 && !at.spin.userData.real) {
      at.spin = w.spin;
      w.spin.userData.real = true;
    } else {
      at.twin = w.spin;
      w.spin.matrixAutoUpdate = false;
      w.spin.matrix = at.spin.matrix;
    }
  }
  soil(tilt, dirt, false, ill);
  soil(rolling, dirt, true, ill);
  const crew: VehicleModel['crew'] = [];
  if (kind !== 'bike') {
    const driver = seated(SEAT_POSE, 'driver', look, ill, false);
    const { x, y, z } = SEATS[kind];
    // The roof of the car is low, so its driver sits right down on the floor.
    const low = kind === 'buggy';
    driver.lod.position.set(x, y - (low ? 0.42 : 0), z - (low ? 0.08 : 0));
    driver.lod.scale.setScalar(low ? 0.92 : 1);
    tilt.add(driver.lod);
    for (const mesh of driver.meshes) {
      const empty = mesh.geometry.clone();
      empty.setIndex([]);
      crew.push({ mesh, whole: mesh.geometry, empty });
    }
  }
  real.pose(wheels.map((w) => w.mount), s.wheelY, true);
  return { root, tilt, wheels, fork: kind === 'bike' ? wheels[0].mount : null, seat: 0, bumper: kind === 'truck' ? new THREE.Group() : null, dirt, ill, spare, crew, real };
}

/** One part without a vehicle, for its picture. */
export function buildPart(part: PartName): THREE.Group {
  const place = PLACES.find((p) => (PARTS_OF[p] as readonly string[]).includes(part))!;
  if (part === 'chopper' || part === 'black') return buildVehicle('bike', 0, { frame: part }).root;
  return (part === 'saws' ? saw(new Kit(), 'jeep', 1) : dress(new Kit(), 'jeep', { [place]: part }, livery(0))).build();
}

/** The same for an add-on. */
export function buildAddon(a: Addon): THREE.Group {
  if (a === 'chained' || a === 'solid' || a === 'soft') return wheelModel('jeep', a);
  return alone(new Kit(), a, livery(0).paint).build();
}

/** Riders wear out like their vehicles do, but the mud does not stick to them. */
function dusty(rider: THREE.Group, ill?: Ill): THREE.Group {
  soil(rider, { value: 0.1 }, false, ill);
  return rider;
}

/** The parts of a rider with the realistic look, who can bleed and lose some of them. */
export const buildLimbs = (colour: number, ill: Ill = { value: 0 }): Limbs => limbs(livery(colour), ill);

/** Ten separate body parts, which either sit on the bike or follow the ragdoll. */
export function buildRider(colour: number, ill?: Ill): Record<Part, THREE.Group> {
  const out = {} as Record<Part, THREE.Group>;
  const whole = new THREE.Group();
  for (const part of PARTS) {
    out[part] = cached(`rider-${part}-${colour % LIVERIES.length}`, () => {
      const k = new Kit(true);
      drawPart(k, part, new THREE.Matrix4(), livery(colour));
      return k.build();
    });
    whole.add(out[part]);
  }
  dusty(whole, ill);
  return out;
}

/** The whole rider in one piece, for when they are on the bike. It costs two draw calls instead of twenty. */
export function buildSeatedRider(colour: number, chopper = false, ill?: Ill): THREE.Group {
  if (hasVehicle('bike')) return new THREE.Group().add(seated(chopper ? CHOPPER_POSE : BIKE_POSE, chopper ? 'low' : 'saddle', livery(colour), ill ?? { value: 0 }).lod);
  return dusty(cached(`seated-${colour % LIVERIES.length}${chopper ? '-low' : ''}`, () => {
    const k = new Kit(true);
    for (const part of PARTS) drawPart(k, part, partMatrix(chopper ? CHOPPER_POSE : BIKE_POSE, part), livery(colour));
    return k.build();
  }), ill);
}

