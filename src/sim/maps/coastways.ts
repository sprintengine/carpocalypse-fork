import { clamp, lerp } from '../noise';
import { farOf } from './along';
import { hill, longOf, onCoast, read, rounded, STEP, type Corner, type Table } from './coastroute';
import type { Gap, P, Way } from './map';
import { START_ROAD } from './startroad';

/** Half of the width of the coast road, of the paths along the edges, and of the short cuts and the dry roads. */
export const [MAIN, SIDE, CUT] = [6.5, 3.8, 4.5];
/** It is wider where people start, where roads meet above a cliff, in the hairpins, behind the big jumps and at the finish. */
const WIDTHS: Table = [
  [0, 9], [120, 9], [180, MAIN], [330, MAIN], [365, 8.5], [490, 8.5], [520, MAIN], [695, MAIN], [715, 8], [765, 8], [785, MAIN], [865, MAIN], [885, 8], [935, 8], [955, MAIN],
  [1645, MAIN], [1675, 7.5], [1720, 9.5], [1770, 9.5], [1800, MAIN], [2125, MAIN], [2145, 8], [2195, 8], [2215, MAIN], [2280, MAIN], [2300, 8], [2350, 8], [2370, MAIN],
  [3268, MAIN], [3298, 7.5], [3343, 9.5], [3395, 9.5], [3425, MAIN], [4980, MAIN], [5020, 9],
];
/** Where the finish line is. */
export const FINISH = 5012.5;

/** Where roads split and join, in metres along the coast road. */
export const PLACES = {
  top: 0, join: 375, ledge: 655, middle: 827.5, foot: 1000, needle: 1322.5, cove: 1590, gull: 1815, stairs: 2090, turn: 2247.5, sea: 2402.5,
  cape: 2487.5, neck: 2785, point: 3132.5, fall: 3207.5, salt: 3452.5, causeway: 3667.5, bay: 3932.5, rocks: 4277.5, low: 4515, harbour: 4772.5, quay: 4997.5,
};
export type Place = keyof typeof PLACES;
/** The end of the road lies behind the finish, so that whoever has finished can roll on. */
export const allPlaces = (): Record<string, number> => ({ ...PLACES, end: longOf() });
/** Where the second road from the start begins, on the side of the land. */
export const HEAD = 'head';

/** The stretches on which waves come over the coast road, and the dry road beside each of them. */
export const WAVES: { from: number; to: number; fork: Place; dry: string }[] = [
  { from: 3680, to: 3910, fork: 'causeway', dry: 'dry road 1' },
  { from: 4532.5, to: 4752.5, fork: 'low', dry: 'dry road 2' },
];
/** The blowholes, which are in the middle of a side road: how far along it. */
export const HOLES: { way: string; d: number }[] = [{ way: 'blowholes', d: 92 }, { way: 'blowholes', d: 170 }, { way: 'last holes', d: 62 }, { way: 'last holes', d: 104 }];

/** The colours of the lines on the small map: the paths along the edges, the high roads, and the short cuts. */
const LINES = { side: '#2fb7a8', high: '#ffc93a', cut: '#e8553a' };
/** Every road has the mark `none`. An arch over a side road would have a foot in the coast road. */
const MARK = 'none';

/** The big jumps of the coast road, over two coves. */
const LEAPS: Gap[] = [{ d: 1685, length: 44, ramp: 20, rise: 3 }, { d: 3307.5, length: 44, ramp: 20, rise: 3 }];
/** The small jumps on it, and its boost strips with how far to the right they lie. */
const KICKS = [550, 2455, 4913];
const STRIPS = [[130, 3], [1615, 0], [1640, 0], [3232, 0], [3258, 0], [3715, 2.5], [3840, -2.5], [4613, 2.5], [4713, -2.5]];

