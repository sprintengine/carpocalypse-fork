import * as THREE from 'three';

/** How the bodywork of a vehicle bends, tears and gets dirty, for the shaders of body.ts. */
export interface Bend {
  /** Where every point of the web of metal is, with five numbers wide for each, and how bent, muddy, dusty, wet and bloody. */
  uBones: THREE.IUniform<THREE.Texture | null>;
  /** How far the middle of the vehicle is above the road. */
  uHigh: THREE.IUniform<number>;
  /** 1 is a windscreen with cracks. */
  uCrack: THREE.IUniform<number>;
  uDust: THREE.IUniform<THREE.Color>;
  [name: string]: THREE.IUniform;
}

const HEAD = /* glsl */ `
  varying vec3 vRest, vBent; varying vec4 vState; varying float vBlood, vPiece; flat varying float vOwn;`;
const BONES = /* glsl */ `${HEAD}
  attribute vec4 aI, aW; uniform highp sampler2D uBones; uniform float uHigh; mat3 bR; vec3 bT;
  void bones(){ float all = 0.0; bR = mat3(0.0); bT = vec3(0.0); vState = vec4(0.0); vBlood = 0.0;
    // A corner only follows points of the lump that it is on, so that nothing is drawn out between two lumps that have come apart.
    vOwn = vPiece = texelFetch(uBones, ivec2(int(aI[0] + 0.5) * 5 + 4, 0), 0).y;
    for (int k = 0; k < 4; k++) { int i = int(aI[k] + 0.5) * 5; float w = aW[k]; if (w < 0.004) continue; vec4 e = texelFetch(uBones, ivec2(i + 4, 0), 0); if (e.y != vOwn) continue; all += w;
      vec4 a = texelFetch(uBones, ivec2(i, 0), 0), b = texelFetch(uBones, ivec2(i + 1, 0), 0), c = texelFetch(uBones, ivec2(i + 2, 0), 0), d = texelFetch(uBones, ivec2(i + 3, 0), 0);
      bR[0] += a.xyz * w; bR[1] += b.xyz * w; bR[2] += c.xyz * w; bT += d.xyz * w; vState += vec4(a.w, b.w, c.w, d.w) * w; vBlood += e.x * w; }
    all = max(all, 1e-5); bR /= all; bT /= all; vState /= all; vBlood /= all; }
  /** Both sides of a sheet, and sheets that meet, get the same creases, so that no gaps open between them. */
  vec3 crumple(vec3 p, float sheet){ float d = min(vState.x, 0.5) * sheet; vec3 q = p * 5.0;
    return p + d * 0.085 * vec3(sin(q.y * 1.7 + q.z * 1.1), sin(q.x * 1.3 - q.z * 1.6 + 1.0), sin(q.x * 1.1 + q.y * 1.9 + 2.0)); }`;
const PLACE = (sheet: string): string => /* glsl */ `#include <begin_vertex>
  vRest = position; vec3 onRoad = position + vec3(0.0, uHigh, 0.0); vBent = bR * onRoad + bT; transformed = bR * crumple(onRoad, ${sheet}) + bT - vec3(0.0, uHigh, 0.0);`;
/** Sheet that is pulled to well over its length has torn, so there is a hole. Between two lumps that have come apart there is nothing at all. */
const TORN = /* glsl */ `if (abs(vPiece - vOwn) > 0.01) discard; if (vState.x > 0.01) { vec3 a = dFdx(vRest), b = dFdy(vRest), A = dFdx(vBent), B = dFdy(vBent); float aa = dot(a, a), bb = dot(b, b), ab = dot(a, b), D = aa * bb - ab * ab;
  if (D > 1e-4 * aa * bb) { float AA = dot(A, A), BB = dot(B, B), AB = dot(A, B), t = 0.5 * (bb * AA - 2.0 * ab * AB + aa * BB) / D; if (t + sqrt(max(0.0, t * t - (AA * BB - AB * AB) / D)) > 3.4) discard; } }`;

