import * as THREE from 'three';
import { bulbs, GREEN, type Ill } from '../body';
import { quality } from '../surface';
import { pictureOf } from './load';

/** How the realistic vehicles and people look: their paint, their dents, and the mud, dust, water and blood on them. */
const colour = (hex: string): string => `vec3(${new THREE.Color(hex).toArray().map((c) => c.toFixed(4)).join(',')})`;
/** Colour, roughness and metal of every material, by the numbers that the models have for them. 0 is painted sheet, 1 is iron, 3 is rubber, 5 and 6 are lamps, 14 has hazard stripes and 15 has the colour of the racer. */
const TABLE: [hue: string, rough: number, metal: number][] = [
  ['#3b4148', 0.34, 0.25], ['#6b5a4c', 0.62, 0.75], ['#c9ccd0', 0.16, 1], ['#1b1b1c', 0.84, 0], ['#161617', 0.66, 0.1], ['#fff6e0', 0.08, 0], ['#a80f0a', 0.12, 0], ['#223', 0.05, 0], ['#6f7175', 0.38, 0.95], ['#85888c', 0.48, 0.85], ['#2a1d16', 0.55, 0], ['#b01c14', 0.34, 0.35], ['#cfc3a4', 0.6, 0], ['#d9a514', 0.48, 0], ['#e0661a', 0.5, 0.1], ['#e0661a', 0.42, 0.1], ['#7a4a2e', 0.8, 0.4],
];

const HEAD = /* glsl */ `
  attribute vec2 aSurf; attribute float aMat; varying vec3 vR, vRN; varying vec2 vSurf; varying vec4 vState; varying float vBlood; flat varying float vMat;
  uniform vec4 uState; uniform float uBlood;`;
const FRAG = /* glsl */ `
  varying vec3 vR, vRN; varying vec2 vSurf; varying vec4 vState; varying float vBlood; flat varying float vMat;
  uniform sampler2D uGrime; uniform vec3 uPaint, uStripe, uWarn, uMud, uDust; uniform float uBrake, uLamps, uLined, uTall, uSick, uBulbs;
  const vec3 COL[${TABLE.length}] = vec3[${TABLE.length}](${TABLE.map(([hue]) => colour(hue)).join(',')});
  const vec2 RM[${TABLE.length}] = vec2[${TABLE.length}](${TABLE.map(([, rough, metal]) => `vec2(${rough.toFixed(3)},${metal.toFixed(3)})`).join(',')});
  float folds(vec3 p){ vec3 q = p * 6.0; q += 0.7 * sin(q.yzx * 1.7 + 1.3); float a = abs(sin(q.x * 1.3 + q.z * 0.9 + q.y)) , b = sin(q.z * 1.6 - q.x * 0.8 + q.y * 1.9); return a * 0.016 + b * 0.010 + sin(q.x * 3.1 + q.y * 2.7 - q.z * 2.3) * 0.0035; }
  float gRough, gMetal, gCoat, gBump, gIll, gPale; vec3 gGlow;
  vec3 tri(vec3 p, vec3 n, float s){ vec3 a = abs(n); vec2 q = a.x > a.y && a.x > a.z ? p.zy : a.y > a.z ? p.xz : p.xy; return texture2D(uGrime, q * s).rgb; }`;
