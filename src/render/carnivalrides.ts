import * as THREE from 'three';
import { turnAt } from '../sim/fair';
import { alongWay, BARREL, BOARDS, BOOTHS, booths, isDoor, MACHINE, machines, POSTS, postsAt, TUNNEL } from '../sim/maps/carnivalwalls';
import { clamp, lerp, noise, rng } from '../sim/noise';
import type { Deck } from '../sim/course';
import type { Sample, Track } from '../sim/track';
import type { Pool } from './carnival';
import { type Bulb, Cloth, copies, joined, one, raceTime, shines, swag, two } from './carnivalkit';
import { sheet, still } from './coastkit';
import type { XYZ } from './kit';
import { isMain, off, onto, placeOn, routeOf, type Where } from './roadside';
import { noiseTile } from './rock';

const { abs, sin, cos, atan2, PI, max, sqrt } = Math;
export interface Gather { k: Cloth; lights: Bulb[]; glows: { x: number; y: number; z: number; size: number; colour: string; much?: number }[]; pools: Pool[] }

/** White timber with crosses under the coaster, bulbs along its sides, and golden arches over its crests. */
export function coaster(track: Track, g: Gather, phone: boolean): void {
  const main = new Set(track.routes.filter(isMain).flatMap((r) => r.samples));
  for (const d of track.decks) if (main.has(d.samples[0])) timber(track, d, g, phone);
}
function timber(track: Track, deck: Deck, { k, lights, glows }: Gather, phone: boolean): void {
  const rows: { p: Sample; low: number }[] = [];
  for (let i = 3; i < deck.samples.length - 3; i += 6) rows.push({ p: deck.samples[i], low: track.heightAt(deck.samples[i].x, deck.samples[i].z) });
  const wide = (p: Sample): number => p.half - 0.4;
  rows.forEach(({ p, low }, i) => {
    const high = p.y - low;
    const w = wide(p);
    // Nobody can drive between the legs, but everybody can drive under the beams.
    const from = 4.6 - high;
    if (high > 5) {
      const top = -1;
      k.rod(0.16, off(p, -w, from), off(p, w, from), '#efeaf6', 0.14, 4);
      k.rod(0.13, off(p, -w, from), off(p, w, top), '#dcd4ea', 0.14, 4).rod(0.13, off(p, w, from), off(p, -w, top), '#dcd4ea', 0.14, 4);
    }
    const next = rows[i + 1];
    if (!next || high < 5 || next.p.y - next.low < 5) return;
    const from2 = 4.6 - (next.p.y - next.low);
    for (const s of [-1, 1]) {
      k.rod(0.15, off(p, s * w, from), off(next.p, s * w, from2), '#efeaf6', 0.14, 4);
      k.rod(0.12, off(p, s * w, from), off(next.p, s * w, -1), '#dcd4ea', 0.14, 4).rod(0.12, off(p, s * w, -1), off(next.p, s * w, from2), '#dcd4ea', 0.14, 4);
    }
  });
  deck.samples.forEach((p, i) => {
    if (i % 2) return;
    for (const s of [-1, 1]) { const [x, y, z] = off(p, s * (p.half + 0.45), 1.15); lights.push({ x, y, z, k: i / 2 + 900, size: 1.05 }); }
  });
  // An arch stands on the rails at every crest.
  const crests = deck.samples.filter((p, i) => i > 12 && i < deck.samples.length - 8 && p.y > Math.max(...deck.samples.slice(max(0, i - 9), i).map((q) => q.y)) && p.y >= Math.max(...deck.samples.slice(i, i + 10).map((q) => q.y)) && p.y > deck.samples[i - 9].y + 0.8);
  crests.forEach((p, n) => {
    const m = onto(p);
    const w = p.half + 0.55;
    const arc = Array.from({ length: 13 }, (_, i): XYZ => { const a = (i / 12) * PI; return [cos(a) * w, 0.6 + sin(a) ** 0.8 * 9.2, 0]; });
    k.within(m, (q) => q.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc.map((c) => new THREE.Vector3(...c))), phone ? 14 : 24, 0.28, 6), ['#ff4fa0', '#38e1ee', '#ffd23c'][n % 3], 0.8));
    for (let i = 0; i <= 18; i++) { const a = (i / 18) * PI; const c = new THREE.Vector3(cos(a) * w, 0.6 + sin(a) ** 0.8 * 9.2 + 0.35, 0).applyMatrix4(m); lights.push({ x: c.x, y: c.y, z: c.z, k: i, size: 1.35, colour: n % 3 }); }
    glows.push({ x: p.x, y: p.y + 7, z: p.z, size: 15, colour: ['#ff4fa0', '#38e1ee', '#ffd23c'][n % 3], much: 0.16 });
  });
}

