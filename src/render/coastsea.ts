import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../sim/noise';
import { frontAt, HOLE, holeAt, LIP, shapeAt, waveAt, type Beach, type Shore } from '../sim/surf';
import { WATER_Y, type Track } from '../sim/track';
import { v3 } from '../sim/vec';
import type { Particles } from './fx';
import { clock, upright, UPRIGHT } from './hell';
import { noiseTile, SUN_DIR } from './rock';
import { holeGlsl } from './plunge';
import { groundGlsl } from './water';

/** The waves come over the road this far before and behind the stretch on which they push, and get lower there. */
const TAPER = 26;
const f1 = (n: number): string => n.toFixed(3);

/** What the sky throws back from wet things, and the colour of the haze over the sea. All water here uses the same, so that no edge shows between two kinds of it. */
const LIGHT = /* glsl */ `
  uniform vec3 uSun; uniform sampler2D uTile; uniform float uT;
  vec3 mirrored(vec3 r){
    float west = max(dot(normalize(r.xz + 1e-5), normalize(uSun.xz)), 0.0), h = max(r.y, 0.0);
    vec3 c = mix(mix(vec3(0.37,0.46,0.49), vec3(0.66,0.50,0.36), pow(west, 3.0)), vec3(0.16,0.215,0.245), smoothstep(0.03, 0.42, h));
    return c + vec3(0.62,0.36,0.15) * pow(west, 6.0) * smoothstep(0.30, 0.02, h);
  }
  float lace(vec2 p){ return texture2D(uTile, p * 0.045).g * 0.6 + texture2D(uTile, p * 0.11 + 0.3).g * 0.4; }
`;

