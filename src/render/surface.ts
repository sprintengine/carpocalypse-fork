import * as THREE from 'three';
import { rng } from '../sim/noise';

/** The close-up textures. Each is one layer of a single picture, so a new map can add its own without costing a texture slot. */
export const LAYER = { gravel: 0, rock: 1, grass: 2, sand: 3 } as const;
const COUNT = Object.keys(LAYER).length;

/** Soft noise that repeats after `cells` squares. */
function lattice(N: number, cells: number, r: () => number): Float32Array {
  const v = Float32Array.from({ length: cells * cells }, () => r());
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const fy = (y / N) * cells;
    const iy = Math.floor(fy);
    let w = fy - iy;
    w = w * w * (3 - 2 * w);
    const [a, b] = [iy * cells, ((iy + 1) % cells) * cells];
    for (let x = 0; x < N; x++) {
      const fx = (x / N) * cells;
      const ix = Math.floor(fx);
      let u = fx - ix;
      u = u * u * (3 - 2 * u);
      const jx = (ix + 1) % cells;
      out[y * N + x] = (v[a + ix] * (1 - u) + v[a + jx] * u) * (1 - w) + (v[b + ix] * (1 - u) + v[b + jx] * u) * w;
    }
  }
  return out;
}

/** Several sizes of noise on top of each other, from 0 to 1. */
function cloud(N: number, from: number, octaves: number, r: () => number): Float32Array {
  const out = new Float32Array(N * N);
  let [amp, sum] = [1, 0];
  for (let o = 0, cells = from; o < octaves && cells <= N / 2; o++, cells *= 2, amp *= 0.55) {
    const l = lattice(N, cells, r);
    for (let i = 0; i < out.length; i++) out[i] += l[i] * amp;
    sum += amp;
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

interface Layer { height: Float32Array; tone: Float32Array; steep: number }

/** Presses round stones into a surface. Bigger ones go in first, and nothing is lowered. */
function stones(N: number, l: Layer, count: number, small: number, big: number, r: () => number): void {
  for (let i = 0; i < count; i++) {
    const size = big + (small - big) * Math.sqrt(i / count);
    const R = (size * N) / 2;
    const [cx, cy, turn, long, tone] = [r() * N, r() * N, r() * Math.PI, 0.65 + r() * 0.35, 0.28 + r() * 0.62];
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const base = l.height[(Math.floor(cy) % N) * N + (Math.floor(cx) % N)] - 0.05;
    for (let y = Math.floor(cy - R); y <= cy + R; y++) {
      for (let x = Math.floor(cx - R); x <= cx + R; x++) {
        const [dx, dy] = [x - cx, y - cy];
        const d = Math.hypot((dx * c + dy * s) / R, (dy * c - dx * s) / (R * long));
        if (d >= 1) continue;
        const k = ((y + N) % N) * N + ((x + N) % N);
        const h = base + Math.sqrt(1 - d * d) * (0.1 + size * 4);
        if (h > l.height[k]) {
          l.height[k] = h;
          l.tone[k] = tone;
        }
      }
    }
  }
}

function gravel(N: number): Layer {
  const r = rng(101);
  const [soft, grit] = [cloud(N, 4, 4, r), cloud(N, 48, 3, r)];
  const l = { height: soft.map((v, i) => v * 0.32 + grit[i] * 0.2), tone: soft.map((v, i) => 0.24 + v * 0.3 + grit[i] * 0.3), steep: 5 };
  stones(N, l, 420, 0.012, 0.05, r);
  return l;
}

function rock(N: number): Layer {
  const r = rng(102);
  const [a, b, c] = [cloud(N, 5, 5, r), cloud(N, 3, 5, r), cloud(N, 24, 4, r)];
  // Where soft noise crosses its middle it leaves long thin lines, which make good cracks.
  const crack = a.map((v, i) => Math.max(0, 1 - Math.abs(v - 0.5) * 34) * (b[i] > 0.47 ? 1 : 0.15));
  // Chipped faces: the noise is cut into a few flat steps with rough edges.
  const step = b.map((v) => {
    const t = v * 7;
    const f = t - Math.floor(t);
    return (Math.floor(t) + Math.min(1, f * 3.5)) / 7;
  });
  return {
    height: step.map((v, i) => v * 0.75 + c[i] * 0.22 - crack[i] * 0.16),
    tone: step.map((v, i) => 0.16 + v * 0.4 + c[i] * 0.38 - crack[i] * 0.34),
    steep: 6,
  };
}

function grass(N: number): Layer {
  const r = rng(103);
  const soft = cloud(N, 4, 3, r);
  const l = { height: soft.map((v) => v * 0.25), tone: soft.map((v) => 0.1 + v * 0.18), steep: 3.4 };
  // Thousands of bent blades, and the later ones lie on top.
  const blades = Math.round((N * N) / 34);
  for (let i = 0; i < blades; i++) {
    let [x, y, a] = [r() * N, r() * N, r() * 6.283];
    const [long, bend, tone, top] = [N * (0.03 + r() * 0.045), (r() - 0.5) * 0.12, 0.3 + r() * 0.6, 0.3 + (i / blades) * 0.45 + r() * 0.15];
    for (let s = 0; s < long; s++) {
      const t = s / long;
      const wide = 1.5 * (1 - t);
      for (let w = -1; w <= 1; w++) {
        if (Math.abs(w) > wide) continue;
        const k = ((Math.round(y + Math.cos(a) * w) + N) % N) * N + ((Math.round(x - Math.sin(a) * w) + N) % N);
        const h = top * (0.55 + 0.45 * t);
        if (h < l.height[k]) continue;
        l.height[k] = h;
        l.tone[k] = tone * (0.5 + 0.5 * t) + 0.12;
      }
      x += Math.cos(a);
      y += Math.sin(a);
      a += bend;
    }
  }
  return l;
}

function sand(N: number): Layer {
  const r = rng(104);
  const [warp, grit] = [cloud(N, 3, 4, r), cloud(N, 64, 3, r)];
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const k = y * N + x;
      // Ripples that the wind leaves. They fade out in places.
      const t = (y / N) * 11 + warp[k] * 3.4;
      const f = t - Math.floor(t);
      const ripple = f < 0.7 ? f / 0.7 : (1 - f) / 0.3;
      height[k] = ripple * ripple * (3 - 2 * ripple) * 0.17 * Math.min(1, Math.max(0, warp[(k + N * 91) % (N * N)] * 4 - 1.4)) + warp[k] * 0.3 + grit[k] * 0.12;
    }
  }
  const l = { height, tone: grit.map((v, i) => 0.22 + v * 0.36 + height[i] * 0.5), steep: 4 };
  stones(N, l, 70, 0.01, 0.026, r);
  return l;
}

