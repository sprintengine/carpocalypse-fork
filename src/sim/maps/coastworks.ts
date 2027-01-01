import { clamp, lerp } from '../noise';
import { rockPoints, type PropShape } from '../props';
import { farOf } from './along';
import { coastLand, lie } from './coastland';
import { beside, HALF, hill, onCoast, read } from './coastroute';
import { coastWays, CUT, FINISH, PLACES, WIDTHS } from './coastways';
import type { Route, Sample } from '../track';
import type { Scatter } from './map';

/**
 * What people have left on Storm Coast, and what the sea has: tunnels, wrecks, the harbour and the rocks. The picture is drawn from the
 * same numbers, so that everything is solid where it looks solid. All of it stays clear of the roads, because whoever is
 * pushed off a road must be able to drive back.
 */

/** A place on a road, its height, and the way that the road goes there. */
export interface Frame { x: number; y: number; z: number; tx: number; tz: number }
/** Finds a place by its distance along one of the roads. */
export function along(name: string): (d: number) => Frame {
  const { points } = coastWays().find((w) => w.name === name)!;
  const far = farOf(points);
  return (d) => {
    let i = 1;
    while (i < points.length - 1 && far[i] < d) i++;
    const [a, b] = [points[i - 1], points[i]];
    const long = far[i] - far[i - 1];
    const t = (d - far[i - 1]) / long;
    return { x: lerp(a[0], b[0], t), z: lerp(a[1], b[1], t), y: lerp(a[2], b[2], t), tx: (b[0] - a[0]) / long, tz: (b[1] - a[1]) / long };
  };
}
/** The place `right` metres to the right and `up` metres above. */
export const from = (p: Frame, right: number, up: number): [number, number, number] => [p.x - p.tz * right, p.y + up, p.z + p.tx * right];
const hull = (points: number[][]): Float32Array => new Float32Array(points.flat());

/**
 * The tunnels: the road that leads through each of them, and where it begins and ends. There is room enough for its rock
 * between the roads only here. `sea` is where the rock before its two mouths ends on the side of the sea, where the coast
 * road is not far away: how many metres before the mouth, and how far to the side.
 */
export const CAVES: { way: string; from: number; to: number; sea: [[number, number], [number, number]] }[] = [
  { way: 'cave 1', from: 134, to: 206, sea: [[22, 13.4], [18, 10]] },
  { way: 'cave 2', from: 70, to: 202, sea: [[22, 13.4], [20, 11]] },
];
/** The outline of a tunnel, from the foot of its wall to the middle of its roof: how far to the side, and how high above the road. The rock around it is thick. */
export const VAULT = { inside: [[7.3, -1.6], [7.3, 4.6], [5.2, 7.6], [0, 8.6]], outside: [[13.4, -3], [11.4, 6.5], [7.6, 10.6], [0, 12.4]] } as const;
/**
 * Before each mouth the rock stands on both sides like a funnel, so that whoever comes in at an angle slides along it and is
 * not stopped by a corner. It is this high at the mouth and at its end. On the side of the land it is `long` and reaches `wide` out.
 */
export const FUNNEL = { long: 22, wide: 13.4, high: 6.4, low: 2.6 };
export type Cave = (typeof CAVES)[number];
/** The solid part of a funnel: the corner at the mouth, the one beside it and the one at the far end, each with its height. `end` is 0 where the tunnel begins and 1 where it ends. */
export function funnel(c: Cave, end: 0 | 1, side: number): { p: Frame; x: number; y: number }[] {
  const [road, d] = [along(c.way), end ? c.to : c.from];
  const { high, low, wide } = FUNNEL;
  const [long, tip] = side > 0 ? c.sea[end] : [FUNNEL.long, wide];
  return [{ p: road(d), x: side * VAULT.inside[0][0], y: high }, { p: road(d), x: side * wide, y: high }, { p: road(d + (end ? long : -long)), x: side * tip, y: low }];
}
/** The rock of a tunnel is as long as this in one piece, in metres. */
export const PIECE = 6;

