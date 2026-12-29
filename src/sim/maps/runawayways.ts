import { lerp } from '../noise';
import { farOf } from './along';
import { STEP, trail, type Bend, type Table } from './lapline';
import type { P, Way } from './map';
import { beside, climb, GORGE, type Hole, hill, LAP, onLap, type Place, PLACES, RAIL_Y, STEPS } from './runawayroute';
import { START_ROAD } from './startroad';

/** Half of the width of the main road, of the roads beside it, of the ones that leap, of the narrow ones above a drop, and of the short cut. */
export const [MAIN, SIDE, HIGH, EDGE, CUT] = [6.5, 4.5, 5.2, 4, 4.8];
/** The main road is this wide where many people start, land, or weave between the cars that lie there. */
const WIDE = 8.5;
const KICK = { rise: 1.6, ramp: 20, land: 28 };
const LINES = { side: '#2fd6e0', high: '#ffd23c', cut: '#ff7a3c' };
/** Every road has the mark `none`. An arch over a side road would have a foot in the main road. */
const MARK = 'none';

const NAMES = Object.keys(PLACES) as Place[];
const next = (from: Place): Place => NAMES[(NAMES.indexOf(from) + 1) % NAMES.length];
/** The lap ends where it begins, at the gate. */
const endOf = (from: Place): number => PLACES[next(from)] || LAP;

/** Coal that has fallen off the train lies deep on the main road here, in metres of the lap. */
export const COAL: readonly (readonly [from: number, to: number])[] = [[632, 672], [1068, 1112], [2045, 2095]];
/** The jumps on the main road, and its boost strips with how far to the right they lie. */
const KICKS = [655, 905, 2070];
const STRIPS = [[252, 0], [560, 3], [870, 3]];

/**
 * A road that leaves the main road and joins it again. It goes straight on for some metres first, and turns off with a bend, and
 * it comes back in the same way. All other distances are metres along it, and a negative one counts back from its end.
 */
interface Lane {
  name: string; from: Place; colour: string; half: number;
  /** How far it goes straight on at its start, and how tight its first bend is. The same for its end. */
  off?: [metres: number, r: number]; on?: [metres: number, r: number];
  bends: Bend[];
  /** How high it is on the way. */
  high: Table;
  deck?: [number, number]; rails?: Way['rails'];
  leap?: Hole & { rise: number; ramp: number };
  steps?: Hole[]; kicks?: number[]; strips?: number[]; pull?: number; widths?: [d: number, half: number][];
}
const LANES: Lane[] = [
  // Down to the river along the wall of the gorge, over a low bridge, and up on the other side.
  { name: 'ford', from: 'leap', colour: LINES.side, half: SIDE, off: [12, 14], on: [16, 15], bends: [[-44, 178, 20], [-44, 218, 18], [42, 218, 18], [42, 180, 15], [74, 180, 15]], high: [[22, RAIL_Y], [102, 6.5], [140, 6.5], [-28, 22.5]], deck: [88, 142], rails: false, strips: [36] },
  // Straight on where the main road turns, and over the train.
  { name: 'flyover', from: 'train', colour: LINES.high, half: HIGH, on: [16, 25], bends: [[95, -62, 25], [195, -62, 40]], high: [[34, 31], [63, 32], [99, 30], [136, 25], [180, RAIL_Y]], leap: { d: 63, length: 36, rise: 2.6, ramp: 16 }, strips: [28] },
  { name: 'mine', from: 'gulch', colour: LINES.cut, half: CUT, off: [20, 20], on: [30, 25], bends: [[205, -142, 20], [185, -114, 18], [135, -114, 18], [117, -140, 18], [85, -140, 18]], high: [[20, RAIL_Y], [75, 31], [92, 31], [103, 26.5], [170, 25]], steps: [{ d: 92, length: 11 }] },
  // Planks beside the bridge of the train.
  { name: 'trestle', from: 'bridge', colour: LINES.high, half: EDGE, bends: [[50, -12, 16], [-40, -12, 16]], high: [[18, RAIL_Y], [-64, RAIL_Y], [-30, 18]], deck: [68, -64], rails: false },
  // Along the edge of the mesa, above the river.
  { name: 'rim road', from: 'cliff', colour: LINES.high, half: EDGE, off: [40, 40], bends: [[-40, -211, 15], [-75, -211, 15], [-95, -186, 15], [-115, -211, 15], [-150, -211, 15]], high: [[78, 31.5], [-30, 54]] },
  // One huge leap off the edge of the mesa, over the train.
  { name: 'big drop', from: 'top', colour: LINES.high, half: HIGH, on: [26, 20], bends: [[-150, 130, 20]], high: [[40, 56], [96, 57], [158, 42], [234, 26], [258, RAIL_Y]], leap: { d: 96, length: 62, rise: 2.4, ramp: 18 }, strips: [60] },
];

