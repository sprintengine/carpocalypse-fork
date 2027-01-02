import type RAPIER from '@dimforge/rapier3d-compat';
import type { Cranes } from './cranes';

/** Whether what lies deep down in an arena is water. To the rules it is the same as lava. */
export const isWet = (arena: Arena | undefined): boolean => arena?.look === 'ice' || arena?.look === 'harbour';

/** What stands or lies at a place of an arena, for bots that look for a way. `flood` is a path that lava covers now and then. */
export type Kind = 'open' | 'lava' | 'wall' | 'bridge' | 'cave' | 'flood' | 'gap' | 'ramp' | 'ice';

/** Where a team lives. `yaw` is the way that its entrance looks, as the heading of a vehicle that drives out. */
export interface Base { x: number; z: number; yaw: number; radius: number }

/** A solid block with flat sides, such as a wall of a fort or the roof of a cave. Sizes are half sizes, in metres. */
export interface Block { x: number; y: number; z: number; yaw: number; size: [x: number, y: number, z: number]; /** `cliff` is not drawn, because the land already looks too steep there. */
  look: 'metal' | 'ramp' | 'roof' | 'cliff' | 'stone' | 'wreck' | 'box' | 'shed'; tilt?: number }

/** A hole in the ground that throws whoever is on it into the air whenever it blows. */
export interface Vent { x: number; z: number; radius: number; /** How fast it throws a vehicle up, in m/s. */ up: number; /** When in its round it blows, in seconds. */ at: number }

/** A ramp on open ground, from its foot. `yaw` turns from +X towards -Z, as the roads of a map do. */
export interface Ramp { x: number; z: number; yaw: number; long: number; half: number }

/** The colours of the two teams. `TEXT.teams` names them. */
export const TEAMS = [{ colour: '#2478ff' }, { colour: '#b13cff' }] as const;

/** What people can play. A map with an arena names its games in `plays`, and every other map is for racing and for what it names in `also`. `test` is only for the test yard, and `rally` only for whoever plays alone. A game comes into this list together with its rules, and not before. */
export type Mode = 'race' | 'flags' | 'hill' | 'infected' | 'last' | 'hardcore' | 'convoy' | 'heist' | 'rally' | 'test';

/** An open field on which people play against each other. Where two teams do, everything is the same after half a turn around the middle, so neither side is better. */
export interface Arena {
  /** What people play here. The first one is the usual one. */
  plays: Exclude<Mode, 'race'>[];
  /** The two sides differ, so nothing is copied to the other side. No teams can play here. */
  lone?: true;
  /** A volcano when it is left out. */
  look?: 'ice' | 'sand' | 'gulch' | 'harbour' | 'yard';
  bases: [Base, Base];
  kind: (x: number, z: number) => Kind;
  /** The ways across, for bots that pick one, each as the place in its middle. A jump has the place in front of its ramp on the side of the first team. */
  crossings: { name: string; x: number; z: number; jump?: { x: number; z: number; /** How fast bots have to be at the lip, in metres per second. It is 22.5 when it is left out. */ pace?: number }; /** Where bots drive to when they lie in the hole under a jump, which is anywhere lower than `below`. */ out?: { x: number; z: number; below: number }; /** 1 when it runs downhill towards +X, and -1 the other way. */ downhill?: 1 | -1; /** How long this way seems to bots, against how long it is. Without it they would all take the shortest one. */ seems?: number }[];
  /** Which of the `crossings` an open place belongs to, or -1. Only a map without lava between its two halves needs it. */
  gate?: (x: number, z: number) => number;
  blocks: Block[];
  vents: Vent[];
  ramps: Ramp[];
  /** The paths that lava covers now and then, from one end to the other, with half their width. */
  floods: [ax: number, az: number, bx: number, bz: number, half: number][];
  /** Places where the ice breaks. `late` is how many seconds after the round of `TIDE` they open. */
  holes?: { x: number; z: number; radius: number; late: number }[];
  /** Cranes that move containers, and so close some ways and open others. */
  cranes?: Cranes;
  /** How high the lava stands on a `flood` path while it is covered. */
  flood: number;
}

/** The round of the lava on the `flood` paths, in seconds of the race: it glows for `warn`, and then lies there for `lasts`. */
export const TIDE = { every: 26, warn: 3.5, lasts: 7 };
/** The round of the vents: they hiss for `warn` before they blow for `lasts`. */
export const VENT = { every: 9, warn: 1.4, lasts: 0.5 };

/**
 * Where the lava of the `flood` paths is in its round: 0 while the path is free, 1 while it glows, and 2 while it is covered.
 * `late` is how many seconds after the others a place has its turn.
 */
export function tideAt(time: number, late = 0): 0 | 1 | 2 {
  const t = (((time - late) % TIDE.every) + TIDE.every) % TIDE.every;
  return t > TIDE.every - TIDE.lasts ? 2 : t > TIDE.every - TIDE.lasts - TIDE.warn ? 1 : 0;
}

/** The same for one vent: 1 while it hisses, and 2 while it blows. */
export function ventAt(v: Vent, time: number): 0 | 1 | 2 {
  const t = (((time - v.at) % VENT.every) + VENT.every) % VENT.every;
  return t < VENT.lasts ? 2 : t > VENT.every - VENT.warn ? 1 : 0;
}

export function addBlockColliders(R: typeof RAPIER, world: RAPIER.World, blocks: Block[], groups: number): void {
  for (const b of blocks) {
    // First it is tilted around its own long side, and then it is turned.
    const [y, t] = [b.yaw / 2, (b.tilt ?? 0) / 2];
    const rot = { x: Math.cos(y) * Math.sin(t), y: Math.sin(y) * Math.cos(t), z: -Math.sin(y) * Math.sin(t), w: Math.cos(y) * Math.cos(t) };
    world.createCollider(R.ColliderDesc.cuboid(...b.size).setTranslation(b.x, b.y, b.z).setRotation(rot).setFriction(0.4).setCollisionGroups(groups));
  }
}

/** How much later than the others a place has its turn. */
const lateAt = (a: Arena, x: number, z: number): number => a.holes?.find((h) => Math.hypot(h.x - x, h.z - z) < h.radius + 2)?.late ?? 0;
/** How high the lava stands on a path that floods, or the water where the ice has broken. It is -Infinity where and when there is none. The time comes first, because `kind` takes far longer to say, and every vehicle asks in every step. */
export const floodAt = (a: Arena, x: number, z: number, time: number): number => (tideAt(time, lateAt(a, x, z)) === 2 && a.kind(x, z) === 'flood' ? a.flood : -Infinity);
