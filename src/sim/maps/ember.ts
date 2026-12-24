import type { Arena, Block, Kind, Vent } from '../arena';
import { fbm, lerp, noise, smoothstep } from '../noise';
import { curve } from '../track';
import type { MapData, P, Scatter, Way } from './map';

/**
 * An arena inside a volcano, for capture the flag. A river of lava cuts it in two, and the bases lie in opposite corners.
 * There are five ways across: an island in a lake in the middle, with a narrow bridge and a path that lava covers now and then
 * on each side, two jumps, and two caves. Everything else is open ground with hills, waves and ramps to play on.
 * Whatever is given for the side of the first team is also there for the other one, after half a turn.
 */
const LAVA = 8;
const FLOOR = 3;
const GROUND = 13;
const HALF: [number, number] = [260, 200];
const [BX, BZ] = [-188, 72];
/** How far from the middle the jumps and the caves are, along Z. */
const [JUMP, CAVE] = [98, 148];
const LAKE = 64;
const ISLAND = 33;
/** The bridge and the path that floods, from the island to the shore. */
const BRIDGE: [number, number, number, number] = [-27, 11.5, -74, 31];
const PATH: [number, number, number, number] = [-26, -16, -70, -38];

const { hypot, sin, abs, sign, min, max, atan2, cos, PI } = Math;
const river = (z: number): number => 48 * sin((z / 190) * PI);
const away = (x: number, z: number, [a, b, c, d]: readonly number[]): number => {
  const t = max(0, min(1, ((x - a) * (c - a) + (z - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2)));
  return hypot(x - a - t * (c - a), z - b - t * (d - b));
};
/** The nearer one of two things that lie opposite each other. */
const both = (f: (x: number, z: number) => number, x: number, z: number): number => min(f(x, z), f(-x, -z));
/** The ground is rough in the same way on both sides. */
const rough = (x: number, z: number): number => (noise(x, z) + noise(-x, -z)) / 2;

const ROCKS = [[-120, 20, 8], [-128, 118, 9], [-70, 112, 5.5], [-150, -30, 7], [-102, -46, 9], [-170, -100, 7], [-64, 40, 5], [-207, 2, 6]] as const;
const POOLS = [[-98, 98, 11, 7.5], [-140, -128, 13, 9]] as const;
const WALLS = [[-136, 30, -122, 33], [-90, -12, -86, -34], [-178, -52, -198, -66]] as const;
/** Iron ramps with a sharp lip, as the place of the lip, the way they throw people, length, half width and height: over the river, and one from the shore of the lake to the island. */
const LEAPS = [[river(-JUMP) - 7, -JUMP, 0, 19, 8, 5.2], [river(-JUMP) + 7, -JUMP, Math.PI, 19, 8, 5.2], [-66, -2, 0.16, 20, 5, 6.2]] as const;
/** Round hills, as x, z, radius and height. A fast vehicle flies off the top of them. */
const HILLS = [[-96, 58, 17, 4.2], [-186, 8, 13, 3.2], [-146, -58, 14, 3.6], [-116, 44, 9, 2], [-104, 116, 13, 3.2], [-162, 6, 19, 4.6], [-120, -72, 20, 5], [-186, -112, 18, 4.2], [-92, 140, 15, 3.6], [-196, 128, 17, 4]] as const;
/** Ramps that stand on their own, as x, z, the way they throw people, length, half width and height. The one behind the base leads over its wall. */
const RAMPS = [[-206, -14, 1.2, 15, 5.5, 3.4], [-80, 16, -2.2, 14, 5.5, 3], [-122, -108, 0.75, 15, 5.5, 3.4], [-150, 100, 0.55, 17, 6, 3.6], [-108, -20, -0.9, 16, 5.5, 3.4], [-172, -78, 1.35, 17, 6, 3.6], [-70, 72, 2.5, 15, 5.5, 3.2], [-232, 88.5, 0.366, 16, 6.5, 4.6], [-140, 142, 0.05, 16, 6, 3.4]] as const;
/** Fields of waves, as x, z, radius, height, distance between two of them, and their direction. */
const WAVES = [[-134, 76, 17, 0.6, 9, 0.9], [-128, -46, 16, 0.65, 9.5, 2.3], [-80, -72, 26, 0.75, 10.5, 0.4], [-158, 126, 24, 0.7, 10, 1.2], [-208, -36, 22, 0.8, 11, 1.5]] as const;

/** How far inside lava a place is, in metres. It is negative on land. */
function depth(x: number, z: number): number {
  const r = hypot(x, z);
  const az = abs(z);
  const wide = lerp(15 + 3 * sin(az * 0.11), 11, 1 - smoothstep(10, 17, abs(az - JUMP)));
  let d = wide - abs(x - river(z));
  if (r < LAKE + 8) d = max(d, min(LAKE - r, r - ISLAND));
  if (r < ISLAND) d = r - ISLAND;
  return max(d, -both((p, q) => min(...POOLS.map(([a, b, c, e]) => (hypot((p - a) / c, (q - b) / e) - 1) * min(c, e))), x, z));
}

/** How far outside the rim of the crater a place is. */
function rim(x: number, z: number): number {
  const wob = 5 * sin(x * 0.05 + z * 0.03) * sin(x * 0.03 - z * 0.06);
  return ((abs(x) / 238) ** 3.4 + (abs(z) / 180) ** 3.4) ** (1 / 3.4) * 180 - 180 - wob * 0.6;
}

/** The mountain over the river at both ends: how far inside it a place is. */
const mountain = (x: number, z: number): number => min(abs(z) - 122, 46 + 4 * sin(abs(z) * 0.13 + 1) - abs(x - river(sign(z) * CAVE)));
const tunnel = (x: number, side: number): number => side * (CAVE + 9 * sin((x - river(side * CAVE)) * 0.055) * side);

function hills(x: number, z: number): number {
  let y = 0;
  for (const [a, b, r, h] of HILLS) y += h * (1 - smoothstep(0, 1, hypot(x - a, z - b) / r)) ;
  for (const [a, b, r, h, every, way] of WAVES) y += h * (1 - smoothstep(0.6, 1, hypot(x - a, z - b) / r)) * (0.5 - 0.5 * cos((((x - a) * sin(way) + (z - b) * cos(way)) / every) * PI * 2));
  for (const [a, b, way, long, half, h] of RAMPS) {
    const [along, side] = [(x - a) * cos(way) - (z - b) * sin(way), abs((x - a) * sin(way) + (z - b) * cos(way))];
    if (along < 0 || along > long + 7) continue;
    // Behind the lip it slopes down, so that nobody gets stuck against it.
    const up = along < long ? (along / long) ** 1.6 : 1 - smoothstep(0, 7, along - long);
    y = max(y, h * up * (1 - smoothstep(half, half + 3, side)));
  }
  return y;
}

function land(x: number, z: number): number {
  const base = both((p, q) => hypot(p - BX, q - BZ), x, z);
  const wild = smoothstep(26, 44, base);
  // Long, low swells everywhere, and hills, waves and ramps on top of them.
  let y = GROUND + wild * (1.5 * rough(x * 0.028, z * 0.028) + 0.55 * sin(x * 0.16) * sin(z * 0.16) + max(hills(x, z), hills(-x, -z)));
  y += smoothstep(-20, 0, rim(x, z)) ** 2 * 7 + smoothstep(0, 9, rim(x, z)) * (24 + 9 * (fbm(x * 0.035, z * 0.035) + fbm(-x * 0.035, -z * 0.035)));
  y = lerp(y, 29 + 3 * rough(x * 0.09, z * 0.09), smoothstep(0, 5, mountain(x, z)));
  if (hypot(x, z) < LAKE) y = GROUND + 2.2 * (1 - smoothstep(9, 27, hypot(x, z)));
  // The path that floods lies just above the lava.
  const path = both((p, q) => away(p, q, PATH), x, z);
  const lava = smoothstep(-1.2, 2.6, depth(x, z)) * (1 - smoothstep(0, 5, mountain(x, z)));
  y = lerp(y, FLOOR, lava);
  if (hypot(x, z) < LAKE + 10) y = lerp(y, max(LAVA + 1.1, lerp(GROUND, LAVA + 1.1, smoothstep(-5, 5, depth(x, z)))), 1 - smoothstep(7, 9.5, path));
  return y;
}

function kind(x: number, z: number): Kind {
  const [r, az] = [hypot(x, z), abs(z)];
  if (rim(x, z) > 3) return 'wall';
  if (mountain(x, z) > 0) return abs(z - tunnel(x, sign(z))) < 8 ? 'cave' : 'wall';
  if (both((p, q) => min(...WALLS.map((w) => away(p, q, w))), x, z) < 2.6) return 'wall';
  if (both((p, q) => min(...ROCKS.map(([a, b, c]) => hypot(p - a, q - b) - c)), x, z) < 0.6 || r < 7) return 'wall';
  if (BLOCKS.some((b) => b.look === 'metal' && hypot(b.x - x, b.z - z) < b.size[0] + 1 && abs((x - b.x) * sin(b.yaw) + (z - b.z) * cos(b.yaw)) < b.size[2] + 1)) return 'wall';
  if (depth(x, z) > -0.5) {
    if (r < LAKE + 6 && both((p, q) => away(p, q, BRIDGE), x, z) < 4.6) return 'bridge';
    if (r < LAKE + 6 && both((p, q) => away(p, q, PATH), x, z) < 6.5) return 'flood';
    return abs(az - JUMP) < 8 && r > LAKE && abs(x - river(z)) < 20 ? 'gap' : 'lava';
  }
  return abs(az - JUMP) < 8 && abs(x - river(z)) < 32 ? 'ramp' : 'open';
}

const BLOCKS: Block[] = [];
const turned = (b: Block): Block => ({ ...b, x: -b.x, z: -b.z, yaw: b.yaw + PI });
const put = (b: Block): void => void BLOCKS.push(b, turned(b));
// The fort is a ring of iron plates that lean outwards, with a wide entrance towards the middle and two small doors.
const FRONT = atan2(-BZ, -BX);
const off = (a: number, b: number): number => abs(atan2(sin(a - b), cos(a - b)));
for (let i = 0; i < 28; i++) {
  const a = (i / 28) * PI * 2;
  if (off(a, FRONT) < 0.5 || off(a, FRONT + 1.75) < 0.27 || off(a, FRONT - 1.75) < 0.27) continue;
  // Behind the base it is lower, where a ramp leads over it.
  const h = off(a, FRONT + PI) < 0.4 ? 1.1 : 2.8;
  put({ x: BX + 28 * cos(a), z: BZ + 28 * sin(a), y: GROUND + h - 0.4, yaw: PI / 2 - a, size: [3.4, h, 0.5], look: 'metal', tilt: 0.14 });
}
for (const [a, b, c, d] of WALLS) put({ x: (a + c) / 2, z: (b + d) / 2, y: GROUND + 1.2, yaw: atan2(-(d - b), c - a), size: [hypot(c - a, d - b) / 2, 2, 0.8], look: 'metal' });
for (const [x, z, way, long, half, h] of LEAPS) {
  const slope = atan2(h, long);
  put({ x: x - (long / 2) * cos(way), z: z + (long / 2) * sin(way), y: GROUND + h / 2 - 0.35, yaw: way + PI / 2, size: [half, 0.3, hypot(long, h) / 2], look: 'ramp', tilt: -slope });
  // The edge bends down, so that somebody who comes from the other side and falls short slides up over it.
  put({ x: x + 0.75 * cos(way), z: z - 0.75 * sin(way), y: GROUND + h - 0.95, yaw: way + PI / 2, size: [half, 0.3, 1.1], look: 'ramp', tilt: 0.8 });
}
// The roof of a cave is a row of slabs that lie on the walls beside the road.
for (let i = -5; i <= 5; i++) {
  const x = river(CAVE) + i * 7.6;
  const [z, next] = [tunnel(x, 1), tunnel(x + 1, 1)];
  put({ x, z, y: GROUND + 11.5 + (i % 2 ? 0.7 : 0), yaw: atan2(-(next - z), 1), size: [4.4, 2.6, abs(i) === 5 ? 13 : 17], look: 'roof' });
}

// The bank along the rim is there to ride on, and a cliff behind it keeps everybody in the crater.
const EDGE = 96;
const rimAt = (a: number): [number, number] => {
  let [near, far] = [100, 300];
  while (far - near > 0.05) {
    const r = (near + far) / 2;
    if (rim(r * cos(a), r * sin(a)) < 3) near = r;
    else far = r;
  }
  return [near * cos(a), near * sin(a)];
};
for (let i = 0; i < EDGE / 2; i++) {
  const [[a, b], [c, d]] = [rimAt((i / EDGE) * PI * 2), rimAt(((i + 1) / EDGE) * PI * 2)];
  put({ x: (a + c) / 2, z: (b + d) / 2, y: GROUND + 30, yaw: atan2(-(d - b), c - a), size: [hypot(c - a, d - b) / 2 + 0.6, 34, 0.6], look: 'cliff' });
}

const VENTS: Vent[] = ([[-176, 32, 0], [-108, -98, 3], [-66, 92, 6]] as const).flatMap(([x, z, at]) => [{ x, z, radius: 4.2, up: 13, at }, { x: -x, z: -z, radius: 4.2, up: 13, at }]);

const arena: Arena = {
  bases: [{ x: BX, z: BZ, yaw: atan2(-BX, -BZ), radius: 28 }, { x: -BX, z: -BZ, yaw: atan2(BX, BZ), radius: 28 }],
  kind,
  crossings: [
    { name: 'the island', x: 0, z: 14 },
    { name: 'the north jump', x: river(-JUMP), z: -JUMP, jump: { x: river(-JUMP) - 40, z: -JUMP } },
    { name: 'the south jump', x: river(JUMP), z: JUMP, jump: { x: river(JUMP) - 40, z: JUMP } },
    { name: 'the north cave', x: river(-CAVE), z: tunnel(river(-CAVE), -1) },
    { name: 'the south cave', x: river(CAVE), z: tunnel(river(CAVE), 1) },
  ],
  blocks: BLOCKS,
  vents: VENTS,
  ramps: RAMPS.flatMap(([x, z, yaw, long, half]) => [{ x, z, yaw, long, half }, { x: -x, z: -z, yaw: yaw + PI, long, half }]),
  floods: [[...PATH, 9.5], [-PATH[0], -PATH[1], -PATH[2], -PATH[3], 9.5]],
  flood: LAVA + 1.9,
};

const long = (p: P[]): number => p.reduce((n, q, i) => (i ? n + hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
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
/** A worn road from one base to the other. It is given up to the middle, and goes on in the same way behind it. */
function road(name: string, half: number, mark: Way['mark'], points: [number, number][], more: (p: P[]) => Partial<Way> = () => ({})): Way {
  const first: P[] = [[BX, BZ, GROUND], [BX + 36 * cos(FRONT), BZ + 36 * sin(FRONT), GROUND], ...points.map(([x, z]): P => [x, z, GROUND])];
  const line = curve(first);
  return { name, half, mark, from: 'blue', to: 'purple', points: line, bank: 7, ...more(line) };
}
const FAR: [number, number][] = [[-BX - 36 * cos(FRONT), -BZ - 36 * sin(FRONT)], [-BX, -BZ]];
const jump = (side: number): Way => {
  const [x, z] = [river(side * JUMP), side * JUMP];
  return road(side < 0 ? 'the north jump' : 'the south jump', 8, 'red', [...(side < 0 ? [[-104, -88], [x - 44, z]] : [[-60, 86], [x - 44, z]]) as [number, number][], [x - 30, z], [x, z], [x + 30, z], ...(side < 0 ? [[x + 44, z], [60, -86]] : [[x + 44, z], [104, 88]]) as [number, number][], ...FAR], (p) => {
    const d = along(p, x, z);
    // Earth fills the space under the iron ramps on both sides.
    return { gap: { d: d - 9, length: 18, ramp: 15, rise: 3, deep: 10 }, kickers: [{ d: d + 9, rise: 3.75, ramp: 0.5, land: 15 }], strips: [{ d: d - 48, lane: 0, top: 1.25 }] };
  });
};
const cave = (side: number): Way => {
  const at = (u: number): [number, number] => [river(side * CAVE) + u, tunnel(river(side * CAVE) + u, side)];
  return road(side < 0 ? 'the north cave' : 'the south cave', 7, 'black', [...(side < 0 ? [[-118, -106]] : [[-96, 128]]) as [number, number][], ...[-60, -44, -30, -15, 0, 15, 30, 44, 60].map(at), ...(side < 0 ? [[96, -128]] : [[118, 106]]) as [number, number][], ...FAR], () => ({ bank: 3 }));
};
const over = (name: string, a: readonly number[]): Way => road(name, 5, 'park', [[a[2] - 16, a[3] + (a[3] > 0 ? 7 : -8)], [a[2], a[3]], [a[0], a[1]], [-5, a[1] > 0 ? 15 : -15], [5, a[1] > 0 ? 15 : -15]]);
const bridge = over('the bridge', BRIDGE);
// From the island it goes on over the bridge of the other side.
bridge.points = curve([[BX, BZ, GROUND], [BX + 36 * cos(FRONT), BZ + 36 * sin(FRONT), GROUND], [-94, 40, GROUND], [BRIDGE[2], BRIDGE[3], GROUND], [BRIDGE[0], BRIDGE[1], GROUND], [-13, 13, GROUND], [0, 14.5, GROUND], [13, 5, GROUND], [18, -6, GROUND], [-BRIDGE[0], -BRIDGE[1], GROUND], [-BRIDGE[2], -BRIDGE[3], GROUND], [94, -40, GROUND], ...FAR.map(([x, z]): P => [x, z, GROUND])]);
const [shore, isle] = [along(bridge.points, BRIDGE[2] + 7, BRIDGE[3] - 3), along(bridge.points, BRIDGE[0] - 3, BRIDGE[1] + 1)];
bridge.half = 4.5;
bridge.widths = [[0, 8], [shore - 24, 8], [shore - 6, 4.5], [long(bridge.points) - shore + 6, 4.5], [long(bridge.points) - shore + 24, 8]];
bridge.decks = [[shore, isle], [long(bridge.points) - isle, long(bridge.points) - shore]];
bridge.rails = false;

function scatter({ r, slope, add, put: place }: Scatter): void {
  for (const [x, z, size] of ROCKS) for (const s of [1, -1]) place('rock', x * s, z * s, 0.4, size);
  place('rock', 0, 0, 0, 6.5);
  // Small stones lie on the rim, where nobody drives.
  for (let i = 0; i < 1400; i++) {
    const [x, z] = [(r() * 2 - 1) * (HALF[0] - 8), (r() * 2 - 1) * (HALF[1] - 8)];
    const size = r();
    if (rim(x, z) < 7 || slope(x, z) > 0.9) continue;
    add('rock', x, z, 0.8 + size * size * 3.5, 0.3);
  }
}

export const ember: MapData = {
  name: 'Ember Pit',
  line: 'Two teams, two flags. Bring theirs home.',
  half: HALF,
  arena,
  net: { ways: [bridge, jump(-1), jump(1), cave(-1), cave(1)], places: { blue: 0, purple: 520 }, finish: 500 },
  grounds: { dust: { grip: 1, colour: '#8f7466', dust: '#d8c0ae' } },
  lava: (x, z) => (depth(x, z) > -4 && mountain(x, z) < 2 && rim(x, z) < 12 ? LAVA : -Infinity),
  main: { points: [], half: 8 },
  branches: [],
  river: [],
  startS: 60,
  land,
  ground: () => [0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter,
};
