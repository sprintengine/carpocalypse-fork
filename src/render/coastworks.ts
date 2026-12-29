import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { along, BEACON, CAVES, from, funnel, GATE, HOUSES, LIGHTHOUSE, PIECE, SHED, shedAt, slabPoints, SLABS, spot, STACK, standing, VAULT, type Frame } from '../sim/maps/coastworks';
import { lerp, noise, rng, smoothstep } from '../sim/noise';
import type { Prop } from '../sim/props';
import { type Track, WATER_Y } from '../sim/track';
import { caveLamps } from './coast';
import { glowing, halos, Pieces, posts, rain, sheet, still } from './coastkit';
import { coastSea } from './coastsea';
import { ships } from './coastships';
import type { Particles } from './fx';
import { clock } from './hell';
import { plantGeometry } from './plants';
import type { XYZ } from './kit';
import { boulderGeometry, noiseTile, rockMaterial } from './rock';
import { join } from './weld';

const { cos, sin, PI, hypot, max, min } = Math;
type Light = { x: number; y: number; z: number; size: number };

/** Puts an outline on both sides, with points close enough together to look round. */
function arch(line: readonly (readonly [number, number])[], n: number): [number, number][] {
  const far = [0];
  for (let i = 1; i < line.length; i++) far.push(far[i - 1] + hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const half = Array.from({ length: n + 1 }, (_, k): [number, number] => {
    const d = (far[far.length - 1] * k) / n;
    const i = max(1, far.findIndex((f) => f >= d - 1e-6));
    const t = (d - far[i - 1]) / (far[i] - far[i - 1]);
    return [lerp(line[i - 1][0], line[i][0], t), lerp(line[i - 1][1], line[i][1], t)];
  });
  return [...half.map(([x, y]): [number, number] => [-x, y]), ...half.slice(0, -1).reverse()];
}

/** The tunnels: rough rock inside, which the lamps light up, and a mound of rock around it. */
function caves(phone: boolean, lamps: Light[], pieces: Pieces[]): THREE.Mesh[] {
  const mat = rockMaterial(1, false, 'wet');
  mat.side = THREE.DoubleSide;
  mat.shadowSide = THREE.DoubleSide;
  mat.defines = { ...mat.defines, LIT: '' };
  const [inside, outside] = [arch(VAULT.inside, phone ? 6 : 9), arch(VAULT.outside, phone ? 6 : 9)];
  return CAVES.map((c) => {
    const road = along(c.way);
    const long = c.to - c.from;
    const rows = Math.round(long / (phone ? PIECE : PIECE / 2));
    const at = (i: number): Frame => road(c.from + (long * i) / rows);
    const own = caveLamps(c);
    // The rock is never nearer to the road than the solid walls are.
    const wall = (i: number, j: number): XYZ => {
      const p = at(i);
      const [x, y] = inside[j];
      const out = 0.12 + 0.85 * max(0, noise(i * 0.55 + c.from, j * 0.7)) + 0.35 * max(0, noise(i * 1.7, j * 1.9 + 9));
      const l = hypot(x, y) || 1;
      return from(p, x + (x / l) * out, y + (y / l) * out);
    };
    const rock = (i: number, j: number): XYZ => {
      const p = at(i);
      const [x, y] = outside[j];
      const out = 0.1 + 1.5 * max(0, noise(i * 0.31 + c.to, j * 0.55)) + 0.7 * max(0, noise(i * 0.9, j * 1.3 + 5));
      const l = hypot(x, y) || 1;
      return from(p, x + (x / l) * out * 0.4, y + (y / l) * out);
    };
    const lit = (g: THREE.BufferGeometry, light: (i: number) => number, cols: number): THREE.BufferGeometry => {
      const n = g.attributes.position.count;
      g.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(n * 2).map((_, k) => light(Math.floor(k / 2 / cols))), 2));
      return g;
    };
    const day = (i: number): number => { const d = (long * i) / rows; return smoothstep(24, 0, min(d, long - d)); };
    const cols = inside.length;
    const hall = lit(sheet(rows, cols - 1, wall, (i, j) => {
      const q = wall(i, j);
      // Every lamp lights the rock around it, more than ten times as bright as the rest of the tunnel.
      let warm = 0;
      for (const l of own) {
        const p = from(road(l.d), l.side * 6.2, 4.6);
        warm += (1 + ((p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2) / 16) ** -1.7;
      }
      return [1.9 + warm * 7, 2.35 + warm * 4.2, 2.65 + warm * 1.3];
    }, true), (i) => 0.36 + 0.4 * day(i), cols);
    // No sun comes in here.
    const light = hall.attributes.aLight.array as Float32Array;
    for (let k = 0; k < light.length; k += 2) light[k] = 0;
    const parts = [hall, lit(sheet(rows, cols - 1, rock), () => 1, cols)];
    for (const end of [0, 1]) parts.push(lit(sheet(1, cols - 1, (k, j) => (k ? rock(end * rows, j) : wall(end * rows, j)), undefined, end === 1), () => 0.9, cols));
    // The rock before the mouths, from its face over its top to the back.
    for (const end of [0, 1] as const) for (const side of [-1, 1]) {
      const [mouth, back, tip] = funnel(c, end, side).map(({ p, x, y }): XYZ => from(p, x, y));
      const [rows, up] = phone ? [6, 3] : [11, 5];
      const across = side * (end ? 1 : -1);
      const { tx, tz } = funnel(c, end, side)[0].p;
      const wing = sheet(rows, up + 4, (i, j) => {
        const t = i / rows;
        const [a, b] = [mouth, back].map((q): XYZ => [lerp(q[0], tip[0], t), lerp(q[1], tip[1], t), lerp(q[2], tip[2], t)]);
        const f = max(0, j - up) / 4;
        // It is rough on the side away from the road only, because there is where the solid rock is.
        const out = j < up ? 0.15 + 0.9 * max(0, noise(i * 0.8 + c.to + side * 9, j * 0.9)) * (i % rows ? 1 : 0.2) : 0.3;
        const rise = j < up ? 0 : 0.1 + 2.6 * max(0, noise(i * 0.75 + side * 5, j * 0.5 + c.from) + 0.25);
        const y = j < up ? lerp(a[1] - 9, a[1], j / up) : a[1] + rise - f * f * f * 9;
        return [lerp(a[0], b[0], f) - tz * side * out, y, lerp(a[2], b[2], f) + tx * side * out];
      }, undefined, across > 0);
      parts.push(lit(wing, () => 0.95, up + 5));
    }
    const mesh = new THREE.Mesh(join(parts), mat);
    mesh.castShadow = mesh.receiveShadow = true;

    const wood = new Pieces();
    for (const { d, side } of own) {
      const p = road(d);
      const [a, b] = [from(p, side * 7.6, 5.1), from(p, side * 6.1, 4.75)];
      wood.rod(0.07, a, b, '#1a1f21', 0, 5).box([0.34, 0.5, 0.34], from(p, side * 6.1, 4.4), '#ffc14d', 5);
      const [x, y, z] = from(p, side * 6.1, 4.4);
      lamps.push({ x, y, z, size: 2.6 });
    }
    // Old timber at both ends, with a lantern in the middle and arrows, so that people see the way in from far away.
    for (const d of [c.from - 0.5, c.to + 0.5]) {
      const p = road(d);
      const [l, r, tl, tr] = [from(p, -7.75, -1), from(p, 7.75, -1), from(p, -7.35, 7.6), from(p, 7.35, 7.6)];
      wood.rod(0.42, l, tl, '#6e5a40', 0, 7, 0.36).rod(0.42, r, tr, '#6e5a40', 0, 7, 0.36).rod(0.4, from(p, -8.6, 7.75), from(p, 8.6, 7.75), '#7a6547', 0, 7);
      wood.rod(0.22, from(p, -7.4, 5.2), from(p, -4.6, 7.6), '#5b4933', 0, 5).rod(0.22, from(p, 7.4, 5.2), from(p, 4.6, 7.6), '#5b4933', 0, 5);
      for (const x of [-4.5, 0, 4.5]) {
        const [lx, ly, lz] = from(p, x, 6.75);
        wood.rod(0.03, [lx, ly + 0.9, lz], [lx, ly, lz], '#15191a', 0, 3).box([0.42, 0.55, 0.42], [lx, ly, lz], '#ffc14d', 5);
        lamps.push({ x: lx, y: ly, z: lz, size: x ? 2.4 : 3.4 });
      }
    }
    pieces.push(wood);
    return still(mesh);
  });
}