/** A row of stalls stands under the striped roofs that people drive on. */
export function roofs(track: Track, { k, lights, pools }: Gather): void {
  const deck = track.decks.find((d) => d.samples.some((p) => routeOf(track, BOOTHS.road).samples.includes(p)))!;
  const paint = ['#d8283f', '#1f9fc4', '#7a3bd0', '#f08a1c'];
  booths().forEach((p, i) => {
    const { long, half, high, nose } = BOOTHS;
    k.within(onto(p), (q) => {
      // Both ends are pointed, and striped as a warning.
      for (const end of [-1, 1]) for (let n = 0; n < 6; n++) for (const s of [-1, 1]) {
        const at = (t: number, y: number): THREE.Vector3 => new THREE.Vector3(s * half * (1 - t), y, end * (long / 2 + nose * t));
        const g = new THREE.BufferGeometry().setFromPoints([at(n / 6, -0.6), at(n / 6, high), at((n + 1) / 6, high), at((n + 1) / 6, -0.6)]);
        g.setIndex(end * s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
        g.computeVertexNormals();
        q.add(g, n % 2 ? '#fff1d2' : '#d8283f', 0.5);
      }
      q.box([half * 2, 1.1, long], [0, 0.35, 0], paint[i % 4], 0.22).box([half * 2 + 0.3, 0.16, long + 0.2], [0, 0.98, 0], '#fff1d2', 0.35);
      // The light inside comes out over the counters on both sides.
      q.box([half * 2 - 1.4, high - 1, long - 0.5], [0, (high + 1) / 2, 0], '#ffa94a', 0.8);
      for (const z of [-long / 2 + 0.15, 0, long / 2 - 0.15]) for (const x of [-half + 0.12, half - 0.12]) q.box([0.24, high - 0.9, 0.24], [x, high / 2 + 0.5, z], '#fff1d2', 0.3);
      const r = rng(i + 5);
      // Prizes hang in a row.
      for (const s of [-1, 1]) for (let n = 0; n < 6; n++) q.ball(0.3 + r() * 0.16, [s * (half - 0.45), 2.1 + r() * 0.45, (n / 5 - 0.5) * (long - 1.6)], ['#ff5fa2', '#6fd3ff', '#8be36a', '#ffe15a', '#c79bff', '#ff8a4a'][(n + i) % 6], 0.5, 1);
    });
    for (const s of [-1, 1]) pools.push({ x: p.x - p.tz * s * 6, z: p.z + p.tx * s * 6, r: 9, colour: '#ffae52', much: 0.75 });
  });
  // The edge of the cloth hangs down in points.
  const n = deck.samples.length;
  for (const s of [-1, 1]) for (let i = 2; i < n - 1; i++) {
    const [a, b] = [deck.samples[i], deck.samples[i + 1]];
    for (const t of [0, 0.5]) {
      const [p, q] = [t, t + 0.5].map((u): Where => ({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u), tx: a.tx, tz: a.tz }));
      const o = s * (a.half + 0.66);
      const g = new THREE.BufferGeometry().setFromPoints([off(p, o, -0.8), off(q, o, -0.8), [0, 1, 2].map((j) => (off(p, o, -1.75)[j] + off(q, o, -1.75)[j]) / 2) as XYZ].map((v) => new THREE.Vector3(...v)));
      g.setIndex(s > 0 ? [0, 2, 1] : [0, 1, 2]);
      g.computeVertexNormals();
      k.add(g, (i * 2 + t * 2) % 2 ? '#fff1d2' : '#1fb4c8', 0.35);
    }
    if (i % 2 === 0) { const [x, y, z] = off(a, s * (a.half + 0.7), 1.05); lights.push({ x, y, z, k: i / 2, size: 1.05 }); }
  }
}

/** A purple cannon with golden rings. The road goes in at its back and leaves it at the leap. */
export function cannon(track: Track, { k, lights, glows, pools }: Gather, phone: boolean): { at: THREE.Vector3; way: THREE.Vector3 } {
  const at = alongWay(BARREL.road);
  const { from, to, r, lift, thick } = BARREL;
  const r0 = routeOf(track, BARREL.road);
  // The road climbs before the leap, and the barrel points the same way.
  const [a, b] = [at(from), at(to)];
  const [ya, yb] = [placeOn(r0, from).y, placeOn(r0, to - 1).y];
  const [p, q] = [new THREE.Vector3(a.x, ya + lift, a.z), new THREE.Vector3(b.x, yb + lift, b.z)];
  const way = q.clone().sub(p);
  const long = way.length();
  way.normalize();
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 1, 0).cross(way).normalize(), new THREE.Vector3(), way);
  const left = new THREE.Vector3(0, 1, 0).cross(way).normalize();
  m.makeBasis(left, way.clone().cross(left), way).setPosition(p);
  const seg = phone ? 18 : 30;
  const out = r + thick;
  k.within(m, (c) => {
    // Along Y of the turned shape is along the road. The inside is a second skin that looks inwards.
    const lie = new THREE.Matrix4().makeRotationX(PI / 2);
    c.within(lie, (t) => {
      t.turned([[out + 0.3, -1.6], [out + 0.5, 0], [out + 0.2, long * 0.45], [out - 0.25, long - 4], [out + 0.9, long - 0.6], [out + 0.9, long + 0.4]], seg, '#6d2fd0', '#8443ee', [0.26, 0.26, 0.22, 0.22, 0.3, 0.3]);
      t.turned([[r, long + 0.4], [r, long * 0.66], [r, long * 0.33], [r, -1.6]], seg, '#3a1d72', '#4b2790', [0.9, 0.3, 0.25, 0.4]);
      t.turned([[out + 0.9, long + 0.4], [r, long + 0.4]], seg, '#ffd23c', '#ffd23c', 0.7).turned([[r, -1.6], [out + 0.3, -1.6]], seg, '#ffd23c', '#ffd23c', 0.7);
      for (const y of [-0.6, long * 0.3, long * 0.62, long - 3.6]) t.add(new THREE.TorusGeometry(out + (y < 0 ? 0.45 : 0.15), 0.5, 6, seg).rotateX(PI / 2).translate(0, y, 0), '#ffd23c', 0.5);
    });
    // Rings of light run ahead of whoever is inside.
    for (let i = 0; i < 5; i++) c.add(new THREE.TorusGeometry(r - 0.1, 0.13, 4, seg).translate(0, 0, 3 + i * (long - 6) / 4), i % 2 ? '#38e1ee' : '#ff4fa0', 2.2);
    // Golden stars on its flanks.
    for (const s of [-1, 1]) for (const z of [long * 0.16, long * 0.47, long * 0.8]) {
      const star = new THREE.Shape(Array.from({ length: 10 }, (_, i) => new THREE.Vector2(sin((i / 5) * PI) * (i % 2 ? 0.8 : 1.9), cos((i / 5) * PI) * (i % 2 ? 0.8 : 1.9))));
      const g = new THREE.ExtrudeGeometry(star, { depth: 0.3, bevelEnabled: false }).translate(0, 0, out - 0.05).rotateY(s * PI / 2).rotateZ(s * 0.42).translate(0, 0, z);
      c.add(g, '#ffe27a', 1.1);
    }
  });
  // A fuse burns at its back, high above the road.
  const back = new THREE.Vector3(0, out + 0.4, 1.4).applyMatrix4(m);
  const fuse = [0, 1, 2, 3, 4].map((i) => back.clone().add(new THREE.Vector3(sin(i * 1.4) * 0.8, i * 1.15, cos(i * 1.7) * 0.6)));
  k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(fuse), 12, 0.2, 5), '#fff1d2', 0.3);
  const tip = fuse[4];
  lights.push({ x: tip.x, y: tip.y + 0.2, z: tip.z, k: 0, size: 3, colour: '#ffb040' }, { x: tip.x, y: tip.y + 0.2, z: tip.z, k: 1, size: 2.6, colour: '#ff7a2a' }, { x: tip.x, y: tip.y + 0.2, z: tip.z, k: 2, size: 2.8, colour: '#ffe07a' });
  const mouth = new THREE.Vector3(0, 0, long + 0.6).applyMatrix4(m);
  for (const [z, n, c] of [[long + 0.5, 30, 2], [-1.7, 30, 0]] as const) for (let i = 0; i < n; i++) {
    const u = (i / n) * 2 * PI;
    const w = new THREE.Vector3(cos(u) * (out + 0.7), sin(u) * (out + 0.7), z).applyMatrix4(m);
    if (w.y > track.heightAt(w.x, w.z) + 0.3) lights.push({ x: w.x, y: w.y, z: w.z, k: i, size: 1.4, colour: c });
  }
  glows.push({ x: mouth.x, y: mouth.y + 1, z: mouth.z, size: 17, colour: '#b06cff', much: 0.3 }, { x: p.x, y: p.y, z: p.z, size: 15, colour: '#ff6fc0', much: 0.22 });
  pools.push({ x: a.x, z: a.z, r: 22, colour: '#c07cff', much: 0.8 }, { x: b.x, z: b.z, r: 24, colour: '#ffb04a', much: 0.6 });
  for (let d = from + 5; d < to; d += 9) { const s = at(d); pools.push({ x: s.x, z: s.z, r: 9, colour: d % 2 ? '#ff6fc0' : '#6fd8ff', much: 0.7 }); }
  return { at: mouth, way };
}

