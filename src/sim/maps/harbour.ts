import type { Arena, Block, Kind } from '../arena';
import { BOX, type Load, type Slot } from '../cranes';
import { smoothstep } from '../noise';
import { curve } from '../track';
import { away, kicksAt, type Kick } from './field';
import type { MapData, P, Scatter, Way } from './map';
import { TEXT } from '../../text';

/**
 * A harbour where a ship has brought the plague, made for infected. Stacks of containers make a maze, and cranes set single
 * ones down across its lanes, so that other ways are open every 22 seconds. In the south the ship lies in the water. Three
 * gangways lead to its deck. In the north there are a shed that can be driven through, a dry dock to hide in or to jump
 * over, and a few tanks. Ramps throw people over the first row of containers, into the square in the middle of the maze.
 */
export const GROUND = 13;
/** How high the sea is. */
export const SEA = 10.6;
const HALF: [number, number] = [230, 190];
/** The wall around the harbour, and the edge of the quay. */
export const EDGE = { x: 150, north: -118, quay: 84 } as const;

const { hypot, abs, max, min, PI } = Math;

/** One container takes so many metres of a row. */
export const PITCH = 12.4;
/** A row of containers, two deep: its middle, how high each of its places is stacked, and whether it runs along Z. */
export interface Stack { x: number; z: number; tiers: number[]; turned?: boolean; /** It is only one container deep. */ thin?: true }
const ROWS = { a: 55, b: 36, c: 17, d: -2, e: -21 };
export const STACKS: Stack[] = [
  // Everybody can jump over the middle of the first and of the last row.
  ...[ROWS.a, ROWS.e].flatMap((z, i): Stack[] => [
    { x: -87.9, z, tiers: [3, 2, 4] }, { x: -43.9, z, tiers: i ? [2, 3] : [3, 2] }, { x: 0.1, z, tiers: [1, 1, 1] },
    { x: 44.1, z, tiers: i ? [4, 2] : [2, 3] }, { x: 88.1, z, tiers: [2, 4, 3] },
  ]),
  ...[ROWS.b, ROWS.d].flatMap((z, i): Stack[] => [
    { x: -94.1, z, tiers: i ? [2, 3] : [4, 2] }, { x: -50.1, z, tiers: [3, 4, 2] }, { x: 50.3, z, tiers: [2, 3, 3] }, { x: 94.3, z, tiers: i ? [3, 2] : [2, 4] },
  ]),
  { x: -87.9, z: ROWS.c, tiers: [2, 3, 2] }, { x: -43.9, z: ROWS.c, tiers: [4, 2] }, { x: 44.1, z: ROWS.c, tiers: [3, 4] }, { x: 88.1, z: ROWS.c, tiers: [3, 2, 3] },
  { x: -25, z: ROWS.c, tiers: [2], thin: true }, { x: 25, z: ROWS.c, tiers: [2], thin: true },
  // Beside the maze, on both sides.
  ...[-128, 128].flatMap((x, i): Stack[] => [{ x, z: 41, tiers: i ? [2, 3] : [3, 2], turned: true }, { x, z: -7, tiers: i ? [3, 2] : [2, 3], turned: true }]),
  // Left behind in the north.
  { x: -136, z: -62, tiers: [1], turned: true, thin: true }, { x: 134, z: -98, tiers: [2], turned: true, thin: true }, { x: -30, z: -43, tiers: [1], thin: true }, { x: 32, z: -45, tiers: [1], thin: true },
  // On the ship.
  { x: -95, z: 118, tiers: [2], turned: true, thin: true }, { x: -38, z: 118, tiers: [2, 3, 2] }, { x: 28, z: 118, tiers: [2, 3, 2] }, { x: 90, z: 118, tiers: [2], thin: true },
];

