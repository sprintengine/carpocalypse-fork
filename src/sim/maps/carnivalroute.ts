import { type Bend, LapLine, type Mid, type Table, type XZ } from './lapline';

export { STEP, type Bend, type Mid, type Table } from './lapline';

/**
 * The road round Night Carnival. Everything on that map is measured along it, from 0 to `LAP`. Most of it is the track of a roller
 * coaster. The lap goes against the clock as seen from above: past the stalls, up the lift hill, down the first drop, over two humps and
 * round below them, up and round the helter-skelter, past the dodgems on the ground, up again for the leap, and down into the duck pond.
 */

/** Half of the size of the land. */
export const HALF: [x: number, z: number] = [400, 290];
/** The big wheel stands here, inside the bend of the road past the dodgems. */
export const HUB: readonly [x: number, z: number] = [-33, -8];
/** The duck pond, which is longer than it is wide. The last drop of the coaster ends in it. It is so shallow that people drive through it, and its water stands `full` metres below its bank. The big wheel ends in it. */
export const POND = { x: -290, z: 80, r: 21, flat: 0.75, deep: 1.7, full: 0.7 };
/** How long the lap is, in metres of the race. The drawn line is as long. */
export const LAP = 2250;
/** Where the start line is. */
export const START = 52;

/** The corners of the road, and how tight it goes round each of them. */
const CORNERS: readonly Bend[] = [
  // The gate, and a double bend between the stalls. The second road from the start does the same on the other side.
  [-255, 190], [-162, 190, 26], [-140, 150, 26], [-104, 150, 26], [-82, 190, 30], [-55, 206, 40], [-15, 206],
  // Up the lift hill, down the first drop and over the humps, and round below the second one.
  [150, 206, 30], [150, -83, 38], [226, -83, 38], [226, -7, 38], [75, -7, 34],
  // One and a half times round the tower.
  [75, -123, 28], [19, -123, 28], [19, -67, 28], [75, -67, 28], [75, -123, 28], [19, -123, 28],
  // Past the foot of the big wheel and the dodgems.
  [19, 42, 32], [-45, 42, 26], [-62, 82, 26], [-110, 82, 28],
  // Up again, over the leap and down into the pond.
  [-110, -125, 40], [-290, -125, 42], [-290, 190, 30],
];

const line = new LapLine(CORNERS, LAP, true);
/** The points of the road. */
export const middles = (): Mid[] => line.middles;
/** The place at a distance along the lap. It goes round, so any number is fine. */
export const onLap = (d: number): Mid => line.at(d);
/** The place that is `off` metres to the right of the road at a distance along it. */
export const beside = (d: number, off: number): XZ => line.beside(d, off);

/** The height at a distance along a road. Its slope is even between two points of the table, and changes over 24 metres at each of them. */
export function climb(table: Table, d: number): number {
  let sum = 0;
  for (let k = -4; k <= 4; k++) {
    const at = d + k * 3;
    const i = table.findIndex((q) => q[0] > at);
    if (i <= 0) sum += table[i < 0 ? table.length - 1 : 0][1];
    else {
      const [[a, y], [b, z]] = [table[i - 1], table[i]];
      sum += y + ((z - y) * (at - a)) / (b - a);
    }
  }
  return sum / 9;
}

/** How high the lawns lie. */
export const LOW = 8;
/** How high the road lies. */
const HILLS: Table = [
  // The lift hill, its top, and the first drop.
  [0, LOW], [318, LOW], [358, 26.5], [392, 35], [460, 34.5], [477, 30.5], [508, 8.6], [559, 8.3],
  // Two humps, the second one higher because the road goes through below it, and the loop back.
  [588, 15], [614, 10], [641, 17.3], [671, 12.5], [800, 13.5], [884, 8.3],
  // Up to the top of the tower and round it, down to the dodgems.
  [955, 8.3], [1042, 26.5], [1318, 9.2], [1345, LOW],
  // Up again, the leap, and down from its landing.
  [1634, LOW], [1668, 22.5], [1696, 27.5], [1760, 28], [1822, 27.5], [1846, 22], [1884, 13.5], [1922, 12], [1956, 8.5], [2008, 8.4],
  // The last hill, and the drop through the pond.
  [2046, 24.5], [2050, 24.5], [2061, 21], [2080, 7.6], [2095, 6.7], [2135, 6.7], [2152, LOW], [LAP, LOW],
];
export const hill = (d: number): number => climb(HILLS, d);
