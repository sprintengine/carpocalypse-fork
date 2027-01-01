import * as THREE from 'three';
import { WATER_Y, type World } from '../sim/track';
import type { V3 } from '../sim/vec';
import { noiseTile, SUN_DIR } from './rock';
import { quality } from './surface';
import { groundGlsl } from './water';

const MAX = 1600;
/** How many fires light up what is around them at once, and how many metres apart they count as two. */
export const LAMPS = 6;
const APART = 7;
/** Where the brightest fires are, with their strength in the last number, and their colours. The first ones are the brightest. */
export interface Lamps { at: THREE.Vector4[]; tints: THREE.Vector3[] }

/** Dust is a lumpy, sunlit cloud. A drop is stretched along its path. Foam lies flat on the water. A glow is a soft bright spot. A sheet is thrown water that tears into threads and drops. */
export type PuffKind = 'dust' | 'drop' | 'foam' | 'glow' | 'sheet';
const KIND: Record<PuffKind, number> = { dust: 0, drop: 1, foam: 2, glow: 3, sheet: 4 };

export interface PuffLook {
  colour: string;
  size: number;
  kind?: PuffKind;
  grow?: number;
  life?: number;
  alpha?: number;
  gravity?: number;
  spread?: number;
  /** How much sun it is in, from 0 to 1. */
  sun?: number;
}

interface Puff {
  p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; size: number; grow: number; alpha: number; gravity: number;
  colour: THREE.Color; kind: number; seed: number; sun: number; far: number;
  /** How much of its life is over, from 0 to 1. */
  t: number;
}

/** Dust, mud, spray, foam and sparks, in one draw call. */
export class Particles {
  readonly mesh: THREE.Mesh;
  private list: Puff[] = [];
  readonly lamps: Lamps = { at: Array.from({ length: LAMPS }, () => new THREE.Vector4()), tints: Array.from({ length: LAMPS }, () => new THREE.Vector3()) };
  private readonly pos = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly col = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  /** The kind, the seed, the sun, and the age from 0 to 1. */
  private readonly more = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
  private readonly vel = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly colours = new Map<string, THREE.Color>();

