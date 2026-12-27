import { LapLine, read, type Mid, type Table, type XZ } from './lapline';

export { read, STEP, type Mid, type Table } from './lapline';

/**
 * The road round Night Carnival. Everything on that map is measured along it, from 0 to `LAP`: a side road is only a list of
 * how far beside it and how far above it is. The lap goes against the clock as seen from above, and curls in towards the big
 * wheel from both sides.
 */

/** Half of the size of the land. */
export const HALF: [x: number, z: number] = [460, 290];
/** The big wheel stands here, in the middle of the lap. */
export const HUB: readonly [x: number, z: number] = [20, 30];
/** The duck pond, which is wider than it is long. It is so shallow that people drive through it, and its water stands `full` metres below its bank. The big wheel ends in it. */
export const POND = { x: -250, z: 152, r: 24, flat: 1.4, deep: 1.7, full: 0.7 };
/** How long the lap is, in metres of the race. The drawn line is 2337 metres long. */
export const LAP = 2400;
/** Where the start line is. */
export const START = 110;

const CORNERS: readonly XZ[] = [
  // The straight with the stalls, and round the clown.
  [-301, 196], [-162, 202], [-19, 196], [124, 202], [244, 191], [325, 138], [340, 50], [287, -21],
  // The merry-go-round, and the straight beside the roller coaster.
  [196, -36], [143, -94], [160, -164], [100, -212], [-10, -206], [-119, -212], [-229, -202], [-315, -153],
  // Past the ghost train to the dodgems, and round the pond.
  [-334, -69], [-272, -13], [-177, -13], [-113, 34], [-143, 99], [-239, 92], [-334, 80], [-380, 138],
];

const line = new LapLine(CORNERS, LAP);
/** The points of the road. */
export const middles = (): Mid[] => line.middles;
/** The place at a distance along the lap. It goes round, so any number is fine. */
export const onLap = (d: number): Mid => line.at(d);
/** The place that is `off` metres to the right of the road at a distance along it. */
export const beside = (d: number, off: number): XZ => line.beside(d, off);

/** How high the road lies. It hardly climbs, because heavy vehicles lose too much on a hill. */
const HILLS: Table = [[0, 8], [560, 8], [860, 10], [1160, 11.5], [1560, 13], [1850, 11], [2110, 9], [LAP, 8]];
export const hill = (d: number): number => read(HILLS, d);
