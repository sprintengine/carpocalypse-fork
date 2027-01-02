import * as THREE from 'three';
import { BOX, carried, hookAt, slotsOf, type Cranes } from '../sim/cranes';
import { beamAt, CRANES, EDGE, GANGWAYS, gangwayAt, GROUND, MIDWAY, PITCH, RACKS, RAIL, RAILS, SEA, SHED, SHIP, STACKS, TANKS, ZERO } from '../sim/maps/harbour';
import { rng } from '../sim/noise';
import type { Track } from '../sim/track';
import { shines } from './carnivalkit';
import { glowing, Pieces, still } from './coastkit';
import type { Particles } from './fx';
import { boxes, harbourLight, harbourSea, LAMP, PLAGUE, type Box, type Light, type Mass } from './harbour';
import { clock } from './hell';
import type { XYZ } from './kit';

const { PI, abs, max, min, hypot, atan2 } = Math;
/** The usual containers are faded, so that those which move stand out. */
const PAINT = ['#8d3d27', '#2c5672', '#7a4a30', '#56636a', '#2f6b64', '#8f8b7a', '#6e2d2b', '#3b4d6b', '#5c5147', '#4d5a3c'];
const MOVER = '#f6c21c';
const STEEL = '#3f4a49';
const CRANE = '#c8591d';
const HULL = '#1d2426';

export interface Lamp { x: number; y: number; z: number; r: number; much: number }
/** High lamps on the walls, on the cranes and on the ship, and low ones in the shed. */
const LAMPS: Lamp[] = [
  ...[-1, 1].flatMap((s) => [-92, -36, 17, 68].map((z): Lamp => ({ x: s * (EDGE.x - 1), y: 17, z, r: 34, much: 0.95 }))),
  ...[-112, -40, 24, 80].map((x): Lamp => ({ x, y: 17, z: EDGE.north + 1, r: 34, much: 0.95 })),
  ...[-44, 44].flatMap((x) => [RAILS.yard.from, RAILS.yard.to].map((z): Lamp => ({ x, y: RAILS.yard.high - 2, z, r: 30, much: 0.75 }))),
  ...[-96, -38, 30].map((x): Lamp => ({ x, y: RAILS.ship.high - 2, z: RAILS.ship.from + 1, r: 30, much: 0.8 })),
  ...[-104, -88, -72].flatMap((x) => [-84, -68].map((z): Lamp => ({ x, y: SHED.high - 0.6, z, r: 13, much: 0.8 }))),
];

const turned = (x: number, y: number, z: number, yaw: number): THREE.Matrix4 => new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);

/** Every container that stays where it is, and what throws a shadow. */
function stacked(): { boxes: Omit<Box, 'light'>[]; masses: Mass[] } {
  const r = rng(77);
  const out: Omit<Box, 'light'>[] = [];
  const masses: Mass[] = [];
  const paint = (): THREE.Color => new THREE.Color(PAINT[Math.floor(r() * PAINT.length)]).multiplyScalar(0.8 + r() * 0.35);
  const pile = (x: number, z: number, yaw: number, high: number): void => {
    for (let i = 0; i < high; i++) {
      // They never stand quite straight on each other.
      const [a, b] = [(r() - 0.5) * 0.22, (r() - 0.5) * 0.08];
      out.push({ m: turned(x + a * Math.cos(yaw) + b * Math.sin(yaw), GROUND + BOX.high * (i * 2 + 1), z - a * Math.sin(yaw) + b * Math.cos(yaw), yaw + (r() < 0.5 ? PI : 0) + (r() - 0.5) * 0.008), tint: paint() });
    }
    masses.push({ x, z, long: BOX.long, wide: BOX.wide, yaw, top: GROUND + BOX.high * 2 * high });
  };
  for (const s of STACKS) {
    const yaw = s.turned ? PI / 2 : 0;
    s.tiers.forEach((high, i) => {
      const a = (i - (s.tiers.length - 1) / 2) * PITCH;
      for (const b of s.thin ? [0] : [-BOX.wide - 0.05, BOX.wide + 0.05]) pile(s.x + (s.turned ? b : a), s.z + (s.turned ? a : b), yaw, max(1, high - (b > 0 && high > 2 && r() < 0.35 ? 1 : 0)));
    });
  }
  // The harbour ends at a wall of containers.
  for (let z = EDGE.north + 5; z < EDGE.quay - 4; z += PITCH) for (const s of [-1, 1]) pile(s * (EDGE.x + BOX.wide), z, PI / 2, 4 + Math.floor(r() * 2.4));
  for (let x = -EDGE.x + 7; x < EDGE.x; x += PITCH) pile(x, EDGE.north - BOX.wide, 0, 4 + Math.floor(r() * 2.4));
  return { boxes: out, masses };
}

