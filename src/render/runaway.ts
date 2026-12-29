import * as THREE from 'three';
import { crossings, byRails, RAIL_Y } from '../sim/maps/runawayroute';
import { MINE, mineEnds } from '../sim/maps/runawayworks';
import { smoothstep } from '../sim/noise';
import type { Route, Track } from '../sim/track';
import { dome } from './dome';
import { around, deckMaterial, holesOf, isMain, lipOf, paintMaterial, placeOn, roadEdges, roadPaint } from './roadside';
import { MESA_GLSL, noiseTile, rockGlsl, shadeWith, SUN_DIR } from './rock';
import { buildPiste, type TileLook } from './snow';
import { LAYER } from './surface';
import type { Tint } from './water';

/** High noon in a red canyon. The air is clear and hot, and the ground throws its own colour back up. */
export const RUNAWAY = {
  haze: '#a6d9dd', fog: [220, 1500] as [number, number], sun: ['#fff0d2', 4.9] as [string, number],
  above: '#b4c4e0', below: '#e08a5c', ambient: 1.4, shine: 0.5, bloom: 0.14, garage: 1, bulbs: 0, shafts: 0.25, heat: 0.3,
};
/** The river is cold and green, and mirrors the red cliffs. It has come a long way down already, so it has no waterfall. */
export const RIVER_TINT: Tint = { shallow: '0.16, 0.66, 0.55', deep: '0.02, 0.27, 0.36', low: '0.62, 0.86, 0.86', high: '0.06, 0.42, 0.62', land: ['0.62, 0.26, 0.13', '0.50, 0.20, 0.11'] };
/** How high the sun stands: twice as high as a shadow is long. */
export const NOON = 1.95;

