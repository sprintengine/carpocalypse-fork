import { lerp, smoothstep } from '../noise';
import { read, STEP, type Table } from './lapline';
import type { P, Way } from './map';
import { beside, byRails, crossings, hill, LAP, onLap } from './runawayroute';
import { START_ROAD, startRoad } from './startroad';

/** Half of the width of the main road, of the roads beside it, of the ones that leap, of the bridges, and of the short cuts. */
export const [MAIN, SIDE, HIGH, BRIDGE, CUT] = [9, 4.5, 5.2, 6.2, 4.8];
/** How far the bridges over the train lie above the rails, and the dips below them. */
export const [OVER, UNDER] = [7.5, 7.5];
const KICK = { rise: 1.8, ramp: 24, land: 34 };
const LINES = { side: '#2fd6e0', high: '#ffd23c', cut: '#ff7a3c' };
/** Every road has the mark `none`. An arch over a side road would have a foot in the main road. */
const MARK = 'none';

/** Where roads split and join. The two crossings lie in the middle of `east` and `west`. */
export type Place = 'gate' | 'slot' | 'race' | 'east' | 'rim' | 'mine' | 'west' | 'home';
let known: Record<Place, number> | null = null;
export function places(): Record<Place, number> {
  if (known) return known;
  const { east, west } = crossings();
  return (known = { gate: 0, slot: 150, race: 430, east: east.d - 170, rim: east.d + 190, mine: 1235, west: west.d - 170, home: west.d + 165 });
}
const NAMES: readonly Place[] = ['gate', 'slot', 'race', 'east', 'rim', 'mine', 'west', 'home'];
const next = (from: Place): Place => NAMES[(NAMES.indexOf(from) + 1) % NAMES.length];
/** The lap ends where it begins, at the gate. */
const endOf = (from: Place): number => places()[next(from)] || LAP;
const length = (from: Place): number => endOf(from) - places()[from];

/** Coal that has fallen off the train lies deep on the main road here, in metres of the lap. */
export const COAL: readonly (readonly [from: number, to: number])[] = [[312, 366], [1056, 1112], [1530, 1590]];
/** The jumps on the main road. */
const KICKS = [280, 500, 1010, 1140, 1340, 1450];

/** How far along a row of points each of them is. */
export function farOf(points: readonly P[]): number[] {
  let d = 0;
  return points.map(([x, z], i) => (d += i ? Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) : 0));
}

/** A road beside the main road. Distances are measured along the main road, from where it leaves. `off` is how far to the right it is, and `up` how much higher. */
interface Strand {
  name: string; from: Place; colour: string; off: Table; up?: Table; half?: number;
  /** The stretch that is a bridge. */
  deck?: [number, number];
  leap?: { d: number; length: number; rise: number };
  kicks?: number[]; strips?: number[];
}
function alley(name: string, from: Place, side: 1 | -1, more: Partial<Strand> = {}, wide = 21): Strand {
  const long = length(from);
  return { name, from, colour: LINES.side, off: [[0, 0], [88, side * wide], [long - 88, side * wide], [long, 0]], ...more };
}
/** How far along a road beside the main one the rails are. */
function railsAt(from: Place, off: Table): number {
  const start = places()[from];
  const side = (d: number): number => byRails(...beside(start + d, read(off, d)))[1];
  for (let d = 20; ; d += 0.5) if (side(d) * side(d + 0.5) <= 0) return d;
}
const besideRails = (from: Place, side: 1 | -1): Table => [[0, 0], [84, side * 21], [length(from) - 84, side * 21], [length(from), 0]];
/** A bridge of planks with a hole in it, right above the rails. People leap over the train. */
function over(name: string, from: Place, side: 1 | -1): Strand {
  const off = besideRails(from, side);
  const [c, long] = [railsAt(from, off), length(from)];
  return {
    name, from, colour: LINES.high, off, half: BRIDGE, up: [[22, 0], [c - 50, OVER], [c + 62, OVER], [long - 14, 0]],
    deck: [c - 66, c + 78], leap: { d: c - 12, length: 24, rise: 2 }, strips: [c - 60],
  };
}
/** A road that dives below the rails. */
function under(name: string, from: Place, side: 1 | -1): Strand {
  const off = besideRails(from, side);
  const [c, long] = [railsAt(from, off), length(from)];
  return { name, from, colour: LINES.side, off, up: [[20, 0], [c - 14, -UNDER], [c + 14, -UNDER], [long - 20, 0]], strips: [c - 6] };
}
function strands(): Strand[] {
  const rim = length('rim');
  return [
    alley('wash', 'slot', -1, { colour: LINES.high, half: HIGH, strips: [60, 112, 215], leap: { d: 150, length: 28, rise: 2.2 } }, 17),
    over('flyover', 'east', -1), under('underpass', 'east', 1),
    {
      name: 'rim road', from: 'rim', colour: LINES.high, half: 6.8, off: [[0, 0], [118, 21], [rim - 88, 21], [rim, 0]],
      up: [[55, 0], [135, 6], [rim - 120, 6], [rim - 30, 0]], strips: [134], leap: { d: 166, length: 34, rise: 2.4 },
    },
    alley('arroyo', 'rim', -1, { kicks: [130, 230], strips: [180] }),
    over('trestle', 'west', -1), under('culvert', 'west', 1),
  ];
}
/** The short cuts across a bend. `bow` is how far they swing out. */
const CUTS: { name: string; from: Place; bow: number; half: number }[] = [
  { name: 'slot canyon', from: 'slot', bow: 0.33, half: 5 }, { name: 'mine', from: 'mine', bow: 0.79, half: CUT },
];

