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
export const COAL: readonly (readonly [from: number, to: number])[] = [[1108, 1134]];
/** The jumps on the main road, and its boost strips with how far to the right they lie. */
const KICKS = [690, 940, 1998];
const STRIPS = [[70, 3], [250, -3.6], [250, 0], [250, 3.6], [645, 3], [700, -3], [1190, 0], [1450, -3], [1540, 3], [1690, 0]];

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
  /** The landing is wider than the road, for `wide` metres. */
  leap?: Hole & { rise: number; ramp: number; wide?: number };
  steps?: Hole[]; kicks?: number[]; strips?: number[]; /** How fast the strips make people, compared with normal. */ top?: number; pull?: number; widths?: [d: number, half: number][];
}
const LANES: Lane[] = [
  // Down to the river along the wall of the gorge, over a low bridge, and up on the other side.
  { name: 'ford', from: 'leap', colour: LINES.side, half: SIDE, off: [29, 27], on: [16, 15], bends: [[-32, 212, 27], [46, 212, 24], [44, 166, 13], [78, 166, 13]], high: [[58, RAIL_Y], [114, 7], [128, 7], [-28, 18]], deck: [76, 128], rails: 'right', strips: [150], widths: [[30, SIDE], [46, 5.6], [112, 5.6], [130, SIDE]] },
  // Straight on where the main road turns, and over the train.
  { name: 'flyover', from: 'train', colour: LINES.high, half: HIGH, on: [13, 33], bends: [[95, -62, 38], [128, -95, 56], [268, -95, 40]], high: [[24, 26.5], [57, 30.5], [89, 26], [135, 24.3], [190, RAIL_Y]], leap: { d: 57, length: 32, rise: 2.8, ramp: 18, wide: 125 }, strips: [24], top: 1.24 },
  { name: 'mine', from: 'gulch', colour: LINES.cut, half: CUT, off: [20, 20], on: [30, 25], bends: [[262, -150, 18], [244, -114, 20], [150, -114, 24], [126, -136, 24], [85, -136, 24]], high: [[20, RAIL_Y], [72, 31], [86, 31], [97, 26.5], [160, 25]], steps: [{ d: 86, length: 11 }] },
  // Planks beside the bridge of the train.
  { name: 'trestle', from: 'bridge', colour: LINES.high, half: EDGE, bends: [[50, -12, 25], [-40, -12, 16]], high: [[18, RAIL_Y], [-64, RAIL_Y], [-30, 18]], deck: [57, -54], rails: false },
  // Along the edge of the mesa, above the river.
  { name: 'rim road', from: 'cliff', colour: LINES.high, half: EDGE, off: [40, 40], bends: [[-40, -211, 15], [-75, -211, 15], [-95, -186, 15], [-115, -211, 15], [-150, -211, 15]], high: [[78, 32], [-30, 50]] },
  // One huge leap off the edge of the mesa, over the train.
  { name: 'big drop', from: 'top', colour: LINES.high, half: HIGH, bends: [[-150, 50, 70], [-138, 84, 60], [-138, 120, 32]], high: [[40, 52], [98, 53], [152, 36.5], [215, 25], [234, RAIL_Y]], leap: { d: 98, length: 54, rise: 2.4, ramp: 18, wide: 150 }, strips: [50], top: 1.15 },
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
      gate: [[130, WIDE], [170, MAIN]], leap: [[70, MAIN], [82, WIDE], [130, WIDE], [150, MAIN]], race: [[0, MAIN], [20, 8], [110, 8]], train: [[0, 8], [40, MAIN], [205, MAIN], [215, 9.5], [332, 9.5], [350, MAIN]],
      gulch: [[0, MAIN], [20, 7.5], [80, 7.5], [100, MAIN], [230, MAIN], [250, 8], [306, 8], [326, MAIN]], bridge: [[80, MAIN], [98, 8], [165, 8], [185, MAIN]], cliff: [[0, MAIN], [20, 7.5], [230, 7.5], [255, MAIN]], top: [[90, MAIN], [105, 7.5], [150, 7.5], [165, MAIN], [210, MAIN], [240, WIDE]], home: [[0, WIDE], [30, MAIN], [90, MAIN], [130, WIDE]],
    };
    return {
      name: `main ${i + 1}`, mark: MARK, from, to: next(from), half: MAIN, points, bank: 3.5, pull: 1.5, widths: widths[from],
      ...(from === 'bridge' ? { deck: [at(1373), at(1436)], rails: true } : {}),
      gaps: holes.filter((h) => here(h.d)).map((h) => ({ d: at(h.d), length: at(h.d + h.length) - at(h.d), sharp: true as const, deep: 0, ...(h === GORGE ? { ramp: 18, rise: 3.2 } : { ramp: 10, rise: 0.4, slope: 1.6 }) })),
      kickers: KICKS.filter(here).map((d) => ({ d: at(d), ...KICK })),
      strips: STRIPS.filter(([d]) => here(d)).map(([d, lane]) => ({ d: at(d), lane, top: 1.36 })),
    };
  });
}

/** The slope of a side road goes on in the main road for so many metres, so that both are equally high where they meet. */
const ROUND = 12;

function laneWay({ name, from, colour, half, off, on, bends, high, deck, rails, leap, steps = [], kicks = [], strips = [], top = 1.36, pull, widths = [] }: Lane): Way {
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
    kickers: kicks.map((d) => ({ d: at(d), ...KICK })), strips: strips.map((d) => ({ d: at(d), lane: 0, top })),
    gaps: [...(leap ? [{ ...leap, deep: 0, sharp: true as const }] : []), ...steps.map((h) => ({ ...h, ramp: 10, rise: 0.8, slope: 1.6, sharp: true as const }))],
  };
  if (deck) Object.assign(way, { deck: deck.map(at), rails });
  if (!leap) return way;
  const land = leap.d + leap.length;
  const { wide = 65 } = leap;
  return { ...way, widths: [...widths, [land - 12, half], [land + 4, 8], [land + wide, 8], [land + wide + 25, half]] };
}

/** Where the second road from the start begins. It runs outside the first one, and meets it before the leap. */
export const YARD = 'yard';
function startWay(): Way {
  const [p, q] = [onLap(0), onLap(PLACES.leap)];
  const points = trail([[p.x, 217], [-150, 217, 30], [-108, 138, 28], [q.x, q.z]]);
  return { name: 'start road', mark: MARK, colour: LINES.side, from: YARD, to: 'leap', half: START_ROAD, bank: 3.5, start: 'right', points: points.map(([x, z]): P => [x, z, RAIL_Y]) };
}

let made: Way[] | null = null;
/** All roads of the map. They are worked out when somebody first needs them, not while the game loads. */
export const runawayWays = (): Way[] => (made ??= [...mainWays(), ...LANES.map(laneWay), startWay()]);
