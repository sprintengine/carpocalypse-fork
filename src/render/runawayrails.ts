import * as THREE from 'three';
import { byRails, crossings, onRails, railLength, RAIL_Y } from '../sim/maps/runawayroute';
import { MOUTHS, POLES, poles, SIGNAL, signals } from '../sim/maps/runawayscene';
import { hasPost, railBridges, TRESTLE } from '../sim/maps/runawayworks';
import { lerp, noise, smoothstep } from '../sim/noise';
import type { Track } from '../sim/track';
import { copies, type Cloth, joined, Cloth as Shapes } from './carnivalkit';
import { sheet, still } from './coastkit';
import { ORDER } from './dome';
import type { XYZ } from './kit';
import { isMain, off } from './roadside';
import { rockMaterial } from './rock';
import { onTrack, railAt, TONE } from './runawaykit';
import { join } from './weld';

const { PI, sin, cos, abs, max, min } = Math;
/** Half of the way from one rail to the other. */
export const GAUGE = 0.82;

/** Two shining rails from one end of the land to the other. */
function rails(): THREE.Mesh {
  const long = Math.round(railLength());
  // The head of a rail with its two sides. Nobody can see its foot.
  const line: [number, number][] = [[-0.07, -0.2], [-0.055, 0.012], [0.055, 0.012], [0.07, -0.2]];
  const parts = [-1, 1].map((side) => sheet(Math.round(long / 3), 3, (i, j) => off(railAt(min(railLength(), i * 3)), side * GAUGE + line[j][0], line[j][1])).toNonIndexed());
  const [pos, nor]: number[][] = [[], []];
  for (const g of parts) {
    g.computeVertexNormals();
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  const mesh = still(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#cfd4d6', metalness: 0.85, roughness: 0.28, side: THREE.DoubleSide })));
  mesh.receiveShadow = true;
  return mesh;
}

/** Old beams below the rails, in pieces of the line, so that the camera only draws the near ones. */
function sleepers(track: Track, mat: THREE.Material, phone: boolean): THREE.InstancedMesh[] {
  const every = phone ? 1 : 0.8;
  // Without the side that lies on the ground.
  const box = new THREE.BoxGeometry(2.75, 0.17, 0.3).toNonIndexed();
  const keep = Array.from({ length: 36 }, (_, i) => i).filter((i) => Math.floor(i / 6) !== 3);
  const geo = new THREE.BufferGeometry();
  for (const k of ['position', 'normal']) geo.setAttribute(k, new THREE.Float32BufferAttribute(keep.flatMap((i) => [0, 1, 2].map((c) => (box.attributes[k].array as Float32Array)[i * 3 + c])), 3));
  const shape = joined(new Shapes().add(geo, '#ffffff', 100));
  const list: { u: number; m: THREE.Matrix4; one: string }[] = [];
  const { east, west } = crossings();
  for (let u = 0.4, i = 0; u < railLength(); u += every, i++) {
    // Planks lie over them where the road goes across.
    if ([east, west].some((c) => abs(u - c.u) < 13 && onRoad(track, u))) continue;
    const wild = (k: number): number => noise(i * 7.31 + k * 50, k * 9.7);
    list.push({ u, one: ['#5e4b3c', '#6d5948', '#503f33', '#776453'][i * 7 % 4], m: onTrack(u).multiply(new THREE.Matrix4().makeRotationY(wild(1) * 0.04).setPosition(wild(2) * 0.09, -0.225 + wild(3) * 0.02, 0)) });
  }
  const piece = phone ? 1200 : 150;
  return Array.from({ length: Math.ceil(railLength() / piece) }, (_, k) => {
    const mesh = copies(shape, mat, list.filter((q) => Math.floor(q.u / piece) === k), false);
    mesh.renderOrder = ORDER.ground;
    return mesh;
  });
}
/** Whether the main road goes over the rails there. */
function onRoad(track: Track, u: number): boolean {
  const p = onRails(u);
  return track.routes.filter(isMain).some((r) => r.samples.some((q) => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (q.half + 0.6) ** 2));
}

/** Thick planks between and beside the rails, as wide as the road. */
function planks(track: Track, k: Cloth): void {
  const { east, west } = crossings();
  for (const c of [east, west]) {
    let [from, to] = [c.u, c.u];
    while (onRoad(track, from)) from -= 0.5;
    while (onRoad(track, to)) to += 0.5;
    const n = Math.ceil((to - from) / 3.2);
    for (let i = 0; i < n; i++) {
      const [a, b] = [i, i + 1].map((q) => from + ((to - from) * q) / n);
      k.within(onTrack((a + b) / 2), (q) => {
        [-2.15, -1.66, -1.17, -0.5, 0, 0.5, 1.17, 1.66, 2.15].forEach((x, j) => q.box([0.44, 0.24, b - a - 0.05], [x, -0.085 + noise(i * 3.1, j * 5.7) * 0.008, 0], [TONE.wood, '#9a6d47', '#7a5233', TONE.pale][(i * 5 + j * 3) % 4]));
      });
    }
  }
}

/** Girders of riveted steel that carry the rails over a road, on two feet of stone. */
function bridge([from, to]: [number, number], track: Track, k: Cloth): void {
  const mid = (from + to) / 2;
  const n = Math.round((to - from) / 3);
  for (let i = 0; i < n; i++) {
    const [a, b] = [i, i + 1].map((q) => from + ((to - from) * q) / n);
    const long = b - a + 0.04;
    k.within(onTrack((a + b) / 2), (q) => {
      for (const s of [-1, 1]) {
        q.box([0.12, 2.1, long], [s * (TRESTLE.half - 0.05), -0.35, 0], TONE.steel);
        q.box([0.5, 0.13, long], [s * (TRESTLE.half - 0.05), 0.75, 0], '#7698a4').box([0.5, 0.13, long], [s * (TRESTLE.half - 0.05), -1.4, 0], '#4c6b78');
        // Ribs, with a slanted brace in every second field.
        q.box([0.34, 2.05, 0.14], [s * 2.48, -0.33, -long / 2], '#4c6b78');
      }
      q.box([4.6, 0.5, 0.32], [0, -0.75, 0], '#3f5a66').box([4.6, 0.12, long], [0, -0.36, 0], '#4b3a30');
    });
  }
  // On each end a block of stone that reaches down to the ground.
  for (const [u, s] of [[from, -1], [to, 1]] as const) {
    const p = onRails(u);
    const low = min(...[-3, 0, 3].map((o) => track.heightAt(p.x - p.tz * o + p.tx * s * -3, p.z + p.tx * o + p.tz * s * -3))) - RAIL_Y - 1;
    k.within(onTrack(u), (q) => {
      const high = -1.45 - low;
      const rows = Math.max(1, Math.round(high / 1.1));
      for (let j = 0; j < rows; j++) q.box([6.6 + (rows - j) * 0.12, high / rows - 0.05, 2.4 + (rows - j) * 0.1], [0, low + (high * (j + 0.5)) / rows, 0], j % 2 ? TONE.stone : TONE.stone2);
      q.box([7, 0.35, 2.7], [0, -1.5, 0], '#b89c84');
      for (const x of [-3, 3]) if (hasPost(u, x / 3)) q.box([0.9, 2.5, 2.5], [x, -0.2, s * 0.3], TONE.stone).box([1.2, 0.3, 2.8], [x, 1.1, s * 0.3], '#b89c84');
    });
  }
  k.within(onTrack(mid), (q) => { for (const s of [-1, 1]) q.box([0.06, 1.1, 7.6], [s * 2.44, -0.45, 0], TONE.yellow, 0.08).box([0.08, 0.62, 7.2], [s * 2.45, -0.45, 0], TONE.black); });
}

/** The outline of the hole in the mountain, from the left foot over the top to the right one. */
function hole(half: number, high: number, n: number): [number, number][] {
  const rise = half * 0.92;
  return [[-half, -0.6], ...Array.from({ length: n + 1 }, (_, i): [number, number] => { const a = PI - (i / n) * PI; return [cos(a) * half, high - rise + sin(a) * rise]; }), [half, -0.6]];
}
/** A tunnel: a face of stone with a frame of timber, a tube that gets black, and the mountain over it. */
function mouth(track: Track, end: 'west' | 'east', k: Cloth, phone: boolean): THREE.Mesh[] {
  const u0 = MOUTHS[end];
  const out = end === 'west' ? 1 : -1;
  const { half, high } = MOUTHS;
  const last = end === 'west' ? 0 : railLength();
  const arch = hole(half, high, phone ? 10 : 18);
  // The face: blocks of stone around the hole, up to where the mountain is higher.
  k.within(onTrack(u0), (q) => {
    const rows = 9;
    const tall = 12.6 / rows;
    for (let j = 0; j < rows; j++) {
      const y = -0.7 + tall * (j + 0.5);
      const rise = half * 0.92;
      const free = y > high ? 0 : y < high - rise ? half : half * Math.sqrt(max(0, 1 - ((y - tall / 2 - (high - rise)) / rise) ** 2));
      for (const s of [-1, 1]) {
        let x = free;
        for (let i = 0; x < 9.6; i++) {
          const w = min(9.8 - x, 1.5 + 0.8 * abs(noise(i * 3.3 + j * 7.1, s * 4 + j)));
          q.box([w - 0.05, tall - 0.05, 2.2 + 0.35 * noise(i * 5.1, j * 3.7 + s)], [s * (x + w / 2), y, -out * 0.9], [TONE.stone, TONE.stone2, '#987a66', '#b0937a'][(i * 3 + j * 5 + (s > 0 ? 1 : 0)) % 4]);
          x += w;
        }
      }
    }
    // The stones of the arch, and a keystone.
    const n = 13;
    for (let i = 0; i < n; i++) {
      const a = PI * ((i + 0.5) / n);
      const [x, y] = [cos(a) * (half + 0.5), high - half * 0.92 + sin(a) * (half * 0.92 + 0.5)];
      q.box([1.35, i === 6 ? 1.75 : 1.18, 2.9], [x, y, -out * 0.72], i % 2 ? '#b99d85' : '#a1826b', 0, [0, 0, a]);
    }
    for (const s of [-1, 1]) q.box([1.25, high - half * 0.92 + 0.8, 2.9], [s * (half + 0.5), (high - half * 0.92 - 0.8) / 2, -out * 0.72], '#ab8d75');
    q.box([20.4, 0.7, 3.1], [0, 12, -out * 0.8], '#b99d85');
    // Old timber before it, as in a mine.
    const z = out * 1.3;
    for (const s of [-1, 1]) q.rod(0.36, [s * (half + 0.75), -0.6, z], [s * (half + 0.3), high + 0.9, z], TONE.dark, 0, 7).rod(0.2, [s * (half + 0.4), high - 1.9, z], [s * (half - 1.9), high + 0.8, z], TONE.wood, 0, 5);
    q.rod(0.4, [-half - 1.6, high + 1.1, z], [half + 1.6, high + 1.1, z], TONE.wood, 0, 7);
    // A white board with the number of the tunnel, and a lamp over the hole.
    q.box([3.2, 1.2, 0.16], [0, high + 2.45, z - out * 0.35], TONE.white).box([2.9, 0.92, 0.2], [0, high + 2.45, z - out * 0.35], '#7c2317').box([0.35, 0.62, 0.24], [end === 'west' ? 0 : 0.35, high + 2.45, z - out * 0.35], TONE.white);
    if (end === 'east') q.box([0.35, 0.62, 0.24], [-0.35, high + 2.45, z - out * 0.35], TONE.white);
    for (const s of [-1, 1]) q.rod(0.05, [s * 2.7, high + 1.1, z], [s * 2.7, high + 0.2, z + out * 0.3], TONE.iron, 0, 4).box([0.42, 0.5, 0.42], [s * 2.7, high, z + out * 0.3], '#ffcf6a', 3);
  });
  // The tube goes on to the end of the land, and nobody sees where it ends.
  const dark = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false });
  const rows = 10;
  const deep = (i: number): number => abs(last - u0) * (i / rows) ** 1.5;
  const tube = sheet(rows, arch.length - 1, (i, j) => off(railAt(u0 - out * deep(i)), arch[j][0], arch[j][1]), (i, j) => {
    const light = 0.34 * smoothstep(13, 0, deep(i)) ** 2 * (0.55 + 0.45 * (1 - arch[j][1] / high));
    const bump = 0.8 + 0.4 * abs(noise(i * 2.7, j * 3.9));
    return [light * bump, light * bump * 0.56, light * bump * 0.42];
  });
  const plug = new THREE.CircleGeometry(half * 1.6, 12).applyMatrix4(onTrack(last - out * -0.6).multiply(new THREE.Matrix4().setPosition(0, 3, 0)));
  plug.deleteAttribute('uv').setAttribute('color', new THREE.BufferAttribute(new Float32Array(plug.attributes.position.count * 3), 3));
  // The floor right behind the face still gets some light, and the rest of it none.
  const inside = still(new THREE.Mesh(join([tube, plug]), dark));
  // The mountain goes over it from one side to the other.
  const [cols, long] = [14, phone ? 6 : 10];
  const wide = 17;
  // It carries on from the slopes on both sides, and is never lower than the face.
  const over = (u: number, side: number): XYZ => {
    const p = railAt(u);
    const at = (o: number): number => track.heightAt(p.x - p.tz * o, p.z + p.tx * o);
    const slopes = lerp(at(-13), at(13), smoothstep(-13, 13, side));
    const top = max(RAIL_Y + 12.4 + min(6, abs(u - u0) * 0.8), slopes + (1 - (side / wide) ** 2) * 2.5 + noise(u * 0.13, side * 0.17) * 1.8 * min(1, abs(u - u0) / 6));
    const edge = abs(side) > 13 ? smoothstep(13, wide, abs(side)) : 0;
    return [p.x - p.tz * side, lerp(top, at(side) - 1.5, edge), p.z + p.tx * side];
  };
  const back = 3.2;
  const lid = sheet(long, cols, (i, j) => over(lerp(u0 - out * back, last, (i / long) ** 1.3), lerp(-wide, wide, j / cols)));
  // Above the face the rock goes on straight up to there.
  const rows2 = phone ? 5 : 9;
  const cliff = sheet(rows2, cols, (i, j) => {
    const side = lerp(-wide, wide, j / cols);
    const t = i / rows2;
    const top = over(u0 - out * back, side);
    const p = railAt(u0 - out * (0.5 + (back - 0.5) * t));
    const low = abs(side) > 9 ? min(top[1], track.heightAt(p.x - p.tz * side, p.z + p.tx * side)) - 1.5 : RAIL_Y + 9.5;
    const bump = t < 1 && t > 0 ? noise(side * 0.31, t * 5) * 0.9 : 0;
    return [p.x - p.tz * side + p.tx * bump, lerp(low, top[1], t), p.z + p.tx * side + p.tz * bump];
  });
  const rock = rockMaterial(1, false, 'mesa');
  rock.defines = { ...rock.defines, LIT: '' };
  rock.side = THREE.DoubleSide;
  for (const g of [lid, cliff]) g.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2).fill(1), 2));
  const roof = still(new THREE.Mesh(join([lid, cliff]), rock));
  roof.castShadow = roof.receiveShadow = true;
  return [inside, roof];
}

