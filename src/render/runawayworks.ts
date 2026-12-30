import * as THREE from 'three';
import { buildings, inMine, THICK } from '../sim/maps/runawayscene';
import { GUARD, guards, MINE, mineEnds } from '../sim/maps/runawayworks';
import { lerp, noise, rng, smoothstep } from '../sim/noise';
import { buildProps } from '../sim/props';
import type { Race } from '../sim/race';
import type { Track } from '../sim/track';
import { blocks, Cloth, copies, joined, shines } from './carnivalkit';
import { sheet, still } from './coastkit';
import type { Particles } from './fx';
import type { XYZ } from './kit';
import { holesOf, isMain, off, onto, placeOn, roofShade, type Where } from './roadside';
import { boulderGeometry, rockMaterial } from './rock';
import { LAMPS, mineLamps } from './runaway';
import { dusty, TONE } from './runawaykit';
import { railroad, tunnelShade } from './runawayrails';
import { signs } from './runawaysigns';
import { TrainModel } from './runawaytrain';

const { abs, max, min, PI } = Math;

/** Where neither the sun nor much of the sky gets to: the mine and the two tunnels. */
export function runawayShade(track: Track): { sun: Float32Array; sky: Float32Array } {
  const [from, to] = mineEnds();
  const [a, b] = [roofShade(track, [{ route: MINE.road, from: from + 1, to: to - 1, sky: 0.34 }]), tunnelShade(track)];
  return { sun: a.sun.map((v, i) => min(v, b.sun[i])), sky: a.sky.map((v, i) => min(v, b.sky[i])) };
}