/**
 * A wreck under a high road, which drives along its deck. Its middle lies along the road between two distances, and its bow
 * reaches `nose` metres further, forwards or backwards. The road bends away there, so nobody drives through the bow.
 */
export interface Ship { way: string; from: number; to: number; bow: 1 | -1; nose: number; left: number; right: number; deep: number; colour: string; band: string; /** On which side the house stands, and from where to where along the hull. */ house: { side: 1 | -1; from: number; to: number; floors: number }; crane?: number }
/** To the side of the coast road a hull reaches just past the planks, so that there are five metres between them. */
const EDGE = 5.9;
export const SHIPS: Ship[] = [
  { way: 'wreck', from: 62, to: 140, bow: -1, nose: 22, left: -15.5, right: EDGE, deep: 9.5, colour: '#7c2b20', band: '#2a2422', house: { side: -1, from: 0.62, to: 0.9, floors: 3 }, crane: 0.34 },
  { way: 'pier', from: 146, to: 182, bow: 1, nose: 14, left: -6.2, right: 14, deep: 12, colour: '#5b4a3c', band: '#20292c', house: { side: 1, from: 0.12, to: 0.42, floors: 3 } },
];
/** The house of a ship stays this far from the middle of the road on its deck. */
const HOUSE = 7.4;
/** The deck of a ship lies this much below the planks of the road. */
const STEPDOWN = 0.32;

/** A ship on its place: from the middle of its stern to its bow, with its deck. */
export interface Berth { ship: Ship; /** The middle of the hull, `t` from 0 at one end of the road on it to 1 at the other. */ at: (t: number) => Frame; long: number; /** Half of its width, and how far to the right of the road its middle lies. */ half: number; mid: number }
export function berth(ship: Ship): Berth {
  const road = along(ship.way);
  const [a, b] = [road(ship.from), road(ship.to)];
  const long = Math.hypot(b.x - a.x, b.z - a.z);
  const [tx, tz] = [(b.x - a.x) / long, (b.z - a.z) / long];
  const line = (t: number): number => lerp(a.y, b.y, t);
  // The planks lie on the deck everywhere, also where the road does not climb as evenly as the ship, and where it leaves over the bow.
  let low = 0;
  const past = ship.nose / long;
  for (let t = ship.bow < 0 ? -past : 0; t <= (ship.bow > 0 ? 1 + past : 1) + 1e-6; t += 0.05) {
    const p = road(lerp(ship.from, ship.to, t));
    const side = (p.z - a.z) * tx - (p.x - a.x) * tz;
    if (side > ship.left && side < ship.right) low = Math.min(low, p.y - line(t));
  }
  const [half, mid] = [(ship.right - ship.left) / 2, (ship.right + ship.left) / 2];
  return { ship, long, half, mid, at: (t) => ({ x: a.x + tx * long * t - tz * mid, z: a.z + tz * long * t + tx * mid, y: line(t) + low - STEPDOWN, tx, tz }) };
}
/** How wide a hull is at a distance from where its bow begins, from 1 to 0, at the deck and at the keel. */
export const bowAt = (f: number, keel: number): number => Math.max(0.02, 1 - clamp(f + keel * 0.16 * f, 0, 1) ** (2.1 - keel * 0.7));

/** The parts of a ship that are solid: its hull, its bow and the house on its deck. */
function solidShip(s: Ship): Float32Array[] {
  const { at, long, half, mid } = berth(s);
  const [end, tip] = s.bow > 0 ? [1, 1 + s.nose / long] : [0, -s.nose / long];
  const ring = (t: number, wide: number, keel: number): number[][] => [-1, 1].flatMap((side) => [from(at(t), side * half * wide, 0), from(at(t), side * half * keel, -s.deep)]);
  const out = [hull([...ring(0, 1, 0.86), ...ring(1, 1, 0.86)])];
  for (let i = 0; i < 4; i++) out.push(hull([i, i + 1].flatMap((k) => ring(lerp(end, tip, k / 4), bowAt(k / 4, 0), bowAt(k / 4, 1) * 0.86))));
  const { side, from: a, to: b, floors } = s.house;
  const [near, far] = houseOf(s);
  out.push(hull([a, b].flatMap((t) => [near, far].flatMap((x) => [0, floors * 2.9].map((y) => from(at(t), side * x - mid, y))))));
  return out;
}
/** From where to where the house on a ship reaches, to its own side of the road. */
export const houseOf = (s: Ship): [near: number, far: number] => [HOUSE, Math.abs(s.house.side > 0 ? s.right : s.left) - 0.9];