/** Deep turquoise with a few hard white clouds, and far-off buttes in the haze, one row behind the other. */
export function runawaySky(): THREE.Group {
  const g = new THREE.Group();
  g.add(dome(/* glsl */ `varying vec3 vD; uniform vec3 uSun; uniform sampler2D uTile;
    float dice(float p){ return fract(sin(p * 12.9898) * 43758.5453); }
    // How high a row of buttes is there: flat tops with steep sides, and a foot of rubble.
    float butte(float a, float n, float seed, out float body){
      float x = a * n, id = floor(x), f = fract(x) - 0.5, r = dice(id + seed), wide = 0.13 + 0.25 * dice(id + seed + 5.0);
      float at = abs(f + (dice(id + seed + 9.0) - 0.5) * 0.2), has = step(0.34, r);
      float top = smoothstep(wide + 0.030, wide, at), foot = max(0.0, 1.0 - at / (wide * 1.0 + 0.16)), step2 = smoothstep(wide * 0.62 + 0.02, wide * 0.62, at) * step(0.6, dice(id + seed + 2.0));
      body = has * top;
      return has * (top * (0.55 + 0.45 * r) + foot * 0.34 + step2 * 0.22);
    }
    void main(){
      vec3 d = normalize(vD); float h = d.y, px = fwidth(h) + 1e-4;
      vec3 c = mix(vec3(0.50,0.85,0.86), vec3(0.055,0.50,0.70), smoothstep(-0.02, 0.34, h));
      c = mix(c, vec3(0.005,0.255,0.50), smoothstep(0.26, 0.95, h));
      float s = max(dot(d, uSun), 0.0);
      c += vec3(1.0,0.90,0.66) * (pow(s, 9.0) * 0.12 + pow(s, 120.0) * 0.45) + vec3(1.0,0.97,0.88) * smoothstep(0.9990, 0.9995, s) * 2.0;
      float turn = atan(d.z, d.x) / 6.2831853 + 0.5;
      // The clouds: some heaps of round lumps with a flat foot, cut out as if with a knife.
      for (int k = 0; k < 2; k++) {
        float n = k == 0 ? 7.0 : 5.0, x = turn * n + float(k) * 0.37, id = floor(x), r = dice(id + float(k) * 31.0 + 3.0);
        if (r < 0.30) continue;
        float base = k == 0 ? 0.20 + 0.10 * dice(id + 4.0) : 0.46 + 0.12 * dice(id + 8.0), size = (k == 0 ? 0.085 : 0.12) * (0.65 + 0.6 * r);
        vec2 p = vec2((fract(x) - 0.5) / n * 6.2831853 * sqrt(max(0.05, 1.0 - h * h)), h - base) / size;
        vec2 rag = vec2(texture2D(uTile, p * 0.055 + r).r, texture2D(uTile, p * 0.055 + r + 0.4).r) - 0.5;
        vec2 q = p + rag * 0.55;
        float all = -9.0, lit = 0.0;
        for (int i = 0; i < 6; i++) {
          float e = dice(id * 7.0 + float(i) + float(k) * 13.0), at = (float(i) - 2.5) * 0.58 + (e - 0.5) * 0.3, big = (0.52 + 0.42 * e) * (1.0 - 0.10 * abs(float(i) - 2.5));
          vec2 m = q - vec2(at, 0.22 * e); m.y *= 1.15;
          float in1 = big - length(m);
          if (in1 > all) { all = in1; lit = dot(m / big, normalize(vec2(-0.35, 1.0))); }
        }
        float foot = p.y + 0.05 + rag.x * 0.12, edge = px / size * 1.2 + 0.012;
        float cloud = smoothstep(0.0, edge, min(all, foot));
        // The foot is blue-grey, and the tops are the brightest thing in the sky.
        vec3 puff = mix(vec3(0.60,0.77,0.83), vec3(1.0,0.995,0.97), smoothstep(-0.30, 0.42, lit + rag.y * 0.9 + p.y * 0.35));
        c = mix(c, puff, cloud);
      }
      // Two rows of buttes. The layers of their rock lie level all the way round.
      float body, rag = texture2D(uTile, vec2(turn * 6.0, 0.3)).r - 0.5, high = 0.040 + 0.062 * butte(turn, 17.0, 3.0, body) + 0.008 * rag;
      float layer = texture2D(uTile, vec2(turn * 0.8 + 0.2, h * 5.0)).r + rag * 0.12, lit = smoothstep(0.35, 0.75, fract(turn * 51.0 + rag * 0.4));
      c = mix(c, mix(vec3(0.66,0.50,0.53), vec3(0.80,0.62,0.58), smoothstep(0.40, 0.60, layer)) * (0.95 + 0.06 * lit), smoothstep(high + px, high - px, h));
      high = 0.022 + 0.066 * butte(turn + 0.031, 11.0, 21.0, body) + 0.008 * texture2D(uTile, vec2(turn * 9.0, 0.7)).r;
      c = mix(c, mix(vec3(0.62,0.27,0.21), vec3(0.88,0.50,0.33), smoothstep(0.42, 0.58, layer)) * (0.92 + 0.10 * lit), smoothstep(high + px, high - px, h));
      gl_FragColor = vec4(pow(c, vec3(1.6)), 1.0);
      #include <colorspace_fragment>
    }`, { uSun: { value: SUN_DIR }, uTile: { value: noiseTile() } }));
  return g;
}

/** Roads that are narrow and a little darker than the others. */
const isCut = (r: Route): boolean => r.name === 'mine' || r.name === 'slot canyon';
/** How far apart the lamps in the mine are, and how high above the road. */
export const LAMPS = { every: 26, up: 4.5, side: 4.9 };
/** Where the lamps in the mine hang, in metres along its road. */
export function mineLamps(): { d: number; side: number }[] {
  const [from, to] = mineEnds();
  return Array.from({ length: Math.floor((to - from - 8) / LAMPS.every) + 1 }, (_, i) => ({ d: from + 4 + i * LAMPS.every, side: i % 2 ? 1 : -1 }));
}

/** For every corner of the land: how far it is from the main road, from the roads beside it, from the short cuts, and from the rails. */
function edges(track: Track): Float32Array {
  const { out } = roadEdges(track, (r) => (isMain(r) ? 0 : isCut(r) ? 2 : 1));
  const { nx, nz, cell, halfX, halfZ } = track.world;
  for (let ix = 0; ix <= nx; ix++) for (let iz = 0; iz <= nz; iz++) {
    const side = Math.abs(byRails(ix * cell - halfX, iz * cell - halfZ)[1]);
    // Where a road dives below them there is no gravel.
    out[(ix * (nz + 1) + iz) * 4 + 3] = Math.min(9, side) + smoothstep(RAIL_Y - 1.2, RAIL_Y - 2, track.heights[ix * (nz + 1) + iz]) * 9;
  }
  return out;
}

