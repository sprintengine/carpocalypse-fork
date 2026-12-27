import * as THREE from 'three';
import { along, berth, bowAt, houseOf, SHIPS, type Ship } from '../sim/maps/coastworks';
import { clamp, lerp, noise, smoothstep } from '../sim/noise';
import { Pieces, sheet, still } from './coastkit';
import type { XYZ } from './kit';
import { made, scrapMaterial } from './scrap';
import { join } from './weld';

/** The levels of a hull from its deck down to its keel: how deep, from 0 to 1, how wide, and which paint is above it. */
const LEVELS: [deep: number, wide: number][] = [[0, 1], [0.12, 1], [0.13, 1], [0.34, 0.985], [0.56, 0.96], [0.57, 0.96], [0.8, 0.91], [1, 0.86]];

/**
 * A wrecked ship. It is drawn in its own space: X goes to the right, Y up from its deck, and it lies along -Z. Its deck is
 * what the road above it lies on, so nothing may stand up from it where people drive.
 */
function ship(s: Ship, phone: boolean): { metal: THREE.BufferGeometry[]; lit: Pieces; seat: THREE.Matrix4; lamps: XYZ[] } {
  const { at, long, half, mid } = berth(s);
  const [a, b] = [at(0), at(1)];
  const fwd = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
  const right = new THREE.Vector3(-a.tz, 0, a.tx);
  const seat = new THREE.Matrix4().makeBasis(right, new THREE.Vector3().crossVectors(right, fwd), fwd.clone().negate()).setPosition(a.x, a.y, a.z);
  const road = along(s.way);
  const track = Array.from({ length: 80 }, (_, i) => road(lerp(s.from - s.nose - 10, s.to + s.nose + 10, i / 79)));
  const v = new THREE.Vector3();
  /** How far a place on the deck is from the middle of the road. */
  const offRoad = (x: number, z: number): number => {
    v.set(x, 0, z).applyMatrix4(seat);
    return Math.min(...track.map((p) => Math.hypot(p.x - v.x, p.z - v.z)));
  };
  const metal: THREE.BufferGeometry[] = [];
  const lit = new Pieces();
  const lamps: XYZ[] = [];
  const whole = long + s.nose;
  const n = phone ? 22 : 40;
  /** From 0 at the stern to 1 at the tip of the bow. */
  const zOf = (t: number): number => (s.bow > 0 ? -t * whole : -(long - t * whole));
  const bowOf = (t: number): number => Math.max(0, (t * whole - long) / s.nose);
  const wideOf = (t: number, deep: number): number => half * bowAt(bowOf(t), deep) * (1 - 0.22 * smoothstep(0.07, 0, t) * (0.4 + deep));
  /** The bow rises, but not where the road comes across it. */
  const sheer = (t: number, x: number): number => 3.4 * bowOf(t) ** 1.4 * smoothstep(5.6, 7.2, offRoad(x, zOf(t)));
  const spots = Array.from({ length: n + 1 }, (_, i) => i / n);
  const [paint, band, under] = [new THREE.Color(s.colour), new THREE.Color(s.band), new THREE.Color('#5c2018')];
  for (const side of [-1, 1]) {
    const flip = side * s.bow < 0;
    metal.push(made(sheet(n, LEVELS.length - 1, (i, j) => {
      const [deep, wide] = LEVELS[j];
      const t = spots[i];
      const x = side * wideOf(t, deep) * wide;
      // The plates are dented, and the waves have pressed some of them in.
      const dent = j > 0 && j < 7 ? noise(i * 0.9 + side * 7, deep * 9 + s.from) * 0.16 : 0;
      return [x + side * dent, -s.deep * deep + (j === 0 ? sheer(t, x) : 0), zOf(t)];
    }, (i, j) => {
      const c = j < 2 ? band : j < 5 ? paint : under;
      const old = 0.86 + noise(i * 1.7, j * 3.1 + side) * 0.2;
      return [c.r * old, c.g * old, c.b * old];
    }, flip), 'paint'));
  }
  // The deck lies between both sides, and the stern is flat.
  metal.push(made(sheet(n, 6, (i, j) => [lerp(-1, 1, j / 6) * wideOf(spots[i], 0), -0.02, zOf(spots[i])], () => [0.22, 0.20, 0.185], s.bow < 0), 'bare'));
  metal.push(made(sheet(1, 6, (i, j) => [lerp(-1, 1, j / 6) * wideOf(0, i) * (i ? 0.86 : 1), -s.deep * i, zOf(0)], () => [band.r, band.g, band.b], s.bow < 0), 'paint'));

  // Seen from the coast road: a hole with bent ribs in it, and a row of round windows.
  const hole = lerp(0.3, 0.5, noise(s.from, 3) * 0.5 + 0.5);
  for (const side of [-1, 1]) {
    const x = (deep: number): number => side * (wideOf(hole, deep) + 0.12);
    const [r, y] = [s.nose > 20 ? 4.6 : 2.6, -s.deep * 0.36];
    const g = new THREE.CircleGeometry(1, 11).toNonIndexed();
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const w = 1 + noise(Math.round(p.getX(i) * 9) * 3.1, Math.round(p.getY(i) * 9) * 2.3 + side) * 0.55;
      p.setXYZ(i, 0, p.getY(i) * w * s.deep * 0.2, p.getX(i) * w * r);
    }
    g.computeVertexNormals();
    metal.push(made(g.translate(x(0.36), y, zOf(hole)), 'black', '#07090a'));
    for (let i = -2; i <= 2; i++) lit.rod(0.13, [x(0.2) + side * 0.03, y + s.deep * 0.17, zOf(hole) + i * r * 0.32], [x(0.5) + side * 0.03, y - s.deep * 0.18, zOf(hole) + i * r * 0.32 + 0.4], '#4a2a1c');
    for (let t = 0.1; t < 0.86; t += (phone ? 7 : 4.5) / whole) {
      if (Math.abs(t - hole) * whole < r + 2) continue;
      const glow = noise(t * 90, side) > 0.42;
      lit.add(new THREE.CylinderGeometry(0.27, 0.27, 0.1, 8).rotateZ(Math.PI / 2), glow ? '#ffc14d' : '#0a0d0f', glow ? 2.6 : 0, new THREE.Matrix4().setPosition(side * (wideOf(t, 0.2) + 0.03), -s.deep * 0.2, zOf(t)));
    }
    // An anchor hangs beside the bow.
    if (s.nose > 13) {
      const t = 1 - (s.nose * 0.42) / whole;
      const [ax, z] = [side * (wideOf(t, 0.15) + 0.3), zOf(t)];
      lit.rod(0.14, [ax, 0.3, z], [ax, -3.2, z], '#15191b').rod(0.12, [ax, -3.1, z - 0.9], [ax, -2.6, z + 0.9], '#15191b').rod(0.1, [ax, -0.7, z - 0.6], [ax, -0.7, z + 0.6], '#15191b');
    }
  }

  // The house stands beside the road, with its windows in rows. Somebody has left a few lights on.
  const [near, far] = houseOf(s);
  const h = s.house;
  const [z0, z1] = [-h.from * long, -h.to * long];
  const [wide, deep, hx, hz] = [far - near, Math.abs(z1 - z0), h.side * (near + far) / 2 - mid, (z0 + z1) / 2];
  const plate = (size: XYZ, where: XYZ, colour: string): void => {
    const c = new THREE.Color(colour);
    const g = new THREE.BoxGeometry(...size).toNonIndexed().translate(...where);
    metal.push(made(g, 'paint', `#${c.getHexString()}`));
  };
  for (let f = 0; f < h.floors; f++) {
    // Every floor is a little shorter than the one below it.
    const l = deep * (1 - f * 0.13);
    const y = f * 2.9;
    plate([wide - f * 0.15, 2.75, l], [hx, y + 1.35, hz], '#b9bdb6');
    plate([wide + 0.35, 0.16, l + 0.7], [hx, y + 2.82, hz], '#59605f');
    const count = Math.max(2, Math.round(l / 2.1));
    for (const side of [-1, 1]) for (let i = 0; i < count; i++) {
      const glow = noise(i * 5.1 + f * 3.3 + s.from, side * 2) > 0.12;
      lit.box([0.08, f === h.floors - 1 ? 1.1 : 0.72, 1.15], [hx + side * (wide / 2 - f * 0.075 + 0.03), y + 1.6, hz + ((i + 0.5) / count - 0.5) * l], glow ? '#ffc561' : '#12181b', glow ? 2.2 : 0);
    }
    for (const end of [-1, 1]) for (const x of [-0.3, 0.3]) lit.box([wide * 0.32, f === h.floors - 1 ? 1.1 : 0.72, 0.08], [hx + x * wide, y + 1.6, hz + end * (l / 2 + 0.03)], f === h.floors - 1 ? '#ffc561' : '#12181b', f === h.floors - 1 ? 2.2 : 0);
  }
  const top = h.floors * 2.9;
  if (s.nose > 13) {
    // The funnel, with a stripe of the same colour as the hull.
    const z = hz + s.bow * deep * 0.3;
    lit.rod(1.25, [hx, top - 0.2, z], [hx, top + 3.4, z + s.bow * 0.7], '#1c2224', 0, 12, 1.1).rod(1.32, [hx, top + 1.3, z + s.bow * 0.3], [hx, top + 2.4, z + s.bow * 0.52], s.colour === '#27404f' ? '#b8402c' : '#c9c4b4', 0, 12, 1.27);
  }
  const mast = (x: number, z: number, high: number, light: boolean): void => {
    lit.rod(0.24, [x, -0.3, z], [x, high, z], '#2b2f2e', 0, 7, 0.13).rod(0.1, [x - 2.1, high * 0.72, z], [x + 2.1, high * 0.72, z], '#2b2f2e').rod(0.03, [x - 2.1, high * 0.72, z], [x, high, z], '#1a1d1e', 0, 3).rod(0.03, [x + 2.1, high * 0.72, z], [x, high, z], '#1a1d1e', 0, 3);
    if (!light) return;
    lit.box([0.4, 0.4, 0.4], [x, high + 0.1, z], '#ffc14d', 5);
    lamps.push([x, high + 0.1, z]);
  };
  // Everything on the deck stands on the side of the house, away from the planks.
  const side = h.side * (near + 1.6) - mid;
  mast(side + h.side * 1.4, -(h.from > 0.4 ? 0.18 : 0.8) * long, s.nose > 13 ? 15 : 9.5, true);
  mast(hx, hz - s.bow * deep * 0.2, top + 5.5, s.nose > 13);
  const tip = zOf(1) + s.bow * 1.2;
  lit.rod(0.035, [hx, top + 5.2, hz - s.bow * deep * 0.2], [side + h.side * 1.4, s.nose > 13 ? 14.6 : 9.2, -(h.from > 0.4 ? 0.18 : 0.8) * long], '#15191a', 0, 3).rod(0.035, [side + h.side * 1.4, s.nose > 13 ? 14.6 : 9.2, -(h.from > 0.4 ? 0.18 : 0.8) * long], [0, 3.6, tip], '#15191a', 0, 3);
  if (s.crane) {
    // Its arm hangs over the road, high enough for everybody.
    const [x, z] = [side + h.side * 1.6, -s.crane * long];
    lit.rod(0.75, [x, -0.2, z], [x, 6, z], '#a8772a', 0, 8, 0.6).box([2.2, 1.9, 2.4], [x, 6.6, z], '#a8772a').box([0.1, 0.8, 1.6], [x - h.side * 1.12, 6.8, z], '#ffc561', 1.6);
    lit.rod(0.28, [x, 7.4, z], [x - h.side * 12, 13.5, z - 4], '#a8772a', 0, 4, 0.16).rod(0.04, [x, 9.8, z + 1], [x - h.side * 12, 13.5, z - 4], '#15191a', 0, 3).rod(0.04, [x - h.side * 12, 13.5, z - 4], [x - h.side * 12, 8.6, z - 4], '#15191a', 0, 3).box([0.5, 0.7, 0.5], [x - h.side * 12, 8.4, z - 4], '#3a3d3c');
  }
  // Crates and hatches fill the rest of that side, and a rail runs along the edge.
  for (let z = -4; z > -long + 4; z -= 6.5) {
    if (z < Math.max(z0, z1) + 2.5 && z > Math.min(z0, z1) - 2.5) continue;
    if (s.crane && Math.abs(z + s.crane * long) < 3.5) continue;
    if (Math.abs(z + (h.from > 0.4 ? 0.18 : 0.8) * long) < 2) continue;
    if (far - near > 3.5) plate([2.7, 0.9 + clamp(noise(z, s.from) + 0.4, 0, 1) * 1.5, 4.2], [h.side * (far - 2.2) - mid, 0.5, z], ['#5d6a66', '#6b4a32', '#3f5257'][Math.abs(Math.round(z * 3)) % 3]);
  }
  const edge = h.side * (half - 0.15);
  for (let z = -1; z > -long; z -= 3.2) lit.rod(0.05, [edge, 0, z], [edge, 1.05, z], '#aab0ab', 0, 4);
  for (const y of [0.55, 1.05]) lit.rod(0.04, [edge, y, 0], [edge, y, -long], '#aab0ab', 0, 4);
  return { metal, lit, seat, lamps };
}

/** All wrecks. Each of them is two draw calls: one for what rusts, and one for its lights, its masts and its ropes. */
export function ships(phone: boolean, glow: THREE.Material): { add: THREE.Mesh[]; lamps: { x: number; y: number; z: number; size: number }[] } {
  const rust = scrapMaterial('vec3(0.20, 0.23, 0.21)');
  rust.side = THREE.DoubleSide;
  rust.shadowSide = THREE.BackSide;
  const add: THREE.Mesh[] = [];
  const lamps: { x: number; y: number; z: number; size: number }[] = [];
  for (const s of SHIPS) {
    const { metal, lit, seat, lamps: own } = ship(s, phone);
    const hull = new THREE.Mesh(join(metal), rust);
    hull.castShadow = hull.receiveShadow = true;
    add.push(still(hull, seat), still(lit.build(glow), seat));
    for (const p of own) {
      const v = new THREE.Vector3(...p).applyMatrix4(seat);
      lamps.push({ x: v.x, y: v.y, z: v.z, size: 3.4 });
    }
  }
  return { add, lamps };
}
