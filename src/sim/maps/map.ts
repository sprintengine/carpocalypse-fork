import type { Lies, SurfaceName } from '../surfaces';
import type { Arena, Mode } from '../arena';
import type { Cliff } from '../cliffs';
import type { Fair } from '../fair';
import type { PropKind, PropShape } from '../props';
import type { Rail } from '../railway';
import type { Roof } from '../roofs';
import type { Shore } from '../surf';
import type { Track } from '../track';

/** A place that a road goes through. X runs from left to right, and Z runs towards the viewer. The height comes last. */
export type P = [x: number, z: number, y: number];

export interface Jump {
  /** The take-off is at the point of the road that is nearest to here. */
  at: P;
  gap: number;
  ramp: number;
  rise: number;
  landRise: number;
  land: number;
  /** How long the slope is that leads out of the gap up to the landing, in m. Without it there is a wall, and whoever falls short is stuck. */
  climb?: number;
  /**
   * How far below the lip the ground in the gap begins, in m. From there it falls evenly to the landing, or to the
   * foot of the `climb`, so whoever is slow comes down on a slope and not on the bottom of a pit.
   */
  slope?: number;
}

/** Which side of the main road something is on, for whoever drives along it. */
export type Side = 'left' | 'right';

export interface Road {
  points: P[];
  /** Half of its width. */
  half: number;
}

/** A second way round. It leaves the main road and joins it again further on, and it may not cross the start of the lap. */
export interface Branch extends Road {
  name: string;
  jump?: Jump;
  /** See `Way`. Such a branch begins beside the start line and not on the main road. */
  start?: Side;
}

/** What is known about one corner of the ground when it is painted. */
export interface Spot {
  x: number;
  z: number;
  y: number;
  /** How much road there is, from 0 to 1. */
  road: number;
  /** How far away the middle of the river is. It is Infinity when there is no river. */
  river: number;
  /** The lap position of the main road near here, or -1 when that road is far away. */
  s: number;
  /** For each branch, whether it is near here. */
  branch: boolean[];
}

/** A boost strip lies on the main road at `s`, or on a branch a number of metres before its jump. */
export type Strip = { lane: number; top: number; /** Only heavy cars and bikes feel it, which are all of them outside the test yard. Light ones would fly too far. */ heavy?: true } & ({ s: number } | { branch: number; beforeJump: number });

/** What a map gets to place its scenery with. */
export interface Scatter {
  track: Track;
  /** The seeded random numbers. Use only these, so that every machine places the same things. */
  r: () => number;
  /** How far a point is from the edge of the nearest road. It is negative on the road. */
  roadDist: (x: number, z: number) => number;
  slope: (x: number, z: number) => number;
  /** True where a stone stack covers the ground. */
  covered: (x: number, z: number) => boolean;
  /** Puts one thing on the ground, sunk in by `sink` metres. It takes two random numbers, for the turn and the variant. */
  add: (kind: PropKind, x: number, z: number, scale: number, sink?: number) => void;
  /** Puts one thing exactly as given. */
  put: (kind: PropKind, x: number, z: number, yaw: number, scale?: number) => void;
}

/** What the tyres roll on, for their sound. */
export type Surface = 'dirt' | 'mud' | 'snow' | 'ice';

/** Something that a single tyre can be in: how well it holds there, compared with dry dirt, and how hard that holds it back, in m/s². */
export interface Puddle { name: string; grip: number; drag: number; /** It makes a splash. */ water?: true }

/** One kind of ground, such as ash or black rock. Plain dirt has a grip of 1 and a top speed of 1. */
export interface Ground {
  grip: number;
  /** The top speed on it, compared with plain dirt. It is 1 when it is left out. */
  top?: number;
  /** Waves across the whole road: how high they are, and how many metres lie between two of them. Use at least 8. */
  bumps?: { rise: number; every: number };
  sound?: Surface;
  /** How a tyre lets go on it, for Rally Pro in the test yard. See `Slip` in `tyre.ts`. It follows from the grip when it is left out. */
  slip?: { peak: number; keep: number };
  /** Which surface it is for a car by its parts. Without one, how well that holds follows from `grip`. */
  on?: SurfaceName;
  /** Its plain colour, and the colour of the dust that the tyres kick up. */
  colour: string;
  dust?: string;
}

/** A stretch of a way with another ground, in metres along the way. It fades in and out over `fade` metres, 20 when left out. */
export interface Patch { ground: string; from: number; to: number; fade?: number }

