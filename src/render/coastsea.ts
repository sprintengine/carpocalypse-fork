import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../sim/noise';
import { frontAt, HOLE, holeAt, WAVE, waveAt, type Beach, type Shore } from '../sim/surf';
import { WATER_Y, type Track } from '../sim/track';
import { v3 } from '../sim/vec';
import type { Particles } from './fx';
import { clock, upright, UPRIGHT } from './hell';
import { noiseTile, SUN_DIR } from './rock';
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
      ${groundGlsl(track.world)}${LIGHT}
      float wave(vec2 p){ return texture2D(uTile, p * 0.021 + uT * vec2(0.010, 0.006)).r + 0.5 * texture2D(uTile, p * 0.057 - uT * vec2(0.012, -0.015)).r + 0.22 * texture2D(uTile, p * 0.17 + uT * vec2(-0.03, 0.02)).r; }
      void main(){
        vec2 p = vW.xz;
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

/** How a wave stands at a moment: how high its crest is above the water around it, how high the water stands on the road, and how much of it is torn to foam. */
function shapeOf(since: number): { crest: number; level: number; white: number } {
  const rise = smoothstep(-WAVE.warn + 0.6, -0.9, since);
  const falls = 1 - smoothstep(0.1, 1.1, since);
  const leaves = 1 - smoothstep(WAVE.lasts - 1.6, WAVE.lasts, since);
  return { crest: 3.7 * rise * lerp(0.26, 1, falls) * leaves, level: lerp(0, 1.75, smoothstep(-0.7, 0.45, since)) * leaves, white: smoothstep(-2.4, -0.2, since) };
}

/** One wave on its stretch of road. It is a sheet of water whose corners the graphics card moves, and it is only drawn while there is something to see. */
function breaker(b: Beach, ground: THREE.Texture, track: Track, phone: boolean): { mesh: THREE.Mesh; set: (front: number, since: number) => void } {
  const long = b.long + TAPER * 2;
  const [cols, rows] = [Math.round(long / (phone ? 7 : 4)), phone ? 16 : 24];
  const [pos, idx]: number[][] = [[], []];
  for (let i = 0; i <= cols; i++) for (let j = 0; j <= rows; j++) {
    // Along the road, and from the front of the water back out to the sea, with most rows at the front.
    pos.push((i / cols) * long - TAPER, 0, (j / rows) ** 2.2);
    if (i < cols && j < rows) { const k = i * (rows + 1) + j; idx.push(k, k + rows + 1, k + 1, k + 1, k + rows + 1, k + rows + 2); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const mid = b.long / 2;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(b.x + b.tx * mid - b.tz * 20, 4, b.z + b.tz * mid + b.tx * 20), long / 2 + 45);
  const uniforms = {
    ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT: clock, uTile: { value: noiseTile() }, uSun: { value: SUN_DIR }, uGround: { value: ground },
    /** Where the front is, its height, how high the water stands behind it, and how white it is. */
    uWave: { value: new THREE.Vector4() },
  };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    fog: true, transparent: true, side: THREE.DoubleSide, uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vW; varying vec4 vS; uniform float uT; uniform vec4 uWave; uniform sampler2D uTile;
      #include <fog_pars_vertex>
      ${groundGlsl(track.world)}
      void main(){
        float a = position.x, ends = smoothstep(${f1(-TAPER)}, 3.0, a) * (1.0 - smoothstep(${f1(b.long - 3)}, ${f1(b.long + TAPER)}, a));
        // The front is not a straight line: some parts of it run ahead.
        float ragged = (textureLod(uTile, vec2(a * 0.011, uT * 0.010), 0.0).r - 0.5) * 5.0 + (textureLod(uTile, vec2(a * 0.05, 0.3 + uT * 0.02), 0.0).r - 0.5) * 2.2;
        float front = mix(${f1(b.shore + 6)}, uWave.x + max(ragged, -1.4), ends);
        float q = position.z * (${f1(b.shore + 52)} - front), side = front + q;
        vec2 p = vec2(${f1(b.x)}, ${f1(b.z)}) + a * vec2(${f1(b.tx)}, ${f1(b.tz)}) + side * vec2(${f1(-b.tz)}, ${f1(b.tx)});
        float tall = uWave.y * ends * (0.80 + 0.45 * textureLod(uTile, vec2(a * 0.018, 0.7 + uT * 0.012), 0.0).r);
        // A steep face, a crest that leans over it, and a long back.
        float crest = tall * (q < 2.6 ? pow(q / 2.6, 0.55) : exp(-(q - 2.6) / 7.5));
        float stands = uWave.z * ends * smoothstep(0.0, 1.6, q) * (1.0 - smoothstep(${f1(b.shore - 2)}, ${f1(b.shore + 24)}, side));
        float chop = (textureLod(uTile, p * 0.035 + uT * vec2(0.05, 0.03), 0.0).r - 0.5) * (0.35 + tall * 0.25) * smoothstep(0.0, 2.0, q);
        float y = ${f1(WATER_Y)} + crest + stands + chop - 0.22 * smoothstep(${f1(b.shore + 30)}, ${f1(b.shore + 52)}, side);
        y = mix(min(y, max(groundAt(p), ${f1(WATER_Y - 3)}) - 0.05), y, smoothstep(0.0, 0.7, q));
        vW = vec3(p.x, y, p.y); vS = vec4(a, q, ends, crest / max(uWave.y, 0.2));
        vec4 mvPosition = viewMatrix * vec4(vW, 1.0); gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vW; varying vec4 vS; uniform vec4 uWave;
      #include <common>
      #include <fog_pars_fragment>
      ${LIGHT}
      void main(){
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW))); if (n.y < 0.0) n = -n;
        vec3 v = normalize(cameraPosition - vW);
        // The pattern runs up the face and then along with the water. Height counts as way too, or it would stretch on the steep face.
        float way = vS.y + vW.y * 1.1;
        vec2 p = vec2(vS.x, way - uT * 4.2 * uWave.w), g = vW.xz;
        float a = texture2D(uTile, p * 0.05).r, fine = texture2D(uTile, p * 0.19 + 0.2).r;
        n = normalize(n + vec3(a - 0.5, (fine - 0.5) * 0.5, fine - 0.5) * 0.9);
        // The wall is dark at its foot. Light shines through where it gets thin below the crest.
        float up = smoothstep(0.12, 1.0, vS.w) * smoothstep(0.2, 2.6, uWave.y), face = smoothstep(3.6, 2.2, vS.y);
        vec3 col = mix(vec3(0.010,0.052,0.062), vec3(0.050,0.250,0.225), up * up * (0.35 + 0.65 * face));
        vec3 r = reflect(-v, n); r.y = abs(r.y);
        col = mix(col, mirrored(r), 0.03 + 0.55 * pow(1.0 - max(dot(n, v), 0.0), 4.0));
        float bubbles = 1.0 - mix(lace(p * 2.5), lace(g * 3.7 + 5.0), 0.45) * 1.45;
        // Foam lies thick at the foot and on the crest, runs down the face in tongues, and stays in long streaks behind the wave.
        float tongue = texture2D(uTile, vec2(vS.x * 0.055, vS.y * 0.05 + uT * 0.05)).r;
        float foot = smoothstep(1.5 + tongue, 0.15, vS.y), top = smoothstep(0.98 - tongue * 0.42 * (0.4 + uWave.w), 1.0, vS.w) * smoothstep(7.0, 3.0, vS.y);
        float streak = smoothstep(0.46, 0.66, texture2D(uTile, vec2(vS.x * 0.13, vS.y * 0.030 - uT * 0.03)).r);
        float much = clamp(max(max(foot, top) * (0.55 + 0.45 * uWave.w), (0.16 + 0.42 * streak) * uWave.w * exp(-vS.y * 0.022)), 0.0, 1.0);
        float foam = smoothstep(1.0 - much, 1.34 - much, bubbles + 0.20);
        // On the road it is thinner, and full of small holes.
        foam *= mix(0.35 + 0.65 * smoothstep(0.36, 0.60, texture2D(uTile, g * 0.42).r), 1.0, max(face * up, foot));
        // Lumps with shade below them make it stand up like a wall.
        float lump = clamp(0.10 + vS.w * 0.42 + (a - 0.42) * 1.5 + (fine - 0.5) * 1.3, 0.0, 1.0);
        vec3 white = mix(vec3(0.20,0.295,0.315), vec3(0.66,0.73,0.73), lump);
        white += vec3(0.22,0.10,0.02) * max(dot(n, uSun), 0.0);
        col = mix(col, white, foam * 0.94);
        float torn = smoothstep(0.0, 1.1, vS.y + (bubbles - 0.45) * 1.8);
        float back = 1.0 - smoothstep(0.86, 1.0, vS.y / 60.0);
        gl_FragColor = vec4(col, torn * mix(0.90, 1.0, foam) * back * smoothstep(0.0, 0.12, vS.z));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }));
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 1.6;
  return {
    mesh,
    set: (front, since) => {
      const { crest, level, white } = shapeOf(since);
      mesh.visible = crest > 0.02 || level > 0.02;
      uniforms.uWave.value.set(front, crest, level, white);
    },
  };
}