/** The mine: rough rock between frames of old timber, lamps that hang from the beams, and the ridge above it. */
function mine(track: Track, k: Cloth, lights: { x: number; y: number; z: number; size: number; colour: string; much?: number }[], phone: boolean): THREE.Mesh {
  const at = inMine();
  const { half, high } = MINE;
  const [from, to] = mineEnds();
  const lamps = mineLamps();
  for (const { d, side } of lamps) {
    const p = at(d);
    const [x, y, z] = off(p, side * LAMPS.side * 0.8, LAMPS.up);
    k.rod(0.035, off(p, side * LAMPS.side * 0.8, high), [x, y + 0.3, z], TONE.iron, 0, 4).box([0.36, 0.46, 0.36], [x, y, z], '#ffd27a', 3.2).box([0.44, 0.08, 0.44], [x, y + 0.27, z], TONE.iron);
    lights.push({ x, y, z, size: 2.8, colour: '#ffb04a', much: 0.55 });
  }
  // The frames. Each has two posts that lean in a little, a beam, and two braces.
  const n = Math.round((to - from) / 6.5);
  for (let i = 0; i <= n; i++) {
    const p = at(from + ((to - from) * i) / n);
    const end = i === 0 || i === n;
    const r = end ? 0.42 : 0.27;
    const tone = [TONE.wood, '#6c5644', '#836c58'][i * 5 % 3];
    for (const s of [-1, 1]) k.rod(r, off(p, s * (half - 0.05), -0.6), off(p, s * (half - 0.35), high - 0.2), tone, 0, end ? 8 : 5).rod(r * 0.6, off(p, s * (half - 0.3), high - 1.9), off(p, s * (half - 1.9), high - 0.25), TONE.dark, 0, 4);
    k.rod(r * 1.05, off(p, -half - (end ? 1.6 : 0), high - 0.2), off(p, half + (end ? 1.6 : 0), high - 0.2), tone, 0, end ? 8 : 5);
    if (!end) continue;
    // A sign, two lamps and a rough wall of boards above both ends, so that people see where the hole is.
    const s = i ? 1 : -1;
    const q = at(from + ((to - from) * i) / n + s * 0.5);
    k.within(onto(q), (c) => {
      for (let j = 0; j < 9; j++) c.box([1.62, 1.5 + abs(noise(j * 3.3, i)) * 1.3, 0.16], [-6.6 + j * 1.65, high + 0.75, 0], [TONE.wood, TONE.pale, '#6c5644'][j * 7 % 3]);
      c.box([6.2, 1.5, 0.2], [0, high + 1.5, s * 0.2], TONE.yellow, 0.1).box([5.8, 1.14, 0.22], [0, high + 1.5, s * 0.22], '#2a2020');
      // A pick and a hammer, crossed.
      for (const t of [-1, 1]) c.box([2.2, 0.14, 0.06], [0, high + 1.5, s * 0.36], TONE.pale, 0.15, [0, 0, t * 0.5]).box([0.24, 0.62, 0.08], [t * 0.93, high + 1.5 + 0.5, s * 0.37], '#d8dcdc', 0.15, [0, 0, t * 0.5]);
      for (const x of [-2.3, 2.3]) c.box([0.36, 0.36, 0.06], [x, high + 1.5, s * 0.36], TONE.yellow, 0.2, [0, 0, PI / 4]);
      for (const x of [-4.4, 4.4]) c.rod(0.04, [x, high - 0.3, s * 0.3], [x, high - 0.9, s * 0.3], TONE.iron, 0, 4).box([0.44, 0.55, 0.44], [x, high - 1.15, s * 0.3], '#ffd27a', 3.2);
    });
    for (const x of [-4.4, 4.4]) { const [a, b, c] = off(q, x, high - 1.15); lights.push({ x: a, y: b, z: c, size: 2.6, colour: '#ffb04a', much: 0.45 }); }
  }
  // The rock itself.
  const rows = Math.round((to - from) / (phone ? 6 : 3.4));
  const inside: [number, number][] = [[-half, -0.8], [-half - 0.25, 1.6], [-half - 0.1, 3.9], [-half + 0.45, 5.8], [-half + 2, high + 0.25], [0, high + 0.5], [half - 2, high + 0.25], [half - 0.45, 5.8], [half + 0.1, 3.9], [half + 0.25, 1.6], [half, -0.8]];
  const outside: [number, number][] = [[-14, -0.5], [-10.5, 4], [-half - 3, high + 0.6], [-half - 0.8, high + THICK + 0.4], [-3, high + THICK + 1.2], [0, high + THICK + 1.6], [3, high + THICK + 1.2], [half + 0.8, high + THICK + 0.4], [half + 3, high + 0.6], [10.5, 4], [14, -0.5]];
  const cols = inside.length - 1;
  const spot = (i: number): Where => at(from + ((to - from) * i) / rows);
  const wall = (i: number, j: number): XYZ => {
    const [x, y] = inside[j];
    const out = 0.85 * max(0, noise(i * 0.7 + 3, j * 0.9)) + 0.3 * max(0, noise(i * 1.9, j * 2.1));
    const l = Math.hypot(x, y - 2) || 1;
    return off(spot(i), x + (x / l) * out, y + ((y - 2) / l) * out);
  };
  const ridge = (i: number, j: number): XYZ => {
    const p = spot(i);
    const [x, y] = outside[j];
    const [px, , pz] = off(p, x, 0);
    // Its sides go down into the ground, wherever that is.
    const foot = j === 0 || j === cols;
    const land = track.heightAt(px, pz);
    const up = p.y + y + (1.6 * noise(i * 0.4, j * 0.7) + 0.6 * noise(i * 1.1, j * 1.6)) * smoothstep(0, 2, min(i, rows - i));
    return [px, foot ? land - 2 : j === 1 || j === cols - 1 ? max(up, land - 0.4) : up, pz];
  };
  const lit = (g: THREE.BufferGeometry, sun: number, sky: (i: number) => number): THREE.BufferGeometry => {
    const count = g.attributes.position.count;
    return g.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(count * 2).map((_, q) => (q % 2 ? sky(Math.floor((q >> 1) / (cols + 1))) : sun)), 2));
  };
  const day = (i: number): number => smoothstep(26, 0, (min(i, rows - i) * (to - from)) / rows);
  const spots = lamps.map(({ d, side }) => off(at(d), side * LAMPS.side * 0.8, LAMPS.up));
  const hall = lit(sheet(rows, cols, wall, (i, j) => {
    const q = wall(i, j);
    let warm = 0;
    for (const l of spots) warm += (1 + ((l[0] - q[0]) ** 2 + (l[1] - q[1]) ** 2 + (l[2] - q[2]) ** 2) / 14) ** -1.6;
    return [1 + warm * 5.2, 1 + warm * 3.1, 1 + warm * 1.2];
  }, true), 0, (i) => 0.30 + 0.5 * day(i));
  const parts = [hall, lit(sheet(rows, cols, ridge), 1, () => 1)];
  for (const end of [0, 1]) parts.push(lit(sheet(1, cols, (a, j) => (a ? ridge(end * rows, j) : wall(end * rows, j)), undefined, end === 1), 1, () => 0.9));
  const rock = rockMaterial(1, false, 'mesa');
  rock.defines = { ...rock.defines, LIT: '' };
  rock.side = rock.shadowSide = THREE.DoubleSide;
  const mesh = new THREE.Mesh(joined({ list: parts } as Cloth), rock);
  mesh.castShadow = mesh.receiveShadow = true;
  return still(mesh);
}