/** Poles with two arms, and wires that hang between them. */
function wires(track: Track, k: Cloth, phone: boolean): THREE.LineSegments {
  const list = poles();
  const tops = list.map(({ u, x, z }) => ({ u, p: { x, z, y: track.heightAt(x, z), tx: onRails(u).tx, tz: onRails(u).tz } }));
  const pos: number[] = [];
  const steps = phone ? 6 : 10;
  tops.forEach(({ u, p }, i) => {
    const at = (right: number, up: number): XYZ => off(p, right, up);
    k.rod(0.17, at(0, -1), at(0, POLES.high), '#6b4a31', 0, 6, 0.12);
    for (const [up, w] of [[POLES.high - 0.5, 1.15], [POLES.high - 1.35, 0.9]]) {
      k.within(new THREE.Matrix4().makeRotationY(Math.atan2(p.tx, p.tz)).setPosition(p.x, p.y + up, p.z), (q) => {
        q.box([w * 2, 0.13, 0.13], [0, 0, 0.12], TONE.wood);
        for (const x of [-w + 0.12, w - 0.12]) q.box([0.12, 0.2, 0.12], [x, 0.15, 0.12], '#9fd3c4');
      });
    }
    const next = tops[i + 1];
    if (!next || next.u - u > POLES.every * 1.5) return;
    for (const [up, w] of [[POLES.high - 0.27, 1.03], [POLES.high - 1.12, 0.78]]) for (const s of [-1, 1]) {
      const [a, b] = [off(p, s * w, up), off(next.p, s * w, up)];
      const on = (t: number): XYZ => [lerp(a[0], b[0], t), lerp(a[1], b[1], t) - 3.6 * t * (1 - t), lerp(a[2], b[2], t)];
      for (let j = 0; j < steps; j++) pos.push(...on(j / steps), ...on((j + 1) / steps));
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return still(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: '#3a2620' })));
}

