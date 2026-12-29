import { lerp, smoothstep } from '../noise';
import { farOf } from './along';
import { beside, type Bend, climb, hill, LAP, onLap, STEP, type Table } from './carnivalroute';
import { trail } from './lapline';
import type { P, Side, Way } from './map';
import { START_ROAD } from './startroad';

/** Half of the width of the coaster, of the road past the dodgems, of the roads on the ground, and of the narrow ones up high. */
export const [MAIN, WIDE, SIDE, HIGH] = [6.5, 9, 5, 4.2];
export const CUT = SIDE;

/** Where roads split and join, in metres of the lap. The coaster touches the ground at each of them. */
export const PLACES = { gate: 0, clown: 277.5, dip: 547.5, valley: 935, wheel: 1372.5, spin: 1597.5, bend: 1982.5, pond: 2167.5 };
export type Place = keyof typeof PLACES;
const NAMES = Object.keys(PLACES) as Place[];
const next = (from: Place): Place => NAMES[(NAMES.indexOf(from) + 1) % NAMES.length];
/** The lap ends where it begins, at the gate. */
const endOf = (to: Place): number => PLACES[to] || LAP;

/** The bumpers in the main road, as how far along the lap and how far to the right they stand. */
export const BUMPERS: readonly (readonly [d: number, lane: number])[] = [[1440, 0], [1486, -5.5], [1486, 5.5], [1530, 0]];
export const BUMPER = 1.5;
/** Where popcorn lies deep on the main road. */
export const CORN: readonly (readonly [from: number, to: number])[] = [[200, 226], [1380, 1404], [2190, 2216]];
/** The boost strips of the main road, with how far to the right they lie. Those at the foot of a hill pull everybody up. */
const STRIPS = [[296, -2.6], [296, 2.6], [948, 2.6], [1606, -2.6], [1606, 2.6], [1986, 0]];
/** Where the main road is a bridge. */
const DECKS: Partial<Record<Place, [from: number, to: number]>> = { clown: [326, 513], dip: [566, 868], valley: [968, 1332], spin: [1642, 1950], bend: [2016, 2081] };
/** The leap over the gap in the coaster. */
export const LEAP = { d: 1822, length: 22, ramp: 14, rise: 1.2 };
/** Where the coaster has a rail, because the outside of a fast bend is no fair place for a drop. */
const GUARDS: readonly { from: number; to: number; side: Side }[] = [
  { from: 415, to: 470, side: 'right' }, { from: 668, to: 868, side: 'left' }, { from: 969, to: 1012, side: 'left' }, { from: 1040, to: 1325, side: 'right' }, { from: 1712, to: 1808, side: 'right' }, { from: 1880, to: 1949, side: 'right' },
];
/** How far the coaster tilts in its bends: at most so many degrees, in a bend of this radius in metres or a tighter one. */
const ROLL = { most: 22, r: 38 };
/** Stretches where it tilts, and how much of it. The helter-skelter is slower. */
const ROLLS: readonly (readonly [from: number, to: number, part: number])[] = [[400, 485, 0.9], [665, 868, 1], [966, 1040, 0.9], [1040, 1328, 0.75], [1715, 1808, 1], [1880, 1944, 1]];

const LINES = { side: '#2fd6e0', high: '#ffd23c', cut: '#ff4fa0' };
/** Every road has the mark `none`. An arch over a side road would have a foot in the main road. */
const MARK = 'none';

/**
 * A road that leaves the main road and joins it again. It goes straight on for some metres first, and turns off with a bend, and
 * it comes back in the same way. All other distances are metres along it, and a negative one counts back from its end.
 */