/** The lighthouse, and its light: two beams that turn over the harbour, and a glow that can be seen from the whole north coast. */
function lighthouse(phone: boolean, glow: THREE.Material): THREE.Object3D[] {
  const { d, off, wide, narrow, high, rock } = LIGHTHOUSE;
  const p = spot(d, off);
  const tower = new Pieces();
  const seg = phone ? 12 : 20;
  const bands = 7;
  for (let i = 0; i < bands; i++) {
    const [a, b] = [i / bands, (i + 1) / bands];
    tower.rod(lerp(wide, narrow, a) - 0.04, [0, high * a, 0], [0, high * b, 0], i % 2 ? '#1b2023' : '#dfe3de', 0, seg, lerp(wide, narrow, b) - 0.04);
  }
  tower.rod(wide + 0.5, [0, -1, 0], [0, 1.2, 0], '#6d7674', 0, seg);
  tower.rod(narrow + 1.3, [0, high, 0], [0, high + 0.35, 0], '#1b2023', 0, seg);
  for (let i = 0; i < 12; i++) {
    const [x, z] = [cos((i / 6) * PI) * (narrow + 1.15), sin((i / 6) * PI) * (narrow + 1.15)];
    tower.rod(0.05, [x, high + 0.3, z], [x, high + 1.4, z], '#1b2023', 0, 4);
    if (i % 2) tower.rod(0.07, [x * 0.5, high + 0.3, z * 0.5], [x * 0.5, high + 3.5, z * 0.5], '#1b2023', 0, 4);
  }
  tower.rod(narrow + 1.18, [0, high + 1.36, 0], [0, high + 1.44, 0], '#1b2023', 0, seg);
  tower.rod(1.55, [0, high + 0.4, 0], [0, high + 3.4, 0], '#ffd27a', 7, 12);
  tower.rod(2.35, [0, high + 3.4, 0], [0, high + 5.2, 0], '#7d2a20', 0, seg, 0.25).rod(0.08, [0, high + 5, 0], [0, high + 7, 0], '#1b2023', 0, 4);
  // A few small windows go round it with the stairs, and the door has a lamp of its own.
  for (let i = 0; i < 6; i++) {
    const a = 0.9 + i * 1.15;
    const y = 5 + i * 5.6;
    const r = lerp(wide, narrow, y / high);
    tower.box([0.7, 1.1, 0.25], [sin(a) * r, y, cos(a) * r], '#ffc561', 2.6, [0, a, 0]);
  }
  const body = still(tower.build(glow), new THREE.Matrix4().setPosition(p.x, p.y, p.z));

  // The rock that it stands on.
  const stone = rockMaterial(1, false, 'wet');
  const r = rng(5);
  const boulders = Array.from({ length: 9 }, (_, i) => {
    const a = (i / 8) * PI * 2;
    const s = i ? 3.2 + r() * 1.6 : 0;
    const g = boulderGeometry(i % 6, phone).clone();
    return i ? g.scale(s, s * 0.9, s).translate(cos(a) * (rock - 3), -1.8 + r() * 0.8, sin(a) * (rock - 3)) : g.scale(rock * 0.86, 5.2, rock * 0.86).translate(0, -3.6, 0);
  });
  const foot = still(new THREE.Mesh(join(boulders), stone), new THREE.Matrix4().setPosition(p.x, p.y, p.z));

  // Nothing out here is too far away: the beams and the glow ignore the haze, and never go behind the end of the picture.
  const uniforms = { uT: clock, uAt: { value: new THREE.Vector3(p.x, p.y + high + 1.9, p.z) }, uTile: { value: noiseTile() } };
  const TURN = 'float turn = uT * 0.55;';
  const beam = new THREE.CylinderGeometry(15, 1.1, 330, 20, 14, true).translate(0, 165, 0).rotateZ(-PI / 2);
  const beams = new THREE.Mesh(join([beam, beam.clone().rotateY(PI)]), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms,
    vertexShader: /* glsl */ `uniform float uT; uniform vec3 uAt; varying vec3 vN, vW; varying float vD;
      void main(){
        ${TURN} mat2 m = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
        vec3 p = position, n = normal; vD = abs(p.x) / 330.0; p.xz = m * p.xz; n.xz = m * n.xz;
        vN = n; vW = p + uAt;
        gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
      }`,
    fragmentShader: /* glsl */ `uniform float uT; uniform sampler2D uTile; varying vec3 vN, vW; varying float vD;
      void main(){
        float edge = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
        // Rain drifts through the light.
        float mist = 0.65 + 0.7 * texture2D(uTile, vW.xz * 0.010 + vec2(vW.y * 0.02, uT * 0.02)).r;
        float a = pow(edge, 1.7) * pow(max(1.0 - vD, 0.0), 1.8) * 0.17 * mist;
        gl_FragColor = vec4(vec3(1.0, 0.70, 0.30) * a, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  const flare = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms,
    vertexShader: /* glsl */ `uniform float uT; uniform vec3 uAt; varying vec2 vU; varying float vB;
      void main(){
        ${TURN}
        vec3 to = cameraPosition - uAt; float d = length(to);
        // It is brightest at the moment when a beam points at the camera.
        float sweep = pow(abs(dot(normalize(to.xz), vec2(cos(turn), sin(turn)))), 26.0);
        vB = 0.45 + 0.95 * sweep; vU = position.xy;
        vec4 m = viewMatrix * vec4(uAt + to / d * min(6.0, d * 0.3), 1.0);
        m.xy += position.xy * max(9.0, d * 0.030) * (0.75 + 0.55 * sweep);
        gl_Position = projectionMatrix * m; gl_Position.z = min(gl_Position.z, gl_Position.w * 0.99999);
      }`,
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vB;
      void main(){
        float d = length(vU), a = max(0.0, 1.0 - d);
        gl_FragColor = vec4(vec3(1.0, 0.74, 0.36) * (a * a * a * 0.55 + pow(a, 12.0) * 1.6) * vB, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  for (const m of [beams, flare]) {
    m.frustumCulled = false;
    m.renderOrder = 4;
  }
  return [body, foot, beams, flare];
}

/** The gate at the finish, the houses on stilts, the boat shed at the end of the road, and small boats that lie in the harbour. */
function harbour(lamps: Light[], glow: THREE.Material): THREE.Mesh[] {
  const k = new Pieces();
  /** Adds something at a place, in a space where Z goes along the road and X to its left. */
  const place = (p: Frame, y: number, turn: number, f: (q: Pieces) => void): void => {
    const q = new Pieces();
    f(q);
    const m = new THREE.Matrix4().makeRotationY(Math.atan2(p.tx, p.tz) + turn).setPosition(p.x, y, p.z);
    k.list.push(...q.list.map((g) => g.applyMatrix4(m)));
  };
  const lampAt = (p: Frame, right: number, up: number, size: number): void => { const [x, y, z] = from(p, right, up); lamps.push({ x, y, z, size }); };

  const goal = spot(GATE.d, 0);
  place(goal, goal.y, 0, (q) => {
    const { half, high, thick } = GATE;
    for (const side of [-1, 1]) {
      q.box([thick * 2, high + 2, thick * 2], [side * half, high / 2 - 1, 0], '#2a2f30').box([thick * 2 + 0.5, 1.3, thick * 2 + 0.5], [side * half, 0.3, 0], '#ffb93a', 0.25);
      q.rod(0.14, [side * half, high - 2.6, 0], [side * (half - 2.6), high, 0], '#2a2f30', 0, 5).box([0.75, 1, 0.75], [side * half, high + 0.8, 0], '#ffc14d', 5);
    }
    q.box([half * 2 + 1.6, 0.42, 0.9], [0, high, 0], '#2a2f30');
    const n = 16;
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) q.box([(half * 2 - 1.4) / n, 0.86, 0.22], [((i + 0.5) / n - 0.5) * (half * 2 - 1.4), high - 0.7 - j * 0.86, 0], (i + j) % 2 ? '#0e1112' : '#eef1ee', (i + j) % 2 ? 0 : 0.55);
  });
  for (const side of [-1, 1]) lampAt(goal, side * GATE.half, GATE.high + 0.8, 3.6);

  HOUSES.forEach((h, i) => {
    const p = spot(h.d, h.off);
    place(p, p.y, 0, (q) => {
      const [w, l] = [h.deep * 2, h.long * 2];
      q.box([w, h.high - 2.2, l], [0, h.high / 2 + 1.1, 0], h.colour);
      q.box([w + 1.2, 0.3, l + 0.8], [0, 2.1, 0], '#3a332b');
      // Local X points away from the road's right side, so the front of a house is at minus X.
      for (const x of [-w / 2 + 0.3, w / 2 - 0.3]) for (const z of [-l / 2 + 0.5, 0, l / 2 - 0.5]) q.rod(0.24, [x, -2.5, z], [x, 2.2, z], '#2e2822', 0, 6);
      q.roof(w + 1.3, 2.6 + (i % 2) * 0.7, l + 1, [0, h.high, 0], '#262d30');
      q.box([0.9, 2.4, 0.9], [w * 0.2, h.high + 2.3, l * 0.28], '#4b4640');
      for (let n = 0; n < 4; n++) {
        const on = (n * 3 + i * 5) % 7 !== 0;
        q.box([0.12, 1.25, 1.2], [-w / 2 - 0.03, h.high - 1.75, (n - 1.5) * l * 0.23], on ? '#ffc561' : '#141a1c', on ? 2.4 : 0).box([0.16, 0.12, 1.5], [-w / 2 - 0.06, h.high - 2.45, (n - 1.5) * l * 0.23], '#e0dfd4');
      }
      q.rod(0.05, [-w / 2, h.high - 0.4, 0], [-w / 2 - 1, h.high - 0.3, 0], '#15191a', 0, 4).box([0.3, 0.4, 0.3], [-w / 2 - 1, h.high - 0.6, 0], '#ffc14d', 5);
    });
    lampAt(p, h.deep + 1, h.high - 0.6, 2.4);
  });

  const end = shedAt();
  place(end, end.y, 0, (q) => {
    const { half, high, thick } = SHED;
    q.box([half * 2, high - 3.6, thick * 2], [0, (high - 3.6) / 2, 0], '#6d3324').box([half * 2 + 0.4, 3, thick * 2 + 0.4], [0, -1.4, 0], '#4a4d4b');
    q.roof(thick * 2 + 2.4, 3.6, half * 2 + 2, [0, high - 3.6, 0], '#22292c', [0, PI / 2, 0]);
    // Two big open doors with light behind them.
    for (const x of [-half * 0.5, half * 0.5]) {
      q.box([half * 0.66, 6.4, 0.3], [x, 3.2, -thick - 0.02], '#ffb648', 1.5).box([half * 0.66 + 0.9, 0.5, 0.5], [x, 6.6, -thick - 0.1], '#e6e4da');
      for (const s of [-1, 1]) q.box([0.45, 6.6, 0.5], [x + s * (half * 0.33 + 0.2), 3.3, -thick - 0.1], '#e6e4da');
      q.box([1.7, 1.1, 0.4], [x, 1, -thick - 0.25], '#27363b').rod(0.12, [x, 1.4, -thick - 0.3], [x, 5.4, -thick - 0.3], '#27363b', 0, 5);
    }
  });
  for (const x of [-SHED.half * 0.5, SHED.half * 0.5]) lampAt(end, x, 4, 6);

  // Boats at their moorings, and a landing stage between them. Nobody drives out there.
  [[4966, 42, 0.3, '#b8402c'], [4984, 54, -0.4, '#dfe3de'], [5016, 46, 0.15, '#2f5d62'], [5082, 62, 0.7, '#c98f2e'], [5098, 42, -0.2, '#dfe3de']].forEach(([d, off, turn, colour], i) => {
    const p = spot(d as number, off as number);
    place(p, WATER_Y + 0.1, turn as number, (q) => {
      const l = 9 + (i % 3);
      const rows = 8;
      const hull = (side: number): THREE.BufferGeometry => sheet(rows, 2, (a, j) => {
        const t = a / rows;
        const w = (1 - max(0, t * 1.5 - 0.5) ** 2.2) * 1.55;
        return [side * w * [1, 0.92, 0.35][j], [1.05 + max(0, t - 0.45) * 1.6, 0.3, -0.7][j], (t - 0.5) * l];
      }, undefined, side > 0);
      for (const side of [-1, 1]) q.add(hull(side), colour as string);
      q.box([2.9, 0.12, l * 0.75], [0, 0.72, -l * 0.1], '#5b4d3a').box([2, 1.9, 2.4], [0, 1.6, -l * 0.18], '#dcdcd2').box([2.05, 0.7, 1.7], [0, 1.95, -l * 0.18], i % 2 ? '#ffc561' : '#141a1c', i % 2 ? 1.8 : 0);
      q.box([2.4, 0.16, 2.8], [0, 2.62, -l * 0.18], '#2b3234').rod(0.09, [0, 1, l * 0.1], [0, 6.4, l * 0.1], '#4b4037', 0, 5).box([0.24, 0.3, 0.24], [0, 6.4, l * 0.1], '#ffc14d', 5);
    });
    lampAt({ ...p, y: WATER_Y }, 0, 6.5, 1.8);
  });
  const stage = spot(5000, 0);
  place(stage, stage.y, 0, (q) => {
    q.box([32, 0.35, 3.4], [-34, 0.25, 0], '#8b7a5e');
    for (let x = -19; x >= -49; x -= 6) for (const z of [-1.5, 1.5]) q.rod(0.22, [x, -5, z], [x, 1.3, z], '#3a3128', 0, 6);
  });

  // The old beacon above Lamp Head.
  const b = standing(BEACON.d, BEACON.off);
  place(b, b.y, 0, (q) => {
    const { wide, narrow, high } = BEACON;
    q.rod(wide, [0, -2, 0], [0, high, 0], '#8c918b', 0, 8, narrow).rod(narrow + 0.7, [0, high, 0], [0, high + 0.25, 0], '#22292c', 0, 8);
    q.rod(0.85, [0, high + 0.2, 0], [0, high + 2, 0], '#ffc14d', 5, 8).rod(1.4, [0, high + 2, 0], [0, high + 3, 0], '#22292c', 0, 8, 0.15);
  });
  lampAt(b, 0, BEACON.high + 1, 5.5);
  return [still(k.build(glow))];
}

/** Where the land of the map ends without a sea, it goes on as a dark slope that sinks into the water. */
function beyond(track: Track): THREE.Mesh | null {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const mat = rockMaterial(1, false, 'wet');
  mat.defines = { ...mat.defines, LIT: '' };
  const parts: THREE.BufferGeometry[] = [];
  const steps = [[0, 1], [22, 0.97], [60, 0.8], [120, 0.55], [210, 0.24], [300, -0.12]];
  // The border goes round the land once. `out` points away from it, and turns slowly at the corners.
  const line: { x: number; z: number; ox: number; oz: number }[] = [];
  const every = 5;
  for (let i = nx; i >= 0; i -= every) line.push({ x: i * cell - halfX, z: halfZ, ox: 0, oz: 1 });
  for (let a = 1; a < 5; a++) line.push({ x: -halfX, z: halfZ, ox: -sin((a / 10) * PI), oz: cos((a / 10) * PI) });
  for (let j = nz; j >= 0; j -= every) line.push({ x: -halfX, z: j * cell - halfZ, ox: -1, oz: 0 });
  for (let a = 1; a < 5; a++) line.push({ x: -halfX, z: -halfZ, ox: -cos((a / 10) * PI), oz: -sin((a / 10) * PI) });
  for (let i = 0; i <= nx; i += every) line.push({ x: i * cell - halfX, z: -halfZ, ox: 0, oz: -1 });
  const high = line.map((p) => track.heightAt(p.x, p.z));
  let start = -1;
  const flush = (a: number, b: number): void => {
    if (b - a < 2) return;
    const g = sheet(b - a, steps.length - 1, (i, j) => {
      const p = line[a + i];
      const y = high[a + i];
      const [d, h] = steps[j];
      const rough = j ? noise((p.x + p.ox * d) * 0.021, (p.z + p.oz * d) * 0.021) : 0;
      const far = d * (1 + rough * 0.25);
      return [p.x + p.ox * far, max(-3, WATER_Y + (y - WATER_Y) * h + rough * min(14, y * 0.3)), p.z + p.oz * far];
    });
    g.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(0.95), 2));
    parts.push(g);
  };
  high.forEach((y, i) => {
    if (y > WATER_Y - 0.4 && start < 0) start = i;
    if (start >= 0 && (y <= WATER_Y - 0.4 || i === high.length - 1)) {
      flush(max(0, start - 1), i);
      start = -1;
    }
  });
  return parts.length ? still(new THREE.Mesh(join(parts), mat)) : null;
}

/** A tall rock in the sea. It is a boulder that is pulled upwards, just like its collider. */
export function stackGeometry(variant: number, light: boolean): THREE.BufferGeometry {
  return boulderGeometry(variant, light).scale(1, STACK, 1);
}

/** What the land of the coast has of its own: ledges of the slabs that are solid, rocks in the sea, and fences like everywhere. */
export function coastGeometry(kind: string, variant: number, light: boolean): THREE.BufferGeometry {
  if (kind === 'fence') return plantGeometry(kind, variant, light);
  if (kind === 'stack') return stackGeometry(variant, light);
  // Sharp edges, because this rock has only just broken. It is exactly what is solid.
  return join(SLABS.map((_, i) => {
    const pts = slabPoints(variant, i);
    const g = new ConvexGeometry(Array.from({ length: pts.length / 3 }, (_, k) => new THREE.Vector3().fromArray(pts, k * 3))).deleteAttribute('uv');
    const y = g.attributes.position;
    g.setAttribute('color', new THREE.BufferAttribute(Float32Array.from({ length: y.count * 3 }, (_, k) => 0.8 + 0.35 * max(0, min(1, y.getY(Math.floor(k / 3)) - SLABS[i].at[1] + 0.4))), 3));
    return g;
  }));
}

/** Everything of the coast that is not land, road or sky. */
export function coastThings(track: Track, props: Prop[], ground: THREE.Texture, phone: boolean): { add: THREE.Object3D[]; small: THREE.Object3D[]; tick: (eye: THREE.Vector3) => void; timed: (time: number, eye: THREE.Vector3, fx: Particles) => void } {
  const r = rng(77);
  const glow = glowing();
  const lamps: Light[] = [];
  const wood: Pieces[] = [];
  const tunnels = caves(phone, lamps, wood);
  const wrecks = ships(phone, glow);
  lamps.push(...wrecks.lamps);
  const town = harbour(lamps, glow);
  for (const p of props) if (p.kind === 'lamp') lamps.push({ x: p.x - cos(p.yaw) * 2.35, y: p.y + 5.5, z: p.z + sin(p.yaw) * 2.35, size: 2.3 });
  const sea = coastSea(track, ground, phone, r);
  const wet = rain(phone, r);
  const shine = halos(lamps);
  const poles = posts(props, glow, phone);
  const land = beyond(track);
  const roofs = CAVES.map((c) => { const road = along(c.way); return Array.from({ length: 12 }, (_, i) => road(lerp(c.from, c.to, i / 11))); });
  let [under, last] = [0, 0];
  return {
    add: [...tunnels, ...wood.map((w) => still(w.build(glow))), ...wrecks.add, ...town, ...lighthouse(phone, glow), ...poles, ...sea.add, shine, wet.mesh, ...(land ? [land] : [])],
    small: [...sea.small, shine, wet.mesh, ...poles],
    tick: (eye) => {
      // No rain falls inside the tunnels.
      const inside = roofs.some((list) => list.some((p) => hypot(p.x - eye.x, p.z - eye.z) < 10 && eye.y < p.y + 9));
      const dt = min(0.1, clock.value - last);
      last = clock.value;
      under += ((inside ? 1 : 0) - under) * min(1, dt * 6);
      wet.dry(under);
    },
    timed: sea.timed,
  };
}
