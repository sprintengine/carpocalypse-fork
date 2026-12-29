import { lerp } from '../noise';
import { farOf } from './along';
import { beside, type Bend, climb, hill, LAP, onLap, STEP, type Table } from './carnivalroute';
import { trail } from './lapline';
import type { P, Way } from './map';
import { START_ROAD } from './startroad';

/** Half of the width of the main road, of the road past the dodgems, of the roads beside the main one, of the narrow ones above a drop, and of the short cuts. */
export const [MAIN, WIDE, SIDE, HIGH, CUT] = [6.5, 9, 4.5, 4.2, 5];

/** Where roads split and join, in metres of the lap. */
export const PLACES = { gate: 0, clown: 305, foot: 567.5, top: 867.5, valley: 1277.5, wheel: 1537.5, spin: 1757.5, pond: 1992.5 };
export type Place = keyof typeof PLACES;
const NAMES = Object.keys(PLACES) as Place[];
const next = (from: Place): Place => NAMES[(NAMES.indexOf(from) + 1) % NAMES.length];
/** The lap ends where it begins, at the gate. */
const endOf = (to: Place): number => PLACES[to] || LAP;

/** The bumpers in the main road, as how far along the lap and how far to the right they stand. */
export const BUMPERS: readonly (readonly [d: number, lane: number])[] = [[1806, 0], [1860, -5.5], [1860, 5.5], [1914, 0]];
export const BUMPER = 1.5;
/** Where popcorn lies deep on the main road. */
export const CORN: readonly (readonly [from: number, to: number])[] = [[436, 470], [942, 972], [1550, 1578]];
/** The jumps on the main road, and its boost strips with how far to the right they lie. */
const KICKS = [1212, 2138];
const STRIPS = [[592, 2.5], [2080, 2.5]];
const KICK = { rise: 1.6, ramp: 20, land: 28 };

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
  deck?: [number, number]; rails?: Way['rails'];
  leap?: { d: number; length: number; rise: number; ramp: number };
  kicks?: number[]; strips?: number[]; pull?: number; widths?: [d: number, half: number][];
}
const LANES: Lane[] = [
  // Straight through the mouth of the clown.
  { name: 'mouth', from: 'clown', colour: LINES.cut, half: CUT, off: [20, 30], on: [25, 15], bends: [[40, 224, 30], [118, 224, 18], [118, 195, 16], [147, 190, 16]] },
  // Along the side of the hill, with a wall on the right and a drop on the left.
  { name: 'ledge', from: 'foot', colour: LINES.high, half: HIGH, off: [44, 30], on: [35, 30], bends: [[212, 108, 22], [182, 97, 23], [185, 62, 26], [214, 44, 30]], high: [[42, 8], [188, 22]], widths: [[0, 5], [70, 4.8], [95, HIGH]] },
  { name: 'coaster', from: 'top', to: 'valley', colour: LINES.high, half: HIGH, off: [32, 26], on: [35, 24], bends: [[192, -47, 28], [164, -28, 26], [131, -38, 28], [108, -78, 34]], high: [[38, 22], [90, 16], [125, 18], [175, 12.5], [-122, 14], [-88, 9]], deck: [52, -112], rails: false, widths: [[0, 5.5], [60, 5], [85, HIGH]], leap: { d: -112, length: 19, rise: 1.7, ramp: 14 } },
  // Once round the tower and through below itself. The rail is on the outside, because bots press against one on the inside until it breaks them.
  { name: 'helter', from: 'top', to: 'valley', colour: LINES.side, half: 5, off: [25, 24], on: [30, 25], bends: [[149.2, -130.8, 26], [112.4, -94, 26], [149.2, -57.2, 26], [186, -94, 26], [147, -133]], high: [[52, 22], [95, 20.5], [255, 12], [-70, 9]], deck: [64, -80], rails: 'right', strips: [285] },
  { name: 'ghost train', from: 'valley', colour: LINES.cut, half: CUT, off: [75, 25], on: [30, 18], bends: [[-46, -187, 28], [-46, -72, 26]], high: [[75, 9], [-40, 8]] },
  // Planks from tent to tent, all the way to behind the big wheel.
  { name: 'tightrope', from: 'valley', to: 'spin', colour: LINES.high, half: HIGH, off: [70, 25], on: [55, 25], bends: [[-22, -219, 24], [-54, -196, 22], [-88, -224, 20], [-124, -196, 20], [-96, -160, 20], [-126, -122, 20], [-102, -84, 22]], high: [[95, 9], [150, 15], [-130, 15], [-72, 8]], deck: [104, -76], rails: false },
  { name: 'hoopla', from: 'spin', colour: LINES.side, half: SIDE, off: [32, 16], on: [40, 25], bends: [[-148, 33, 16], [-168, -6, 16]] },
  { name: 'cannon', from: 'pond', colour: LINES.cut, half: CUT, off: [24, 22], on: [28, 22], bends: [], strips: [66], leap: { d: 100, length: 32, rise: 2.6, ramp: 18 } },
];
/** How far along the short cut the teeth of the clown are, in metres. */
export const TEETH = 74;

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
    return {
      name: `main ${i + 1}`, mark: MARK, from, to: next(from), half: MAIN, points, bank: 3.5, pull: 1.3,
      // It is wide where people start, and where the big wheel rolls along it.
      widths: from === 'gate' ? [[0, 8], [140, 8], [180, MAIN]] : from === 'spin' ? [[0, MAIN], [28, WIDE], [long - 20, WIDE], [long, MAIN]] : from === 'pond' ? [[long - 60, MAIN], [long, 8]] : undefined,
      kickers: KICKS.filter(here).map((d) => ({ d: along(d), ...KICK })),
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

function laneWay({ name, from, to = next(from), colour, half, deck, rails, leap, kicks = [], strips = [], pull, widths = [], ...line }: Lane): Way {
  const points = between(PLACES[from], endOf(to), line);
  const long = farOf(points)[points.length - 1];
  const at = (d: number): number => (d < 0 ? long + d : d);
  const way: Way = {
    name, mark: MARK, colour, from, to, half, points, bank: 3.5, pull, widths,
    kickers: kicks.map((d) => ({ d: at(d), ...KICK })), strips: strips.map((d) => ({ d: at(d), lane: 0, top: 1.36 })),
  };
  if (deck) Object.assign(way, { deck: deck.map(at), rails });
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
  const points = trail([[-280, 222], [-162, 222, 26], [-140, 262, 26], [-104, 262, 26], [-82, 222, 30], [-55, 206, 40], [q.x, q.z]]);
  return { name: 'start road', mark: MARK, colour: LINES.side, from: YARD, to: 'clown', half: START_ROAD, bank: 3.5, start: 'right', points: points.map(([x, z]): P => [x, z, hill(0)]) };
}

let made: Way[] | null = null;
/** All roads of the map. They are worked out when somebody first needs them, not while the game loads. */
export const carnivalWays = (): Way[] => (made ??= [...mainWays(), ...LANES.map(laneWay), startWay()]);