/** A hole in the road that has to be jumped. `d` is where the lip is. The land is at least `deep` metres down, 12 when left out. */
export interface Gap { d: number; length: number; ramp: number; rise: number; deep?: number; /** How long the slope up to the landing is, in m. There is a wall without it. */ climb?: number; /** How far below the lip the ground in it begins, in m. It falls evenly from there to the landing, so whoever is slow comes down on a slope. It is for a landing that is lower than the lip. */ slope?: number; /** The ground ends right at the lip and the landing, as on the canyon. Without it, both reach some metres into the gap. */ sharp?: true }

/** A stretch where the ground falls away, `deep` metres down, on both sides or on one of them. */
export interface Ledge { from: number; to: number; side?: 'left' | 'right'; deep?: number }

/** One stretch of road between two places where roads split or join. */
export interface Way {
  name: string;
  /** The colour of the posts beside it. Trucks like a `cut` less than others do, and `none` gets no arch. */
  mark: 'none' | 'red' | 'black' | 'park' | 'cut';
  /** Another colour for its arch and its line on the small map. Blue belongs to the boost strips. */
  colour?: string;
  from: string;
  to: string;
  /** Points that lie close together, with the height of the road at each of them. */
  points: P[];
  half: number;
  /** Ramps that throw everybody into the air. `d` is how many metres along the way the lip is. */
  kickers?: { d: number; rise: number; ramp: number; land: number }[];
  /** A hole in the road that has to be jumped. A way with more than one has them in `gaps`. */
  gap?: Gap;
  gaps?: Gap[];
  /** The stretch where the ground falls away on both sides. */
  ledge?: [from: number, to: number];
  ledges?: Ledge[];
  /** The stretch that is a bridge. A way with more than one has them in `decks`. A gap may lie on a bridge. */
  deck?: [from: number, to: number];
  decks?: [from: number, to: number][];
  /** True for a bridge along a slope. The ground beside it may come almost up to the planks. */
  snug?: boolean;
  /** False for bridges without a rail. A side means that only that one has a rail. */
  rails?: boolean | Side;
  /** Rails on parts of a bridge that has none otherwise, where a fall would be unfair. */
  guards?: { from: number; to: number; side: Side }[];
  /**
   * How far the road tilts across at some distances along it, in degrees. It is positive where its right side is lower, as in a
   * bend to the right. In between it changes evenly, so the points should lie close together. The middle stays as high as `points` say.
   */
  rolls?: [d: number, degrees: number][];
  /** False for bridges that hang, and stand on no legs. */
  legs?: boolean;
  /** What stands in the road, such as a tree: how far along, how far to the right of the middle, and its radius. Bots pass it on either side. The map places the thing itself. */
  posts?: { d: number; lane: number; r: number }[];
  /** Its half width at some distances along it, for a road that gets narrower. In between it changes evenly. */
  widths?: [d: number, half: number][];
  /** How many metres the ground needs to go from the road to the land beside it. It is 5.5 when it is left out. */
  bank?: number;
  /** It is only a worn track on the land, which stays as high as `land` says. Every other road is level from side to side, and the land gives way to it. */
  worn?: true;
  /** What it is made of, from the `grounds` of the map. It is the first of them when it is left out. */
  ground?: string;
  patches?: Patch[];
  strips?: { d: number; lane: number; top: number; heavy?: true }[];
  /**
   * This is a second road from the start, on this side of the first way. Half of the racers begin on it, beside the others, and
   * it meets their road a few hundred metres further on. No road leads to it, so nobody comes here again on a later lap.
   */
  start?: Side;
  /** How much bots like this way, compared with the others that leave from the same place. It is 1 when it is left out. */
  pull?: number;
}

/**
 * Roads that lead one way, from a start to a finish, and split and join on the way. With `loop` they go round instead, and
 * people race laps. Then every way round goes through the place at 0, and the first way starts there.
 */
export interface Net {
  loop?: boolean;
  /**
   * Whoever falls off a bridge goes on on the road below it when they come down so many metres beside that one at most. Without
   * it they are put back on the bridge, unless they hit the other road.
   */
  catches?: number;
  ways: Way[];
  /** How far along the race each place is, in metres. The first way starts at 0. */
  places: Record<string, number>;
  /** Where the finish line is, in the same metres. With `loop` it is the length of a lap. */
  finish: number;
}

/**
 * Where a tanker heist goes on a map. All of it is in metres along the main road, from where the lap or the road begins, and on a
 * lap it may go on past the start again. The tanker has to pass the checkpoints in their order before the zone opens.
 */
export interface Haul { start: number; checkpoints: number[]; zone: { s: number; /** How far the ground around it is marked. */ radius: number } }

/** How hard a race map is. Three is the hardest. */
export type Skulls = 1 | 2 | 3;

