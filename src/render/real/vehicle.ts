import * as THREE from 'three';
import type { Vehicle, VehicleKind } from '../../sim/vehicle';
import { HINGE } from '../vehicles/truck';
import type { Bend } from './bend';
import { shellOf, type Shell } from './shell';
import { WIDE } from './soft/crash';

/** Mud, dust, water and blood have these places among the numbers of a point. */
const [MUD, DUST, WET, BLOOD] = [7, 11, 15, 16];
/** All the others say where a point is and how bent it is. */
const PLACED = [0, 1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 17];
const upTo1 = (v: number): number => Math.max(0, Math.min(1, v));

/** Something that turns with the wheel in front of it, or on a hinge of its own. */
type Joint = { nodes: number[]; m: THREE.Matrix4 };

/** What bends inside the bodywork of a vehicle. Where every point of it is comes from outside, and the shaders draw it that way. This also makes it dirty. */
export class RealBody {
  /** Where the road is below the middle of the vehicle. */
  readonly group = new THREE.Group();
  readonly shell: Shell;
  readonly n: number;
  /** How every point is turned and moved, and how bent it is. */
  readonly shape: Float32Array;
  /** The same with everything that moves by itself, and with the dirt. This goes to the graphics card. */
  private readonly bones: Float32Array;
  private readonly picture: THREE.DataTexture;
  readonly bend: Bend;
  readonly high: number;
  /** How much smaller the vehicle is than a car. Dirt reaches higher on something small. */
  private readonly tall: number;
  private readonly joints: Joint[] = [];
  /** Everything has to be laid out again. */
  stale = true;
  /** Close enough to see fresh dirt at once. */
  near = true;
  private soiled = 0;
  /** Pieces that lie on the road: they stay where they are while the vehicle drives on. */
  loose: Joint[] = [];

  constructor(readonly kind: VehicleKind, spec: { wheelR: number; wheelY: number }) {
    this.shell = shellOf(kind);
    this.n = this.shell.plan.nodes.length;
    this.high = spec.wheelR - spec.wheelY;
    this.group.position.y = -this.high;
    this.tall = 0.52 / spec.wheelR;
    this.shape = new Float32Array(this.n * WIDE);
    this.bones = new Float32Array(this.n * WIDE);
    this.picture = new THREE.DataTexture(this.bones, this.n * (WIDE / 4), 1, THREE.RGBAFormat, THREE.FloatType);
    this.group.userData.own = [this.picture];
    this.bend = { uBones: { value: this.picture }, uHigh: { value: this.high }, uCrack: { value: 0 }, uDust: { value: new THREE.Color('#7d5a3c') } };
    this.whole();
    // In the garage nobody lays it out frame by frame, and it has to be seen there too.
    this.bones.set(this.shape);
    this.picture.needsUpdate = true;
  }

  /** Nothing is bent, and everything is where it belongs. */
  whole(): void {
    this.shape.fill(0);
    for (let i = 0; i < this.n; i++) for (const k of [0, 5, 10]) this.shape[i * WIDE + k] = 1;
    this.bend.uCrack.value = 0;
    this.loose = [];
    this.stale = true;
  }
  /** 0 is a whole windscreen. */
  shatter(how: number): void {
    this.bend.uCrack.value = how ? 1 : 0;
  }