/** The blowholes: a wet black hole with a ring around it that everybody can see, water that boils in it, and then the column. */
function blowholes(track: Track, shore: Shore): { add: THREE.Object3D[]; states: THREE.Vector4[] } {
  const states = shore.holes.map(() => new THREE.Vector4());
  const list = shore.holes.map((h) => ({ x: h.x, y: track.heightAt(h.x, h.z), z: h.z, size: 22 }));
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
  const jets = upright(list, () => 0);
  jets.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from(list, (_, i) => i), 1));
  const column = new THREE.Mesh(jets, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms, vertexShader: UPRIGHT(0.72),
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vS, vFar; uniform float uT; uniform sampler2D uTile; uniform vec4 uHole[${list.length}];
      void main(){
        vec4 hole = uHole[int(vS + 0.5)];
        // It shoots up at once, stands for a moment, and falls back as rain.
        float since = hole.z, up = min(1.0, since * 3.4) * (1.0 - 0.25 * smoothstep(1.0, 2.0, since)), gone = smoothstep(2.3, 1.1, since) * step(0.0, since);
        float y = vU.y / max(up, 0.02), x = (vU.x - 0.5) * 2.0;
        float a = texture2D(uTile, vec2(x * 0.11 + vS * 0.3, y * 0.10 - since * 0.42)).r, b = texture2D(uTile, vec2(x * 0.31 - vS * 0.2, y * 0.26 - since * 0.75)).r;
        // Wide at the foot, narrow in the middle, and a plume at the top.
        float wide = 0.34 + 0.40 * exp(-y * 7.0) + 0.42 * smoothstep(0.35, 1.0, y) * smoothstep(0.1, 0.8, since);
        float body = 1.0 - abs(x) / wide + (a - 0.5) * 1.7 + (b - 0.5) * 1.1 - smoothstep(0.78, 1.0, y) * 1.2;
        float f = smoothstep(0.05, 0.75, body) * step(y, 1.0) * gone * step(0.001, hole.y + step(since, 2.3));
        // Small spouts jump up while it boils.
        float spit = smoothstep(0.16, 0.0, vU.y + (a - 0.5) * 0.14) * smoothstep(0.30, 0.05, abs(x + (b - 0.5) * 0.3)) * hole.x * (0.6 + 0.4 * sin(uT * 17.0 + vS * 3.0));
        f = max(f, spit * 0.9);
        vec3 c = mix(vec3(0.40,0.52,0.54), vec3(0.93,0.97,0.96), smoothstep(0.1, 0.9, body * 0.6 + b * 0.5 + (0.5 - vU.x) * 0.2));
        gl_FragColor = vec4(c, f * 0.95 * exp(-vFar * 0.0009));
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
  const jets = blowholes(track, shore!);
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
        waves[i].set(front, state ? since : -99);
        const mid = v3(b.x + b.tx * b.long / 2, 0, b.z + b.tz * b.long / 2);
        if (!state || since < -2 || since > 1.6 || Math.hypot(eye.x - mid.x, eye.z - mid.z) > b.long / 2 + 120) return;
        // Spray flies off the crest, and up from the road where the wave falls onto it.
        const near = clamp((eye.x - b.x) * b.tx + (eye.z - b.z) * b.tz, 0, b.long);
        for (let n = Math.floor(dt * (phone ? 90 : 260) * (since > -0.3 ? 1.6 : 0.7) + Math.random()); n > 0; n--) {
          const a = clamp(near + (Math.random() - 0.35) * 150, 0, b.long);
          const side = front + 1 + Math.random() * 2.5;
          const y = WATER_Y + shapeOf(since).crest * (0.6 + Math.random() * 0.4) + (since > 0 ? 1 : 0);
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