/** A road beside the coast road, which goes round its own corners. */
interface Path {
  name: string; from: Place; to: Place; via: Corner[]; colour: string; half?: number; pull?: number;
  /** How high it is by the distance along it, where it is not simply as high as the coast road. */
  high?: Table;
  /** The stretch that is a bridge. */
  deck?: [number, number];
  gap?: Gap;
  strips?: number[];
  widths?: [d: number, half: number][];
}
/** A road is wider where people come down on it, because they come from the side as well. */
const landing = (d: number, half: number): [number, number][] => [[d - 12, half], [d - 2, 7.5], [d + 25, 7.5], [d + 45, half]];
/** The narrow hairpin before the end of a leg of the stairs, and a drop beside it. */
const ledge = (n: number, from: Place, to: Place, x: number, z1: number, z2: number): Path => ({ name: `ledge ${n}`, from, to, colour: LINES.side, via: [[x, z1, 21], [x, z2, 21]], half: 3.6, pull: 0.8 });
const PATHS: Path[] = [
  ledge(1, 'ledge', 'middle', -114, 98, 142), ledge(2, 'middle', 'foot', -186, 142, 186),
  { name: 'needles 1', from: 'foot', to: 'needle', colour: LINES.high, via: [[-65, 188, 26], [-42, 219, 24], [0, 199, 24], [40, 221, 24], [62, 189, 26]], high: [[100, 95], [190, 95], [230, 92]] },
  { name: 'needles 2', from: 'needle', to: 'cove', colour: LINES.high, via: [[130, 194, 26], [155, 224, 24], [195, 202, 24], [235, 226, 24]], high: [[50, 94], [140, 94], [170, 89]] },
  { name: 'cave 1', from: 'cove', to: 'gull', colour: LINES.cut, strips: [40, 110, 190], pull: 0.7, half: CUT, via: [[318, 191, 26], [342, 142, 34], [400, 122, 45], [456, 142, 34], [476, 190, 20]] },
  { name: 'gull road', from: 'gull', to: 'stairs', colour: LINES.high, via: [[526, 203, 26], [554, 233, 24], [590, 230, 26], [628, 202, 30]] },
  ledge(3, 'stairs', 'turn', 742, 200, 243), ledge(4, 'turn', 'sea', 673, 243, 286),
  { name: 'blowholes', from: 'cape', to: 'neck', colour: LINES.cut, via: [[834, 284, 26], [844, 196, 28], [808, 150, 25]] },
  { name: 'cave 2', from: 'neck', to: 'point', colour: LINES.cut, half: CUT, via: [[784, 54, 34], [772, -30, 40], [780, -120, 40]] },
  { name: 'back lane', from: 'fall', to: 'salt', colour: LINES.side, strips: [90, 130], pull: 0.8, half: CUT, via: [[706, -234, 24], [688, -194, 22], [550, -192, 22], [532, -240, 22]] },
  { name: 'salt rocks', from: 'salt', to: 'causeway', colour: LINES.high, via: [[450, -248, 26], [434, -278, 22], [386, -278, 24], [364, -246, 26]] },
  { name: 'dry road 1', from: 'causeway', to: 'bay', colour: LINES.high, half: CUT, via: [[298, -214, 20], [240, -234, 30], [180, -204, 30]], high: [[95, 11], [228, 11], [248, 3.2]], deck: [70, 225], gap: { d: 225, length: 27, ramp: 16, rise: 1.6, deep: 8, climb: 27 }, widths: landing(252, CUT) },
  { name: 'pier', from: 'bay', to: 'rocks', colour: LINES.cut, via: [[28, -281, 24], [-50, -285, 60], [-134, -278, 24]], high: [[70, 8], [160, 9]], deck: [40, 232], gap: { d: 124, length: 14, ramp: 14, rise: 2, deep: 0 }, strips: [84] },
  { name: 'wreck', from: 'bay', to: 'rocks', colour: LINES.high, half: CUT, via: [[20, -251, 50], [-100, -243, 50]], high: [[90, 11], [165, 11], [190, 6]], deck: [62, 160], gap: { d: 160, length: 27, ramp: 16, rise: 1.6, deep: 0 }, widths: landing(187, CUT) },
  { name: 'last point', from: 'rocks', to: 'low', colour: LINES.high, via: [[-245, -299, 24], [-285, -278, 24], [-322, -292, 24]] },
  { name: 'dry road 2', from: 'low', to: 'harbour', colour: LINES.high, half: CUT, via: [[-406, -224, 20], [-455, -245, 30], [-515, -217, 30]], high: [[90, 11], [168, 11], [188, 3.2]], deck: [65, 165], gap: { d: 165, length: 27, ramp: 16, rise: 1.6, deep: 8, climb: 27 }, widths: landing(192, CUT) },
  { name: 'last holes', from: 'harbour', to: 'quay', colour: LINES.side, half: 5.5, via: [[-656, -288, 26], [-710, -295, 40], [-745, -270, 30]] },
];

