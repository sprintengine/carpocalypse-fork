import type { Arena, Block, Kind, Vent } from '../arena';
import { fbm, lerp, noise, smoothstep } from '../noise';
import { curve } from '../track';
import { away, hillsAt, kicksAt, Yard, type Hill, type Kick } from './field';
import type { MapData, P, Scatter, Way } from './map';
import { TEXT } from '../../text';

/**
 * A bowl of sand between cliffs, made for infected. Nobody owns a side here, so the two halves differ. Each part has a
 * landmark that people know from far away: the bones of a titan in the middle, whose skull and ribs can be driven through,
 * a broken ship in the north east, a temple in the north west, needles of rock in the south east, and a fallen
 * colossus in the south west. A dry river bed runs along the south. Everything has at least three ways out, so nobody can be
 * trapped, and nobody can hide.
 */
const GROUND = 13;
const HALF: [number, number] = [230, 190];
/** How far the sand reaches from the middle, along X and Z. */
const REACH = [172, 126] as const;

const { hypot, sin, cos, abs, sign, min, max, atan2, PI } = Math;

/** A dune, along the line from one end of its crest to the other. The wind has made it rise slowly over `rise` metres and drop over `drop` metres, on the side that lies to the right of that line. */
type Dune = readonly [ax: number, az: number, bx: number, bz: number, height: number, rise: number, drop: number];
const DUNES: Dune[] = [
  [-52, -98, 34, -82, 5.4, 34, 19], [22, -44, -34, -47, 3.6, 26, 15], [140, 10, 134, 48, 4.6, 26, 17], [-150, 58, -118, 28, 4.8, 28, 18],
  [14, 103, 40, 102, 3.8, 24, 15], [54, 24, 100, 37, 4.2, 26, 16], [-62, 28, -20, 40, 3.8, 24, 15],
];
/** Dunes that the wind blows on from all sides. */
const HILLS: Hill[] = [[-112, 66, 34, 6.4], [-146, -22, 17, 3.4], [66, -106, 19, 3.8], [148, 56, 16, 3.2], [82, -14, 15, 2.8], [-46, -70, 16, 3]];
/** Ramps of packed sand and stone: two pairs over the river bed, and others that stand on their own. The two of a pair stand beside each other, so that nobody lands on the end of the other one. Those have a short slope behind the lip, because the river bed is there. */
const KICKS: Kick[] = [
  [-22, 44.5, -PI / 2, 15, 6.5, 3, 7], [4, 105.5, PI / 2, 15, 6.5, 3, 7], [43, 40, -PI / 2 + 0.1, 14, 6, 2.8, 7], [66, 98, PI / 2 + 0.1, 14, 6, 2.8, 7],
  [-60, -30, 0.11, 15, 6, 3.4], [40, -22, 2.87, 15, 6, 3.2], [-132, -38, 1.85, 14, 6, 3], [20, -74, 2.9, 14, 6, 3],
];
/** The middle of the dry river, and how wide and how deep its bed is. */
const RIVER = [[-84, 66], [-46, 70], [-10, 75], [30, 71], [62, 67], [92, 52]] as const;
const BED = { half: 5.5, bank: 10, deep: 3.6, ends: 26 };

/** The titan lies along X, with the skull in the west. The numbers are for the picture as well, which draws the bones in the same places. */
export const TITAN = {
  /** Where the ribs stand, how far their feet are from the spine, and how high it lies. */
  ribs: [-36, -22, -8, 6, 20, 34], foot: 15, high: 14.5,
  /** The skull is a tunnel with an open mouth. The cheeks begin this far from its middle. */
  skull: { from: -82, to: -54, cheek: 5.6, thick: 3.4, roof: 7.6 },
  tail: [[52, 3, 3], [64, -4, 2.8], [76, 4, 2.5], [88, -3, 2.2], [99, 4, 1.9], [109, -1, 1.6]] as const,
};
/** The spine is not quite straight. */
export const spine = (x: number): number => 4 * sin(x / 34);
/** The ship has broken in two. Its places are given along its keel and across it, from the middle between the halves. */
export const SHIP = { x: 92, z: -62, way: 0.42, stern: [-42, -10], bow: [8, 40], half: 8, high: 8 } as const;
/** From a place in the ship to one on the map. */
export const aboard = (a: number, b: number): [number, number] => [SHIP.x + a * cos(SHIP.way) + b * sin(SHIP.way), SHIP.z - a * sin(SHIP.way) + b * cos(SHIP.way)];
export const TEMPLE = { x: -96, z: -62, way: 0.2, half: 24, pillar: 1.5 } as const;
const inTemple = (a: number, b: number): [number, number] => [TEMPLE.x + a * cos(TEMPLE.way) + b * sin(TEMPLE.way), TEMPLE.z - a * sin(TEMPLE.way) + b * cos(TEMPLE.way)];
export const PILLARS = [-19, -6.5, 6.5, 19].flatMap((a) => [-19, -6.5, 6.5, 19].map((b): [number, number] => inTemple(a, b)))
  // One of them has fallen, and the middle is open.
  .filter((_, i) => ![5, 6, 9, 10].includes(i));