/** The tower of timber over the shaft, with its two wheels. It is so tall that everybody sees from the road where the mine is. */
function headframe(k: Cloth): void {
  const p = inMine()(mineEnds()[0] + 34);
  const [low, top] = [4.5, 27];
  k.within(onto(p), (c) => {
    const leg = (y: number, sx: number, sz: number): XYZ => { const t = (y - low) / (top - low); return [sx * lerp(5.6, 2.1, t), y, sz * lerp(5.2, 2.1, t)]; };
    const tones = [TONE.wood, '#6c5644', TONE.pale];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.rod(0.42, leg(low, sx, sz), leg(top, sx, sz), TONE.wood, 0, 7, 0.32);
    const floors = [low + 3.5, 12.5, 17, 21.5, top - 0.6];
    floors.forEach((y, i) => {
      for (const s of [-1, 1]) {
        c.rod(0.24, leg(y, -1, s), leg(y, 1, s), tones[i % 3], 0, 5).rod(0.24, leg(y, s, -1), leg(y, s, 1), tones[(i + 1) % 3], 0, 5);
        const next = floors[i + 1];
        if (!next) continue;
        c.rod(0.15, leg(y, -1, s), leg(next, 1, s), TONE.dark, 0, 4).rod(0.15, leg(y, 1, s), leg(next, -1, s), TONE.dark, 0, 4).rod(0.15, leg(y, s, -1), leg(next, s, 1), TONE.dark, 0, 4);
      }
    });
    // Two long legs hold it from behind.
    for (const s of [-1, 1]) c.rod(0.4, [s * 5, low - 1, 21], [s * 2, top - 1, 1.6], TONE.wood, 0, 7, 0.3);
    for (const t of [0.3, 0.55, 0.78]) c.rod(0.2, [lerp(-5, -2, t), lerp(low - 1, top - 1, t), lerp(21, 1.6, t)], [lerp(5, 2, t), lerp(low - 1, top - 1, t), lerp(21, 1.6, t)], TONE.dark, 0, 4);
    c.box([6.4, 0.3, 6.4], [0, top, 0], TONE.pale);
    for (const s of [-1, 1]) {
      const y = top + 2.3;
      c.add(new THREE.TorusGeometry(2.1, 0.17, 6, 22).rotateY(PI / 2), TONE.red, 0.05, new THREE.Matrix4().makeTranslation(s * 1.1, y, 0));
      for (let i = 0; i < 4; i++) c.box([0.09, 4.1, 0.12], [s * 1.1, y, 0], TONE.iron, 0, [(i / 4) * PI, 0, 0]);
      c.box([0.3, 2.5, 0.4], [s * 2.1, top + 1.3, 0], TONE.wood).box([0.3, 2.5, 0.4], [s * 0.35, top + 1.3, 0], TONE.wood);
      c.rod(0.045, [s * 1.1, y + 1.9, 0.9], [s * 1.1, low + 1, 26], TONE.iron, 0, 3);
    }
    // A small roof of rusty sheets.
    c.roof(6, 1.7, 6.2, [0, top + 5.2, 0], TONE.rust);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.rod(0.16, [sx * 2.6, top, sz * 2.7], [sx * 2.6, top + 5.3, sz * 2.7], TONE.dark, 0, 4);
    c.box([4.4, 1.5, 0.16], [0, top - 2.6, -2.75], TONE.yellow, 0.1).box([4.1, 1.2, 0.18], [0, top - 2.6, -2.77], '#2a2020');
    for (const [x, w] of [[-1.25, 1], [0, 1], [1.25, 1]]) c.box([0.34 * w, 0.72, 0.2], [x, top - 2.6, -2.79], TONE.yellow, 0.2, [0, 0, x * 0.35]);
  });
}

