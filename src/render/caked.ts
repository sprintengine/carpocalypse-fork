import * as THREE from 'three';
import type { Track } from '../sim/track';
import type { Vehicle } from '../sim/vehicle';

/** What stays on the tyres. */
export type Sticky = 'mud' | 'sand' | 'snow';
const TINTS: Record<Sticky, THREE.Color> = { mud: new THREE.Color('#3a2011'), sand: new THREE.Color('#d9b06c'), snow: new THREE.Color('#eef4fa') };

/** Which of them this vehicle drives on. Ice keeps what there is. */
export function stickyUnder(track: Track, v: Vehicle): Sticky | 'ice' | null {
  if (!v.grounded) return null;
  if (v.mud > 0.4) return 'mud';
  const { x, y, z } = v.pos;
  const name = track.groundNamed(x, y, z);
  // Beside the road there is grass.
  if (name && track.map.wild && track.edgeAt(x, z) > 2.5) return null;
  if (name === 'sand' || name === 'soft') return 'sand';
  const on = track.surfaceAt(x, y, z);
  return on === 'dirt' ? null : on;
}

/** What the tyres and the body of one vehicle carry around. The materials read these numbers. */
export interface Caked { uCake: THREE.IUniform<THREE.Color>; uCaked: THREE.IUniform<number>; /** How much of it still shines wet. */ uSlimy: THREE.IUniform<number>; uFrost: THREE.IUniform<number>; /** How far the bumpers are from the middle, and how high the body begins, in metres. */ uBody: THREE.IUniform<THREE.Vector2> }
export const caked = (ends = 1.85, foot = -0.18): Caked => ({ uCake: { value: new THREE.Color('#3a2011') }, uCaked: { value: 0 }, uSlimy: { value: 0 }, uFrost: { value: 0 }, uBody: { value: new THREE.Vector2(ends, foot) } });

/** The tyres slowly take the colour of the ground, over some fifteen seconds at full speed, and lose it again as slowly on a clean road. Frost slowly grows along the bumpers and the lower edges in the snow, and melts more slowly still. */
export function cake(c: Caked, v: Vehicle, on: Sticky | 'ice' | null, dt: number): void {
  const pace = Math.min(1, Math.abs(v.speed) / 15 + v.sliding * 0.5);
  const wet = v.inWater || v.wheels.some((w) => w.spot?.water);
  const { uCake, uCaked, uSlimy, uFrost } = c;
  if (on && on !== 'ice') {
    const go = Math.min(1, dt * pace * 0.22);
    // Whatever was there before is covered, and does not fade first.
    if (uCaked.value < 0.05) uCake.value.copy(TINTS[on]);
    else uCake.value.lerp(TINTS[on], go);
    uCaked.value += (1 - uCaked.value) * go;
    uSlimy.value += ((on === 'mud' ? 1 : 0) - uSlimy.value) * go;
  } else if (on !== 'ice' || wet) uCaked.value = Math.max(0, uCaked.value - dt * pace * (wet ? 1.2 : 0.06));
  if (on === 'snow') uFrost.value = Math.min(1, uFrost.value + dt * pace * 0.17);
  else if (on !== 'ice') uFrost.value = Math.max(0, uFrost.value - dt * (wet ? 0.3 : 0.03));
}

/**
 * How much of anything sticks here: dust, mud, sand and frost alike only show along the lower edges and round the bumpers, and a little less at the
 * front. Everything above keeps its own colour.
 */
export const BRIM = /* glsl */ `
  float tip = smoothstep(uBody.x - 0.75, uBody.x - 0.1, abs(vO.z) + (g2 - 0.5) * 0.4) * (vO.z > 0.0 ? 0.7 : 1.0);
  float brim = (1.0 - smoothstep(0.0, 0.45 + 0.45 * tip, vO.y - uBody.y + (g1 - 0.5) * 0.5)) * (0.55 + 0.45 * tip);`;
/** For the shaders of body.ts, where `g1` to `g3` are blots, `brim` is how much sticks here, and `vOn` is which way the surface faces. */
export const CAKED_HEAD = 'uniform vec3 uCake; uniform float uCaked, uSlimy, uFrost; uniform vec2 uBody; float rimed, lump;';
export const CAKED = (wheel: boolean, paint: boolean): string => /* glsl */ `
  lump = 0.0; rimed = 0.0;
  ${wheel ? /* glsl */ `if (uCaked > 0.01) {
    // Rims stay a little cleaner than the rubber.
    lump = smoothstep(0.0, 0.22, uCaked * ${paint ? '1.0' : '1.35'} - 0.12 - g2 * 0.45 - g3 * 0.25);
    diffuseColor.rgb = mix(diffuseColor.rgb, uCake * (0.62 + 0.6 * g3) * (0.8 + 0.35 * g1), lump * 0.96); }` : ''}
  if (uFrost > 0.01) {
    ${wheel ? '' : /* glsl */ `float vein = abs(texture2D(uTile, gp * 1.9 + g1 * 0.5).r - 0.5) * 2.0, fine = abs(texture2D(uTile, gp * 5.3 + g2 * 0.4).r - 0.5) * 2.0;
    rimed = clamp(uFrost * brim * (0.45 + 0.4 * (1.0 - smoothstep(0.02, 0.22, vein)) + 0.3 * (1.0 - smoothstep(0.03, 0.3, fine))), 0.0, 0.8);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.76, 0.9) * (0.85 + 0.3 * g3), rimed * 0.75);`}
  }`;
export const CAKED_ROUGH = 'roughnessFactor = mix(roughnessFactor, 0.34, rimed); roughnessFactor = mix(roughnessFactor, mix(0.96, 0.42, uSlimy), lump);';