/** Needles of rock, as x, z and radius, and boulders that stand alone. */
export const NEEDLES = [[104, 74, 4.2], [119, 62, 3.4], [127, 83, 3.8], [112, 92, 3.2], [92, 88, 3], [136, 64, 2.6], [89, 70, 2.4]] as const;
const ROCKS = [[-20, -118, 5], [2, -62, 4.2], [-104, 8, 4.6], [-148, 14, 4.4], [36, 51, 3.6], [76, 106, 5], [-66, 100, 4.6], [134, -28, 4.4], [150, 24, 4], [-34, 57, 3.4]] as const;
/** The head and the hand of the colossus, which stick out of the sand. */
export const COLOSSUS = [[-104, 109, 6.5], [-82, 88, 3.4], [-135, 93, 3.6]] as const;
export const GEYSERS: Vent[] = [[-74, 44, 0], [28, 38, 2.2], [66, -30, 4.5], [-22, -72, 6.7], [104, 14, 3.4]].map(([x, z, at]) => ({ x, z, radius: 4.2, up: 13, at }));

function rim(x: number, z: number): number {
  const wob = 5 * sin(x * 0.05 + z * 0.03) * sin(x * 0.03 - z * 0.06);
  return ((abs(x) / REACH[0]) ** 3 + (abs(z) / REACH[1]) ** 3) ** (1 / 3) * REACH[1] - REACH[1] - wob * 0.6;
}

function dune(x: number, z: number, [ax, az, bx, bz, h, rise, drop]: Dune): number {
  const long = hypot(bx - ax, bz - az);
  const [ux, uz] = [(bx - ax) / long, (bz - az) / long];
  const along = (x - ax) * ux + (z - az) * uz;
  // The crest winds a little.
  const off = (z - az) * ux - (x - ax) * uz + 3.5 * sin(along * 0.07 + ax);
  const end = smoothstep(-rise * 0.8, 10, along) * smoothstep(long + rise * 0.8, long - 10, along);
  // Whoever comes up the long side flies off the crest.
  return h * end * (off < 0 ? max(0, 1 + off / rise) ** 1.5 : max(0, 1 - off / drop) ** 1.4);
}

/** How far a place is from the middle of the river, and how deep the bed is there, from 0 to 1. */
function river(x: number, z: number): number {
  let least = Infinity;
  for (let i = 1; i < RIVER.length; i++) least = min(least, away(x, z, [...RIVER[i - 1], ...RIVER[i]]));
  const [a, b] = [RIVER[0], RIVER[RIVER.length - 1]];
  const end = smoothstep(0, BED.ends, min(hypot(x - a[0], z - a[1]), hypot(x - b[0], z - b[1])) + (x < a[0] || x > b[0] ? -99 : 0));
  return (1 - smoothstep(BED.half, BED.half + BED.bank, least)) * end;
}

/** Flat places, where things stand that people built, and the way through the bones. */
function flat(x: number, z: number): number {
  const [dx, dz] = [x - TEMPLE.x, z - TEMPLE.z];
  const [sx, sz] = [x - SHIP.x, z - SHIP.z];
  const a = sx * cos(SHIP.way) - sz * sin(SHIP.way);
  const b = sx * sin(SHIP.way) + sz * cos(SHIP.way);
  const bones = max(abs(x + 23) - 66, abs(z) - 19);
  return min(hypot(dx, dz) - 33, max(abs(a) - 46, abs(b) - 11), bones);
}

