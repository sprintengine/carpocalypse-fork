import * as THREE from 'three';
import type { Race } from '../sim/race';
import type { VehicleKind } from '../sim/vehicle';
import type { Track } from '../sim/track';
import { keepWarm } from './warm';

/** How long the tracks stay in seconds, how many pieces there is room for, and how near the camera a vehicle has to be to leave any. */
const STAYS = [{ lasts: 0, most: 0, near: 0 }, { lasts: 10, most: 8000, near: 70 }, { lasts: 45, most: 20000, near: 200 }];
/** A piece is this long, in metres. A wheel that bounces leaves no gap up to the second number. */
const [PIECE, GAP] = [0.9, 2.6];
/** How far they lie above the ground, and how far a wheel may be from the ground of the map. On a ramp or a wreck there is none to mark. */
const [LIFT, OFF] = [0.06, 0.5];
/** Neither end of a piece hangs further down or up than this, so that none covers the side of a ledge. */
const STEP = 0.8;
/** The ground remembers in squares of this many metres how dark it is, and none gets darker than `MOST`, where 1 is a skid. There is room for `SQUARES` of them. */
const [SQUARE, SQUARES, MOST] = [0.8, 2 ** 16, 1.4];
/** How wide a tyre is. */
const WIDE: Record<VehicleKind, number> = { bike: 0.2, buggy: 0.42, jeep: 0.4, truck: 0.6, tanker: 0.6 };
/** The same for the bikes that people can buy, whose back tyre is fatter. */
const FAT = 0.38;
/** What is left of the light of the ground in a track. */
const TINT = { dirt: [0.52, 0.46, 0.42], mud: [0.46, 0.41, 0.38], grass: [0.5, 0.42, 0.34], snow: [0.5, 0.62, 0.8], ice: [0.8, 0.87, 0.93], tar: [0.22, 0.22, 0.23] } as const;

/** It only darkens what lies below, so it fits any light and any shadow. */
const MARK = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40,
  blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  uniforms: { uNow: { value: 0 }, uLasts: { value: 1 } },
  vertexShader: /* glsl */ `
    attribute vec4 aMark; attribute vec3 aTint; uniform float uNow, uLasts; varying vec2 vU; varying float vMuch; varying vec3 vTint;
    void main(){
      vU = aMark.xy; vTint = aTint;
      // They fade in the last third of their time, and far away, where they would only flicker.
      vMuch = aMark.w * (1.0 - smoothstep(uLasts * 0.65, uLasts, uNow - aMark.z)) * (1.0 - smoothstep(90.0, 170.0, distance(position, cameraPosition)));
      gl_Position = vMuch > 0.0 ? projectionMatrix * viewMatrix * vec4(position, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    varying vec2 vU; varying float vMuch; varying vec3 vTint;
    void main(){
      float x = abs(vU.x);
      // The blocks of the tyre press deeper than what lies between them. From far away only the average is left.
      float y = vU.y * 3.2 + x * 0.7, blur = fwidth(y);
      float block = mix(smoothstep(0.12, 0.3, abs(fract(y) - 0.5) * 2.0), 0.75, clamp(blur * 1.6 - 0.2, 0.0, 1.0));
      float a = vMuch * (1.0 - smoothstep(0.72, 1.0, x)) * mix(0.55, 1.0, block);
      gl_FragColor = vec4(mix(vec3(1.0), vTint, a), 1.0);
      #include <colorspace_fragment>
    }`,
});
const layout = (most: number): THREE.BufferGeometry => {
  const geo = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['aMark', 4], ['aTint', 3]] as const) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(most * 4 * size), size).setUsage(THREE.DynamicDrawUsage));
  return geo;
};
keepWarm([MARK], layout(1));

/** Where one wheel left its last mark. */
interface End { x: number; z: number; left: THREE.Vector3; right: THREE.Vector3; along: number; much: number }

/** The tracks that tyres leave in the ground, in one draw call. */
export class Tracks {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly ends = new Map<number, End>();
  /** Which square it is, how dark it was and when, and which wheel came last and how much it added. */
  private readonly worn = { square: new Int32Array(SQUARES), dark: new Float32Array(SQUARES), when: new Float32Array(SQUARES), by: new Int32Array(SQUARES).fill(-1), added: new Float32Array(SQUARES) };
  private count = 0;
  private now = 0;
  private readonly how: (typeof STAYS)[number];
  private readonly at = new THREE.Vector3();

