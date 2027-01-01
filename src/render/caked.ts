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
export interface Caked { uCake: THREE.IUniform<THREE.Color>; uCaked: THREE.IUniform<number>; /** How much of it still shines wet. */ uSlimy: THREE.IUniform<number>; uFrost: THREE.IUniform<number> }
export const caked = (): Caked => ({ uCake: { value: new THREE.Color('#3a2011') }, uCaked: { value: 0 }, uSlimy: { value: 0 }, uFrost: { value: 0 } });

/** The tyres take the colour of the ground within a few turns, and lose it again on a clean road. Snow slowly covers the whole vehicle, and melts more slowly still. */
export function cake(c: Caked, v: Vehicle, on: Sticky | 'ice' | null, dt: number): void {
  const pace = Math.min(1, Math.abs(v.speed) / 15 + v.sliding * 0.5);
  const wet = v.inWater || v.wheels.some((w) => w.spot?.water);
  const { uCake, uCaked, uSlimy, uFrost } = c;
  if (on && on !== 'ice') {
    const go = Math.min(1, dt * pace * 2.2);
    // Whatever was there before is covered, and does not fade first.
    if (uCaked.value < 0.05) uCake.value.copy(TINTS[on]);
    else uCake.value.lerp(TINTS[on], go);
    uCaked.value += (1 - uCaked.value) * go;
    uSlimy.value += ((on === 'mud' ? 1 : 0) - uSlimy.value) * go;
  } else if (on !== 'ice' || wet) uCaked.value = Math.max(0, uCaked.value - dt * pace * (wet ? 1.2 : 0.16));
  if (on === 'snow') uFrost.value = Math.min(1, uFrost.value + dt * pace * 0.17);
  else if (on !== 'ice') uFrost.value = Math.max(0, uFrost.value - dt * (wet ? 0.3 : 0.03));
}

/** For the shaders of body.ts, where `g1` to `g3` are blots, `low` is 1 at the bottom, and `vOn` is which way the surface faces. */
export const CAKED_HEAD = 'uniform vec3 uCake; uniform float uCaked, uSlimy, uFrost; float sleet, rimed, lump;';
export const CAKED = (wheel: boolean, paint: boolean): string => /* glsl */ `
  lump = 0.0; sleet = 0.0; rimed = 0.0;
  ${wheel ? /* glsl */ `if (uCaked > 0.01) {
    // Rims stay a little cleaner than the rubber.
    lump = smoothstep(0.0, 0.22, uCaked * ${paint ? '1.0' : '1.35'} - 0.12 - g2 * 0.45 - g3 * 0.25);
    diffuseColor.rgb = mix(diffuseColor.rgb, uCake * (0.62 + 0.6 * g3) * (0.8 + 0.35 * g1), lump * 0.96); }` : ''}
  if (uFrost > 0.01) {
    ${wheel ? '' : /* glsl */ `// Snow packs where it is thrown up and where it can lie, and frost grows over all the rest like feathers.
    float lies = smoothstep(0.45, 0.9, vOn.y), back = smoothstep(0.3, -1.6, vO.z);
    sleet = smoothstep(0.44, 0.56, uFrost * (0.22 + 0.34 * low + 0.3 * lies + 0.16 * back) + (g1 - 0.5) * 0.55 + (g2 - 0.5) * 0.3) * smoothstep(0.0, 0.25, uFrost);
    float vein = abs(texture2D(uTile, gp * 1.9 + g1 * 0.5).r - 0.5) * 2.0, fine = abs(texture2D(uTile, gp * 5.3 + g2 * 0.4).r - 0.5) * 2.0;
    rimed = clamp(uFrost * (0.38 + 0.5 * (1.0 - smoothstep(0.02, 0.22, vein)) + 0.34 * (1.0 - smoothstep(0.03, 0.3, fine))) - 0.06, 0.0, 0.85);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.76, 0.9) * (0.85 + 0.3 * g3), rimed * 0.72);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.91, 0.97) * (0.84 + 0.24 * g2), sleet * 0.97);`}
  }`;
export const CAKED_ROUGH = 'roughnessFactor = mix(mix(roughnessFactor, 0.34, rimed), 0.93, sleet); roughnessFactor = mix(roughnessFactor, mix(0.96, 0.42, uSlimy), lump);';