/** A beam made of four thin rods and a zigzag between them, along X or along Z. */
function lattice(k: Pieces, from: XYZ, to: XYZ, size: number, colour: string, phone: boolean): void {
  const alongX = abs(to[0] - from[0]) > abs(to[2] - from[2]);
  const long = alongX ? to[0] - from[0] : to[2] - from[2];
  const at = (t: number, side: number, up: number): XYZ => [alongX ? from[0] + long * t : from[0] + side, from[1] + up, alongX ? from[2] + side : from[2] + long * t];
  const h = size / 2;
  for (const s of [-h, h]) for (const u of [0, size]) k.rod(0.13, at(0, s, u), at(1, s, u), colour, 0, 4);
  const many = Math.round(abs(long) / (size * (phone ? 3 : 1.6)));
  for (let i = 0; i < many; i++) for (const s of [-h, h]) k.rod(0.07, at(i / many, s, i % 2 ? 0 : size), at((i + 1) / many, s, i % 2 ? size : 0), colour, 0, 3);
}

/** The shed, the tanks, the rails of the cranes, the quay, and the lamps. */
function works(phone: boolean): Pieces {
  const k = new Pieces();
  const seg = phone ? 12 : 24;
  // The shed: walls of sheet metal between posts, with a stripe of warning around each door.
  const { x, z, long, wide, high, door } = SHED;
  const wall = (at: number, a: number, b: number, doors: readonly number[], along: boolean): void => {
    let from = a;
    const put = (c: number, y: number, size: [number, number, number], colour: string): void => void k.box(along ? [size[2], size[1], size[0]] : size, along ? [at, GROUND + y, c] : [c, GROUND + y, at], colour);
    for (const d of [...doors, NaN]) {
      const to = Number.isNaN(d) ? b : d - door;
      put((from + to) / 2, high / 2 - 0.2, [to - from, high + 0.4, 0.5], '#6c7a72');
      put((from + to) / 2, 0.5, [to - from + 0.02, 1.2, 1], '#7d7a6c');
      for (let c = from + 1.2; c < to - 0.5; c += phone ? 3.4 : 1.7) put(c, high / 2 + 0.4, [0.35, high - 1, 0.74], '#59665f');
      if (!Number.isNaN(d)) {
        put(d, high - 1, [door * 2, 2, 0.5], '#6c7a72');
        for (const s of [-1, 1]) for (let i = 0; i < 6; i++) put(d + s * (door + 0.1), 0.5 + i, [0.5, 1, 1.15], i % 2 ? '#151513' : '#d9a21a');
        put(d, high - 2.1, [door * 2, 0.45, 1.05], '#d9a21a');
      }
      from = d + door;
    }
  };
  wall(z + wide, x - long, x + long, SHED.doors.south, false);
  wall(z - wide, x - long, x + long, SHED.doors.north, false);
  wall(x - long, z - wide, z + wide, SHED.doors.west, true);
  wall(x + long, z - wide, z + wide, SHED.doors.east, true);
  // Its roof has lost a few sheets, so that some light falls through.
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) {
    if ((i === 1 && s > 0) || (i === 4 && s < 0)) continue;
    k.box([long / 3 - 0.06, 0.18, wide + 1.2], [x - long + (i + 0.5) * (long / 3), GROUND + high + 2.1, z + s * (wide / 2 + 0.3)], i % 2 ? '#5d6a63' : '#6a4a38', 0, [s * 0.22, 0, 0]);
  }
  for (let i = 0; i <= 4; i++) k.box([0.3, 0.45, wide * 2], [x - long + (i * long) / 2, GROUND + high - 0.1, z], STEEL);
  for (const s of [-1, 1]) k.add(gable(wide, 4.1), '#59665f', 0, new THREE.Matrix4().makeTranslation(x + s * long, GROUND + high - 0.1, z));
  for (const [a, b] of RACKS) {
    for (const dx of [-4.9, 0, 4.9]) for (const dz of [-1.2, 1.2]) k.box([0.16, 4, 0.16], [a + dx, GROUND + 2, b + dz], '#b4551c');
    for (let i = 0; i < 3; i++) {
      k.box([10, 0.14, 2.5], [a, GROUND + 0.3 + i * 1.3, b], '#b4551c');
      for (let j = 0; j < 4; j++) if ((i * 7 + j * 3 + a) % 5) k.box([1.9, 0.75 + ((i + j) % 3) * 0.12, 2], [a - 3.6 + j * 2.4, GROUND + 0.78 + i * 1.3, b], ['#8a6a42', '#77684c', '#5d7168'][(i + j) % 3]);
    }
  }
  // The tanks, each with a stripe and a stair that winds around it.
  for (const [a, b, r] of TANKS) {
    const tall = 12;
    k.add(new THREE.CylinderGeometry(r, r, tall, seg * 2, 1, true), '#8f9684', 0, new THREE.Matrix4().makeTranslation(a, GROUND + tall / 2 - 0.1, b));
    k.add(new THREE.SphereGeometry(r, seg * 2, 5, 0, PI * 2, 0, PI / 2).scale(1, 0.2, 1), '#7d8474', 0, new THREE.Matrix4().makeTranslation(a, GROUND + tall - 0.12, b));
    for (const y of [0.25, 4, 8, 11.8]) k.add(new THREE.CylinderGeometry(r + 0.1, r + 0.1, 0.3, seg * 2, 1, true), y === 8 ? '#5f8a1c' : '#5f6658', 0, new THREE.Matrix4().makeTranslation(a, GROUND + y, b));
    for (let i = 0; i < (phone ? 14 : 28); i++) {
      const t = i / (phone ? 14 : 28);
      const turn = t * 3.4 + a;
      k.box([1, 0.1, 0.6], [a + Math.cos(turn) * (r + 0.5), GROUND + 0.4 + t * 11.4, b + Math.sin(turn) * (r + 0.5)], '#d9a21a', 0, [0, -turn, 0]);
    }
  }
  // The rails of the cranes, on posts that stand between the containers.
  for (const [zone, colour] of [['yard', CRANE], ['ship', '#8f9a8c']] as const) {
    const { from, to, high: up, x: reach } = RAILS[zone];
    const posts = zone === 'yard' ? [-104, -75.3, -44, 44, 75.3, 104] : [-96, -39, 31, 96];
    for (const c of [from, to]) {
      lattice(k, [-reach - 3, GROUND + up - 2, c], [reach + 3, GROUND + up - 2, c], 1.5, colour, phone);
      k.box([reach * 2 + 6, 0.3, 0.7], [0, GROUND + up - 0.3, c], STEEL);
      for (const a of posts) {
        const foot = zone === 'yard' ? -0.5 : SEA - GROUND - 2;
        k.box([0.9, up - 2 - foot, 0.9], [a, GROUND + (up - 2 + foot) / 2, c], colour);
        for (const s of [-1, 1]) k.rod(0.16, [a, GROUND + up - 7, c], [a + s * 5, GROUND + up - 2, c], colour, 0, 4);
        if (zone === 'ship') k.box([1.2, 0.9, max(1, abs(c - SHIP.z) - beamAt(a) + 1)], [a, GROUND - 0.9, (c + SHIP.z + Math.sign(c - SHIP.z) * beamAt(a)) / 2], colour);
      }
    }
  }
  // The quay: a wall with old tyres, bollards, and ladders.
  k.box([EDGE.x * 2 + 60, GROUND - SEA + 2.6, 0.7], [0, (GROUND + SEA - 2.6) / 2 + 0.03, EDGE.quay + 0.1], '#6a6c5e');
  for (let a = -146; a <= 146; a += 9.5) {
    if (GANGWAYS.some((g) => abs(a - g) < gangwayAt(EDGE.quay) + 1)) continue;
    k.add(new THREE.TorusGeometry(0.75, 0.3, 6, phone ? 8 : 14), '#121412', 0, new THREE.Matrix4().makeTranslation(a, GROUND - 1.1, EDGE.quay + 0.7));
  }
  for (const l of LAMPS) {
    const low = l.y < 10;
    const wallX = abs(l.x) > EDGE.x - 2;
    const [dx, dz] = low ? [0, 0] : wallX ? [-Math.sign(l.x), 0] : [0, l.z < EDGE.north + 5 ? 1 : l.z > 50 ? (l.z > EDGE.quay ? 1 : -1) : 1];
    if (!low && (wallX || l.z < EDGE.north + 5)) k.box([0.35, 7, 0.35], [l.x - dx * 2.2, GROUND + l.y - 3, l.z - dz * 2.2], STEEL).rod(0.1, [l.x - dx * 2.2, GROUND + l.y, l.z - dz * 2.2], [l.x, GROUND + l.y, l.z], STEEL, 0, 4);
    k.box([low ? 0.5 : 1.5, 0.3, low ? 1.6 : 1.5], [l.x, GROUND + l.y + 0.15, l.z], '#20241f').box([low ? 0.3 : 1.2, 0.1, low ? 1.4 : 1.2], [l.x, GROUND + l.y - 0.04, l.z], LAMP, 5);
  }
  return k;
}
/** The wall under the ends of a roof. */
function gable(wide: number, high: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry().setFromPoints([[-wide, 0], [0, high], [wide, 0], [wide, 0], [0, high], [-wide, 0]].map(([z, y]) => new THREE.Vector3(0, y, z)));
  g.computeVertexNormals();
  return g;
}

