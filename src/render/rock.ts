import { DOWN, TOP_Z } from '../sim/maps/snowpark';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CLIFF_SIDES, cliffLayers, layerPoint, type Layer, underCliff, type Cliff } from '../sim/cliffs';
import { noise, rng } from '../sim/noise';
import { rockPoints } from '../sim/props';
import type { Track, World } from '../sim/track';
import { LAYER, quality, surfaceGlsl, surfaces } from './surface';

export const SUN_DIR = new THREE.Vector3(-0.62, 0.52, 0.46).normalize();
/** Puts the sun this high for the next map, as the height over the length of its shadows. It always shines from the same side. Call it before anything of the map is built. */
export function raise(up = AFTERNOON): void {
  const flat = Math.hypot(SUN_DIR.x, SUN_DIR.z);
  SUN_DIR.set(SUN_DIR.x / flat, up, SUN_DIR.z / flat).normalize();
}
const AFTERNOON = 0.52 / Math.hypot(0.62, 0.46);
export const HAZE = new THREE.Color('#bccbd3');
const glsl = (v: THREE.Vector3): string => `vec3(${v.x.toFixed(4)}, ${v.y.toFixed(4)}, ${v.z.toFixed(4)})`;

// The haze turns golden towards the sun. This changes the fog of every material at once.
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying float vFogDepth; varying vec3 vFogDir;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvFogDepth = length(mvPosition.xyz); vFogDir = mvPosition.xyz * mat3(viewMatrix);\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\nuniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogDir; uniform float fogNear; uniform float fogFar;\n#endif';
THREE.ShaderChunk.fog_fragment = /* glsl */ `#ifdef USE_FOG
  // One broken pixel in a picture that shiny things mirror would spread over the whole picture.
  if (any(isnan(gl_FragColor.rgb))) gl_FragColor.rgb = vec3(0.0);
  // The glint of the sun on water is thousands of times as bright as white, which nobody can see.
  gl_FragColor.rgb = clamp(gl_FragColor.rgb, 0.0, 60.0);
  float fogFactor = smoothstep(fogNear, fogFar, vFogDepth) * 0.92;
  float fogSun = pow(max(dot(normalize(vFogDir), ${glsl(SUN_DIR)}), 0.0), 3.0);
  // A sky full of lava only gets brighter, and a dark sky full of rain only has a dull glow there. At night the moon makes the haze paler.
  vec3 fogWarm = fogColor.r > fogColor.b * 2.0 ? fogColor * 1.8 : fogColor.b > fogColor.g * 2.5 ? fogColor * 1.35 : fogColor.g < 0.26 ? vec3(0.43, 0.27, 0.165) : vec3(1.0, 0.84, 0.58);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(fogColor, fogWarm, fogSun * 0.85), min(1.0, fogFactor * (1.0 + fogSun * 0.7)));
#endif`;

let tile: THREE.DataTexture | null = null;

/** One small repeating picture that holds soft noise, stone cracks, fine noise and a random value for each stone. */
export function noiseTile(): THREE.DataTexture {
  if (tile) return tile;
  const N = 256;
  const r = rng(11);
  const lattice = (cells: number): ((x: number, y: number) => number) => {
    const v = Float32Array.from({ length: cells * cells }, () => r());
    return (x, y) => {
      const [fx, fy] = [(x / N) * cells, (y / N) * cells];
      const [ix, iy] = [Math.floor(fx), Math.floor(fy)];
      let [u, w] = [fx - ix, fy - iy];
      u = u * u * (3 - 2 * u);
      w = w * w * (3 - 2 * w);
      const at = (a: number, b: number): number => v[(a % cells) + (b % cells) * cells];
      return (at(ix, iy) * (1 - u) + at(ix + 1, iy) * u) * (1 - w) + (at(ix, iy + 1) * (1 - u) + at(ix + 1, iy + 1) * u) * w;
    };
  };
  const [a, b, c, fine] = [lattice(32), lattice(64), lattice(128), lattice(64)];
  const C = 16;
  const pts = Array.from({ length: C * C }, () => [0.15 + r() * 0.7, 0.15 + r() * 0.7, r()]);
  // Half floats, because the bumps come from small differences that bytes would turn into steps.
  const out = new Uint16Array(N * N * 4);
  const put = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const [px, py] = [(x / N) * C, (y / N) * C];
      let [f1, f2, id] = [9, 9, 0];
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const [cx, cy] = [Math.floor(px) + i, Math.floor(py) + j];
          const p = pts[((cx + C) % C) + ((cy + C) % C) * C];
          const d = Math.hypot(cx + p[0] - px, cy + p[1] - py);
          if (d < f1) [f2, f1, id] = [f1, d, p[2]];
          else if (d < f2) f2 = d;
        }
      }
      const k = (x + y * N) * 4;
      out[k] = put(a(x, y) * 0.55 + b(x, y) * 0.3 + c(x, y) * 0.15);
      out[k + 1] = put(Math.min(1, f2 - f1));
      out[k + 2] = put(fine(x, y));
      out[k + 3] = put(id);
    }
  }
  tile = new THREE.DataTexture(out, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
  tile.magFilter = THREE.LinearFilter;
  tile.minFilter = THREE.LinearMipmapLinearFilter;
  tile.generateMipmaps = true;
  tile.needsUpdate = true;
  return tile;
}

