import * as THREE from 'three';
import { MOUTHS } from '../sim/maps/runawayscene';
import { onRails, RAIL_Y } from '../sim/maps/runawayroute';
import { fairMaterial } from './carnivalkit';
import { onto } from './roadside';
import { noiseTile } from './rock';

/** The colours of what people have built here. */
export const TONE = { wood: '#8a5f3c', dark: '#5b3b25', pale: '#b98f62', iron: '#2e2b2d', rust: '#8d4326', steel: '#5d808e', stone: '#c98d63', stone2: '#a9694a', white: '#f4ead6', red: '#c62b1c', yellow: '#ffc21f', brass: '#e0a13a', black: '#1d1b1e' } as const;

/** The rails at a distance along them, for `onto` and `off`. */
export const railAt = (u: number): { x: number; y: number; z: number; tx: number; tz: number } => ({ ...onRails(u), y: RAIL_Y });
/** Puts things on the rails: X is to the left, Y starts at the top of the rails, and Z goes along them. */
export const onTrack = (u: number): THREE.Matrix4 => onto(railAt(u));

/**
 * Painted wood and iron in the sun, worn and dusty. A number on each corner says how much it shines by itself. Inside the two
 * tunnels of the railway it gets dark, so that the train comes out of the night and goes back into it.
 */
export function dusty({ both = false, rough = 0.78, metal = 0, dust = 0 } = {}): THREE.MeshStandardMaterial {
  const m = fairMaterial(both);
  Object.assign(m, { roughness: rough, metalness: metal });
  const base = m.onBeforeCompile;
  m.customProgramCacheKey = () => `dusty${dust}`;
  const [west, east] = [onRails(MOUTHS.west).x, onRails(MOUTHS.east).x];
  m.onBeforeCompile = (s, r) => {
    base.call(m, s, r);
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt, vTo; varying float vNight;').replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vAt = position; vTo = normal;
        vec4 stands = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          stands = instanceMatrix * stands;
        #elif defined(USE_SKINNING)
          stands = boneMatX * stands;
        #endif
        vNight = abs(stands.z) < 30.0 ? smoothstep(-2.0, 15.0, max(${west.toFixed(2)} - stands.x, stands.x - ${east.toFixed(2)})) : 0.0;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vAt, vTo; varying float vNight; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec3 way = abs(vTo); vec2 flat2 = way.y > 0.6 ? vAt.xz : way.x > way.z ? vAt.zy : vAt.xy;
        float worn = texture2D(uTile, flat2 * 0.055).r * 0.6 + texture2D(uTile, flat2 * vec2(0.31, 0.12)).r * 0.4, streak = texture2D(uTile, flat2 * vec2(0.42, 0.045) + 0.3).r;
        diffuseColor.rgb *= 0.62 + 0.76 * worn;
        ${dust ? /* glsl */ `// Rust runs down from the edges, and red dust lies on everything low and on everything flat.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.26, 0.085, 0.030), smoothstep(0.54, 0.70, streak * 0.7 + worn * 0.35) * ${dust.toFixed(2)});
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.60, 0.26, 0.11), (smoothstep(1.7, 0.4, vAt.y + (worn - 0.5) * 1.6) * 0.62 + step(0.7, vTo.y) * 0.30) * ${dust.toFixed(2)});` : ''}
        diffuseColor.rgb *= 1.0 - vNight;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (worn - 0.5) * 0.7, 0.05, 1.0);')
      .replace('#include <opaque_fragment>', 'outgoingLight *= 1.0 - vNight * step(vGlow, 0.5);\n#include <opaque_fragment>')
      .replace('#include <fog_fragment>', 'float lit = 1.0 - vNight * 0.9;\nvec3 bare = gl_FragColor.rgb;\n#include <fog_fragment>\ngl_FragColor.rgb = mix(bare, gl_FragColor.rgb, lit);');
  };
  return m;
}