interface Lane {
  name: string; from: Place; to?: Place; colour: string; half: number;
  /** How far it goes straight on at its start, and how tight its first bend is. The same for its end. */
  off: [metres: number, r: number]; on: [metres: number, r: number];
  bends: Bend[];
  /** How high it is on the way. Without it, it is as high as the main road. */
  high?: Table;
  deck?: [number, number]; rails?: Way['rails']; guards?: Way['guards'];
  leap?: { d: number; length: number; rise: number; ramp: number };
  strips?: number[]; pull?: number; widths?: [d: number, half: number][];
}
/** On the ground a road leads past the rides below each part of the coaster. Whoever falls off lands beside it. Two narrow ones high up are quicker. */
const LANES: Lane[] = [
  // Through the mouth of the clown, outside the lift hill.
  { name: 'mouth', from: 'clown', colour: LINES.cut, half: SIDE, off: [16, 22], on: [22, 18], bends: [[30, 226, 22], [172, 226, 26], [172, 134, 20]] },
  { name: 'teacups', from: 'dip', colour: LINES.side, half: SIDE, off: [14, 14], on: [22, 15], bends: [[46, 72, 17], [46, 36, 17], [132, 36, 17]] },
  { name: 'ghost train', from: 'valley', colour: LINES.cut, half: SIDE, off: [16, 15], on: [24, 22], bends: [[96, -48, 30], [122, -92, 26], [98, -164, 26], [-22, -164, 26], [-22, -72, 26]] },
  { name: 'hoopla', from: 'spin', colour: LINES.side, half: SIDE, off: [22, 16], on: [26, 20], bends: [[-136, -4, 20], [-136, -88, 17], [-170, -88, 17], [-170, -50, 17], [-204, -50, 17], [-204, -84, 14]] },
  { name: 'ducks', from: 'bend', colour: LINES.side, half: SIDE, off: [16, 14], on: [18, 18], bends: [[-258, -26, 20], [-256, 112, 20]] },
  // Planks high above the clown, and a cannon.
  { name: 'tightrope', from: 'clown', to: 'dip', colour: LINES.high, half: HIGH, off: [16, 20], on: [14, 20], bends: [[42, 158, 26], [127, 158, 22], [127, 118, 20]], high: [[40, 8], [95, 22], [140, 22], [-32, 8.4]], deck: [44, -36], rails: false, widths: [[0, 5], [45, 5], [60, HIGH]] },
  { name: 'cannon', from: 'spin', colour: LINES.high, half: HIGH, off: [16, 14], on: [26, 20], bends: [[-232, 34, 34], [-232, -84, 20]], high: [[24, 8], [68, 19], [76, 19], [94, 15.5], [130, 12.5], [-112, 8.4]], deck: [30, -116], rails: false, widths: [[0, 5], [30, 5], [45, HIGH]], leap: { d: 76, length: 14, rise: 1.2, ramp: 12 }, guards: [{ from: 100, to: 176, side: 'left' }] },
];
/** How far along the short cut the teeth of the clown are, in metres. */
export const TEETH = 100;

/** How far the main road tilts at a distance along the lap, in degrees. */
function rollAt(d: number): number {
  const part = ROLLS.reduce((n, [from, to, much]) => Math.max(n, much * smoothstep(from, from + 25, d) * smoothstep(to, to - 25, d)), 0);
  if (!part) return 0;
  // The bend is measured over some metres, so that the tilt comes and goes slowly.
  const [a, b] = [onLap(d - 12), onLap(d + 12)];
  const right = Math.atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz) / 24;
  return ROLL.most * part * Math.max(-1, Math.min(1, right * ROLL.r));
}

