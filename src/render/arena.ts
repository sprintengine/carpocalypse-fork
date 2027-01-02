import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TEAMS, TIDE, tideAt, VENT, ventAt, type Arena, type Block } from '../sim/arena';
import { rng } from '../sim/noise';
import type { Track } from '../sim/track';
import { clock, GLOWING, HEAT_GLSL, upright, UPRIGHT } from './hell';
import { thinIce } from './frost';
import { springs } from './gulch';
import { BASALT_GLSL, noiseTile, rockGlsl } from './rock';
import { surfaces } from './surface';

/** The iron of the forts and of the ramps: dark sheets with rust that runs down them. `aPaint` is a glowing colour, or stripes when it is below zero. */
function iron(flat: boolean, cold: boolean): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: cold ? 0.1 : 0.55, polygonOffset: flat, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  m.customProgramCacheKey = () => `iron${flat}${cold}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aPaint; attribute vec2 aSheet; varying vec3 vW, vPaint; varying vec2 vSheet; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vPaint = aPaint; vSheet = aSheet; vUp = normal.y;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW, vPaint; varying vec2 vSheet; varying float vUp; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        vec2 wall = vec2(vW.x + vW.z, vW.y);
        float n1 = texture2D(uTile, ${flat ? 'vW.xz * 0.045' : 'wall * vec2(0.09, 0.022)'}).r, n2 = texture2D(uTile, ${flat ? 'vW.xz * 0.19' : 'wall * 0.17'}).r;
        float rust = smoothstep(0.44, 0.60, n1 * 0.65 + n2 * 0.35);
        ${cold ? /* glsl */ `
        // In the cold it is wood, with snow that has blown against it.
        diffuseColor.rgb = mix(vec3(0.20, 0.095, 0.042), vec3(0.34, 0.175, 0.080), n2) * (0.35 + diffuseColor.r * 9.0) * (0.75 + 0.5 * n1);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.86, 0.95), ${flat ? 'smoothstep(0.42, 0.56, n1 * 0.65 + n2 * 0.35) * 0.85' : 'max(smoothstep(0.45, 0.9, vUp), rust * 0.35)'});` : 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.24, 0.085, 0.028) * (0.6 + n2 * 0.9), rust * 0.8) * (0.72 + 0.56 * n2);'}
        ${flat ? /* glsl */ `
        // Seams and bolts between the sheets.
        vec2 sheet = abs(fract(vSheet / 3.0) - 0.5) * 3.0;
        float seam = smoothstep(1.44, 1.48, max(sheet.x, sheet.y));
        float bolt = 1.0 - smoothstep(0.07, 0.10, length(vec2(min(abs(sheet.x - 1.3), 9.0), mod(sheet.y + 0.25, 0.5) - 0.25)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012), seam) + bolt * 0.10;
        if (vPaint.x < -0.5) {
          float bar = smoothstep(0.47, 0.50, abs(fract((vSheet.x + vSheet.y) / 3.0) - 0.5) * 2.0);
          diffuseColor.rgb = mix(mix(${cold ? 'vec3(0.86, 0.90, 0.95), vec3(0.80, 0.035, 0.022)' : 'vec3(0.022, 0.020, 0.020), vec3(0.95, 0.47, 0.012)'}, bar), diffuseColor.rgb, smoothstep(0.52, 0.62, n2) * 0.7);
        }` : ''}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.42, 0.92, rust);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - rust * 0.9;')
      .replace('#include <emissivemap_fragment>', '// Lava lights the iron from below.\ntotalEmissiveRadiance += max(vPaint, 0.0) * 1.7' + (cold ? ';' : ' + diffuseColor.rgb * vec3(1.0, 0.36, 0.09) * 0.55;'));
  };
  return m;
}

type Colour = [number, number, number];
const rgb = (c: string): Colour => new THREE.Color(c).toArray() as Colour;

/** Gives a shape one colour and one glow, so that many can be drawn at once. */
function painted(geo: THREE.BufferGeometry, colour: string, glow: Colour = [0, 0, 0]): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count;
  const fill = (c: Colour): THREE.Float32BufferAttribute => new THREE.Float32BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => c[i % 3]), 3);
  g.setAttribute('color', fill(rgb(colour)));
  g.setAttribute('aPaint', fill(glow));
  g.setAttribute('aSheet', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  g.deleteAttribute('uv');
  return g;
}

/** Where a block stands. It is tilted first and turned after that, as its collider is. */
const placed = (b: Block): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(b.tilt ?? 0, b.yaw, 0, 'YXZ')).setPosition(b.x, b.y, b.z);

/** Walls of iron sheets between thick posts, with a light along the top in the colour of the team that lives there. */
function walls(arena: Arena): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const b of arena.blocks) {
    if (b.look !== 'metal') continue;
    const at = placed(b);
    const [w, h, d] = b.size;
    const add = (size: Colour, pos: Colour, colour: string, glow?: Colour): void => void parts.push(painted(new THREE.BoxGeometry(...size).translate(...pos).applyMatrix4(at), colour, glow));
    const team = arena.bases.findIndex((q) => Math.hypot(q.x - b.x, q.z - b.z) < q.radius + 4);
    add([w * 2, h * 2, d * 1.2], [0, 0, 0], '#4b4440');
    // Beams along both sides, and posts that stand out a little.
    for (const y of [-h * 0.35, h * 0.55]) add([w * 2, 0.36, d * 2], [0, y, 0], '#6b4a34');
    const posts = Math.max(1, Math.round((w * 2) / 7));
    for (let i = 0; i <= posts; i++) add([0.7, h * 2 + 0.5, d * 2 + 0.3], [(i / posts) * (w * 2 - 0.7) - w + 0.35, 0.1, 0], '#7a5238');
    add([w * 2, 0.24, d * 1.7], [0, h + 0.1, 0], '#2a2422', team < 0 ? [0.5, 0.17, 0.02] : rgb(TEAMS[team].colour));
  }
  const mesh = new THREE.Mesh(mergeGeometries(parts), iron(false, arena.look === 'ice'));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** The big ramps over the lava: one thick sheet on beams, with stripes at the lip. */
function leaps(arena: Arena): THREE.Mesh {
  const parts = arena.blocks.filter((b) => b.look === 'ramp').flatMap((b) => {
    const [w, h, d] = b.size;
    const top = painted(new THREE.BoxGeometry(w * 2, h * 2, d * 2, 1, 1, Math.ceil(d)), '#4b423c');
    const [p, paint, sheet] = [top.attributes.position, top.attributes.aPaint, top.attributes.aSheet];
    for (let i = 0; i < p.count; i += 3) for (let k = i; k < i + 3; k++) {
      sheet.setXY(k, p.getX(k), p.getZ(k));
      // A whole triangle is striped or not.
      if ((p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3 > d - 3) paint.setXYZ(k, -1, -1, -1);
    }
    // The short piece at the lip needs no beams.
    const under = (d < 2 ? [] : [-0.8, 0, 0.8]).map((x) => painted(new THREE.BoxGeometry(0.5, 1.4, d * 1.1).translate(x * w, -0.9, d * 0.42), '#6b4a34'));
    return [top, ...under].map((g) => g.applyMatrix4(placed(b)));
  });
  const mesh = new THREE.Mesh(mergeGeometries(parts), iron(true, arena.look === 'ice'));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Iron sheets on the ground: the floors of the forts, and every ramp that stands on its own, with stripes at its lip. */
function sheets(track: Track, arena: Arena): THREE.Mesh {
  const [pos, col, paint, sheet]: number[][] = [[], [], [], []];
  /** Lays a grid over the ground. `at` gives the place of a point, and `tint` its glow. */
  const lay = (nu: number, nv: number, at: (u: number, v: number) => [x: number, z: number, a: number, b: number], tint: (u: number, v: number) => Colour): void => {
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      for (const [p, q] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) {
        const [x, z, a, b] = at((i + p) / nu, (j + q) / nv);
        pos.push(x, track.heightAt(x, z) + 0.06, z);
        col.push(0.075, 0.062, 0.056);
        paint.push(...tint((i + 0.5) / nu, (j + 0.5) / nv));
        sheet.push(a, b);
      }
    }
  };
  arena.bases.forEach((b, team) => {
    const glow = rgb(TEAMS[team].colour).map((c) => c * 0.35) as Colour;
    lay(24, 72, (u, v) => {
      const [r, a] = [u * (b.radius - 2.4), -v * Math.PI * 2];
      const [x, z] = [r * Math.cos(a), r * Math.sin(a)];
      return [b.x + x, b.z + z, x, z];
    }, (u) => (u > 0.24 && u < 0.28 ? glow : [0, 0, 0]));
  });
  for (const r of arena.ramps) {
    const [c, s] = [Math.cos(r.yaw), Math.sin(r.yaw)];
    const n = Math.round(r.long);
    lay(n, 12, (u, v) => {
      const [a, b] = [u * (r.long - 0.2), (v * 2 - 1) * r.half];
      return [r.x + a * c + b * s, r.z - a * s + b * c, a, b];
    }, (u) => (u > 1 - 3 / r.long ? [-1, -1, -1] : [0, 0, 0]));
  }
  const geo = new THREE.BufferGeometry();
  for (const [name, list, size] of [['position', pos, 3], ['color', col, 3], ['aPaint', paint, 3], ['aSheet', sheet, 2]] as const) geo.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
  geo.computeVertexNormals();
  const mat = iron(true, arena.look === 'ice');
  mat.side = THREE.DoubleSide;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

/** The roof of the caves: rough slabs of black rock with cracks that glow and light the road below. */
function roofs(arena: Arena): THREE.Mesh | null {
  const r = rng(12);
  const parts = arena.blocks.filter((b) => b.look === 'roof').map((b) => {
    const [w, h, d] = b.size;
    const g = new THREE.BoxGeometry(w * 2, h * 2, d * 2, 4, 2, 14);
    const p = g.attributes.position;
    const seed = r() * 9;
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      // It hangs down in lumps, and lower towards the walls, so that it looks like a vault.
      const lump = Math.sin(x * 1.3 + z * 0.8 + seed) * Math.sin(z * 0.55 - x * 0.4 + seed * 2) * 0.6;
      p.setY(i, y + (y < 0 ? lump - Math.max(0, Math.abs(z) - 6) ** 2 * 0.05 : lump * 1.5));
    }
    g.deleteAttribute('uv');
    return g.applyMatrix4(placed(b)).toNonIndexed();
  });
  if (!parts.length) return null;
  const geo = mergeGeometries(parts);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.92 });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uT: clock, uTile: { value: noiseTile() }, uSurface: { value: surfaces().form }, uHue: { value: surfaces().hue } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vW, vN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vN = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vW, vN; uniform float uT;\n${rockGlsl()}${BASALT_GLSL}${HEAT_GLSL}`)
      .replace('#include <color_fragment>', /* glsl */ `
        float hgt; vec3 bend; vec3 wn = normalize(vN);
        diffuseColor.rgb = pow(max(basalt(vW, wn, length(vViewPosition), hgt, bend), 0.0), vec3(1.45));
        vec2 q = vW.xz * 0.10 + (vec2(fb(vW.xz * 0.6), fb(vW.xz * 0.6 + 11.0)) - 0.5) * 0.8;
        float crack = (1.0 - smoothstep(0.01, 0.07, stones(q).x)) * smoothstep(0.40, 0.55, fb(vW.xz * 0.12 + 4.0));
        vec3 fire = heat(crack * (0.82 + 0.14 * sin(uT * 1.3 + vW.x * 0.2))) * step(0.02, crack) * smoothstep(-0.2, -0.5, wn.y);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += fire + diffuseColor.rgb * vec3(1.0, 0.32, 0.07) * (0.9 - 0.7 * wn.y);');
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

/** Lava that swells over the paths beside the bridges, and cracks that glow in them before it comes. */
function tide(track: Track, arena: Arena): { add: THREE.Object3D[]; tick: (time: number) => void } {
  const [low, high] = [arena.flood - 2.2, arena.flood];
  const shape = (y: ((x: number, z: number) => number) | null): THREE.BufferGeometry => {
    const [pos, edge]: number[][] = [[], []];
    for (const [ax, az, bx, bz, half] of arena.floods) {
      const long = Math.hypot(bx - ax, bz - az);
      const [tx, tz] = [(bx - ax) / long, (bz - az) / long];
      const [nu, nv] = [Math.ceil(long / 1.5), 14];
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
        for (const [p, q] of [[0, 0], [0, 1], [1, 0], [1, 0], [0, 1], [1, 1]]) {
          const [a, s] = [((i + p) / nu) * long, (((j + q) / nv) * 2 - 1) * half];
          const [x, z] = [ax + tx * a - tz * s, az + tz * a + tx * s];
          pos.push(x, y ? y(x, z) : 0, z);
          edge.push(s / half);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
    return g;
  };
  const uniforms = { uT: clock, uTile: { value: noiseTile() }, uLevel: { value: 0 }, uWarn: { value: 0 } };
  const vertex = (body: string): string => `attribute float aEdge; uniform float uLevel; varying vec3 vW; varying float vE;
    void main(){ vE = aEdge; vec3 p = position; ${body} vW = p; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`;
  const lava = new THREE.Mesh(shape(null), new THREE.ShaderMaterial({
    uniforms, side: THREE.DoubleSide, vertexShader: vertex(`p.y = mix(${low.toFixed(2)}, ${high.toFixed(2)}, uLevel) - pow(abs(aEdge), 4.0) * 2.4;`),
    fragmentShader: /* glsl */ `varying vec3 vW; varying float vE; uniform float uT; uniform sampler2D uTile;${HEAT_GLSL}
      void main(){
        vec2 p = vW.xz + vec2(uT * 1.1, uT * 0.7);
        float a = texture2D(uTile, p / 46.0).r, b = texture2D(uTile, p / 13.0 - uT * 0.01).r;
        float crack = 1.0 - smoothstep(0.0, 0.12, texture2D(uTile, p / 150.0 + (a - 0.5) * 0.08).g);
        gl_FragColor = vec4(heat(clamp(0.42 + (a - 0.5) * 0.9 + (b - 0.5) * 0.7 + crack * 0.4, 0.05, 1.0)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  const glow = new THREE.Mesh(shape((x, z) => track.heightAt(x, z) + 0.07), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, ...GLOWING, vertexShader: vertex(''),
    fragmentShader: /* glsl */ `varying vec3 vW; varying float vE; uniform float uT, uWarn; uniform sampler2D uTile;${HEAT_GLSL}
      void main(){
        vec2 p = vW.xz; float n = texture2D(uTile, p / 20.0).r;
        float crack = 1.0 - smoothstep(0.0, 0.05 + 0.10 * uWarn, texture2D(uTile, p / 42.0 + (n - 0.5) * 0.08).g);
        // A few cracks always glow, so that people can see what this path does.
        float h = crack * (0.45 + 0.5 * uWarn) + uWarn * (0.25 + 0.25 * n) * (0.6 + 0.4 * sin(uT * 9.0));
        gl_FragColor = vec4(heat(clamp(h, 0.0, 1.0)) * smoothstep(0.05, 0.3, h) * smoothstep(1.0, 0.7, abs(vE)) * (0.5 + 0.7 * uWarn), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  glow.renderOrder = 1;
  return {
    add: [lava, glow],
    tick: (time) => {
      const t = ((time % TIDE.every) + TIDE.every) % TIDE.every;
      const [came, warned] = [t - (TIDE.every - TIDE.lasts), t - (TIDE.every - TIDE.lasts - TIDE.warn)];
      uniforms.uWarn.value = tideAt(time) ? Math.min(1, warned / 0.6) : 0;
      // It rises in half a second, just before it burns anybody, and sinks a little slower.
      uniforms.uLevel.value = came > -0.5 ? Math.min(1, (came + 0.5) * 2) : Math.max(0, 1 - t / 1.2);
      lava.visible = uniforms.uLevel.value > 0.01;
    },
  };
}

/** Holes that hiss, glow, and then blow a column of fire into the air. */
function vents(track: Track, arena: Arena): { add: THREE.Object3D[]; tick: (time: number) => void } {
  const { look } = arena;
  const add: THREE.Object3D[] = [];
  const ticks = arena.vents.map((v, i) => {
    const y = track.heightAt(v.x, v.z);
    const own = { uT: clock, uTile: { value: noiseTile() }, uPower: { value: 0 } };
    const ring = new THREE.RingGeometry(0.01, v.radius + 1.2, 40, 6).rotateX(-Math.PI / 2).translate(v.x, 0, v.z);
    const p = ring.attributes.position;
    for (let k = 0; k < p.count; k++) p.setY(k, track.heightAt(p.getX(k), p.getZ(k)) + 0.08);
    add.push(new THREE.Mesh(ring, new THREE.ShaderMaterial({
      uniforms: { ...own, uAt: { value: new THREE.Vector3(v.x, v.radius, v.z) } }, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8,
      vertexShader: 'varying vec3 vW; void main(){ vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `varying vec3 vW; uniform vec3 uAt; uniform float uT, uPower; uniform sampler2D uTile;${HEAT_GLSL}
        void main(){
          vec2 p = vW.xz - uAt.xz; float n = texture2D(uTile, vW.xz / 17.0).r, m = texture2D(uTile, vW.xz / 6.0).r;
          float d = length(p) / uAt.y + (n - 0.5) * 0.22;
          // Cracks run from the hot middle to a burnt edge. In the sand it is a pit, and the sun falls on the far side of it.
          float crack = 1.0 - smoothstep(0.0, 0.10, texture2D(uTile, vW.xz / 34.0).g + d * 0.03);
          float h = smoothstep(0.75, 0.0, d) * (0.45 + 0.55 * uPower) + crack * smoothstep(1.1, 0.4, d) * (0.5 + 0.4 * uPower) + (m - 0.5) * 0.2;
          vec3 c = ${look === 'ice' ? 'mix(vec3(0.75, 0.88, 0.96), vec3(0.01, 0.16, 0.24), smoothstep(0.2, 0.6, h))' : look ? 'mix(vec3(0.42, 0.19, 0.10), vec3(0.035, 0.014, 0.010), smoothstep(0.25, 0.8, h)) * (0.7 + 0.6 * m) * (1.0 + dot(normalize(p + 1e-4), vec2(0.80, -0.60)) * 0.75 * smoothstep(0.35, 0.72, d) * smoothstep(1.05, 0.85, d))' : 'heat(clamp(h, 0.0, 1.0))'};
          gl_FragColor = vec4(c, smoothstep(1.12, 0.85, d));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })));
    const jet = new THREE.Mesh(upright([{ x: v.x, y: y - 0.3, z: v.z, size: 17 }], rng(i + 3)), new THREE.ShaderMaterial({
      uniforms: own, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...(look ? {} : GLOWING), vertexShader: UPRIGHT(0.7),
      fragmentShader: /* glsl */ `varying vec2 vU; varying float vS, vFar; uniform float uT, uPower; uniform sampler2D uTile;
        void main(){
          float y = vU.y / max(uPower, 0.02), x = (vU.x - 0.5) * 2.0;
          float a = texture2D(uTile, vec2(x * 0.09 + vS, vU.y * 0.10 - uT * 0.35)).r, b = texture2D(uTile, vec2(x * 0.25 - vS, vU.y * 0.22 - uT * 0.6)).r;
          float f = smoothstep(0.0, 0.7, 1.0 - abs(x) / (0.34 + y * 0.35) + (a - 0.5) * 1.8 + (b - 0.5) * 1.2 - y * 0.5) * smoothstep(1.0, 0.7, y) * smoothstep(1.0, 0.8, abs(x));${look === 'sand' ? '\n          // Sand hangs in the air as a cloud without edges.\n          f *= smoothstep(0.0, 0.05 + 0.3 * (1.0 - uPower), y) * smoothstep(0.75, 0.15, abs(x) + (a - 0.5) * 0.6);' : ''}
          gl_FragColor = ${look === 'ice' ? 'vec4(mix(vec3(0.45, 0.68, 0.85), vec3(0.95), f), f * 0.85)' : look ? 'vec4(mix(vec3(0.46, 0.20, 0.10), vec3(1.0, 0.68, 0.40), clamp(0.25 + f * 0.5 + (a - 0.5) * 1.6 - x * 0.18, 0.0, 1.0)), f * 0.92)' : 'vec4(mix(vec3(1.0, 0.15, 0.01), vec3(1.6, 0.8, 0.1), f) * f, 1.0)'};
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    jet.frustumCulled = false;
    jet.renderOrder = 2;
    add.push(jet);
    return (time: number) => {
      const now = ventAt(v, time);
      const t = (((time - v.at) % VENT.every) + VENT.every) % VENT.every;
      const after = Math.max(0, 1 - (t - VENT.lasts) / 0.7);
      own.uPower.value = now === 2 ? 1 : now === 1 ? 0.12 + 0.1 * Math.random() : t < 3 ? after : 0;
      jet.visible = own.uPower.value > 0.01;
    };
  });
  return { add, tick: (time) => ticks.forEach((f) => f(time)) };
}

/** Everything that stands in an arena. `tick` takes the time of the race, because the lava and the vents follow that clock. */
export function buildArena(track: Track, arena: Arena): { group: THREE.Group; tick: (time: number) => void } {
  const group = new THREE.Group();
  // Only its ramps stand in the test yard and in the harbour, and yard.ts and harbourworks.ts draw the rest.
  if (arena.look === 'yard' || arena.look === 'harbour') return { group: group.add(sheets(track, { ...arena, bases: [] as unknown as Arena['bases'] })), tick: () => {} };
  if (arena.look === 'sand') {
    // Nobody lives there, and dunes.ts draws what stands there.
    const { add, tick } = vents(track, arena);
    group.add(...add);
    return { group, tick };
  }
  if (arena.look === 'gulch') {
    // Nothing floods there, and its ramps are made of earth.
    const { add, tick } = springs(track, arena);
    group.add(walls(arena), sheets(track, arena), ...add);
    return { group, tick };
  }
  const [flood, holes, roof] = [arena.look ? thinIce(arena) : tide(track, arena), vents(track, arena), roofs(arena)];
  group.add(walls(arena), leaps(arena), sheets(track, arena), ...flood.add, ...holes.add);
  if (roof) group.add(roof);
  return { group, tick: (time) => (flood.tick(time), holes.tick(time)) };
}
