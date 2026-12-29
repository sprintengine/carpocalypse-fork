import { clamp, lerp } from '../noise';
import { farOf } from './along';
import { hill, longOf, onCoast, read, rounded, STEP, type Corner, type Table } from './coastroute';
import type { Gap, P, Way } from './map';
import { START_ROAD } from './startroad';

/** Half of the width of the coast road, of the paths along the edges, and of the short cuts and the dry roads. */
export const [MAIN, SIDE, CUT] = [6.5, 3.8, 4.5];
/** It is wider where people start, where roads meet above a cliff, in the hairpins, behind the big jumps, where a boulder may come down and at the finish. */
export const WIDTHS: Table = [
  [0, 9], [120, 9], [180, MAIN], [330, MAIN], [365, 8.5], [490, 8.5], [520, MAIN], [695, MAIN], [715, 8], [765, 8], [785, MAIN], [865, MAIN], [885, 8], [935, 8], [955, MAIN],
  [1585, MAIN], [1615, 7.5], [1660, 9.5], [1710, 9.5], [1740, MAIN], [2065, MAIN], [2085, 8], [2135, 8], [2155, MAIN], [2220, MAIN], [2240, 8], [2290, 8], [2310, MAIN], [2345, MAIN], [2355, 9.5], [2440, 9.5], [2455, MAIN], [2840, MAIN], [2855, 9.5], [2945, 9.5], [2960, MAIN],
  [3208, MAIN], [3238, 7.5], [3283, 9.5], [3335, 9.5], [3365, MAIN], [3465, MAIN], [3485, 9.5], [3535, 9.5], [3555, MAIN], [3985, MAIN], [4000, 9.5], [4080, 9.5], [4100, MAIN], [4920, MAIN], [4960, 9],
];
/** Where the finish line is. */
export const FINISH = 4952.5;

/** Where roads split and join, in metres along the coast road. */
export const PLACES = {
  top: 0, join: 375, ledge: 655, middle: 827.5, foot: 1000, needle: 1292.5, dip: 1402.5, cove: 1530, gull: 1755, stairs: 2030, turn: 2187.5, sea: 2342.5,
  cape: 2427.5, neck: 2725, point: 3072.5, fall: 3147.5, salt: 3392.5, causeway: 3607.5, bay: 3872.5, rocks: 4217.5, low: 4455, harbour: 4712.5, quay: 4937.5,
};
export type Place = keyof typeof PLACES;
/** The end of the road lies behind the finish, so that whoever has finished can roll on. */
export const allPlaces = (): Record<string, number> => ({ ...PLACES, end: longOf() });
/** Where the second road from the start begins, on the side of the land. */
export const HEAD = 'head';

/** The stretches on which waves come over the coast road, and the dry road beside each of them. */
export const WAVES: { from: number; to: number; fork: Place; dry: string }[] = [
  { from: 3635, to: 3797.5, fork: 'causeway', dry: 'dry road 1' },
  { from: 4480, to: 4632.5, fork: 'low', dry: 'dry road 2' },
];
/** The blowholes, which are in the middle of a side road: how far along it. */
export const HOLES: { way: string; d: number }[] = [{ way: 'blowholes', d: 92 }, { way: 'blowholes', d: 170 }, { way: 'last holes', d: 62 }, { way: 'last holes', d: 104 }];

/** The colours of the lines on the small map: the paths along the edges, the high roads, and the short cuts. */
const LINES = { side: '#2fb7a8', high: '#ffc93a', cut: '#e8553a' };
/** Every road has the mark `none`. An arch over a side road would have a foot in the coast road. */
const MARK = 'none';

/** The big jumps of the coast road, over two coves. */
const LEAPS: Gap[] = [{ d: 1625, length: 40, ramp: 20, rise: 3.5 }, { d: 3247.5, length: 40, ramp: 20, rise: 3.3 }];
/** The small jumps on it, and its boost strips with how far to the right they lie. They only stand before the big jumps, because the rest should not be a matter of speed. */
const KICKS = [550, 2395, 4853];
const STRIPS = [[1580, 0], [1597, 0], [3172, 0], [3198, 0]];

