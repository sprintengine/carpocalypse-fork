import type { Arena, Kind, Vent } from '../arena';
import { DOUBLE } from '../boosts';
import { fbm, lerp, noise, smoothstep } from '../noise';
import { curve } from '../track';
import { both, hillsAt, kicksAt, twice, Yard, type Hill, type Kick } from './field';
import type { MapData, P, Scatter, Way } from './map';
import { TEXT } from '../../text';

/**
 * A long red canyon with a fort at each end, for capture the flag. Nothing here burns or drowns anybody, so people can jump
 * as they like. The giant geyser stands in the middle, with ramps all around it that throw people past each other. On each
 * side of it stands a flat rock with a run-up, to leap off towards the geyser. Along both walls runs a high road, which is
 * broken in the middle. Smaller geysers lift people onto the rocks and the high roads.
 * Whatever is given for the side of the first team is also there for the other one, after half a turn.
 */
const GROUND = 13;
const HALF: [number, number] = [290, 170];
/** How far the floor reaches from the middle, along X and Z. */
const [LONG, WIDE] = [262, 132];

const { hypot, sin, cos, abs, sign, min, max, PI } = Math;
/** The middle of the canyon, which winds. */
const middle = (x: number): number => -16 * sin((x / LONG) * PI);
const [BX, BZ] = [-206, middle(-206)];

/**
 * The high road: how high it lies, between where it climbs on each side, and how wide it is. `side` is how wide the slope down to the floor is,
 * which people can drive up. `gap` is half of the hole in its middle, with a ramp of that length and height on both sides.
 */
const HIGH = { up: 9, from: 118, to: 190, half: 10, side: 21, gap: 12, ramp: 20, rise: 2.6 };
/** The middle of the high road, seen from the middle of the canyon. */
const ledge = (x: number): number => 118 - 24 * smoothstep(HIGH.from, HIGH.to, abs(x));
/** How far a place is from the middle of the high road on its side. It is positive towards the middle of the canyon. */
const offLedge = (x: number, z: number): number => ledge(x) - abs(z - middle(x));

/** The flat rock: its middle, the way that people leap off it, half of its length and width, how high it is, its run-up, and how wide the slopes beside it are. */
export const ANVIL = { x: -80, z: 49, way: 0.4445, long: 14, half: 9.5, high: 7.5, climb: 46, track: 7, lip: 1.5, skirt: 15 };
/** A place seen from the rock: along the way that people leap, and across it. */
const onAnvil = (x: number, z: number): [along: number, across: number] => {
  const [dx, dz] = [x - ANVIL.x, z - ANVIL.z];
  return [dx * cos(ANVIL.way) - dz * sin(ANVIL.way), dx * sin(ANVIL.way) + dz * cos(ANVIL.way)];
};

/** Ramps of packed earth. The first one leads over the back wall of the fort, and the next two throw people past the giant geyser. */
const KICKS: Kick[] = [
  [-254, BZ, 0, 13, 6.5, 4.4, 7], [-54, -15, 0, 16, 6.5, 4.6], [15, 56, PI / 2, 16, 6.5, 4.6],
  [-158, 44, 0.25, 16, 6, 3.6], [-134, -42, -0.2, 16, 6, 3.6], [-112, 94, 0.05, 17, 6, 3.8], [-66, -68, -2.88, 16, 5.5, 3.6], [-226, -40, 0.2, 15, 6, 3.4],
];
const HILLS: Hill[] = [[-122, 10, 16, 3.6], [-44, 90, 15, 3.4], [-36, -84, 14, 3], [-206, 66, 17, 4.2], [-160, -76, 15, 3.4], [-88, -30, 12, 2.4]];
/** Fields of waves, as x, z, radius, height, distance between two of them, and their direction. */
const WAVES = [[-160, 92, 19, 0.7, 10, 0.1], [-104, -58, 15, 0.7, 9.5, 1.3]] as const;
const ROCKS = [[-101, 6, 6], [-146, -14, 5], [-20, 72, 5.5], [-116, -78, 6], [-172, 24, 4.4], [-48, -44, 4.6], [-184, 92, 6], [-56, 12, 3.6]] as const;

