import * as THREE from 'three';
import type { Vehicle, VehicleKind } from '../../sim/vehicle';
import type { Outfit } from '../../sim/gear';
import type { Ill } from '../body';
import type { Livery } from '../vehicles/livery';
import { quality } from '../surface';
import { coat, depth, glass, metal, state, type Coat, type State } from './look';
import { shellOf, type Hub, type Shell } from './shell';
import { WIDE } from './soft/crash';

/** Bold paint all over, as on a poster, and only the rust says how old it is. The stripes are light on dark paint and dark on light paint, and the warning stripes are yellow unless the vehicle is. */
function paintOf(look: Livery): { paint: string; stripe: string; warn: string } {
  const c = new THREE.Color(look.paint);
  const { h, s, l } = c.getHSL({ h: 0, s: 0, l: 0 }, THREE.SRGBColorSpace);
  // Dark reds, blues and greens would all look black under the rust.
  if (s > 0.4) c.setHSL(h, Math.min(1, s * 1.1), Math.max(l, 0.46), THREE.SRGBColorSpace);
  const light = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
  const yellow = s > 0.5 && h > 0.05 && h < 0.18;
  return { paint: `#${c.getHexString()}`, stripe: light > 0.33 || look.trim === '#141212' ? '#17181b' : '#f6ead0', warn: yellow ? '#f6ead0' : '#ffc21a' };
}
/** From these distances on a vehicle has fewer and fewer triangles, in metres. */
const FAR = [0, 9, 24, 62];
export const farther = (): number[] => FAR.map((d) => d * (quality.fine ? 1 : 0.5));
/** The plate in front of the truck turns around this, seen from the middle of the vehicle. */
const HINGE = { y: 0.1, z: 2.35 };

/** Mud, dust, water and blood have these places among the numbers of a point. */
const [MUD, DUST, WET, BLOOD] = [7, 11, 15, 16];
/** All the others say where a point is and how bent it is. */
const PLACED = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 17];
const upTo1 = (v: number): number => Math.max(0, Math.min(1, v));

/** The same thing in a few shapes, of which only the one for its distance is drawn. */
export function levels(shapes: THREE.BufferGeometry[], material: THREE.Material, shadow = true, far = farther()): { lod: THREE.LOD; meshes: THREE.Mesh[] } {
  const lod = new THREE.LOD();
  const meshes = shapes.map((g, i) => {
    const m = new THREE.Mesh(g, material);
    m.castShadow = m.receiveShadow = shadow;
    lod.addLevel(m, far[i], 0.08);
    return m;
  });
  return { lod, meshes };
}

export interface RealWheel { hub: Hub; spin: THREE.Group; still: THREE.Group; own: State; mount: number }

/** Something that turns with the wheel in front of it, or on a hinge of its own. */
type Joint = { nodes: number[]; m: THREE.Matrix4 };

/** The bodywork of one realistic vehicle. Where every point of it is comes from outside, and this draws it, and makes it dirty. */
export class RealBody {
  readonly group = new THREE.Group();
  readonly shell: Shell;
  readonly n: number;
  /** How every point is turned and moved, and how bent it is. */
  readonly shape: Float32Array;
  /** The same with everything that moves by itself, and with the dirt. This goes to the graphics card. */
  private readonly bones: Float32Array;
  private readonly picture: THREE.DataTexture;
  readonly shared: Coat;
  readonly wheels: RealWheel[];
  readonly crack = { value: 0 };
  /** The windscreen is gone. */
  private pane: THREE.Mesh | null = null;
  private readonly bars: THREE.InstancedMesh | null = null;
  private readonly springs: THREE.InstancedMesh | null = null;
  /** How far below the middle of the vehicle the road is, when it stands still. */
  readonly high: number;
  private readonly tall: number;
  private readonly joints: Joint[] = [];
  private readonly hidden = new Set<number>();
  /** Everything has to be laid out again. */
  stale = true;
  /** Close enough to see its springs. */
  near = true;
  private soiled = 0;
  /** Pieces that lie on the road: they stay where they are while the vehicle drives on. */
  loose: Joint[] = [];