const COLOUR = /* glsl */ `
  { int m = int(vMat + 0.5); vec3 c = COL[m]; gRough = RM[m].x; gMetal = RM[m].y; gCoat = 0.0; gGlow = vec3(0.0); gBump = 0.0;
    vec3 rn = normalize(vRN); float dmg = clamp(vState.x * 2.4, 0.0, 1.0), mud = vState.y, dust = vState.z, wet = vState.w;
    vec3 g1 = tri(vR, rn, 0.42), g2 = tri(vR + 3.7, rn, 1.35), g3 = tri(vR + 1.3, rn, 4.1);
    float edge = vSurf.y, sheet = step(vMat, 0.5) + step(13.5, vMat), iron = step(0.5, vMat) * step(vMat, 1.5);
    if (vMat < 0.5 || vMat > 15.5) {
      gRough = 0.34; gMetal = 0.0; c = uPaint * (0.94 + 0.16 * g1.r); float ax = abs(vR.x), up = smoothstep(0.45, 0.6, rn.y) + step(2.17, abs(vR.z)) * step(0.9, vR.y);
      gCoat = 1.0; }
    if (vMat > 14.5 && vMat < 15.5) { c = uStripe * (0.88 + 0.22 * g1.r); gCoat = 0.7; }
    if (vMat > 13.5 && vMat < 14.5) { float k = fract((vR.z + vR.y * 1.0) * 3.6); c = mix(uWarn, vec3(0.018), smoothstep(0.49, 0.51, k) * (1.0 - smoothstep(0.985, 1.0, k))); }
    // Years of use: chips along the edges, rust where the paint is gone, and fine scratches.
    float chip = sheet * (1.0 - smoothstep(0.015, 0.035, edge * 0.5 + (g2.r - 0.42) * 0.24 + (g3.r - 0.5) * 0.10)); chip = max(chip, sheet * smoothstep(0.86, 0.92, g2.r * 0.75 + g3.r * 0.35));
    float rust = max(sheet * smoothstep(0.66, 0.78, g1.r * 0.72 + g2.r * 0.36) * (0.35 + 0.65 * smoothstep(0.95, 0.45, vR.y * uTall)), iron * smoothstep(0.38, 0.66, g1.r * 0.6 + g2.r * 0.5));
    float scr = sheet * smoothstep(0.35, 0.8, g1.g * (0.18 + dmg * 1.4)); float raw = clamp(max(chip, max(scr, sheet * smoothstep(0.62 - dmg * 0.42, 0.72 - dmg * 0.38, g2.r * 0.8 + g3.g * 0.4) * dmg)), 0.0, 1.0);
    vec3 rusty = mix(vec3(0.085, 0.030, 0.012), vec3(0.27, 0.095, 0.030), g3.r);
    c = mix(c, vec3(0.30, 0.29, 0.28), raw); gRough = mix(gRough, 0.42, raw); gMetal = mix(gMetal, 0.9, raw); gCoat *= 1.0 - raw;
    c = mix(c, rusty, rust * 0.88); gRough = mix(gRough, 0.88, rust); gMetal = mix(gMetal, 0.12, rust); gCoat *= 1.0 - rust;
    c *= 0.86 + 0.28 * g2.r; gRough = clamp(gRough + (g2.r - 0.5) * 0.16, 0.04, 1.0); gBump = sheet * dmg * folds(vR) - raw * 0.0006 + rust * g3.r * 0.0016;
    if (vMat > 4.5 && vMat < 5.5) { float dead = smoothstep(0.05, 0.12, vState.x); vec2 q = fract(vR.xy * 42.0) - 0.5; c = mix(vec3(0.75, 0.74, 0.70) * (0.75 + 0.5 * dot(q, q) * 2.0), vec3(0.02), dead); gGlow = vec3(1.0, 0.86, 0.62) * uLamps * (1.0 - dead); gRough = mix(0.06, 0.7, dead); }
    if (vMat > 5.5 && vMat < 6.5) { float dead = smoothstep(0.05, 0.14, vState.x); vec2 q = fract(vR.xy * 55.0) - 0.5; c *= 0.6 + 1.4 * dot(q, q); gGlow = vec3(1.0, 0.03, 0.015) * (0.10 + uBrake * 2.2) * (1.0 - dead); c = mix(c, vec3(0.03, 0.002, 0.002), dead); }
    c *= mix(1.0, vSurf.x, 0.55);
    // What the road leaves behind. Water comes first, then dust, then mud on top of it all.
    float low = 1.0;
    float film = smoothstep(0.0, 1.0, dust * low * (0.62 + 0.65 * g1.r + 0.25 * rn.y)); film = max(film * 0.80, smoothstep(0.95 - dust * 0.8, 1.10 - dust * 0.6, g2.r + (1.0 - edge) * 0.22) * dust);
      film = dust * (0.55 + 0.5 * g2.r);
    // Paint always glows through the dust, or after a lap everybody would be brown.
    film *= mix(1.0, 0.26 + 0.40 * smoothstep(1.0, 0.45, vR.y * uTall), sheet); c = mix(c, uDust * (0.85 + 0.3 * g2.r), film * 0.90); gRough = mix(gRough, 0.93, film); gMetal *= 1.0 - film * 0.92; gCoat *= 1.0 - film;
    float cover = mud * low * 1.25; float blot = max(max(g1.b, g2.b * 0.9), g3.b * 0.7); float cake = smoothstep(0.50, 0.64, cover * 0.92 + (g1.r - 0.5) * 0.55 + (g2.r - 0.5) * 0.25); cake = max(cake, smoothstep(0.35, 0.6, blot * smoothstep(0.02, 0.45, cover) * 1.25)); cake *= mix(1.0, 0.22 + 0.70 * smoothstep(1.15, 0.5, vR.y * uTall), sheet);
      cake = smoothstep(0.42, 0.6, mud * 1.12 + (g1.r - 0.5) * 0.5 + (g2.r - 0.5) * 0.4) ;
    float fresh = clamp(wet * 0.9 + mud * 0.35, 0.0, 1.0); c = mix(c, uMud * (0.72 + 0.55 * g2.r) * mix(1.25, 0.72, fresh), cake * 0.97); gRough = mix(gRough, mix(0.92, 0.38, fresh), cake); gMetal *= 1.0 - cake; gCoat *= 1.0 - cake; gBump += cake * (0.0035 + 0.005 * g2.r);
    float soak = step(2.5, vMat) * step(vMat, 4.5) + film + cake + rust; c *= 1.0 - 0.42 * wet * clamp(soak, 0.0, 1.0); float bead = smoothstep(0.55, 0.85, g3.b + g2.b * 0.4) * wet; gRough = mix(gRough, 0.10, wet * (0.72 + 0.28 * bead)); gCoat = max(gCoat * (1.0 - wet), wet * (1.0 - cake * 0.5)); gBump += bead * 0.0014;
    // Blood lies on top of it all, in splashes with thin drops round them.
    float red = clamp(vBlood, 0.0, 1.0); if (red > 0.01) { float splash = smoothstep(0.50, 0.58, red * 0.95 + (g1.b - 0.35) * 0.55 + (g2.r - 0.5) * 0.45), drops = smoothstep(0.62, 0.70, g3.r * 0.55 + g2.b * 0.5 + red * 0.32) * smoothstep(0.03, 0.25, red); float bl = max(splash, drops); c = mix(c, vec3(0.40, 0.008, 0.005) * (0.55 + 0.6 * g2.r), bl * 0.96); gRough = mix(gRough, 0.16, bl); gMetal *= 1.0 - bl; gCoat = max(gCoat * (1.0 - bl), bl * 0.8); gBump += bl * 0.0022; }
    // The infection eats its way over paint and metal in blots. Tyres, lamps, glass and clothes keep their own colour.
    gIll = smoothstep(0.0, 0.3, min(uSick, 1.0) * 1.3 - g1.r * 0.6 - g2.r * 0.4) * (sheet + (1.0 - sheet) * iron * 0.45) * (1.0 - 0.5 * max(film, cake));
    if (gIll > 0.0) { float tone = clamp(dot(c, vec3(1.5)), 0.05, 0.8); c = mix(c, ${GREEN} * tone, gIll * 0.95); gRough = mix(gRough, 0.6, gIll); gMetal *= 1.0 - gIll * 0.7; gCoat *= 1.0 - gIll * 0.7; gGlow += ${GREEN} * gIll * (tone * 0.35 + max(uSick - 1.0, 0.0) * 1.5); }
    gPale = (1.0 - 0.7 * smoothstep(0.06, 0.3, min(c.r, min(c.g, c.b)))) * (1.0 - 0.65 * max(max(film, cake), rust));
    diffuseColor.rgb = c; }`;