/** The ship, from its stern in the west to its bow, and the gangways. */
export const SHIP = { z: 118, half: 18, from: -106, to: 112, taper: 30 } as const;
export const GANGWAYS = [-70, -8, 70] as const;
/** Half the width of a gangway. It gets wider towards both ends, so that nobody has to turn sharply beside the water. */
export const gangwayAt = (z: number): number => 6.5 + 6 * smoothstep(3.5, 8, abs(z - MIDWAY));
/** The middle between the quay and the ship. */
export const MIDWAY = 92;
/** Half the width of the ship, which gets narrower towards its bow. */
export const beamAt = (x: number): number => SHIP.half * (1 - 0.62 * smoothstep(SHIP.to - SHIP.taper, SHIP.to, x) ** 1.5);
/** How far a place is from the edge of whatever can be driven on. It is below zero on it. */
function off(x: number, z: number): number {
  const ship = max(abs(z - SHIP.z) - beamAt(x), SHIP.from - x, x - SHIP.to);
  const gang = max(min(...GANGWAYS.map((g) => abs(x - g))) - gangwayAt(z), EDGE.quay - 2 - z, z - SHIP.z);
  return min(z - EDGE.quay, ship, gang);
}

/** The shed: half of its size, how high its roof is, and its doors, as the side and where the middle is along it. */
export const SHED = { x: -88, z: -76, long: 30, wide: 18, high: 8.4, door: 5.5, doors: { south: [-100, -74], north: [-88], west: [-76], east: [-76] } } as const;
/** The racks in it. */
export const RACKS = [[-101, -82], [-75, -82], [-88, -69]] as const;
/** Tanks, as x, z and radius. */
export const TANKS = [[-30, -68, 7.5], [-14, -92, 6], [-40, -99, 6], [33, -104, 5]] as const;
/** The container that the plague came out of, and how far its slime has run. */
export const ZERO = { x: 128, z: -50, r: 9 } as const;
/** The dry dock: a trench with a slope at each end, and how wide and deep it is. */
export const DOCK = { from: 42, to: 116, z: -72, half: 6, bank: 9, deep: 4.3, ends: 24 } as const;

/** Ramps of steel plates: two over the rows of containers, and two over the dry dock. */
const KICKS: Kick[] = [
  [-8, 83, PI / 2, 12, 5.5, 3.5, 5], [9, -50, -PI / 2, 13, 5.5, 3.5, 5],
  [72, -40, PI / 2, 14, 5.5, 3.1, 7], [92, -104, -PI / 2, 14, 5.5, 3.1, 7],
];

/** How deep the dry dock is at a place, from 0 to 1. */
export function dockAt(x: number, z: number): number {
  const { from, to, z: mid, half, bank, ends } = DOCK;
  const end = smoothstep(0, ends, min(x - from, to - x));
  return (1 - smoothstep(half, half + bank, away(x, z, [from, mid, to, mid]))) * end;
}

function land(x: number, z: number): number {
  const out = off(x, z);
  if (out > 0) return GROUND - 8 * smoothstep(0, 1.5, out);
  return GROUND - DOCK.deep * dockAt(x, z) + kicksAt(KICKS, x, z);
}