  constructor(readonly kind: VehicleKind, look: Livery, ill: Ill, spec: { wheelR: number; wheelY: number }, bare: string[] = []) {
    const s = (this.shell = shellOf(kind));
    const { plan } = s;
    this.n = plan.nodes.length;
    this.high = spec.wheelR - spec.wheelY;
    this.group.position.y = -this.high;
    this.tall = 0.43 / plan.wheels[0].r;
    this.shape = new Float32Array(this.n * WIDE);
    this.bones = new Float32Array(this.n * WIDE);
    this.whole();
    for (const name of bare) for (const i of plan.parts[name] ?? []) this.hidden.add(i);
    this.picture = new THREE.DataTexture(this.bones, this.n * (WIDE / 4), 1, THREE.RGBAFormat, THREE.FloatType);
    this.picture.needsUpdate = true;
    const uBones = { uBones: { value: this.picture } };
    const { paint, stripe, warn } = paintOf(look);
    this.shared = coat(paint, stripe, ill, this.tall, kind === 'buggy', warn);
    const body = levels(s.body, metal(this.shared, uBones, true));
    const dark = depth(uBones);
    for (const m of body.meshes) {
      m.customDepthMaterial = dark;
      // Doors that hang open and parts on the road are outside of the shape that Three.js knows.
      m.frustumCulled = false;
    }
    // Whoever asks where the roof is does not need every bolt.
    body.lod.raycast = (ray, hits) => body.meshes.at(-1)!.raycast(ray, hits);
    this.group.add(body.lod);
    this.group.userData.own = [this.picture];
    if (s.glass) {
      this.pane = new THREE.Mesh(s.glass, glass(this.shared, uBones, this.crack));
      this.pane.frustumCulled = false;
      this.pane.renderOrder = 4;
      this.group.add(this.pane);
    }
    const bike = kind === 'bike';
    this.wheels = plan.wheels.map((hub, i) => {
      const own = state();
      const rubber = metal(this.shared, own, false);
      const spin = new THREE.Group();
      const still = new THREE.Group();
      const { lod } = levels(s.wheel, rubber);
      const size = new THREE.Vector3(...(bike || kind === 'buggy' ? [1, 1, 1] : [hub.wide / 0.31, hub.r / 0.43, hub.r / 0.43]) as [number, number, number]);
      lod.scale.copy(size);
      // The model of the wheel is one for the left side.
      if (hub.side < 0) lod.rotation.y = still.rotation.y = Math.PI;
      spin.add(lod);
      if (!bike) {
        const disc = levels(s.disc, rubber, false);
        still.add(disc.lod);
      }
      // Six wheels make four in the game: the two at the back are one there.
      return { hub, spin, still, own, mount: bike ? i : Math.min(i, 2 + (i % 2)) };
    });
    if (!bike) {
      const rusty = metal(this.shared, state(0.3), false);
      this.bars = new THREE.InstancedMesh(s.rod, rusty, plan.wheels.length * 7);
      this.springs = new THREE.InstancedMesh(s.spring, rusty, plan.wheels.length);
      for (const m of [this.bars, this.springs]) {
        m.frustumCulled = false;
        this.group.add(m);
      }
    }
  }

  /** Nothing is bent, and everything is where it belongs. */
  whole(): void {
    this.shape.fill(0);
    for (let i = 0; i < this.n; i++) for (const k of [0, 5, 10]) this.shape[i * WIDE + k] = 1;
    this.crack.value = 0;
    if (this.pane) this.pane.visible = true;
    this.loose = [];
    this.stale = true;
  }
  /** 1 is a windscreen with cracks, and 2 is none. */
  shatter(how: number): void {
    this.crack.value = how ? 1 : 0;
    if (this.pane) this.pane.visible = how < 2;
  }
  clean(dust = 0): void {
    for (let i = 0; i < this.n; i++) for (const k of [MUD, DUST, WET, BLOOD]) this.bones[i * WIDE + k] = k === DUST ? dust * (0.5 + 0.5 * Math.max(0, 1.4 - this.shell.rest[i * 3 + 1] * this.tall)) : 0;
    for (const w of this.wheels) w.own.uState.value.set(0, 0, dust, 0);
    this.stale = true;
  }

