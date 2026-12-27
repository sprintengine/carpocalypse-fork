import type { Shore } from '../surf';
import { coastLand } from './coastland';
import { beside, HALF, onCoast } from './coastroute';
import { allPlaces, coastWays, FINISH, HEAD, HOLES, MAIN, WAVES } from './coastways';
import { bank, SHAPES, wild, works } from './coastworks';
import type { MapData, Net } from './map';

/**
 * A race down a coast at dusk, in a storm: seven kilometres from the cliffs to a harbour, one way, with the sea always on the
 * right. The coast road is wide, and narrower roads run beside it. Those that are high above it are dry, and end with a leap
 * down onto it. Waves wash over it where it is low, and water shoots up through the rock on some of the roads by the sea.
 */

/** The road is wet, and lies between snow and ice. On a drier one bikes win more than half of the races. */
const GRIP = 0.55;
/** The waves on the second stretch come this many seconds before those on the first one, so that nobody meets both or neither by driving at the usual pace. */
const AHEAD = 14;

let net: Net | null = null;
let shore: Shore | null = null;
let solids: Float32Array[] | null = null;

export const stormcoast: MapData = {
  name: 'Storm Coast',
  skulls: 3,
  also: ['hardcore', 'convoy'],
  line: 'Down the cliffs, and mind the waves.',
  half: HALF,
  look: 'coast',
  get net() {
    return (net ??= { ways: coastWays(), places: { ...allPlaces(), [HEAD]: 0 }, finish: FINISH });
  },
  get shore() {
    return (shore ??= {
      beaches: WAVES.map(({ from, to, fork, dry }, i) => {
        const { x, z, tx, tz } = onCoast(from);
        return { x, z, tx, tz, long: to - from, from, to, half: MAIN, shore: 18, ahead: i * AHEAD, fork, dry };
      }),
      holes: HOLES.map(({ d, off }, i) => {
        const [x, z] = beside(d, off);
        // No two of them blow at the same time.
        return { x, z, at: i * 1.9 };
      }),
    });
  },
  main: { points: [], half: MAIN },
  branches: [],
  river: [],
  startS: 62,
  land: (x, z) => Math.max(coastLand(x, z), bank(x, z)),
  ground: () => [0, 0, 0],
  surface: () => 'mud',
  grip: () => GRIP,
  strips: [],
  scatter: wild,
  shapes: SHAPES,
  get solids() {
    return (solids ??= works());
  },
};