const vent = (x: number, z: number, at: number, up: number, radius = 4.2): Vent => ({ x, z, radius, up, at });
/** The one in the middle, those that lift people onto the flat rocks and the high roads, and one in the open. */
export const GIANT = vent(0, 0, 0, 22, 7);
const VENTS: Vent[] = [GIANT, ...twice([
  vent(...((): [number, number] => { const b = -(ANVIL.half + 9.5); return [ANVIL.x + b * sin(ANVIL.way), ANVIL.z + b * cos(ANVIL.way)]; })(), 2.2, 16.5),
  vent(-66, middle(-66) - ledge(-66) + HIGH.half + 11, 4.5, 18),
  vent(-150, 14, 6.7, 14),
])];

/** How far outside the floor of the canyon a place is. */
function rim(x: number, z: number): number {
  const v = z - middle(x);
  const wob = 5 * sin(x * 0.05 + z * 0.03) * sin(x * 0.03 - z * 0.06);
  return ((abs(x) / LONG) ** 4 + (abs(v) / WIDE) ** 4) ** 0.25 * WIDE - WIDE - wob * 0.6;
}
const rough = (x: number, z: number): number => (noise(x, z) + noise(-x, -z)) / 2;

/** A slope from 1 down to 0 between two places, which gets flatter towards its foot, so that nobody hits it with the nose. */
const foot = (from: number, to: number, v: number): number => (1 - max(0, min(1, (v - from) / (to - from)))) ** 2;

/** How high the flat rock and its run-up stand here above the floor. */
function anvil(x: number, z: number): number {
  const { long, half, high, climb, track, lip, skirt } = ANVIL;
  const [a, b] = onAnvil(x, z);
  if (a < -long - climb || a > long + 4 || abs(b) > half + skirt) return 0;
  const run = high * foot(track, track + skirt, abs(b)) * max(0, min(1, (a + long + climb) / climb));
  // On the side of the geyser it is steep, because people are lifted onto it there.
  const top = (b < 0 ? smoothstep(half + 3, half, -b) : foot(half, half + skirt, b)) * smoothstep(-long - 3, -long, a) * (high + lip * max(0, (a + 2) / (long + 2)) ** 1.7);
  return max(run, top) * smoothstep(long + 3, long, a);
}

/** How high the high road lies above the floor, as if there were no hole in it. */
const course = (x: number): number => HIGH.up * smoothstep(HIGH.to, HIGH.from, abs(x)) + HIGH.rise * (1 - max(0, min(1, (abs(x) - HIGH.gap) / HIGH.ramp))) ** 1.6;
/** The high road, with its hole. */
function shelf(x: number, z: number): number {
  const up = course(x) * smoothstep(8, 4, rim(x, z)) * smoothstep(HIGH.gap - 3, HIGH.gap, abs(x));
  // Beside the hole the slope is as steep as the hole itself.
  const side = lerp(4, HIGH.side, smoothstep(HIGH.gap, HIGH.gap + 28, abs(x)));
  return up * smoothstep(HIGH.half + side, HIGH.half, offLedge(x, z));
}

/** How green the bottom of the canyon is, from 0 to 1. */
const green = (x: number, z: number): number => smoothstep(0.02, 0.3, (fbm(x * 0.017 + 40, z * 0.017, 3) + fbm(40 - x * 0.017, -z * 0.017, 3)) / 2 + 0.12 - 0.3 * smoothstep(-34, -12, rim(x, z)));
/** How near a hot spring is, from 0 to 1. */
export const springAt = (x: number, z: number): number => max(...VENTS.map((v) => 1 - smoothstep(v.radius + 1, v.radius * 2.6, hypot(x - v.x, z - v.z))));

function land(x: number, z: number): number {
  const base = both((p, q) => hypot(p - BX, q - BZ), x, z);
  const [high, rock] = [shelf(x, z), max(anvil(x, z), anvil(-x, -z))];
  const wild = smoothstep(28, 44, base) * (1 - springAt(x, z)) * smoothstep(3, 0, max(high, rock));
  const kicks = max(kicksAt(KICKS, x, z), kicksAt(KICKS, -x, -z));
  let waves = 0;
  for (const [a, b, r, h, every, way] of WAVES) for (const s of [1, -1]) {
    const [u, v] = [x * s - a, z * s - b];
    waves += h * (1 - smoothstep(0.6, 1, hypot(u, v) / r)) * (0.5 - 0.5 * cos(((u * sin(way) + v * cos(way)) / every) * PI * 2));
  }
  let y = GROUND + wild * (1.5 * rough(x * 0.024, z * 0.024) + 0.4 * sin(x * 0.13) * sin(z * 0.13) + max(hillsAt(HILLS, x, z) + hillsAt(HILLS, -x, -z), waves));
  // The giant geyser has built itself a low cone.
  y += 1.3 * (1 - smoothstep(GIANT.radius + 1, 24, hypot(x, z)));
  // Their feet lie on the land as it is there, or there would be a step all around them.
  for (const up of [kicks, max(high, rock)]) y = max(y, lerp(y, GROUND + up, smoothstep(0, 1, up)));
  // The bank in front of the walls is there to ride on, but not beside the high road, which reaches the wall.
  // Nor is it in the hole of that road, where people would sit on it out of reach.
  const bank = smoothstep(-20, 0, rim(x, z)) ** 2 * 7 * (1 - smoothstep(28, 16, abs(x)) * smoothstep(HIGH.half + 8, HIGH.half, offLedge(x, z)));
  y = max(y, y + bank * (1 - smoothstep(0, 5, high)));
  return max(y, lerp(min(y, GROUND + 7), GROUND + 33 + 9 * (fbm(x * 0.035, z * 0.035) + fbm(-x * 0.035, -z * 0.035)), smoothstep(0, 9, rim(x, z))));
}

