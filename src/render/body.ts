import * as THREE from 'three';
import { SICK } from '../sim/infected';
import { FAR, FINISH } from './kit';
import { noiseTile } from './rock';
import { quality } from './surface';
import { BRIM, CAKED, CAKED_HEAD, CAKED_ROUGH, caked, type Caked } from './caked';
import { bends, CREASES, DENTS, glows, HOLES, ROAD, shadows, WET, type Bend } from './real/bend';

/** How dirty something is, from 0 for clean to 1 for caked in mud. */
export type Dirt = { value: number };
/** Whether somebody is infected: 0 is healthy, 1 is bright green all over, and up to 2 is the flash when they catch it. */
export type Ill = { value: number };
/** Nobody ever changes this one. */
const WELL: Ill = { value: 0 };
const CLEAN = caked();
/** How much the bulbs of a dark map light up vehicles, and nothing else. All vehicles share it, and on most maps it is 0. */
export const bulbs = { value: 0 };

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

/** The colour of the infected, for a shader. */
export const GREEN = `vec3(${new THREE.Color(SICK).toArray().map((c) => c.toFixed(4)).join(', ')})`;
/**
 * The green eats its way over the armour in blots. It takes its light and shade from what is below, so every sheet, rivet
 * and scratch stays, and the stripes turn dark. Tyres, glass and clothes keep their own colour, and mud still sticks.
 */
const GREENED = /* glsl */ `
        float ill = smoothstep(0.0, 0.3, min(uSick, 1.0) * 1.3 - g1 * 0.6 - g2 * 0.4) * step(-0.5, vShine) * (1.0 - step(1.5, vShine));
        ill *= mix(1.0, 0.45, step(0.85, vShine)) * (1.0 - grit * 0.5);
        float tone = mix(0.05, clamp(dot(diffuseColor.rgb, vec3(1.5)), 0.08, 0.8), step(0.5, vShine));
        diffuseColor.rgb = mix(diffuseColor.rgb, ${GREEN} * tone, ill * 0.95);`;
/** The edges that turn away from the eye glow the most, so the shape is easy to see in the dark and in snow. */
const GLOW = /* glsl */ `#include <emissivemap_fragment>
          float rim = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
          totalEmissiveRadiance += ${GREEN} * ill * (tone * 0.35 + rim * 0.4 + max(uSick - 1.0, 0.0) * 1.5);`;

/**
 * Light from all around for vehicles alone, so that people can tell their colours apart at night. It is nearly white, because
 * paint has to keep its own colour. What is grey or white shows well enough,
 * and mud and rust are not worth a look, so they get less. The edges catch the pink bulbs on one side and the blue ones on the other.
 */
const lit = (paint: boolean): string => /* glsl */ `
          vec3 upward = inverseTransformDirection(normal, viewMatrix);
          float pale = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
          irradiance += uBulbs * (1.0 - 0.7 * smoothstep(0.06, 0.3, pale)) * (1.0 - 0.65 * ${paint ? 'max(grit, rust)' : 'grit'}) * mix(vec3(1.0, 0.82, 0.86), vec3(0.92, 0.95, 1.0), upward.y * 0.5 + 0.5);
          float brink = 1.0 - saturate(dot(normal, geometryViewDir));
          totalEmissiveRadiance += uBulbs * 0.05 * brink * brink * brink * mix(vec3(1.0, 0.12, 0.42), vec3(0.06, 0.72, 0.9), smoothstep(-0.5, 0.5, normal.x));
          #include <lights_fragment_end>`;