  /** Lays everything out for this frame. `mounts` are the wheels as the game moves them. `plate` is how far the front of the truck is up, in radians. */
  pose(mounts: { position: THREE.Vector3; rotation: THREE.Euler }[], rest: number, near: boolean, plate = 0): void {
    const { bones, shape, shell: { plan, rest: R } } = this;
    this.joints.length = 0;
    this.joints.push(...this.loose);
    if (plate) this.joints.push({ nodes: plan.parts.bumper, m: new THREE.Matrix4().makeTranslation(0, this.high + HINGE.y, HINGE.z).multiply(new THREE.Matrix4().makeRotationX(plate)).multiply(new THREE.Matrix4().makeTranslation(0, -this.high - HINGE.y, -HINGE.z)) });
    if (this.kind === 'bike') {
      // The fork turns around a tube that leans back, and goes up and down with its wheel.
      const { y, z } = mounts[0].position;
      const axis = new THREE.Vector3(0, 1, -0.33).normalize();
      const at = new THREE.Vector3(0, y + this.high, z);
      this.joints.push({ nodes: plan.parts.fork, m: new THREE.Matrix4().makeTranslation(at.x, at.y, at.z).multiply(new THREE.Matrix4().makeRotationAxis(axis, mounts[0].rotation.y)).multiply(new THREE.Matrix4().makeTranslation(0, -(rest + this.high), -z)) });
    }
    if (this.stale || this.joints.length) {
      for (let i = 0; i < this.n; i++) for (const k of PLACED) bones[i * WIDE + k] = shape[i * WIDE + k];
      for (const i of this.hidden) for (const k of PLACED) if (k !== 17) bones[i * WIDE + k] = 0;
      for (const { nodes, m: { elements: e } } of this.joints) for (const i of nodes) {
        const b = i * WIDE;
        for (const c of [0, 4, 8, 12]) {
          const [x, y, z] = [bones[b + c], bones[b + c + 1], bones[b + c + 2]];
          for (let k = 0; k < 3; k++) bones[b + c + k] = e[k] * x + e[4 + k] * y + e[8 + k] * z + (c === 12 ? e[12 + k] : 0);
        }
      }
      this.stale = false;
      this.picture.needsUpdate = true;
    } else if (this.soiled > (near ? 0 : 20)) this.picture.needsUpdate = true;
    if (this.picture.needsUpdate) this.soiled = 0;
    if (!this.bars) return;
    this.bars.visible = this.springs!.visible = near;
    if (near) this.hang(mounts, rest, R);
  }

  /** Where a point is now, seen from the road below the middle. */
  at(i: number, out = new THREE.Vector3()): THREE.Vector3 {
    const { bones: B, shell: { rest: R } } = this;
    const b = i * WIDE;
    const [x, y, z] = [R[i * 3], R[i * 3 + 1], R[i * 3 + 2]];
    return out.set(B[b] * x + B[b + 4] * y + B[b + 8] * z + B[b + 12], B[b + 1] * x + B[b + 5] * y + B[b + 9] * z + B[b + 13], B[b + 2] * x + B[b + 6] * y + B[b + 10] * z + B[b + 14]);
  }

  /** The arms, rods and springs between the frame and the wheels. */
  private hang(mounts: { position: THREE.Vector3; rotation: THREE.Euler }[], rest: number, R: Float32Array): void {
    const { plan } = this.shell;
    const big = Math.max(1, 1 / this.tall);
    const [bars, springs] = [this.bars!, this.springs!];
    const m = new THREE.Matrix4();
    const [x, z] = [new THREE.Vector3(), new THREE.Vector3()];
    let k = 0;
    const none = (): void => void bars.setMatrixAt(k++, m.makeScale(0, 0, 0));
    const bar = (a: THREE.Vector3, b: THREE.Vector3, thick: number): void => {
      const y = b.clone().sub(a);
      const l = y.length();
      if (l > 1.3 * big || l < 0.01) return none();
      y.divideScalar(l);
      x.set(y.y, -y.x, 0);
      if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
      x.normalize();
      z.crossVectors(x, y);
      bars.setMatrixAt(k++, m.makeBasis(x.multiplyScalar(thick * big), y.multiplyScalar(l), z.multiplyScalar(thick * big)).setPosition(a));
    };
    this.wheels.forEach(({ hub, spin, mount }, i) => {
      const { position: { y }, rotation: { y: turn } } = mounts[mount];
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const point = (q: number): THREE.Vector3 => {
        if (!plan.nodes[q].part.startsWith('hub')) return this.at(q);
        const [dx, dz] = [R[q * 3] - hub.home[0], R[q * 3 + 2] - hub.z];
        return new THREE.Vector3(hub.home[0] + dx * c + dz * s, R[q * 3 + 1] + y - rest, hub.z + dz * c - dx * s);
      };
      if (!spin.visible) {
        for (let j = 0; j < 7; j++) none();
        springs.setMatrixAt(i, m.makeScale(0, 0, 0));
        return;
      }
      for (const b of [...hub.arms, hub.rod]) bar(point(plan.beams[b].a), point(plan.beams[b].b), 0.017);
      const end = point(plan.beams[hub.spring].b);
      const from = point(plan.beams[hub.spring].a).lerp(end, 0.1);
      const d = end.clone().sub(from);
      x.set(0, 0, 1).cross(d).normalize();
      springs.setMatrixAt(i, m.makeBasis(x, d, z.crossVectors(x, d).normalize()).setPosition(from));
      bar(from, end, 0.021);
      if (hub.front) none();
      else {
        const mid = point(hub.own[0]).add(point(hub.own[1])).multiplyScalar(0.5);
        mid.y += 0.1;
        bar(mid, new THREE.Vector3(hub.home[0], hub.home[1] + y - rest, hub.z), 0.026);
      }
    });
    bars.instanceMatrix.needsUpdate = springs.instanceMatrix.needsUpdate = true;
  }