/**
 * Sandstone: rounded blocks in warm layers, with deep joints between them and pale, sunny tops.
 *
 * On the ground, rock only shows where it is steep, and working it out everywhere is most of what the ground costs. So a
 * ground can ask for it inside of an `if`. A picture cannot be read there in the usual way, because the graphics card
 * compares neighbouring pixels to see how small it gets. `some` makes the code take that from `stepX` and `stepY` instead,
 * which `measure` has to set before the `if`. The noise is read at the size that follows from it, which costs no more than
 * the usual way. The close-up textures look flat and blurred like that, and to read them well costs twice as much there.
 * `relief` gives near stone real depth. It needs to know where the camera is, so the place has to be the one in the world.
 */
export const rockGlsl = (some = false, relief = quality.relief > 0): string => /* glsl */ `
${surfaceGlsl(relief ? SUN_DIR : undefined)}
uniform sampler2D uTile;
vec3 stepX = vec3(0.0), stepY = vec3(0.0);
float steady = 1.0;
// How far a place moves from one pixel to the next, seen from above, from the side and in height only.
mat2 stepFlat(){ return mat2(stepX.xz, stepY.xz); }
mat2 stepWall(float side){ return mat2(mix(stepX.xy, stepX.zy, side), mix(stepY.xy, stepY.zy, side)); }
// Noise bends the layers of a rock, so they also change from side to side.
mat2 stepUp(float k){ return mat2(stepX.y, length(stepX.xz) * 0.35, stepY.y, length(stepY.xz) * 0.35) * k; }
mat2 wider(mat2 d, vec2 k){ return mat2(d[0] * k, d[1] * k); }
vec4 tile(vec2 p, mat2 d){ return ${some ? 'textureLod(uTile, p, 8.0 + 0.5 * log2(max(1e-9, max(dot(d[0], d[0]), dot(d[1], d[1])))))' : 'texture2D(uTile, p)'}; }
float fb(vec2 p){ return texture2D(uTile, p / 32.0).r; }
float vn(vec2 p){ return texture2D(uTile, p / 64.0).b; }
vec2 stones(vec2 p){ return texture2D(uTile, p / 16.0).ga; }
float fb(vec2 p, mat2 d){ return tile(p / 32.0, d / 32.0).r; }
float vn(vec2 p, mat2 d){ return tile(p / 64.0, d / 64.0).b; }
vec2 stones(vec2 p, mat2 d){ return tile(p / 16.0, d / 16.0).ga; }
// Most walls face one way or the other, so one side view is enough. The other is mixed in with a little noise.
float sideOf(vec3 w, vec3 n){ return step(0.5 + (tile(w.xz * 0.02, stepFlat() * 0.02).b - 0.5) * 0.16, abs(n.x) / (abs(n.x) + abs(n.z) + 0.001)); }
// Where one view of the stone ends and the next begins, two pixels side by side show places that are far apart. Between
// those the height of the stone would take a sudden step, as if a deep crack was there.
void measure(vec3 w, vec3 n){
  stepX = dFdx(w); stepY = dFdy(w);
  ${some && relief ? `{
    vec3 e = cameraPosition - w;
    float away = length(e), over = dot(e, n);
    // Seen along the ground there is no end to how far the view goes, and steep land has rock on it.
    if (over > 0.0) slant = vec3(e.xz / max(over, away * 0.16), (1.0 - smoothstep(${quality.relief < 1 ? '10.0, 34.0' : '22.0, 60.0'}, away)) * smoothstep(0.7, 0.85, n.y));
  }` : ''}
  steady = 1.0 - min(1.0, fwidth(sideOf(w, n)) + fwidth(step(abs(n.x), abs(n.z))) + fwidth(step(0.65, n.y)));
}
vec3 rockColour(vec3 w, vec3 n, out float hgt){
  float side = sideOf(w, n);
  vec2 wall = mix(w.xy, w.zy, side);
  mat2 dFlat = stepFlat(), dWall = stepWall(side);
  float up = smoothstep(0.45, 0.85, n.y);
  float warp = (fb(w.xz * 0.05, dFlat * 0.05) - 0.5) * 7.0;
  float y = w.y + warp;
  float bands = vn(vec2(y * 0.36, 3.7), stepUp(0.36));
  float thin = vn(vec2(y * 1.25, 19.1), stepUp(1.25));
  // Tall, uneven joints. They come and go, so that broad smooth faces are left between them.
  float bend = fb(wall * 0.22, dWall * 0.22) * 1.6;
  float lies = step(0.65, n.y);
  vec2 c = stones(mix(vec2(wall.x * 0.11, y * 0.075), w.xz * 0.12, lies) + vec2(bend, 0.0), lies > 0.5 ? dFlat * 0.12 : wider(dWall, vec2(0.11, 0.075)));
  float some = smoothstep(0.42, 0.62, fb(wall * vec2(0.13, 0.2) + 5.0, wider(dWall, vec2(0.13, 0.2))));
  float joint = (1.0 - smoothstep(0.01, 0.10, c.x)) * some;
  float seam = (1.0 - smoothstep(0.0, 0.1, abs(thin - 0.5))) * (1.0 - up) * smoothstep(0.35, 0.65, vn(w.xz * 0.21 + 3.0, dFlat * 0.21));
  float grain = fb(wall * 0.9, dWall * 0.9);
  vec3 col = mix(vec3(0.46,0.275,0.20), vec3(0.72,0.49,0.355), smoothstep(0.2, 0.8, bands * 0.65 + grain * 0.35));
  col = mix(col, vec3(0.62,0.41,0.31), (thin - 0.5) * 0.5 + 0.1);
  // Pale beds between the red ones, and the dark stains that water has left running down the walls.
  col = mix(col, vec3(0.84,0.68,0.52), smoothstep(0.60, 0.72, thin) * (1.0 - up) * 0.45);
  float run = fb(vec2(wall.x * 0.6, wall.y * 0.05 + 7.0), wider(dWall, vec2(0.6, 0.05)));
  col *= mix(vec3(1.0), vec3(0.56,0.50,0.50), smoothstep(0.50, 0.70, run) * (1.0 - up) * 0.75);
  col *= 0.93 + 0.14 * c.y;
  col = mix(col, vec3(0.72,0.57,0.45), up * (0.55 + 0.35 * grain));
  col *= mix(vec3(1.0), vec3(0.50,0.34,0.32), joint * 0.75);
  col *= mix(vec3(1.0), vec3(0.66,0.50,0.46), seam * 0.6);
  hgt = -joint * 0.2 + smoothstep(0.0, 0.4, c.x) * 0.15 - seam * 0.04 + bands * 0.3 + grain * 0.35;
  return col;
}
// Which texture the walls and the tops of a stone have. Sandstone has beds, which only show from the side.
float stoneWall = ${LAYER.rock}.0, stoneTop = ${LAYER.earth}.0;
// The rough face of the stone, up close. It darkens and lightens the colour, and bend tilts the light in the world.
vec3 rockFace(vec3 col, vec3 w, vec3 n, float far, out vec3 bend){
  float side = sideOf(w, n);
  float flat1 = step(0.72, n.y), layer = mix(stoneWall, stoneTop, flat1);
  vec3 hue;
  vec2 at = mix(mix(w.xy, w.zy, side), w.xz, flat1) * 0.21;
  ${relief ? /* glsl */ `
  vec4 d;
  {
    // The way out of the stone is one of the three directions, whichever it faces the most.
    vec3 e = cameraPosition - w, to = ${glsl(SUN_DIR)};
    vec3 view = mix(mix(e.xyz, e.zyx, side), e.xzy, flat1), light = mix(mix(to.xyz, to.zyx, side), to.xzy, flat1);
    float outward = sign(mix(mix(n.z, n.x, side), n.y, flat1)), away = length(e), over = view.z * outward, toSun = light.z * outward;
    vec3 ground = slant, sky = sunward;
    slant = vec3(view.xy / max(over, away * 0.2), step(0.0, over) * (1.0 - smoothstep(${quality.relief < 1 ? '10.0, 38.0' : '22.0, 70.0'}, away)));
    sunward = vec3(light.xy / max(toSun, 0.25), step(0.05, toSun));
    ${some ? 'mat2 k = (flat1 > 0.5 ? stepFlat() : stepWall(side)) * 0.21;' : ''}
    ${some ? `met = vec2(0.0);
    d = slant.z > 0.0 ? deep(layer, at, k[0], k[1]) : surface(layer, at, k);
    hue = hueOf(layer, at + met, k);` : 'd = surface(layer, at, true, hue);'}
    slant = ground; sunward = sky;
  }` : some ? `mat2 k = (flat1 > 0.5 ? stepFlat() : stepWall(side)) * 0.21;
  vec4 d = surface(layer, at, k);
  hue = hueOf(layer, at, k);` : 'vec4 d = surface(layer, at, true, hue);'}
  float near = 1.0 - smoothstep(90.0, 260.0, far);
  bend = mix(mix(vec3(d.y, d.z, 0.0), vec3(0.0, d.z, d.y), side), vec3(d.y, 0.0, d.z), flat1) * near;
  return col * (1.0 + d.w * mix(0.35, 0.85, near)) * hue;
}
// Tilts the light from a height in metres, measured between neighbouring pixels. It fades out far away.
vec3 dent(vec3 pos, vec3 n, float hgt, float amount){
  vec3 sx = dFdx(pos), sy = dFdy(pos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1);
  amount *= steady * (1.0 - smoothstep(60.0, 190.0, length(pos)));
  vec3 g = sign(det) * (dFdx(hgt) * r1 + dFdy(hgt) * r2) * amount;
  // A surface seen exactly from its edge has no slope to measure.
  return abs(det) > 1e-12 ? normalize(abs(det) * n - g) : n;
}
`;