function mainWays(): Way[] {
  return NAMES.map((from, i) => {
    const [a, b] = [PLACES[from], endOf(next(from))];
    const n = Math.round((b - a) / STEP);
    const points = Array.from({ length: n + 1 }, (_, k): P => {
      const d = lerp(a, b, k / n);
      return [...beside(d, 0), hill(d)];
    });
    const far = farOf(points);
    const along = (d: number): number => far[Math.round(((d - a) / (b - a)) * n)];
    const here = (d: number): boolean => d > a && d < b;
    const long = far[n];
    const inside = <T extends { from: number; to: number }>(list: readonly T[]): T[] => list.filter((q) => q.from > a && q.to < b).map((q) => ({ ...q, from: along(q.from), to: along(q.to) }));
    return {
      name: `main ${i + 1}`, mark: MARK, from, to: next(from), half: MAIN, points, bank: 3.5, pull: 1.6, rails: false,
      deck: DECKS[from] && [along(DECKS[from][0]), along(DECKS[from][1])], guards: inside(GUARDS),
      rolls: ROLLS.some((q) => here(q[0])) ? points.map((_, k): [number, number] => [far[k], rollAt(lerp(a, b, k / n))]) : undefined,
      // It is wide where people start, and where the big wheel rolls along it.
      widths: from === 'gate' ? [[0, 8], [115, 8], [155, MAIN]] : from === 'wheel' ? [[0, MAIN], [28, WIDE], [long - 25, WIDE], [long, MAIN]] : from === 'pond' ? [[0, MAIN], [long, 8]]
        : from === 'spin' ? [[0, MAIN], [along(LEAP.d + LEAP.length - 10), MAIN], [along(LEAP.d + LEAP.length + 4), MAIN + 1.5], [along(1880), MAIN + 1.5], [along(1910), MAIN], [long, MAIN]] : undefined,
      gap: here(LEAP.d) ? { ...LEAP, d: along(LEAP.d), deep: 0 } : undefined,
      strips: STRIPS.filter(([d]) => here(d)).map(([d, lane]) => ({ d: along(d), lane, top: 1.22 })),
      posts: BUMPERS.filter(([d]) => here(d)).map(([d, lane]) => ({ d: along(d), lane, r: BUMPER })),
    };
  });
}

/** The points of a road from one place on the lap to another one, which leaves and joins the main road in line with it. */
function between(a: number, b: number, { off, on, bends, high }: Pick<Lane, 'off' | 'on' | 'bends' | 'high'>): P[] {
  const [p, q] = [onLap(a), onLap(b)];
  const flat = trail([[p.x, p.z], [p.x + p.tx * off[0], p.z + p.tz * off[0], off[1]], ...bends, [q.x - q.tx * on[0], q.z - q.tz * on[0], on[1]], [q.x, q.z]]);
  const far = farOf(flat.map(([x, z]): P => [x, z, 0]));
  const long = far[far.length - 1];
  const table: Table = [[0, hill(a)], ...(high ?? []).map(([d, y]) => [d < 0 ? long + d : d, y] as const), [long, hill(b)]];
  return flat.map(([x, z], i): P => [x, z, climb(table, far[i])]);
}

function laneWay({ name, from, to = next(from), colour, half, deck, rails, guards, leap, strips = [], pull, widths = [], ...line }: Lane): Way {
  const points = between(PLACES[from], endOf(to), line);
  const long = farOf(points)[points.length - 1];
  const at = (d: number): number => (d < 0 ? long + d : d);
  const way: Way = {
    name, mark: MARK, colour, from, to, half, points, bank: 3.5, pull, widths,
    strips: strips.map((d) => ({ d: at(d), lane: 0, top: 1.36 })),
  };
  if (deck) Object.assign(way, { deck: deck.map(at), rails, guards });
  if (!leap) return way;
  const lip = at(leap.d);
  // The landing is wider than the road.
  return {
    ...way, gap: { d: lip, length: leap.length, ramp: leap.ramp, rise: leap.rise, deep: deck ? 0 : 2, climb: deck ? undefined : 20 },
    widths: [...widths, [lip + leap.length - 12, half], [lip + leap.length + 4, half + 2.5], [lip + leap.length + 30, half + 2.5], [lip + leap.length + 50, half]],
  };
}

/** Where the second road from the start begins. It bends round the stalls on the other side, and meets the first one before the clown. */
export const YARD = 'yard';
function startWay(): Way {
  const q = onLap(PLACES.clown);
  const points = trail([[-255, 222], [-162, 222, 26], [-140, 262, 26], [-104, 262, 26], [-82, 222, 30], [-55, 206, 40], [q.x, q.z]]);
  return { name: 'start road', mark: MARK, colour: LINES.side, from: YARD, to: 'clown', half: START_ROAD, bank: 3.5, start: 'right', points: points.map(([x, z]): P => [x, z, hill(0)]) };
}

let made: Way[] | null = null;
/** All roads of the map. They are worked out when somebody first needs them, not while the game loads. */
export const carnivalWays = (): Way[] => (made ??= [...mainWays(), ...LANES.map(laneWay), startWay()]);
