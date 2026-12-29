import { type Bend, LapLine, type Mid, type Table, type XZ } from './lapline';

export { STEP, type Bend, type Mid, type Table } from './lapline';

/**
 * The road round Night Carnival. Everything on that map is measured along it, from 0 to `LAP`. The lap goes against the clock as
 * seen from above: past the stalls and round the clown, up onto the hill, down past the helter-skelter, between the teacups,
 * round the foot of the big wheel and past the dodgems to the duck pond.
 */

/** Half of the size of the land. */
export const HALF: [x: number, z: number] = [460, 290];
/** The big wheel stands here, and the road goes half round it. */
export const HUB: readonly [x: number, z: number] = [-33, -8];
/** The duck pond, which is wider than it is long. It is so shallow that people drive through it, and its water stands `full` metres below its bank. The big wheel ends in it. */
export const POND = { x: -291, z: 100, r: 24, flat: 1.4, deep: 1.7, full: 0.7 };
/** How long the lap is, in metres of the race. The drawn line is as long. */
export const LAP = 2270;
/** Where the start line is. */
export const START = 56;

/** The corners of the road, and how tight it goes round each of them. */
const CORNERS: readonly Bend[] = [
  // The gate, and a double bend between the stalls. The second road from the start does the same on the other side.
  [-280, 190], [-162, 190, 26], [-140, 150, 26], [-104, 150, 26], [-82, 190, 30], [-55, 206, 40], [-15, 206],
  // A hairpin round a tent, while the short cut goes through the clown.
  [30, 206, 20], [30, 150, 15], [60, 150, 15], [60, 192, 24], [108, 192, 28], [134, 152, 28], [168, 152],
  // A hairpin up the hill, and along its top.
  [282, 152, 18], [282, 116, 18], [240, 116, 22], [240, 80, 45], [255, 45, 40], [240, 10, 40], [240, -15],
  // Down on a dam that winds.
  [270, -62, 40], [270, -162, 21], [226, -162, 20], [226, -121, 20], [183, -121, 20], [183, -187, 22], [75, -187],
  // Between the teacups.
  [22, -187, 23], [22, -140, 23], [68, -140, 23], [68, -92, 23], [1, -92, 28], [1, -40],
  // Round the big wheel, and back beside it.
  [1, 26, 34], [-67, 26, 34], [-67, -34, 20], [-107, -34, 20], [-107, 0],
  // The dodgems.
  [-107, 62, 30], [-160, 82, 32], [-203, 20, 34], [-258, 8],
  // Round the pond.
  [-318, -5, 32], [-332, 90, 80], [-330, 190, 28],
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

/** How high the lawns lie, and the top of the hill. */
export const [LOW, TOP] = [8, 22];
/** How high the road lies. */
const HILLS: Table = [[0, LOW], [608, LOW], [820, TOP], [912, TOP], [1158, 9], [1342, 9], [1452, LOW], [LAP, LOW]];
export const hill = (d: number): number => climb(HILLS, d);