/** A post with crossed white boards, two lamps and a bell. Its front looks along -Z. */
function signal(): THREE.BufferGeometry {
  const q = new Shapes();
  q.rod(0.13, [0, -0.8, 0], [0, 5.5, 0], TONE.white, 0, 8);
  for (const y of [0.35, 1.05]) q.rod(0.145, [0, y, 0], [0, y + 0.35, 0], TONE.red, 0, 8);
  q.box([0.9, 0.45, 0.9], [0, 0, 0], TONE.stone);
  for (const s of [-1, 1]) {
    q.box([3, 0.44, 0.07], [0, 4.5, -0.2 - (s > 0 ? 0.05 : 0)], TONE.red, 0, [0, 0, s * 0.72]);
    q.box([2.88, 0.31, 0.08], [0, 4.5, -0.21 - (s > 0 ? 0.05 : 0)], '#fffaf0', 0.12, [0, 0, s * 0.72]);
    q.add(new THREE.CylinderGeometry(0.47, 0.47, 0.08, 16).rotateX(PI / 2), TONE.black, 0, new THREE.Matrix4().makeTranslation(s * 0.72, 2.95, -0.2));
    q.add(new THREE.CylinderGeometry(0.29, 0.29, 0.1, 12).rotateX(PI / 2), '#5e0f0a', 0, new THREE.Matrix4().makeTranslation(s * 0.72, 2.95, -0.24));
  }
  q.box([1.5, 0.12, 0.12], [0, 2.95, 0], TONE.iron);
  q.turned([[0.02, 0.36], [0.2, 0.3], [0.27, 0.1], [0.36, 0]], 10, TONE.brass, TONE.brass, 0.1, false, 1, new THREE.Matrix4().makeTranslation(0, 5.55, 0));
  return joined(q);
}