/** A line along which the ground is filled up on the left, as high as a road or a deck. It holds places that follow each other, and reaches from `near` to `far` metres to the left. */
interface Bank { line: Frame[]; near: number; far: number; box: [number, number, number, number] }
/** How far a bank reaches to the side, up to the cliff. */
const WIDE = 16;
let banked: Bank[] | null = null;
function banks(): Bank[] {
  const out: Bank[] = [];
  const add = (line: Frame[], near: number, far: number): void => {
    const [xs, zs] = [line.map((p) => p.x), line.map((p) => p.z)];
    const room = far + 40;
    out.push({ line, near, far, box: [Math.min(...xs) - room, Math.max(...xs) + room, Math.min(...zs) - room, Math.max(...zs) + room] });
  };
  // The ground beside a high road on the side of the land is filled up from where it becomes a bridge to just before its leap.
  for (const { name, deck, points } of coastWays()) {
    if (!deck || !beforeCliff(points)) continue;
    const road = along(name);
    add(Array.from({ length: Math.floor((deck[1] - deck[0]) / 4) }, (_, i) => road(deck[0] - 14 + i * 4)), CUT, CUT + WIDE);
  }
  return out;
}
/** Whether a high road runs on the side of the cliffs. */
const beforeCliff = (points: readonly (readonly [number, number, number])[]): boolean => {
  const [x, z] = points[points.length >> 1];
  return lie().off(x, z) < -12;
};
/**
 * Sand and wreckage has piled up between the high roads and the cliff, almost as high as they are. Without it there would be a
 * trench along each hull, in which a tanker gets stuck. Returns how high it lies at a place, far below everything where there is none.
 */
export function bank(x: number, z: number): number {
  let top = -Infinity;
  for (const { line, near, far, box } of (banked ??= banks())) {
    if (x < box[0] || x > box[1] || z < box[2] || z > box[3]) continue;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1], line[i]];
      const long = Math.hypot(b.x - a.x, b.z - a.z);
      const [tx, tz] = [(b.x - a.x) / long, (b.z - a.z) / long];
      const d = (x - a.x) * tx + (z - a.z) * tz;
      // Only the two ends go on beyond the line. There the bank falls slowly to the ground.
      const past = Math.max(0, i === 1 ? -d : 0, i === line.length - 1 ? d - long : 0);
      if (past > 40 || (!past && (d < -1 || d > long + 1))) continue;
      const left = (x - a.x) * tz - (z - a.z) * tx;
      if (left < near - 2.5 || left > far) continue;
      top = Math.max(top, lerp(a.y, b.y, clamp(d / long, 0, 1)) - 0.3 - past * 0.45 - Math.max(0, near - 1 - left) * 1.5);
    }
  }
  return top;
}

/** The lighthouse stands on a rock in front of the harbour, and its light can be seen from the whole north coast. */
export const LIGHTHOUSE = { d: 5048, off: 27, rock: 8.5, foot: 5.5, wide: 4.2, narrow: 2.7, high: 41 };
/** The old beacon on the hill above Lamp Head. */
export const BEACON = { d: 300, off: 28, wide: 1.7, narrow: 1.2, high: 13 };
/** The gate over the finish line. */
export const GATE = { d: FINISH, half: read(WIDTHS, FINISH) + 2.6, high: 9.2, thick: 0.55 };
/** The boat shed behind the end of the road: how far behind it, half of its width, how high it is, and half of its depth. */
export const SHED = { behind: 15, half: 17, high: 13, thick: 6 };
/** The houses at the harbour, on the land side of the road: how far along it, and their colours. */
export const HOUSES = [4943, 4965, 4988, 5010, 5033, 5056, 5079].map((d, i) => ({ d, off: -21.5 - (i % 3) * 0.8, long: 6.6 + (i % 2) * 1.2, deep: 4.4, high: 6 + ((i * 5) % 4) * 0.9, colour: ['#7a2b22', '#c9c4b4', '#2f5d62', '#b98a3a', '#394a5c', '#c9c4b4', '#6d3324'][i] }))
  // Here the road to the cliff behind the finish line leaves.
  .filter((h) => h.d < 5000 || h.d > 5040);