let made: THREE.DataArrayTexture | null = null;

/** Phones get smaller pictures. Set this before the first material is drawn. */
export const quality = { size: 512, sharp: 8, fine: true, film: false, relief: 0, fire: 0, leaves: 1 };
/** Leaves a hint in the alpha of the ground about how wet it is, which the passes in film.ts read. */
export const wetness = (s: { fragmentShader: string }, wet: string): void => {
  if (quality.film) s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\ngl_FragColor.a = 1.0 - clamp(${wet}, 0.0, 1.0);`);
};

/** Every layer holds its height, which way it slopes, and how light or dark it is. */
export function surfaces(): THREE.DataArrayTexture {
  if (made) return made;
  const N = quality.size;
  const data = new Uint8Array(N * N * 4 * COUNT);
  [gravel, rock, grass, sand].forEach((make, layer) => {
    const { height, tone, steep } = make(N);
    // The slopes are measured over the same distance whatever the size of the picture.
    const f = (steep * N) / 512;
    let mean = 0;
    for (const t of tone) mean += t / tone.length;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const k = y * N + x;
        const dx = (height[y * N + ((x + N - 1) % N)] - height[y * N + ((x + 1) % N)]) * f;
        const dy = (height[((y + N - 1) % N) * N + x] - height[((y + 1) % N) * N + x]) * f;
        const l = Math.hypot(dx, dy, 1);
        const o = (layer * N * N + k) * 4;
        data[o] = Math.min(1, Math.max(0, height[k])) * 255;
        data[o + 1] = ((dx / l) * 0.5 + 0.5) * 255;
        data[o + 2] = ((dy / l) * 0.5 + 0.5) * 255;
        // The average is the same for all of them, so that a texture never makes the land lighter or darker as a whole.
        data[o + 3] = Math.min(1, Math.max(0, tone[k] - mean + 0.5)) * 255;
      }
    }
  });
  const t = new THREE.DataArrayTexture(data, N, N, COUNT);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = quality.sharp;
  t.needsUpdate = true;
  return (made = t);
}

/**
 * Follows the view down into the ground until it meets a stone, so that near ones hide what lies behind them. From there it
 * goes on towards the sun, to see whether another stone is in the way. `slant` is how far the view moves to the side for each
 * step down, and how much of all this there is, which is less far away. `measure` sets it for a ground, and `rockFace` for a wall.
 * With half of the relief it takes fewer steps, and looks at each of them only once instead of up to 16 times.
 */
const deepGlsl = (sun: THREE.Vector3, full = quality.relief >= 1): string => /* glsl */ `
#define LOOK(at) ${full ? 'textureGrad(uSurface, vec3(at, layer), dx, dy).x' : 'textureLod(uSurface, vec3(at, layer), lod).x'}
const float DEPTH = 0.045;
#define SUN_STEPS ${full ? 8 : 5}
vec3 slant = vec3(0.0);
// The same towards the sun, and whether it shines on this side at all.
vec3 sunward = vec3(${(sun.x / sun.y).toFixed(3)}, ${(sun.z / sun.y).toFixed(3)}, 1.0);
vec4 deep(float layer, vec2 p, vec2 dx, vec2 dy){
  float deepest = DEPTH * slant.z, steps = mix(${full ? '10.0, 28.0' : '7.0, 16.0'}, min(1.0, length(slant.xy) * 0.3)) * (0.4 + 0.6 * slant.z);
  ${full ? '' : `float lod = max(0.0, log2(${quality.size}.0) + 0.25 * log2(max(dot(dx, dx) * dot(dy, dy), 1e-20)));`}
  float each = 1.0 / steps, down = 0.0, was = 0.0, high = 1.0, before = 1.0;
  vec2 way = slant.xy * deepest;
  for (int i = 0; i < ${full ? 30 : 17}; i++) {
    before = high;
    high = LOOK(p - way * down) - (1.0 - down);
    if (high >= 0.0 || down >= 1.0) break;
    was = down;
    down = min(1.0, down + each);
  }
  // The view met the ground between the last two steps.
  if (high >= 0.0 && down > 0.0) down = mix(was, down, clamp(-before / max(high - before, 1e-4), 0.0, 1.0));
  vec2 at = p - way * down;
  float shade = 0.0, top = 1.0 - down;
  for (int i = 1; i <= SUN_STEPS; i++) {
    float up = float(i) / float(SUN_STEPS) * 0.5;
    shade = max(shade, (LOOK(at + sunward.xy * deepest * up) - top - up - 0.03) * (1.0 - up * 1.6));
  }
  vec4 all = surfaceOf(textureGrad(uSurface, vec3(at, layer), dx, dy), ${quality.fine ? 'textureGrad(uSurface, vec3(TURNED * at + 0.37, layer), TURNED * dx, TURNED * dy)' : 'vec4(0.0)'});
  // Right in front of the eye, the picture alone would look blurred, so a smaller copy adds the grit.
  float close = slant.z * slant.z;
  vec4 grit = textureGrad(uSurface, vec3(at * 4.7 + 0.21, layer), dx * 4.7, dy * 4.7) * 2.0 - 1.0;
  all.yz += grit.yz * 0.55 * close;
  all.w = clamp(all.w + grit.w * 0.4 * close - min(shade * 5.0, 0.5) * slant.z * sunward.z, -0.62, 0.8);
  return all;
}
`;

/**
 * `surface` reads a layer at a place in metres. It gives the height, the slope along both directions, and the tone, which
 * is 0 on average. A second, bigger and turned copy hides the repeats, and phones do without it. Inside of an `if` it has
 * to be told how far the place moves from one pixel to the next, to the side and up, because it cannot measure that there.
 */
/**
 * With `sun`, near things get the depth of `deep`. That is by far the most work of all, so a ground with several layers says
 * with `seen` which of them can show at this place. The others stay flat below what covers them.
 */
export const surfaceGlsl = (sun?: THREE.Vector3): string => /* glsl */ `
uniform sampler2DArray uSurface;
const mat2 TURNED = mat2(0.274, 0.167, -0.167, 0.274);
vec4 surfaceOf(vec4 a, vec4 b){
  a.yzw = a.yzw * 2.0 - 1.0;
  ${quality.fine ? /* glsl */ `
  b.yzw = b.yzw * 2.0 - 1.0;
  b.yz = b.yz * mat2(0.854, 0.520, -0.520, 0.854);
  a = vec4(a.x * 0.6 + b.x * 0.4, a.yz * 0.9 + b.yz * 0.4, a.w * 0.8 + b.w * 0.42);` : ''}
  // Never more than about half as dark, because a colour below zero spoils every picture that it gets into.
  a.w = clamp(a.w, -0.6, 0.8);
  return a;
}
${sun ? deepGlsl(sun) : ''}
vec4 surface(float layer, vec2 p, bool seen){
  // Most of the land is too far away for any depth, and this is much the cheapest way to read a picture.
  vec4 even = surfaceOf(texture(uSurface, vec3(p, layer)), ${quality.fine ? 'texture(uSurface, vec3(TURNED * p + 0.37, layer))' : 'vec4(0.0)'});
  ${sun ? `vec2 dx = dFdx(p), dy = dFdy(p);
  if (seen && slant.z > 0.0) return deep(layer, p, dx, dy);` : ''}
  return even;
}
vec4 surface(float layer, vec2 p){ return surface(layer, p, true); }
vec4 surface(float layer, vec2 p, mat2 d){
  return surfaceOf(textureGrad(uSurface, vec3(p, layer), d[0], d[1]), ${quality.fine ? 'textureGrad(uSurface, vec3(TURNED * p + 0.37, layer), TURNED * d[0], TURNED * d[1])' : 'vec4(0.0)'});
}
`;