  /** The mud, dust and water that everything picks up in this frame. `share` of 1 is a map where dust lies everywhere. */
  soil(v: Vehicle, dt: number, share = 1): void {
    const { bones: B, shell: { rest } } = this;
    const pace = Math.abs(v.speed);
    const go = Math.min(1, pace / 14);
    const on = v.inWater ? 'water' : v.mud > 0.4 ? 'mud' : v.damp > 0 ? 'wet' : 'dirt';
    const splash: { w: RealWheel; much: number }[] = [];
    let dust = 0;
    for (const w of this.wheels) {
      const sim = this.kind === 'bike' ? v.wheels[w.mount * 2] : v.wheels[w.mount];
      const d = w.own.uState.value;
      const spin = Math.min(1.6, pace / 9 + Math.abs(v.sliding) / 2);
      if (sim.ground) {
        if (on === 'mud') {
          d.y = upTo1(d.y + spin * dt * 0.7);
          d.w = Math.min(0.55, d.w + spin * dt * 0.7);
          splash.push({ w, much: spin });
        } else if (on === 'water') {
          d.w = 1;
          d.y -= d.y * dt * (0.3 + spin * 0.9);
          d.z -= d.z * dt * (0.5 + spin * 1.4);
          splash.push({ w, much: spin });
        } else {
          d.z = upTo1(d.z + spin * dt * 0.16 * share * (1 - d.w * 0.6));
          d.y -= d.y * dt * spin * 0.1;
          d.w -= d.w * dt * spin * 0.5;
          if (on === 'dirt') dust += spin * share;
        }
      }
      d.set(0, upTo1(d.y), upTo1(d.z), upTo1(d.w - dt * 0.055 * (1 + spin)));
    }
    dust *= 4 / this.wheels.length;
    for (let i = 0; i < this.n; i++) {
      const b = i * WIDE;
      const [x, h, z] = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]];
      const y = h * this.tall;
      const low = Math.max(0, 1.5 - y);
      const bath = upTo1((0.88 - y) / 0.35);
      let [mud, dry, wet] = [B[b + MUD], B[b + DUST], B[b + WET]];
      if (dust) dry += dust * go * dt * (0.0007 + 0.0022 * low + (z < -1.2 ? 0.0022 : 0)) * (1 - wet * 0.7);
      for (const { w: { hub }, much } of splash) {
        const far = Math.hypot(x - hub.home[0], h - hub.home[1], z - hub.z);
        if (far > 2.4) continue;
        const k = (1 - far / 2.4) * (hub.z - z > -0.3 ? 1 : 0.45) * much * go;
        if (on === 'mud') {
          mud += k * dt * 0.1;
          wet += k * dt * 0.2;
        } else {
          wet += k * dt * 5.5;
          mud -= mud * Math.min(0.5, k * dt * 1.5) * bath;
          dry -= dry * Math.min(0.5, k * dt * 2) * bath;
          B[b + BLOOD] -= B[b + BLOOD] * Math.min(0.5, k * dt) * bath;
        }
      }
      B[b + MUD] = upTo1(mud);
      B[b + DUST] = upTo1(dry);
      B[b + WET] = upTo1(wet - dt * (0.018 + 0.035 * go));
    }
    this.soiled++;
  }
  /** Blood on everything within `reach` of a place, seen from the road below the middle. */
  smear(x: number, y: number, z: number, reach: number, much: number): void {
    const { bones: B } = this;
    const at = new THREE.Vector3();
    for (let i = 0; i < this.n; i++) {
      this.at(i, at);
      const d = Math.hypot(at.x - x, at.y - y, at.z - z);
      if (d < reach) B[i * WIDE + BLOOD] = upTo1(B[i * WIDE + BLOOD] + much * (1 - d / reach));
    }
    this.soiled += 99;
  }
  /** Takes over the dirt of the vehicle that this one replaces. */
  inherit(old: RealBody): void {
    if (old.n !== this.n) return;
    for (let i = 0; i < this.n; i++) for (const k of [MUD, DUST, WET, BLOOD]) this.bones[i * WIDE + k] = old.bones[i * WIDE + k];
    this.shape.set(old.shape);
    this.wheels.forEach((w, i) => w.own.uState.value.copy(old.wheels[i].own.uState.value));
    this.stale = true;
  }
}

/** What people have on that only the plain models know how to wear. */
export const plain = (kind: VehicleKind, gear: Outfit): boolean => kind === 'bike' && !!gear.frame;