  constructor(private readonly race: Race, level: number) {
    this.how = STAYS[level];
    const { most, lasts } = this.how;
    const geo = layout(most);
    const index = new Uint32Array(most * 6);
    for (let i = 0; i < most; i++) index.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6);
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setDrawRange(0, 0);
    MARK.uniforms.uLasts.value = lasts;
    this.mesh = new THREE.Mesh(geo, MARK);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    // Below the boost strips and everything else that lies on the ground.
    this.mesh.renderOrder = 0.5;
  }

  /** Call this once per frame, before the wheels of anybody are marked. */
  tick(dt: number): void {
    this.now += dt;
    MARK.uniforms.uNow.value = this.now;
  }

  /** Marks where the wheels of somebody are now. `root` is where people see the vehicle. */
  mark(id: number, root: THREE.Object3D, eye: THREE.Vector3): void {
    const v = this.race.racers[id].vehicle;
    const { track } = this.race;
    const s = v.spec;
    const bike = v.kind === 'bike';
    // The front wheels roll where the back ones do, near enough.
    const near = !v.inWater && !v.ghost && root.position.distanceToSquared(eye) < this.how.near ** 2;
    v.wheels.forEach((w, i) => {
      if (w.front || (bike && w.local.x < 0)) return;
      const key = id * 4 + i;
      const old = this.ends.get(key);
      if (!near || !w.ground || v.lost & (1 << i)) return;
      const { at } = this;
      at.set(bike ? 0 : w.local.x, w.local.y - w.drop + s.travel - s.wheelR, w.local.z).applyQuaternion(root.quaternion).add(root.position);
      const end = old && Math.hypot(at.x - old.x, at.z - old.z) < GAP ? old : null;
      const [dx, dz] = end ? [at.x - end.x, at.z - end.z] : [0, 0];
      const far = Math.hypot(dx, dz);
      if (end && far < PIECE) return;
      const floor = track.floorAt(at.x, at.y + 1, at.z);
      const kind = Math.abs(at.y - floor) < OFF ? groundOf(track, at.x, at.y, at.z) : null;
      if (!kind) return;
      const slides = Math.min(1, v.sliding);
      // On tar only a tyre that slides leaves anything.
      const much = this.wear(key, at.x, at.z, kind === 'tar' ? Math.max(0, slides * 1.4 - 0.3) : 0.6 + 0.4 * slides);
      const half = ((bike && v.frame ? FAT : WIDE[v.kind]) / 2) * (1 + slides * 0.35);
      const [nx, nz] = far > 0.01 ? [(-dz / far) * half, (dx / far) * half] : [0, 0];
      const edge = (k: number): THREE.Vector3 => new THREE.Vector3(at.x + nx * k, track.floorAt(at.x + nx * k, at.y + 1, at.z + nz * k) + LIFT, at.z + nz * k);
      const next: End = { x: at.x, z: at.z, left: edge(1), right: edge(-1), along: (end?.along ?? 0) + far, much };
      this.ends.set(key, next);
      if (!end || end.much + much <= 0) return;
      // Somebody who goes back has the left side where the right one was.
      if ((end.left.x - end.right.x) * nx + (end.left.z - end.right.z) * nz < 0) [end.left, end.right] = [end.right, end.left];
      if ([end.left, end.right, next.left, next.right].every((p) => Math.abs(p.y - at.y) < STEP)) this.lay(end, next, TINT[kind]);
    });
  }

  /** How much of a mark there is still room for. Without this, the start of a race would turn black. */
  private wear(key: number, x: number, z: number, much: number): number {
    if (!much) return 0;
    const { square, dark, when, by, added } = this.worn;
    const [a, b] = [Math.floor(x / SQUARE), Math.floor(z / SQUARE)];
    const id = (a << 16) ^ (b & 0xffff);
    const k = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) & (SQUARES - 1);
    const same = by[k] >= 0 && square[k] === id;
    // Two pieces of the same track count once.
    if (same && by[k] === key && this.now - when[k] < 0.5) return Math.min(much, added[k]);
    const was = same ? dark[k] * Math.max(0, 1 - (this.now - when[k]) / this.how.lasts) : 0;
    const adds = Math.min(much, Math.max(0, MOST - was));
    [square[k], dark[k], when[k], by[k], added[k]] = [id, was + adds, this.now, key, adds];
    return adds;
  }

  private lay(from: End, to: End, tint: readonly number[]): void {
    const { most } = this.how;
    const slot = this.count++ % most;
    const { position, aMark, aTint } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    // The first piece has no direction to begin with, so it starts as a point.
    [from.left, from.right, to.left, to.right].forEach((p, k) => {
      const e = k < 2 ? from : to;
      position.setXYZ(slot * 4 + k, p.x, p.y, p.z);
      aMark.setXYZW(slot * 4 + k, k % 2 ? -1 : 1, e.along, this.now, e.much);
      aTint.setXYZ(slot * 4 + k, tint[0], tint[1], tint[2]);
    });
    for (const a of [position, aMark, aTint]) {
      a.addUpdateRange(slot * 4 * a.itemSize, 4 * a.itemSize);
      a.needsUpdate = true;
    }
    this.mesh.geometry.setDrawRange(0, Math.min(this.count, most) * 6);
  }
}

/** What the tyres press into here. */
function groundOf(track: Track, x: number, y: number, z: number): keyof typeof TINT | null {
  const { look } = track.map;
  const deck = track.deckAt(x, y + 1, z) !== null;
  if (look === 'coast' || look === 'carnival') return deck || track.maskAt(x, z, 0) > 0.5 ? 'tar' : 'grass';
  if (deck) return null;
  if (look === 'alps' && track.surfaceAt(x, y, z) === 'dirt' && track.maskAt(x, z, 0) > 0.5) return 'tar';
  const on = track.surfaceAt(x, y, z);
  return on !== 'dirt' ? on : track.maskAt(x, z, 2) > 0.5 && track.maskAt(x, z, 0) < 0.3 ? 'grass' : 'dirt';
}