/** Everything about a map that the race itself needs. It has no browser code, because the server uses it too. */
export interface MapData {
  name: string;
  /** What may come down late in a race. Without it the map always stays dry. */
  weather?: 'rain' | 'snow';
  /** How well tyres hold in that weather, compared with before. Without it, the usual number for rain or snow counts. */
  slick?: number;
  /** How hard it is. A race on a harder map earns more points. A map for capture the flag has none. */
  skulls?: Skulls;
  /** One line about it, for the map screen. */
  line: string;
  /** Half of the size of the land, along X and Z, in whole metres. */
  half: [x: number, z: number];
  /** The roads of a one-way map. The lap, its bumps, its branches and `strips` are not used then. */
  net?: Net;
  /** Two teams play capture the flag here, and nobody races. The roads of `net` then only shape the land. */
  arena?: Arena;
  /** What else people can play on these roads, besides a plain race. Each of them needs its rules in `ROADS`. */
  also?: Mode[];
  /** This map is for one game alone. Nobody can race on it. */
  only?: Mode;
  /** Where the tanker goes, on a map for the heist. */
  haul?: Haul;
  /** A look of its own. Without one, a map with ways is a mountain in the snow, or a volcano where it has lava. */
  look?: 'jungle' | 'scrap' | 'coast' | 'carnival' | 'runaway' | 'alps' | 'forest' | 'sand' | 'killard';
  /** The kinds of ground that the ways are made of. Only a map with a `net` uses them. */
  grounds?: Record<string, Ground>;
  /** Something small that lies on the ground here, such as a puddle. Each tyre feels it alone. */
  spot?: (x: number, z: number) => Puddle | null;
  /** How many puddles lie in its sharpest bends, and what a tyre is on beside the road. Only the tyres of a car by its parts feel either. */
  puddles?: number;
  /** How much water stands on its muddy roads, where `src/render/land.ts` draws it. */
  wet?: number;
  beside?: Puddle;
  /**
   * How high the lava is at a place, or -Infinity where there is none. It is seen wherever it is higher than the ground, so
   * the land has to be lower there. Whoever touches it is put back on the road. A map with lava has no water.
   */
  lava?: (x: number, z: number) => number;
  /** Waves that wash over the road, and blowholes. Only a map with a `net` can have them. The sea gives back whoever falls into it at once. */
  shore?: Shore;
  /** The sea gives back whoever falls into it at once, also on a map without waves. */
  drowns?: true;
  /** A clown that bites, a floor that turns, bumpers and popcorn. */
  fair?: Fair;
  /** A train that crosses the roads. */
  rail?: Rail;
  /** True where legs of a road lie one below the other. Whoever drops from one to a later one, and so leaves out a good part of the road, is put back. */
  folds?: boolean;
  /** How well tyres hold beside the roads, and the top speed there, compared with plain dirt. Without it the land is plain dirt. */
  wild?: { grip: number; top: number; /** What a car by its parts finds there. */ on: SurfaceName };
  /** Roofs over the roads that are only drawn, as circles close together. Nothing falls down on the road there. */
  roofs?: Roof[];
  /** How well tyres hold, from 0 to 1. It is 1 everywhere when it is left out. */
  grip?: (x: number, z: number) => number;
  /** The surfaces here for a car by its parts, on a map without `grounds`. It takes the place of `grip` and of the mud of `ground`. */
  lies?: (x: number, z: number, track: Track) => Lies;
  /** The lap. It is a closed loop, and its first point is where lap position 0 is. */
  main: Road;
  /** Extra height along the lap, for waves and small jumps. */
  bumps?: (s: number) => number;
  branches: Branch[];
  /** The middle of the river from its source to its end, or nothing. */
  river: [x: number, z: number][];
  /** Where the start line is along the lap. */
  startS: number;
  /** The land before the river and the roads are cut through it. */
  land: (x: number, z: number, river: number) => number;
  /** How much mud, green and wet ground there is, each from 0 to 1. Mud slows vehicles down. */
  ground: (at: Spot) => [mud: number, green: number, wet: number];
  surface: (track: Track, x: number, z: number) => Surface;
  strips: Strip[];
  /** So many metres behind the finish line the road ends, and the land drops away down a huge cliff. Only for a map that goes one way. See `chasm.ts`. */
  cliff?: number;
  /** With this the land after the edge is that of the map itself, and not the usual cliff. People try to fly into a round hole in it, which is so wide around its middle. */
  hole?: { x: number; z: number; wide: number; mouth: number };
  /** Places the scenery. */
  scatter: (kit: Scatter) => void;
  /** The shapes of the kinds of scenery that only this map has. */
  shapes?: Record<string, PropShape>;
  /** Other solid things, such as the walls of a tunnel. Each is the corners of a shape without dents, and the look of the map draws it. */
  solids?: Float32Array[];
  /** Stone stacks stand against every steep wall where this says yes. A map without it has none. */
  stacks?: (c: Cliff) => boolean;
}