/** The hole in the high road, and what lies around it. */
const hole = (x: number, z: number): boolean => abs(x) < HIGH.gap + 0.5 && offLedge(x, z) < HIGH.half;
/** Whether something stands here that nobody gets through. Whoever is on top of a drop can go down it. */
export function solidAt(x: number, z: number): boolean {
  if (rim(x, z) > 3) return true;
  if (both((p, q) => min(...ROCKS.map(([a, b, c]) => hypot(p - a, q - b) - c)), x, z) < 0.6) return true;
  return BLOCKS.some((b) => b.look === 'metal' && hypot(b.x - x, b.z - z) < b.size[0] + 1 && abs((x - b.x) * sin(b.yaw) + (z - b.z) * cos(b.yaw)) < b.size[2] + 1);
}
/** Bots take a drop for a wall, and stay on the level that they are on. */
function drop(x: number, z: number): boolean {
  const o = offLedge(x, z);
  if (o > HIGH.half && o < HIGH.half + 6 && abs(x) < HIGH.to - 22) return true;
  return both((p, q) => {
    const [a, b] = onAnvil(p, q);
    const { long, half, climb, track } = ANVIL;
    if (a > long - 1 && a < long + 4 && abs(b) < half + 4) return 0;
    const edge = a > -long - 2 ? half : a > -long - climb + 16 ? track : Infinity;
    return a < long + 4 && abs(b) > edge - 0.5 && abs(b) < edge + 4.5 ? 0 : 1;
  }, x, z) < 0.5;
}

function kind(x: number, z: number): Kind {
  if (solidAt(x, z) || drop(x, z)) return 'wall';
  if (hole(x, z)) return 'gap';
  return abs(x) < 34 && offLedge(x, z) < HIGH.half ? 'ramp' : 'open';
}

const yard = new Yard(GROUND);
const BLOCKS = yard.blocks;
yard.fort(BX, BZ, 0);
yard.close(rim);

const LINE = -ledge(0);
const arena: Arena = {
  plays: ['flags', 'hill', 'infected'],
  look: 'gulch',
  bases: [{ x: BX, z: BZ, yaw: PI / 2, radius: 28 }, { x: -BX, z: -BZ, yaw: -PI / 2, radius: 28 }],
  kind,
  crossings: [
    { name: 'north of the geyser', x: 0, z: -40 },
    { name: 'south of the geyser', x: 0, z: 40 },
    { name: 'the north high road', x: 0, z: LINE, jump: { x: -46, z: LINE + middle(-46), pace: 26 }, out: { x: 0, z: LINE + 28, below: GROUND + HIGH.up - 0.5 }, seems: 0.64 },
    { name: 'the south high road', x: 0, z: -LINE, jump: { x: -46, z: -LINE + middle(-46), pace: 26 }, out: { x: 0, z: -LINE - 28, below: GROUND + HIGH.up - 0.5 }, seems: 0.64 },
  ],
  // Without lava between the two halves, a line through the middle says which way somebody takes.
  gate: (x, z) => (abs(x) > 4 ? -1 : z < 0 ? 0 : 1),
  blocks: BLOCKS,
  vents: VENTS,
  ramps: twice(KICKS.map(([x, z, yaw, long, half]) => ({ x, z, yaw, long, half }))),
  floods: [],
  flood: 0,
};