/** For the look of a place: how much river bed there is, how much worn stone, and how firm the sand is. */
export const dunesAt = (x: number, z: number): [bed: number, stone: number, bones: number, none: number] =>
  [river(x, z), 1 - smoothstep(26, 33, hypot(x - TEMPLE.x, z - TEMPLE.z)), 1 - smoothstep(0, 16, max(abs(x + 23) - 60, abs(z) - 15)), 0];

function land(x: number, z: number): number {
  const wild = smoothstep(0, 13, flat(x, z));
  const low = 1 - river(x, z);
  let y = GROUND + wild * (1.5 * noise(x * 0.024, z * 0.024) + 0.4 * sin(x * 0.13 + sin(z * 0.05) * 2) * sin(z * 0.11));
  y += wild * low * max(hillsAt(HILLS, x, z), ...DUNES.map((d) => dune(x, z, d)));
  y = lerp(y, GROUND - BED.deep, river(x, z));
  // The foot of a ramp goes over into the sand, so there is no step where it begins.
  const kick = kicksAt(KICKS, x, z);
  y = max(y, lerp(y, GROUND + kick, smoothstep(0, 1, kick)));
  // The sand has blown up against the cliffs, and people can ride along it, but not where the tracks begin.
  const calm = smoothstep(12, 30, min(hypot(x + 162, z), hypot(x - 160, z)));
  return y + smoothstep(-24, 0, rim(x, z)) ** 2 * 7 * calm + smoothstep(0, 9, rim(x, z)) * (22 + 10 * fbm(x * 0.035, z * 0.035));
}

const ship: Block[] = [];
/** One plank wall of the ship. It leans outwards. `a` runs along the keel, and `b` across it. */
function planks(a: number, b: number, c: number, d: number): void {
  const [[x, z], [u, v]] = [aboard(a, b), aboard(c, d)];
  const long = hypot(u - x, v - z);
  const yaw = atan2(-(v - z), u - x);
  // It leans away from the keel.
  ship.push({ x: (x + u) / 2, z: (z + v) / 2, y: GROUND + SHIP.high / 2 - 1.5, yaw, size: [long / 2, SHIP.high / 2 + 1.5, 0.6], look: 'wreck', tilt: 0.12 * sign(b + d) });
}
for (const side of [-1, 1]) {
  const half = SHIP.half * side;
  planks(SHIP.stern[0], half * 0.9, SHIP.stern[0] + 11, half);
  planks(SHIP.stern[0] + 11, half, SHIP.stern[1], half);
  // Each side of the front half has a hole that is wide enough for a truck.
  const hole = side < 0 ? 22 : 13;
  planks(SHIP.bow[0], half, hole, half);
  if (hole + 12 < 30) planks(hole + 12, half, 30, half * 0.93);
  planks(max(30, hole + 12), half * (hole > 18 ? 0.8 : 0.93), SHIP.bow[1] + 2, side * 0.6);
}
const temple: Block[] = PILLARS.map(([x, z], i): Block => {
  const high = 3 + ((i * 7) % 5) * 0.9;
  return { x, z, y: GROUND + high - 0.6, yaw: TEMPLE.way, size: [TEMPLE.pillar * 0.8, high, TEMPLE.pillar * 0.8], look: 'stone' };
});
// Only corners of the outer wall still stand. The one next to the cliff is gone, or people would get caught behind it.
for (const [p, q] of [[1, 1], [1, -1], [-1, 1]]) for (const turned of [false, true]) {
  const [side, along] = [26, 21];
  const [x, z] = turned ? inTemple(p * side, q * along) : inTemple(p * along, q * side);
  const high = 1.6 + (p > 0 ? 0.8 : 0) + (q > 0 ? 0.5 : 0);
  temple.push({ x, z, y: GROUND + high - 0.5, yaw: TEMPLE.way + (turned ? PI / 2 : 0), size: [5.6, high, 0.9], look: 'stone' });
}
const yard = new Yard(GROUND);
yard.close(rim);
const BLOCKS: Block[] = [...ship, ...temple, ...yard.blocks];

const near = (list: readonly (readonly [number, number, number])[], x: number, z: number): number => min(...list.map(([a, b, r]) => hypot(x - a, z - b) - r));
const inside = (b: Block, x: number, z: number): boolean => {
  const [dx, dz] = [x - b.x, z - b.z];
  return abs(dx * cos(b.yaw) - dz * sin(b.yaw)) < b.size[0] + 0.7 && abs(dx * sin(b.yaw) + dz * cos(b.yaw)) < b.size[2] + 0.9;
};