/** Black volcanic rock in tall, broken columns. It needs the code for sandstone as well. */
export const BASALT_GLSL = /* glsl */ `
vec3 basalt(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  float side = sideOf(w, n);
  vec2 wall = mix(w.xy, w.zy, side);
  mat2 dWall = stepWall(side);
  float top = smoothstep(0.6, 0.85, n.y);
  float wave = fb(wall * vec2(0.2, 0.06), wider(dWall, vec2(0.2, 0.06))) * 2.2;
  vec2 tall = stones(vec2(wall.x * 0.34 + wave, wall.y * 0.085 + wave * 0.2), wider(dWall, vec2(0.38, 0.10))), flat1 = stones(w.xz * 0.30 + wave * 0.3, stepFlat() * 0.35);
  vec2 c = mix(tall, flat1, step(0.5, top));
  float joint = 1.0 - smoothstep(0.01, 0.13, c.x);
  float grain = fb(wall * 0.9, dWall * 0.9);
  vec3 col = mix(vec3(0.075,0.066,0.068), vec3(0.21,0.18,0.172), c.y * 0.55 + grain * 0.45);
  col *= 1.0 - joint * 0.62;
  stoneWall = stoneTop = ${LAYER.basalt}.0;
  hgt = -joint * 0.35 + c.y * 0.5 + smoothstep(0.0, 0.4, c.x) * 0.22 + grain * 0.3;
  return rockFace(col, w, n, far, bend);
}
`;

/** The same rock at the sea: it is wet, and the sky makes it a little blue. */
const WET_GLSL = /* glsl */ `${BASALT_GLSL}
vec3 wet(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  vec3 col = basalt(w, n, far, hgt, bend) * vec3(1.45, 1.62, 1.75) + vec3(0.03, 0.04, 0.045);
  // Weed grows where the waves reach.
  return mix(col, vec3(0.10, 0.135, 0.075), smoothstep(4.2, 2.6, w.y + (fb(w.xz * 0.5) - 0.5) * 2.0) * 0.6);
}
`;