/** The open sea. It follows the camera, with small squares near it and huge ones far away, so that it reaches the horizon. */
function openSea(track: Track, ground: THREE.Texture, beaches: Beach[], fronts: THREE.Vector4[], phone: boolean): THREE.Mesh {
  const [round, rings] = phone ? [72, 34] : [112, 52];
  const [pos, idx]: number[][] = [[], []];
  for (let j = 0; j <= rings; j++) {
    const r = j ? 3 * 1.0 * (3000 / 3) ** ((j - 1) / (rings - 1)) : 0;
    for (let i = 0; i < round; i++) pos.push(Math.cos((i / round) * Math.PI * 2) * r, 0, Math.sin((i / round) * Math.PI * 2) * r);
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < round; i++) {
    const [a, b] = [j * round + i, j * round + ((i + 1) % round)];
    idx.push(a, b, a + round, b, b + round, a + round);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    fog: true,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT: clock, uTile: { value: noiseTile() }, uSun: { value: SUN_DIR }, uGround: { value: ground }, uFront: { value: fronts }, uBeach: { value: beaches.map((b) => new THREE.Vector4(b.x, b.z, b.tx, b.tz)) } },
    vertexShader: /* glsl */ `
      varying vec3 vW; varying float vH; uniform float uT;
      #include <fog_pars_vertex>
      ${groundGlsl(track.world)}
      // Long swells from three sides, that get lower where the sea is shallow.
      float swell(vec2 p){ return sin(dot(p, vec2(0.050, 0.021)) + uT * 0.95) * 0.42 + sin(dot(p, vec2(-0.031, 0.067)) + uT * 1.18) * 0.30 + sin(dot(p, vec2(0.115, -0.083)) - uT * 1.65) * 0.16; }
      void main(){
        vec3 w = position + vec3(cameraPosition.x, 0.0, cameraPosition.z);
        vec2 edge = abs(w.xz) - vec2(${f1(track.world.halfX - 3)}, ${f1(track.world.halfZ - 3)});
        float open = max(edge.x, edge.y) > 0.0 ? 1.0 : smoothstep(0.9, 2.9, ${f1(WATER_Y)} - groundAt(w.xz));
        float far = length(position.xz);
        vH = swell(w.xz) * open;
        w.y = ${f1(WATER_Y)} + vH * (1.0 - smoothstep(300.0, 900.0, far)) * 0.85;
        vW = w;
        vec4 mvPosition = viewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW; varying float vH; uniform vec4 uBeach[${beaches.length}], uFront[${beaches.length}];
      #include <common>
      #include <fog_pars_fragment>
      ${groundGlsl(track.world)}${LIGHT}${holeGlsl(track.chasm)}
      float wave(vec2 p){ return texture2D(uTile, p * 0.021 + uT * vec2(0.010, 0.006)).r + 0.5 * texture2D(uTile, p * 0.057 - uT * vec2(0.012, -0.015)).r + 0.22 * texture2D(uTile, p * 0.17 + uT * vec2(-0.03, 0.02)).r; }
      void main(){
        vec2 p = vW.xz;
        if (gone(p)) discard;
        // Where a wave has drawn the sea back, the bed of the sea lies dry.
        float brim = 0.0;
        for (int i = 0; i < ${beaches.length}; i++) {
          vec2 d = p - uBeach[i].xy; float a = dot(d, uBeach[i].zw), s = dot(d, vec2(-uBeach[i].w, uBeach[i].z));
          float in1 = smoothstep(${f1(-TAPER)}, 4.0, a) * (1.0 - smoothstep(uFront[i].y - 4.0, uFront[i].y + ${f1(TAPER)}, a));
          float line = mix(uFront[i].z, uFront[i].x, in1) + (texture2D(uTile, p * 0.03).r - 0.5) * 3.0;
          if (in1 > 0.02 && s > 6.0 && s < line) discard;
          brim = max(brim, in1 * step(0.5, uFront[i].x - uFront[i].z) * smoothstep(line + 5.0, line, s) * step(line - 1.0, s));
        }
        vec2 edge = abs(p) - vec2(${f1(track.world.halfX - 3)}, ${f1(track.world.halfZ - 3)});
        float depth = max(edge.x, edge.y) > 0.0 ? 3.2 : vW.y - groundAt(p);
        float far = length(cameraPosition - vW), e = 0.35;
        float a = wave(p); vec2 s = vec2(a - wave(p + vec2(e, 0.0)), a - wave(p + vec2(0.0, e)));
        vec3 n = normalize(vec3(s.x, 0.14 + far * 0.0009, s.y)), v = normalize(cameraPosition - vW);
        float deep = smoothstep(0.1, 2.9, depth), lift = clamp(vH * 0.7 + (a - 0.86) * 0.9, -0.6, 0.9);
        vec3 col = mix(vec3(0.075,0.185,0.185), vec3(0.012,0.066,0.080), deep);
        // Light comes through the top of a swell.
        col += vec3(0.010,0.070,0.068) * smoothstep(-0.1, 0.8, lift) * 1.3;
        vec3 r = reflect(-v, n); r.y = abs(r.y);
        float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, v), 0.0), 4.5);
        col = mix(col, mirrored(r), min(fres, 0.72));
        col += vec3(1.0,0.60,0.30) * pow(max(dot(r, normalize(uSun * vec3(1.0, 0.35, 1.0))), 0.0), 90.0) * 0.6;
        // White tops out at sea, and foam that runs up the shore and back.
        float bubbles = 1.0 - mix(lace(p + uT * vec2(0.5, 0.2)), lace(p * 1.3 - uT * vec2(0.3, 0.4) + 9.0), 0.5) * 1.5;
        float caps = smoothstep(0.42, 0.95, lift) * (0.55 + 0.45 * smoothstep(0.5, 0.7, texture2D(uTile, p * 0.012 + uT * 0.004).r));
        float lap = sin(uT * 0.9 + texture2D(uTile, p * 0.011).r * 15.0);
        float much = max(caps * 0.75, 1.02 * (1.0 - smoothstep(0.15, 1.7 + lap * 0.65, depth)));
        much = max(much, 0.5 * (1.0 - smoothstep(1.5, 3.0, depth)) * (0.6 + 0.4 * sin(depth * 5.0 + uT * 1.4)));
        much = max(much, brim);
        float foam = smoothstep(1.0 - much, 1.26 - much, bubbles + 0.16) * (1.0 - smoothstep(500.0, 1500.0, far) * 0.6);
        col = mix(col, vec3(0.62,0.70,0.71), foam * 0.92);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  // After the ground, so that nobody works out water that land covers.
  mesh.renderOrder = 1.5;
  return mesh;
}

/** The strips of a wave: from where to where they go, and how many rows they have on a computer and on a phone. */
const STRIPS = [[-1, 0, 3, 2], [0, 0.5, 14, 9], [0.5, 1, 9, 6], [1, 1.5, 8, 5], [2, 3, 5, 3]];

/**
 * One wave on its stretch of road. It is a sheet of water whose corners the graphics card moves, and it is only drawn while
 * there is something to see. From the land to the sea it has a flat tongue of foam that runs ahead, a hollow face with a
 * lip that curls over, a long back, and spray that the wind tears off the crest.
 */
function breaker(b: Beach, ground: THREE.Texture, track: Track, phone: boolean): { mesh: THREE.Mesh; set: (since: number) => void } {
  const long = b.long + TAPER * 2;
  const cols = Math.round(long / (phone ? 6 : 3.2));
  const [pos, idx]: number[][] = [[], []];
  for (const [from, to, fine, few] of STRIPS) {
    const rows = phone ? few : fine;
    const first = pos.length / 3;
    for (let i = 0; i <= cols; i++) for (let j = 0; j <= rows; j++) {
      pos.push((i / cols) * long - TAPER, 0, lerp(from, to, j / rows));
      if (i < cols && j < rows) { const k = first + i * (rows + 1) + j; idx.push(k, k + rows + 1, k + 1, k + 1, k + rows + 1, k + rows + 2); }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const mid = b.long / 2;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(b.x + b.tx * mid - b.tz * 20, 4, b.z + b.tz * mid + b.tx * 20), long / 2 + 45);
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT: clock, uTile: { value: noiseTile() }, uSun: { value: SUN_DIR }, uGround: { value: ground },
    /** Where the front is, how high the crest is, how high the water stands behind it, and the time since it came to the road. */
    uWave: { value: new THREE.Vector4() },
  };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    fog: true, transparent: true, side: THREE.DoubleSide, uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vW, vN; varying vec4 vS; varying float vWay; uniform float uT; uniform vec4 uWave; uniform sampler2D uTile;
      #include <fog_pars_vertex>
      ${groundGlsl(track.world)}
      float soft(vec2 p){ return textureLod(uTile, p, 1.0).r; }
      vec2 bend(vec2 a, vec2 b, vec2 c, vec2 d, float t){ float u = 1.0 - t; return u * u * u * a + 3.0 * u * u * t * b + 3.0 * u * t * t * c + t * t * t * d; }
      // Where a point of the sheet is. rel gets how high it is, as a part of the crest, and way how far it is along the sheet.
      vec3 at(float a, float s, out float rel, out float way){
        float ends = smoothstep(${f1(-TAPER)}, 3.0, a) * (1.0 - smoothstep(${f1(b.long - 3)}, ${f1(b.long + TAPER)}, a));
        // Some parts of the front run ahead. On the road it is nearly straight, because there it counts where it is.
        float ragged = (soft(vec2(a * 0.011, uT * 0.010)) - 0.5) * 5.0 + (soft(vec2(a * 0.05, 0.3 + uT * 0.02)) - 0.5) * 2.4;
        ragged *= mix(1.0, 0.16, smoothstep(-1.4, -0.1, uWave.w));
        float front = mix(${f1(b.shore + 6)}, uWave.x + ragged, ends);
        // The crest is not equally high everywhere, and it breaks at one place after the other.
        float lump = soft(vec2(a * 0.014, 0.7 + uT * 0.006)), tall = uWave.y * ends * (0.62 + 0.80 * lump);
        float over = smoothstep(-2.6, -0.5, uWave.w + (soft(vec2(a * 0.021, 0.15)) - 0.5) * 3.0) * (1.0 - smoothstep(0.2, 0.9, uWave.w));
        float size = 0.45 + tall * 0.10;
        vec2 lip = vec2(3.5 - 3.2 * over, 1.0 - 0.14 * over);
        vec2 q = bend(vec2(0.0), vec2(3.3, 0.02), vec2(4.6 - over, 1.10), lip, clamp(s * 2.0, 0.0, 1.0));
        if (s > 0.5) q = bend(lip, lip + vec2(1.0, 0.24), vec2(7.0, 1.04), vec2(13.0, 0.34), min(s * 2.0 - 1.0, 1.0));
        q.x *= size;
        float span = ${f1(b.shore + 52)} - front;
        if (s > 1.0) { float t = min(s * 2.0 - 2.0, 1.0); q = vec2(mix(13.0 * size, span, t), 0.34 * exp(-t * 4.0)); }
        // The wind tears spray off the lip and carries it up and back.
        if (s > 1.9) { float t = s - 2.0; q = lip * vec2(size, 1.0) + vec2(5.5 * size * t, 0.02 + (0.55 + 0.4 * lump) * t * (1.35 - t)); }
        if (s < 0.0) q = vec2(s * (3.0 + 5.0 * lump), 0.0);
        float side = front + q.x;
        vec2 p = vec2(${f1(b.x)}, ${f1(b.z)}) + a * vec2(${f1(b.tx)}, ${f1(b.tz)}) + side * vec2(${f1(-b.tz)}, ${f1(b.tx)});
        float stands = uWave.z * ends * smoothstep(0.0, ${f1(LIP)}, q.x) * (1.0 - smoothstep(${f1(b.shore - 2)}, ${f1(b.shore + 24)}, side));
        float chop = s > 1.9 ? 0.0 : (soft(p * 0.035 + uT * vec2(0.05, 0.03)) - 0.5) * (0.35 + tall * 0.14) * smoothstep(0.0, 2.0, q.x);
        float land = groundAt(p), y = ${f1(WATER_Y)} + tall * q.y + stands + chop - 0.22 * smoothstep(${f1(b.shore + 30)}, ${f1(b.shore + 52)}, side);
        // Its foot stands on the ground, also where the sea has drawn back.
        y = s < 0.0 ? max(land, ${f1(WATER_Y - 3)}) + 0.07 : mix(min(y, land - 0.05), y, smoothstep(0.0, 0.05, s));
        rel = q.y; way = q.x * 0.8 + q.y * tall * 1.1;
        return vec3(p.x, y, p.y);
      }
      void main(){
        float a = position.x, s = position.z, rel, way, no;
        vW = at(a, s, rel, way);
        // Its slope, from two points beside it.
        float e = s > 0.52 || s < 0.0 ? 0.02 : -0.02;
        vec3 n = cross(at(a, s + e, no, no) - vW, at(a + 1.5, s, no, no) - vW) * sign(e);
        vN = n / max(length(n), 1e-5); vWay = way;
        vS = vec4(a, s, smoothstep(${f1(-TAPER)}, 3.0, a) * (1.0 - smoothstep(${f1(b.long - 3)}, ${f1(b.long + TAPER)}, a)), rel);
        vec4 mvPosition = viewMatrix * vec4(vW, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW, vN; varying vec4 vS; varying float vWay; uniform vec4 uWave;
      #include <common>
      #include <fog_pars_fragment>
      ${LIGHT}
      void main(){
        float s = vS.y, big = smoothstep(0.4, 3.0, uWave.y), broken = smoothstep(-0.7, 0.3, uWave.w);
        vec3 v = normalize(cameraPosition - vW), n = normalize(vN); if (dot(n, v) < 0.0) n = -n;
        vec2 g = vW.xz;
        if (s > 1.95) {
          // Spray in long torn hairs.
          float t = s - 2.0, hair = texture2D(uTile, vec2(vS.x * 0.10 + t * 0.10, t * 0.09 - uT * 0.42)).r, dots = texture2D(uTile, vec2(vS.x * 0.42 + t * 0.3, t * 0.30 - uT * 0.9)).r;
          float a = smoothstep(0.42 + t * 0.22, 0.72 + t * 0.2, hair * 0.65 + dots * 0.40) * (1.0 - t) * smoothstep(0.0, 0.05, t) * big * vS.z;
          gl_FragColor = vec4(vec3(0.56,0.64,0.65), a * 0.8 * (1.0 - smoothstep(0.6, 1.3, uWave.w)));
        } else if (s < -0.001) {
          // A thin tongue of foam runs ahead of it over the ground.
          float web = 1.0 - mix(lace(g * 2.6 + uT * 0.2), lace(g * 5.0), 0.4) * 1.45;
          float a = smoothstep(0.55 - (1.0 + s) * 0.55, 0.95 - (1.0 + s) * 0.5, web + 0.12) * (1.0 + s) * big;
          gl_FragColor = vec4(vec3(0.50,0.58,0.59), a * 0.85 * vS.z);
        } else {
          // The water is drawn up the face in long threads, and runs on with the wave behind it.
          vec2 p = vec2(vS.x, vWay - uT * 4.6);
          float a = texture2D(uTile, p * 0.05).r, fine = texture2D(uTile, p * 0.19 + 0.2).r, thread = texture2D(uTile, vec2(vS.x * 0.16, vWay * 0.022 - uT * 0.09)).r;
          float face = 1.0 - smoothstep(0.46, 0.54, s), up = clamp(vS.w, 0.0, 1.1) * big;
          n = normalize(n + vec3(a - 0.5, (fine - 0.5) * 0.4, fine - 0.5) * 0.6 + (thread - 0.5) * 0.5 * vec3(${f1(b.tx)}, 0.0, ${f1(b.tz)}) * face);
          // Nearly black at its foot. The last light shines through where it gets thin below the lip.
          vec3 col = mix(vec3(0.006,0.028,0.034), vec3(0.012,0.066,0.072), smoothstep(0.0, 0.5, up));
          float thin = smoothstep(0.42, 0.98, up) * mix(0.25, 1.0, face);
          col = mix(col, vec3(0.022,0.190,0.170), thin * (0.35 + 0.85 * thread));
          vec3 r = reflect(-v, n); r.y = abs(r.y);
          col = mix(col, mirrored(r), (0.03 + 0.50 * pow(1.0 - max(dot(n, v), 0.0), 4.0)) * mix(1.0, 0.45, face * big));
          float web = 1.0 - mix(lace(p * 2.5), lace(g * 3.7 + 5.0), 0.45) * 1.45;
          float foot = smoothstep(0.10 + a * 0.16, 0.01, s) + smoothstep(1.1, 0.1, vWay) * (1.0 - big), tear = (thread - 0.45) * 0.30 + (a - 0.45) * 0.24;
          // Foam lies along the lip and runs down the face in torn strings. When it breaks, all of it turns white.
          float crest = smoothstep(0.42 - tear, 0.50 - tear * 0.4, s) * smoothstep(0.86, 0.60, s) * big;
          float strings = smoothstep(0.55, 0.72, thread) * face * smoothstep(0.1, 0.5, s) * 0.55 * big;
          float streak = smoothstep(0.46, 0.66, texture2D(uTile, vec2(vS.x * 0.13, vWay * 0.030 - uT * 0.03)).r) * (1.0 - face);
          float much = max(max(foot, crest), max(strings, (0.16 + 0.42 * streak) * mix(0.45, 1.0, broken) * exp(-vWay * 0.020)));
          much = clamp(max(much, broken * smoothstep(0.25, 1.6, uWave.y) * smoothstep(1.05, 0.5, s) * mix(0.42, 1.0, smoothstep(0.05, 0.42, s + tear * 0.6)) * (0.56 + 0.6 * a)), 0.0, 1.0);
          float foam = smoothstep(1.0 - much, 1.34 - much, web + 0.20);
          // On the road it is thinner, and full of small holes.
          foam *= mix(0.35 + 0.65 * smoothstep(0.36, 0.60, texture2D(uTile, g * 0.42).r), 1.0, max(big, min(foot, 1.0)));
          // Lumps with shade below them, and dark below the lip.
          float lump = clamp(0.08 + up * 0.40 + (a - 0.42) * 1.5 + (fine - 0.5) * 1.3, 0.0, 1.0);
          vec3 white = mix(vec3(0.17,0.25,0.275), vec3(0.64,0.71,0.71), lump) + vec3(0.22,0.10,0.02) * max(dot(n, uSun), 0.0);
          col = mix(col, white, foam * 0.94);
          float torn = smoothstep(0.0, 0.6, vWay + (web - 0.45) * 0.9), back = 1.0 - smoothstep(1.40, 1.5, s);
          gl_FragColor = vec4(col, torn * mix(0.92, 1.0, max(foam, big)) * back * smoothstep(0.0, 0.12, vS.z));
        }
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 1.6;
  return {
    mesh,
    set: (since) => {
      const { crest, level } = shapeAt(since);
      mesh.visible = crest > 0.02 || level > 0.02;
      uniforms.uWave.value.set(frontAt(b, since), crest, level, since);
    },
  };
}

/** The blowholes: a wet black hole with a ring around it that everybody can see, water that boils in it, and then the column. */
function blowholes(track: Track, shore: Shore, phone: boolean): { add: THREE.Object3D[]; states: THREE.Vector4[] } {
  const states = shore.holes.map(() => new THREE.Vector4());
  const list = shore.holes.map((h) => ({ x: h.x, y: track.heightAt(h.x, h.z), z: h.z }));
  const uniforms = { uT: clock, uTile: { value: noiseTile() }, uHole: { value: states } };
  const [pos, uv, idx]: number[][] = [[], [], []];
  list.forEach((h, k) => {
    const [n, R] = [28, HOLE.reach + 1.9];
    const from = pos.length / 3;
    for (let j = 0; j <= 4; j++) for (let i = 0; i < n; i++) {
      const [x, z] = [Math.cos((i / n) * Math.PI * 2) * (j / 4), Math.sin((i / n) * Math.PI * 2) * (j / 4)];
      pos.push(h.x + x * R, track.heightAt(h.x + x * R, h.z + z * R) + 0.06, h.z + z * R);
      uv.push(x * R, z * R, k);
      if (j < 4) { const [a, b] = [from + j * n + i, from + j * n + ((i + 1) % n)]; idx.push(a, b, a + n, b, b + n, a + n); }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aIn', new THREE.Float32BufferAttribute(uv, 3));
  geo.setIndex(idx);
  const pool = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -20,
    fog: true, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...uniforms },
    vertexShader: `attribute vec3 aIn; varying vec2 vU; varying vec4 vHole; uniform vec4 uHole[${list.length}];
      #include <fog_pars_vertex>
      void main(){ vU = aIn.xy; vHole = uHole[int(aIn.z + 0.5)]; vec4 mvPosition = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `varying vec2 vU; varying vec4 vHole; uniform float uT; uniform sampler2D uTile;
      #include <common>
      #include <fog_pars_fragment>
      void main(){
        float rough = texture2D(uTile, vU * 0.06).r - 0.5, d = length(vU) + rough * 0.9;
        float lace = texture2D(uTile, vU * 0.10 + uT * vec2(0.03, -0.02)).g * 0.6 + texture2D(uTile, vU * 0.21 - uT * 0.05).g * 0.4;
        // vHole: how much it boils, how hard it blows, and how long ago that was.
        float hole = smoothstep(2.5, 2.1, d), boil = max(vHole.x, vHole.y);
        vec3 col = mix(vec3(0.06,0.085,0.09), vec3(0.005,0.018,0.022), hole);
        col = mix(col, vec3(0.03,0.16,0.17), hole * boil);
        float foam = smoothstep(1.0 - boil * 1.1, 1.25 - boil * 1.1, 1.1 - lace * 1.5) * smoothstep(1.6 + boil * 2.6, 0.6 + boil * 2.0, d);
        // The white ring marks how far it reaches.
        float ring = smoothstep(0.34, 0.16, abs(d - ${f1(HOLE.reach)})) * (0.45 + 0.55 * boil) * smoothstep(0.32, 0.46, texture2D(uTile, vU * 0.13).r);
        float dash = smoothstep(0.30, 0.18, abs(d - 2.75));
        col = mix(col, vec3(0.34,0.40,0.40), dash * 0.75);
        col = mix(col, vec3(0.70,0.78,0.78), clamp(foam + ring, 0.0, 1.0));
        float a = max(max(smoothstep(3.4, 2.6, d) * 0.96, ring), max(foam, smoothstep(${f1(HOLE.reach + 1.4)}, 2.6, d) * 0.55));
        gl_FragColor = vec4(col, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  pool.renderOrder = 1.55;
  // The column is round: three torn coats of water, one in the other, so that it looks the same from every side.
  const coats = new THREE.InstancedBufferGeometry();
  const [round, rows] = phone ? [12, 9] : [20, 16];
  const [cp, ci]: number[][] = [[], []];
  for (let c = 0; c < 3; c++) for (let j = 0; j <= rows; j++) for (let i = 0; i <= round; i++) {
    const k = cp.length / 3;
    cp.push(i / round, j / rows, c);
    if (i < round && j < rows) ci.push(k, k + 1, k + round + 1, k + 1, k + round + 2, k + round + 1);
  }
  coats.setAttribute('position', new THREE.Float32BufferAttribute(cp, 3));
  coats.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((h, i) => [h.x, h.y, h.z, i])), 4));
  coats.setIndex(ci);
  coats.instanceCount = list.length;
  const column = new THREE.Mesh(coats, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms,
    vertexShader: /* glsl */ `attribute vec4 aAt; varying vec3 vP, vN, vV; varying vec2 vHole; uniform float uT; uniform sampler2D uTile; uniform vec4 uHole[${list.length}];
      vec3 at(float turn, float y, float coat, float since){
        // It shoots up at once, stands for a moment, and falls back as rain. The outer coats are lower and wider.
        float tall = 17.0 * min(1.0, since * 3.4) * (1.0 - 0.3 * smoothstep(1.0, 2.0, since)) * (1.0 - coat * 0.16);
        float a = turn * 6.28318;
        vec2 way = vec2(cos(a), sin(a));
        // The noise is read along a circle, so that it closes behind.
        float n = textureLod(uTile, way * 0.055 + vec2(aAt.w * 0.37 + coat * 0.21, y * 0.16 - since * 0.34), 1.0).r - 0.5;
        float fine = textureLod(uTile, way * 0.16 + vec2(coat * 0.4, y * 0.55 - since * 0.9), 0.0).r - 0.5;
        // Wide at the foot, narrow in the middle, and a plume at the top that the wind takes along.
        float wide = (1.25 + 1.9 * exp(-y * 8.0) + 2.3 * smoothstep(0.3, 1.0, y) * smoothstep(0.1, 0.8, since)) * (0.72 + coat * 0.32);
        wide *= max(0.1, 1.0 + n * 1.6 + fine * 0.45) * (1.0 - smoothstep(0.86, 1.0, y) * 0.8);
        vec2 wind = vec2(0.87, -0.5) * y * y * (0.8 + since * 1.6);
        return vec3(way.x * wide + wind.x, y * tall + n * 2.6 * y, way.y * wide + wind.y);
      }
      void main(){
        vec4 hole = uHole[int(aAt.w + 0.5)]; float since = hole.z;
        vec3 p = at(position.x, position.y, position.z, since);
        vN = cross(at(position.x, position.y + 0.04, position.z, since) - p, at(position.x + 0.04, position.y, position.z, since) - p);
        vP = position; vHole = vec2(since, smoothstep(2.3, 1.2, since) * step(0.0, since));
        vec3 w = p + aAt.xyz; vV = cameraPosition - w;
        gl_Position = vHole.y > 0.0 ? projectionMatrix * viewMatrix * vec4(w, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec3 vP, vN, vV; varying vec2 vHole; uniform sampler2D uTile;
      void main(){
        float since = vHole.x, y = vP.y, a = vP.x * 6.28318, far = length(vV);
        vec2 way = vec2(cos(a), sin(a));
        float hair = texture2D(uTile, way * 0.14 + vec2(vP.z * 0.3, y * 0.42 - since * 0.62)).r, drops = texture2D(uTile, way * 0.42 + vec2(vP.z * 0.5, y * 1.5 - since * 1.5)).r;
        float face = abs(dot(normalize(vN + 1e-5), vV / far));
        // Holes tear it open, more of them towards the top and in the outer coats. Its outline is soft.
        float body = hair * 0.62 + drops * 0.52 + 0.17 - vP.z * 0.105 - smoothstep(0.35, 1.0, y) * 0.20 - (1.0 - vHole.y) * 0.4;
        float f = smoothstep(0.40, 0.60, body) * smoothstep(0.12, 0.72, face) * smoothstep(1.0, 0.82, y) * vHole.y;
        vec3 c = mix(vec3(0.24,0.36,0.39), vec3(0.88,0.93,0.92), smoothstep(0.36, 0.72, hair * 0.7 + drops * 0.35 + (face - 0.5) * 0.12));
        gl_FragColor = vec4(c, f * 0.86 * exp(-far * 0.0009));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  column.renderOrder = 3;
  column.frustumCulled = pool.frustumCulled = false;
  return { add: [pool, column], states };
}

/** White water that jumps up where the swell hits the rocks. It is one draw call, and nothing on it has to be moved by hand. */
function spray(track: Track, phone: boolean, r: () => number): THREE.Mesh {
  const list: { x: number; y: number; z: number; size: number }[] = [];
  const { halfX, halfZ } = track.world;
  for (let i = 0; i < 60000 && list.length < (phone ? 110 : 260); i++) {
    const [x, z] = [(r() * 2 - 1) * halfX, (r() * 2 - 1) * halfZ];
    const y = track.heightAt(x, z);
    if (y < 0.6 || y > 2.2 || track.edgeAt(x, z) < 9 || list.some((p) => Math.abs(p.x - x) < 9 && Math.abs(p.z - z) < 9)) continue;
    list.push({ x, y: 1.4, z, size: 4.5 + r() * r() * 9 });
  }
  const mesh = new THREE.Mesh(upright(list, r), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uT: clock, uTile: { value: noiseTile() } }, vertexShader: UPRIGHT(1.5),
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vS, vFar; uniform float uT; uniform sampler2D uTile;
      void main(){
        float t = fract(uT / (4.5 + vS * 4.0) + vS * 17.0) * 3.2;
        if (t > 1.0) discard;
        float up = t * (2.0 - t), y = vU.y / max(up, 0.05), x = (vU.x - 0.5) * 2.0;
        float a = texture2D(uTile, vec2(x * 0.13 + vS, y * 0.12 - t * 0.25)).r, b = texture2D(uTile, vec2(x * 0.34 - vS, y * 0.3 - t * 0.5)).r;
        float body = 1.0 - abs(x) / (0.45 + 0.4 * t) + (a - 0.5) * 2.2 + (b - 0.5) * 1.4 - y * 0.85;
        float f = smoothstep(0.1, 0.8, body) * (1.0 - t) * smoothstep(1.0, 0.8, abs(x)) * smoothstep(1.0, 0.8, vU.y);
        gl_FragColor = vec4(mix(vec3(0.50,0.60,0.62), vec3(0.90,0.94,0.93), b), f * 0.85 * exp(-vFar * 0.0016));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return mesh;
}

/** The sea and all that it does. `timed` gets the time of the race, so the water is where the simulation says that it is. */
export function coastSea(track: Track, ground: THREE.Texture, phone: boolean, r: () => number): { add: THREE.Object3D[]; small: THREE.Object3D[]; timed: (time: number, eye: THREE.Vector3, fx: Particles) => void } {
  const { shore } = track.map;
  const { beaches, holes } = shore!;
  const fronts = beaches.map((b) => new THREE.Vector4(b.shore, b.long, b.shore, 0));
  const waves = beaches.map((b) => breaker(b, ground, track, phone));
  const jets = blowholes(track, shore!, phone);
  const mist = spray(track, phone, r);
  let last = 0;
  return {
    add: [openSea(track, ground, beaches, fronts, phone), ...waves.map((w) => w.mesh), ...jets.add, mist],
    small: [...jets.add, mist],
    timed: (time, eye, fx) => {
      const dt = clamp(time - last, 0, 0.1);
      last = time;
      beaches.forEach((b, i) => {
        const { state, since } = waveAt(b, time);
        const front = state ? frontAt(b, since) : b.shore;
        fronts[i].x = front;
        waves[i].set(state ? since : -99);
        const mid = v3(b.x + b.tx * b.long / 2, 0, b.z + b.tz * b.long / 2);
        if (!state || since < -2 || since > 1.6 || Math.hypot(eye.x - mid.x, eye.z - mid.z) > b.long / 2 + 120) return;
        // Spray flies off the crest, and up from the road where the wave falls onto it.
        const near = clamp((eye.x - b.x) * b.tx + (eye.z - b.z) * b.tz, 0, b.long);
        for (let n = Math.floor(dt * (phone ? 90 : 260) * (since > -0.3 ? 1.6 : 0.7) + Math.random()); n > 0; n--) {
          const a = clamp(near + (Math.random() - 0.35) * 150, 0, b.long);
          const side = front + 1 + Math.random() * 2.5;
          const y = WATER_Y + shapeAt(since).crest * (0.6 + Math.random() * 0.5) + (since > 0 ? 1 : 0);
          const on = 4 + Math.random() * 7;
          const at = v3(b.x + b.tx * a - b.tz * side, y, b.z + b.tz * a + b.tx * side);
          const go = v3(b.tz * on, 2.5 + Math.random() * 5, -b.tx * on);
          if (n % 3) fx.emit(at, go, { kind: 'drop', colour: '#eef7f8', size: 0.24, life: 1, alpha: 0.95, gravity: 12, grow: 0, spread: 2, sun: 0.7 });
          else fx.emit(at, go, { colour: '#e4eef0', size: 1.8, life: 0.9, alpha: 0.6, gravity: 6, grow: 2.4, spread: 1.5, sun: 0.6 });
        }
      });
      holes.forEach((h, i) => {
        const { state, since } = holeAt(h, time);
        // The water falls back for a moment after it has stopped blowing.
        const ago = since > 0 ? since : since + HOLE.every;
        jets.states[i].set(state === 1 ? smoothstep(-HOLE.warn, -0.4, since) : 0, state === 2 ? 1 : 0, ago, 0);
        if (ago > HOLE.lasts || Math.hypot(eye.x - h.x, eye.z - h.z) > 160) return;
        const y = track.heightAt(h.x, h.z);
        for (let n = Math.floor(dt * (phone ? 50 : 130) + Math.random()); n > 0; n--) {
          const a = Math.random() * 6.283;
          fx.emit(v3(h.x + Math.cos(a), y + 1, h.z + Math.sin(a)), v3(Math.cos(a) * 4, 12 + Math.random() * 7, Math.sin(a) * 4), { kind: 'drop', colour: '#eef7f8', size: 0.22, life: 1.7, alpha: 0.95, gravity: 13, grow: 0, spread: 2, sun: 0.7 });
        }
      });
    },
  };
}
