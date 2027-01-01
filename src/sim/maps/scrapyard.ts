import { clamp, fbm, lerp, smoothstep } from '../noise';
import { curve } from '../track';
import type { MapData, P, Way } from './map';
import { SCRAPS, scraps } from './scraps';
import { TEXT } from '../../text';

/**
 * A desert city built out of scrap, for a chase. One wide road leads from a gate to a place that is safe, in the shape of an S.
 * Narrow roads run beside it, close enough to see whoever is on the main one, and cross it again and again. Two short cuts
 * go through the blocks inside the bends, for whoever has fallen behind.
 * Everything is measured along the main road, so a side road is only a list of how far beside it and how far above it is.
 */
type XZ = [x: number, z: number];
/** Pairs of a distance and a value. In between, the value changes smoothly. */
type Table = [d: number, value: number][];

/** How high the main road lies. The whole of it is level, so nobody loses sight of the chase behind a crest. */
export const FLOOR = 10;
const HALF: XZ = [530, 270];
/** Half of the width of the main road, of the roads beside it and of the short cuts. */
const [MAIN, SIDE, CUT] = [9, 4.5, 5];
/** How far the roads beside it are from the main road, from middle to middle. The high ones are a little nearer. */
const [BESIDE, HIGH] = [21, 20];
/** A road that leaves the main one needs this far to get beside it. */
const LEAD = 92;

const { hypot, floor, round, min, PI } = Math;

const arc = (x: number, z: number, r: number, from: number, to: number, n: number): XZ[] => Array.from({ length: n + 1 }, (_, i) => {
  const a = (lerp(from, to, i / n) * PI) / 180;
  return [x + r * Math.cos(a), z + r * Math.sin(a)];
});
/** The main road, from the gate in one corner to the end of the last straight in the opposite one. */
const COURSE: XZ[] = [
  [-385, 178], [-300, 182], [-210, 196], [-120, 188], [-20, 170], [80, 176], [170, 186], ...arc(210, 92, 95, 80, -80, 6),
  [140, -6], [60, 6], [-40, 8], [-130, -6], ...arc(-215, -96, 95, 80, 280, 7),
  [-120, -188], [-20, -176], [80, -186], [190, -190], [290, -188], [400, -188], [510, -188],
];

/** A row of points, with how far along it each of them is. */
interface Line { points: XZ[]; far: number[]; long: number }
function lineOf(points: XZ[]): Line {
  const far = [0];
  for (let i = 1; i < points.length; i++) far.push(far[i - 1] + hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { points, far, long: far[far.length - 1] };
}
const smooth = (points: XZ[]): Line => lineOf(curve(points.map(([x, z]): P => [x, z, 0])).map(([x, z]): XZ => [x, z]));
const MIDDLE = smooth(COURSE);

function pointAt({ points, far, long }: Line, d: number): XZ {
  d = clamp(d, 0, long - 1e-6);
  let [a, b] = [0, far.length - 1];
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (far[m] <= d) a = m;
    else b = m;
  }
  const t = (d - far[a]) / (far[b] - far[a]);
  return [lerp(points[a][0], points[b][0], t), lerp(points[a][1], points[b][1], t)];
}
/** A place on the main road, and the way that the road goes there. */
export function onMain(d: number): { x: number; z: number; tx: number; tz: number } {
  const [[x, z], a, b] = [d, d - 5, d + 5].map((q) => pointAt(MIDDLE, q));
  const n = hypot(b[0] - a[0], b[1] - a[1]);
  return { x, z, tx: (b[0] - a[0]) / n, tz: (b[1] - a[1]) / n };
}

function read(table: Table, d: number): number {
  const i = table.findIndex((q) => q[0] > d);
  if (i === 0) return table[0][1];
  if (i < 0) return table[table.length - 1][1];
  const [a, b] = [table[i - 1], table[i]];
  const t = (d - a[0]) / (b[0] - a[0]);
  // Without any sudden change in the bend, so that people can hold a side road flat out.
  return lerp(a[1], b[1], t * t * t * (t * (t * 6 - 15) + 10));
}

/** Where roads split and join, in metres along the main road. The short cuts lead from `washer` to `cranes`, and from there to `bumper`. */
const PLACES: Record<string, number> = { gate: 0, rust: 110, washer: 430, bend: 750, cranes: 1070, crusher: 1420, bumper: 1783, row: 2055, last: 2280, end: MIDDLE.long };
/**
 * The Crusher: here the main road gets as narrow as 11 metres. `from` and `to` are where the walls on both sides of it begin
 * and end, and `gate` and `exit` are the middles of the two frames, which stand right in front of the walls and right behind them.
 * This is the only stretch with room for it: the short cut has left by then, and the alleys have crossed and are as far away as they get.
 */
