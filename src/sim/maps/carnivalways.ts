import { lerp, smoothstep } from '../noise';
import { beside, hill, LAP, onLap, read, STEP, type Table } from './carnivalroute';
import type { P, Way } from './map';
import { START_ROAD, startRoad } from './startroad';

/** Half of the width of the main road, of the roads beside it, of the ones on stilts, and of the short cuts. */
export const [MAIN, SIDE, HIGH, CUT] = [9, 4.5, 5.2, 5];
/** A road that leaves the main road needs this far to get beside it. */
const LEAD = 88;

/** Where roads split and join, in metres of the lap. */
export const PLACES = { gate: 0, stalls: 190, clown: 560, wheel: 860, coaster: 1160, ghost: 1560, spin: 1850, pond: 2110 };
export type Place = keyof typeof PLACES;
const NAMES = Object.keys(PLACES) as Place[];
const next = (from: Place): Place => NAMES[(NAMES.indexOf(from) + 1) % NAMES.length];
/** The lap ends where it begins, at the gate. */
const endOf = (from: Place): number => PLACES[next(from)] || LAP;
const length = (from: Place): number => endOf(from) - PLACES[from];

/** The bumpers in the main road, as how far along the lap and how far to the right they stand. */
export const BUMPERS: readonly (readonly [d: number, lane: number])[] = [[1905, 0], [1965, -5.5], [1965, 5.5], [2025, 0]];
export const BUMPER = 1.5;
/** Where popcorn lies deep on the main road. */
export const CORN: readonly (readonly [from: number, to: number])[] = [[352, 404], [625, 672], [1385, 1432], [1618, 1668]];
/** The jumps on the main road, and its boost strips with how far to the right they lie. */
const KICKS = [300, 440, 700, 1300, 1450, 1700, 2250];
const STRIPS = [[60, -4], [330, 4], [1215, 0], [2330, 4]];
const KICK = { rise: 1.8, ramp: 24, land: 34 };

const LINES = { side: '#2fd6e0', high: '#ffd23c', cut: '#ff4fa0' };
/** Every road has the mark `none`. An arch over a side road would have a foot in the main road. */
const MARK = 'none';

/** A road beside the main road. Distances are measured along the main road, from where it leaves. `off` is how far to the right it is, and `up` how much higher. */
interface Strand {
  name: string; from: Place; colour: string; off: Table; up?: Table; half?: number;
  /** The stretch that is a bridge. */
  deck?: [number, number];
  /** A leap at `d`. */
  leap?: { d: number; length: number; rise: number };
  kicks?: number[]; strips?: number[];
}
function alley(name: string, from: Place, side: 1 | -1, more: Partial<Strand> = {}): Strand {
  const long = length(from);
  return { name, from, colour: LINES.side, off: [[0, 0], [LEAD, side * 21], [long - LEAD, side * 21], [long, 0]], ...more };
}
/** A road on stilts that ends with a leap down onto the main road. */
function high(name: string, from: Place, side: 1 | -1, ups: Table, strips: number[]): Strand {
  const long = length(from);
  return {
    name, from, colour: LINES.high, half: HIGH, strips, off: [[0, 0], [LEAD, side * 20], [long - 96, side * 20], [long - 6, 0], [long, 0]],
    up: [...ups, [long - 66, ups[ups.length - 1][1]], [long - 36, 0]], deck: [66, long - 66], leap: { d: long - 66, length: 26, rise: 1.6 },
  };
}
const strands = (): Strand[] => [
  high('roofs', 'stalls', -1, [[26, 0], [96, 5]], [60, 200]), alley('alley', 'stalls', 1, { strips: [100, 230] }),
  alley('cheek', 'clown', 1, { kicks: [150], strips: [95, 200] }),
  alley('teacups', 'wheel', 1), alley('swans', 'wheel', -1, { strips: [92, 200] }),
  high('coaster', 'coaster', 1, [[34, 0], [106, 11], [146, 7.5], [192, 11.5], [238, 7.5], [308, 11]], [36, 150, 244]),
  alley('cannon', 'coaster', -1, { colour: LINES.cut, half: CUT, strips: [120], leap: { d: 158, length: 38, rise: 2.9 } }),
  alley('dodgems', 'spin', 1), alley('hoopla', 'spin', -1, { strips: [86, 170] }),
  alley('ducks', 'pond', -1), alley('flume', 'pond', 1, { kicks: [160], strips: [90, 210] }),
];
/** The short cuts across a bend: through the mouth of the clown, and through the ghost train. */
const CUTS: { name: string; from: Place }[] = [{ name: 'mouth', from: 'clown' }, { name: 'ghost train', from: 'ghost' }];
/** How far along the short cut the teeth of the clown are, in metres. */
export const TEETH = 118;