/** The bark of old trees, with moss on top of it, and the stone blocks of a temple with moss in their joints. Both need the code for sandstone. */
const JUNGLE_GLSL = /* glsl */ `
vec3 bark(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  float side = step(abs(n.x), abs(n.z));
  float round1 = mix(w.z, w.x, side);
  // Long, uneven grooves run up the trunk, or along it when it lies on the ground.
  vec2 g = mix(vec2(w.z * 0.14, w.x * 1.1), vec2(round1 * 1.5 + fb(w.xy * 0.3) * 2.0, w.y * 0.16), step(0.0, 0.7 - abs(n.y)));
  float groove = texture2D(uTile, g * 0.16).r, fine = texture2D(uTile, g * 0.55).b;
  float patchy = fb(vec2(round1 + w.y * 0.3, w.y * 0.5) * 0.7);
  vec3 col = mix(vec3(0.20,0.165,0.13), vec3(0.54,0.475,0.39), smoothstep(0.3, 0.72, groove * 0.7 + fine * 0.3));
  float moss = smoothstep(0.48, 0.62, patchy * 0.9 + n.y * 0.1 + 0.08);
  col = mix(col, mix(vec3(0.10,0.15,0.06), vec3(0.27,0.35,0.14), fine), moss * (0.35 + 0.45 * groove));
  hgt = 0.0;
  stoneWall = stoneTop = ${LAYER.earth}.0;
  col = rockFace(col, w, n, far, bend);
  // The grooves are too narrow to measure their slope between neighbouring pixels, which would leave little squares. So look a bit further across.
  float stands = step(0.0, 0.7 - abs(n.y));
  float dip = groove - texture2D(uTile, g * 0.16 + mix(vec2(0.0, 0.004), vec2(0.004, 0.0), stands)).r;
  bend += mix(vec3(0.0, 0.0, 1.0), vec3(1.0, 0.0, 0.0), max(side, 1.0 - stands)) * dip * 4.0 * (1.0 - smoothstep(30.0, 90.0, far));
  return col;
}
vec3 ruin(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  float side = step(abs(n.x), abs(n.z)), top = step(0.7, abs(n.y));
  vec2 wall = mix(mix(w.zy, w.xy, side), w.xz, top);
  float row = floor(wall.y / 1.25);
  vec2 b = vec2(wall.x / 2.3 + fract(row * 0.37) , wall.y / 1.25);
  vec2 id = floor(b), f = fract(b);
  float edge = min(min(f.x, 1.0 - f.x) * 2.3, min(f.y, 1.0 - f.y) * 1.25);
  float worn = fb(wall * 0.9), tone = texture2D(uTile, id * 0.137 + 0.05).b;
  float joint = 1.0 - smoothstep(0.02, 0.10, edge + (worn - 0.5) * 0.08);
  vec3 col = mix(vec3(0.44,0.35,0.24), vec3(0.80,0.66,0.46), tone * 0.6 + worn * 0.4);
  float moss = smoothstep(0.52, 0.66, fb(wall * 0.33 + 9.0) * 0.8 + top * step(0.0, n.y) * 0.22 + joint * 0.14 + worn * 0.1);
  col = mix(col, mix(vec3(0.08,0.24,0.08), vec3(0.26,0.46,0.15), worn), moss * 0.85);
  col *= 1.0 - joint * 0.6;
  hgt = smoothstep(0.0, 0.22, edge) * 0.35 + worn * 0.15;
  return rockFace(col, w, n, far, bend);
}
`;