/** What lies on every corner of the land: the light of the lamps in the mine, coal, how deep a road lies between walls, and how trodden the ground is. */
function layers(track: Track): Float32Array {
  const out = new Float32Array(track.heights.length * 4);
  const mine = track.routes.find((r) => r.name === MINE.road)!;
  for (const { d, side } of mineLamps()) {
    const p = placeOn(mine, d);
    around(track, p.x - p.tz * side * 3, p.z + p.tx * side * 3, 13, (k, dx, dz) => (out[k * 4] += Math.max(0, 1 - (dx * dx + dz * dz) / 169) ** 2));
  }
  const { coal } = track.map.rail!;
  for (const r of track.routes.filter(isMain)) for (const p of r.samples) {
    const much = Math.max(0, ...coal.map(([a, b]) => Math.min(smoothstep(a - 7, a + 5, p.s), smoothstep(b + 7, b - 5, p.s))));
    if (much > 0) around(track, p.x, p.z, p.half + 5, (k, dx, dz) => (out[k * 4 + 1] = Math.max(out[k * 4 + 1], much * smoothstep(p.half + 5, p.half - 1.5, Math.hypot(dx, dz)))));
  }
  for (const r of track.routes.filter((q) => q.name === 'main 6')) for (const p of r.samples) {
    const deep = smoothstep(RAIL_Y - 2.5, RAIL_Y - 7, p.y);
    if (deep > 0) around(track, p.x, p.z, p.half + 8, (k, dx, dz) => (out[k * 4 + 2] = Math.max(out[k * 4 + 2], deep * smoothstep(p.half + 8, p.half + 2, Math.hypot(dx, dz)))));
  }
  return out;
}

