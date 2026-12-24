import * as THREE from 'three';
import { smoothstep } from '../sim/noise';
import type { Track } from '../sim/track';
import { noiseTile, shadeWith } from './rock';
import { buildPiste, type TileLook } from './snow';

/**
 * The plain look of a map that has its own kinds of `grounds`: each kind in its colour, simple lava and a dark red sky. It
 * is meant for driving a new map before it gets a look of its own.
 */
export const PLAIN_HAZE = '#5a2a22';

/** The colour of a mix of kinds of ground. */
function mixer(track: Track): (mix: ArrayLike<number>, at: number, out: THREE.Color) => THREE.Color {
  const kinds = track.grounds.map((g) => new THREE.Color(track.map.grounds![g].colour));
  return (mix, at, out) => {
    out.setRGB(0, 0, 0);
    let sum = 0;
    kinds.forEach((c, i) => {
      const w = mix[at + i];
      sum += w;
      out.r += c.r * w;
      out.g += c.g * w;
      out.b += c.b * w;
    });
    return sum ? out.multiplyScalar(1 / sum) : out;
  };
}

/** Dark land, with every road in the colours of what it is made of. */
export function plainGround(track: Track): TileLook {
  const colours = new Float32Array(track.heights.length * 3);
  const blend = mixer(track);
  const [land, road] = [new THREE.Color('#33282a'), new THREE.Color()];
  const n = track.grounds.length;
  for (let k = 0; k < track.heights.length; k++) {
    blend(track.mix, k * n, road);
    // The roads end in a clear edge, so that people can see them from far away.
    road.lerp(land, 1 - smoothstep(0.3, 0.7, track.masks[k * 4])).toArray(colours, k * 3);
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aLight; varying vec2 vL; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = aLight; vW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vL; varying vec3 vW; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.72 + 0.56 * (texture2D(uTile, vW.xz / 40.0).r * 0.6 + texture2D(uTile, vW.xz / 9.0).b * 0.4);');
    shadeWith(s);
  };
  return { mat, name: 'color', size: 3, data: colours };
}

/** The arches and the bridges, in stone. The road on a bridge has the colours of its ground. */
export function plainPiste(track: Track): THREE.Group {
  const blend = mixer(track);
  const out = new THREE.Color();
  return buildPiste(track, { side: '#3a2d2c', cap: '#c9b8a4', rail: '#55433f', road: '#6b5a54', under: '#2a2020', leg: '#3a2d2c' }, (p) => blend(p.mix!, 0, out));
}

/** The surface of the lava, which lies as high as the map says. */
export function lavaShape(track: Track): THREE.BufferGeometry | null {
  if (!track.map.lava) return null;
  const { halfX, halfZ } = track.world;
  const cell = halfX * halfZ > 300_000 ? 8 : 4;
  const [nx, nz] = [Math.ceil((halfX * 2) / cell), Math.ceil((halfZ * 2) / cell)];
  const at = (ix: number, iz: number): [number, number] => [ix * cell - halfX, iz * cell - halfZ];
  const high = new Float32Array((nx + 1) * (nz + 1));
  const over = new Uint8Array(high.length);
  for (let ix = 0; ix <= nx; ix++) {
    for (let iz = 0; iz <= nz; iz++) {
      const k = ix * (nz + 1) + iz;
      high[k] = track.lavaAt(...at(ix, iz));
      over[k] = high[k] > track.heightAt(...at(ix, iz)) - 1 ? 1 : 0;
    }
  }
  const pos: number[] = [];
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const k = ix * (nz + 1) + iz;
      const four = [k, k + 1, k + nz + 1, k + nz + 2];
      const top = Math.max(...four.map((q) => high[q]));
      if (top === -Infinity || !four.some((q) => over[q])) continue;
      const point = (dx: number, dz: number): [number, number, number] => {
        const [x, z] = at(ix + dx, iz + dz);
        const y = high[k + dx * (nz + 1) + dz];
        return [x, y === -Infinity ? top : y, z];
      };
      const [a, b, c, d] = [point(0, 0), point(0, 1), point(1, 0), point(1, 1)];
      pos.push(...a, ...b, ...c, ...c, ...b, ...d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

/** Simple lava that moves slowly. It gives its own light. */
export function buildLava(track: Track): { mesh: THREE.Mesh; tick: (t: number) => void } | null {
  const geo = lavaShape(track);
  if (!geo) return null;
  const time = { value: 0 };
  const mat = new THREE.MeshBasicMaterial();
  mat.onBeforeCompile = (s) => {
    s.uniforms.uT = time;
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uT; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz / 60.0 + (texture2D(uTile, vW.xz / 150.0 + uT * 0.004).r - 0.5) * 0.35;
        // Dark plates float on it, with bright cracks between them.
        float crack = texture2D(uTile, p + uT * 0.003).g;
        float heat = texture2D(uTile, p * 0.5 - uT * 0.005).r;
        vec3 hot = mix(vec3(0.95, 0.16, 0.01), vec3(1.0, 0.55, 0.06), heat);
        diffuseColor.rgb = mix(hot, vec3(0.30, 0.03, 0.01), smoothstep(0.06, 0.28, crack) * smoothstep(0.35, 0.65, heat) * 0.8);`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, tick: (t) => (time.value = t) };
}

/** A dark red sky that is brightest at the horizon. */
export function buildPlainSky(): THREE.Group {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(
    new THREE.SphereGeometry(1500, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec3 vD;
        void main(){ float h = max(normalize(vD).y, 0.0);
          gl_FragColor = vec4(mix(vec3(0.42, 0.10, 0.05), vec3(0.07, 0.03, 0.06), smoothstep(0.0, 0.55, h)), 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  ));
  return g;
}