/** What stands in the desert: sandstone in layers, bleached bone, worn blocks with carvings, and grey old wood. The ground is 13 metres high around all of it. It needs the code for sandstone as well. */
export const DUNES_GLSL = /* glsl */ `
vec3 strata(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  float side = step(abs(n.x), abs(n.z)), top = smoothstep(0.55, 0.85, n.y);
  vec2 wall = mix(w.zy, w.xy, side);
  mat2 dWall = stepWall(1.0 - side);
  float y = w.y + (fb(w.xz * 0.05, stepFlat() * 0.05) - 0.5) * 6.0, grain = fb(wall * 0.9, dWall * 0.9);
  float thick = vn(vec2(y * 0.27, 3.7), stepUp(0.27)), thin = vn(vec2(y * 1.15, 19.1), stepUp(1.15)), run = fb(vec2(wall.x * 0.55, wall.y * 0.045 + 7.0), wider(dWall, vec2(0.55, 0.045)));
  float some = smoothstep(0.44, 0.60, fb(wall * vec2(0.12, 0.05) + 5.0, wider(dWall, vec2(0.12, 0.05))));
  float joint = (1.0 - smoothstep(0.01, 0.09, stones(vec2(wall.x * 0.13 + fb(wall * 0.2, dWall * 0.2) * 1.4, y * 0.045), wider(dWall, vec2(0.13, 0.045))).x)) * some * (1.0 - top);
  vec3 col = mix(vec3(0.60,0.44,0.32), vec3(0.80,0.65,0.49), smoothstep(0.2, 0.8, thick * 0.75 + grain * 0.25));
  col = mix(col, vec3(0.88,0.77,0.63), smoothstep(0.62, 0.72, thin) * 0.55);
  col = mix(col, vec3(0.49,0.31,0.23), smoothstep(0.36, 0.26, thin) * 0.6);
  col *= 0.74 + 0.52 * run;
  col = mix(col, vec3(0.82,0.67,0.50), top * 0.8);
  col *= mix(vec3(1.0), vec3(0.46,0.36,0.40), joint * 0.8);
  hgt = thick * 0.9 + smoothstep(0.3, 0.7, thin) * 0.45 + grain * 0.3 - joint * 0.5;
  return rockFace(col, w, n, far, bend);
}
vec3 bone(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  float side = step(abs(n.x), abs(n.z));
  vec2 wall = mix(mix(w.zy, w.xy, side), w.xz, step(0.75, abs(n.y)));
  float grain = fb(wall * 0.7), big = fb(w.xz * 0.14 + w.y * 0.09), run = fb(wall * vec2(1.3, 0.22) + 9.0);
  float crack = (1.0 - smoothstep(0.0, 0.045, stones(wall * 0.30 + grain * 0.9).x)) * smoothstep(0.48, 0.60, fb(wall * 0.22 + 3.0));
  vec3 col = mix(vec3(0.76,0.66,0.52), vec3(0.94,0.89,0.78), smoothstep(0.32, 0.62, grain * 0.5 + big * 0.5));
  col = mix(col, vec3(0.60,0.46,0.34), smoothstep(0.52, 0.72, run) * 0.4);
  col *= 1.0 - crack * 0.6;
  // Sand sticks to its foot.
  col = mix(col, vec3(0.80,0.65,0.49), (1.0 - smoothstep(13.1, 14.2 + grain * 2.6, w.y)) * 0.8);
  hgt = grain * 0.35 + run * 0.2 - crack * 0.07;
  stoneWall = ${LAYER.earth}.0;
  return mix(col, rockFace(col, w, n, far, bend), 0.55);
}
vec3 carved(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  // The blocks are laid along each wall, whichever way it stands.
  float top = step(0.7, abs(n.y));
  vec2 along = normalize(vec2(n.z, -n.x) + 1e-4), wall = mix(vec2(dot(w.xz, along), w.y - 13.0), w.xz, top);
  float worn = fb(wall * 0.9), row = floor(wall.y / 1.3);
  vec2 b = vec2(wall.x / 2.1 + fract(row * 0.37), wall.y / 1.3), id = floor(b), f = fract(b);
  float edge = min(min(f.x, 1.0 - f.x) * 2.1, min(f.y, 1.0 - f.y) * 1.3), joint = 1.0 - smoothstep(0.02, 0.09, edge + (worn - 0.5) * 0.08);
  float tone = texture2D(uTile, id * 0.137 + 0.05).b;
  vec3 col = mix(vec3(0.62,0.51,0.41), vec3(0.84,0.74,0.61), tone * 0.45 + worn * 0.55);
  // Every third row of blocks has a band of signs, each cut from a few strokes.
  vec2 c = vec2(wall.x / 0.62, (wall.y - row * 1.3 - 0.2) / 0.9), k = floor(c), q = fract(c) - 0.5;
  vec3 dice = vec3(texture2D(uTile, vec2(k.x, row) * 0.0731 + 0.021).b, texture2D(uTile, vec2(row, k.x) * 0.0917 + 0.33).b, texture2D(uTile, vec2(k.x + row, k.x) * 0.0531 + 0.71).b);
  float ring = abs(length(q * vec2(1.0, 1.3) - vec2(0.0, 0.12)) - 0.22), bar = max(abs(q.x + (dice.y - 0.5) * 0.4) - 0.05, abs(q.y) - 0.38), line = max(abs(q.y + 0.2) - 0.05, abs(q.x) - 0.34);
  float sign1 = min(dice.x > 0.5 ? ring - 0.05 : bar, dice.z > 0.45 ? line : bar);
  float band = step(0.5, 1.0 - abs(mod(row, 3.0) - 1.0)) * (1.0 - top), cut = (1.0 - smoothstep(0.0, 0.05, sign1)) * band * step(abs(c.y - 0.5), 0.5) * smoothstep(0.30, 0.44, worn);
  col *= (1.0 - joint * 0.55) * (1.0 - cut * 0.55);
  col = mix(col, vec3(0.80,0.65,0.49), (1.0 - smoothstep(0.0, 0.5 + worn * 1.6, w.y - 13.0)) * 0.8);
  hgt = smoothstep(0.0, 0.2, edge) * 0.3 + worn * 0.15 - cut * 0.12;
  return rockFace(col, w, n, far, bend);
}
vec3 plank(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  vec2 along = normalize(vec2(n.z, -n.x) + 1e-4), wall = mix(vec2(dot(w.xz, along), w.y), w.xz, step(0.7, abs(n.y)));
  float grain = fb(wall * vec2(0.45, 3.2)), fine = texture2D(uTile, wall * vec2(0.035, 0.42)).b, big = fb(wall * 0.2);
  vec3 col = mix(vec3(0.37,0.28,0.23), vec3(0.80,0.70,0.60), smoothstep(0.25, 0.75, grain * 0.5 + fine * 0.25 + big * 0.3));
  col *= 1.0 - smoothstep(0.62, 0.72, grain) * 0.35;
  col = mix(col, vec3(0.80,0.65,0.49), (1.0 - smoothstep(13.1, 13.9 + big * 2.4, w.y)) * 0.8);
  hgt = grain * 0.3 + fine * 0.1;
  bend = vec3(0.0);
  return col;
}
`;