function mainWays(): Way[] {
  const places = Object.entries(allPlaces());
  return places.slice(1).map(([to, b], i) => {
    const [from, a] = places[i];
    const n = Math.round((b - a) / STEP);
    const here = (d: number): boolean => d > a && d < b;
    const leap = LEAPS.find((g) => here(g.d));
    return {
      name: `main ${i + 1}`, mark: MARK, from, to, half: MAIN, bank: 3.5,
      points: Array.from({ length: n + 1 }, (_, k): P => {
        const p = onCoast(lerp(a, b, k / n));
        return [p.x, p.z, hill(p.d)];
      }),
      kickers: KICKS.filter(here).map((d) => ({ d: d - a, rise: 1.7, ramp: 15, land: 22 })),
      strips: STRIPS.filter(([d]) => here(d)).map(([d, lane]) => ({ d: d - a, lane, top: 1.22 })),
      ...(leap && { gap: { ...leap, d: leap.d - a } }),
      widths: Array.from({ length: n / 2 + 1 }, (_, k): [number, number] => [k * STEP * 2, read(WIDTHS, a + k * STEP * 2)]),
    };
  });
}

/** How far before and after a place a road goes straight on with the coast road. */
const LEAD = 14;
/** It keeps the height of the coast road for so many metres, because the two still lie on top of each other there. */
const CLEAR = 24;
/** The same for a path that has nowhere to go but down. */
const FREE = 18;
function wayRound({ name, from, to, via, colour, half = SIDE, pull = 1, high, deck, gap, strips, widths }: Path): Way {
  const [a, b] = [PLACES[from], PLACES[to]];
  const [p, q] = [onCoast(a), onCoast(b)];
  const flat = rounded([[p.x, p.z, 0], [p.x + p.tx * LEAD, p.z + p.tz * LEAD, 22], ...via, [q.x - q.tx * LEAD, q.z - q.tz * LEAD, 22], [q.x, q.z, 0]]);
  const far = farOf(flat.map(([x, z]) => [x, z, 0]));
  const long = far[far.length - 1];
  const ease = (t: number): number => clamp(t, 0, 1) ** 3 * (clamp(t, 0, 1) * (clamp(t, 0, 1) * 6 - 15) + 10);
  const points = flat.map(([x, z], i): P => {
    const d = far[i];
    // It is as high as the coast road at both ends, until it is clear of it.
    const [begin, end] = [hill(a + d), hill(b - long + d)];
    if (!high) {
      const t = clamp((d - FREE) / (long - 2 * FREE), 0, 1);
      return [x, z, lerp(begin, end, lerp(t, ease(t), 0.5))];
    }
    const [mid, up, down] = [read(high, d), high[0][0], high[high.length - 1][0]];
    return [x, z, d < up ? lerp(begin, mid, ease((d - CLEAR) / (up - CLEAR))) : lerp(mid, end, ease((d - down) / (long - CLEAR - down)))];
  });
  return {
    name, mark: MARK, colour, from, to, half, bank: 3, pull, points, widths, gap,
    ...(deck && { deck, rails: false }), strips: strips?.map((d) => ({ d, lane: 0, top: 1.3 })),
  };
}

const startWay = (): Way => {
  const p = onCoast(0);
  const q = onCoast(PLACES.join);
  const points = rounded([[p.x, p.z - 27, 0], [-484, 33, 50], [-433, 148, 40], [q.x - q.tx * LEAD, q.z - q.tz * LEAD, 40], [q.x, q.z, 0]]);
  return {
    name: 'start road', mark: MARK, colour: LINES.side, from: HEAD, to: 'join', half: START_ROAD, bank: 3.5, start: 'left',
    points: points.map(([x, z], i): P => [x, z, hill((i / (points.length - 1)) * PLACES.join)]),
  };
};

let made: Way[] | null = null;
/** All roads of the map. They are worked out when somebody first needs them, not while the game loads. */
export const coastWays = (): Way[] => (made ??= [...mainWays(), ...PATHS.map(wayRound), startWay()]);