/** Ore carts, towers with water for the engine, a shed, and stacks of sleepers. */
function yard(track: Track, k: Cloth): void {
  buildings().forEach(({ what, x, z, yaw }, i) => {
    const y = track.heightAt(x, z);
    k.within(new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z), (c) => {
      if (what === 'cart') {
        for (const s of [-1, 1]) {
          c.box([0.09, 0.14, 4.6], [s * 0.6, 0.08, 0], '#b9b4ae').box([0.1, 1.05, 2.9], [s * 0.86, 1.3, 0], TONE.rust, 0, [0, 0, s * -0.18]);
          c.box([1.75, 1.05, 0.1], [0, 1.3, s * 1.42], '#9c4d2c').box([2.02, 0.12, 0.14], [0, 1.82, s * 1.46], '#5e2f1c').box([0.14, 0.12, 3], [s * 0.97, 1.82, 0], '#5e2f1c');
          for (const t of [-0.8, 0.8]) c.add(new THREE.CylinderGeometry(0.33, 0.33, 0.12, 10).rotateZ(PI / 2), TONE.iron, 0, new THREE.Matrix4().makeTranslation(s * 0.6, 0.45, t));
        }
        for (let t = -2; t <= 2; t += 0.8) c.box([1.9, 0.12, 0.24], [0, 0, t], TONE.dark);
        const heap = boulderGeometry(i % 6, true).clone().scale(0.95, 0.55, 1.4);
        heap.deleteAttribute('color');
        c.box([1.5, 0.2, 2.7], [0, 0.75, 0], TONE.iron).add(heap, i % 2 ? '#e8b13a' : '#6f6a72', 0, new THREE.Matrix4().makeTranslation(0, 1.7, 0));
      } else if (what === 'tower') {
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) c.rod(0.24, [sx * 2.5, -1, sz * 2.5], [sx * 1.9, 6.6, sz * 1.9], TONE.wood, 0, 6);
        for (const s of [-1, 1]) c.rod(0.12, [-2.4, 0.6, s * 2.4], [2, 5.8, s * 2], TONE.dark, 0, 4).rod(0.12, [2.4, 0.6, s * 2.4], [-2, 5.8, s * 2], TONE.dark, 0, 4).rod(0.12, [s * 2.4, 0.6, -2.4], [s * 2, 5.8, 2], TONE.dark, 0, 4);
        c.box([5.4, 0.3, 5.4], [0, 6.7, 0], TONE.dark).turned([[2.55, 6.85], [2.4, 10.6]].reverse() as [number, number][], 18, TONE.wood, '#8a7158');
        for (const up of [7.5, 8.8, 10.1]) c.add(new THREE.CylinderGeometry(2.56 - (up - 6.85) * 0.04, 2.57 - (up - 6.85) * 0.04, 0.13, 18, 1, true), TONE.iron, 0, new THREE.Matrix4().makeTranslation(0, up, 0));
        c.rod(2.95, [0, 10.6, 0], [0, 12.4, 0], TONE.rust, 0, 18, 0.15);
        // The pipe that fills the engine points at the rails.
        c.rod(0.17, [2.3, 7.4, 0], [5.4, 6.2, 0], '#c7cccc', 0, 7).rod(0.17, [5.4, 6.25, 0], [5.4, 5.2, 0], '#8d9494', 0, 7);
      } else if (what === 'shed') {
        c.box([6, 3.2, 13], [0, 1.4, 0], '#a5482c').roof(7.4, 1.7, 14.4, [0, 3, 0], '#8e8a84').box([6.9, 0.45, 13.9], [0, 0, 0], TONE.wood);
        for (const s of [-1, 1]) for (const t of [-4.2, 0, 4.2]) c.box([0.1, 1.4, 1.5], [s * 3, 1.85, t], TONE.white).box([0.14, 1.1, 1.2], [s * 3, 1.85, t], '#2a3a42');
        for (const s of [-1, 1]) for (let t = -6; t <= 6; t += 1.5) c.box([0.08, 3.1, 0.1], [s * 3.01, 1.45, t], '#8a3a22');
        c.box([0.12, 0.9, 6.4], [3.5, 4.05, 0], TONE.white).box([0.16, 0.62, 6], [3.52, 4.05, 0], '#7c2317');
        for (let j = 0; j < 8; j++) c.box([0.2, 0.38, 0.4 + 0.16 * (j % 2)], [3.53, 4.05, -2.45 + j * 0.7], TONE.white);
      } else for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) c.box(a % 2 ? [2.7, 0.27, 0.36] : [0.4, 0.27, 4.9], a % 2 ? [0, 0.15 + a * 0.3, (b - 2) * 1.05] : [(b - 2) * 0.62, 0.15 + a * 0.3, 0], [TONE.dark, '#5e4b3c', '#6c5644'][(a * 3 + b * 5) % 3]);
    });
  });
}