/** The mesas along the railway: level bands of deep red, orange and cream, with dark stains running down over them. It needs the code for sandstone as well. */
export const MESA_GLSL = /* glsl */ `
vec3 mesa(vec3 w, vec3 n, float far, out float hgt, out vec3 bend){
  float side = step(abs(n.x), abs(n.z)), top = smoothstep(0.62, 0.86, n.y);
  vec2 wall = mix(w.zy, w.xy, side);
  mat2 dWall = stepWall(1.0 - side);
  float y = w.y + (fb(w.xz * 0.045, stepFlat() * 0.045) - 0.5) * 4.5, grain = fb(wall * 0.9, dWall * 0.9);
  float thick = vn(vec2(y * 0.42, 3.7), stepUp(0.42)), thin = vn(vec2(y * 1.6, 19.1), stepUp(1.6)), run = fb(vec2(wall.x * 0.62, wall.y * 0.05 + 7.0), wider(dWall, vec2(0.62, 0.05)));
  float some = smoothstep(0.42, 0.58, fb(wall * vec2(0.12, 0.05) + 5.0, wider(dWall, vec2(0.12, 0.05))));
  float joint = (1.0 - smoothstep(0.01, 0.10, stones(vec2(wall.x * 0.15 + fb(wall * 0.2, dWall * 0.2) * 1.4, y * 0.05), wider(dWall, vec2(0.15, 0.05))).x)) * some * (1.0 - top);
  vec3 col = mix(vec3(0.52,0.31,0.23), vec3(0.76,0.52,0.38), smoothstep(0.30, 0.62, thick * 0.8 + grain * 0.2));
  col = mix(col, vec3(0.86,0.71,0.56), smoothstep(0.60, 0.67, thick) * 0.6);
  col = mix(col, vec3(0.84,0.66,0.50), smoothstep(0.64, 0.72, thin) * 0.45);
  col = mix(col, vec3(0.40,0.23,0.18), smoothstep(0.34, 0.27, thin) * 0.55);
  col *= mix(vec3(1.0), vec3(0.62,0.50,0.52), smoothstep(0.52, 0.72, run) * (1.0 - top) * 0.8);
  col = mix(col, vec3(0.78,0.58,0.44) * (0.9 + 0.2 * grain), top * 0.85);
  col *= mix(vec3(1.0), vec3(0.42,0.30,0.34), joint * 0.8);
  hgt = thick * 0.8 + smoothstep(0.3, 0.7, thin) * 0.5 + grain * 0.3 - joint * 0.5;
  return rockFace(col, w, n, far, bend);
}
`;

/** Adds the baked shade: `vL.x` is how much sun arrives, and `vL.y` is how open the sky is. */
export function shadeWith(s: { fragmentShader: string; uniforms: Record<string, THREE.IUniform> }): void {
  s.uniforms.uTile = { value: noiseTile() };
  s.uniforms.uSurface = { value: surfaces().form };
  s.uniforms.uHue = { value: surfaces().hue };
  s.fragmentShader = s.fragmentShader
    .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vL.x; reflectedLight.directSpecular *= vL.x; reflectedLight.indirectDiffuse *= vL.y; reflectedLight.indirectSpecular *= vL.y;');
}