/** A ghost is a sheet with two holes for its eyes, a mouth, and a hem that waves. */
function ghost(phone: boolean): THREE.BufferGeometry {
  const k = new Cloth();
  const [cols, rows] = [phone ? 10 : 16, phone ? 6 : 9];
  k.add(sheet(rows, cols, (i, j) => {
    const [t, a] = [i / rows, (j / cols) * 2 * PI];
    const r = t < 0.35 ? sqrt(1 - (1 - t / 0.35) ** 2) * 0.85 : 0.85 + (t - 0.35) * 0.75 + (t > 0.7 ? sin(a * 5) * 0.16 * (t - 0.7) * 3.3 : 0);
    return [cos(a) * r, 1.4 - t * 3, sin(a) * r * 0.9];
  }), '#c4f5de', 0.36);
  for (const s of [-1, 1]) k.ball([0.17, 0.27, 0.12], [s * 0.3, 0.75, 0.80], '#0a1420', 0, 1).ball([0.2, 0.2, 0.5], [s * 1.0, 0.05, 0.6], '#c4f5de', 0.36, 1);
  return joined(k.ball([0.2, 0.32, 0.12], [0, 0.2, 0.93], '#0a1420', 0, 1));
}

/** The dark tunnel of the ghost train, with green lamps, a skeleton that waves at its door, and ghosts under its roof. */
export function ghosts(track: Track, { k, lights, glows, pools }: Gather, mat: THREE.Material, phone: boolean): { add: THREE.Object3D[]; tick: (t: number) => void } {
  const at = alongWay(TUNNEL.road);
  const { from, to, half, out, high, piece } = TUNNEL;
  const n = Math.ceil((to - from) / piece);
  const place = (i: number): Where => { const p = at(from + ((to - from) * i) / n); return { ...p, y: track.heightAt(p.x, p.z) }; };
  const top = high + 2.4;
  // Inside and outside, from the ground on one side over the top to the other.
  const arch = (w: number, h: number): [number, number][] => [[-w, -1.5], [-w, h * 0.42], [-w, h - 2.2], [-w * 0.62, h - 0.5], [0, h], [w * 0.62, h - 0.5], [w, h - 2.2], [w, h * 0.42], [w, -1.5]];
  const [inside, outside] = [arch(half, top - 0.5), arch(out + 0.05, top)];
  const shell = (line: [number, number][], colours: [string, string], glow: number, flip: boolean): void => {
    const [a, b] = colours.map((c) => new THREE.Color(c));
    const [across, last] = [line.length - 1, n - 1];
    const g = sheet(n, across, (i, j) => off(place(i), line[j][0], line[j][1]), (i, j) => { const c = (i + j) % 2 ? a : b; return [c.r, c.g, c.b]; }, flip);
    // The lowest part of the wall is missing where there is a door. Each square is six numbers of the index.
    g.setIndex(Array.from(g.index!.array).filter((_, q) => {
      const [i, j] = [Math.floor(q / 6 / across), Math.floor(q / 6) % across];
      return i > last || !isDoor(i, n) || (j > 0 && j < across - 1);
    }));
    k.add(g, '#ffffff', glow);
  };
  shell(inside, ['#33205c', '#271547'], 0.42, true);
  shell(outside, ['#4a2a86', '#3a2170'], 0.16, false);
  for (let i = 0; i <= n; i++) {
    const p = place(i);
    // Ribs like those of a huge skeleton hold the roof.
    // A rib between two doors ends above them, because nothing solid stands there.
    const hangs = i > 0 && isDoor(i, n) && isDoor(i - 1, n);
    const line = arch(half - 0.12, top - 0.62).slice(hangs ? 1 : 0, hangs ? -1 : undefined).map(([x, y]) => new THREE.Vector3(...off(p, x, y)));
    k.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), phone ? 14 : 22, 0.2, 5), '#d9f5e2', i % 2 ? 0.28 : 0.42);
    const s = i % 2 ? 1 : -1;
    const [x, y, z] = off(p, s * (half - 0.55), 4.6);
    k.within(onto(p), (q) => q.rod(0.05, [-s * (half - 0.1), 5.5, 0], [-s * (half - 0.55), 5.2, 0], '#d9f5e2', 0.3, 4).ball(0.33, [-s * (half - 0.55), 4.6, 0], '#7dff9a', 2.6, 1));
    lights.push({ x, y, z, k: i, size: 1.7, colour: '#5dff86' });
    glows.push({ x, y, z, size: 5.5, colour: '#4dff80', much: 0.34 });
    pools.push({ x: p.x - p.tz * s * 3, z: p.z + p.tx * s * 3, r: 10, colour: '#58ff8c', much: 1.25 });
    // Shields hang in a row over the road, and light up green.
    if (i > 0 && i < n && i % 3 === 0) k.within(onto(p, p.y + top - 2.9), (q) => q.turned([[0.01, -0.75], [0.75, -0.45], [0.9, 0.1], [0.55, 0.65], [0, 0.8]], 8, '#ff8a2a', '#ff6a1f', 0.95).rod(0.08, [0, 0.7, 0], [0, 1.9, 0], '#3a7a3a', 0.4, 4));
  }
  // A beam over every door, and a post on both sides of it.
  const mid = (half + out) / 2;
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    const [p, q] = [place(i), place(i + 1)];
    if (isDoor(i, n)) k.rod(0.5, off(p, s * mid, top * 0.42), off(q, s * mid, top * 0.42), '#7a4fd0', 0.4, 6);
    if (i > 0 && isDoor(i, n) !== isDoor(i - 1, n)) k.rod(0.46, off(p, s * mid, -1), off(p, s * mid, top * 0.42), '#7a4fd0', 0.4, 6);
  }
  // Both ends have a front with teeth above the road, eyes that glow, and a sign of bones.
  for (const [i, turn] of [[0, 0], [n, PI]] as const) {
    const m = onto(place(i)).multiply(new THREE.Matrix4().makeRotationY(turn));
    k.within(m, (q) => {
      const s = new THREE.Shape();
      const edge: [number, number][] = [[-9.3, -1], [-9.0, 9], [-10.2, 11.5], [-7.4, 13.2], [-6.6, 17.4], [-3.8, 14.8], [0, 19.4], [3.8, 14.8], [6.6, 17.4], [7.4, 13.2], [10.2, 11.5], [9.0, 9], [9.3, -1]];
      s.moveTo(...edge[0]);
      for (const p of edge.slice(1)) s.lineTo(...p);
      s.lineTo(half, -1);
      for (const p of arch(half, top - 0.6).reverse().slice(1)) s.lineTo(...p);
      // The feet are only as wide as the solid walls.
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.9, bevelEnabled: false }).translate(0, 0, -0.9);
      const v = g.attributes.position;
      for (let c = 0; c < v.count; c++) if (abs(v.getX(c)) > 7.6 && v.getY(c) < 9.5) v.setX(c, Math.sign(v.getX(c)) * 7.55);
      g.computeVertexNormals();
      q.add(g, '#5a2fa6', 0.32);
      for (const o of [-1, 1]) {
        q.ball([1.5, 1.75, 0.4], [o * 3.0, 13.4, -1.0], '#0c0a22', 0, 2).ball([1.05, 1.2, 0.4], [o * 3.0, 13.2, -1.2], '#7dff9a', 1.7, 2).ball([0.4, 0.55, 0.3], [o * 2.75, 13.1, -1.6], '#0c0a22', 0, 1);
        q.rod(0.32, [o * 1.6, 15.9, -1.1], [o * 4.7, 15.1, -1.1], '#0c0a22', 0, 5);
      }
      // Teeth hang from the top of the door, well above every roof and camera.
      for (let t = -4; t <= 4; t++) q.add(new THREE.ConeGeometry(0.62, 1.7 - abs(t) * 0.12, 4).rotateX(PI).translate(t * 1.28, top - 1.55 - abs(t) ** 2 * 0.055, -0.6), '#fff6dc', 0.55);
      for (const o of [-1, 1]) {
        q.rod(0.2, [o * 5.2, 11.3, -1.1], [o * 8.6, 12.2, -1.1], '#e8f7ea', 0.5, 6);
        for (const [x, y] of [[5.1, 11.55], [5.2, 11.0], [8.7, 12.45], [8.75, 11.9]]) q.ball(0.32, [o * x, y, -1.1], '#e8f7ea', 0.5, 1);
      }
    });
    const line = arch(half + 0.5, top + 0.3);
    line.slice(1, -1).forEach(([x, y], j) => { if (!j) return; const [px, py] = line[j]; for (let t = 0; t < 4; t++) { const c = new THREE.Vector3(lerp(px, x, t / 4), lerp(py, y, t / 4), -1.1).applyMatrix4(m); lights.push({ x: c.x, y: c.y, z: c.z, k: j * 4 + t, size: 1.3, colour: '#6dff90' }); } });
    const c = new THREE.Vector3(0, 11, -3).applyMatrix4(m);
    glows.push({ x: c.x, y: c.y, z: c.z, size: 24, colour: '#58ff8c', much: 0.24 });
    const d = new THREE.Vector3(0, 0, -7).applyMatrix4(m);
    pools.push({ x: d.x, z: d.z, r: 20, colour: '#58ff8c', much: 0.95 });
  }
  // Striped boards lead in whoever comes from the side.
  const [away, close] = [from - BOARDS.before, from].map((d): Where => { const p = at(d); return { ...p, y: track.heightAt(p.x, p.z) }; });
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
    const board = (t: number, up: number): THREE.Vector3 => new THREE.Vector3(...off(away, s * BOARDS.off, up)).lerp(new THREE.Vector3(...off(close, s * half, up)), t);
    const g = new THREE.BufferGeometry().setFromPoints([board(i / 6, -1), board((i + 1) / 6, -1), board((i + 1) / 6, BOARDS.high), board(i / 6, BOARDS.high)]);
    g.setIndex(s > 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    k.add(g, i % 2 ? '#d9f5e2' : '#7a4fd0', 0.6);
  }
  // A skeleton sits on the front and waves.
  const bone = (q: Cloth, a: XYZ, b: XYZ, r = 0.17): void => void q.rod(r, a, b, '#f4fff0', 0.6, 5).ball(r * 1.6, a, '#f4fff0', 0.6, 1).ball(r * 1.6, b, '#f4fff0', 0.6, 1);
  const body = new Cloth();
  body.ball([0.95, 1.0, 0.9], [0, 4.6, 0], '#f4fff0', 0.6, 2).box([0.9, 0.55, 0.7], [0, 3.7, -0.2], '#f4fff0', 0.6);
  for (const s of [-1, 1]) body.ball([0.27, 0.32, 0.2], [s * 0.38, 4.6, -0.82], '#0c0a22', 0, 1);
  body.ball([0.1, 0.16, 0.1], [0, 4.2, -0.9], '#0c0a22', 0, 0).box([0.75, 0.07, 0.1], [0, 3.72, -0.56], '#0c0a22');
  bone(body, [0, 0.4, 0], [0, 3.2, 0], 0.15);
  for (let i = 0; i < 4; i++) body.add(new THREE.TorusGeometry(0.85 - i * 0.09, 0.1, 5, 14).rotateX(PI / 2).scale(1, 1, 0.75).translate(0, 2.9 - i * 0.45, 0), '#f4fff0', 0.6);
  bone(body, [-1.0, 3.1, 0], [1.0, 3.1, 0], 0.13);
  for (const s of [-1, 1]) { bone(body, [s * 0.4, 0.3, 0], [s * 0.75, 0.2, -1.9]); bone(body, [s * 0.75, 0.2, -1.9], [s * 0.8, -1.7, -2.1]); }
  bone(body, [1.0, 3.1, 0], [1.7, 1.7, -0.4]);
  bone(body, [1.7, 1.7, -0.4], [1.2, 0.5, -1.2]);
  // A top hat makes him a gentleman.
  body.add(new THREE.CylinderGeometry(0.75, 0.68, 1.2, 12).translate(0, 6.05, 0.05), '#7a3bff', 0.35).add(new THREE.CylinderGeometry(1.2, 1.2, 0.12, 14).translate(0, 5.45, 0.05), '#7a3bff', 0.35).add(new THREE.CylinderGeometry(0.72, 0.72, 0.25, 12).translate(0, 5.62, 0.05), '#ffd23c', 0.8);
  const arm = new Cloth();
  bone(arm, [0, 0, 0], [-1.1, 1.0, -0.2]);
  bone(arm, [-1.1, 1.0, -0.2], [-1.0, 2.7, -0.3]);
  for (let i = -2; i <= 2; i++) bone(arm, [-1.0, 2.7, -0.3], [-1.0 + i * 0.24, 3.45 - abs(i) * 0.1, -0.35], 0.07);
  const door = onto(place(0));
  const [sits, waves] = [body.build(mat), arm.build(mat)];
  const man = new THREE.Group();
  man.applyMatrix4(door.clone().multiply(new THREE.Matrix4().makeScale(1.25, 1.25, 1.25).setPosition(0, 18.4, -0.6)));
  waves.position.set(-1, 3.1, 0);
  man.add(sits, waves);

  // The ghosts fly up and down under the roof, and never come lower than a truck is high.
  const list = Array.from({ length: phone ? 5 : 8 }, (_, i) => ({ d: from + 9 + ((to - from - 18) * i) / (phone ? 4 : 7), side: i % 2 ? 1 : -1, beat: 0.8 + (i % 3) * 0.25, phase: i * 1.9 }));
  const mesh = copies(ghost(phone), mat, list.map(() => ({ m: new THREE.Matrix4() })), false);
  mesh.frustumCulled = false;
  const [m, q, scale, e, pos] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Euler(), new THREE.Vector3()];
  const spots = list.map((g) => Array.from({ length: 13 }, (_, i) => { const p = at(g.d - 6 + i); return { ...p, y: track.heightAt(p.x, p.z) }; }));
  return {
    add: [man, mesh],
    tick: (t) => {
      waves.rotation.z = sin(t * 4.2) * 0.42 - 0.1;
      sits.rotation.z = sin(t * 2.1) * 0.05;
      list.forEach((g, i) => {
        const u = 6 + sin(t * g.beat * 0.6 + g.phase) * 5.5;
        const p = spots[i][Math.round(u)];
        const [x, y, z] = off(p, g.side * (3.6 + sin(t * g.beat * 1.3 + g.phase) * 0.9), 7.6 + sin(t * g.beat * 2 + g.phase) * 0.45);
        e.set(sin(t * g.beat + g.phase) * 0.15, atan2(p.tx, p.tz) + PI + sin(t * 0.7 + g.phase) * 0.7, sin(t * g.beat * 1.7 + g.phase) * 0.2);
        mesh.setMatrixAt(i, m.compose(pos.set(x, y, z), q.setFromEuler(e), scale.setScalar(0.92)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** One horse of the merry-go-round, with its golden pole. It looks along +Z. */
function horse(phone: boolean): THREE.BufferGeometry {
  const k = new Cloth();
  const d = 1;
  k.ball([0.5, 0.56, 1.15], [0, 0, 0], '#ffffff', one(0.4), d).ball([0.32, 0.72, 0.42], [0, 0.72, 0.98], '#ffffff', one(0.4), 1, new THREE.Euler(0.5, 0, 0)).ball([0.24, 0.27, 0.55], [0, 1.28, 1.38], '#ffffff', one(0.4), 1, new THREE.Euler(0.45, 0, 0));
  for (const s of [-1, 1]) {
    k.rod(0.13, [s * 0.27, -0.3, 0.8], [s * 0.3, -0.75, 1.35], '#ffffff', one(0.4), 5, 0.1).rod(0.1, [s * 0.3, -0.75, 1.35], [s * 0.3, -1.2, 1.05], '#ffffff', one(0.4), 5, 0.12);
    k.rod(0.14, [s * 0.27, -0.3, -0.85], [s * 0.3, -0.9, -1.2], '#ffffff', one(0.4), 5, 0.1).rod(0.1, [s * 0.3, -0.9, -1.2], [s * 0.3, -1.4, -1.5], '#ffffff', one(0.4), 5, 0.12);
    k.add(new THREE.ConeGeometry(0.08, 0.26, 4).translate(s * 0.13, 1.62, 1.22), '#ffffff', one(0.4));
  }
  k.ball([0.12, 0.75, 0.4], [0, 1.05, 0.62], '#ffffff', two(0.6), 1, new THREE.Euler(0.5, 0, 0)).ball([0.16, 0.65, 0.22], [0, -0.15, -1.3], '#ffffff', two(0.6), 1, new THREE.Euler(0.45, 0, 0));
  k.ball([0.54, 0.2, 0.45], [0, 0.45, -0.05], '#ffffff', two(0.6), 1).add(new THREE.TorusGeometry(0.55, 0.06, 4, 12).scale(1, 1.05, 1).translate(0, 0, 0.45), '#ffd23c', 0.8);
  return joined(k.rod(0.08, [0, -1.1, 0], [0, 4, 0], '#ffd23c', 0.9, 6));
}

/** The floor in the road that turns, and high above it a roof from which horses hang. */
export function merry(track: Track, { k, lights, glows, pools }: Gather, mat: THREE.Material, phone: boolean, lap: number): { add: THREE.Object3D[]; ground: THREE.Mesh; tick: (time: number) => void } {
  const { floor } = track.map.fair!;
  const y = track.heightAt(floor.x, floor.z);
  // The floor lies on the ground like paint, and only its picture turns.
  const [rings, seg] = [8, phone ? 40 : 64];
  const flat = sheet(rings, seg, (i, j) => {
    const [r, a] = [max(0.01, (i / rings) * floor.r), (j / seg) * 2 * PI];
    const [x, z] = [floor.x + cos(a) * r, floor.z + sin(a) * r];
    return [x, track.heightAt(x, z) + 0.05, z];
  }, undefined, true);
  const paint = new THREE.MeshStandardMaterial({ roughness: 0.42, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -20 });
  const turn = { value: 0 };
  paint.customProgramCacheKey = () => 'carnivalfloor';
  paint.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTurn: turn, uRace: raceTime, uTile: { value: noiseTile() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vF;').replace('#include <begin_vertex>', `#include <begin_vertex>\nvF = position.xz - vec2(${floor.x.toFixed(3)}, ${floor.z.toFixed(3)});`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vF; uniform float uTurn, uRace; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `
        // A point of the floor goes round against the clock as seen from above, just as it carries people.
        float cs = cos(uTurn), sn = sin(uTurn); vec2 f = mat2(cs, -sn, sn, cs) * vF;
        float r = length(f), px = fwidth(r) + 1e-3, a = atan(f.y, f.x) / 6.2831853, n = 16.0, w = r * 6.2831853 / n;
        float s = abs(fract(a * n * 0.5) - 0.5) * 2.0 * w;
        vec3 c = mix(vec3(0.93,0.16,0.35), vec3(1.0,0.92,0.76), smoothstep(-px, px, s - w * 0.5));
        float glow = 0.17;
        // Golden rings, arrows that show which way it goes, and a star in the middle.
        c = mix(c, vec3(1.0,0.82,0.24), smoothstep(0.12 + px, 0.12, abs(r - 6.0)));
        float lane = abs(r - 10.4) / 1.5, bend = fract(a * 12.0 + lane * 0.05);
        float arrow = smoothstep(1.0, 1.0 - px, lane) * step(0.18 + lane * 0.34, bend) * step(bend, 0.42 + lane * 0.34);
        c = mix(c, vec3(0.30,0.10,0.52), arrow);
        float t = abs(fract(a * 5.0) - 0.5) * 2.0;
        c = mix(c, vec3(1.0,0.86,0.30), smoothstep(px, -px, r - mix(1.5, 3.9, t * t)));
        float rim = smoothstep(${(floor.r - 1.15).toFixed(2)} - px, ${(floor.r - 1.15).toFixed(2)}, r);
        c = mix(c, vec3(1.0,0.78,0.20), rim); glow += rim * 0.35;
        // Lamps in the rim.
        float k = floor(a * 48.0), b = length(vec2((fract(a * 48.0) - 0.5) * r * 0.1309, r - ${(floor.r - 0.58).toFixed(2)}));
        float on = step(mod(k - floor(uRace * 3.0), 3.0), 0.5), lamp = smoothstep(0.30 + px, 0.24, b);
        c = mix(c, vec3(1.0,0.96,0.86), lamp); glow += lamp * (0.6 + 2.4 * on);
        c *= 0.86 + 0.14 * smoothstep(0.3, 0.55, texture2D(uTile, f * 0.05).r);
        diffuseColor = vec4(pow(c, vec3(2.0)), smoothstep(${floor.r.toFixed(2)}, ${floor.r.toFixed(2)} - px, r));`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * glow;');
  };
  const ground = still(new THREE.Mesh(flat, paint));
  ground.receiveShadow = true;

  // Four striped posts beside the road carry the roof.
  const posts = postsAt(lap);
  for (const p of posts) {
    const low = track.heightAt(p.x, p.z);
    k.within(new THREE.Matrix4().makeTranslation(p.x, low, p.z), (q) => {
      for (let i = 0; i < 10; i++) q.rod(POSTS.r, [0, i * (POSTS.high / 10), 0], [0, (i + 1) * (POSTS.high / 10), 0], i % 2 ? '#fff1d2' : '#ff4fa0', 0.45, 10);
      q.turned([[0.8, -0.5], [0.8, 0.35], [0.45, 0.6]], 10, '#ffd23c', '#ffd23c', 0.4).ball(0.75, [0, POSTS.high - 0.2, 0], '#ffd23c', 0.7, 1);
    });
  }
  const R = floor.r + 1.2;
  const high = y + POSTS.high;
  const cloth = new Cloth();
  const seg2 = 24;
  cloth.turned([[R + 0.5, 0.2], [R * 0.55, 3.6], [1.5, 7.6]], seg2, '#d8283f', '#fff1d2', [0.34, 0.28, 0.24], false, phone ? 1 : 2);
  // The ceiling is mirrors and lamps, and people see it from below.
  cloth.turned([[1.5, 1.3], [R * 0.5, 0.9], [R + 0.4, 0.15]].reverse() as [number, number][], seg2, '#ffb0d0', '#ffe9b8', 0.62, false, 1);
  cloth.turned([[R + 0.45, -1.1], [R + 0.55, 0.3]], seg2 * 2, '#7a3bd0', '#ffd23c', 0.5);
  cloth.turned([[1.7, 7.4], [1.1, 9.0], [0.1, 10.6]], 12, '#ffd23c', '#7a3bd0', 0.5).ball(0.7, [0, 11, 0], '#ffd23c', 1.4, 1);
  const crown = still(cloth.build(mat), new THREE.Matrix4().makeTranslation(floor.x, high, floor.z));
  for (let i = 0; i < 72; i++) { const a = (i / 72) * 2 * PI; lights.push({ x: floor.x + cos(a) * (R + 0.7), y: high + 0.35, z: floor.z + sin(a) * (R + 0.7), k: i, size: 1.25 }); }
  for (let i = 0; i < 12; i++) for (let j = 1; j < 6; j++) { const [a, r] = [(i / 12) * 2 * PI, 1.8 + (j / 6) * (R - 1.4)]; const t = r / (R + 0.5); lights.push({ x: floor.x + cos(a) * r, y: high + (t > 0.55 ? lerp(3.6, 0.2, (t - 0.55) / 0.45) : lerp(7.6, 3.6, (t - 0.09) / 0.46)) + 0.35, z: floor.z + sin(a) * r, k: 90 - j, size: 1.1, colour: i % 3 }); }
  glows.push({ x: floor.x, y: high, z: floor.z, size: 30, colour: '#ffb45a', much: 0.2 });
  pools.push({ x: floor.x, z: floor.z, r: 30, colour: '#ffc27a', much: 0.85 });

  // The horses hang from the roof and go up and down over the heads of everybody.
  const count = phone ? 10 : 14;
  const herd = copies(horse(phone), mat, Array.from({ length: count }, (_, i) => ({ m: new THREE.Matrix4(), one: ['#ffffff', '#ffd9ea', '#d8f0ff', '#fff0c4'][i % 4], two: ['#ff4fa0', '#38b8ee', '#ffb52e', '#9a5bff'][i % 4] })), false);
  herd.frustumCulled = false;
  const [m, q, at, size, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(1.25, 1.25, 1.25), new THREE.Vector3(0, 1, 0)];
  return {
    add: [crown, herd], ground,
    tick: (time) => {
      const now = turnAt(time);
      // `mat2(cs, -sn, sn, cs)` turns a place back by the angle that the floor has turned by.
      turn.value = -now % (2 * PI);
      for (let i = 0; i < count; i++) {
        const a = -(now + (i / count) * 2 * PI);
        const r = i % 2 ? R - 2.6 : R - 5.8;
        at.set(floor.x + cos(-a) * r, high - 1.55 + sin(time * 1.9 + i * 2.1) * 0.45, floor.z + sin(-a) * r);
        // They look the way that they go.
        herd.setMatrixAt(i, m.compose(at, q.setFromAxisAngle(up, a + PI), size));
      }
      herd.instanceMatrix.needsUpdate = true;
    },
  };
}

/** The bumpers of a pinball table. They light up for a moment whenever they throw somebody off. */
export function bumpers(track: Track, { lights, pools }: Gather, mat: THREE.Material, phone: boolean): { add: THREE.Object3D[]; hit: (i: number) => void; tick: (dt: number) => void } {
  const list = track.map.fair!.bumpers;
  const seg = phone ? 14 : 24;
  const k = new Cloth();
  // They are 1.65 metres high in the rules, for a radius of 1.5.
  k.turned([[1.02, -0.3], [1.02, 0.12], [0.84, 0.18], [0.84, 0.62]], 2, '#ffd23c', '#ffd23c', [0.3, 0.4, 0.6, 0.6], false, seg / 2);
  k.turned([[0.84, 0.6], [1.02, 0.66], [1.02, 0.86], [0.9, 0.98]], 2, '#ff4fa0', '#ff4fa0', [0.7, 1, 1, 0.7], false, seg / 2);
  k.turned([[0.9, 0.98], [0.5, 1.07], [0.36, 1.09]], 12, '#ff3d92', '#fff1d2', 0.55, false, 2).turned([[0.36, 1.09], [0, 1.13]], 2, '#e8252f', '#e8252f', 1.2, false, seg / 2);
  const mesh = copies(joined(k), mat, list.map((b) => ({ m: new THREE.Matrix4().makeScale(b.r, b.r, b.r).setPosition(b.x, track.heightAt(b.x, b.z), b.z) })));
  const flash = list.map(() => 0);
  const own = list.map(() => ({ value: 0 }));
  const shine = list.map((b, i) => {
    const y = track.heightAt(b.x, b.z);
    for (let n = 0; n < 12; n++) lights.push({ x: b.x + cos((n / 12) * 2 * PI) * b.r, y: y + 1.5, z: b.z + sin((n / 12) * 2 * PI) * b.r, k: n, size: 0.75, colour: i % 2 ? 1 : 2 });
    pools.push({ x: b.x, z: b.z, r: 9, colour: '#ff5fb0', much: 0.9 });
    return shines([{ x: b.x, y: y + 1.3, z: b.z, size: 7, colour: '#ffb0dc', much: 1.5 }, { x: b.x, y: y + 1.3, z: b.z, size: 3.2, colour: '#ffffff', much: 2 }], own[i]);
  });
  const [m, size, at, q] = [new THREE.Matrix4(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion()];
  const tick = (dt: number): void => {
    let moved = false;
    list.forEach((b, i) => {
      shine[i].visible = flash[i] > 0;
      if (flash[i] <= 0) return;
      moved = true;
      flash[i] = max(0, flash[i] - dt / 0.45);
      own[i].value = flash[i] ** 1.5;
      const s = b.r * (1 + 0.28 * sin(flash[i] * PI) * flash[i]);
      mesh.setMatrixAt(i, m.compose(at.set(b.x, track.heightAt(b.x, b.z), b.z), q, size.set(s, b.r * (1 - 0.2 * flash[i]), s)));
    });
    if (moved) mesh.instanceMatrix.needsUpdate = true;
  };
  return { add: [mesh, ...shine], hit: (i) => (flash[i] = 1), tick };
}

/** Popcorn, knee-deep on the road, out of a machine that has fallen over beside it. Whoever drives through it pushes it aside. */
export function popcorn(track: Track, { k, lights, pools, glows }: Gather, mat: THREE.Material, phone: boolean): THREE.Object3D[] {
  const { corn } = track.map.fair!;
  const r = rng(41);
  const bed = new THREE.MeshStandardMaterial({ roughness: 0.85, transparent: true, depthWrite: true });
  bed.customProgramCacheKey = () => 'popcorn';
  bed.onBeforeCompile = (s) => {
    s.uniforms.uTile = { value: noiseTile() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aDeep; varying float vDeep; varying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = aDeep; vW = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDeep; varying vec3 vW; uniform sampler2D uTile;')
      .replace('#include <color_fragment>', /* glsl */ `
        // Two layers of round, puffed grains. Each lies in a square of its own, and the higher one hides the other.
        vec4 o = texture2D(uTile, vW.xz * 0.031 + 0.4);
        if (vDeep + (o.r - 0.5) * 0.9 < 0.10) discard;
        float far = 1.0 - smoothstep(16.0, 55.0, length(vViewPosition)), top = 0.0, tint = 0.5;
        if (far > 0.0) for (int i = 0; i < 8; i++) {
          vec2 q = mat2(0.8, 0.6, -0.6, 0.8) * vW.xz * (i < 4 ? 4.2 : 5.3) + (i < 4 ? 0.0 : 7.3), id = floor(q - 0.5) + vec2(i % 2, (i / 2) % 2);
          vec3 h = fract(sin(vec3(dot(id, vec2(127.1, 311.7)), dot(id, vec2(269.5, 183.3)), dot(id, vec2(419.2, 371.9)))) * 43758.5);
          vec2 e = q - id - 0.25 - h.xy * 0.5; float a = atan(e.y, e.x), r = length(e) / (0.62 + 0.10 * sin(a * 3.0 + h.z * 6.3) + 0.07 * sin(a * 5.0 + h.x * 6.3));
          float high = sqrt(max(0.0, 1.0 - r * r)) * (0.75 + 0.25 * h.z);
          if (high > top) { top = high; tint = h.x; }
        }
        vec3 c = mix(vec3(1.0,0.78,0.34), vec3(1.0,0.93,0.70), smoothstep(0.1, 0.6, tint));
        c = mix(vec3(0.99,0.86,0.55), c * mix(vec3(0.70,0.47,0.22), vec3(1.0), smoothstep(0.0, 0.75, top)), far);
        diffuseColor.rgb = pow(c, vec3(2.0));`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * 0.22;');
  };
  // A burst grain, lumpy and with a brown heart.
  const grain = new THREE.IcosahedronGeometry(1, 0);
  const v = grain.attributes.position;
  for (let i = 0; i < v.count; i++) {
    const [x, y, z] = [v.getX(i), v.getY(i), v.getZ(i)];
    const f = 0.62 + 0.85 * abs(noise(x * 2.9 + 7, z * 2.9 + y * 2.3));
    v.setXYZ(i, x * f, y * f * 0.85, z * f);
  }
  const shape = joined(new Cloth().add(grain, '#ffffff', one(0.45)));
  const out: THREE.Object3D[] = [];
  const mains = track.routes.filter((q) => q.name.startsWith('main'));
  corn.forEach(([from, to]) => {
    const road = mains.find((q) => q.s0 <= from && q.s1 >= to)!;
    const at = (s: number): Sample => track.sampleAt(road, s);
    const [rows, cols] = [Math.round((to - from + 8) / 1.25), 18];
    const deep: number[] = [];
    const g = sheet(rows, cols, (i, j) => {
      const s = from - 4 + ((to - from + 8) * i) / rows;
      const w = ((j / cols) * 2 - 1) * 9.3;
      const [p, q] = [at(s), at(s + 2)];
      const t = clamp((s - p.s) / max(0.1, q.s - p.s), 0, 1);
      const [x, z] = [lerp(p.x, q.x, t) - p.tz * w, lerp(p.z, q.z, t) + p.tx * w];
      const edge = Math.min(1, (s - from + 4) / 6, (to + 4 - s) / 6, (9.3 - abs(w)) / 1.6);
      const much = clamp(edge, 0, 1) * (0.62 + 0.55 * noise(x * 0.16, z * 0.16) + 0.25 * noise(x * 0.6, z * 0.6));
      deep.push(max(0, much));
      return [x, track.heightAt(x, z) + 0.03 + max(0, much) * 0.30, z];
    });
    g.setAttribute('aDeep', new THREE.Float32BufferAttribute(deep, 1));
    const mesh = still(new THREE.Mesh(g, bed));
    mesh.receiveShadow = true;
    out.push(mesh);
    const list = Array.from({ length: phone ? 300 : 900 }, () => {
      const s = from - 5 + r() * (to - from + 10);
      const w = (r() * 2 - 1) * (r() < 0.2 ? 12 : 9.2);
      const p = at(s);
      const along = (r() - 0.5) * 2;
      const [x, z] = [p.x - p.tz * w + p.tx * along, p.z + p.tx * w + p.tz * along];
      const size = 0.085 + r() ** 2 * 0.10;
      return {
        m: new THREE.Matrix4().compose(new THREE.Vector3(x, track.heightAt(x, z) + 0.05 + r() * 0.24, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(r() * 6, r() * 6, r() * 6)), new THREE.Vector3(size, size, size)),
        one: ['#fff0c0', '#ffe08a', '#ffd05a', '#fff4d8'][Math.floor(r() * 4)],
      };
    });
    out.push(copies(shape, mat, list, false));
    for (let s = from; s < to; s += 16) { const p = at(s); pools.push({ x: p.x, z: p.z, r: 17, colour: '#ffcf8a', much: 0.5 }); }
  });
  // Red and white machines lie on their sides, and their lamps are still on.
  machines().forEach((p, i) => {
    const s = 1;
    const { long, wide, high } = MACHINE;
    k.within(onto({ ...p, y: track.heightAt(p.x, p.z) }).multiply(new THREE.Matrix4().makeRotationY(0.08)), (q) => {
      // It has fallen along the road: its roof is at +Z.
      q.box([wide * 2, high * 0.92, long * 0.9], [0, high * 0.46 - 0.05, -long * 0.5], '#d8283f', 0.35).box([wide * 1.8, high * 0.86, long * 0.75], [0, high * 0.45, long * 0.32], '#ffe08a', 1.5);
      for (const x of [-1, 1]) for (const y of [0.06, 0.9]) q.box([0.16, 0.16, long * 0.85], [x * wide * 0.92, high * y, long * 0.32], '#fff1d2', 0.5);
      q.within(new THREE.Matrix4().makeRotationX(PI / 2).setPosition(0, high * 0.46, long * 0.7), (c) => c.turned([[wide * 1.12, 0], [wide * 0.8, 0.5], [0.1, 0.95]], 10, '#d8283f', '#fff1d2', 0.5));
      for (const x of [-1, 1]) q.add(new THREE.TorusGeometry(0.75, 0.1, 5, 16).rotateY(PI / 2).translate(x * wide * 1.02, high * 0.5, -long * 0.82), '#ffd23c', 0.5);
      for (let n = 0; n < 3; n++) q.box([wide * 2.02, high * 0.12, long * 0.91], [0, high * (0.14 + n * 0.28), -long * 0.5], '#fff1d2', 0.35);
      // What poured out of it lies beside it.
      for (let n = 0; n < 7; n++) q.ball([0.9 + (n % 3) * 0.3, 0.35 + (n % 2) * 0.2, 0.9], [s * (1.2 + n * 0.32), 0.1, long * 0.75 + sin(n * 2.4) * 0.9], n % 2 ? '#fff6da' : '#ffe9a8', 0.25, 1);
    });
    const [x, y, z] = off({ ...p, y: track.heightAt(p.x, p.z) }, 0, 1.4);
    glows.push({ x, y, z, size: 9, colour: '#ffb45a', much: 0.3 });
    pools.push({ x, z, r: 13, colour: '#ffb45a', much: 0.9 });
    lights.push(...swag(off({ ...p, y }, -wide, 1), off({ ...p, y }, wide, 1), 4, 0, i, { size: 0.9 }));
  });
  return out;
}