export interface Railroad { add: THREE.Object3D[]; small: THREE.Object3D[]; /** Whether the bells of each crossing ring now, and which signals still stand. */ ring: (east: boolean, west: boolean, time: number, stands: (signal: number) => boolean) => void }

/** Everything of the railway that stands still, and the lamps at its crossings. `k` collects what can be drawn together with other things. */
export function railroad(track: Track, k: Cloth, mat: THREE.Material, phone: boolean): Railroad {
  planks(track, k);
  for (const { from, to } of railBridges()) bridge([from, to], track, k);
  const ends = (['west', 'east'] as const).flatMap((e) => mouth(track, e, k, phone));
  const line = wires(track, k, phone);
  const lamps: XYZ[] = [];
  const which: number[] = [];
  const posts = copies(signal(), mat, signals().map(({ x, z, yaw, crossing }) => {
    const m = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(SIGNAL.size, SIGNAL.size, SIGNAL.size)).setPosition(x, track.heightAt(x, z), z);
    for (const s of [-1, 1]) lamps.push(new THREE.Vector3(s * 0.72, 2.95, -0.34).applyMatrix4(m).toArray());
    which.push(crossing, crossing);
    return { m };
  }), !phone);
  const [all, none] = [Array.from({ length: posts.count }, (_, i) => { const m = new THREE.Matrix4(); posts.getMatrixAt(i, m); return m; }), new THREE.Matrix4().makeScale(0, 0, 0)];
  const blink = blinkers(lamps, which);
  const shown = all.map(() => true);
  return {
    add: [rails(), ...sleepers(track, mat, phone), ...ends, line, posts, blink.mesh], small: [blink.mesh],
    ring: (east, west, time, stands) => {
      for (const i of all.keys()) if (shown[i] !== stands(i)) {
        shown[i] = !shown[i];
        posts.setMatrixAt(i, shown[i] ? all[i] : none);
        posts.instanceMatrix.needsUpdate = true;
        blink.break(i, !shown[i]);
      }
      blink.ring(east, west, time);
    },
  };
}

