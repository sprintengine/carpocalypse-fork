import { GRASS } from '../pools';
import type { Roof } from '../roofs';
import type { Shore } from '../surf';
import { coastLand } from './coastland';
import { HALF, middles, onCoast } from './coastroute';
import { allPlaces, coastWays, FINISH, HEAD, HOLES, MAIN, WAVES } from './coastways';
import { along, bank, CAVES, SHAPES, wild, works } from './coastworks';
import type { MapData, Net } from './map';
import { TEXT } from '../../text';

/**
 * A race down a coast at dusk, under dark clouds: five kilometres from the cliffs to a harbour, one way, with the sea always near. The
 * coast road winds down in hairpins and round the coves. Narrow paths leave it for ledges, rocks in the sea, caves and planks, and
 * soon meet it again. Most of them are a little quicker, with a drop beside them. Waves wash over the road where it is low.
 */

/** The road is good tarmac, and a little wet. */
const GRIP = 0.9;
/** The waves on the second stretch come this many seconds before those on the first one, so that nobody meets both or neither by driving at the usual pace. */
const AHEAD = 16;
/** The road bends to and fro this far on the beaches, while the waves come in on a straight line. */
const SWAY = 10;

let net: Net | null = null;
let shore: Shore | null = null;
let solids: Float32Array[] | null = null;
let roofs: Roof[] | null = null;

export const stormcoast: MapData = {
  ...TEXT.maps.stormcoast,
  skulls: 3,
  also: ['hardcore', 'convoy', 'rally'],
  half: HALF,
  look: 'coast',
  folds: true,
  get net() {
    return (net ??= { ways: coastWays(), places: { ...allPlaces(), [HEAD]: 0 }, finish: FINISH });
  },
  get shore() {
    return (shore ??= {
      beaches: WAVES.map(({ from, to, fork, dry }, i) => {
        const [a, b] = [onCoast(from), onCoast(to)];
        const long = Math.hypot(b.x - a.x, b.z - a.z);
        // The beach is as straight as the waves. It lies in the middle of all the bends.
        const mid = middles().filter((m) => m.d >= from && m.d <= to);
        const z = mid.reduce((sum, m) => sum + m.z, 0) / mid.length;
        return { x: a.x, z, tx: (b.x - a.x) / Math.abs(b.x - a.x), tz: 0, long, from, to, half: MAIN + SWAY, shore: 18 + SWAY, ahead: i * AHEAD, fork, dry };
      }),
      holes: HOLES.map(({ way, d }, i) => {
        const { x, z } = along(way)(d);
        // No two of them blow at the same time.
        return { x, z, at: i * 1.9 };
      }),
    });
  },
  puddles: 8,
  beside: GRASS,
  main: { points: [], half: MAIN },
  branches: [],
  river: [],
  cliff: [-890, -225, -55],
  startS: 62,
  land: (x, z) => Math.max(coastLand(x, z), bank(x, z)),
  ground: () => [0, 0, 0],
  // This is only for the sound. Tyres squeal on tarmac, and do not squelch.
  surface: () => 'dirt',
  weather: 'rain',
  // The road is a little wet before the storm already. With less than this, jeeps slide off the pier.
  slick: 0.95,
  // Nothing falls down inside the tunnels.
  get roofs() {
    return (roofs ??= CAVES.flatMap(({ way, from, to }) => Array.from({ length: Math.ceil((to - from) / 4) + 1 }, (_, i) => along(way)(Math.min(from + i * 4, to))).map(({ x, z }) => ({ x, z, r: 9 }))));
  },
  lies: () => ({ wet: 1 }),
  grip: () => GRIP,
  strips: [],
  scatter: wild,
  shapes: SHAPES,
  get solids() {
    return (solids ??= works());
  },
};