/** The ship: its side, its rail, the gangways, and the house of the crew at its bow, where nobody lives any more. */
function ship(phone: boolean): Pieces {
  const k = new Pieces();
  // Its side, from the stern round the bow. The bow goes on in front of the deck, and carries the house.
  const line: [number, number][] = [[SHIP.from - 0.5, 0]];
  for (let x = SHIP.from - 0.5; x < SHIP.to; x += x < SHIP.to - SHIP.taper ? 9.4 : 2.5) line.push([x, beamAt(x) + 0.35]);
  line.push([SHIP.to, beamAt(SHIP.to) + 0.35], [SHIP.to + 4, 10], [SHIP.to + 16, 10], [SHIP.to + 26, 6], [SHIP.to + 33, 0]);
  const round = [...line, ...line.slice(1, -1).reverse().map(([x, z]): [number, number] => [x, -z]), line[0]];
  const side = (y0: number, y1: number, lean: number, colour: string): void => {
    const pts: THREE.Vector3[] = [];
    round.slice(1).forEach(([bx, bz], i) => {
      const [ax, az] = round[i];
      // Further down the ship is narrower, most of all at its bow.
      const at = (x: number, z: number, y: number): THREE.Vector3 => new THREE.Vector3(x - (x > SHIP.to ? (y1 - y) * lean * ((x - SHIP.to) / 12) : 0), y, SHIP.z + z * (1 - (y1 - y) * 0.012));
      const [a, b, c, d] = [at(ax, az, y0), at(bx, bz, y0), at(ax, az, y1), at(bx, bz, y1)];
      pts.push(a, b, c, c, b, d);
    });
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    g.computeVertexNormals();
    k.add(g, colour);
  };
  side(SEA - 2, SEA + 0.55, 0.4, '#6b2a20');
  side(SEA + 0.55, GROUND + 0.02, 0.4, HULL);
  // The deck in front, one floor higher.
  const bow = new THREE.Shape([[SHIP.to - 1.5, 0], ...round.filter(([x]) => x > SHIP.to - 1).map(([x, z]): [number, number] => [x, z])].slice(1).map(([x, z]) => new THREE.Vector2(x, z)));
  k.add(new THREE.ExtrudeGeometry(bow, { depth: 2.6, bevelEnabled: false }).rotateX(PI / 2).translate(0, GROUND + 2.5, SHIP.z), '#323c3b');
  const hx = SHIP.to + 11;
  for (const [y, w, d, colour] of [[4.1, 17, 17, '#a9aa97'], [7.3, 15, 16, '#a9aa97'], [10.5, 12, 15, '#a9aa97'], [13.7, 10, 20, '#b6b6a3']] as const) {
    k.box([w, 3.1, d], [hx, GROUND + y, SHIP.z], colour).box([w + 1.2, 0.18, d + 1.2], [hx, GROUND + y + 1.6, SHIP.z], '#6d6f62');
    // Whoever is still in there has the plague.
    const many = Math.floor(d / 2.4);
    for (let i = 0; i < many; i++) k.box([w + 0.1, y > 13 ? 1.3 : 0.9, y > 13 ? 1.9 : 0.9], [hx, GROUND + y + 0.3, SHIP.z + (i - (many - 1) / 2) * 2.4], (i * 5 + Math.round(y)) % 3 ? '#141b18' : '#86d832', (i * 5 + Math.round(y)) % 3 ? 0 : 1.6);
  }
  k.rod(0.25, [hx, GROUND + 15, SHIP.z], [hx, GROUND + 24, SHIP.z], '#8a8c7e', 0, 6, 0.1).box([0.3, 0.3, 5], [hx, GROUND + 19, SHIP.z], '#8a8c7e').box([0.4, 0.4, 0.4], [hx, GROUND + 24, SHIP.z], '#ff3418', 5);
  k.rod(1.5, [hx + 3.5, GROUND + 14, SHIP.z + 4], [hx + 3.5, GROUND + 20, SHIP.z + 4], '#55281f', 0, 12);
  // The rail: plates of steel with posts.
  for (const [ax, az, bx, bz] of RAIL) {
    const long = hypot(bx - ax, bz - az);
    const yaw = atan2(-(bz - az), bx - ax);
    const at = (t: number): [number, number] => [ax + (bx - ax) * t, az + (bz - az) * t];
    const [mx, mz] = at(0.5);
    k.box([long, 1.15, 0.16], [mx, GROUND + 0.55, mz], '#566861', 0, [0, yaw, 0]).box([long, 0.14, 0.3], [mx, GROUND + 2.35, mz], '#d9a21a', 0, [0, yaw, 0]).box([long, 0.08, 0.1], [mx, GROUND + 1.7, mz], '#8a8c7e', 0, [0, yaw, 0]);
    const many = Math.max(1, Math.round(long / (phone ? 6 : 3)));
    for (let i = 0; i <= many; i++) k.box([0.14, 2.4, 0.22], [at(i / many)[0], GROUND + 1.2, at(i / many)[1]], '#56605a', 0, [0, yaw, 0]);
  }
  // The gangways have a bright edge, because the water waits on both sides.
  for (const g of GANGWAYS) for (const s of [-1, 1]) {
    for (let z = EDGE.quay - 1; z < SHIP.z - SHIP.half; z += 1.55) {
      const [a, b] = [g + s * gangwayAt(z), g + s * gangwayAt(z + 1.55)];
      const i = Math.round((z - EDGE.quay) / 1.55);
      k.box([0.5, 0.55, hypot(1.55, b - a) + 0.05], [(a + b) / 2, GROUND - 0.1, z + 0.775], i % 2 ? '#1a1a17' : '#f0b41c', i % 2 ? 0 : 0.35, [0, atan2(b - a, 1.55), 0]);
    }
    k.box([0.4, 1.4, 15], [g + s * 6, GROUND - 1, MIDWAY], HULL);
  }
  // Ropes hold it at the quay.
  for (const [a, b] of [[-104, -118], [-90, -100], [100, 112], [84, 92]]) k.rod(0.09, [a, GROUND - 0.3, SHIP.z - beamAt(a)], [b, GROUND + 0.3, EDGE.quay - 0.8], '#8d8260', 0, 4).add(new THREE.CylinderGeometry(0.3, 0.4, 0.8, 8), '#20241f', 0, new THREE.Matrix4().makeTranslation(b, GROUND + 0.4, EDGE.quay - 0.8));
  return k;
}

