import type { Fair } from '../fair';
import { smoothstep } from '../noise';
import type { Roof } from '../roofs';
import { circles, farOf } from './along';
import { carnivalLand } from './carnivalland';
import { beside, HALF, hill, HUB, LAP, onLap, POND, START } from './carnivalroute';
import { BUMPER, BUMPERS, carnivalWays, CORN, CUT, MAIN, PLACES, TEETH, YARD } from './carnivalways';
import { carnivalScatter, cheeks, SHAPES, stand } from './carnivaltents';
import { alongWay, BARREL, carnivalWalls, TUNNEL } from './carnivalwalls';
import type { MapData, Net } from './map';
import { TEXT } from '../../text';

/**
 * Three laps of a fair at night. The road winds between the stalls, up onto a hill and round the big wheel, and at six places
 * other roads leave it: through the mouth of a clown, along the side of the hill, over a roller coaster, down a helter-skelter,
 * over planks from tent to tent, out of a cannon. They soon meet it again. In the last lap the wheel comes off and rolls down the road.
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
  weather: 'rain',
  also: ['hardcore'],
  half: HALF,
  look: 'carnival',
  get net() {
    return (net ??= { loop: true, ways: carnivalWays(), places: { ...PLACES, [YARD]: 0 }, finish: LAP, catches: 24 });
  },
  get fair() {
    return (fair ??= rides());
  },
  get roofs() {
    return (roofs ??= covers());
  },
  main: { points: [], half: MAIN },
  branches: [],
  river: [],
  startS: START,
  land: carnivalLand,
  // Grass grows beside the roads, and the bank of the pond is wet.
  ground: ({ x, z, road }) => [0, 1 - road, 1 - smoothstep(POND.r, POND.r + 5, Math.hypot(x - POND.x, (z - POND.z) * POND.flat))],
  surface: () => 'dirt',
  grip: () => GRIP,
  strips: [],
  scatter: carnivalScatter,
  shapes: SHAPES,
  get solids() {
    const { mouth } = carnival.fair!;
    return (solids ??= [...cheeks({ ...mouth, y: hill(mouth.s) }), ...stand(carnivalLand(...HUB)), ...carnivalWalls(FLOOR.d)]);
  },
};