/** Timber below the bridges: caps and crosses between the legs, high enough that somebody lost below them gets through. */
function trestles(track: Track, k: Cloth): void {
  for (const d of track.decks) {
    const by = new Map<number, { x: number; z: number; low: number; high: number; side: number }[]>();
    for (const p of d.piers) {
      let [best, least] = [0, Infinity];
      d.samples.forEach((q, i) => { const e = (q.x - p.x) ** 2 + (q.z - p.z) ** 2; if (e < least) [best, least] = [i, e]; });
      const q = d.samples[best];
      by.set(best, [...by.get(best) ?? [], { ...p, side: Math.sign((p.z - q.z) * q.tx - (p.x - q.x) * q.tz) }]);
    }
    const bents = [...by].sort((a, b) => a[0] - b[0]);
    bents.forEach(([, pair], i) => {
      if (pair.length === 2) {
        const [a, b] = pair;
        const at = (p: typeof a, up: number): XYZ => [p.x, p.high + up, p.z];
        k.rod(0.34, at(a, 0.05), at(b, 0.05), TONE.wood, 0, 6).rod(0.2, at(a, -0.6), at(b, -3.6), TONE.dark, 0, 5).rod(0.2, at(b, -0.6), at(a, -3.6), TONE.dark, 0, 5).rod(0.22, at(a, -3.7), at(b, -3.7), TONE.wood, 0, 5);
      }
      for (const p of pair) {
        const q = bents[i + 1]?.[1].find((o) => o.side === p.side);
        if (q && Math.hypot(q.x - p.x, q.z - p.z) < 16) k.rod(0.18, [p.x, p.high - 0.4, p.z], [q.x, q.high - 3.9, q.z], TONE.dark, 0, 5).rod(0.18, [q.x, q.high - 0.4, q.z], [p.x, p.high - 3.9, p.z], TONE.dark, 0, 5).rod(0.2, [p.x, p.high - 3.8, p.z], [q.x, q.high - 3.8, q.z], TONE.wood, 0, 5);
        k.box([1.7, 0.7, 1.7], [p.x, p.low + 1.65, p.z], TONE.stone2);
      }
    });
    // Posts along both rails, with a red one at the lip and at the landing.
    for (let i = 0; i < d.samples.length; i += 3) for (const s of [-1, 1]) {
      const p = d.samples[i];
      k.box([0.3, 1.5, 0.3], off(p, s * (p.half + 0.72), 0.2), TONE.dark, 0, [0, Math.atan2(p.tx, p.tz), 0]);
    }
  }
  // Two tall posts with flags of tin on each side of every leap.
  for (const [i, r] of track.routes.entries()) {
    const way = track.net!.ways[i];
    for (const { d } of holesOf(way).filter((h) => h.length > 20)) for (const s of [-1, 1]) {
      const p = placeOn(r, d - 1.5);
      const { deck } = way;
      const o = s * (p.half + (deck ? 1 : 1.2));
      const low = deck ? -0.8 : track.heightAt(...(([x, , z]) => [x, z] as [number, number])(off(p, o, 0))) - p.y - 0.8;
      k.rod(0.16, off(p, o, low), off(p, o, 4.6), TONE.white, 0, 6);
      k.within(onto(p), (c) => { for (let j = 0; j < 4; j++) c.box([1.5, 0.36, 0.09], [-(o + s * 0.85), 4.3 - j * 0.36, 0], j % 2 ? TONE.white : '#e0301c', 0.12); });
    }
  }
}

