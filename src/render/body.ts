import * as THREE from 'three';
import { FAR, FINISH } from './kit';
import { noiseTile } from './rock';
import { quality } from './surface';

/** How dirty something is, from 0 for clean to 1 for caked in mud. */
export type Dirt = { value: number };

/** What a hard life does to armour: bare steel and rust along the edges of every sheet, rusty patches, and rivets. */
const SCARS = /* glsl */ `
  float solid = step(-0.5, vShine) * (1.0 - step(1.5, vShine)), clean = step(0.85, vShine);
  vec2 ea = min(vEdge.xz, vEdge.yw);
  float edge = min(ea.x, ea.y);
  float rust = (1.0 - smoothstep(0.0, 0.07, edge - (g2 - 0.5) * 0.2)) * 0.8;
  rust = max(rust, smoothstep(0.64, 0.74, g1 * 0.62 + g2 * 0.42)) * solid * (1.0 - clean);
  bare = (1.0 - smoothstep(0.002, 0.012, edge - max(0.0, g3 - 0.5) * 0.09)) * solid * (1.0 - clean);
  // Soot and old dust take the shine off the colours.
  diffuseColor.rgb *= mix(1.0, 0.55 + g2 * 0.5, solid * (1.0 - clean));
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.075, 0.026, 0.012), vec3(0.26, 0.085, 0.025), g3), rust * 0.85);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.25, 0.235), bare);
  // Rivets sit in a row just inside the edges. Far away they are too small to draw.
  vec2 along = mod(vEdge.zx, 0.13) - 0.065;
  float dot1 = length(vec2(ea.x - 0.045, along.x)), dot2 = length(vec2(ea.y - 0.045, along.y));
  float rivet = min(dot1, dot2), px = fwidth(edge);
  float seen = solid * (1.0 - clean) * (1.0 - smoothstep(0.006, 0.014, px));
  diffuseColor.rgb *= 1.0 - 0.45 * seen * (1.0 - smoothstep(0.014, 0.022, rivet));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.185, 0.17), 0.8 * seen * (1.0 - smoothstep(0.009, 0.013, rivet)));`;

/** Paint, rubber and metal that pick up dust and mud, with a few chips and some shade underneath. */
function worn(base: THREE.MeshStandardMaterial, paint: boolean, dirt: Dirt, wheel: boolean): THREE.MeshStandardMaterial {
  const m = base.clone();
  // With motion blur the land streaks past, and this keeps vehicles sharp.
  if (quality.film) m.defines = { ...m.defines, MOVING: 1 };
  m.customProgramCacheKey = () => `worn${paint}${wheel}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.uniforms.uGrime = dirt;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vOn;\nattribute float aShine; varying float vShine; attribute vec4 aEdge; varying vec4 vEdge;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vO = position; vOn = normal; vShine = aShine; vEdge = aEdge * ${FAR.toFixed(2)};`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vOn; varying float vShine; varying vec4 vEdge; uniform sampler2D uTile; uniform float uGrime;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 gp = vec2(vO.z + vO.x * 0.83, vO.y - vO.x * 0.41);
        float g1 = texture2D(uTile, gp * 0.075).r, g2 = texture2D(uTile, gp * 0.31 + 0.37).r;
        // Only bright paint chips. Glass, rubber and bare metal are dark, so they are left alone.
        float bright = smoothstep(0.12, 0.3, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
        float g3 = texture2D(uTile, gp * 0.85 + 0.11).r;
        float chip = smoothstep(0.80, 0.83, g3 + (g1 - 0.5) * 0.35) * bright * (${paint ? 'step(-0.5, vShine) * (1.0 - step(0.5, vShine))' : '0.0'});
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35 + 0.05, chip);
        float bare = 0.0;
        ${paint ? SCARS : ''}
        // Dirt collects low down on a body, and everywhere on a wheel.
        float low = ${wheel ? '1.0' : '1.0 - smoothstep(-0.35, 0.85, vO.y) * 0.85'};
        float grit = smoothstep(0.42, 0.66, ${wheel ? '0.25 + uGrime * 0.45' : 'uGrime * low * 0.62'} + (g1 - 0.5) * 0.9 + (g2 - 0.5) * 0.35 + 0.08);
        grit = max(grit * 0.9, uGrime * low * 0.3);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.26, 0.115, 0.045), vec3(0.47, 0.235, 0.10), g2), grit);
        // Soft shade below the panels and arches.
        ${wheel ? '' : 'diffuseColor.rgb *= 0.58 + 0.42 * smoothstep(-0.9, 0.35, vOn.y + vO.y * 0.5);'}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, max(grit, chip * 0.6));');
    if (paint) {
      s.fragmentShader = s.fragmentShader
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float dull = 1.0 - step(-0.5, vShine);
          float metal = step(0.5, vShine) * (1.0 - step(1.5, vShine)), glass = step(1.5, vShine);
          roughnessFactor = mix(mix(roughnessFactor, mix(0.52, 0.26, step(0.85, vShine)), metal), 0.05, glass);
          roughnessFactor = mix(max(roughnessFactor, 0.5 * (1.0 - glass) * (1.0 - metal)), 0.4, bare);
          roughnessFactor = mix(roughnessFactor, 0.9, max(rust, dull * 0.7));`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n// Scorched armour is duller than clean metal, so that it does not turn black where there is little to mirror.\nmetalnessFactor = mix(metalnessFactor, mix(0.45, 0.9, step(0.85, vShine)), max(metal, bare) * (1.0 - grit) * (1.0 - rust));')
        // Dirt hides the lacquer, and bare metal never had any.
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            material.clearcoat *= (1.0 - metal) * (1.0 - dull) * (1.0 - grit) * (1.0 - chip) * (1.0 - max(bare, rust)) * 0.3;
          #endif`)
        // Metal and glass show little but their mirror image, so theirs is brighter. Paint must keep its own colour.
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          radiance *= mix(0.5, 1.5, max(metal, glass));`);
    }
  };
  return m;
}

/** Gives one vehicle its own materials, so that it can be cleaner or dirtier than the others. They all share the same shaders. */
export function soil(root: THREE.Object3D, dirt: Dirt, wheel: boolean): void {
  const paint = worn(FINISH.paint as THREE.MeshStandardMaterial, true, dirt, wheel);
  const matte = worn(FINISH.matte as THREE.MeshStandardMaterial, false, dirt, wheel);
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (o.material === FINISH.paint) o.material = paint;
    else if (o.material === FINISH.matte) o.material = matte;
  });
}