/** Changes the shaders of a material so that it bends. `sheet` says which corners crumple. */
export function bends(s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, THREE.IUniform> }, bend: Bend, sheet: string): void {
  Object.assign(s.uniforms, bend);
  s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${BONES}`)
    .replace('#include <begin_vertex>', PLACE(sheet));
  // Some materials leave the light out, and their normals with it.
  s.vertexShader = s.vertexShader.replace('void main() {', 'void main() { bones();').replace('#include <beginnormal_vertex>', 'vec3 objectNormal = normalize(bR * normal);');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${HEAD} uniform vec3 uDust; uniform float uCrack;
    float folds(vec3 p){ vec3 q = p * 6.0; q += 0.7 * sin(q.yzx * 1.7 + 1.3); return abs(sin(q.x * 1.3 + q.z * 0.9 + q.y)) * 0.016 + abs(sin(q.z * 1.6 - q.x * 0.8 + q.y * 1.9)) * 0.010; }
    float hs(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
    float cell(vec2 p){ vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0; for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) { vec2 q = vec2(x, y), o = q + vec2(hs(i + q), hs(i + q + 7.3)) - f; float d = dot(o, o); if (d < a) { b = a; a = d; } else if (d < b) b = d; } return sqrt(b) - sqrt(a); }`);
}
/** Before anything else about the colour. */
export const HOLES = TORN;
/** Where metal is bent the paint is gone, and cracked glass is white. `g1` to `g3` are blots, and `solid` is 1 on metal. */
export const DENTS = /* glsl */ `
  float dent = clamp(vState.x * 2.4, 0.0, 1.0);
  float raw = solid * dent * smoothstep(0.62 - dent * 0.2, 0.72 - dent * 0.2, g2 * 0.6 + g3 * 0.5);
  diffuseColor.rgb = mix(diffuseColor.rgb * (1.0 - 0.25 * dent * solid), vec3(0.27, 0.25, 0.235), raw);
  bare = max(bare, raw);
  if (uCrack > 0.5 && vShine > 1.5) { vec2 q = abs(vOn.x) > 0.7 ? vRest.zy : vRest.xy; float px = fwidth(q.x) + fwidth(q.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.70, 0.68), 0.8 * (1.0 - smoothstep(0.03, 0.06 + px * 8.0, min(cell(q * 7.0), cell(q * 17.0 + 4.0) * 1.5)))); }`;
/** What the road leaves behind: dust, then mud, water, and blood on top of it all. `low` is 1 at the bottom of the vehicle, and `brim` is how much sticks here. */
export const ROAD = /* glsl */ `
  float film = clamp(vState.z * (0.12 + 0.75 * low) * (0.5 + g1), 0.0, 0.8), cake = smoothstep(0.42, 0.62, vState.y * (0.25 + low) + (g1 - 0.5) * 0.6 + (g2 - 0.5) * 0.3) * step(0.02, vState.y), wet = vState.w;
  film *= brim; cake *= brim;
  diffuseColor.rgb = mix(diffuseColor.rgb, uDust * (0.6 + 0.4 * g2), film * 0.7);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.155, 0.070, 0.024) * (0.7 + 0.6 * g2), cake * 0.95);
  diffuseColor.rgb *= 1.0 - 0.35 * wet;
  float red = clamp(vBlood, 0.0, 1.0), splash = red > 0.01 ? smoothstep(0.50, 0.58, red * 0.95 + (g1 - 0.5) * 0.7 + (g2 - 0.5) * 0.45) : 0.0;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.008, 0.005) * (0.55 + 0.6 * g2), splash * 0.96);
  grit = max(grit, max(film, cake));`;
export const WET = 'roughnessFactor = mix(roughnessFactor, 0.14, max(wet * 0.75, splash));';
/** Bent sheet has creases that catch the light. */
export const CREASES = /* glsl */ `if (vState.x > 0.004) { float h0 = clamp(vState.x * 2.4, 0.0, 1.0) * folds(vRest); vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition), r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1), px = max(length(dx), length(dy)); vec2 h = clamp(vec2(dFdx(h0), dFdy(h0)), -0.5 * px, 0.5 * px); normal = normalize(abs(det) * normal - sign(det) * (h.x * r1 + h.y * r2)); }`;

/** Lamps, which go out where they are hit. */
export function glows(base: THREE.MeshBasicMaterial, bend: Bend): THREE.MeshBasicMaterial {
  const m = base.clone();
  m.customProgramCacheKey = () => 'softglow';
  m.onBeforeCompile = (s) => {
    bends(s, bend, '0.0');
    s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${TORN}\ndiffuseColor.rgb *= 1.0 - 0.97 * smoothstep(0.05, 0.14, vState.x);`);
  };
  return m;
}
/** Draws the same bent shape into the shadows. */
export function shadows(bend: Bend, paint: boolean): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial();
  m.customProgramCacheKey = () => `softdepth${paint}`;
  m.onBeforeCompile = (s) => {
    bends(s, bend, paint ? 'step(-0.5, aShine) * step(aShine, 1.5)' : '0.0');
    if (paint) s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aShine;');
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', TORN);
  };
  return m;
}
