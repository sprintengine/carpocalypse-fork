import { lerp, smoothstep } from '../noise';
import { beside, hill, longOf, onCoast, read, STEP, type Table } from './coastroute';
import type { P, Way } from './map';
import { START_ROAD, startRoad } from './startroad';

/** Half of the width of the coast road, of the roads beside it, and of the short cuts and the dry roads. */
export const [MAIN, SIDE, CUT] = [9, 4.5, 5];
/** How far the roads beside it are from the coast road, from middle to middle. The high ones are a little nearer. */
const [BESIDE, HIGH] = [21, 20];
/** A road that leaves the coast road needs this far to get beside it. */
const LEAD = 92;
/** Where the finish line is. */
export const FINISH = 7215;

/** Where roads split and join, in metres along the coast road. */
export const PLACES = {
  top: 0, lamp: 330, foam: 740, neck: 1130, smugglers: 1320, cove: 1800, fall: 2200, bluff: 2610, cape: 3000, holes: 3460, salt: 3800,
  causeway: 4280, shore: 4870, wreck: 5020, pools: 5480, drowned: 5800, low: 6280, harbour: 6870, quay: 7190,
};
export type Place = keyof typeof PLACES;
const NAMES = Object.keys(PLACES) as Place[];
/** The end of the road lies behind the finish, so that whoever has finished can roll on. */
export const allPlaces = (): Record<string, number> => ({ ...PLACES, end: longOf() });
/** Where the second road from the start begins, on the side of the cliffs, and how it comes down to the coast road before the first fork. */
export const HEAD = 'head';
const startWay = (): Way => ({
  name: 'start road', mark: MARK, colour: LINES.side, from: HEAD, to: 'lamp', half: START_ROAD, bank: 3.5, start: 'left',
  points: startRoad(PLACES.lamp, onCoast, (d) => read([[0, -25], [200, -25], [322, 0], [330, 0]], d), hill),
  // It is a little longer than the coast road, and has no wide side to pass on.
  strips: [95, 170].flatMap((d) => [-2.6, 2.6].map((lane) => ({ d, lane, top: 1.3 }))),
});

/** The stretches on which waves come over the coast road, and the dry road beside each of them. */
export const WAVES: { from: number; to: number; fork: Place; dry: string }[] = [
  { from: 4470, to: 4750, fork: 'causeway', dry: 'dry road 1' },
  { from: 6470, to: 6750, fork: 'low', dry: 'dry road 2' },
];
/** The blowholes, which are in the middle of a side road. */
export const HOLES = [3585, 3675, 6985, 7075].map((d) => ({ d, off: 22 }));

/** The colours of the lines on the small map: the roads beside the coast road, those that end with a leap, and the short cuts. */
const LINES = { side: '#2fb7a8', high: '#ffc93a', cut: '#e8553a' };
/** Every road has the mark `none`. An arch over a side road would have a foot in the coast road. */
const MARK = 'none';

/** The jumps on the coast road, and its boost strips with how far to the right they lie. */
const KICKS = [215, 1225, 2320, 2700, 4940, 5640, 7060];
const STRIPS = [[150, 4], [3600, 0], [4480, -4], [4600, 4], [4720, -4], [6480, -4], [6600, 4], [6720, -4]];

/** A road beside the coast road. `off` is how far to the right of it it is, and `up` how much higher, both by the distance from where it leaves. */
interface Strand { name: string; from: Place; off: Table; up?: Table; half?: number; pull?: number; /** The stretch that is a bridge, up to a leap. */ deck?: [number, number] }
const next = (from: Place): Place | 'end' => NAMES[NAMES.indexOf(from) + 1] ?? 'end';
const length = (from: Place): number => PLACES[next(from) as Place] - PLACES[from];

/** Two roads that begin on opposite sides, and cross the coast road one after the other. */
function braid(name: string, from: Place): Strand[] {
  const long = length(from);
  const [mid, w] = [long / 2, BESIDE];
  return [
    { name: `${name} land`, from, off: [[0, 0], [LEAD, -w], [mid - 58, -w], [mid + 22, w], [long - LEAD, w], [long, 0]] },
    { name: `${name} sea`, from, off: [[0, 0], [LEAD, w], [mid - 22, w], [mid + 58, -w], [long - LEAD, -w], [long, 0]] },
  ];
}
/** A road of planks and wreckage, high above the coast road, that ends with a leap down onto it. */
function high(name: string, from: Place, side: 1 | -1, pull?: number): Strand {
  const long = length(from);
  return {
    name, from, pull, off: [[0, 0], [LEAD, side * HIGH], [long - 100, side * HIGH], [long - 8, 0], [long, 0]],
    up: [[40, 0], [106, 7], [long - 68, 7], [long - 38, 0]], deck: [70, long - 68],
  };
}
function alley(name: string, from: Place, side: 1 | -1, w = BESIDE): Strand {
  const long = length(from);
  return { name, from, off: [[0, 0], [LEAD, side * w], [long - LEAD, side * w], [long, 0]] };
}
/** A road that touches the coast road halfway, and leaves it again on the same side. */
function dip(name: string, from: Place, side: 1 | -1): Strand {
  const [long, w] = [length(from), side * BESIDE];
  const mid = long / 2;
  return { name, from, off: [[0, 0], [90, w], [mid - 62, w], [mid - 4, side], [mid + 4, side], [mid + 62, w], [long - 90, w], [long, 0]] };
}
/** The high road beside a stretch that waves wash over. */
const dry = (name: string, from: Place): Strand => ({
  name, from, half: CUT, off: [[0, 0], [92, -20], [190, -20], [270, -28], [350, -20], [430, -28], [490, -20], [582, 0], [590, 0]],
  up: [[28, 0], [110, 8], [522, 8], [552, 0]], deck: [75, 522],
});
const strands = (): Strand[] => [
  high('lamp road', 'lamp', -1, 1.6), dip('goat path 1', 'lamp', 1), ...braid('foam', 'foam'),
  high('scaffold', 'smugglers', 1), ...braid('cove', 'cove'), high('gull road', 'fall', -1), dip('goat path 2', 'fall', 1),
  alley('cape in', 'bluff', -1), high('cape out', 'bluff', 1), ...braid('cape', 'cape'),
  alley('blowholes', 'holes', 1, 22), alley('back lane', 'holes', -1), high('point', 'salt', 1), dry(WAVES[0].dry, 'causeway'),
  high('wreck', 'wreck', -1), alley('rock pools', 'pools', 1), alley('net lane', 'pools', -1), high('last point', 'drowned', 1), dry(WAVES[1].dry, 'low'),
  high('last ship', 'harbour', -1), alley('last holes', 'harbour', 1, 22),
];