/** Burning red sand, layered rock on everything steep, pale roads with the tracks of many tyres, and grey gravel below the rails. */
export function runawayGround(track: Track): TileLook {
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95 });
  mat.customProgramCacheKey = () => 'runaway';
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aMask, aKind; attribute float aAcross; attribute vec2 aLight; varying vec2 vL; varying float vA; varying vec4 vEdge, vLay; varying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEdge = aMask; vLay = aKind; vL = aLight; vA = aAcross; vW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vA; varying vec2 vL; varying vec4 vEdge, vLay; varying vec3 vW, vN;\n${rockGlsl(true)}${MESA_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        vec2 p = vW.xz; vec3 up = normalize(vN);
        measure(vW, up);
        float far = length(vViewPosition), n1 = fb(p * 0.35), n2 = fb(p * 1.7), big = fb(p * 0.045);
        float close = 1.0 - smoothstep(60.0, 220.0, far);
        // How soft a line has to be, so that it does not flicker far away.
        float soft = clamp(max(length(stepX.xz), length(stepY.xz)) * 0.7, 0.12, 2.5);
        float r = smoothstep(0.17, 0.30, 1.0 - up.y + (n2 - 0.5) * 0.10), coal = smoothstep(0.18, 0.62, vLay.y + (n1 - 0.5) * 0.7 + (n2 - 0.5) * 0.5);
        // How high the stones stick out moves the edge of a road by 0.25 metres at the most, and that of the rails by 0.45.
        float from = min(vEdge.x, min(vEdge.y, vEdge.z)) + (n1 - 0.5) * 1.5 + (n2 - 0.5) * 0.7;
        vec3 hSand, hRoad;
        vec4 dSand = surface(${LAYER.sand}.0, p * 0.17, r > 0.0 || from + 0.25 > -soft, hSand), dRoad = surface(${LAYER.earth}.0, p * 0.3, from < 2.85 || coal > 0.0 || vEdge.w < 4.6, hRoad);
        vec3 col = mix(vec3(0.76,0.25,0.11), vec3(0.95,0.47,0.20), n1 * 0.45 + big * 0.65) * (1.0 + dSand.w * 0.8) * hSand;
        // Dry washes leave pale tongues of sand between the stones.
        col = mix(col, vec3(1.0,0.66,0.38) * (1.0 + dSand.w * 0.6) * hSand, smoothstep(0.54, 0.64, fb(p * vec2(0.09, 0.05) + 3.0)) * 0.55);
        // Bare rock on anything steep.
        float hgt = 0.0; vec3 bend = vec3(0.0);
        if (r + fwidth(r) > 0.0) col = mix(col, mesa(vW, up, far, hgt, bend), r);
        float wob = (n1 - 0.5) * 1.5 + (n2 - 0.5) * 0.7 + (dRoad.x - 0.5) * 0.5;
        float edge = min(vEdge.x, min(vEdge.y, vEdge.z)) + wob, road = smoothstep(soft, -soft, edge);
        float main1 = smoothstep(0.5, -0.5, vEdge.x + wob), cut1 = smoothstep(0.5, -0.5, vEdge.z + wob) * (1.0 - main1);
        // Wheels push the loose sand to both sides, where it lies in a pale ridge with stones in it.
        float berm = smoothstep(2.6, 0.9, edge) * (1.0 - road);
        col = mix(col, vec3(1.0,0.70,0.43) * (0.86 + dRoad.w * 1.1), berm * 0.72);
        if (road > 0.0) {
          vec3 way = mix(vec3(0.90,0.665,0.435), vec3(1.0,0.83,0.60), n1 * 0.6 + n2 * 0.4);
          way = mix(way, way * vec3(0.86,0.76,0.68), cut1 * 0.8 + (1.0 - main1) * 0.22) * (1.0 + dRoad.w * 0.75) * hRoad;
          // The worn lines, each with two rows of treads, and a loose ridge between them.
          float drift = (fb(p * 0.07) - 0.5) * 2.4, a = abs(vA + drift * 0.5), ruts = 0.0, tread = 0.0;
          for (int i = 0; i < 4; i++) { float c = 0.95 + float(i) * 2.1, q = abs(a - c), t = 1.0 - smoothstep(0.20, 0.55, q); ruts = max(ruts, t); }
          tread = ruts * close * step(0.42, vn(p * 7.0));
          way *= mix(vec3(1.0), vec3(0.74,0.61,0.51), ruts * (0.45 + 0.35 * n1) + tread * 0.22);
          way = mix(way, vec3(1.0,0.88,0.68), (1.0 - ruts) * smoothstep(0.58, 0.76, n2) * 0.45);
          // Dark curves where somebody has slid through a bend.
          float slid = abs(fract(vA * 0.115 + fb(p * 0.021) * 2.6) - 0.5);
          way *= 1.0 - 0.42 * smoothstep(0.030, 0.012, slid) * smoothstep(0.50, 0.60, fb(p * 0.030 + 8.0)) * (0.6 + 0.4 * step(0.4, vn(p * 5.0))) * close;
          col = mix(col, way, road * (1.0 - r * 0.7));
        }
        // Where a road dives below the rails, walls of big blocks hold the ground back.
        float wall = vLay.z > 0.01 ? smoothstep(0.20, 0.30, vLay.z) * smoothstep(0.38, 0.52, 1.0 - up.y) * (1.0 - road) : 0.0;
        if (wall > 0.0) {
          vec2 q = vec2(abs(up.x) > abs(up.z) ? p.y : p.x, vW.y) / vec2(1.8, 0.95);
          float row = floor(q.y); q.x += row * 0.5 + 0.23 * sin(row * 7.3);
          vec2 f = abs(fract(q) - 0.5), id = vec2(floor(q.x), row);
          float seam = min((0.5 - f.x) * 1.8, (0.5 - f.y) * 0.95), dim = max(0.02, soft * 0.5), t = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
          float stone = smoothstep(0.03, 0.10 + dim, seam);
          vec3 block = mix(mix(vec3(0.70,0.46,0.32), vec3(0.90,0.67,0.48), t), vec3(0.62,0.42,0.33), step(0.8, fract(t * 7.0)) * 0.6) * (0.86 + 0.28 * n2);
          col = mix(col, mix(vec3(0.30,0.17,0.13), block, stone), wall);
          hgt = mix(hgt, stone * 0.10 + n2 * 0.02, wall); bend *= 1.0 - wall;
        }
        // The bed of the rails: grey stones, whose edge is rough.
        float bed = smoothstep(0.35, -0.35, vEdge.w - 3.1 + (n2 - 0.5) * 1.4 + (dRoad.x - 0.5) * 0.9) * (1.0 - main1);
        vec3 hStone; vec4 dStone = surface(${LAYER.gravel}.0, p * 0.62, bed > 0.0, hStone);
        if (bed <= 0.0) dStone = dRoad;
        col = mix(col, mix(vec3(0.40,0.33,0.31), vec3(0.66,0.57,0.52), n2) * (1.0 + dStone.w * 1.2) * hStone * mix(1.0, 0.72, smoothstep(1.5, 0.4, vEdge.w)), bed);
        // Coal dust.
        col = mix(col, mix(vec3(0.115,0.105,0.115), vec3(0.24,0.21,0.21), n2) * (1.0 + dRoad.w * 1.1) * hRoad, coal * 0.90);
        diffuseColor.rgb = pow(max(col, 0.0), vec3(1.75));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.62, coal);')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 tilt = mix(mix(dSand.yz * 0.8, dRoad.yz * 0.85, max(road, berm)), dStone.yz * 1.3, max(bed, coal * 0.7));
        vec3 wn = mix(vec3(tilt.x, 0.0, tilt.y), bend * 0.9, r) * close;
        normal = normalize(normal + (viewMatrix * vec4(wn, 0.0)).xyz);
        normal = dent(-vViewPosition, normal, hgt, r * 0.45);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.62, 0.26) * vLay.x * 2.6;');
    shadeWith(s);
  };
  return { mat, name: 'aKind', size: 4, data: layers(track), masks: edges(track) };
}