/** A road beside the coast road, which goes round its own corners. */
interface Path {
  name: string; from: Place; to: Place; via: Corner[]; colour: string; half?: number; pull?: number; bank?: number;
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
  { name: 'cave 1', from: 'dip', to: 'gull', colour: LINES.cut, pull: 0.8, half: 5, bank: 6, via: [[325, 160, 260], [425, 163, 90], [466, 194, 60]], high: [[130, 87.5], [150, 86.5], [270, 70]] },
  { name: 'gull road', from: 'gull', to: 'stairs', colour: LINES.high, via: [[526, 203, 26], [556, 227, 30], [588, 225, 30], [628, 202, 30]], widths: [[35, SIDE], [55, 5.5], [115, 5.5], [135, SIDE]] },
  ledge(3, 'stairs', 'turn', 742, 200, 243), ledge(4, 'turn', 'sea', 673, 243, 286),
  { name: 'blowholes', from: 'cape', to: 'neck', colour: LINES.cut, via: [[834, 284, 26], [844, 196, 28], [808, 150, 25]] },
  { name: 'cave 2', from: 'neck', to: 'point', colour: LINES.cut, half: CUT, via: [[784, 54, 34], [772, -30, 40], [780, -120, 40]] },
  { name: 'back lane', from: 'fall', to: 'salt', colour: LINES.side, strips: [90, 130], pull: 0.8, half: CUT, via: [[706, -234, 24], [688, -194, 22], [550, -192, 22], [532, -240, 22]] },
  { name: 'salt rocks', from: 'salt', to: 'causeway', colour: LINES.high, via: [[450, -248, 26], [434, -278, 22], [386, -278, 24], [364, -246, 26]] },
  { name: 'dry road 1', from: 'causeway', to: 'bay', colour: LINES.high, half: CUT, via: [[300, -216, 28], [240, -231, 40], [180, -207, 40]], high: [[95, 11], [228, 11], [240, 3.2]], deck: [70, 225], gap: { d: 225, length: 14, ramp: 16, rise: 1.6, deep: 8, climb: 14 }, widths: landing(239, CUT) },
  { name: 'pier', from: 'bay', to: 'rocks', colour: LINES.cut, via: [[8, -283, 40], [-50, -286, 60], [-120, -282, 34]], widths: [[0, 5.5], [60, 5.5], [80, SIDE], [122, SIDE], [130, 5], [200, 5], [220, 5.5]], high: [[85, 7], [165, 8]], deck: [40, 232], gap: { d: 112, length: 10, ramp: 12, rise: 1.8, deep: 0 } },
  { name: 'wreck', from: 'bay', to: 'rocks', colour: LINES.high, half: CUT, via: [[20, -251, 50], [-100, -243, 50]], high: [[90, 11], [165, 11], [187, 6]], deck: [62, 160], gap: { d: 160, length: 23, ramp: 16, rise: 1.6, deep: 0 }, widths: landing(183, CUT) },
  { name: 'last point', from: 'rocks', to: 'low', colour: LINES.high, via: [[-245, -299, 24], [-285, -278, 24], [-322, -292, 24]] },
  { name: 'dry road 2', from: 'low', to: 'harbour', colour: LINES.high, half: CUT, via: [[-404, -227, 28], [-455, -242, 40], [-515, -219, 40]], high: [[90, 11], [168, 11], [177, 3.2]], deck: [65, 165], gap: { d: 165, length: 11, ramp: 16, rise: 1.6, deep: 8, climb: 11 }, widths: landing(176, CUT) },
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
function wayRound({ name, from, to, via, colour, half = SIDE, pull = 1, bank = 3, high, deck, gap, strips, widths }: Path): Way {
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
    name, mark: MARK, colour, from, to, half, bank, pull, points, widths, gap,
    ...(deck && { deck, rails: false, snug: name.startsWith('dry') }), strips: strips?.map((d) => ({ d, lane: 0, top: 1.3 })),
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