/** The short cuts across a headland, through caves, and the broken pier across a bay. */
const CUTS: { name: string; from: Place; pier?: true }[] = [
  { name: 'cave 1', from: 'smugglers' }, { name: 'cave 2', from: 'salt' }, { name: 'pier', from: 'wreck', pier: true }, { name: 'cave 3', from: 'drowned' },
];

/** How far along a row of points each of them is. */
export function farOf(points: readonly P[]): number[] {
  let d = 0;
  return points.map(([x, z], i) => (d += i ? Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) : 0));
}

function mainWays(): Way[] {
  const places = Object.entries(allPlaces());
  return places.slice(1).map(([to, b], i) => {
    const [from, a] = places[i];
    const n = Math.round((b - a) / STEP);
    const here = (d: number): boolean => d > a && d < b;
    return {
      name: `main ${i + 1}`, mark: MARK, from, to, half: MAIN, bank: 5, pull: 1.3,
      points: Array.from({ length: n + 1 }, (_, k): P => {
        const p = onCoast(lerp(a, b, k / n));
        return [p.x, p.z, hill(p.d)];
      }),
      kickers: KICKS.filter(here).map((d) => ({ d: d - a, rise: 1.7, ramp: 15, land: 22 })),
      strips: STRIPS.filter(([d]) => here(d)).map(([d, lane]) => ({ d: d - a, lane, top: 1.22 })),
    };
  });
}

function wayBeside({ name, from, off, up, half = SIDE, pull = 1, deck }: Strand): Way {
  const [start, long] = [PLACES[from], length(from)];
  const n = Math.round(long / STEP);
  const points = Array.from({ length: n + 1 }, (_, k): P => {
    const d = lerp(0, long, k / n);
    return [...beside(start + d, read(off, d)), hill(start + d) + (up ? read(up, d) : 0)];
  });
  const way: Way = { name, mark: MARK, colour: deck ? LINES.high : LINES.side, from, to: next(from), half, points, bank: 3.5, pull };
  if (!deck) return way;
  // On the outside of a bend a road is longer than the coast road beside it.
  const far = farOf(points);
  const [begins, lip] = deck.map((d) => far[Math.round((d / long) * n)]);
  // People who drive on without a boost have to get over it, and a tanker comes with 27 metres a second.
  const gap = 27;
  // The landing is wider than the road, because people come down on it from the side.
  return { ...way, deck: [begins, lip], rails: false, gap: { d: lip, length: gap, ramp: 16, rise: 1.6, deep: 0 }, widths: [[lip + gap - 12, half], [lip + gap + 4, 8]] };
}

function wayAcross({ name, from, pier }: (typeof CUTS)[number]): Way {
  const to = next(from) as Place;
  const [a, b] = [PLACES[from], PLACES[to]];
  const [p, q] = [onCoast(a), onCoast(b)];
  // It leaves and joins the coast road in line with it.
  const reach = Math.hypot(q.x - p.x, q.z - p.z) * 0.55;
  const n = 100;
  const flat = Array.from({ length: n + 1 }, (_, i): P => {
    const t = i / n;
    const u = 1 - t;
    const mix = (s: 'x' | 'z', v: 'tx' | 'tz'): number => u ** 3 * p[s] + 3 * u * u * t * (p[s] + p[v] * reach) + 3 * u * t * t * (q[s] - q[v] * reach) + t ** 3 * q[s];
    return [mix('x', 'tx'), mix('z', 'tz'), 0];
  });
  const far = farOf(flat);
  const long = far[n];
  const points = flat.map(([x, z], i): P => {
    const f = far[i] / long;
    const arch = pier ? 4 * smoothstep(0.22, 0.4, f) * (1 - smoothstep(0.57, 0.72, f)) : 0;
    return [x, z, lerp(hill(a + far[i]), hill(b - long + far[i]), pier ? smoothstep(0.22, 0.48, f) : smoothstep(0.25, 0.75, f)) + arch];
  });
  const way: Way = { name, mark: MARK, colour: LINES.cut, from, to, half: CUT, bank: 3.5, pull: 0.55, points };
  return pier ? { ...way, deck: [long * 0.27, long * 0.7], rails: false, gap: { d: long * 0.5 + 4, length: 16, ramp: 16, rise: 2.2, deep: 0 } } : way;
}

let made: Way[] | null = null;
/** All roads of the map. They are worked out when somebody first needs them, not while the game loads. */
export const coastWays = (): Way[] => (made ??= [...mainWays(), ...strands().map(wayBeside), ...CUTS.map(wayAcross), startWay()]);