/** What is painted on a road. The shader draws each of them. */
const PAINT = { ramp: 0, start: 1, fly: 2, stop: 3, word: 4 } as const;

/** The start lines, the lips of the ramps, and the lines before the rails. */
export function runawayPaint(track: Track): THREE.Mesh {
  const { lay, mesh } = roadPaint(track);
  track.routes.forEach((r, n) => {
    const way = track.net!.ways[n];
    for (const k of way.kickers ?? []) lay(r, k.d - 9, k.d, placeOn(r, k.d).half, PAINT.ramp);
    for (const { d, length } of holesOf(way)) lay(r, d - (length > 20 ? 11 : 5), d - 0.3, placeOn(r, d - 1).half - 0.3, PAINT.fly);
  });
  for (const road of track.starts) {
    const { d, half } = track.sampleAt(road, track.startS);
    lay(road, d - 2, d + 2, half, PAINT.start);
  }
  const { east, west } = crossings();
  for (const c of [east, west]) {
    const r = track.routes.filter(isMain).find((q) => q.s0 < c.d && q.s1 > c.d)!;
    const { d, half } = track.sampleAt(r, c.d);
    for (const s of [-1, 1]) lay(r, d + s * 13 - 0.75, d + s * 13 + 0.75, half - 0.5, PAINT.stop);
    lay(r, d - 33, d - 21, 3.2, PAINT.word);
  }
  return mesh(paintMaterial('runawaypaint', /* glsl */ `
        // vP: how far to the right, how far along, what it is, and how long it is.
        int kind = int(vP.z + 0.5); float u = vP.x, v = vP.y, pu = fwidth(u) + 1e-3, pv = fwidth(v) + 1e-3, a = 1.0, glow = 0.06;
        float dirt = texture2D(uTile, vW.xz * 0.055).r, worn = smoothstep(0.30, 0.46, dirt * 0.7 + texture2D(uTile, vW.xz * 0.21).r * 0.3);
        const vec3 YELLOW = vec3(1.0,0.76,0.12), BLACK = vec3(0.13,0.11,0.11), WHITE = vec3(1.0,0.97,0.90), RED = vec3(0.86,0.13,0.08);
        vec3 c = WHITE;
        if (kind == 0) {
          float w = fract((u + v) / 2.4);
          c = mix(YELLOW, BLACK, smoothstep(0.5 - pu * 0.6, 0.5 + pu * 0.6, abs(w - 0.5) * 2.0));
          // The lip itself is bright, so that nobody misses where the ramp ends.
          c = mix(c, WHITE, smoothstep(vP.w - 0.7 - pv, vP.w - 0.7, v)); a = mix(0.42, 1.0, smoothstep(0.0, vP.w * 0.75, v)) * mix(0.55, 1.0, worn); glow = 0.10;
        } else if (kind == 1) { c = mix(BLACK, WHITE, step(0.5, fract((floor(u) + floor(v)) * 0.5))); a = mix(0.7, 1.0, worn); }
        else if (kind == 2) {
          float w = fract((v - abs(u) * 0.55) / 3.4);
          c = mix(RED, WHITE, smoothstep(0.55 - pv * 0.3, 0.55, w) * (1.0 - smoothstep(0.92, 0.92 + pv * 0.3, w))); a = mix(0.6, 1.0, worn); glow = 0.12;
        } else if (kind == 3) a = mix(0.45, 1.0, worn);
        else {
          // A big cross with an R on each side of it, as on a real road before the rails.
          vec2 q = vec2(u, (v - vP.w * 0.5) * 0.5);
          float cross1 = min(abs(q.x - q.y * 1.05), abs(q.x + q.y * 1.05)) - 0.26, line = abs(abs(q.y) - 2.7) - 0.16;
          float shape = min(cross1, line), e = max(pu, pv * 0.5);
          a = smoothstep(e, -e * 0.3, shape) * step(abs(q.x), 3.1) * mix(0.35, 0.95, worn);
        }
        diffuseColor = vec4(pow(c, vec3(2.0)), a);`));
}