export const CRUSHER = { gate: 1283, from: 1288, to: 1319, exit: 1324, half: 5.5 };
const WIDTHS: Table = [[1258, MAIN], [1280, CRUSHER.half], [1326, CRUSHER.half], [1350, MAIN]];

/** For the heist: where the tanker waits before it leaves, in metres along the main road. */
export const TANKER_START = 66;
/**
 * For the heist: what the tanker has to pass, in this order, in metres along the main road. All roads meet at these places,
 * and each short cut leaves out one of them: the first one Washer Bend, and the second one the Crusher.
 */
export const CHECKPOINTS = [PLACES.washer, PLACES.bend, PLACES.cranes, PLACES.crusher, PLACES.bumper, PLACES.row];
/** For the heist: the evacuation zone. `s` is where the tanker has arrived, in metres along the main road, and `radius` is how far the green ground around it reaches. */
export const ZONE = { s: 2290, radius: 16 };

/** A road beside the main one. `off` is how far to the right of it it is, and `up` how much higher, both by the distance from where it leaves. */
interface Beside { name: string; from: string; to: string; off: Table; up?: Table; /** The stretch that is a bridge, up to a leap. */ deck?: [number, number] }
const longOf = (from: string, to: string): number => PLACES[to] - PLACES[from];

/** Two alleys that begin on opposite sides, and each cross the main road once on their way. `later` moves the crossing on from the middle. */
function braid(name: string, from: string, to: string, later = 0): Beside[] {
  const long = longOf(from, to);
  const mid = long / 2 + later;
  const [a, b] = [mid - 18, mid + 18];
  return [
    { name: `${name} left`, from, to, off: [[0, 0], [LEAD, -BESIDE], [a - 40, -BESIDE], [a + 40, BESIDE], [long - LEAD, BESIDE], [long, 0]] },
    { name: `${name} right`, from, to, off: [[0, 0], [LEAD, BESIDE], [b - 40, BESIDE], [b + 40, -BESIDE], [long - LEAD, -BESIDE], [long, 0]] },
  ];
}
/** A road on bridges. It climbs beside the main one, and ends with a leap down onto it. */
function high(name: string, from: string, to: string, side: 1 | -1): Beside {
  const long = longOf(from, to);
  return {
    name, from, to, off: [[0, 0], [LEAD, side * HIGH], [long - 100, side * HIGH], [long - 8, 0], [long, 0]],
    up: [[40, 0], [103, 7], [long - 68, 7], [long - 38, 0]], deck: [70, long - 68],
  };
}
/** An alley that dips onto the main road halfway, and leaves it again on the same side. */
function dip(name: string, from: string, to: string, side: 1 | -1): Beside {
  const [long, w] = [longOf(from, to), side * BESIDE];
  const mid = long / 2;
  return { name, from, to, off: [[0, 0], [90, w], [mid - 62, w], [mid - 4, side], [mid + 4, side], [mid + 62, w], [long - 90, w], [long, 0]] };
}
function alley(name: string, from: string, to: string, side: 1 | -1): Beside {
  const [long, w] = [longOf(from, to), side * BESIDE];
  return { name, from, to, off: [[0, 0], [LEAD, w], [long - LEAD, w], [long, 0]] };
}
const BESIDES: Beside[] = [
  ...braid('braid 1', 'rust', 'washer'), high('high 1', 'washer', 'bend', 1), dip('alley 1', 'washer', 'bend', -1), ...braid('braid 2', 'bend', 'cranes', 20),
  ...braid('braid 3', 'cranes', 'crusher', -30), dip('alley 2', 'crusher', 'bumper', 1), high('high 2', 'crusher', 'bumper', -1),
  ...braid('braid 4', 'bumper', 'row'), high('high 3', 'row', 'last', -1), alley('alley 3', 'row', 'last', 1),
];
/** The short cuts. They save about 300 metres each. */
const CUTS: { name: string; from: string; to: string; points: XZ[] }[] = [
  { name: 'cut 1', from: 'washer', to: 'cranes', points: [[112, 160], [152, 124], [158, 74], [126, 28]] },
  { name: 'cut 2', from: 'cranes', to: 'bumper', points: [[-62, 2], [-126, -28], [-154, -92], [-124, -160]] },
];

/** The colours of the lines on the small map: the roads beside the main one, those that end with a leap, and the short cuts. */
const LINES = { side: '#2fb7a8', high: '#ffd23c', cut: '#e8553a' };
/** The distance between two points of a way. */
const STEP = 2.5;
/** Every road has the mark `none`. An arch over a side road would have a foot in the main one, where the tanker sticks to it. */
const MARK = 'none';