/** The rest of the harbour, which nobody can reach: larger cranes, more sheds and chimneys. */
function beyond(phone: boolean): Pieces {
  const k = new Pieces();
  for (const [x, z, s] of [[-215, 62, -1], [-290, 62, -1], [225, 62, 1], [305, 62, 1]]) {
    const colour = s < 0 ? '#5d3a30' : '#39504f';
    for (const a of [-9, 9]) for (const b of [0, 18]) k.box([1.6, 44, 1.6], [x + a, GROUND + 22, z - b], colour);
    for (const a of [-4, 4]) k.box([1.2, 2, 92], [x + a, GROUND + 41, z + 16], colour);
    for (const b of [0, 18]) k.box([20, 1.6, 1.6], [x, GROUND + 16, z - b], colour).box([20, 1.6, 1.6], [x, GROUND + 43, z - b], colour);
    k.box([10, 5, 12], [x, GROUND + 44, z - 20], colour).rod(0.4, [x, GROUND + 60, z - 9], [x, GROUND + 42, z + 60], colour, 0, 4).box([1.4, 18, 1.4], [x, GROUND + 52, z - 9], colour).box([0.8, 0.8, 0.8], [x, GROUND + 61.5, z - 9], '#ff3418', 5);
  }
  const r = rng(9);
  for (let i = 0; i < (phone ? 9 : 16); i++) {
    const a = PI * (0.98 + (i / (phone ? 9 : 16)) * 1.04);
    const [x, z] = [Math.cos(a) * (240 + r() * 90), Math.sin(a) * (200 + r() * 80)];
    const [w, h, d] = [26 + r() * 30, 9 + r() * 15, 22 + r() * 20];
    k.box([w, h, d], [x, GROUND + h / 2 - 1, z], ['#4d574d', '#5a4c40', '#434d4a'][i % 3]).roof(d, 4, w, [x, GROUND + h - 1, z], '#3b423c', [0, PI / 2, 0]);
    if (i % 3 === 0) k.rod(2.4, [x + 8, GROUND, z], [x + 8, GROUND + 40 + r() * 20, z], '#57402f', 0, 10, 1.6);
  }
  return k;
}