function kind(x: number, z: number): Kind {
  if (rim(x, z) > 3) return 'wall';
  if (near(NEEDLES, x, z) < 0.6 || near(ROCKS, x, z) < 0.6 || near(COLOSSUS, x, z) < 0.6 || near(TITAN.tail, x, z) < 0.6) return 'wall';
  if (TITAN.ribs.some((r) => abs(x - r) < 1.9 && abs(abs(z - spine(r)) - TITAN.foot) < 2)) return 'wall';
  const { from, to, cheek, thick } = TITAN.skull;
  if (x > from - 0.6 && x < to + 0.6 && abs(abs(z) - cheek - thick / 2) < thick / 2 + 0.6) return 'wall';
  return [...ship, ...temple].some((b) => inside(b, x, z)) ? 'wall' : 'open';
}

const hull = (p: number[]): Float32Array => new Float32Array(p);
/** A piece of bone between two places, thick at the one end and thinner at the other. */
export type Bone = [a: [x: number, y: number, z: number], b: [x: number, y: number, z: number], thick: number, thin: number];
/** The pieces of one rib, from its foot to the spine, as a bow that is widest at the height of a truck. */
export function rib(x: number, side: number): Bone[] {
  const shape: [out: number, up: number][] = [[TITAN.foot, -2], [TITAN.foot + 1.2, 3], [TITAN.foot + 0.6, 7], [TITAN.foot - 3, 10.8], [TITAN.foot - 8, 13.4], [0.8, TITAN.high]];
  // They grow smaller towards the tail, and all of them lean back a little.
  const k = 1 - max(0, x) * 0.006;
  const at = shape.map(([out, up]): [number, number, number] => [x + max(0, up) * 0.12, GROUND + up * (up > 0 ? k : 1), spine(x) + side * out]);
  return at.slice(1).map((b, i) => [at[i], b, 1.25 - i * 0.12, 1.13 - i * 0.12]);
}
function limb([[ax, ay, az], [bx, by, bz], thick, thin]: Bone): Float32Array {
  const long = hypot(bx - ax, by - ay, bz - az);
  const [dx, dy, dz] = [(bx - ax) / long, (by - ay) / long, (bz - az) / long];
  // Two directions across it.
  const flat = hypot(dy, dz) || 1;
  const [uy, uz] = [-dz / flat, dy / flat];
  const [vx, vy, vz] = [dy * uz - dz * uy, -dx * uz, dx * uy];
  return hull([[ax, ay, az, thick], [bx, by, bz, thin]].flatMap(([x, y, z, r]) => Array.from({ length: 6 }, (_, i) => (i / 6) * PI * 2).flatMap((a) => [x + sin(a) * vx * r, y + (cos(a) * uy + sin(a) * vy) * r, z + (cos(a) * uz + sin(a) * vz) * r])));
}
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, top = 0): Float32Array =>
  hull([x0, x1].flatMap((x) => [y0, y1].flatMap((y) => [z0, z1].flatMap((z) => [x, y, z * (y === y1 ? 1 - top : 1)]))));

function solids(): Float32Array[] {
  const { from, to, cheek, thick, roof } = TITAN.skull;
  const out = TITAN.ribs.flatMap((x) => [-1, 1].flatMap((side) => rib(x, side).map(limb)));
  const last = TITAN.ribs.length - 1;
  for (let i = 0; i < last; i++) out.push(limb([[TITAN.ribs[i] + 1.7, GROUND + TITAN.high, spine(TITAN.ribs[i])], [TITAN.ribs[i + 1] + 1.7, GROUND + TITAN.high * (1 - max(0, TITAN.ribs[i + 1]) * 0.006), spine(TITAN.ribs[i + 1])], 1.5, 1.4]));
  // The jaws and the cheeks, and the top of the skull, which rises towards the back.
  for (const side of [-1, 1]) out.push(box(from, to, GROUND - 2, GROUND + roof + 1.5, side * cheek, side * (cheek + thick), 0.12));
  const middle = lerp(from, to, 0.42);
  out.push(box(from, middle, GROUND + roof, GROUND + roof + 3, -cheek - thick, cheek + thick, 0.35), box(middle, to, GROUND + roof, GROUND + roof + 7, -cheek - thick, cheek + thick, 0.3));
  for (const [x, z, r] of TITAN.tail) out.push(limb([[x, GROUND - 1.5, z], [x + 0.2, GROUND + r * 1.7, z], r, r * 0.65]));
  for (const [x, z, r] of NEEDLES) out.push(limb([[x, GROUND - 3, z], [x + 0.6, GROUND + 10 + r * 3, z - 0.5], r, r * 0.42]));
  for (const [x, z, r] of COLOSSUS) out.push(limb([[x, GROUND - 3, z], [x + 0.4, GROUND + r * 1.5, z], r, r * 0.7]));
  return out;
}