function mainWays(): Way[] {
  const names = Object.keys(PLACES);
  return names.slice(1).map((to, i) => {
    const [a, b] = [PLACES[names[i]], PLACES[to]];
    const n = round((b - a) / STEP);
    return {
      name: `main ${i + 1}`, mark: MARK, from: names[i], to, half: MAIN, bank: 5,
      points: Array.from({ length: n + 1 }, (_, k): P => {
        const { x, z } = onMain(lerp(a, b, k / n));
        return [x, z, FLOOR];
      }),
      widths: Array.from({ length: Math.ceil((b - a) / 10) + 1 }, (_, k): [number, number] => [k * 10, read(WIDTHS, a + k * 10)]),
    };
  });
}

function wayBeside({ name, from, to, off, up, deck }: Beside): Way {
  const [start, long] = [PLACES[from], longOf(from, to)];
  const n = round(long / STEP);
  const points = Array.from({ length: n + 1 }, (_, k): P => {
    const d = lerp(0, long, k / n);
    const p = onMain(start + d);
    const o = read(off, d);
    return [p.x - p.tz * o, p.z + p.tx * o, FLOOR + (up ? read(up, d) : 0)];
  });
  const way: Way = { name, mark: MARK, colour: deck ? LINES.high : LINES.side, from, to, half: SIDE, points, bank: 3.5 };
  if (!deck) return way;
  // On the outside of a bend a road is longer than the main one beside it.
  const { far } = lineOf(points.map(([x, z]): XZ => [x, z]));
  const [begins, lip] = deck.map((d) => far[round((d / long) * n)]);
  // People who drive on without a boost have to get over it, also in a tanker.
  const length = 24;
  // The landing is wider than the road, because people come down on it from the side.
  return { ...way, deck: [begins, lip], rails: false, gap: { d: lip, length, ramp: 16, rise: 1.6, deep: 0 }, widths: [[lip + length - 12, SIDE], [lip + length + 4, 8]] };
}

function wayAcross({ name, from, to, points }: (typeof CUTS)[number]): Way {
  const [a, b] = [onMain(PLACES[from]), onMain(PLACES[to])];
  // It leaves and joins the main road in line with it.
  const line = smooth([[a.x, a.z], [a.x + a.tx * 12, a.z + a.tz * 12], ...points, [b.x - b.tx * 12, b.z - b.tz * 12], [b.x, b.z]]);
  return { name, mark: MARK, colour: LINES.cut, from, to, half: CUT, bank: 3.5, points: line.points.map(([x, z]): P => [x, z, FLOOR]) };
}

const ways: Way[] = [...mainWays(), ...BESIDES.map(wayBeside), ...CUTS.map(wayAcross)];

/** The points of all roads, sorted into squares, so that the land only has to look at those near a place. */
const SQUARE = 32;
const near = new Map<number, [x: number, z: number, half: number][]>();
const key = (i: number, j: number): number => i * 1000 + j;
for (const w of ways) for (const [x, z] of w.points) {
  const k = key(floor(x / SQUARE), floor(z / SQUARE));
  near.get(k)?.push([x, z, w.half]) ?? near.set(k, [[x, z, w.half]]);
}
/** How far a place is from the edge of the nearest road, up to 40 metres. The high roads count as well, although the ground lies below them. */
export function clear(x: number, z: number): number {
  let least = 40;
  const [i, j] = [floor(x / SQUARE), floor(z / SQUARE)];
  for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) for (const [px, pz, half] of near.get(key(a, b)) ?? []) least = min(least, hypot(px - x, pz - z) - half);
  return least;
}

export const scrapyard: MapData = {
  ...TEXT.maps.scrapyard,
  skulls: 2,
  half: HALF,
  look: 'scrap',
  net: { ways, places: PLACES, finish: ZONE.s },
  main: { points: [], half: MAIN },
  branches: [],
  river: [],
  only: 'heist',
  haul: { start: TANKER_START, checkpoints: CHECKPOINTS, zone: ZONE },
  startS: 60,
  // The heaps of scrap are high only away from every road, so between two roads people see each other.
  land: (x, z) => FLOOR - 0.5 + smoothstep(3, 24, clear(x, z)) * (9 + 5 * fbm(x * 0.02, z * 0.02)),
  ground: () => [0, 0, 0],
  // Dirt everywhere.
  lies: () => ({}),
  surface: () => 'dirt',
  strips: [],
  scatter: (kit) => scraps(kit, { clear, onMain, places: PLACES, crusher: CRUSHER, zone: ZONE.s }),
  shapes: SCRAPS,
};