const TALL = 12;
/** The solid part of a stack. Nobody gets on top of two containers, so everything that is higher goes up as far as anybody could fly. */
const stacks: Block[] = STACKS.map(({ x, z, tiers, turned, thin }) => {
  const high = tiers.every((n) => n === 1) ? BOX.high : TALL / 2;
  return { x, z, y: GROUND + high, yaw: turned ? PI / 2 : 0, size: [(tiers.length * PITCH) / 2 - 0.1, high, thin ? BOX.wide : BOX.wide * 2 + 0.05], look: 'box' };
});
const shed: Block[] = [];
/** A wall of the shed along X or along Z, with a hole for each door. */
function wall(at: number, from: number, to: number, doors: readonly number[], turned: boolean): void {
  let begin = from;
  for (const end of [...doors.map((d) => d - SHED.door), to]) {
    const [mid, half] = [(begin + end) / 2, (end - begin) / 2];
    shed.push({ x: turned ? at : mid, z: turned ? mid : at, y: GROUND + SHED.high / 2 - 0.5, yaw: turned ? PI / 2 : 0, size: [half, SHED.high / 2 + 0.5, 0.5], look: 'shed' });
    begin = end + SHED.door * 2;
  }
}
const { long, wide } = SHED;
wall(SHED.z + wide, SHED.x - long, SHED.x + long, SHED.doors.south, false);
wall(SHED.z - wide, SHED.x - long, SHED.x + long, SHED.doors.north, false);
wall(SHED.x - long, SHED.z - wide, SHED.z + wide, SHED.doors.west, true);
wall(SHED.x + long, SHED.z - wide, SHED.z + wide, SHED.doors.east, true);
const racks: Block[] = RACKS.map(([x, z]) => ({ x, z, y: GROUND + 1.8, yaw: 0, size: [5, 1.8, 1.3], look: 'metal' }));
const rim: Block[] = [
  ...[-1, 1].map((s): Block => ({ x: s * (EDGE.x + 0.6), z: (EDGE.north + HALF[1]) / 2, y: GROUND + 30, yaw: PI / 2, size: [(HALF[1] - EDGE.north) / 2, 34, 0.6], look: 'cliff' })),
  { x: 0, z: EDGE.north - 0.6, y: GROUND + 30, yaw: 0, size: [EDGE.x + 1, 34, 0.6], look: 'cliff' },
];
/** The rail of the ship, as pieces along its edge. It is open at the gangways, and somebody in a hurry can jump off the deck at the stern. At the bow the house of the crew begins behind it. */
export const RAIL: [ax: number, az: number, bx: number, bz: number][] = [
  [-106, 135.4, 84, 135.4], [84, 135.4, 98, 131.6], [98, 131.6, 109, 125.4], [84, 100.6, 98, 104.4], [98, 104.4, 109, 110.6], [109, 110.6, 109, 125.4],
  [-56, 100.6, -22, 100.6], [6, 100.6, 56, 100.6], [-106, 100.6, -84, 100.6],
];
const rail: Block[] = RAIL.map(([a, b, c, d]) => ({ x: (a + c) / 2, z: (b + d) / 2, y: GROUND + 0.9, yaw: Math.atan2(-(d - b), c - a), size: [hypot(c - a, d - b) / 2, 1.5, 0.3], look: 'metal' }));
const zero: Block = { x: ZERO.x, z: ZERO.z, y: GROUND + BOX.high, yaw: 0.5, size: [BOX.long, BOX.high, BOX.wide], look: 'box' };
const BLOCKS: Block[] = [...stacks, zero, ...shed, ...racks, ...rail, ...rim];

const inside = (b: Block, x: number, z: number): boolean => {
  const [dx, dz] = [x - b.x, z - b.z];
  const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
  return abs(dx * c - dz * s) < b.size[0] + 0.7 && abs(dx * s + dz * c) < b.size[2] + 0.8;
};
function kind(x: number, z: number): Kind {
  if (abs(x) > EDGE.x - 0.8 || z < EDGE.north + 0.8) return 'wall';
  if (off(x, z) > -0.8) return 'lava';
  if (TANKS.some(([a, b, r]) => hypot(x - a, z - b) < r + 0.7)) return 'wall';
  // The ramp at the edge of the quay is steep, and would count as a shore that falls into the sea.
  const [[a, b, , size, half]] = KICKS;
  if (abs(x - a) < half + 3 && z < b && z > b - size - 3) return 'ramp';
  return BLOCKS.some((b) => b.look !== 'cliff' && inside(b, x, z)) ? 'wall' : 'open';
}