const box = (p: Frame, x: number, z: number, low: number, high: number): Float32Array =>
  hull([-z, z].flatMap((l) => [-x, x].flatMap((r) => [low, high].map((y) => from({ ...p, x: p.x + p.tx * l, z: p.z + p.tz * l }, r, y)))));
/** The coast road at a distance along it, `off` metres to the right of its middle. */
export function spot(d: number, off: number): Frame {
  const [x, z] = beside(d, off);
  const { tx, tz } = onCoast(d);
  return { x, z, y: hill(d), tx, tz };
}
/** The same on the ground there, for what stands away from the road. */
export function standing(d: number, off: number): Frame {
  const p = spot(d, off);
  return { ...p, y: coastLand(p.x, p.z) };
}
/** The middle of the boat shed. */
export function shedAt(): Frame {
  const p = onCoast(Infinity);
  return { x: p.x + p.tx * SHED.behind, z: p.z + p.tz * SHED.behind, y: hill(Infinity), tx: p.tx, tz: p.tz };
}
const tower = (p: Frame, low: number, wide: number, high: number, narrow: number): Float32Array =>
  hull(Array.from({ length: 10 }, (_, i) => (i / 5) * Math.PI).flatMap((a) => [[wide, low], [narrow, high]].map(([r, y]) => [p.x + Math.cos(a) * r, p.y + y, p.z + Math.sin(a) * r])));

/** Everything solid that belongs to one place. */
export function works(): Float32Array[] {
  const out: Float32Array[] = [];
  for (const c of CAVES) {
    const road = along(c.way);
    const { inside, outside } = VAULT;
    for (let d = c.from; d < c.to - 0.1; d += PIECE) for (const side of [-1, 1]) for (let i = 1; i < inside.length; i++) {
      // Each side is a row of blocks between the two outlines. Together they are an arch, which no single block could be.
      // Its ends stand back a little, so that whoever slides along the wall does not hit the edge of the next one.
      out.push(hull([0, 0.5, 1].flatMap((t) => [inside, outside].flatMap((l) => [l[i - 1], l[i]].map(([x, y]) => from(road(d + PIECE * t), side * (x + (t === 0.5 || !x ? 0 : 0.14)), y))))));
    }
  }
  for (const c of CAVES) for (const end of [0, 1] as const) for (const side of [-1, 1]) out.push(hull(funnel(c, end, side).flatMap(({ p, x, y }) => [from(p, x, -3), from(p, x, y)])));
  out.push(...SHIPS.flatMap(solidShip));
  const light = spot(LIGHTHOUSE.d, LIGHTHOUSE.off);
  out.push(tower(light, -6, LIGHTHOUSE.rock, 1.4, LIGHTHOUSE.foot), tower(light, 0, LIGHTHOUSE.wide, LIGHTHOUSE.high, LIGHTHOUSE.narrow));
  out.push(tower(standing(BEACON.d, BEACON.off), -2, BEACON.wide, BEACON.high, BEACON.narrow));
  for (const side of [-1, 1]) out.push(box(spot(GATE.d, side * GATE.half), GATE.thick, GATE.thick, -2, GATE.high));
  out.push(box(shedAt(), SHED.half, SHED.thick, -3, SHED.high));
  for (const h of HOUSES) out.push(box(spot(h.d, h.off), h.deep, h.long, -3, h.high));
  return out;
}

