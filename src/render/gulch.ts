import * as THREE from 'three';
import { VENT, ventAt, type Arena } from '../sim/arena';
import { rng } from '../sim/noise';
import type { Track } from '../sim/track';
import { GRAVITY } from '../sim/vehicle';
import { clock, upright, UPRIGHT } from './hell';
import { noiseTile } from './rock';

/** How many times wider than its hole a hot spring is, with all of its coloured rings. */
const RINGS = 2.3;
/** How long the water takes to fall back, in seconds. */
const FALL = 1.3;

/** Pools of blue water with rings of colour around them. They steam all the time, boil before they blow, and then throw up a column of water. */
export function springs(track: Track, arena: Arena): { add: THREE.Object3D[]; tick: (time: number) => void } {
  const add: THREE.Object3D[] = [];
  const ticks = arena.vents.map((v, i) => {
    const own = { uT: clock, uTile: { value: noiseTile() }, uPower: { value: 0 }, uBoil: { value: 0 }, uCloud: { value: 0 } };
    const pool = new THREE.RingGeometry(0.01, v.radius * RINGS, 56, 12).rotateX(-Math.PI / 2).translate(v.x, 0, v.z);
    const p = pool.attributes.position;
    for (let k = 0; k < p.count; k++) p.setY(k, track.heightAt(p.getX(k), p.getZ(k)) + 0.07);
    const water = new THREE.Mesh(pool, new THREE.ShaderMaterial({
      uniforms: { ...own, uAt: { value: new THREE.Vector3(v.x, v.radius, v.z) } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
      vertexShader: 'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `varying vec3 vW; uniform vec3 uAt; uniform float uT, uPower, uBoil; uniform sampler2D uTile;
        void main(){
          vec2 p = vW.xz - uAt.xz;
          float n = texture2D(uTile, vW.xz / 19.0).r, m = texture2D(uTile, vW.xz / 6.0).r, r = length(p);
          float d = r / uAt.y + (n - 0.5) * 0.55 + (m - 0.5) * 0.14;
          // Tiny living things colour the hot ground, each kind where it is just warm enough.
          vec3 c = mix(vec3(0.004, 0.05, 0.13), vec3(0.01, 0.30, 0.46), smoothstep(0.12, 0.5, d));
          c = mix(c, vec3(0.10, 0.62, 0.62), smoothstep(0.55, 0.95, d));
          c = mix(c, vec3(0.30, 0.55, 0.16), smoothstep(0.98, 1.12, d));
          c = mix(c, vec3(0.95, 0.62, 0.05), smoothstep(1.12, 1.3, d));
          c = mix(c, vec3(0.80, 0.21, 0.02), smoothstep(1.34, 1.62, d));
          c *= mix(1.0, 0.72 + 0.56 * m, smoothstep(1.0, 1.2, d));
          // Small waves run outwards, and the sky and the sun lie on them.
          float wet = smoothstep(1.06, 0.94, d);
          vec2 drift = vec2(uT * 0.35, -uT * 0.24);
          float wave = texture2D(uTile, (vW.xz + drift) / 7.0).r + texture2D(uTile, (vW.xz * 1.7 - drift) / 7.0).r - 1.0 + sin(r * 3.2 - uT * 3.0) * 0.10 * (1.0 + uBoil * 2.0);
          vec3 eye = normalize(cameraPosition - vW);
          float flat_ = 1.0 - max(eye.y, 0.0);
          c = mix(c, vec3(0.42, 0.62, 0.82), wet * (0.08 + 0.55 * pow(flat_, 4.0)) * (0.8 + wave * 0.8));
          c += wet * smoothstep(0.34, 0.5, wave) * 0.35;
          // It foams while it boils.
          float foam = smoothstep(0.62, 0.40, texture2D(uTile, (vW.xz + p * 0.12 * sin(uT * 7.0)) / 5.0).r + d * 0.42 - max(uBoil, uPower) * 0.22);
          c = mix(c, vec3(0.92, 0.97, 1.0), foam * max(uBoil, uPower) * smoothstep(1.25, 0.9, d));
          gl_FragColor = vec4(c, smoothstep(${RINGS.toFixed(1)} * 0.86, 1.4, d) * smoothstep(${RINGS.toFixed(1)}, ${RINGS.toFixed(1)} * 0.85, r / uAt.y));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    // As high as it throws people, and a bit more.
    const tall = (v.up * v.up) / (2 * GRAVITY) + 3;
    const sheet = (size: number, wide: number, seed: number, order: number, fragment: string): THREE.Mesh => {
      const mesh = new THREE.Mesh(upright([{ x: v.x, y: track.heightAt(v.x, v.z) - 0.3, z: v.z, size }], rng(seed)), new THREE.ShaderMaterial({
        uniforms: own, transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: UPRIGHT(wide),
        fragmentShader: /* glsl */ `varying vec2 vU; varying float vS, vFar; uniform float uT, uPower, uBoil, uCloud; uniform sampler2D uTile;
          void main(){ float x = (vU.x - 0.5) * 2.0; ${fragment}
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      }));
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      return mesh;
    };
    const thick = (v.radius * 2.4) / tall;
    const jet = sheet(tall, thick, i + 3, 3, /* glsl */ `
      float y = vU.y / max(uPower, 0.02);
      float a = texture2D(uTile, vec2(x * 0.10 + vS, vU.y * ${(tall / 60).toFixed(3)} - uT * 0.9)).r, b = texture2D(uTile, vec2(x * 0.35 - vS, vU.y * ${(tall / 22).toFixed(3)} - uT * 1.7)).r;
      // A narrow column that opens like a tree at the top, with a splash around its foot.
      float wide = 0.30 + 0.10 * sin(vS * 40.0) * y + 0.42 * smoothstep(0.45, 0.95, y) + 0.45 * smoothstep(0.10, 0.0, vU.y);
      float f = 1.0 - abs(x) / wide + (a - 0.5) * 1.5 + (b - 0.5) * 1.1;
      f = smoothstep(0.0, 0.42, f) * smoothstep(1.02, 0.80, y + (a - 0.5) * 0.35) * smoothstep(1.0, 0.8, abs(x)) * smoothstep(0.0, 0.05, vU.y - x * x * 0.03);
      // The sun comes from one side, and the other side is blue.
      vec3 c = mix(vec3(0.36, 0.62, 0.78), vec3(0.98, 0.99, 1.0), clamp(0.55 + (b - 0.5) * 1.8 + (a - 0.5) - x * 0.25, 0.0, 1.0));
      gl_FragColor = vec4(c, f * 0.95);`);
    const steam = sheet(tall * 1.25, Math.max(0.5, thick * 1.5), i + 30, 2, /* glsl */ `
      float a = texture2D(uTile, vec2(x * 0.11 + vS, vU.y * 0.20 - uT * 0.045)).r, b = texture2D(uTile, vec2(x * 0.30 - vS, vU.y * 0.55 - uT * 0.11)).r;
      float s = max(0.24 + 0.12 * uBoil, uCloud), y = vU.y / s;
      float f = smoothstep(0.42, 0.80, a * 0.65 + b * 0.35 + 0.22 * (1.0 - abs(x) / (0.25 + 0.6 * y)) + 0.10 * uCloud) * smoothstep(1.0, 0.35, y) * smoothstep(0.0, 0.08, vU.y) * smoothstep(1.0, 0.55, abs(x));
      gl_FragColor = vec4(mix(vec3(0.72, 0.74, 0.80), vec3(1.0, 0.96, 0.90), b), f * (0.42 + 0.35 * max(uBoil, uCloud)));`);
    add.push(water, steam, jet);
    return (time: number) => {
      const now = ventAt(v, time);
      const t = (((time - v.at) % VENT.every) + VENT.every) % VENT.every;
      const sunk = Math.max(0, 1 - (t - VENT.lasts) / FALL);
      own.uPower.value = now === 2 ? Math.min(1, 0.45 + t * 5) : now === 1 ? 0.10 + 0.07 * Math.random() : t < 3 ? sunk * sunk : 0;
      own.uBoil.value = now === 1 ? 1 : now === 2 ? 1 : sunk;
      own.uCloud.value = now === 1 ? 0 : Math.min(1, 0.3 + t * 0.9) * Math.max(0, 1 - t / 5);
      jet.visible = own.uPower.value > 0.01;
    };
  });
  return { add, tick: (time) => ticks.forEach((f) => f(time)) };
}
