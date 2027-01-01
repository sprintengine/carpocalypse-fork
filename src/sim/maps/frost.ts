import type { Arena, Kind, Vent } from '../arena';
import { fbm, lerp, noise, smoothstep } from '../noise';
import { curve } from '../track';
import { away, both, clear, hillsAt, kicksAt, twice, Yard, type Hill, type Kick } from './field';
import type { MapData, P, Scatter, Way } from './map';
import { TEXT } from '../../text';

/**
 * A valley in the ice, for capture the flag. The forts stand on hills at both ends. Between them lies a frozen lake, where
 * the ice breaks in turns at two pairs of places. A crevasse runs from the lake to a glacier on each side. People jump over
 * it, or take a chute through the glacier: the north one runs downhill to the east, and the south one to the west.
 * Whatever is given for the side of the first team is also there for the other one, after half a turn.
 */
const GROUND = 13;
/** The water far down in the crevasse, and the bottom under it. */
const [WATER, FLOOR] = [2, -3];
const HALF: [number, number] = [260, 200];
const BASE = 190;
/** How much higher the forts stand, and how far their hills reach. */
const [HIGH, HILL] = [7, 66];
const [JUMP, CHUTE] = [90, 148];
/** Half the length of a chute, and how much higher its upper end is. */
const [LONG, DROP] = [92, 10];
const LAKE = [84, 60] as const;
const ICE = GROUND - 0.5;

const { hypot, sin, abs, sign, min, max, cos, PI } = Math;
/** The middle of the crevasse. It runs straight along Z where people jump over it. */
const rift = (z: number): number => sign(z) * (45 * smoothstep(20, 76, abs(z)) + 13 * smoothstep(103, 124, abs(z)));
const rough = (x: number, z: number): number => (noise(x, z) + noise(-x, -z)) / 2;
const lake = (x: number, z: number): number => (1 - hypot(x / LAKE[0], z / LAKE[1])) * LAKE[1];

/** Where the ice breaks, and how much later than the first pair. */
const HOLES = [[-44, -20, 13, 0], [-38, 27, 12, 11]] as const;
const ROCKS = [[-112, -30, 7.5], [-206, 74, 7], [-150, -122, 7], [-100, 94, 6], [-214, -96, 8]] as const;
const WALLS = [[-140, -11, -136, 11], [-106, 24, -93, 40]] as const;
const KICKS: Kick[] = [[-136, -42, 2.79, 15, 5.5, 3.6], [-96, 78, 2.9, 14, 5.5, 3.2], [-196, -118, 0.61, 16, 6, 3.8], [-186, 112, -0.68, 15, 5.5, 3.4], [-126, 90, 2.99, 15, 5.5, 3.4], [-238, 0, 0, 13, 6.5, 4.4]];
/** Woods, as x, z, radius, and how many pines stand in them, without those that would be in the way of a ramp. */
const WOODS = [[-134, -82, 28, 22], [-160, 100, 32, 24], [-70, -116, 9, 4], [-90, 62, 13, 6]] as const;
const PINES = WOODS.flatMap(([x, z, r, n]) => Array.from({ length: n }, (_, i): [number, number] => {
  const [a, d] = [i * 2.39996 + x, r * Math.sqrt((i + 0.5) / n)];
  return [x + d * cos(a), z + d * sin(a)];
})).filter(([x, z]) => clear(KICKS, x, z) && clear(KICKS, -x, -z));
const HILLS: Hill[] = [[-104, -8, 13, 2.8], [-76, -86, 12, 2.4], [-206, 118, 18, 4.4], [-222, -58, 14, 3.6], [-118, 118, 14, 3.6], [-128, 36, 11, 2.4]];
/** Fields of bumps that a lot of skiers have left, as x, z, radius, height and distance. */
const MOGULS = [[-176, -84, 21, 1, 9], [-62, 104, 15, 0.9, 8.5], [-92, 8, 13, 0.8, 8]] as const;
const LEAPS = [[rift(-JUMP) - 7, -JUMP, 0, 19, 8, 5.2], [rift(-JUMP) + 7, -JUMP, PI, 19, 8, 5.2]] as const;