/** A tall rock in the sea has the corners of a boulder, pulled upwards. */
export const STACK = 2.3;
export const stackPoints = (variant: number): Float32Array => rockPoints(variant).map((v, i) => (i % 3 === 1 ? v * STACK : v));
/** A broken ledge is three flat slabs of rock, one on the other: how big each is, and where its middle lies. */
export const SLABS = [
  { size: [1.9, 0.5, 1.2], at: [0, 0, 0] }, { size: [1.35, 0.46, 0.95], at: [-0.35, 0.52, -0.16] }, { size: [0.8, 0.42, 0.7], at: [0.25, 1.0, -0.3] },
];
export const slabPoints = (variant: number, i: number): Float32Array => rockPoints((variant + i) % 6).map((v, k) => v * SLABS[i].size[k % 3] + SLABS[i].at[k % 3]);
/** A fisherman's hut: half of its width and of its length, and how high its walls are. It stands on a foot of stone that reaches down into the slope. */
export const HUT = { wide: 2.3, long: 3, high: 2.7, foot: 2.5 };
const hutPoints = (): Float32Array => new Float32Array([-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [-HUT.foot, HUT.high].flatMap((y) => [x * HUT.wide, y, z * HUT.long]))));
/** The storm blows from the sea over the first half of the map. Everything that grows leans this way. */
export const LEE = Math.atan2(0.87, -0.5);
export const SHAPES: Record<string, PropShape> = {
  stack: { solid: 'hulls', parts: (v) => [stackPoints(v)] },
  ledge: { solid: 'hulls', parts: (v) => SLABS.map((_, i) => slabPoints(v, i)) },
  hut: { solid: 'hulls', parts: () => [hutPoints()] },
  // Its trunk is as thin as an arm, and gives way.
  thorn: { solid: 'no' },
  scrub: { solid: 'no' },
  // Thin posts and boards, and stones that only stand a hand high. Nobody should be stopped by one.
  marker: { solid: 'no' },
  stone: { solid: 'no' },
  arrows: { solid: 'no' },
  leap: { solid: 'no' },
  lamp: { solid: 'no' },
};