/** High walls of boards on the outside of the bends, with posts behind them, and arrows that point the way on. */
function walls(k: Cloth): void {
  const { high, thick } = GUARD;
  const low = -0.9;
  for (const line of guards()) line.slice(1).forEach((b, i) => {
    const a = line[i];
    const along = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
    const long = along.length();
    along.divideScalar(long);
    const left = new THREE.Vector3(0, 1, 0).cross(along).normalize();
    const m = new THREE.Matrix4().makeBasis(left, along.clone().cross(left), along).setPosition((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    k.within(m, (c) => {
      const rows = 5;
      const each = (high - 0.12 - low) / rows;
      for (let j = 0; j < rows; j++) c.box([thick * 0.55, each - 0.05, long + 0.06], [-thick * 0.32, low + each * (j + 0.5), 0], [TONE.wood, TONE.pale, '#6c5644', '#836c58'][(i * 3 + j * 5) % 4]);
      c.box([thick + 0.12, 0.14, long + 0.1], [-thick / 2, high - 0.05, 0], TONE.dark);
      for (const z of [-long / 2, 0]) c.box([thick * 0.5, high - low - 0.1, 0.32], [-thick * 0.8, (high + low) / 2, z], TONE.dark);
      // Every second piece has an arrow. The first piece still comes from further out.
      if (!i || i % 2) return;
      c.box([0.1, 1.3, 4.6], [0, 1.45, 0], TONE.yellow, 0.12);
      for (const z of [-1.35, 0, 1.35]) for (const s of [-1, 1]) c.box([0.05, 0.24, 0.98], [0.06, 1.45 + s * 0.27, z], '#1d1b1e', 0, [s * 0.72, 0, 0]);
    });
  });
}

/** Lumps of coal on the road. The black dust below them is part of the ground. */
function lumps(track: Track, mat: THREE.Material, phone: boolean): THREE.InstancedMesh[] {
  const r = rng(77);
  const g = new THREE.IcosahedronGeometry(1, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const f = 0.8 + 0.5 * abs(noise(x * 2.3 + 5, z * 2.3 + y * 1.9));
    p.setXYZ(i, x * f, y * f * 0.7, z * f);
  }
  g.computeVertexNormals();
  const shape = joined(new Cloth().add(g, '#ffffff', 100));
  const [q, turn] = [new THREE.Quaternion(), new THREE.Euler()];
  return track.map.rail!.coal.map(([from, to]) => {
    const road = track.routes.filter(isMain).find((o) => o.s0 <= from && o.s1 >= to)!;
    const list = Array.from({ length: phone ? 260 : 760 }, () => {
      const s = from - 4 + r() * (to - from + 8);
      const c = track.sampleAt(road, s);
      const side = (r() * 2 - 1) * (r() < 0.25 ? c.half + 2.5 : c.half - 0.5);
      const [x, z] = [c.x - c.tz * side + (r() - 0.5) * 2, c.z + c.tx * side + (r() - 0.5) * 2];
      const size = 0.09 + r() ** 3 * 0.30;
      return { m: new THREE.Matrix4().compose(new THREE.Vector3(x, track.heightAt(x, z) + size * 0.25, z), q.setFromEuler(turn.set(r() * 6, r() * 6, r() * 6)), new THREE.Vector3(size, size, size)), one: ['#1c1a1f', '#2b2830', '#121114'][Math.floor(r() * 3)] };
    });
    return copies(shape, mat, list, false);
  });
}

export interface Works {
  add: THREE.Object3D[];
  small: THREE.Object3D[];
  /** What only has to be drawn when it is near. */
  near: THREE.InstancedMesh[];
  timed: (time: number, race: Race | null, eye: THREE.Vector3, fx: Particles) => void;
}
/** Everything of this map that is not land, road or sky. */
export function runawayThings(track: Track, phone: boolean): Works {
  const k = new Cloth();
  const mat = dusty({ both: true });
  mat.shadowSide = THREE.FrontSide;
  const lights: Parameters<typeof shines>[0] = [];
  const line = railroad(track, k, mat, phone);
  const rock = mine(track, k, lights, phone);
  headframe(k);
  yard(track, k);
  trestles(track, k);
  walls(k);
  signs(track, k);
  const black = dusty({ both: true, rough: 0.42 });
  const coal = lumps(track, black, phone);
  const train = new TrainModel(track, phone);
  const glow = shines(lights);
  // Where the signals are in the list of everything that somebody can drive into.
  const posts = buildProps(track).flatMap((p, i) => (p.kind === 'signal' ? [i] : []));
  return {
    add: [...line.add, rock, ...blocks(k, mat, phone ? 530 : 230), ...coal, ...train.add, glow],
    small: [...line.small, glow, ...train.add], near: coal,
    timed: (time, race, eye, fx) => {
      train.draw(time, race, fx, eye);
      line.ring(!!race?.railway?.rings(0), !!race?.railway?.rings(1), time, (i) => !race?.broken.has(posts[i]));
    },
  };
}