export type Stone = 'sand' | 'snow' | 'basalt' | 'bark' | 'ruin' | 'damp' | 'strata' | 'bone' | 'carved' | 'plank' | 'wet' | 'mesa';
const FACE: Partial<Record<Stone, string>> = { basalt: BASALT_GLSL, wet: WET_GLSL, bark: JUNGLE_GLSL, ruin: JUNGLE_GLSL, strata: DUNES_GLSL, bone: DUNES_GLSL, carved: DUNES_GLSL, plank: DUNES_GLSL, mesa: MESA_GLSL };
export function rockMaterial(size = 1, local = false, kind: Stone = 'sand'): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: kind === 'wet' ? 0.5 : 0.92 });
  m.customProgramCacheKey = () => `rock${size}${local}${kind}`;
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vN; varying vec2 vL;\n#if defined(USE_INSTANCING) || defined(LIT)\nattribute vec2 aLight;\n#endif')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vec4 wp = vec4(transformed, 1.0); vec3 wn = objectNormal; vL = vec2(1.0);
        #ifdef LIT
          vL = aLight;
        #endif
        #ifdef USE_INSTANCING
          mat3 turn = mat3(instanceMatrix);
          wp = instanceMatrix * wp; vL = aLight;
          wn = turn * (wn / vec3(dot(turn[0], turn[0]), dot(turn[1], turn[1]), dot(turn[2], turn[2])));
        #endif
        ${local ? '' : 'wp = modelMatrix * wp;'}
        vW = wp.xyz * ${size.toFixed(3)}; vN = wn;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec3 vN; varying vec2 vL;\n${rockGlsl(false, quality.relief > 0 && size === 1 && !local)}${FACE[kind] ?? ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat hgt; vec3 bend; vec3 wn = normalize(vN); vec3 stone = ${FACE[kind] ? `${kind}(vW, wn, length(vViewPosition), hgt, bend)` : 'rockFace(rockColour(vW, wn, hgt), vW, wn, length(vViewPosition), bend)'};${kind === 'snow' ? /* glsl */ `
        // Grey stone, with snow on top for as long as the ground is white.
        stone = mix(vec3(0.22,0.215,0.22), vec3(0.62,0.60,0.575), smoothstep(0.02, 0.72, dot(stone, vec3(0.4, 0.4, 0.2))));
        stone = mix(stone, vec3(0.80,0.86,0.94), smoothstep(0.45, 0.7, wn.y + (fb(vW.xz * 1.3) - 0.5) * 0.4) * (1.0 - smoothstep(${(TOP_Z + 0.67 / DOWN).toFixed(1)}, ${(TOP_Z + 0.83 / DOWN).toFixed(1)}, vW.z)));` : kind === 'damp' ? /* glsl */ `
        // Brown stone that never dries, with moss on top.
        float tone = fb(vW.xz * 1.3 + vW.y);
        stone = mix(stone * vec3(0.50,0.56,0.62), mix(vec3(0.09,0.14,0.06), vec3(0.25,0.32,0.14), tone), smoothstep(0.55, 0.85, wn.y + (tone - 0.5) * 0.9));` : ''}
        diffuseColor.rgb *= pow(max(stone, 0.0), vec3(1.45));`)
      .replace('#include <normal_fragment_maps>', 'normal = dent(-vViewPosition, normal, hgt, 0.9);\nnormal = normalize(normal + (viewMatrix * vec4(bend, 0.0)).xyz * 0.9);');
    // Black rock only stands around lava, which lights its sides.
    if (kind === 'basalt') s.fragmentShader = s.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.30, 0.06) * (1.3 - 1.1 * wn.y);');
    shadeWith(s);
  };
  return m;
}

/**
 * How far rain and frost have worn a place on the side of a stack back into it, as a share of its width. Narrow cracks run up the
 * stone, and soft beds lie a little deeper than hard ones. It only ever goes inwards, so nobody drives into stone that sticks out of its collider.
 */
function worn(l: Layer, a: number, t: number): number {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  const crack = 1 - Math.abs(noise(c * 5.5 + l.seed * 3, s * 5.5 + t * 0.7));
  const y = l.y0 + (l.y1 - l.y0) * t;
  return crack ** 5 * 0.10 + (0.5 + 0.5 * noise(y * 9 + l.seed, c * 0.8 + s * 0.6)) * 0.035;
}

/** The drawn shape of a stack. It uses the same layers as the colliders, with more points. `fine` gives it even more of them. */
export function cliffGeometry(variant: number, light: boolean, fine = false): THREE.BufferGeometry {
  const cols = light ? 14 : CLIFF_SIDES * (fine ? 3 : 1.5);
  // Each row is a place up the side of the layer, how far out it is, and how dark the crevice is there.
  const rows: [t: number, out: number, shade: number][] = light
    ? [[0, 0.5, 0.35], [0, 1, 0.5], [0.2, 1, 0.95], [0.8, 1, 1], [1, 1, 1], [1, 0.5, 0.8]]
    : [[0, 0.5, 0.35], [0, 1, 0.45], [0.09, 1, 0.75], [0.27, 1, 0.97], [0.5, 1, 1], [0.75, 1, 1], [0.95, 1, 1.04], [1, 0.96, 1.04], [1, 0.5, 0.8]];
  const parts = cliffLayers(variant).map((l) => {
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    rows.forEach(([t, out, shade], j) => {
      for (let i = 0; i < cols; i++) {
        const a = (i / cols) * Math.PI * 2;
        const [x, y, z] = layerPoint(l, a, t);
        const back = light ? 0 : worn(l, a, t);
        pos.push(l.ox + (x - l.ox) * (out - back), y, l.oz + (z - l.oz) * (out - back));
        // Little light gets into the cracks.
        const dark = shade * (1 - Math.min(0.45, Math.max(0, back - 0.03) * 7));
        col.push(dark, dark, dark);
        if (j === rows.length - 1) continue;
        const [p, q] = [j * cols + i, j * cols + ((i + 1) % cols)];
        idx.push(p, p + cols, q, q, p + cols, q + cols);
      }
    });
    // Close the top.
    pos.push(l.ox, l.y1, l.oz);
    col.push(0.7, 0.7, 0.7);
    const mid = rows.length * cols;
    for (let i = 0; i < cols; i++) idx.push(mid - cols + i, mid, mid - cols + ((i + 1) % cols));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  });
  return mergeGeometries(parts);
}

/**
 * A far-off table mountain, one unit wide to each side and one high: a slope of fallen stone, walls with deep folds in them that
 * step back where the stone is soft, and a flat top.
 */
export function mesaGeometry(seed: number, cols: number): THREE.BufferGeometry {
  const rows: [y: number, out: number, folds: number, shade: number][] = [
    [-0.05, 2.1, 0.10, 0.92], [0.12, 1.62, 0.16, 0.95], [0.27, 1.24, 0.20, 0.95], [0.34, 1.07, 0.24, 0.82], [0.52, 1.02, 0.26, 0.98], [0.60, 0.99, 0.26, 0.86], [0.63, 0.93, 0.24, 0.95], [0.82, 0.90, 0.24, 1], [0.95, 0.87, 0.22, 1.02], [1, 0.82, 0.20, 1.05], [1.015, 0.4, 0.05, 1],
  ];
  const [pos, col, idx]: [number[], number[], number[]] = [[], [], []];
  rows.forEach(([y, out, folds, shade], j) => {
    for (let i = 0; i < cols; i++) {
      const a = (i / cols) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const wide = noise(c * 1.3 + seed * 7, s * 1.3 + seed) * 0.28;
      const fold = Math.abs(noise(c * 4.5 + seed * 3, s * 4.5 + y * 0.35)) * 2 + Math.abs(noise(c * 11 + seed, s * 11 + y * 0.6)) * 0.8;
      const q = out * (1 + wide - folds * (1 - Math.min(1, fold)));
      pos.push(c * q, y + (j === rows.length - 2 ? noise(c * 2 + seed, s * 2) * 0.03 : 0), s * q);
      const dark = shade * (0.8 + 0.2 * Math.min(1, fold * 1.4));
      col.push(dark, dark, dark);
      if (j === rows.length - 1) continue;
      const [p, n] = [j * cols + i, j * cols + ((i + 1) % cols)];
      idx.push(p, p + cols, n, n, p + cols, n + cols);
    }
  });
  pos.push(0, 1.015, 0);
  col.push(1, 1, 1);
  const last = (rows.length - 1) * cols;
  for (let i = 0; i < cols; i++) idx.push(last + i, rows.length * cols, last + ((i + 1) % cols));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A boulder. It is the collider's shape with its corners worn smooth. */
export function boulderGeometry(variant: number, light: boolean): THREE.BufferGeometry {
  const pts = rockPoints(variant);
  const ball = new THREE.SphereGeometry(1, light ? 12 : 20, light ? 8 : 14);
  const p = ball.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    // A weighted mean of the nearby collider points gives a worn version of the same boulder.
    let [sum, far] = [0, 0];
    for (let k = 0; k < pts.length; k += 3) {
      const l = Math.hypot(pts[k], pts[k + 1], pts[k + 2]);
      const w = Math.max(0, (pts[k] * x + pts[k + 1] * y + pts[k + 2] * z) / l) ** 14;
      sum += w;
      far += w * l;
    }
    const f = (far / sum) * (1 + noise(x * 2.3 + variant * 5, z * 2.3 + y * 1.7) * 0.04) * 0.98;
    p.setXYZ(i, x * f, y * f, z * f);
    const shade = 0.62 + 0.4 * Math.min(1, Math.max(0, y * 1.1 + 0.55));
    col.set([shade, shade, shade], i * 3);
  }
  ball.deleteAttribute('uv');
  ball.setAttribute('color', new THREE.BufferAttribute(col, 3));
  ball.computeVertexNormals();
  // The first and last points of every ring are the same place, so they share a normal.
  const cols = (light ? 12 : 20) + 1;
  const n = ball.attributes.normal;
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  for (let i = 0; i < n.count; i += cols) {
    v.fromBufferAttribute(n, i).add(w.fromBufferAttribute(n, i + cols - 1)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
    n.setXYZ(i + cols - 1, v.x, v.y, v.z);
  }
  return ball;
}

/** The eight ways in which to look for something that hides the sky, and how far to go. */
const AROUND = Array.from({ length: 8 }, (_, i) => [Math.cos(i * 0.785), Math.sin(i * 0.785)]);
const STEPS = [3, 7, 15, 30];
/** Works out once, while loading, where the walls block the sun and the sky. The live shadows cover only the nearby ground. */
export class Shade {
  private readonly top: Float32Array;
  private readonly world: World;

  /** `roof` says for each corner of the ground how much of the sun and of the sky gets past the trees and buildings above it. */
  constructor(track: Track, cliffs: Cliff[], private readonly roof?: { sun: Float32Array; sky: Float32Array }) {
    this.world = track.world;
    this.top = track.heights.slice();
    for (const c of cliffs) {
      const R = Math.ceil((Math.max(c.sx, c.sz) * 1.5) / this.world.cell);
      const ci = Math.round((c.x + this.world.halfX) / this.world.cell);
      const cj = Math.round((c.z + this.world.halfZ) / this.world.cell);
      for (let i = Math.max(0, ci - R); i <= Math.min(this.world.nx, ci + R); i++) {
        for (let j = Math.max(0, cj - R); j <= Math.min(this.world.nz, cj + R); j++) {
          if (!underCliff(c, i * this.world.cell - this.world.halfX, j * this.world.cell - this.world.halfZ, -0.5)) continue;
          const k = i * (this.world.nz + 1) + j;
          this.top[k] = Math.max(this.top[k], c.y + c.sy * 0.95);
        }
      }
    }
  }

  private at(x: number, z: number): number {
    const i = Math.round((x + this.world.halfX) / this.world.cell);
    const j = Math.round((z + this.world.halfZ) / this.world.cell);
    return i < 0 || j < 0 || i > this.world.nx || j > this.world.nz ? -99 : this.top[i * (this.world.nz + 1) + j];
  }

  private corner(x: number, z: number): number {
    const { halfX, halfZ, cell, nx, nz } = this.world;
    return Math.min(nx, Math.max(0, Math.round((x + halfX) / cell))) * (nz + 1) + Math.min(nz, Math.max(0, Math.round((z + halfZ) / cell)));
  }

  /** How much sun reaches a point, from 0 to 1. `skip` is how far to go before looking for walls. */
  sun(x: number, y: number, z: number, skip = 3): number {
    const flat = Math.hypot(SUN_DIR.x, SUN_DIR.z);
    const [dx, dz, up] = [SUN_DIR.x / flat, SUN_DIR.z / flat, SUN_DIR.y / flat];
    let open = this.roof?.sun[this.corner(x, z)] ?? 1;
    for (let d = skip; d < 110 && open > 0; d += 1.8 + d * 0.03) {
      const clear = y + d * up - this.at(x + dx * d, z + dz * d);
      open = Math.min(open, 0.5 + clear / (0.8 + d * 0.09));
    }
    return Math.max(0, open);
  }

  sky(x: number, y: number, z: number): number {
    let sum = 0;
    for (const [dx, dz] of AROUND) {
      let rise = 0;
      for (const d of STEPS) rise = Math.max(rise, (this.at(x + dx * d, z + dz * d) - y) / d);
      sum += rise / Math.sqrt(1 + rise * rise);
    }
    return (1 - (sum / 8) * 0.85) * (this.roof?.sky[this.corner(x, z)] ?? 1);
  }
}

/** Gives every copy in a batch its own shade, while the shape itself stays shared. */
export function withLight(geo: THREE.BufferGeometry, light: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(geo.attributes)) g.setAttribute(k, a);
  g.setIndex(geo.index);
  g.setAttribute('aLight', new THREE.InstancedBufferAttribute(new Float32Array(light), 2));
  return g;
}