/** Places the rocks, and the posts that show the edge of the road in the dusk. */
export function wild({ track, r, add, put, slope }: Scatter): void {
  const { clear, roomy } = lie();
  const taken: { x: number; z: number; r: number }[] = [];
  const keep = (x: number, z: number, room: number): void => void taken.push({ x, z, r: room });
  const free = (x: number, z: number, room: number): boolean => taken.every((q) => (q.x - x) ** 2 + (q.z - z) ** 2 > (q.r + room) ** 2);
  for (const s of SHIPS) {
    const b = berth(s);
    for (let m = -s.nose; m <= b.long + s.nose; m += 8) { const p = b.at(m / b.long); keep(p.x, p.z, b.half + 2); }
  }
  for (const c of CAVES) { const road = along(c.way); for (let d = c.from - 4; d <= c.to + 4; d += 6) { const p = road(d); keep(p.x, p.z, 13.5); } }
  // The broken pier stands in the water. Whoever falls short should land in the sea and not on a rock.
  const pier = along('pier');
  for (let d = 60; d < 230; d += 8) { const p = pier(d); keep(p.x, p.z, 9); }
  const light = spot(LIGHTHOUSE.d, LIGHTHOUSE.off);
  keep(light.x, light.z, LIGHTHOUSE.rock + 2);
  const hut = spot(BEACON.d, BEACON.off);
  keep(hut.x, hut.z, 3);
  for (const h of HOUSES) { const p = spot(h.d, h.off); keep(p.x, p.z, h.long + 3); }
  const shed = shedAt();
  for (const side of [-12, 0, 12]) keep(...(([x, , z]): [number, number] => [x, z])(from(shed, side, 0)), 10);

  const inside = (x: number, z: number, room: number): boolean => Math.abs(x) < HALF[0] - room && Math.abs(z) < HALF[1] - room;
  /** Tries a place beside the coast road. The rock has to stay `gap` metres away from every road, with all of it. */
  const rock = (kind: string, d: number, o: number, scale: number, gap: number, low: number, high: number, sink: number): boolean => {
    const [x, z] = beside(d, o);
    const wide = scale * 1.25;
    const y = track.heightAt(x, z);
    if (!inside(x, z, wide + 2) || roomy(x, z) < gap + wide || y < low || y > high || !free(x, z, wide * 0.6)) return false;
    add(kind, x, z, scale, scale * sink);
    keep(x, z, wide * 0.6);
    return true;
  };
  const end = PLACES.quay + 130;
  // Tall rocks stand in the sea, most of them in front of the headlands.
  for (let i = 0; i < 260; i++) {
    const d = r() * end;
    const wild = Math.abs(onCoast(d + 60).tz * onCoast(d - 60).tx - onCoast(d + 60).tx * onCoast(d - 60).tz);
    if (r() < 0.2 + wild) rock('stack', d, 46 + r() * r() * 150, 3.5 + r() * r() * 9, 14, -9, 0.4, 0.55);
  }
  // Boulders lie where the waves break, and under the cliffs on the other side.
  for (let i = 0; i < 1500; i++) rock('rock', r() * end, 17 + r() * 22, 0.9 + r() * r() * 3, 5.5, -9, 2.6, 0.3);
  for (let i = 0; i < 900; i++) {
    const [d, o] = [r() * end, 15 + r() * 45];
    const [x, z] = beside(d, -o);
    if (slope(x, z) > 0.25) rock('rock', d, -o, 0.8 + r() * r() * 2.6, 5.5, 2.4, 200, 0.4);
  }
  for (const route of track.routes) edges(route);
  land();

  /**
   * What shows people the edge of a road in the dusk: pale stones where the land falls away beside it, posts and lamps where it
   * does not, boards with arrows round every hairpin, and others before every big jump.
   */
  function edges({ name, samples }: Route): void {
    const [coast, cave] = [name.startsWith('main') || name === 'start road', CAVES.find((c) => c.way === name)];
    const last = samples[samples.length - 1].d;
    const at = (d: number): Sample => samples[Math.round((clamp(d, 0, last) / last) * (samples.length - 1))];
    const open = (p: Sample): boolean => p.solid && !p.deck && !(cave && p.d > cave.from - 20 && p.d < cave.to + 20);
    /** Puts one thing `room` metres beside the road, unless another road is there. A board faces whoever is `back` metres before it. */
    const beside = (kind: string, d: number, side: number, room: number, turn: (p: Sample) => number): boolean => {
      const p = at(d);
      const o = side * (p.half + room);
      const [x, z] = [p.x - p.tz * o, p.z + p.tx * o];
      if (!open(p) || clear(x, z) < room * 0.75 || !free(x, z, 0)) return false;
      put(kind, x, z, turn(p));
      return true;
    };
    const ahead = (p: Sample): number => Math.atan2(p.tx, p.tz);
    /** Turns a board to the people who come, and its arrows to the right or to the left. */
    const facing = (d: number, side: number, room: number, right: number) => (p: Sample): number => {
      const [from, o] = [at(d - 24), side * (p.half + room)];
      return Math.atan2(-(p.x - p.tz * o - from.x) * right, -(p.z + p.tx * o - from.z) * right);
    };
    /** How far the road turns to the right between two places. */
    const turned = (a: number, b: number): number => { const [p, q] = [at(a), at(b)]; return Math.atan2(p.tx * q.tz - p.tz * q.tx, p.tx * q.tx + p.tz * q.tz); };

    // A board stands every few metres on the outer side of a hairpin, and a lamp in the middle of it.
    for (let d = 10; d < last - 10; d += 2) {
      const right = Math.sign(turned(d - 9, d + 9));
      if (Math.abs(turned(d - 9, d + 9)) < 0.6) continue;
      let [to, sum] = [d, 0];
      while (to < last - 10 && turned(to - 9, to + 9) * right > 0.6) { sum += Math.abs(turned(to, to + 2)); to += 2; }
      if (sum > 1.05) for (let k = d - 4; k <= to + 2; k += 8) beside('arrows', k, -right, 1.6, facing(k, -right, 1.6, right));
      if (sum > 1.7) beside('lamp', (d + to) / 2 + 4, -right, 2.4, (p) => ahead(p) + (right < 0 ? Math.PI : 0));
      d = to + 6;
    }
    const lip = samples.find((p) => !p.solid);
    // Where the run-up is a bridge, the boards stand before it.
    const foot = lip && Math.min(lip.d - 20, (samples.find((p) => p.deck)?.d ?? Infinity) - 4);
    if (foot) for (const d of coast ? [foot, foot - 22, foot - 44] : [foot]) for (const side of [-1, 1]) beside('leap', d, side, 1.6, facing(d, side, 1.6, 1));

    for (const side of [-1, 1]) for (let d = 9, n = 0; d < last - 6; n++) {
      const p = at(d);
      const beyond = [6, 9].map((o) => track.heightAt(p.x - p.tz * side * (p.half + o), p.z + p.tx * side * (p.half + o)));
      const drop = Math.min(...beyond) < p.y - 3.5;
      const turn = ahead(p) + (side > 0 ? Math.PI : 0);
      if (drop) beside('stone', d, side, 0.45, () => turn);
      else if (coast || n % 2 === 0) beside(coast && side < 0 && n % 4 === 0 ? 'lamp' : 'marker', d, side, 1.3, () => turn);
      d += drop ? 4.5 : coast ? 15 : 9;
    }
  }

  /** What stands between the coast road and the top of the cliffs, so that the side of the land is never empty for long. */
  function land(): void {
    /** Tries a place on the left of the coast road, at least seven metres from every road. */
    const place = (d: number, o: number, wide: number, gap: number, steep: [number, number]): [number, number] | null => {
      const [x, z] = beside(d, -o);
      const s = slope(x, z);
      return inside(x, z, wide + 2) && roomy(x, z) > gap + wide && track.heightAt(x, z) > 3 && s >= steep[0] && s <= steep[1] && free(x, z, wide) ? [x, z] : null;
    };
    // Huts stand on the flat strip below the cliffs and along their edge, each with a piece of an old fence.
    for (let i = 0, d = 120; d < PLACES.harbour + 200; i++, d += 95 + r() * 90) for (let n = 0; n < 14; n++) {
      const at = d + r() * 60;
      const spot = place(at, n < 7 ? 20 + r() * 7 : 48 + r() * 18, 3, 7, [0, 0.42]);
      if (!spot) continue;
      const { tx, tz } = onCoast(at);
      const yaw = Math.atan2(tx, tz) + (r() - 0.5) * 0.7;
      put('hut', ...spot, yaw, 0.9 + r() * 0.35);
      keep(...spot, 4.5);
      for (let k = -4; k < 5; k++) {
        const [x, z] = [spot[0] + tx * k * 2.6 - tz * 5.5, spot[1] + tz * k * 2.6 + tx * 5.5];
        // Some of it has fallen already.
        if (r() > 0.25 && clear(x, z) > 4 && slope(x, z) < 0.5) put('fence', x, z, Math.atan2(tx, tz) + Math.PI / 2);
      }
      break;
    }
    // Ledges break out of the cliffs. Cape Fury has the most of them.
    const fury = (): number => (r() < 0.3 ? PLACES.cape - 60 + r() * 580 : r() * end);
    for (let i = 0; i < 620; i++) {
      const d = fury();
      const size = 1.8 + r() * r() * 3.2;
      const spot = place(d, 19 + r() * 36, size * 1.9, 7, [0.18, 1.3]);
      if (!spot) continue;
      add('ledge', ...spot, size, size * 0.5);
      keep(...spot, size * 1.3);
    }
    // Thorn trees and scrub hold on wherever there is some earth, in groups.
    for (let i = 0; i < 260; i++) {
      const [d, o] = [fury(), 16 + r() * r() * 46];
      for (let n = 2 + Math.floor(r() * 5); n > 0; n--) {
        const tree = r() < 0.4;
        const spot = place(d + r() * 16, o + r() * 9, 0.6, tree ? 7 : 2.5, [0, 0.8]);
        if (spot) put(tree ? 'thorn' : 'scrub', ...spot, LEE + (r() - 0.5) * 0.5, tree ? 0.8 + r() * 0.7 : 0.7 + r() * 0.9);
      }
    }
  }
}