/** How far inside the crevasse a place is, in metres. It is negative on land. */
function depth(x: number, z: number): number {
  const az = abs(z);
  const wide = lerp(11 + 2.5 * sin(az * 0.23), 9, 1 - smoothstep(9, 15, abs(az - JUMP)));
  return min(wide - abs(x - rift(z)), -lake(x, z) * 0.8, 127 - az);
}
function rim(x: number, z: number): number {
  const wob = 5 * sin(x * 0.04 - z * 0.05) * sin(x * 0.05 + z * 0.03);
  return ((abs(x) / 240) ** 3.2 + (abs(z) / 182) ** 3.2) ** (1 / 3.2) * 182 - 182 - wob * 0.6;
}
/** The middle of a chute, along Z. */
const bend = (x: number, side: number): number => side * (CHUTE + 11 * sin(x * side * 0.05));
/** How far inside a glacier a place is. */
const glacier = (x: number, z: number): number => min(abs(z) - 121, LONG + 4 * sin(abs(z) * 0.2) - abs(x));
/** How high the bottom of a chute is. The upper end of the north one is in the west. */
const slide = (x: number, side: number): number => GROUND + DROP * max(0, min(1, (side * x + LONG) / (LONG * 2)));

/** For the look of a place: whether it is on the lake, inside a glacier, and how far it is from the middle of a chute. */
export const frostAt = (x: number, z: number): [lake: number, glacier: number, off: number, none: number] =>
  [smoothstep(-1.5, 1.5, lake(x, z)), smoothstep(-3, 3, glacier(x, z)), max(-20, min(20, z - bend(x, sign(z)))), 0];

function land(x: number, z: number): number {
  const side = sign(z) || 1;
  const base = both((p, q) => hypot(p + BASE, q), x, z);
  const wild = smoothstep(30, 46, base) * smoothstep(-1, -9, lake(x, z));
  let bumps = 0;
  for (const [a, b, r, h, every] of MOGULS) for (const s of [1, -1]) {
    const [u, v] = [x * s - a, z * s - b];
    bumps += h * (1 - smoothstep(0.6, 1, hypot(u, v) / r)) * (0.5 + 0.5 * sin((u / every) * PI * 2) * sin((v / every) * PI * 2));
  }
  let y = GROUND + HIGH * (1 - smoothstep(29, HILL, base));
  y += wild * (1.4 * rough(x * 0.026, z * 0.026) + 0.4 * sin(x * 0.14) * sin(z * 0.14) + hillsAt(HILLS, x, z) + hillsAt(HILLS, -x, -z) + bumps);
  // The ramp behind the fort keeps its height up to the wall, so that whoever is slow rolls over the wall instead of into it.
  y += smoothstep(25.5, 28.5, base) * max(kicksAt(KICKS, x, z), kicksAt(KICKS, -x, -z));
  y += smoothstep(-20, 0, rim(x, z)) ** 2 * 7 + smoothstep(0, 9, rim(x, z)) * (24 + 9 * (fbm(x * 0.035, z * 0.035) + fbm(-x * 0.035, -z * 0.035)));
  // A slope leads up to the upper end of each chute.
  const top = hypot(x - side * LONG * 1.12, z - bend(side * LONG, side));
  y = max(y, GROUND + DROP * (1 - smoothstep(12, 46, top)));
  // The chute is a round channel in the glacier, and its walls are there to ride on.
  const out = abs(z - bend(x, side)) - 5.5;
  const channel = slide(x, side) + 0.6 * sin(x * 0.17) ** 2 + (max(0, out) ** 2) * 0.13;
  const inside = glacier(x, z);
  y = lerp(y, max(y, 33 + 3 * rough(x * 0.09, z * 0.09)), smoothstep(0, 6, inside));
  if (abs(x) < LONG + 12) y = lerp(y, min(y, channel), smoothstep(-10, 2, inside) * (1 - smoothstep(10, 13, out)));
  y = lerp(y, ICE, smoothstep(-3, 1, lake(x, z)));
  return lerp(y, FLOOR, smoothstep(-1.2, 2.4, depth(x, z)) * (1 - smoothstep(0, 5, inside)));
}