  /** Lays everything out for this frame. `mounts` are the wheels as the game moves them, and `rest` is how high they are when the vehicle stands. `plate` is how far the bumper of a truck is turned, in radians. */
  pose(mounts: { position: THREE.Vector3; quaternion: THREE.Quaternion }[], rest: number, plate = 0): void {
    const { bones, shape, shell: { plan } } = this;
    this.joints.length = 0;
    this.joints.push(...this.loose);
    if (plate) this.joints.push({ nodes: plan.parts.bumper, m: new THREE.Matrix4().makeTranslation(0, this.high + HINGE.y, HINGE.z).multiply(new THREE.Matrix4().makeRotationX(plate)).multiply(new THREE.Matrix4().makeTranslation(0, -this.high - HINGE.y, -HINGE.z)) });
    if (this.kind === 'bike') {
      const { position: { x, y, z }, quaternion } = mounts[0];
      this.joints.push({ nodes: plan.parts.fork, m: new THREE.Matrix4().makeTranslation(x, y + this.high, z).multiply(new THREE.Matrix4().makeRotationFromQuaternion(quaternion)).multiply(new THREE.Matrix4().makeTranslation(0, -rest - this.high, -z)) });
    }
    if (this.stale || this.joints.length) {
      for (let i = 0; i < this.n; i++) for (const k of PLACED) bones[i * WIDE + k] = shape[i * WIDE + k];
      for (const { nodes, m: { elements: e } } of this.joints) for (const i of nodes) {
        const b = i * WIDE;
        for (const c of [0, 4, 8, 12]) {
          const [x, y, z] = [bones[b + c], bones[b + c + 1], bones[b + c + 2]];
          for (let k = 0; k < 3; k++) bones[b + c + k] = e[k] * x + e[4 + k] * y + e[8 + k] * z + (c === 12 ? e[12 + k] : 0);
        }
      }
      this.stale = false;
      this.picture.needsUpdate = true;
    } else if (this.soiled > (this.near ? 0 : 20)) this.picture.needsUpdate = true;
    if (this.picture.needsUpdate) this.soiled = 0;
  }

  /** Where a point is now, seen from the road below the middle. */
  at(i: number, out = new THREE.Vector3()): THREE.Vector3 {
    const { bones: B, shell: { rest: R } } = this;
    const b = i * WIDE;
    const [x, y, z] = [R[i * 3], R[i * 3 + 1], R[i * 3 + 2]];
    return out.set(B[b] * x + B[b + 4] * y + B[b + 8] * z + B[b + 12], B[b + 1] * x + B[b + 5] * y + B[b + 9] * z + B[b + 13], B[b + 2] * x + B[b + 6] * y + B[b + 10] * z + B[b + 14]);
  }

  /** The mud, dust and water that everything picks up in this frame. `share` of 1 is a map where dust lies everywhere. */
  soil(v: Vehicle, dt: number, share = 1, muddy = v.mud > 0.4): void {
    const { bones: B, shell: { rest } } = this;
    const pace = Math.abs(v.speed);
    const go = Math.min(1, pace / 14);
    const on = v.inWater || v.wheels.some((w) => w.spot?.water) ? 'water' : muddy ? 'mud' : v.damp > 0 ? 'wet' : 'dirt';
    const splash: { x: number; y: number; z: number; much: number }[] = [];
    let dust = 0;
    const spin = Math.min(1.6, pace / 9 + Math.abs(v.sliding) / 2);
    const { wheelX, wheelR, front, rear } = v.spec;
    v.wheels.forEach((w, i) => {
      if (!w.ground) return;
      if (on === 'mud' || on === 'water') splash.push({ x: i % 2 ? -wheelX : wheelX, y: wheelR, z: i < 2 ? front : rear, much: spin });
      else if (on === 'dirt') dust += spin * share;
    });
    for (let i = 0; i < this.n; i++) {
      const b = i * WIDE;
      const [x, h, z] = [rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2]];
      const y = h * this.tall;
      const low = Math.max(0, 1.5 - y);
      const bath = upTo1((0.88 - y) / 0.35);
      let [mud, dry, wet] = [B[b + MUD], B[b + DUST], B[b + WET]];
      if (dust) dry += dust * go * dt * (0.0007 + 0.0022 * low + (z < -1.2 ? 0.0022 : 0)) * (1 - wet * 0.7);
      for (const { much, ...hub } of splash) {
        const far = Math.hypot(x - hub.x, h - hub.y, z - hub.z);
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
    this.stale = true;
  }
}