/** Marks on the ground where a container can come down. They turn red and a light stands over them before one does. */
function marks(c: Cranes): { mesh: THREE.InstancedMesh; beams: THREE.InstancedMesh; tick: (time: number) => void } {
  const slots = slotsOf(c);
  const now = new THREE.InstancedBufferAttribute(new Float32Array(slots.length * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const size = [BOX.long + 0.55, BOX.wide + 0.55];
  const pad = new THREE.PlaneGeometry(size[0] * 2, size[1] * 2).rotateX(-PI / 2);
  pad.setAttribute('aNow', now);
  const mesh = new THREE.InstancedMesh(pad, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT: clock }, fog: true,
    vertexShader: `attribute vec2 aNow; varying vec2 vU, vNow;\n#include <fog_pars_vertex>
      void main(){ vU = position.xz; vNow = aNow; vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}`,
    fragmentShader: /* glsl */ `varying vec2 vU, vNow; uniform float uT;\n#include <fog_pars_fragment>
      void main(){
        vec2 e = vec2(${size[0].toFixed(2)}, ${size[1].toFixed(2)}) - abs(vU); float rim = min(e.x, e.y), w = fwidth(rim);
        float band = 1.0 - smoothstep(0.55 - w, 0.55 + w, rim), s = (vU.x + vU.y) * 0.62, ws = fwidth(s);
        float stripe = smoothstep(0.25 - ws, 0.25 + ws, abs(fract(s) - 0.5));
        float beat = 0.65 + 0.35 * sin(uT * 14.0);
        vec3 calm = mix(vec3(0.03), vec3(0.62,0.40,0.03), stripe), hot = mix(vec3(0.25,0.01,0.0), vec3(3.2,0.22,0.06), stripe * beat);
        vec3 c = mix(calm, hot, vNow.x);
        // In the middle an X says that this is no place to stop.
        float cross = 1.0 - smoothstep(0.16, 0.16 + w, min(abs(vU.y - vU.x * 0.28), abs(vU.y + vU.x * 0.28)) );
        float a = max(band * 0.9, max(cross * 0.55 * step(0.55, rim), vNow.x * 0.34 * beat));
        c = mix(c, mix(vec3(0.62,0.40,0.03), vec3(3.2,0.22,0.06) * beat, vNow.x), step(0.55, rim));
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  }), slots.length);
  const wall = new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true).rotateY(PI / 4).translate(0, 0.5, 0).scale(size[0] * 2, 15, size[1] * 2);
  wall.setAttribute('aNow', now);
  const beams = new THREE.InstancedMesh(wall, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uT: clock },
    vertexShader: 'attribute vec2 aNow; varying float vH; varying vec2 vNow; void main(){ vH = position.y / 15.0; vNow = aNow; gl_Position = aNow.x > 0.0 ? projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }',
    fragmentShader: `varying float vH; varying vec2 vNow; uniform float uT;
      void main(){ float up = fract(vH * 5.0 + uT * 1.6); gl_FragColor = vec4(vec3(1.0, 0.10, 0.03) * vNow.x * pow(1.0 - vH, 1.6) * (0.26 + 0.34 * smoothstep(0.0, 0.12, up) * smoothstep(0.30, 0.12, up)), 1.0); }`,
  }), slots.length);
  slots.forEach((s, i) => {
    const m = turned(s.x, GROUND + 0.05, s.z, s.turned ? PI / 2 : 0);
    mesh.setMatrixAt(i, m);
    beams.setMatrixAt(i, m);
  });
  for (const m of [mesh, beams]) m.frustumCulled = false;
  mesh.renderOrder = 1;
  beams.renderOrder = 3;
  return {
    mesh, beams,
    tick: (time) => {
      now.array.fill(0);
      for (const l of c.loads) {
        const { to, warns, goes } = carried(c, l, time);
        const i = slots.findIndex((s) => s.x === to.x && s.z === to.z);
        // It is brightest until the container has nearly arrived.
        if (warns) now.setX(i, min(1, 0.35 + warns) * (goes === null ? 1 : min(1, (1 - goes) * 8)));
      }
      now.needsUpdate = true;
    },
  };
}

/** One crane: the bridge that runs along its rails, the trolley on it, the ropes, and what grips a container. */
function crane(k: number, mat: THREE.Material): { group: THREE.Group; tick: (c: Cranes, time: number) => void } {
  const { from, to, high } = RAILS[CRANES[k]];
  const mid = (from + to) / 2;
  const half = (to - from) / 2;
  const colour = CRANES[k] === 'yard' ? CRANE : '#a7b09c';
  const top = GROUND + high;
  const beam = new Pieces();
  for (const s of [-1.9, 1.9]) beam.box([0.7, 1.5, half * 2 + 4], [s, 0.9, 0], colour);
  for (const s of [-1, 1]) {
    beam.box([7, 1, 1.4], [0, 0.3, s * half], STEEL).box([1, 0.7, 0.6], [s * 2.9, 0.1, half], '#1a1a17');
    beam.box([0.35, 0.35, half * 2], [s * 2.6, 2.3, 0], '#d9a21a');
  }
  for (let i = -2; i <= 2; i++) beam.box([3.2, 0.3, 0.4], [0, 1.5, (i * half) / 2.2], colour);
  const bridge = beam.build(mat);
  const cab = new Pieces().box([4.6, 0.9, 3.6], [0, 1.9, 0], STEEL).box([1.3, 1.3, 2.4], [-1, 2.9, 0], '#59665f').rod(0.5, [-0.2, 2.7, -1.2], [-0.2, 2.7, 1.2], '#1a1a17', 0, 8)
    .box([2, 2.1, 2], [3.3, -0.6, 0], colour).box([2.04, 0.9, 1.7], [3.34, -0.5, 0], '#9fe36a', 0.9);
  // Lights under it show where it is going.
  for (const s of [-1, 1]) cab.box([0.5, 0.25, 0.9], [s * 1.6, 1.3, 1.5], LAMP, 5);
  const trolley = cab.build(mat);
  const rope = new Pieces();
  for (const x of [-1.5, 1.5]) for (const z of [-0.8, 0.8]) rope.box([0.07, 1, 0.07], [x, 0.5, z], '#171a18');
  const ropes = rope.build(mat);
  const grip = new Pieces().box([BOX.long * 2, 0.35, 0.5], [0, 0.45, 0], '#d9a21a').box([3.6, 0.5, 2.1], [0, 0.75, 0], STEEL);
  for (const x of [-BOX.long + 0.2, BOX.long - 0.2]) {
    grip.box([0.45, 0.35, BOX.wide * 2 + 0.1], [x, 0.4, 0], '#d9a21a');
    for (const z of [-BOX.wide, BOX.wide]) grip.box([0.35, 0.75, 0.14], [x, 0.05, z], STEEL);
  }
  const spreader = grip.build(mat);
  const red = new THREE.MeshBasicMaterial({ color: '#3a0a04' });
  for (const s of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), red);
    lamp.position.set(s * 2.3, 0.6, 1.8);
    trolley.add(lamp);
  }
  const group = new THREE.Group();
  group.add(bridge, trolley, ropes, spreader);
  return {
    group,
    tick: (c, time) => {
      const h = hookAt(c, k, time);
      bridge.position.set(h.x, top, mid);
      trolley.position.set(h.x, top, h.z);
      spreader.position.set(h.x, h.y, h.z);
      spreader.rotation.y = ropes.rotation.y = h.yaw;
      ropes.position.set(h.x, h.y + 0.9, h.z);
      ropes.scale.y = top + 1.5 - h.y - 0.9;
      const busy = c.loads.some((l) => l.crane === k && carried(c, l, time).warns > 0);
      const on = busy && time % 0.5 < 0.28;
      red.color.setRGB(on ? 7 : 0.25, on ? 0.5 : 0.03, on ? 0.1 : 0.01);
    },
  };
}

export interface HarbourThings { add: THREE.Object3D[]; small: THREE.Object3D[]; light: Light; lamps: Lamp[]; timed: (time: number, eye: THREE.Vector3, fx: Particles) => void }
/** Everything that stands or moves in the harbour. */
export function harbourThings(track: Track, phone: boolean): HarbourThings {
  const cranes = track.map.arena!.cranes!;
  const { boxes: list, masses } = stacked();
  masses.push({ x: SHED.x, z: SHED.z, long: SHED.long, wide: SHED.wide, yaw: 0, top: GROUND + SHED.high + 2 });
  for (const [x, z, r] of TANKS) for (const yaw of [0, PI / 4]) masses.push({ x, z, long: r * 0.85, wide: r * 0.85, yaw, top: GROUND + 12 });
  const light = harbourLight(track, masses);
  const place = new THREE.Vector3();
  /** Its light is that of the open air beside it, halfway up, because its own place is full of itself. */
  const lit = (b: Omit<Box, 'light'>): Box => {
    place.setFromMatrixPosition(b.m);
    const level = (place.y - GROUND) / 12;
    return { ...b, light: [1, min(1, 0.66 + 0.34 * level)] };
  };
  const zero: Omit<Box, 'light'> = { m: turned(ZERO.x, GROUND + BOX.high, ZERO.z, 0.5), tint: new THREE.Color('#5b6b52'), mark: 2 };
  const fixed = still(boxes([...list, zero].map(lit)));
  const movers = boxes(cranes.loads.map((l) => ({ m: turned(l.slots[0].x, GROUND + BOX.high, l.slots[0].z, 0), tint: new THREE.Color(MOVER), light: [1, 0.95], mark: 1 as const })));
  movers.frustumCulled = false;
  movers.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const flash = movers.geometry.attributes.aMark as THREE.InstancedBufferAttribute;
  const mat = glowing();
  mat.side = THREE.DoubleSide;
  const solid = [works(phone), ship(phone), beyond(phone)].map((k) => still(k.build(mat)));
  solid[2].castShadow = false;
  const ground = marks(cranes);
  const lifts = CRANES.map((_, k) => crane(k, mat));
  const glow = shines([
    ...LAMPS.map((l) => ({ x: l.x, y: GROUND + l.y, z: l.z, size: l.y < 10 ? 2.6 : 6.5, colour: LAMP, much: 0.34 })),
    { x: ZERO.x, y: GROUND + 2, z: ZERO.z, size: 17, colour: PLAGUE, much: 0.16 },
    { x: SHIP.to + 11, y: GROUND + 10, z: SHIP.z, size: 22, colour: PLAGUE, much: 0.07 },
  ]);
  let last = 0;
  return {
    light, lamps: LAMPS,
    add: [...harbourSea(), fixed, movers, ...solid, ground.mesh, ground.beams, ...lifts.map((l) => l.group), glow],
    small: [ground.beams, glow],
    timed: (time, eye, fx) => {
      cranes.loads.forEach((l, i) => {
        const at = carried(cranes, l, time);
        movers.setMatrixAt(i, turned(at.x, at.y, at.z, at.yaw));
        flash.setX(i, 1);
        flash.setY(i, at.warns && time % 0.5 < 0.28 ? 1 : 0);
      });
      movers.instanceMatrix.needsUpdate = flash.needsUpdate = true;
      ground.tick(time);
      for (const l of lifts) l.tick(cranes, time);
      // Green gas seeps out of the container with the plague.
      if (abs(time - last) > 0.12) {
        last = time;
        if (hypot(eye.x - ZERO.x, eye.z - ZERO.z) < 110) {
          const a = Math.random() * PI * 2;
          const r = Math.random() * ZERO.r;
          fx.emit({ x: ZERO.x + Math.cos(a) * r, y: GROUND + 0.4, z: ZERO.z + Math.sin(a) * r }, { x: 0.3, y: 1.1, z: -0.2 }, { colour: '#8fd63a', size: 1.9, life: 2.8, alpha: 0.2, grow: 1.6, spread: 0.5 });
        }
      }
    },
  };
}