function mainWays(): Way[] {
  const { east, west } = crossings();
  /** The boost strips, with how far to the right they lie. */
  const strips = [[50, -4], [470, 4], [east.d - 60, 0], [1180, 4], [west.d - 60, 0]];
  return NAMES.map((from, i) => {
    const [a, b] = [places()[from], endOf(from)];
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
      strips: strips.filter(([d]) => here(d)).map(([d, lane]) => ({ d: along(d), lane, top: 1.22 })),
    };
  });
}

function wayBeside({ name, from, colour, off, up, half = SIDE, deck, leap, kicks = [], strips = [] }: Strand): Way {
  const [start, long] = [places()[from], length(from)];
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
  return { ...way, gap: { d: lip, length: leap.length, ramp: 16, rise: leap.rise, deep: deck ? 0 : 7, climb: deck ? undefined : 24 }, widths: [[lip + leap.length - 12, half], [lip + leap.length + 4, 9]] };
}

function wayAcross({ name, from, bow, half }: (typeof CUTS)[number]): Way {
  const [a, b] = [places()[from], endOf(from)];
  const [p, q] = [onLap(a), onLap(b)];
  // It leaves and joins the main road in line with it.
  const reach = Math.hypot(q.x - p.x, q.z - p.z) * bow;
  const n = 100;
  const flat = Array.from({ length: n + 1 }, (_, i): P => {
    const t = i / n;
    const u = 1 - t;
    const mix = (s: 'x' | 'z', v: 'tx' | 'tz'): number => u ** 3 * p[s] + 3 * u * u * t * (p[s] + p[v] * reach) + 3 * u * t * t * (q[s] - q[v] * reach) + t ** 3 * q[s];
    return [mix('x', 'tx'), mix('z', 'tz'), 0];
  });
  const far = farOf(flat);
  return {
    name, mark: MARK, colour: LINES.cut, from, to: next(from), half, bank: 3.5, pull: 0.8,
    points: flat.map(([x, z], i): P => [x, z, lerp(hill(a), hill(b), smoothstep(0, 1, far[i] / far[n]))]),
  };
}

/** Where the second road from the start begins. It runs outside the others, and meets them where people begin to race the train. */
export const YARD = 'yard';
const startWay = (): Way => ({
  name: 'start road', mark: MARK, colour: LINES.side, from: YARD, to: 'race', half: START_ROAD, bank: 3.5, start: 'right',
  points: startRoad(places().race, onLap, (d) => read([[0, 40], [300, 40], [422, 0], [430, 0]], d), hill),
});

let made: Way[] | null = null;
/** All roads of the map. They are worked out when somebody first needs them, not while the game loads. */
export const runawayWays = (): Way[] => (made ??= [...mainWays(), ...strands().map(wayBeside), ...CUTS.map(wayAcross), startWay()]);