const arena: Arena = {
  plays: ['infected'],
  lone: true,
  look: 'sand',
  // Nobody lives here. These are only two open places that everything can be reached from.
  bases: [{ x: -128, z: 0, yaw: PI / 2, radius: 8 }, { x: 124, z: 0, yaw: -PI / 2, radius: 8 }],
  kind,
  crossings: [],
  blocks: BLOCKS,
  vents: GEYSERS,
  ramps: KICKS.map(([x, z, yaw, long, half]) => ({ x, z, yaw, long, half })),
  floods: [],
  flood: 0,
};

/** A track of packed sand from the west to the east. It goes up and down with the dunes. */
function track(name: string, half: number, mark: Way['mark'], points: [number, number][], more: Partial<Way> = {}): Way {
  const line = curve(([[-166, 1], [-142, 0], ...points, [128, 0], [156, 0]] as [number, number][]).map(([x, z]): P => [x, z, GROUND])).map(([x, z]): P => [x, z, land(x, z)]);
  return { name, half, mark, from: 'west', to: 'east', points: line, bank: 6, ...more };
}

function scatter({ r, slope, add, put }: Scatter): void {
  for (const [x, z, size] of ROCKS) put('rock', x, z, x * 0.7, size);
  // Small stones lie on the rim, where nobody drives.
  for (let i = 0; i < 400; i++) {
    const [x, z] = [(r() * 2 - 1) * (HALF[0] - 8), (r() * 2 - 1) * (HALF[1] - 8)];
    const size = r();
    if (rim(x, z) < 7 || slope(x, z) > 0.9) continue;
    add('rock', x, z, 0.8 + size * size * 3.2, 0.3);
  }
}

export const dunes: MapData = {
  ...TEXT.maps.dunes,
  half: HALF,
  arena,
  net: {
    ways: [
      track('the bones', 8, 'park', [[-108, 0], [-84, 0], [-68, 0], [-52, -1], [-36, -4], [-8, -1], [20, 2], [36, 4], [54, -7], [66, 6], [78, -6], [90, 7], [104, -7]], { widths: [[0, 8], [66, 8], [78, 5], [112, 5], [124, 8]] }),
      track('the temple road', 6, 'black', [[-126, -28], [-96, -62], [-62, -84], [-30, -58], [10, -52], [40, -56], ...([-34, -10, 14, 30] as const).map((a) => aboard(a, a > 0 ? a * 0.1 : 0)), [128, -44]], { strips: [{ d: 180, lane: 0, top: 1.25 }] }),
      track('the river bed', 6, 'red', [[-122, 26], [-100, 50], ...RIVER.map(([x, z]): [number, number] => [x, z]), [112, 28]], { strips: [{ d: 150, lane: 0, top: 1.25 }] }),
      track('the south rim', 6, 'cut', [[-148, 34], [-138, 66], [-112, 106 - 24], [-64, 86], [-34, 110], [30, 114], [74, 113], [106, 103], [142, 78], [152, 36]], {}),
      track('the north rim', 6, 'cut', [[-154, -36], [-136, -88], [-84, -104], [-30, -106], [30, -106], [62, -92], [96, -104], [140, -70], [150, -34]], { strips: [{ d: 190, lane: 0, top: 1.25 }] }),
    ],
    places: { west: 0, east: 420 }, finish: 400,
  },
  // Loose sand holds less than the packed tracks and the bed of the river.
  lies: (x, z) => ({ sand: 1 - max(river(x, z), 1 - smoothstep(4, 16, flat(x, z))) }),
  grip: (x, z) => lerp(0.8, 0.95, max(river(x, z), 1 - smoothstep(4, 16, flat(x, z)))),
  main: { points: [], half: 8 },
  branches: [],
  river: [],
  startS: 46,
  land,
  ground: () => [0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter,
  solids: solids(),
};
