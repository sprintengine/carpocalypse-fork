import { GRASS } from '../pools';
import type { Fair } from '../fair';
import { smoothstep } from '../noise';
import type { Roof } from '../roofs';
import { circles, farOf } from './along';
import { carnivalLand } from './carnivalland';
import { beside, HALF, HUB, LAP, LOW, onLap, POND, START } from './carnivalroute';
import { BUMPER, BUMPERS, carnivalWays, CORN, CUT, MAIN, PLACES, TEETH, YARD } from './carnivalways';
import { carnivalScatter, cheeks, SHAPES, stand } from './carnivaltents';
import { alongWay, BARREL, carnivalWalls, TUNNEL } from './carnivalwalls';
import type { MapData, Net } from './map';
import { TEXT } from '../../text';

/**
 * Three laps of a fair at night. Most of the main road is a roller coaster: a lift hill and a first drop, humps, tilted bends, a
 * spiral round the helter-skelter, a leap, and a last hill that ends in the duck pond. At five places other roads leave it: slower
 * ones on the ground, through the mouth of a clown, past the teacups and through a ghost train, and two narrow ones up high, from
 * tent to tent and out of a cannon. In the last lap the wheel comes off and rolls down the road.
 */

/** The tar holds as well as dry dirt, because the roads wind so much. */
const GRIP = 1;
/** The merry-go-round is here on the main road, and this big. */
export const FLOOR = { d: 1572, r: 13 };

let net: Net | null = null;
let fair: Fair | null = null;
let roofs: Roof[] | null = null;
let solids: Float32Array[] | null = null;

/** The head of the clown goes from his lips to here, in metres along the road and seen from his teeth. */
const HEAD = [-4.4, 26];

/** Circles along everything that has a roof, and the merry-go-round. */
function covers(): Roof[] {
  const long = [{ ...TUNNEL, r: TUNNEL.out }, BARREL, { road: 'mouth', from: TEETH + HEAD[0], to: TEETH + HEAD[1], r: 7 }];
  const floor = onLap(FLOOR.d);
  return [{ x: floor.x, z: floor.z, r: FLOOR.r }, ...long.flatMap(({ road, from, to, r }) => circles(alongWay(road), from, to, r))];
}

function rides(): Fair {
  const { points, from, to } = carnivalWays().find((w) => w.name === 'mouth')!;
  const far = farOf(points);
  const i = far.findIndex((d) => d >= TEETH);
  const [[x, z], [ax, az], [bx, bz]] = [points[i], points[i - 1], points[i + 1]];
  const l = Math.hypot(bx - ax, bz - az);
  const places: Record<string, number> = PLACES;
  const floor = onLap(FLOOR.d);
  return {
    mouth: { road: 'mouth', x, z, tx: (bx - ax) / l, tz: (bz - az) / l, half: CUT, s: places[from] + (places[to] - places[from]) * (far[i] / far[far.length - 1]) },
    floor: { x: floor.x, z: floor.z, r: FLOOR.r },
    bumpers: BUMPERS.map(([d, lane]) => {
      const [bumperX, bumperZ] = beside(d, lane);
      return { x: bumperX, z: bumperZ, r: BUMPER };
    }),
    pond: POND,
    corn: CORN,
  };
}

export const carnival: MapData = {
  ...TEXT.maps.carnival,
  skulls: 2,
  also: ['hardcore', 'rally'],
  half: HALF,
  look: 'carnival',
  // The coaster goes over itself and over other roads.
  folds: true,
  get net() {
    return (net ??= { loop: true, ways: carnivalWays(), places: { ...PLACES, [YARD]: 0 }, finish: LAP, catches: 38 });
  },
  get fair() {
    return (fair ??= rides());
  },
  get roofs() {
    return (roofs ??= covers());
  },
  puddles: 8,
  beside: GRASS,
  main: { points: [], half: MAIN },
  branches: [],
  river: [],
  cliff: [-185, 280, 12],
  startS: START,
  land: carnivalLand,
  // Grass grows beside the roads, and the bank of the pond is wet.
  ground: ({ x, z, road }) => [0, 1 - road, 1 - smoothstep(POND.r, POND.r + 5, Math.hypot(x - POND.x, (z - POND.z) * POND.flat))],
  // Dirt everywhere.
  lies: () => ({}),
  surface: () => 'dirt',
  grip: () => GRIP,
  strips: [],
  scatter: carnivalScatter,
  shapes: SHAPES,
  get solids() {
    const { mouth } = carnival.fair!;
    return (solids ??= [...cheeks({ ...mouth, y: LOW }), ...stand(carnivalLand(...HUB)), ...carnivalWalls(FLOOR.d)]);
  },
};