const BUMP = /* glsl */ `{ vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition); vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1); vec2 h = vec2(dFdx(gBump), dFdy(gBump)); float px = max(length(dx), length(dy)); h = clamp(h, -0.55 * px, 0.55 * px); vec3 gr = sign(det) * (h.x * r1 + h.y * r2); normal = normalize(abs(det) * normal - gr); }`;
const SHADE = /* glsl */ `reflectedLight.indirectDiffuse *= vSurf.x; float sao = clamp(pow(saturate(dot(geometryNormal, geometryViewDir)) + vSurf.x, 2.0) - 1.0 + vSurf.x, 0.0, 1.0); reflectedLight.indirectSpecular *= sao; 
#ifdef USE_CLEARCOAT
 clearcoatSpecularIndirect *= sao;
#endif
`;
/** The bulbs of a dark map, which light up vehicles and nothing else. */
const BULBS = /* glsl */ `
  vec3 upward = inverseTransformDirection(normal, viewMatrix);
  irradiance += uBulbs * gPale * mix(vec3(1.0, 0.82, 0.86), vec3(0.92, 0.95, 1.0), upward.y * 0.5 + 0.5);
  float brink = 1.0 - saturate(dot(normal, geometryViewDir));
  totalEmissiveRadiance += uBulbs * 0.05 * brink * brink * brink * mix(vec3(1.0, 0.12, 0.42), vec3(0.06, 0.72, 0.9), smoothstep(-0.5, 0.5, normal.x));
  totalEmissiveRadiance += ${GREEN} * gIll * pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0) * 0.4;
  #include <lights_fragment_end>`;