/** How far along a row of points each of them is. */
export function farOf(points: readonly P[]): number[] {
  let d = 0;
  return points.map(([x, z], i) => (d += i ? Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) : 0));
}

function mainWays(): Way[] {
  return NAMES.map((from, i) => {
    const [a, b] = [PLACES[from], endOf(from)];
    const n = Math.round((b - a) / STEP);
    const points = Array.from({ length: n + 1 }, (_, k): P => {
      const d = lerp(a, b, k / n);
      return [...beside(d, 0), hill(d)];
    });
    const far = farOf(points);
    const along = (d: number): number => far[Math.round(((d - a) / (b - a)) * n)];
    const here = (d: number): boolean => d > a && d < b;
    return {
      name: `main ${i + 1}`, mark: MARK, from, to: next(from), half: MAIN, points, bank: 5, pull: 1.3,
      kickers: KICKS.filter(here).map((d) => ({ d: along(d), ...KICK })),
      strips: STRIPS.filter(([d]) => here(d)).map(([d, lane]) => ({ d: along(d), lane, top: 1.22 })),
      posts: BUMPERS.filter(([d]) => here(d)).map(([d, lane]) => ({ d: along(d), lane, r: BUMPER })),
    };
  });
}

function wayBeside({ name, from, colour, off, up, half = SIDE, deck, leap, kicks = [], strips = [] }: Strand): Way {
  const [start, long] = [PLACES[from], length(from)];
  const n = Math.round(long / STEP);
  const points = Array.from({ length: n + 1 }, (_, k): P => {
    const d = lerp(0, long, k / n);
    return [...beside(start + d, read(off, d)), hill(start + d) + (up ? read(up, d) : 0)];
  });
  // On the outside of a bend a road is longer than the main road beside it.
  const far = farOf(points);
  const along = (d: number): number => far[Math.round((d / long) * n)];
  const way: Way = {
    name, mark: MARK, colour, from, to: next(from), half, points, bank: 3.5,
    kickers: kicks.map((d) => ({ d: along(d), ...KICK })), strips: strips.map((d) => ({ d: along(d), lane: 0, top: 1.36 })),
  };
  if (deck) Object.assign(way, { deck: deck.map(along), rails: true });
  if (!leap) return way;
  const lip = along(leap.d);
  // The landing is wider than the road, because people come down on it from the side.
  return { ...way, gap: { d: lip, length: leap.length, ramp: 16, rise: leap.rise, deep: deck ? 0 : 4, climb: deck ? undefined : 28 }, widths: [[lip + leap.length - 12, half], [lip + leap.length + 4, 8]] };
}

function wayAcross({ name, from }: (typeof CUTS)[number]): Way {
  const [a, b] = [PLACES[from], endOf(from)];
  const [p, q] = [onLap(a), onLap(b)];
  // It leaves and joins the main road in line with it.
  const reach = Math.hypot(q.x - p.x, q.z - p.z) * 0.396;
  const n = 100;
  const flat = Array.from({ length: n + 1 }, (_, i): P => {
    const t = i / n;
    const u = 1 - t;
    const mix = (s: 'x' | 'z', v: 'tx' | 'tz'): number => u ** 3 * p[s] + 3 * u * u * t * (p[s] + p[v] * reach) + 3 * u * t * t * (q[s] - q[v] * reach) + t ** 3 * q[s];
    return [mix('x', 'tx'), mix('z', 'tz'), 0];
  });
  const far = farOf(flat);
  return {
    name, mark: MARK, colour: LINES.cut, from, to: next(from), half: CUT, bank: 3.5, pull: 0.8,
    points: flat.map(([x, z], i): P => [x, z, lerp(hill(a), hill(b), smoothstep(0, 1, far[i] / far[n]))]),
  };
}

/** Where the second road from the start begins. It runs behind the stalls and beside the alley, and meets the others before the clown. */
export const YARD = 'yard';
const startWay = (): Way => ({
  name: 'start road', mark: MARK, colour: LINES.side, from: YARD, to: 'clown', half: START_ROAD, bank: 3.5, start: 'right',
  points: startRoad(PLACES.clown, onLap, (d) => read([[0, 43], [180, 43], [265, 52], [350, 43], [420, 43], [552, 0], [560, 0]], d), hill),
  kickers: [{ d: 385, ...KICK }],
});

let made: Way[] | null = null;
/** All roads of the map. They are worked out when somebody first needs them, not while the game loads. */
export const carnivalWays = (): Way[] => (made ??= [...mainWays(), ...strands().map(wayBeside), ...CUTS.map(wayAcross), startWay()]);