/** Red lamps that light up in turn. Far away they stay a few pixels wide, because they are there to be seen from afar. */
function blinkers(list: XYZ[], which: number[]): { mesh: THREE.Mesh; ring: (east: boolean, west: boolean, time: number) => void; break: (signal: number, broken: boolean) => void } {
  const quad = new THREE.PlaneGeometry(2, 2);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quad.index;
  geo.setAttribute('position', quad.attributes.position);
  const at = new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((p, i) => [...p, which[i] * 2 + (i % 2)])), 4);
  geo.setAttribute('aAt', at);
  geo.instanceCount = list.length;
  const uniforms = { uOn: { value: new THREE.Vector4() } };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms,
    vertexShader: /* glsl */ `attribute vec4 aAt; uniform vec4 uOn; varying vec2 vU; varying float vB;
      void main(){
        vec4 m = viewMatrix * vec4(aAt.xyz, 1.0); float d = -m.z;
        vB = uOn[int(aAt.w + 0.5)] * smoothstep(0.5, 2.0, d); vU = position.xy;
        m.xy += position.xy * max(1.5, d * 0.021); m.z += min(0.7, d * 0.06);
        gl_Position = vB > 0.01 ? projectionMatrix * m : vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `varying vec2 vU; varying float vB;
      void main(){
        float d = length(vU), a = max(0.0, 1.0 - d), core = smoothstep(0.30, 0.20, d);
        gl_FragColor = vec4((vec3(1.0,0.045,0.015) * (a * a * 0.75 + core * 2.2) + vec3(1.0,0.5,0.34) * smoothstep(0.18, 0.05, d)) * vB, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return {
    mesh,
    // The lamps of a broken signal are deep below the ground.
    break: (i, broken) => {
      for (const k of [i * 2, i * 2 + 1]) at.setY(k, list[k][1] - (broken ? 999 : 0));
      at.needsUpdate = true;
    },
    ring: (east, west, time) => {
      // Each lamp fades in and out quickly, as a bulb does.
      const beat = (t: number): number => smoothstep(0, 0.14, t % 1) * smoothstep(0.62, 0.48, t % 1);
      const [a, b] = [beat(time * 1.15), beat(time * 1.15 + 0.5)];
      uniforms.uOn.value.set(east ? a : 0, east ? b : 0, west ? a : 0, west ? b : 0);
      mesh.visible = east || west;
    },
  };
}

/** Whether a place is inside one of the two tunnels, and how deep, for the light on the ground. */
export function tunnelShade(track: Track): { sun: Float32Array; sky: Float32Array } {
  const { nx, nz, cell, halfX, halfZ } = track.world;
  const [sun, sky] = [new Float32Array(track.heights.length).fill(1), new Float32Array(track.heights.length).fill(1)];
  for (let ix = 0; ix <= nx; ix++) for (let iz = Math.floor((halfZ - 24) / cell); iz <= (halfZ + 24) / cell; iz++) {
    const [u, side] = byRails(ix * cell - halfX, iz * cell - halfZ);
    const deep = max(MOUTHS.west - u, u - MOUTHS.east);
    if (deep < -1 || abs(side) > 9) continue;
    const k = ix * (nz + 1) + iz;
    sun[k] = 0;
    sky[k] = 0.5 * smoothstep(12, 0, deep) ** 2;
  }
  return { sun, sky };
}