/** The bridges of old planks. Each plank has its own colour, dark gaps lie between them, and black and yellow arrows run up to the leap. */
export function runawayPiste(track: Track): THREE.Group {
  const mat = deckMaterial('runawaydeck', /* glsl */ `
        float glow = 0.0, metal = 0.0;
        if (vDeck.y > 0.5) {
          // vDeck: how far to the right, where the edge is, how far it still is to the leap, and how far along.
          float u = vDeck.x, v = vDeck.w, inside = vDeck.y - abs(u), pv = fwidth(v) + 1e-3, id = floor(v / 0.62), f = fract(v / 0.62), near = 1.0 - smoothstep(0.25, 0.75, pv / 0.62);
          float tone = fract(sin(id * 12.9898) * 43758.5453), grain = texture2D(uTile, vec2(u * 0.02 + tone, v * 0.55)).r;
          vec3 c = mix(vec3(0.62,0.44,0.29), vec3(0.88,0.70,0.49), mix(0.5, tone, near) * 0.65 + grain * 0.5);
          // Two lines are worn pale by tyres, and nails show at both ends of a plank.
          c = mix(c, vec3(0.97,0.82,0.61), smoothstep(1.0, 0.45, abs(abs(u) - 1.7)) * 0.35);
          c *= 1.0 - 0.72 * near * (1.0 - smoothstep(0.03, 0.10, min(f, 1.0 - f)));
          c *= 1.0 - 0.6 * near * step(length(vec2(abs(u) - vDeck.y + 0.45, (f - 0.5) * 0.62)), 0.07);
          float w = fract((vDeck.z + abs(u) * 0.55) / 4.2), arrow = step(0.7, vDeck.z) * step(vDeck.z, 17.5) * step(0.5, inside), pw = pv * 0.25;
          vec3 sign1 = mix(vec3(0.13,0.11,0.11), vec3(1.0,0.77,0.10), smoothstep(0.5 - pw, 0.5 + pw, w));
          c = mix(c, sign1 * (0.82 + 0.35 * grain), arrow * 0.94); glow = arrow * 0.10;
          // The lip itself.
          float lip = step(vDeck.z, 0.7); c = mix(c, vec3(0.95,0.14,0.08), lip); glow = mix(glow, 0.25, lip);
          diffuseColor.rgb = pow(c, vec3(1.9));
        }`);
  mat.roughness = 0.85;
  const lip = lipOf(track);
  return buildPiste(track, { side: '#7d5535', cap: '#c9a06d', rail: '#97693f', road: '#b98d5f', under: '#4b3020', leg: '#6b4529', post: '#7a4d2c' }, undefined, { mat, kinds: (p) => [lip(p), p.d] });
}
