import * as THREE from 'three';
import { FINISH } from './kit';
import { noiseTile } from './rock';

/** How dirty something is, from 0 for clean to 1 for caked in mud. */
export type Dirt = { value: number };

/** Paint, rubber and metal that pick up dust and mud, with a few chips and some shade underneath. */
function worn(base: THREE.MeshStandardMaterial, chips: number, dirt: Dirt, wheel: boolean): THREE.MeshStandardMaterial {
  const m = base.clone();
  m.customProgramCacheKey = () => `worn${chips}${wheel}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.uniforms.uGrime = dirt;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vOn;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvO = position; vOn = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vOn; uniform sampler2D uTile; uniform float uGrime;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 gp = vec2(vO.z + vO.x * 0.83, vO.y - vO.x * 0.41);
        float g1 = texture2D(uTile, gp * 0.075).r, g2 = texture2D(uTile, gp * 0.31 + 0.37).r;
        // Only bright paint chips. Glass, rubber and bare metal are dark, so they are left alone.
        float bright = smoothstep(0.12, 0.3, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
        float g3 = texture2D(uTile, gp * 0.85 + 0.11).r;
        float chip = smoothstep(0.80, 0.83, g3 + (g1 - 0.5) * 0.35) * bright * ${chips.toFixed(2)};
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35 + 0.05, chip);
        // Dirt collects low down on a body, and everywhere on a wheel.
        float low = ${wheel ? '1.0' : '1.0 - smoothstep(-0.35, 0.85, vO.y) * 0.85'};
        float grit = smoothstep(0.42, 0.66, ${wheel ? '0.25 + uGrime * 0.45' : 'uGrime * low * 0.62'} + (g1 - 0.5) * 0.9 + (g2 - 0.5) * 0.35 + 0.08);
        grit = max(grit * 0.9, uGrime * low * 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.26, 0.115, 0.045), vec3(0.47, 0.235, 0.10), g2), grit);
        // Soft shade below the panels and arches.
        ${wheel ? '' : 'diffuseColor.rgb *= 0.58 + 0.42 * smoothstep(-0.9, 0.35, vOn.y + vO.y * 0.5);'}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, max(grit, chip * 0.6));');
  };
  return m;
}

/** Gives one vehicle its own materials, so that it can be cleaner or dirtier than the others. They all share the same shaders. */
export function soil(root: THREE.Object3D, dirt: Dirt, wheel: boolean): void {
  const paint = worn(FINISH.paint as THREE.MeshStandardMaterial, 1, dirt, wheel);
  const matte = worn(FINISH.matte as THREE.MeshStandardMaterial, 0, dirt, wheel);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.material === FINISH.paint) o.material = paint;
    else if (o.material === FINISH.matte) o.material = matte;
  });
}