  constructor(private readonly limit: number, ground: THREE.Texture, world: World) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.attributes.position);
    for (const [name, a] of [['iPos', this.pos], ['iCol', this.col], ['iMore', this.more], ['iVel', this.vel]] as const) {
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
    }
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTile: { value: noiseTile() }, uGround: { value: ground }, uSun: { value: SUN_DIR } },
      vertexShader: /* glsl */ `
        attribute vec4 iPos, iCol, iMore; attribute vec3 iVel; uniform vec3 uSun;
        varying vec2 vU; varying vec4 vC, vM; varying vec3 vP; varying vec2 vS; varying float vSize;
        void main(){
          vU = position.xy * 2.0; vC = iCol; vM = iMore; vSize = iPos.w;
          float a = iMore.y * 6.283; mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a));
          vec4 m;
          if (iMore.x > 1.5 && iMore.x < 2.5) {
            vec2 q = turn * position.xy * iPos.w;
            m = viewMatrix * vec4(iPos.xyz + vec3(q.x, 0.0, q.y), 1.0);
          } else {
            m = viewMatrix * vec4(iPos.xyz, 1.0);
            vec2 q = position.xy * iPos.w;
            if (iMore.x > 0.5 && iMore.x < 1.5) {
              vec2 d = (viewMatrix * vec4(iVel, 0.0)).xy; float l = length(d);
              d = l > 0.01 ? d / l : vec2(0.0, 1.0);
              // Drops near the camera stay small on the screen.
              q *= clamp(-m.z / 11.0, 0.12, 1.0);
              q = d * q.y * (1.0 + min(l * 0.3, 3.0)) + vec2(d.y, -d.x) * q.x * 0.7;
            } else if (iMore.x > 3.5) {
              vec2 d = (viewMatrix * vec4(iVel, 0.0)).xy; float l = length(d);
              d = l > 0.01 ? d / l : vec2(0.0, 1.0);
              q = d * q.y * (1.0 + min(l * 0.1, 1.1)) + vec2(d.y, -d.x) * q.x;
              vC.a *= smoothstep(1.0, 6.0, -m.z);
            }
            m.xy += q;
            // Clouds close to the camera would hide the road.
            if (iMore.x < 0.5) vC.a *= smoothstep(2.0, 17.0, -m.z);
          }
          vS = normalize((viewMatrix * vec4(uSun, 0.0)).xy + 1e-4);
          vP = (vec4(m.xyz - viewMatrix[3].xyz, 0.0) * viewMatrix).xyz;
          gl_Position = projectionMatrix * m;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vU; varying vec4 vC, vM; varying vec3 vP; varying vec2 vS; varying float vSize; uniform sampler2D uTile;
        ${groundGlsl(world)}
        void main(){
          float d = length(vU), a; vec3 c = vC.rgb;
          if (vM.x < 0.5) {
            // Lumps are worn away as the cloud gets older, and its sunny side is brighter.
            vec2 o = vec2(vM.y * 7.1, vM.y * 3.7);
            float n = texture2D(uTile, vU * 0.045 + o).r * 0.65 + texture2D(uTile, vU * 0.13 + o + vM.w * 0.03).r * 0.35;
            float body = (1.0 - d * d) + (n - 0.5) * 1.5;
            a = smoothstep(0.05 + vM.w * 0.25, 0.75 + vM.w * 0.25, body) * smoothstep(1.0, 0.75, d);
            float lit = dot(vU, vS) * 0.55 + (n - 0.5) * 1.1 + 0.55;
            c *= mix(0.70, 1.14, smoothstep(0.0, 1.0, lit)) * mix(0.78, 1.0, vM.z);
            a *= smoothstep(-0.05, 0.25 + vSize * 0.22, vP.y - groundAt(vP.xz));
          } else if (vM.x < 1.5) {
            a = smoothstep(1.0, 0.55, d);
            c *= (0.82 + 0.3 * smoothstep(-0.6, 0.6, dot(vU, vS))) * mix(0.7, 1.0, vM.z);
          } else if (vM.x < 2.5) {
            if (groundAt(vP.xz) > ${WATER_Y.toFixed(2)}) discard;
            float n = texture2D(uTile, vP.xz * 0.075 + vM.y).g * 0.55 + texture2D(uTile, vP.xz * 0.15 + vM.y).g * 0.45;
            a = smoothstep(0.0, 0.25, 1.0 - d * d - n * (0.8 + vM.w * 1.6));
            c *= mix(0.7, 1.0, vM.z);
          } else if (vM.x > 3.5) {
            // Threads run along the way that the water flies. It starts as a closed film, and ends as drops.
            vec2 o = vec2(vM.y * 5.3, vM.y * 9.1);
            float web = texture2D(uTile, vec2(vU.x * 0.21, vU.y * 0.06) + o).r * 0.6 + texture2D(uTile, vec2(vU.x * 0.5, vU.y * 0.17) + o * 1.7).r * 0.4;
            float drops = texture2D(uTile, vU * 0.42 + o.yx).r;
            float body = (1.0 - d * d) * 0.62 + mix(web, drops, vM.w * 0.8) - 0.42 - vM.w * 0.34;
            a = smoothstep(0.0, 0.14, body) * smoothstep(1.0, 0.7, d);
            // Thin water lets the land through, and its rims and threads catch the sun.
            float rim = smoothstep(0.0, 0.05, body) * (1.0 - smoothstep(0.05, 0.22, body));
            c *= mix(0.62, 1.0, vM.z) * mix(0.72, 1.3, rim);
            a *= mix(0.42, 1.0, rim) * smoothstep(-0.02, 0.12, vP.y - groundAt(vP.xz));
          } else a = smoothstep(1.0, 0.25, d);
          a *= vC.a;
          if (a < 0.01) discard;
          gl_FragColor = vec4(c, a);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  emit(p: V3, v: V3, o: PuffLook): void {
    if (this.list.length >= this.limit) {
      // Make room by dropping the one that has faded the most.
      let [old, most] = [0, this.list[0].t];
      for (let i = 1; i < this.list.length; i++) {
        const { t } = this.list[i];
        if (t > most) [old, most] = [i, t];
      }
      this.list[old] = this.list[this.list.length - 1];
      this.list.pop();
    }
    const j = (): number => (Math.random() - 0.5) * 2 * (o.spread ?? 1);
    let colour = this.colours.get(o.colour);
    if (!colour) this.colours.set(o.colour, (colour = new THREE.Color(o.colour)));
    const flat = o.kind === 'foam';
    this.list.push({
      p: new THREE.Vector3(p.x + j() * 0.2, p.y + (flat ? 0 : Math.random() * 0.15), p.z + j() * 0.2),
      v: new THREE.Vector3(v.x + j(), flat ? 0 : v.y + j() * 0.5, v.z + j()),
      age: 0, life: (o.life ?? 1) * (0.7 + Math.random() * 0.6), size: o.size * (0.7 + Math.random() * 0.6), grow: o.grow ?? 1.5,
      alpha: o.alpha ?? 0.5, gravity: o.gravity ?? 0, colour, kind: KIND[o.kind ?? 'dust'], seed: Math.random(), sun: o.sun ?? 1, far: 0, t: 0,
    });
  }

  burst(p: V3, n: number, speed: number, up: number, o: PuffLook): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.4 + Math.random() * 0.8);
      this.emit(p, { x: Math.cos(a) * s, y: up * (0.3 + Math.random()), z: Math.sin(a) * s }, o);
    }
  }

  /** Everything that glows is light for the land around it. What glows close together is one lamp. */
  private glow(eye: THREE.Vector3): void {
    const { lamps } = this;
    const found = new Map<string, { x: number; y: number; z: number; r: number; g: number; b: number; much: number }>();
    for (const q of this.list) {
      if (q.kind !== KIND.glow) continue;
      const { p, colour } = q;
      const much = (q.size * (1 + q.grow * q.t)) ** 2 * q.alpha * (1 - q.t);
      const key = `${Math.round(p.x / APART)},${Math.round(p.y / APART)},${Math.round(p.z / APART)}`;
      let one = found.get(key);
      if (!one) found.set(key, (one = { x: 0, y: 0, z: 0, r: 0, g: 0, b: 0, much: 0 }));
      one.x += p.x * much; one.y += p.y * much; one.z += p.z * much;
      one.r += colour.r * much; one.g += colour.g * much; one.b += colour.b * much;
      one.much += much;
    }
    const best = [...found.values()].filter((o) => o.much > 0.05).map((o) => ({ o, near: o.much / (400 + (o.x / o.much - eye.x) ** 2 + (o.z / o.much - eye.z) ** 2) })).sort((a, b) => b.near - a.near);
    for (let i = 0; i < LAMPS; i++) {
      const o = best[i]?.o;
      if (!o) {
        lamps.at[i].w = 0;
        continue;
      }
      // A hundred sparks are not a hundred times as bright as one, or an explosion would turn everything white.
      lamps.at[i].set(o.x / o.much, o.y / o.much, o.z / o.much, Math.min(26, 0.9 * o.much ** 0.55));
      lamps.tints[i].set(o.r / o.much, o.g / o.much, o.b / o.much);
    }
  }

  tick(dt: number, camera: THREE.Camera): void {
    const c = camera.position;
    this.list = this.list.filter((q) => (q.age += dt) < q.life);
    for (const q of this.list) {
      q.t = q.age / q.life;
      q.v.y -= q.gravity * dt;
      q.v.multiplyScalar(1 - Math.min(1, dt * (q.gravity ? 0.4 : 1.8)));
      q.p.addScaledVector(q.v, dt);
      // Foam lies under everything else, so it is drawn first.
      q.far = q.p.distanceToSquared(c) + (q.kind === 2 ? 1e7 : 0);
    }
    if (quality.fire) this.glow(c);
    // Draw the far ones first, so that they blend properly.
    this.list.sort((a, b) => b.far - a.far);
    this.list.forEach((q, i) => {
      const { t } = q;
      this.pos.setXYZW(i, q.p.x, q.p.y, q.p.z, q.size * (1 + q.grow * (q.kind === 0 ? Math.sqrt(t) : t)));
      this.col.setXYZW(i, q.colour.r, q.colour.g, q.colour.b, q.alpha * Math.min(1, t * 8) * (q.kind === 1 || q.kind === 4 ? Math.min(1, (1 - t) * 3) : 1 - t));
      this.more.setXYZW(i, q.kind, q.seed, q.sun, t);
      this.vel.setXYZ(i, q.v.x, q.v.y, q.v.z);
    });
    this.geo.instanceCount = this.list.length;
    this.pos.needsUpdate = this.col.needsUpdate = this.more.needsUpdate = this.vel.needsUpdate = true;
  }
}