function kind(x: number, z: number): Kind {
  const az = abs(z);
  if (rim(x, z) > 3) return 'wall';
  if (glacier(x, z) > 0) return abs(z - bend(x, sign(z))) < 9 ? 'cave' : 'wall';
  if (hypot(x, z) < 12) return 'wall';
  if (both((p, q) => min(...HOLES.map(([a, b, r]) => hypot(p - a, q - b) - r)), x, z) < 0.5) return 'flood';
  if (lake(x, z) > 0) return 'ice';
  if (depth(x, z) > -0.5) return abs(az - JUMP) < 8 ? 'gap' : 'lava';
  if (both((p, q) => min(...WALLS.map((w) => away(p, q, w))), x, z) < 2.6) return 'wall';
  if (both((p, q) => min(...ROCKS.map(([a, b, c]) => hypot(p - a, q - b) - c)), x, z) < 0.6) return 'wall';
  // Bots look only at the middle of squares of 2.5 metres, so a smaller tree could stand between them, and nobody would see it.
  if (both((p, q) => min(...PINES.map(([a, b]) => hypot(p - a, q - b))), x, z) < 1.8) return 'wall';
  if (yard.blocks.some((b) => b.look === 'metal' && hypot(b.x - x, b.z - z) < b.size[0] + 1 && abs((x - b.x) * sin(b.yaw) + (z - b.z) * cos(b.yaw)) < b.size[2] + 1)) return 'wall';
  return abs(az - JUMP) < 8 && abs(x - rift(z)) < 30 ? 'ramp' : 'open';
}

const yard = new Yard(GROUND);
yard.fort(-BASE, 0, 0, GROUND + HIGH);
for (const w of WALLS) yard.wall(w, land((w[0] + w[2]) / 2, (w[1] + w[3]) / 2));
for (const l of LEAPS) yard.leap(l);
yard.close(rim);

const VENTS: Vent[] = twice([[-98, -52, 0], [-150, 58, 4.5]].map(([x, z, at]) => ({ x, z, radius: 4.2, up: 13, at })));

const arena: Arena = {
  plays: ['flags', 'hill', 'infected'],
  look: 'ice',
  bases: [{ x: -BASE, z: 0, yaw: PI / 2, radius: 28 }, { x: BASE, z: 0, yaw: -PI / 2, radius: 28 }],
  kind,
  crossings: [
    { name: 'the lake', x: 0, z: 0, seems: 1.25 },
    { name: 'the north jump', x: rift(-JUMP), z: -JUMP, jump: { x: rift(-JUMP) - 40, z: -JUMP } },
    { name: 'the south jump', x: rift(JUMP), z: JUMP, jump: { x: rift(JUMP) - 40, z: JUMP } },
    { name: 'the north chute', x: 0, z: bend(0, -1), downhill: 1, seems: 0.75 },
    { name: 'the south chute', x: 0, z: bend(0, 1), downhill: -1, seems: 0.75 },
  ],
  blocks: yard.blocks,
  vents: VENTS,
  ramps: twice(KICKS.map(([x, z, yaw, long, half]) => ({ x, z, yaw, long, half }))),
  floods: [],
  holes: twice(HOLES.map(([x, z, radius, late]) => ({ x, z, radius, late }))),
  flood: ICE + 0.7,
};