const turned = (p: [number, number][]): [number, number][] => p.map(([x, z]): [number, number] => [-x, -z]).reverse();
/** A worn track from one fort to the other. It lies on the land as it is. */
function road(name: string, half: number, mark: Way['mark'], points: [number, number][], more: (p: P[]) => Partial<Way> = () => ({})): Way {
  const first: P[] = ([[BX, BZ], [BX + 34, BZ], ...points, [-BX - 34, -BZ], [-BX, -BZ]] as [number, number][]).map(([x, z]) => [x, z, 0]);
  const line = curve(first).map(([x, z]): P => [x, z, land(x, z)]);
  return { name, half, mark, from: 'blue', to: 'purple', points: line, bank: 4, worn: true, widths: [[0, 8], [62, 8], [80, half]], ...more(line) };
}
/** How far along a road the place nearest to here is. */
function along(p: P[], x: number, z: number): number {
  let [best, least, d] = [0, Infinity, 0];
  p.forEach((q, i) => {
    if (i) d += hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]);
    const far = hypot(q[0] - x, q[1] - z);
    if (far < least) [best, least] = [d, far];
  });
  return best;
}
/** Past the giant geyser on one side, over the first ramp. */
const floor = (side: number): Way => {
  const north: [number, number][] = [[-150, -2], [-112, -13], [-84, -15], [-54, -15], [-36, -15], [-10, -17], [16, -20], [50, -24], [86, -17], [124, -22], [150, -14]];
  return road(side < 0 ? 'north of the geyser' : 'south of the geyser', 6.5, 'park', side < 0 ? north : turned(north), (p) => (side < 0 ? { strips: [{ d: along(p, -70, -15), lane: 0, top: 1.25 }] } : {}));
};
const above = (side: number): Way => {
  const at = (x: number): [number, number] => [x, middle(x) + side * ledge(x)];
  return road(side < 0 ? 'the north high road' : 'the south high road', 9, 'red', [-184, -170, -150, -130, -110, -90, -70, -50, -30, -12, 0, 12, 30, 50, 70, 90, 110, 130, 150, 170, 184].map(at), (p) => {
    const d = along(p, -HIGH.gap, at(-HIGH.gap)[1]);
    // The cars of people fall faster and need the burst, so they find a double strip in every lane.
    // The land has the hole and both ramps already, the same from either side. The road only stops there.
    return { points: p.map(([x, z, y]): P => [x, z, abs(x) < HIGH.from ? GROUND + course(x) : y]), gap: { d, length: HIGH.gap * 2 + 2.6, ramp: 1, rise: 0, deep: 0 }, strips: [0, -4.4, 4.4].map((lane) => ({ d: d - 30, lane, top: DOUBLE.top })) };
  });
};

function scatter({ r, slope, add, put }: Scatter): void {
  for (const [x, z, size] of ROCKS) for (const s of [1, -1]) put('rock', x * s, z * s, 0.4, size);
  // Bushes can be driven through, so they need not be the same on both sides.
  for (let i = 0; i < 1500; i++) {
    const [x, z] = [(r() * 2 - 1) * (HALF[0] - 8), (r() * 2 - 1) * (HALF[1] - 8)];
    const [size, pick] = [r(), r()];
    if (slope(x, z) > 0.5) continue;
    if (rim(x, z) > 7) add(pick < 0.4 ? 'cactus' : 'rock', x, z, 0.8 + size * size * 2.6, 0.3);
    else if (rim(x, z) < 0 && kind(x, z) === 'open' && springAt(x, z) < 0.05 && land(x, z) < GROUND + 5 && pick < green(x, z) * 0.55 && hypot(abs(x) + BX, z - sign(x) * -BZ) > 34) add('bush', x, z, 0.5 + size * 0.7);
  }
}

export const gulch: MapData = {
  ...TEXT.maps.gulch,
  half: HALF,
  arena,
  net: { ways: [floor(-1), floor(1), above(-1), above(1)], places: { blue: 0, purple: 520 }, finish: 500 },
  main: { points: [], half: 8 },
  branches: [],
  river: [],
  startS: 60,
  land,
  // Nothing grows on a road, in the hot water, or through the iron floor of a fort.
  ground: ({ x, z, road: worn }) => [0, green(x, z) * (1 - worn) * (1 - smoothstep(0, 0.25, springAt(x, z))) * smoothstep(28, 33, both((p, q) => hypot(p - BX, q - BZ), x, z)), 0],
  // Dirt everywhere.
  lies: () => ({}),
  surface: () => 'dirt',
  strips: [],
  scatter,
  // They lean against the wall that closes the canyon, and leave the bank in front of it free to ride on.
  stacks: (c) => rim(c.x, c.z) - c.sz > -2,
};
