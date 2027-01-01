import * as THREE from 'three';
import type { Dip } from '../sim/pools';
import type { Track } from '../sim/track';
import { noiseTile } from './rock';

/** So many rings can spread over the puddles at once. */
const RINGS = 12;
/** Where each ring began, when, and how strong it is. All puddles share them. */
const rings = { value: Array.from({ length: RINGS }, () => new THREE.Vector4(0, 0, -99, 0)) };
const now = { value: 0 };
let next = 0;

/** A tyre has gone through the water here. `much` is from 0 to 1. */
export function disturb(x: number, z: number, much: number): void {
  rings.value[next].set(x, z, now.value, much);
  next = (next + 1) % RINGS;
}
export const ripple = (dt: number): void => void (now.value += dt);

/**
 * Murky water that mirrors the sky. Wind moves it a little, tyres send rings over it, and it gets shallow towards its edge, where the wet ground shows.
 * The geometry needs `aDeep`, which is 0 at the edge and 1 in the middle.
 */
function puddleWater(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: '#33322c', roughness: 0.05, metalness: 0, envMapIntensity: 1.5, transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -10 });
  m.customProgramCacheKey = () => 'puddle';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uRings: rings, uNow: now, uTile: { value: noiseTile() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aDeep; varying float vDeep; varying vec2 vAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = aDeep; vAt = position.xz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', /* glsl */ `#include <common>
      varying float vDeep; varying vec2 vAt; uniform vec4 uRings[${RINGS}]; uniform float uNow; uniform sampler2D uTile;
      float deepAt(){ return vDeep + (texture2D(uTile, vAt * 0.11).r - 0.5) * 0.55 + (texture2D(uTile, vAt * 0.37).r - 0.5) * 0.25; }`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float deep = deepAt(), full = smoothstep(0.16, 0.3, deep);
        // The ground stays dark and wet round the water.
        diffuseColor.rgb = mix(vec3(0.035, 0.03, 0.025), mix(vec3(0.10, 0.085, 0.06), diffuseColor.rgb, smoothstep(0.25, 0.8, deep)), full);
        diffuseColor.a = mix(smoothstep(0.0, 0.16, deep) * 0.5, 0.9, full);
        float foam = 0.0;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.35, roughness, full);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        { vec2 t = vec2(uNow * 0.018, uNow * 0.013);
          vec2 tilt = (vec2(texture2D(uTile, vAt * 0.23 + t).r, texture2D(uTile, vAt * 0.23 + 0.5 - t).r) - 0.5) * 0.09;
          for (int i = 0; i < ${RINGS}; i++) { float age = uNow - uRings[i].z; if (age > 2.2) continue;
            vec2 d = vAt - uRings[i].xy; float l = length(d) + 1e-3, k = l - age * 2.6;
            float w = exp(-k * k * 2.2) * uRings[i].w * (1.0 - age / 2.2);
            tilt += d / l * sin(k * 9.0) * w * 0.55;
            foam += exp(-l * l * 0.7) * uRings[i].w * max(0.0, 1.0 - age * 1.1); }
          vec3 n = normalize(vec3(tilt.x, 1.0, tilt.y));
          normal = normalize(mix(normal, (viewMatrix * vec4(n, 0.0)).xyz, full)); }
        foam = clamp(foam, 0.0, 1.0) * full * smoothstep(0.42, 0.62, texture2D(uTile, vAt * 0.5 + uNow * 0.05).r + foam * 0.25);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.75, 0.74), foam * 0.6); roughnessFactor = mix(roughnessFactor, 0.8, foam);`);
  };
  return m;
}

/** So many strips of water lie side by side in a puddle. */
const ACROSS = 8;
/** One sheet of water for each puddle, flat on the ground. */
export function poolMeshes(track: Track, pools: Dip[][]): THREE.Mesh[] {
  const water = puddleWater();
  return pools.map((dips) => {
    const [at, deep, idx]: number[][] = [[], [], []];
    dips.forEach((d, i) => {
      for (let k = 0; k <= ACROSS; k++) {
        const s = (k / ACROSS) * 2 - 1;
        const [x, z] = [d.x + d.lx * s * d.half, d.z + d.lz * s * d.half];
        at.push(x, track.heightAt(x, z) + 0.07, z);
        deep.push(Math.min(1, (1 - s * s) * 1.5) * Math.min(1, d.full * 2.5));
        const q = i * (ACROSS + 1) + k;
        if (i < dips.length - 1 && k < ACROSS) idx.push(q, q + 1, q + ACROSS + 1, q + ACROSS + 1, q + 1, q + ACROSS + 2);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(at.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geo.setAttribute('aDeep', new THREE.Float32BufferAttribute(deep, 1));
    geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, water);
    mesh.receiveShadow = true;
    return mesh;
  });
}