/** A worn track from one base to the other. It lies on the land as it is. `out` is the angle at which it leaves the first base, and `home` the same for the other one after half a turn. */
function road(name: string, half: number, mark: Way['mark'], out: number, home: number, points: [number, number][], more: (p: P[]) => Partial<Way> = () => ({})): Way {
  // It goes straight down the hill of the fort at one angle, and straight up the other hill.
  const ray = (a: number, r: number): [number, number] => [-BASE + r * cos(a), r * sin(a)];
  const up = [ray(home, HILL + 2), ray(home, 34)].map(([x, z]) => [-x, -z]);
  const first: P[] = [[-BASE, 0], ray(out, 34), ray(out, HILL + 2), ...points, ...up, [BASE, 0]].map(([x, z]) => [x, z, 0]);
  const line = curve(first).map(([x, z]): P => [x, z, land(x, z)]);
  return { name, half, mark, from: 'blue', to: 'purple', points: line, bank: 4, ...more(line) };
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
const turned = (p: [number, number][]): [number, number][] => p.map(([x, z]): [number, number] => [-x, -z]).reverse();
const jump = (side: number): Way => {
  const [x, z] = [rift(side * JUMP), side * JUMP];
  // The near side of the north jump is the far side of the south one.
  const [near, far]: [number, number][][] = [[[-106, -56], [-45 - 44, -JUMP]], [[-45 + 44, -JUMP], [44, -84], [96, -56]]];
  const [before, after] = side < 0 ? [near, far] : [turned(far), turned(near)];
  return road(side < 0 ? 'the north jump' : 'the south jump', 7, 'red', side * 0.4, side * -0.4, [...before, [x - 30, z], [x, z], [x + 30, z], ...after], (p) => {
    const d = along(p, x, z);
    // Snow fills the space under the ramps on both sides.
    const flat = p.map(([a, b, y]): P => [a, b, lerp(GROUND, y, smoothstep(28, 40, hypot(a - x, b - z)))]);
    return { points: flat, gap: { d: d - 9, length: 18, ramp: 15, rise: 3, deep: 14 }, kickers: [{ d: d + 9, rise: 3.75, ramp: 0.5, land: 15 }], strips: [{ d: d - (side < 0 ? 46 : 44), lane: 0, top: 1.25 }] };
  });
};
const chute = (side: number): Way => {
  const [upper, lower]: [number, number][][] = [[[-180, -100], [-138, -140]], [[122, -138], [166, -104]]];
  const [before, after] = side < 0 ? [upper, lower] : [turned(lower), turned(upper)];
  const middle = [-104, -88, -70, -50, -30, -10, 10, 30, 50, 70, 88, 104].map((x): [number, number] => [x, bend(max(-LONG, min(LONG, x)), side)]);
  // Only the north one gets strips here, because every strip is there again after half a turn.
  return road(side < 0 ? 'the north chute' : 'the south chute', 4.5, 'black', side * 1.75, side * -1.75, [...before, ...middle, ...after], (p) => ({ bank: 1.5, strips: side < 0 ? [-66, -8, 50].map((x) => ({ d: along(p, x, bend(x, side)), lane: 0, top: 1.3 })) : [] }));
};
const crossing = road('the lake', 8, 'park', 0.4, 0.4, [[-112, 16], [-84, 6], [-60, 3], [-26, -8], [0, -22], [26, -8], [60, 0], [84, -6], [112, -16]]);

function scatter({ r, slope, add, put }: Scatter): void {
  for (const [x, z, size] of ROCKS) for (const s of [1, -1]) put('rock', x * s, z * s, 0.4, size);
  put('rock', 0, 0, 0.3, 9.5);
  for (const [i, [x, z]] of PINES.entries()) for (const s of [1, -1]) put('snowpine', x * s, z * s, i, 1.1 + ((i * 7) % 5) * 0.12);
  // More pines and stones stand on the rim, where nobody drives.
  for (let i = 0; i < 2600; i++) {
    const [x, z] = [(r() * 2 - 1) * (HALF[0] - 8), (r() * 2 - 1) * (HALF[1] - 8)];
    const [size, tree] = [r(), r()];
    if (rim(x, z) < 8 || slope(x, z) > 1.1 || glacier(x, z) > -6) continue;
    if (tree < 0.6) add('snowpine', x, z, 0.9 + size * 0.8, 0.3);
    else add('rock', x, z, 0.8 + size * size * 3, 0.3);
  }
}

export const frost: MapData = {
  ...TEXT.maps.frost,
  half: HALF,
  arena,
  net: { ways: [crossing, jump(-1), jump(1), chute(-1), chute(1)], places: { blue: 0, purple: 520 }, finish: 500 },
  lava: (x, z) => (depth(x, z) > -4 && glacier(x, z) < 2 ? WATER : -Infinity),
  // Packed snow holds well. The lake hardly does, and a chute lies in between.
  lies: (x, z) => {
    const ice = Math.max(smoothstep(-1, 2, lake(x, z)), smoothstep(0, 4, glacier(x, z)));
    return { ice, snow: 1 - ice };
  },
  grip: (x, z) => lerp(lerp(0.92, 0.45, smoothstep(-1, 2, lake(x, z))), 0.7, smoothstep(0, 4, glacier(x, z))),
  main: { points: [], half: 8 },
  branches: [],
  river: [],
  startS: 60,
  land,
  ground: () => [0, 0, 0],
  surface: (_, x, z) => (lake(x, z) > 0 || glacier(x, z) > 0 ? 'ice' : 'snow'),
  strips: [],
  scatter,
  shapes: { snowpine: { solid: 'trunk', radius: 0.36, half: 2.6, lift: 2.4 } },
};