const along = (x: number, z: number): Slot => ({ x, z, turned: false });
const across = (x: number, z: number): Slot => ({ x, z, turned: true });
/** Two containers for each crane. The one moves after the first and the third step, and the other after the second and the fourth. */
const pair = (crane: number, [p, q]: [Slot, Slot], [r, t]: [Slot, Slot]): Load[] => [{ crane, slots: [p, q, q, p] }, { crane, slots: [r, r, t, t] }];
/** The middle of each lane between two rows. */
const LANE = { ab: 45.5, bc: 26.5, cd: 7.5, de: -11.5 };
const LOADS: Load[] = [
  // In the west and in the east of the maze. Each of them blocks a long lane, or a gap between two stacks.
  ...pair(0, [across(-44, LANE.bc), along(-62.8, ROWS.a)], [across(-92, LANE.cd), along(-75.2, ROWS.d)]),
  ...pair(1, [across(44, LANE.cd), along(63, ROWS.e)], [across(92, LANE.bc), along(75.4, ROWS.b)]),
  // The ways into the square in the middle.
  ...pair(2, [along(-25, ROWS.a), along(25.2, ROWS.e)], [along(25.2, ROWS.a), along(-25, ROWS.e)]),
  // The ship has a crane of its own, which shuts a gangway or a part of the deck.
  ...pair(3, [along(-70, MIDWAY), across(-50, 108)], [across(32, 108), along(70, MIDWAY)]),
];
/** The rails on which the cranes run, along X: over the maze, and along the edges of the ship. */
export const RAILS = { yard: { from: ROWS.e, to: ROWS.a, high: 20, x: 104 }, ship: { from: 98.5, to: 137.5, high: 19, x: 96, reach: 89 } } as const;
/** Which rails each crane runs on. */
export const CRANES: (keyof typeof RAILS)[] = ['yard', 'yard', 'yard', 'ship'];

const arena: Arena = {
  plays: ['infected'],
  lone: true,
  look: 'harbour',
  bases: [{ x: -138, z: 70, yaw: PI / 2, radius: 8 }, { x: 138, z: 70, yaw: -PI / 2, radius: 8 }],
  kind,
  crossings: [],
  blocks: BLOCKS,
  vents: [],
  ramps: KICKS.map(([x, z, yaw, size, half]) => ({ x, z, yaw, long: size, half })),
  floods: [],
  flood: 0,
  cranes: { loads: LOADS, steps: 4, ground: GROUND },
};

/** A lane that is marked on the ground, from the west to the east. */
function lane(name: string, half: number, mark: Way['mark'], points: [number, number][], more: Partial<Way> = {}): Way {
  const line = curve(([[-146, 17], [-140, 17], ...points, [140, 17], [146, 17]] as [number, number][]).map(([x, z]): P => [x, z, GROUND])).map(([x, z]): P => [x, z, land(x, z)]);
  return { name, half, mark, from: 'west', to: 'east', points: line, worn: true, ...more };
}

/** The roof of the shed, and its tanks. */
function solids(): Float32Array[] {
  const roof = [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [0, 1.2].flatMap((y) => [SHED.x + a * (long + 0.5), GROUND + SHED.high + y, SHED.z + b * (wide + 0.5)])));
  const tanks = TANKS.map(([x, z, r]) => Array.from({ length: 16 }, (_, i) => (i / 16) * PI * 2).flatMap((a) => [-1, TALL].flatMap((y) => [x + r * Math.cos(a), GROUND + y, z + r * Math.sin(a)])));
  return [roof, ...tanks].map((p) => new Float32Array(p));
}

export const harbour: MapData = {
  ...TEXT.maps.harbour,
  half: HALF,
  arena,
  net: {
    ways: [
      lane('the maze', 8, 'park', [[-118, 12], [-104, 7.5], [-60, 7.5], [-30, 8], [0, 7.5], [30, 7], [60, 7.5], [104, 7.5], [118, 12]], { widths: [[0, 8], [66, 8], [78, 5.5], [212, 5.5], [224, 8]] }),
      lane('the quay', 6, 'black', [[-140, 48], [-126, 70], [-80, 72], [-40, 68], [-8, 64.5], [24, 68], [80, 72], [126, 70], [140, 48]], { strips: [{ d: 120, lane: 0, top: 1.25 }, { d: 250, lane: 0, top: 1.25 }] }),
      lane('the north road', 6, 'red', [[-140, -14], [-124, -38], [-80, -42], [-34, -33.5], [9, -31], [34, -34], [80, -33], [116, -36], [140, -14]], { strips: [{ d: 110, lane: 0, top: 1.25 }] }),
    ],
    places: { west: 0, east: 300 }, finish: 290,
  },
  lava: (_, z) => (z > EDGE.quay - 4 ? SEA : -Infinity),
  lies: () => ({ tarmac: 1 }),
  grip: () => 1,
  main: { points: [], half: 8 },
  branches: [],
  river: [],
  startS: 46,
  land,
  ground: () => [0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter: (_: Scatter): void => {},
  solids: solids(),
};