/** Paint, rubber and metal that pick up dust and mud, with a few chips and some shade underneath. */
function worn(base: THREE.MeshStandardMaterial, paint: boolean, dirt: Dirt, wheel: boolean, ill: Ill, bend?: Bend, cover = CLEAN): THREE.MeshStandardMaterial {
  const m = base.clone();
  // With motion blur the land streaks past, and this keeps vehicles sharp.
  if (quality.film) m.defines = { ...m.defines, MOVING: 1 };
  m.customProgramCacheKey = () => `worn${paint}${wheel}${!!bend}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.uniforms.uGrime = dirt;
    Object.assign(s.uniforms, cover);
    s.uniforms.uSick = ill;
    s.uniforms.uBulbs = bulbs;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vOn;\nattribute float aShine; varying float vShine; attribute vec4 aEdge; varying vec4 vEdge;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vO = position; vOn = normal; vShine = aShine; vEdge = aEdge * ${FAR.toFixed(2)};`);
    if (bend) {
      bends(s, bend, paint ? 'step(-0.5, aShine) * step(aShine, 1.5)' : '0.0');
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${paint ? CREASES : ''}`);
    }
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vO; varying vec3 vOn; varying float vShine; varying vec4 vEdge; uniform sampler2D uTile; uniform float uGrime, uSick, uBulbs; ' + CAKED_HEAD)
      .replace('#include <lights_fragment_end>', lit(paint))
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        ${bend ? HOLES : ''}
        vec2 gp = vec2(vO.z + vO.x * 0.83, vO.y - vO.x * 0.41);
        float g1 = texture2D(uTile, gp * 0.075).r, g2 = texture2D(uTile, gp * 0.31 + 0.37).r;
        // Only bright paint chips. Glass, rubber and bare metal are dark, so they are left alone.
        float bright = smoothstep(0.12, 0.3, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
        float g3 = texture2D(uTile, gp * 0.85 + 0.11).r;
        float chip = smoothstep(0.80, 0.83, g3 + (g1 - 0.5) * 0.35) * bright * (${paint ? 'step(-0.5, vShine) * (1.0 - step(0.5, vShine))' : '0.0'});
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.35 + 0.05, chip);
        float bare = 0.0;
        ${paint ? SCARS : ''}
        ${bend && paint ? DENTS : ''}
        // Dirt collects along the lower edges of a body, and everywhere on a wheel.
        ${wheel ? 'float brim = 1.0;' : BRIM}
        float low = ${wheel ? '1.0' : '1.0 - smoothstep(-0.35, 0.85, vO.y) * 0.85'};
        float grit = smoothstep(0.42, 0.66, ${wheel ? '0.25 + uGrime * 0.45' : 'uGrime * low * 0.62'} + (g1 - 0.5) * 0.9 + (g2 - 0.5) * 0.35 + 0.08);
        grit = max(grit * 0.9, uGrime * low * 0.3) * brim;
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.26, 0.115, 0.045), vec3(0.47, 0.235, 0.10), g2), grit);
        ${bend ? ROAD : ''}
        ${CAKED(wheel, paint)}
        // Soft shade below the panels and arches.
        ${wheel ? '' : 'diffuseColor.rgb *= 0.58 + 0.42 * smoothstep(-0.9, 0.35, vOn.y + vO.y * 0.5);'}
        ${paint ? GREENED : ''}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.95, max(grit, chip * 0.6));${bend ? `\n${WET}` : ''}\n${CAKED_ROUGH}`);
    if (paint) {
      s.fragmentShader = s.fragmentShader
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          float dull = 1.0 - step(-0.5, vShine);
          float metal = step(0.5, vShine) * (1.0 - step(1.5, vShine)), glass = step(1.5, vShine);
          roughnessFactor = mix(mix(roughnessFactor, mix(0.52, 0.26, step(0.85, vShine)), metal), 0.05, glass);
          roughnessFactor = mix(max(roughnessFactor, 0.5 * (1.0 - glass) * (1.0 - metal)), 0.4, bare);
          roughnessFactor = mix(roughnessFactor, 0.9, max(rust, dull * 0.7));
          roughnessFactor = mix(roughnessFactor, 0.6, ill);`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n// Scorched armour is duller than clean metal, so that it does not turn black where there is little to mirror.\nmetalnessFactor = mix(metalnessFactor, mix(0.45, 0.9, step(0.85, vShine)), max(metal, bare) * (1.0 - grit) * (1.0 - rust) * (1.0 - ill * 0.8) * (1.0 - max(rimed * 0.8, lump)));')
        .replace('#include <emissivemap_fragment>', GLOW)
        // Dirt hides the lacquer, and bare metal never had any.
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          #ifdef USE_CLEARCOAT
            material.clearcoat *= (1.0 - metal) * (1.0 - dull) * (1.0 - grit) * (1.0 - chip) * (1.0 - max(bare, rust)) * (1.0 - ill * 0.7) * (1.0 - max(rimed, lump)) * 0.3;
          #endif`)
        // Metal and glass show little but their mirror image, so theirs is brighter. Paint must keep its own colour.
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          radiance *= mix(0.5, 1.5, max(metal, glass) * (1.0 - lump)) * (1.0 - ill * 0.7);`);
    }
  };
  return m;
}

/** Gives one vehicle its own materials, so that it can be cleaner or dirtier than the others, or infected. They all share the same shaders. With `bend` its metal can be bent. */
export function soil(root: THREE.Object3D, dirt: Dirt, wheel: boolean, ill = WELL, bend?: Bend, cover?: Caked): void {
  const paint = worn(FINISH.paint as THREE.MeshStandardMaterial, true, dirt, wheel, ill, bend, cover);
  const matte = worn(FINISH.matte as THREE.MeshStandardMaterial, false, dirt, wheel, ill, bend, cover);
  const lamps = bend && glows(FINISH.glow as THREE.MeshBasicMaterial, bend);
  const dark = bend && [shadows(bend, true), shadows(bend, false)];
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    if (dark && o.castShadow) o.customDepthMaterial = dark[o.material === FINISH.paint ? 0 : 1];
    // Doors that hang open and parts on the road are outside of the shape that Three.js knows.
    if (bend) o.frustumCulled = false;
    if (lamps && o.material === FINISH.glow) o.material = lamps;
    if (o.material === FINISH.paint) o.material = paint;
    else if (o.material === FINISH.matte) o.material = matte;
  });
}