type Uniforms = Record<string, THREE.IUniform>;
/** What all parts of one vehicle share. */
export interface Coat extends Uniforms {
  uPaint: THREE.IUniform<THREE.Color>;
  uStripe: THREE.IUniform<THREE.Color>;
  uBrake: THREE.IUniform<number>;
  uLamps: THREE.IUniform<number>;
}
/** `tall` is how much smaller its wheels are than those of a car, because dirt reaches higher on something small. */
export const coat = (paint: string, stripe: string, ill: Ill, tall = 1, lined = false, warn = stripe): Coat => ({
  uGrime: { value: pictureOf('grime') }, uPaint: { value: new THREE.Color(paint) }, uStripe: { value: new THREE.Color(stripe) }, uWarn: { value: new THREE.Color(warn) }, uMud: { value: new THREE.Color('#6e4a2b') }, uDust: { value: new THREE.Color('#b39470') },
  uBrake: { value: 0 }, uLamps: { value: 1.6 }, uLined: { value: Number(lined) }, uTall: { value: tall }, uSick: ill, uBulbs: bulbs,
});
/** How bent, muddy, dusty and wet something is that does not bend with the metal, like a wheel. */
export interface State extends Uniforms { uState: THREE.IUniform<THREE.Vector4>; uBlood: THREE.IUniform<number> }
export const state = (dust = 0): State => ({ uState: { value: new THREE.Vector4(0, 0, dust, 0) }, uBlood: { value: 0 } });

const moving = (m: THREE.Material): void => {
  // With motion blur the land streaks past, and this keeps vehicles sharp.
  if (quality.film) m.defines = { ...m.defines, MOVING: 1 };
};
/** Paint and metal. `own` says how worn they are. */
export function metal(shared: Coat, own: Uniforms): THREE.MeshStandardMaterial {
  const base = { side: THREE.DoubleSide };
  const m = quality.fine ? new THREE.MeshPhysicalMaterial({ ...base, clearcoat: 0.85, clearcoatRoughness: 0.09 }) : new THREE.MeshStandardMaterial(base);
  moving(m);
  m.customProgramCacheKey = () => 'real';
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${HEAD}`)
      .replace('#include <begin_vertex>', `vR = position; vRN = normal; vSurf = aSurf; vMat = aMat; vState = uState; vBlood = uBlood; vec3 transformed = position;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>${FRAG}`).replace('#include <color_fragment>', COLOUR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', BUMP)
      .replace('#include <clearcoat_normal_fragment_maps>', '#ifdef USE_CLEARCOAT\n clearcoatNormal = normalize(mix(nonPerturbedNormal, normal, 0.6));\n#endif')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gGlow;')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= gCoat;\n#endif\n')
      .replace('#include <lights_fragment_end>', BULBS)
      .replace('#include <aomap_fragment>', SHADE);
  };
  return m;
}