function mainWays(): Way[] {
  const holes = [GORGE, ...STEPS];
  return NAMES.map((from, i) => {
    const [a, b] = [PLACES[from], endOf(from)];
    const n = Math.round((b - a) / STEP);
    const points = Array.from({ length: n + 1 }, (_, k): P => {
      const d = lerp(a, b, k / n);
      return [...beside(d, 0), hill(d)];
    });
    const far = farOf(points);
    const at = (d: number): number => far[Math.round(((d - a) / (b - a)) * n)];
    const here = (d: number): boolean => d > a && d < b;
    const widths: Partial<Record<Place, [number, number][]>> = {
      gate: [[130, WIDE], [170, MAIN]], leap: [[70, MAIN], [82, WIDE], [120, WIDE], [145, MAIN]], train: [[150, MAIN], [168, WIDE], [270, WIDE], [290, MAIN]],
      home: [[90, MAIN], [130, WIDE]],
    };
    return {
      name: `main ${i + 1}`, mark: MARK, from, to: next(from), half: MAIN, points, bank: 3.5, pull: 1.3, widths: widths[from],
      gaps: holes.filter((h) => here(h.d)).map((h) => ({ d: at(h.d), length: at(h.d + h.length) - at(h.d), sharp: true as const, deep: 0, ...(h === GORGE ? { ramp: 18, rise: 2.6 } : { ramp: 10, rise: 0.8, slope: 1.6 }) })),
      kickers: KICKS.filter(here).map((d) => ({ d: at(d), ...KICK })),
      strips: STRIPS.filter(([d]) => here(d)).map(([d, lane]) => ({ d: at(d), lane, top: 1.3 })),
    };
  });
}

/** The slope of a side road goes on in the main road for so many metres, so that both are equally high where they meet. */
const ROUND = 12;

function laneWay({ name, from, colour, half, off, on, bends, high, deck, rails, leap, steps = [], kicks = [], strips = [], pull, widths = [] }: Lane): Way {
  const [a, b] = [PLACES[from], endOf(from)];
  const [p, q] = [onLap(a), onLap(b)];
  const flat = trail([[p.x, p.z], ...(off ? [[p.x + p.tx * off[0], p.z + p.tz * off[0], off[1]] as const] : []), ...bends, ...(on ? [[q.x - q.tx * on[0], q.z - q.tz * on[0], on[1]] as const] : []), [q.x, q.z]]);
  const far = farOf(flat.map(([x, z]): P => [x, z, 0]));
  const long = far[far.length - 1];
  const at = (d: number): number => (d < 0 ? long + d : d);
  const holes = [...(leap ? [leap] : []), ...steps];
  const table: Table = [[-ROUND, hill(a - ROUND)], [0, hill(a)], ...high.map(([d, y]) => [at(d), y] as const), [long, hill(b)], [long + ROUND, hill(b + ROUND)]];
  const way: Way = {
    name, mark: MARK, colour, from, to: next(from), half, points: flat.map(([x, z], i): P => [x, z, climb(table, far[i], holes)]), bank: 3, pull, widths,
    kickers: kicks.map((d) => ({ d: at(d), ...KICK })), strips: strips.map((d) => ({ d: at(d), lane: 0, top: 1.36 })),
    gaps: [...(leap ? [{ ...leap, deep: 0, sharp: true as const }] : []), ...steps.map((h) => ({ ...h, ramp: 10, rise: 0.8, slope: 1.6, sharp: true as const }))],
  };
  if (deck) Object.assign(way, { deck: deck.map(at), rails });
  if (!leap) return way;
  const land = leap.d + leap.length;
  // The landing is wider than the road.
  return { ...way, widths: [...widths, [land - 12, half], [land + 4, 8], [land + 45, 8], [land + 70, half]] };
}

/** Where the second road from the start begins. It runs outside the first one, and meets it before the leap. */
export const YARD = 'yard';
function startWay(): Way {
  const [p, q] = [onLap(0), onLap(PLACES.leap)];
  const points = trail([[p.x, 227], [-150, 227, 30], [-108, 148, 28], [q.x, q.z]]);
  return { name: 'start road', mark: MARK, colour: LINES.side, from: YARD, to: 'leap', half: START_ROAD, bank: 3.5, start: 'right', points: points.map(([x, z]): P => [x, z, RAIL_Y]) };
}

let made: Way[] | null = null;
/** All roads of the map. They are worked out when somebody first needs them, not while the game loads. */
export const runawayWays = (): Way[] => (made ??= [...mainWays(), ...LANES.map(laneWay), startWay()]);
