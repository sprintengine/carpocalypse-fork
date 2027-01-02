import RAPIER from '@dimforge/rapier3d-compat';
import { fitOf, lastsOf, REDLINE, SOLID, type Fit, type Spare } from './addons';
import { lerp, rng } from './noise';
import { addBlockColliders, floodAt, type Mode } from './arena';
import { Bombs, TOLD, type Bomb } from './bombs';
import { Bounty } from './bounty';
import { Weather } from './weather';
import { Bots } from './bots';
import { Calamity } from './calamity';
import { built, CAST, characterOf, type Bite, type Character } from './cast';
import { BOOST, buildBoosts, DOUBLE, isDouble, onBoost, type Boost } from './boosts';
import { addCliffColliders, buildCliffs } from './cliffs';
import { addDeckColliders } from './course';
import { ALL, Damage, wrecked } from './damage';
import { Rides } from './fair';
import { Feuds, type Fury } from './feuds';
import type { Contest } from './contest';
import { Ambush } from './ambush';
import { Dock } from './cranes';
import { Crew, CREW_PAINT, crewed } from './crew';
import { CHARGED, Moves, type Move } from './moves';
import { Drill } from './drill';
import { Outs, racing } from './out';
import { Pickups, type Pickup } from './pickups';
import { Pits } from './pit';
import { POOL, Practice } from './practice';
import { Ease, GLIDE, seen } from './glide';
import { Flags } from './flags';
import { CHOPPERS, riddenBy, type Gear, type Outfit } from './gear';
import { Herd } from './herd';
import { Hill } from './hill';
import { heistOf } from './heist';
import { Ghost, type Haunt } from './ghost';
import { HEALTHY, Infected, OUTBREAK } from './infected';
import { Keepers } from './keepers';
import { addLandmarkColliders, addPropColliders, buildProps, shapeOf, toughOf, woodOf, type Prop } from './props';
import { Raiders } from './raiders';
import { RALLY_KIND } from './rallycars';
import { landing } from './rejoin';
import { Ragdoll } from './ragdoll';
import { RALLY_RIDDEN, specNow, REAL_GAMES, weakened, weightOf } from './real';
import { RIDE } from './ride';
import { SLIDES } from './slide';
import { ROADS } from './roads';
import type { Rules } from './rules';
import { HEFT, SADDLE } from './weight';
import { BURST, Style, type Award, type Way } from './style';
import { FIGHT, PAINT, startOf, teamed, teamOf, type Teams } from './teams';
import { LAND, toLocal } from './chasm';
import { addChasm, Plunge, type Plunging } from './plunge';
import { Railway } from './railway';
import { Surf } from './surf';
import { Track, WATER_Y, type Route, type Sample } from './track';
import { add, len, mul, norm, qmul, rotate, sub, v3, yawQ, type Q4, type V3 } from './vec';
import { FLAT, G_WORLD, GRAVITY, PACE, Vehicle, type Controls, type VehicleKind } from './vehicle';

export const DT = 1 / 60;
/** So many seconds after the line somebody who has not driven off the cliff is not going to. */
const ROLLS = 11;
export const RACERS = 20;
export const LAPS = 3;
/** How long somebody sits in the lava before they are back on the road. */
export const BURN = 2.4;
/** For so long the loading screen says what the game is and how to win it. It is a part of the clock, so that it ends for everybody at once. */
export const INTRO = 3 * PACE;
/** Then everybody sees the start, and it counts down. */
export const READY = 3.5 * PACE;
/**
 * How long somebody who left the road stands still once they are back on it, in seconds of the race. Without this, flying
 * off a bend at full speed costs less than slowing down for it. Bikes come off more often, so they wait half as long.
 */
export const waitOf = (kind: VehicleKind): number => (kind === 'bike' ? 1 : 2) * PACE;

export type RaceEvent =
  | { type: 'impact'; id: number; at: V3; force: number; landing: boolean }
  | { type: 'splash'; id: number; at: V3; force: number }
  | { type: 'lava'; id: number; at: V3; force: number }
  | { type: 'thrown'; id: number }
  /** A wheel has come off. */
  | { type: 'wheel'; id: number; wheel: number }
  | { type: 'reset'; id: number }
  | { type: 'boost'; id: number }
  /** Somebody has dropped a bomb, and one has gone off. */
  | { type: 'drop' | 'blast'; id: number; at: V3 }
  /** Somebody used the special move of their vehicle. */
  | { type: 'move'; id: number; move: Move; at: V3 }
  /** Somebody has used their special move so well that it does more. */
  | { type: 'skill'; id: number; move: Move; at: V3 }
  /** The move of `by` got somebody. */
  | { type: 'struck'; id: number; by: number; move: Move; at: V3 }
  /** Somebody has picked something up from the road. */
  | { type: 'pickup'; id: number; what: Pickup; at: V3 }
  /** Somebody has called down a disaster, which begins near `at`, and a piece of it has hit somebody. */
  | { type: 'strike'; id: number; at: V3 }
  | { type: 'crushed'; id: number; by: number; at: V3 }
  /** The fire has popped somebody's tyres, or water has put it out. */
  | { type: 'pop' | 'doused'; id: number; at: V3 }
  /** The engine of somebody has cut out, because they kept their foot on the boost after it was empty. */
  | { type: 'stall'; id: number; at: V3 }
  /** A puddle of oil has caught fire. `id` is whose fire that was. */
  | { type: 'lit'; id: number; at: V3 }
  /** Somebody drove boldly, and got some boost for it. */
  | { type: 'style'; id: number; way: Way }
  /** A bot has lost its temper, and is after somebody. */
  | { type: 'rage'; id: number; at: number }
  /** Somebody has a new add-on from the pit lane. */
  | { type: 'pit'; id: number; on: Spare }
  /** Somebody has a price on their head now, or `id` has wrecked the one who had it and gets the money. */
  | { type: 'wanted'; id: number; dollars: number }
  | { type: 'bounty'; id: number; whom: number; dollars: number }
  /** A vent has thrown somebody into the air. */
  | { type: 'vent'; id: number; at: V3 }
  /** A crane is about to set a container down at this place, or lifts one, or has set it down. */
  | { type: 'crane'; what: 'warns' | 'lifts' | 'lands'; at: V3 }
  /** A container has come down on somebody. */
  | { type: 'boxed'; id: number; at: V3 }
  /** A wave on the road has reached somebody. */
  | { type: 'wave'; id: number; at: V3 }
  /** The clown has bitten somebody, a bumper has thrown them off, or they have driven into popcorn. */
  | { type: 'bite' | 'corn'; id: number; at: V3 }
  /** The train has wrecked somebody, or with `crash` a car that has jumped the rails. Somebody has touched its side, driven into coal, or flown over it while it moved. */
  | { type: 'train'; id: number; at: V3; crash: boolean }
  | { type: 'brush' | 'coal' | 'hop'; id: number; at: V3 }
  | { type: 'bump'; id: number; at: V3; /** Its number on the map. */ bumper: number }
  /** On an arena: a vehicle broke or fell into the lava, and somebody has been put somewhere to start again. */
  | { type: 'broke' | 'back'; id: number; at: V3 }
  /** Somebody is out for good. */
  | { type: 'out'; id: number; at: V3 }
  /** In hardcore: an accident cost somebody a spare wheel, and so many are left. */
  | { type: 'spare'; id: number; left: number; at: V3 }
  /** Something happened to the flag of `team`. `id` is who did it, or -1 when the flag went home by itself. */
  | { type: 'flag'; what: 'taken' | 'dropped' | 'home' | 'scored'; team: 0 | 1; id: number; at: V3 }
  /** The hill moves to its next place, or belongs to `team` now. Nobody in particular did it, so `id` is -1. */
  | { type: 'hill'; what: 'moves' | 'taken'; team: 0 | 1 | null; id: -1; at: V3 }
  /** In infected: somebody has caught it, from `by` or by themselves when that is -1. */
  | { type: 'caught'; id: number; by: number; at: V3 }
  /** In infected: a round begins with `id` infected, or it is over. Then `id` is the last one who caught it, or -1 when somebody is still healthy. */
  | { type: 'round'; what: 'begins' | 'ends'; id: number; at: V3 }
  /** In a heist: a tanker has passed the next checkpoint, has reached the zone, or has blown up. `id` is its driver. Or `id` has caught a rocket for it. */
  | { type: 'tanker'; what: 'passed' | 'home' | 'blown' | 'saved'; id: number; at: V3 }
  /** In a heist: somebody begins to push the tanker of their team. */
  | { type: 'push'; id: number; at: V3 }
  | { type: 'fence'; prop: number; vel: V3 }
  /** They have brought down a tree. */
  | { type: 'felled'; id: number; prop: number; vel: V3 };

/**
 * Whoever has been put back on the road stands there or is still slow, and nobody should crash into them for that. Others go
 * through them until they go `pace` m/s or `most` seconds are over after their wait, and there are `room` metres around them.
 */
const GHOST = { pace: 14, most: 4, room: 1 };

/** Where a vehicle is and what its driver is doing. This is what travels between computers. */
export interface Moving {
  pos: V3;
  rot: Q4;
  vel: V3;
  ang: V3;
  controls: Controls;
  /** The driver is out of the vehicle, or off the bike. */
  thrown: boolean;
  /** The wheels that are off, with one bit for each. */
  lost: number;
  /** How far the engine and the front axle are from whole. It is always 0 without full damage. */
  harm: { engine: number; bent: number };
  /** The fire has popped their tyres. */
  flat: boolean;
  /** Whose fire burns on their tyres, or null. */
  burntBy: number | null;
  /** They have only just dropped a bomb. */
  bomb: boolean;
  /** They have just been put back on the road, and others go through them. */
  ghost: boolean;
  /** They still have their bomb, and one more. */
  armed: boolean;
  spare: boolean;
  /** How often they have used their special move, from 0 to 15 and round again, on whom the last time, and how many refills they had heard of by then. */
  move: { uses: number; whom: number[]; seen: number };
  /** How many refills they have picked up, from 0 to 15 and round again. The server decides that. */
  fills: number;
  /** They have a disaster that they can call down, and they are asking for it now. */
  holds: boolean;
  calls: boolean;
  /** Their boost is golden. */
  gold: boolean;
  /** How many accidents they have had, from 0 to 7 and round again. Only hardcore counts them. */
  falls: number;
}

/** What has happened in a race so far that the regular messages do not tell. Whoever comes into it later needs this. */
export interface Underway {
  /** The fences that lie on the ground. */
  broken: number[];
  bombs: Omit<Bomb, 'id'>[];
}

export interface Racer {
  id: number;
  /** A person's controls are set from outside. A bot drives itself. */
  bot: boolean;
  /** Another computer drives this one. It is simulated here too, and `follow` keeps it in the right place. */
  remote: boolean;
  /** The distance and the turn that are still left to make up. */
  behind: { pos: V3; turn: V3 } | null;
  /** How far the picture of this vehicle still is from the vehicle itself, after a correction that was too big to drive. */
  ease: Ease | null;
  colour: number;
  vehicle: Vehicle;
  controls: Controls;
  /** Position on the lap, 0 to track length. */
  s: number;
  /** Total distance raced from the start line. It is negative on the grid. */
  progress: number;
  route: Route;
  offTrack: number;
  ragdoll: Ragdoll | null;
  finishedAt: number | null;
  /** When they were put out for good, or null while they are not. It is not the end of the race for anybody else, so it is never a `finishedAt`. */
  outAt: number | null;
  /** They are out, and nothing is left of them on the road any more. */
  gone: boolean;
  place: number;
  wet: boolean;
  /** How long ago they touched lava, in seconds. It is 0 for everybody else. */
  burn: number;
  /** How they fall down the cliff at the end of the road, once they have driven off it. */
  plunge: Plunging | null;
  /** Time spent stuck, upside down or far from the road. */
  trouble: number;
  /** How long they still have to stand on the road after a reset. */
  wait: number;
  /** For how long they have been able to drive again since a reset, while others still go through them. */
  back: number;
  /** They still have a bomb for this round, and `spare` that it is not the last one. */
  armed: boolean;
  spare: boolean;
  /** Who drives while no person does. Whoever stands in for a person is nobody in particular. */
  mind: Character | null;
  /** Whom a bot is after, whatever it costs. */
  fury: Fury | null;
  /** How close to the limit a bot drives. */
  skill: number;
  lane: number;
  branchPick: number[];
  /** The recent top speed, which fades. It is the speed that a rider flies off at. */
  best: number;
  /** The furthest distance raced since the last reset, and when that was. */
  far: number;
  farAt: number;
  /** How much boost they have earned, from 0 to 1. */
  fuel: number;
  /** How much of it their slides have earned, since somebody last set this back. */
  drifted: number;
  /** How much of a full boost is still golden, from 0 to 1. For whoever is driven by another computer it only says whether any is. */
  gold: number;
  /** When their own boost was last on. */
  litAt: number;
  /** How long ago they dropped their last bomb. */
  dropped: number;
  /** How ready their special move is, from 0 to 1, how long ago they last used it, and on whom. */
  charge: number;
  used: number;
  whom: number[];
  /** How often they have used it, from 0 to 15 and round again. */
  uses: number;
  /** How many refills they have picked up, and how many of those they had heard of when they last used it. Both go from 0 to 15 and round again. While they differ, there is one that they have not used. */
  fills: number;
  seen: number;
  /** Their last move was from before their newest refill, and only arrived after it. */
  late: boolean;
  /** They have picked up a disaster and not called it down yet. For so many more seconds they ask for it. */
  holds: boolean;
  calls: number;
  /** How many accidents they have had, from 0 to 7 and round again. Only hardcore counts them. */
  falls: number;
}

let ready: Promise<void> | null = null;
/** In a browser the engine is a download of its own, and a weak connection may drop it, so it gets a few more tries. */
const load = (tries: number): Promise<void> => RAPIER.init().catch((e: unknown) => {
  if (!tries) throw e;
  return new Promise((r) => setTimeout(r, 1000)).then(() => load(tries - 1));
});
export const initPhysics = (): Promise<void> => (ready ??= load(4));

/** The number of the square of the land that a place is in. A square is 8 metres wide. */
const squareOf = (x: number, z: number): number => Math.floor(x / 8) * 10_000 + Math.floor(z / 8);

/** How far from the middle people start where there are two roads, in metres. */
const PAIR = 2.6;

/** On a map whose roads lie in legs one below the other, nobody may leave out more than this many metres of them at once. The inside of a hairpin is shorter than that. Smaller steps than `step` do not count, because a narrow hairpin has fewer metres than the lap has beside it. `calm` is after how many seconds without such a jump it is forgotten. */
const SKIP = { most: 60, step: 9, calm: 2 };
/** Where a road below catches those who fall, they may come this many metres further on only on the ground. Up on a bridge, or below one with no road, it is no more than `high`. They are below it from `under` metres on. */
const CAUGHT = { high: 25, under: 3.5 };
/** How many metres before a leap somebody is put back, so that they are fast enough for it. */
const RUN_UP = 60;
/** The same for the realistic ones, which are slower to get away. */
const REAL_RUN_UP = 90;
/** And where strips that push twice as hard lie before every leap. From further back they would start in the bend before it. */
const PUSHED_RUN_UP = 75;
/** A bot is stuck after so many falls, each at most so many seconds and metres from the one before. It goes on so many metres further. */
const STUCK = { times: 3, within: 20, near: 70, on: 60 };

/** Nothing helps a real car to slide, and it earns boost for it. */
const DRIFTS = { ...SLIDES.today, pays: SLIDES.dirt.pays };

/** How much weaker the cars of the bots are on each level. */
export const HANDICAP: Record<Bite, number> = { easy: 0, medium: 0, hard: 0.75, carnage: 0 };
/** In infected a slower car costs more than all else that a bot does better on hard, so they have only so much of it there. */
export const CHASED = 0.4;

/** One whole race. It has no browser code, so the same class can run on a server. */
export class Race {
  readonly world: RAPIER.World;
  /** Full damage: crashes also hurt engines and axles. Each computer works that out for the vehicle that it drives, and tells the others. */
  harm = false;
  /** Trees come down when somebody hits them hard enough. */
  fells = true;
  readonly racers: Racer[] = [];
  readonly props: Prop[];
  readonly boosts: Boost[];
  /** The cliff at the end of the road, on a map that goes one way. */
  readonly cliff: Plunge | null = null;
  /** Fences and trees that no longer stand. */
  readonly broken = new Set<number>();
  /** The trunks of trees, by their place in `props`, and the tree of each collider. */
  private readonly trunks: Map<number, RAPIER.Collider>;
  private readonly treeOf = new Map<number, number>();
  time = -INTRO - READY;
  events: RaceEvent[] = [];
  /** False when a server decides the places and the finish. */
  judge = true;
  private readonly rand: () => number;
  /** The fences that can be hit from each square of the land. Snow Park has 1500 of them, so nobody looks at them all. */
  private readonly fences = new Map<number, number[]>();
  private readonly bots: Bots;
  /** Drives somebody with what the bots have learned, and says whether it did. */
  taught: ((r: Racer) => boolean) | null = null;
  /** The handicap of somebody, from 0 to 1, in a race on the realistic cars. Only bots ever have one. */
  weak = (r: Racer): number => (this.real && r.bot ? HANDICAP[this.bite] * (this.infected ? CHASED : 1) : 0);
  private order: Racer[] = [];
  private readonly style: Style;
  readonly damage = new Damage(this);
  readonly bombs: Bombs;
  readonly feuds: Feuds;
  /** Who has a price on their head. It is null in games between teams. */
  readonly bounty: Bounty | null;
  /** What comes down late in this race, or null when it stays as it is. */
  readonly weather: Weather | null;
  /** The pit lane, in a race on a map that has room for one. */
  readonly pits: Pits | null;
  readonly moves: Moves;
  /** The one big thing that happens near the end, on a map that has one. */
  readonly calamity: Calamity | null;
  /** The waves and the blowholes of a road along the sea. */
  readonly surf: Surf | null;
  /** The rides of a fair that stand in the road. */
  readonly fair: Rides | null;
  /** Where somebody was when they began to leave out a part of the road, and when they last did, and how much in all. */
  private readonly left = new Map<number, { s: number; route: Route; progress: number; at: number; sum: number }>();
  /** Who has been put back and has not driven since then. */
  private readonly placed = new Set<number>();
  /** The train that crosses the roads. */
  readonly railway: Railway | null;
  /** The containers that the cranes of an arena move. */
  readonly dock: Dock | null;
  /** What lies on the road for anybody to pick up. There is nothing on an arena. */
  readonly pickups: Pickups | null;
  /** How many of the racers are people. They come first, and bots fill the rest. */
  readonly people: number;
  /** People who have taken over a bot since the start. */
  readonly late = new Set<number>();
  /** The rules of the games on an arena, when that is what people play. Nobody races then. */
  readonly flags: Flags | null;
  readonly hill: Hill | null;
  readonly infected: Infected | null;
  /** Only in the test yard. */
  readonly practice: Practice | null;
  /** Whether everybody drives a car by its parts. See `real.ts`. */
  readonly real: boolean;
  /** The one of them in which two teams play against each other. */
  readonly teams: Teams | null;
  /** Whichever of them all it is. It is there only on an arena, where there are no roads and no laps. */
  readonly contest: Contest | null;
  /** The rules of whatever people play, on an arena or on a road. Only a plain race has none. */
  readonly rules: Rules | null;
  /** Who is on which of four teams, in a convoy and in a heist. */
  readonly crew: Crew | null;
  /** The match is over although some are still on the way, and nothing moves any more. */
  closed = false;
  private readonly outs = new Outs(this);
  /** What a bot did in another race, which this one is against. */
  readonly phantom: Ghost | null;
  /** Drives the bots on an arena. */
  private readonly pilot: Raiders | Keepers | Herd | Drill | null;
  /** Drives them in a heist. */
  private readonly ambush: Ambush | null;

  constructor(
    readonly track: Track,
    /** The vehicle that each person picked. Bots fill the rest of the grid. */
    people: VehicleKind[],
    seed = 1,
    readonly laps = LAPS,
    /** On an arena there are as many people as fit into two teams of the same size, or a few more when one of them is infected. */
    count?: number,
    /** How hard the bots play. */
    readonly bite: Bite = 'carnage',
    readonly mode: Mode = track.map.arena?.plays[0] ?? 'race',
    /** In a game of four teams, the team of each person. */
    sides?: readonly number[],
    /** What each person wears. A chopper is another vehicle than the bike, so every computer has to know about it. */
    gears: readonly Gear[] = [],
    /** The bot that somebody races alone against. It drives in the flesh when there are no people, which is how its race is recorded. */
    private readonly against: Haunt | null = null,
  ) {
    count ??= teamed(mode) ? Math.max(FIGHT.size * 2, people.length + (people.length % 2)) : mode === 'infected' ? Math.max(OUTBREAK.size, people.length) : mode === 'test' ? 1 + POOL : mode === 'rally' ? Math.max(1, people.length + (against && people.length ? 1 : 0)) : RACERS;
    this.people = people.length;
    this.dealt = teamed(mode) ? CHOPPERS : seed;
    this.rand = rng(seed);
    this.bots = new Bots(this, this.rand);
    this.world = new RAPIER.World(v3(0, -GRAVITY, 0));
    this.world.timestep = DT;
    // After every step the engine looks through all solid things for pieces of torn soft bodies. There are none here.
    this.world.mapNewSoftBodies = () => {};
    const { halfX, halfZ, nx, nz } = track.world;
    // Without the flag a fast vehicle whose belly touches the ground catches on the edges between the triangles, as if it hit a wall, also where the ground is smooth.
    this.world.createCollider(
      RAPIER.ColliderDesc.heightfield(nz, nx, track.heights, v3(halfX * 2, 1, halfZ * 2), RAPIER.HeightFieldFlags.FIX_INTERNAL_EDGES)
        .setFriction(0.5)
        .setCollisionGroups(G_WORLD),
    );
    const { chasm } = track;
    if (chasm) addChasm(this.world, track, chasm, G_WORLD);
    if (chasm) this.cliff = new Plunge(this, chasm);
    for (const [x, z, hx, hz] of [[2 - halfX, 0, 1, halfZ], [halfX - 2, 0, 1, halfZ], [0, 2 - halfZ, halfX, 1], [0, halfZ - 2, halfX, 1]]) {
      const wall = (x: number, z: number, hx: number, hz: number): void => void this.world.createCollider(RAPIER.ColliderDesc.cuboid(hx, track.net ? 900 : 200, hz).setTranslation(x, 0, z).setCollisionGroups(G_WORLD));
      if (!chasm) {
        wall(x, z, hx, hz);
        continue;
      }
      // Where the cliff leaves the map there is no wall.
      const [n, long] = [Math.ceil(Math.max(hx, hz) / 10), Math.max(hx, hz)];
      for (let i = 0; i < n; i++) {
        const [at, half] = [((i + 0.5) / n * 2 - 1) * long, long / n];
        const [px, pz] = hx > hz ? [x + at, z] : [x, z + at];
        const [a, b] = toLocal(chasm, px, pz);
        if (Math.abs(a) > LAND.half + half || b < 0 || b > LAND.to) wall(px, pz, hx > hz ? half : hx, hx > hz ? hz : half);
      }
    }
    this.props = buildProps(track);
    this.boosts = buildBoosts(track);
    this.trunks = addPropColliders(RAPIER, this.world, track, this.props, G_WORLD);
    for (const [i, c] of this.trunks) this.treeOf.set(c.handle, i);
    addLandmarkColliders(RAPIER, this.world, track, G_WORLD);
    addDeckColliders(RAPIER, this.world, track.decks, G_WORLD);
    addBlockColliders(RAPIER, this.world, track.map.arena?.blocks ?? [], G_WORLD);
    addCliffColliders(RAPIER, this.world, buildCliffs(track), G_WORLD);
    this.dock = track.map.arena?.cranes ? new Dock(RAPIER, this, track.map.arena.cranes) : null;
    this.props.forEach((p, i) => {
      if (shapeOf(track, p.kind).solid !== 'breaks') return;
      const squares = new Set([-3, 3].flatMap((dx) => [-3, 3].map((dz) => squareOf(p.x + dx, p.z + dz))));
      for (const q of squares) this.fences.set(q, [...(this.fences.get(q) ?? []), i]);
    });

    this.crew = crewed(mode) ? new Crew(people, seed, sides) : null;
    // Everybody draws lots for their place, so anybody can start in front or at the back. The lots of people come from dice of
    // their own, so that a race is otherwise the same for a seed, however many people are in it.
    const slots = Array.from({ length: count }, (_, i) => i);
    const lots = rng(seed * 17 + 5);
    for (let id = 0; id < count; id++) {
      const person = id < people.length;
      // Beside the ghost everybody starts from the same place, or their times would say nothing.
      const slot = mode === 'rally' ? +person : this.crew ? this.crew.slot[id] : slots.splice(Math.floor((person ? lots : this.rand)() * slots.length), 1)[0];
      const { arena } = track.map;
      const mind = person ? null : this.castOf(id);
      const car = mode !== 'rally' && mode !== 'test' ? undefined : person ? gears[id]?.car : against?.car;
      const kind = car ? RALLY_KIND : mind ? mind.kind : people[id];
      const row = Math.floor(slot / 4);
      // Four stand side by side, on one wide road or two on each of two roads.
      const across = (slot % 4) - 1.5;
      const pair = track.starts.length > 1;
      const road = pair ? track.starts[across < 0 ? 0 : 1] : track.main;
      const lane = pair ? (slot % 2 ? 1 : -1) * PAIR : across * 4;
      const s = (track.startS - 5 - row * 7.5 + track.length) % track.length;
      const p = track.sampleAt(road, s);
      // The samples are up to 2 metres apart. That much less between two rows, and one tanker would stand in the next.
      const on = ((s - p.s + track.length * 1.5) % track.length) - track.length / 2;
      // Infected has its own places, which it hands out before every round.
      const spot = arena && startOf(arena, teamOf(id), (id >> 1) % (FIGHT.size * 2));
      const at = spot ? v3(spot.x, track.heightAt(spot.x, spot.z) + 1.1, spot.z) : this.roadPoint({ ...p, x: p.x + p.tx * on, z: p.z + p.tz * on }, lane, 1.1);
      const vehicle = new Vehicle(RAPIER, this.world, track, kind, at, spot ? spot.yaw : Math.atan2(p.tx, p.tz), (person ? gears[id] : this.outfitOf(id))?.frame, car);
      if (arena) vehicle.lavaAt = (x, z) => this.lavaAt(x, z);
      this.racers.push({
        id, bot: !person, remote: false, behind: null, ease: null, colour: teamed(mode) ? PAINT[teamOf(id)] : this.crew ? CREW_PAINT + this.crew.side[id] : mind ? mind.colour : mode === 'infected' ? HEALTHY[id % HEALTHY.length] : id, vehicle, controls: { throttle: 0, brake: 0, steer: 0, handbrake: false },
        s, progress: -5 - row * 7.5, route: arena ? track.main : road, offTrack: 0, ragdoll: null, finishedAt: null, outAt: null, gone: false, plunge: null, place: slot + 1,
        wet: false, burn: 0, trouble: 0, wait: 0, back: 0, armed: true, spare: false, mind, fury: null, skill: 0.9 + this.rand() * 0.13, lane: across * 3.6, branchPick: [], best: 0, far: -Infinity, farAt: 0, fuel: BURST.start, drifted: 0, gold: 0, litAt: -9, dropped: 99, charge: CHARGED, used: 99, whom: [], uses: 0, fills: 0, seen: 0, late: false, holds: false, calls: 0, falls: 0,
      });
    }
    for (const r of this.racers) this.bots.pickBranches(r);
    this.style = new Style(this);
    this.feuds = new Feuds(this, seed);
    this.bounty = Bounty.of(this);
    // Infected hands bombs out as it starts.
    this.bombs = new Bombs(this, this.damage, this.style);
    this.flags = mode === 'flags' ? new Flags(this) : null;
    this.hill = mode === 'hill' ? new Hill(this, seed) : null;
    this.teams = this.flags ?? this.hill;
    this.infected = mode === 'infected' ? new Infected(this, this.rand) : null;
    this.practice = mode === 'test' ? new Practice(this) : null;
    this.contest = this.teams ?? this.infected ?? this.practice;
    this.rules = this.contest ?? ROADS[mode]?.(this, seed) ?? null;
    this.real = REAL_GAMES.has(mode);
    this.pilot = this.flags ? new Raiders(this, this.flags, this.rand) : this.hill ? new Keepers(this, this.hill, this.rand) : this.infected ? new Herd(this, this.infected, this.rand) : this.practice && new Drill(this, this.practice, this.rand);
    this.weather = Weather.of(this, seed);
    this.pits = Pits.of(this);
    const heist = heistOf(this);
    this.ambush = heist && new Ambush(this, heist, this.bots, seed);
    this.order = [...this.racers].sort((a, b) => a.place - b.place);
    this.racers.forEach((r, id) => this.equip(id, r.mind ? (built(this.bite) ? fitOf(r.mind, r.vehicle.kind, CAST.indexOf(r.mind)) : {}) : gears[id]));
    this.moves = new Moves(RAPIER, this);
    // The calamity of a map with a train is that train.
    this.railway = track.map.rail ? new Railway(this, track.map.rail, seed) : null;
    // Nobody leads a rally whom it could come down on, and the ghost has never seen one.
    this.calamity = mode === 'rally' ? null : Calamity.of(RAPIER, this, seed);
    this.surf = track.map.shore ? new Surf(this, track.map.shore, seed) : null;
    this.fair = track.map.fair ? new Rides(this, track.map.fair, seed) : null;
    this.pickups = Pickups.of(RAPIER, this);
    if (against) this.equip(people.length, against.fit);
    if (mode === 'rally') for (const r of this.racers) Object.assign(r, { charge: 0, armed: false, spare: false });
    this.phantom = against && people.length ? new Ghost(this, this.racers[people.length], against.time, DT) : null;
  }

  /** The bot that belongs to the vehicle of a racer, also while a person drives it. */
  castOf(id: number): Character {
    return this.against ? CAST[this.against.who] : this.crew?.cast[id] ?? characterOf(id);
  }

  /** What deals out the bikes of the bots: the seed, but where two teams fight their furious ones always ride the choppers, which the two halves of an arena were tried with. */
  private readonly dealt: number;
  /** What the bot wears that belongs to the vehicle of a racer. */
  outfitOf(id: number): Outfit {
    return riddenBy(this.crew || this.against ? CAST.indexOf(this.castOf(id)) : id, this.dealt);
  }

  /** Fits these add-ons to the vehicle of somebody. With `late` they take over a race that is on, and get no new bombs for it. In a heist everybody drives the same jeep. */
  equip(id: number, { tyres, engine, body, move, pit }: Fit = {}, late = false): void {
    if (this.mode === 'heist') return;
    const r = this.racers[id];
    r.vehicle.fit = { tyres, engine, body, move, pit };
    if (!late) this.bombs.arm(r);
    else if (body !== 'rack') r.spare = false;
    if (body === 'jack') r.armed = false;
  }

  /** What is fitted to everybody. */
  get fits(): Fit[] {
    return this.racers.map((r) => r.vehicle.fit);
  }

  /** Every fence and every tree stands again. */
  mend(): void {
    for (const i of this.broken) this.trunks.get(i)?.setEnabled(true);
    this.broken.clear();
  }

  /** What somebody has to know who comes into the race now. */
  get underway(): Underway {
    return { broken: [...this.broken], bombs: this.bombs.list.map(({ id: _, ...b }) => b) };
  }

  /** Brings the race of whoever drives this racer to where the server already is. `keep` picks the bombs here that the server has not heard of. */
  resume(id: number, { broken, bombs }: Underway, keep: (b: Bomb) => boolean): void {
    for (const i of broken) {
      this.broken.add(i);
      this.trunks.get(i)?.setEnabled(false);
    }
    this.bombs.take(bombs, id, keep);
  }

  /** Who did what best in this race, so far. */
  get awards(): Award[] {
    return this.style.awards(this.people, this.late);
  }

  /** Whether `r` may do harm to `o`. Every game mode answers this in its own way. */
  foes(r: Racer, o: Racer): boolean {
    return r !== o && !this.phantom && o.outAt === null && !this.rules?.friends(r, o);
  }

  /** Whether nothing that `r` does hurts `o`, because they are on the same team of a game on a road. */
  mates(r: Racer, o: Racer): boolean {
    return !this.contest && !!this.rules?.harmless(r, o);
  }

  /** How far people race, in metres from the start line. */
  get goal(): number {
    return this.rules?.endless ? Infinity : this.track.distance(this.laps);
  }

  /** The places will not change any more, also for those who are not at the finish. A plain race never says so. */
  get settled(): boolean {
    return this.closed || !!this.rules?.over;
  }

  /** They are at the finish. After the end of a convoy nobody gets a time there any more, but the others still come down. */
  there(r: Racer): boolean {
    return r.finishedAt !== null || (r.outAt === null && r.progress >= this.goal && this.settled);
  }

  /** They are through, and on the way to the cliff at the end of the road or down it. Whoever stops before the edge is not for long. */
  falling(id: number): boolean {
    const r = this.racers[id];
    if (!this.cliff || r.gone || r.finishedAt === null) return false;
    return r.plunge ? !r.plunge.done : this.time - r.finishedAt < ROLLS;
  }

  /** Somebody still drives them towards the finish, also when that changes nothing any more. An arena has no finish. */
  drives(r: Racer): boolean {
    return !this.closed && !this.contest && racing(r) && !this.there(r) && r !== this.phantom?.racer;
  }

  /** There is still something to watch. */
  get going(): boolean {
    return this.racers.some((r) => this.drives(r));
  }

  /** The rules put somebody out for good. Only whoever judges the race decides that. */
  putOut(r: Racer): void {
    if (this.judge && racing(r)) r.outAt = this.time;
  }

  /** Ends the match with everybody in the order in which they are now, because no person is left in it. */
  close(falling?: number): void {
    // But whoever is on the way down the cliff sees the end of that first.
    if (falling !== undefined && this.falling(falling)) this.closes = falling;
    else this.closed = true;
  }
  private closes: number | null = null;

  /** The special move of somebody got somebody else, or the disaster that they called down did. */
  praise(r: Racer, way: 'move' | 'strike' = 'move'): void {
    this.style.struck(r, way);
  }

  /** How high the lava is here at this moment. Some paths are covered by it now and then. */
  lavaAt(x: number, z: number): number {
    const { arena } = this.track.map;
    return Math.max(this.track.lavaAt(x, z), arena ? floodAt(arena, x, z, this.time) : -Infinity);
  }

  /** The road that a bot takes next. */
  private wants(r: Racer): Route | undefined {
    return r.bot ? r.route.next?.[r.branchPick[r.route.end!]] : undefined;
  }

  private fencesAt(x: number, z: number): readonly number[] {
    return this.fences.get(squareOf(x, z)) ?? [];
  }

  private roadPoint(p: Sample, lane: number, lift: number): V3 {
    const x = p.x - p.tz * lane;
    const z = p.z + p.tx * lane;
    return v3(x, this.track.roadY(p, x, z) + lift, z);
  }

  private fell(r: Racer, how: 'lava' | 'thrown', e: RaceEvent): void {
    if (racing(r)) this.style.feats[r.id][how]++;
    this.events.push(e);
  }

  /** The driver flies out, and the vehicle is a wreck until it is put back on the road. */
  throwRider(r: Racer): void {
    if (r.ragdoll) return;
    const v = r.vehicle;
    const bike = v.kind === 'bike';
    // Whoever is on their roof is thrown out above the vehicle, because the seat may be below the ground.
    const over = !bike && v.up.y < 0.6;
    const rot = over ? yawQ(Math.atan2(v.fwd.x, v.fwd.z)) : v.rot;
    // They keep going at the speed the vehicle had, and pop up a bit, because that is funnier.
    const way = bike ? v.fwd : norm(v3(v.fwd.x, 0, v.fwd.z));
    const vel = add(mul(way, Math.min(30, Math.max(6, r.best))), v3(0, bike ? 5.5 : 7.5, 0));
    r.ragdoll = new Ragdoll(RAPIER, this.world, add(seen(r).pos, v3(0, over ? 0.9 : 0.15, 0)), rot, vel, this.time * 60 + r.id, v.kind, v.chopper);
    v.crewed = false;
    if (v.fit.engine === 'daredevil' && !r.remote) r.fuel = 0;
    v.lost = ALL;
    this.fell(r, 'thrown', { type: 'thrown', id: r.id });
  }

  /** Puts somebody down in one piece, somewhere on an arena. */
  put(r: Racer, at: V3, yaw: number): void {
    r.ragdoll?.remove();
    r.ragdoll = null;
    r.behind = null;
    r.ease = null;
    r.burn = 0;
    this.style.moved(r);
    r.vehicle.place(at, yaw, 0);
    this.pilot?.moved(r);
    this.ambush?.moved(r);
    this.events.push({ type: 'reset', id: r.id });
  }

  /** Gives somebody another kind of vehicle, in the same place. Whoever keeps a vehicle in mind has to look whether it is still the same one. */
  recast(r: Racer, kind: VehicleKind): void {
    const old = r.vehicle;
    if (old.kind === kind) return;
    r.ragdoll?.remove();
    r.ragdoll = null;
    r.vehicle = new Vehicle(RAPIER, this.world, this.track, kind, old.pos, Math.atan2(old.fwd.x, old.fwd.z), old.frame);
    r.vehicle.fit = old.fit;
    // Nobody may ask the old one where it is after this.
    this.world.removeRigidBody(old.body);
  }

  /** Puts a racer back on the road just behind where they left it, where they have to wait. */
  reset(r: Racer): void {
    if (this.contest) return this.contest.upright(r);
    // Nobody comes back from the cliff at the end of the road.
    if (r.wait || r.outAt !== null || (this.cliff && this.there(r)) || this.rules?.returns(r)) return;
    // Help is for accidents. Whoever only presses the button, or drives into the sea, gets none.
    const help = r.ragdoll || r.burn || r.trouble > 1.2 ? this.rules?.beside(r) : null;
    // Whoever has lain in a wreck until the end has waited already. Pressing the button early does not get round it.
    const { kind } = r.vehicle;
    const part = help?.wait ?? 1;
    const left = r.ragdoll ? wrecked(kind) * part - r.ragdoll.age : 0;
    r.wait = (left < 0 ? 0 : Math.max(waitOf(kind) * part, left)) + (this.rules?.repairs(r) ?? 0);
    r.ragdoll?.remove();
    r.ragdoll = null;
    const own = this.spotFor(r);
    const beside = help && landing(this, r, own.p, this.spotFor({ ...help.mate, burn: 0, wait: r.wait }));
    const past = beside ? null : this.past(r, own.route);
    const { route, p } = beside ?? (past ? { route: own.route, p: past } : own);
    const at = beside?.at ?? this.freeLane(r, route, p);
    if (beside || past) this.moveOn(r, route, p);
    this.style.moved(r);
    r.vehicle.place(at, Math.atan2(p.tx, p.tz), 0);
    if (this.track.map.folds) this.placed.add(r.id);
    // The first metres of a branch lie on the main road, and whoever is put back further on cannot take it any more.
    this.bots.missed(r, route, p.s, 30);
    r.ease = null;
    this.haunt(r);
    r.trouble = 0;
    r.burn = 0;
    r.offTrack = 0;
    r.far = -Infinity;
    this.events.push({ type: 'reset', id: r.id });
  }

  /** A bot that comes off at the same place for the third time in a row goes on behind it. Some of them would try until the end of the race, and never get past. */
  private past(r: Racer, route: Route): Sample | null {
    if (!r.bot || r.remote || this.rules?.endless) return null;
    const last = this.stuck[r.id];
    const again = last && this.time - last.time < STUCK.within && Math.abs(r.progress - last.progress) < STUCK.near;
    this.stuck[r.id] = { time: this.time, progress: r.progress, times: again ? last.times + 1 : 1 };
    if (this.stuck[r.id].times < STUCK.times) return null;
    delete this.stuck[r.id];
    const { track } = this;
    const on = (metres: number): Sample => (track.net ? track.ahead(route, r.s, metres, r.branchPick) : track.sampleAt(route, r.s + metres));
    for (let metres = STUCK.on; metres < STUCK.on + 200; metres += 4) if ([0, 4, 8, 12].every((k) => on(metres - k).solid) && this.safe(this.roadPoint(on(metres), 0, 1.2), r.wait)) return on(metres);
    return null;
  }
  private readonly stuck: { time: number; progress: number; times: number }[] = [];

  /** Somebody goes on at another place of the road, further than they could have driven since the last step. */
  private moveOn(r: Racer, route: Route, p: Sample): void {
    r.progress += this.track.apart(r.s, p.s);
    r.s = p.s;
    r.route = route;
  }

  /** Lets everybody go through somebody who has just been put back. */
  haunt(r: Racer): void {
    r.vehicle.ghost = true;
    r.back = 0;
  }

  /** Makes them solid again once they are up to speed, and not while somebody is inside them, or the two would be thrown apart. */
  private wake(r: Racer): void {
    const v = r.vehicle;
    if (!v.ghost || r.remote || r.wait) return;
    r.back += DT;
    if (r.back < GHOST.most && len(v.body.linvel()) < GHOST.pace) return;
    const size = ({ vehicle: { spec } }: Racer): number => Math.hypot(spec.half.x, spec.half.z);
    if (this.racers.every((o) => o === r || o === this.phantom?.racer || len(sub(o.vehicle.pos, v.pos)) > size(o) + size(r) + GHOST.room)) v.ghost = false;
  }

  /** The place on the road where somebody goes on after a reset, and the road that it is on. */
  private spotFor(r: Pick<Racer, 'route' | 's' | 'branchPick' | 'burn' | 'wait'>): { route: Route; p: Sample } {
    const { track } = this;
    const runUp = !this.real ? RUN_UP : track.map.lava ? PUSHED_RUN_UP : REAL_RUN_UP;
    let route = r.route;
    let s = r.s - 6;
    if (!track.net && route !== track.main && !route.start && s <= route.s0) route = track.main;
    // Whoever comes to rest just before a leap goes back far enough for a run-up, or they would only drop into the gap.
    const lip = track.net ? undefined : route.samples.find((q) => !q.solid && q.s > s && q.s < s + runUp);
    if (lip && track.sampleAt(route, s).solid) s = lip.s - runUp;
    let behind = 6;
    if (track.net) {
      // The same in metres along the way. A gap without lava in it is short, or has a lake below it, and people just drive on there. But the leaps of a map with a train are over its rails, or over a hole with a wall, and those of a coast are over the sea.
      const d = track.sampleAt(route, r.s).d - behind;
      const hole = route.samples.find((q) => !q.solid && q.d > d && q.d < d + runUp && (track.lavaAt(q.x, q.z) > -Infinity || track.map.rail || track.map.shore || track.map.fair));
      if (hole && track.ahead(route, r.s, -behind, r.branchPick).solid) behind += d + runUp - hole.d;
    }
    // Right behind a hole the back wheels would hang over it.
    const brink = (metres: number): boolean => !!track.net && track.ahead(route, r.s, metres, r.branchPick).solid && [2, 4, 6, 8, 10].some((k) => !track.ahead(route, r.s, metres - k, r.branchPick).solid);
    while (brink(-behind)) behind -= 2;
    // Nobody can take a run-up from just before a gap, so whoever burns there goes on behind it.
    const run = r.burn ? route.samples.find((q) => !q.solid && q.s > r.s && q.d < track.sampleAt(route, r.s).d + 45) : undefined;
    let p = run ?? (track.net ? track.ahead(route, r.s, -behind, r.branchPick) : track.sampleAt(route, s));
    if (!p.solid && track.net) {
      let d = run ? run.d - track.sampleAt(route, r.s).d : 0;
      while (!p.solid) p = track.ahead(route, r.s, (d += 2), r.branchPick);
      p = track.ahead(route, r.s, d + 14, r.branchPick);
    } else if (!p.solid) {
      // They fell into a jump, so put them down safely on the far side of it.
      while (!p.solid) p = track.sampleAt(route, (s += 2));
      p = track.sampleAt(route, s + 14);
    }
    // Nobody comes back where something is about to come down on them.
    const from = track.net ? r.s - 6 : p.s;
    for (let back = 4; back < 170 && !this.safe(this.roadPoint(p, 0, 1.2), r.wait); back += 4) {
      const q = track.net ? track.ahead(route, from, 6 - behind - back, r.branchPick) : track.sampleAt(route, from - back);
      // The run-up to a leap has to stay long enough.
      if (q.solid && !brink(-behind - back) && (track.net || track.sampleAt(route, q.s + runUp).solid)) p = q;
    }
    return { route, p };
  }

  /** Whether nothing big moves or stands where somebody would come back now, who then has to wait for so many seconds. */
  safe(at: V3, wait: number): boolean {
    return this.calamity?.safe(at, wait) !== false && this.fair?.safe(at) !== false && this.railway?.safe(at, wait) !== false;
  }

  /** Looks for a lane with nobody in it. A narrow road has fewer of them. */
  freeLane(r: Racer, route: Route, p: Sample): V3 {
    let at = this.roadPoint(p, 0, 1.2);
    for (const lane of [0, 4, -4, 6.5, -6.5, 2, -2]) {
      if (Math.abs(lane) > p.half - 1.4) continue;
      // Nobody starts again with their nose against a tree.
      if (route.posts?.some((q) => q.s - p.s > -q.r - 3 && q.s - p.s < q.r + 14 && Math.abs(q.lane - lane) < q.r + 2)) continue;
      at = this.roadPoint(p, lane, 1.2);
      if (this.racers.every((o) => o === r || o === this.phantom?.racer || len(add(o.vehicle.pos, mul(at, -1))) > 4.2)) break;
    }
    return at;
  }

  /** Brings a remote vehicle to where its own computer says it is. `age` is how old that news is, in seconds. */
  follow(r: Racer, m: Moving, age: number, jump = false): void {
    // Whoever is out does not get back in, and nobody drives a vehicle that is gone.
    if (r.outAt !== null && (r.gone || !m.thrown)) return;
    const { body } = r.vehicle;
    if (m.thrown && !r.ragdoll) this.throwRider(r);
    if (!m.thrown && r.ragdoll) {
      r.ragdoll.remove();
      r.ragdoll = null;
      r.vehicle.crewed = true;
    }
    r.vehicle.lost = m.lost;
    if (this.harm) r.vehicle.harm = { ...m.harm, calm: 0 };
    // Only their own computer knows whether the fire was put out in time. The next message comes long before this is over.
    r.vehicle.flat = m.flat ? Math.max(r.vehicle.flat, FLAT.told) : 0;
    const fire = m.burntBy !== null && m.burntBy < this.racers.length;
    r.vehicle.scorched = fire ? Math.max(r.vehicle.scorched, FLAT.told) : 0;
    if (fire) Object.assign(r.vehicle, { burntBy: m.burntBy, oiled: 0 });
    if (m.ghost && !r.vehicle.ghost) this.haunt(r);
    r.vehicle.ghost = m.ghost;
    if (m.bomb && r.dropped > TOLD * 2) this.bombs.drop(r);
    // After a reload the page learns from the server that the bomb is gone.
    r.armed = m.armed;
    r.spare = m.spare;
    r.gold = m.gold ? r.gold || 1 : 0;
    r.falls = m.falls;
    this.moves.hear(r, m.move, jump, add(m.pos, mul(m.vel, age)), rotate(m.rot, v3(0, 0, 1)));
    // Only whoever judges the race says who has one.
    r.calls = m.calls ? Math.max(r.calls, DT * 2) : 0;
    Object.assign(r.controls, m.controls);
    // It has moved on since the message was sent.
    const pos = sub(add(m.pos, mul(m.vel, age)), body.translation());
    const q = body.rotation();
    let d = qmul(m.rot, { x: -q.x, y: -q.y, z: -q.z, w: q.w });
    if (d.w < 0) d = { x: -d.x, y: -d.y, z: -d.z, w: -d.w };
    const turn = add(mul(v3(d.x, d.y, d.z), 2), mul(m.ang, age));
    if (jump || len(pos) > 5 || d.w < 0.8) {
      // The vehicle jumps, but its picture glides there. Whoever is put back on the road stands still, and that may be a cut.
      const from = seen(r);
      const glides = !jump && len(sub(from.pos, m.pos)) < GLIDE.most && len(m.vel) > GLIDE.least;
      r.ease = glides ? new Ease(from, m.pos, m.rot, (x, y, z) => this.track.floorAt(x, y, z)) : null;
      body.setTranslation(m.pos, true);
      body.setRotation(m.rot, true);
      body.setLinvel(m.vel, true);
      body.setAngvel(m.ang, true);
      r.behind = null;
      this.style.moved(r);
      // They came back beside a teammate, or in front of the tanker. That is further away than the search for their road looks.
      const reach = this.rules?.reach;
      if (reach && m.ghost && len(pos) > 20) {
        const near = this.track.locateOn(m.pos.x, m.pos.y, m.pos.z, r.s, r.route, undefined, reach);
        if (near.dist < near.p.half) this.moveOn(r, near.route, near.p);
      }
      return;
    }
    // The speed changes at once, and the distance is made up over the next few steps, so that nothing jumps.
    const mix = (a: V3, b: V3): V3 => add(mul(a, 0.5), mul(b, 0.5));
    body.setLinvel(mix(body.linvel(), m.vel), true);
    body.setAngvel(mix(body.angvel(), m.ang), true);
    r.behind = { pos, turn };
  }

  private catchUp(r: Racer): void {
    const { behind } = r;
    if (!behind) return;
    const { body } = r.vehicle;
    const part = 0.1;
    body.setTranslation(add(body.translation(), mul(behind.pos, part)), true);
    const t = mul(behind.turn, part / 2);
    const q = qmul({ x: t.x, y: t.y, z: t.z, w: 1 }, body.rotation());
    const l = Math.hypot(q.x, q.y, q.z, q.w);
    body.setRotation({ x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l }, true);
    behind.pos = mul(behind.pos, 1 - part);
    behind.turn = mul(behind.turn, 1 - part);
  }

  /** Turns the boost that somebody earned on or off. */
  private light(r: Racer): void {
    const v = r.vehicle;
    const was = v.lit;
    v.golden = r.gold > 0;
    if (r.remote) v.lit = !!r.controls.boost;
    else {
      const over = v.fit.engine === 'redline' && was && !v.stalled;
      v.lit = !!r.controls.boost && (r.fuel > (was ? 0 : BURST.least) || over) && v.crewed && !r.burn && racing(r) && this.time >= 0 && !this.rules?.laden(r)
        && (v.airTime < 0.2 || v.rocket) && v.speed > 0;
      // What somebody earns meanwhile does not keep an empty tank going.
      if (v.lit && over && r.fuel < REDLINE.empty) r.fuel = 0;
      if (v.lit && !r.fuel) v.heat += DT / REDLINE.lasts;
      else if (!v.stalled) v.heat = Math.max(0, v.heat - DT / REDLINE.cools);
      if (v.heat >= 1) {
        v.lit = false;
        v.heat = 0.99;
        v.stalled = REDLINE.out;
        this.events.push({ type: 'stall', id: r.id, at: v.pos });
      }
      if (v.lit) for (const k of ['fuel', 'gold'] as const) r[k] = Math.max(0, r[k] - DT / (v.spec.boost.seconds * lastsOf(v.fit)));
    }
    if (!v.lit) return;
    if (this.time - r.litAt > 0.5) this.events.push({ type: 'boost', id: r.id });
    r.litAt = this.time;
  }

  /** Puts back whoever has left out a good part of the road, to where they left it. `ds` is how far they come along it in this step, and `p` where they are then. */
  private skips(r: Racer, ds: number, p: Sample): boolean {
    // Whoever fell short of a long leap is put back behind it. They have not left out anything.
    if (this.placed.delete(r.id) || Math.abs(ds) <= SKIP.step) return false;
    let from = this.left.get(r.id);
    if (!from || Math.abs(this.time - from.at) > SKIP.calm) this.left.set(r.id, (from = { s: r.s, route: r.route, progress: r.progress, at: 0, sum: 0 }));
    from.at = this.time;
    from.sum += ds;
    if (from.sum < (p.deck && this.track.net?.catches !== undefined ? CAUGHT.high : SKIP.most)) return false;
    this.left.delete(r.id);
    Object.assign(r, { s: from.s, route: from.route, progress: from.progress });
    this.reset(r);
    return true;
  }

  /** Finds out how far somebody has come along the road, and puts them back on it when they are lost or stuck. */
  private follows(r: Racer, go: boolean): void {
    const { track } = this;
    const v = r.vehicle;
    const { pos } = v;
    const near = track.net ? track.locateOn(pos.x, pos.y, pos.z, r.s, r.route, this.wants(r)) : track.locate(pos.x, pos.y, pos.z, r.s);
    if (!r.ragdoll && !r.burn) {
      const ds = track.apart(r.s, near.p.s);
      if (track.map.folds && go && !r.remote && this.skips(r, ds, near.p)) return;
      const lap = Math.floor(r.progress / track.length);
      r.progress += ds;
      r.s = near.p.s;
      r.route = near.route;
      if (Math.floor(r.progress / track.length) > lap) this.bots.pickBranches(r);
      if (this.judge && racing(r) && r.progress >= this.goal && !this.settled && r !== this.phantom?.racer) r.finishedAt = this.time;
    }
    r.offTrack = near.dist - near.p.half;

    if (r.progress > r.far + 1) {
      r.far = r.progress;
      r.farAt = this.time;
    }

    if (go && !r.remote) {
      const bot = r.bot && !this.rules?.patient(r);
      // A bot can also be stuck while it moves, by driving forwards and backwards in the same place.
      if (bot && !r.ragdoll && this.time - Math.max(0, r.farAt) > 9) r.trouble = 99;
      const upsideDown = v.up.y < 0.3 && len(v.body.linvel()) < 4;
      // A map with ways has a drop beside most splits. Nobody drives out of it, so they are put back sooner.
      // Where roads below catch those who fall, whoever stands right below a bridge has landed beside all of them, and is not on it.
      const beneath = track.net?.catches !== undefined && !!near.p.deck && pos.y < track.roadY(near.p, pos.x, pos.z) - CAUGHT.under;
      const fallen = beneath || (!!track.net && r.offTrack > -1 && pos.y < near.p.y - 5.5);
      // Where a road below may catch them, they have to land first.
      const falls = track.net?.catches !== undefined && !v.grounded;
      const lost = r.offTrack > Math.max(26, track.net?.catches ?? 0) || (!falls && (fallen || pos.y < near.p.y - 14));
      // A person counts as stuck only beside the road, with a pedal down and nothing happening.
      const trying = r.controls.throttle > 0.3 || r.controls.brake > 0.3;
      const stuck = this.time > 2 && (bot ? Math.abs(v.speed) < 1.5 : r.offTrack > 1 && trying && len(v.body.linvel()) < 1);
      r.trouble = upsideDown || lost || stuck || r.trouble > 9 ? r.trouble + DT : bot && r.trouble > 1.1 && r.trouble < 2.3 ? r.trouble + DT : 0;
      // Whoever has stopped behind the finish may stay there, and the lava has a time of its own.
      if ((!track.round && this.there(r)) || r.burn || r.wait) r.trouble = 0;
      if (r.burn > BURN) this.reset(r);
      else if (r.ragdoll ? r.ragdoll.age > (this.rules?.lies(r) ?? wrecked(v.kind) * (this.rules?.beside(r)?.wait ?? 1)) : r.trouble > (fallen ? 1.3 : 2.4)) this.reset(r);
    }
  }

  /** Keeps somebody still who may not drive now: before the start, while they are out, and after a reset. */
  private hold(r: Racer, go: boolean): void {
    const v = r.vehicle;
    if (!go || this.rules?.held(r)) {
      r.controls.throttle = 0;
      r.controls.brake = 0;
      r.controls.steer = 0;
    }
    // Without this they would roll down every slope before the start, because nobody can brake yet.
    v.still = !go || !!this.rules?.early;
    if (v.stalled) {
      v.stalled = Math.max(0, v.stalled - DT);
      r.controls.throttle = 0;
      r.controls.boost = false;
    }
    if (r.remote) r.wait = 0;
    if (r.wait) {
      r.wait = Math.max(0, r.wait - DT);
      Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0, handbrake: r.wait > 0, boost: false });
      // Ice and steep roads would carry them off again, so only the springs may move.
      v.body.setLinvel(v3(0, Math.min(0, v.body.linvel().y), 0), true);
      r.farAt = this.time;
    }
  }

  /** As how many-th somebody came to the finish. In a game of four teams that is not their place. */
  private arrived(r: Racer): number {
    if (!this.crew) return r.place;
    // Whoever comes after the end has no time, but then the one who got further was there first.
    const at = (o: Racer): number => o.finishedAt ?? Infinity;
    return this.racers.filter((o) => o === r || (this.there(o) && (at(o) - at(r) || r.progress - o.progress || o.id - r.id) < 0)).length;
  }

  /** Whoever has finished rolls on slowly, and stops where the road ends. */
  private park(r: Racer): void {
    const { track } = this;
    const v = r.vehicle;
    const there = this.there(r);
    // Or they drive on, off the cliff.
    if (there && this.cliff) return;
    if (there && !r.remote) {
      r.controls.throttle *= 0.55;
      r.controls.boost = false;
    }
    if (!r.remote && this.rules?.stops(r)) Object.assign(r.controls, { throttle: 0, brake: v.speed > 1.5 ? 1 : 0, handbrake: true, boost: false });
    if (!this.contest && !track.round && there && !r.remote && r.s > track.length - 14 - this.arrived(r) * 7) {
      // The road ends behind the finish, so they stop there, one behind the other.
      Object.assign(r.controls, { throttle: 0, brake: v.speed > 1.5 ? 1 : 0, handbrake: true });
    }
  }

  /** Tells everybody about a hard knock, which may throw a rider off their bike. */
  private knock(r: Racer, pos: V3): void {
    const v = r.vehicle;
    if (v.impact > 2.2) this.events.push({ type: 'impact', id: r.id, at: pos, force: v.impact, landing: v.cleanLanding });
    if ((!this.rules || this.rules.rough) && !r.remote && v.crewed && !r.burn && v.kind === 'bike' && this.time > 1 && (this.damage.felt(r) > (v.cleanLanding ? 22 : 15) * (v.tyres === 'solid' ? SOLID.rider : 1) || (v.up.y < 0 && (v.grounded || v.impact > 1)))) this.throwRider(r);
  }

  /** Finds out who is in lava or in water. */
  private soak(r: Racer, pos: V3): void {
    const v = r.vehicle;
    // Whoever has touched lava stays in it until they are put back, also when they slide out on the other side.
    if (v.inLava && !r.burn) this.fell(r, 'lava', { type: 'lava', id: r.id, at: v3(pos.x, this.lavaAt(pos.x, pos.z), pos.z), force: r.best });
    // On an arena, whoever has the last word on that says when it is over.
    r.burn = v.inLava || (r.burn && !r.remote && (!this.contest || this.contest.out(r))) ? r.burn + DT : 0;
    if (v.inWater && !r.wet) this.events.push({ type: 'splash', id: r.id, at: v3(pos.x, WATER_Y, pos.z), force: r.best });
    r.wet = v.inWater;
  }

  /** Whoever drives over a boost strip gets faster for a moment. */
  private speedUp(r: Racer, pos: V3): void {
    const v = r.vehicle;
    const strip = v.crewed && v.grounded ? this.boosts.find((b) => (!b.heavy || v.weight.fall > 1) && onBoost(b, pos.x, pos.y, pos.z, v.fwd.x, v.fwd.z)) : undefined;
    if (strip) {
      if (v.nitro < BOOST.seconds / 2) this.events.push({ type: 'boost', id: r.id });
      v.nitro = BOOST.seconds;
      v.double = isDouble(strip.top) ? BOOST.seconds : 0;
      // A bike is light and fast already, so it gets less. Otherwise it flies past the landings. A heavy one needs all of a double strip.
      const top = isDouble(strip.top) && v.kind !== 'bike' && v.weight.fall <= 1 ? DOUBLE.light : strip.top;
      v.nitroTop = 1 + (top - 1) * (v.kind === 'bike' && !(v.double && v.weight.fall > 1) ? BOOST.bike : 1);
    }
  }

  /**
   * Brings down the tree that somebody has just run into, if it was hard enough. It only takes from their speed what the trunk
   * stood, and the rest they keep. `spin` is how they turned before the blow. Every computer works this out by itself for
   * everybody, as with the fences.
   */
  private chop(r: Racer, spin: V3): void {
    const v = r.vehicle;
    const { body } = v;
    const force = v.impact * v.spec.mass;
    if (v.impact < 1.5 || v.cleanLanding || !this.trunks.size) return;
    let tree: number | null = null;
    for (let i = 0; i < body.numColliders() && tree === null; i++) {
      const own = body.collider(i);
      this.world.contactPairsWith(own, (o) => {
        const at = this.treeOf.get(o.handle);
        if (at === undefined || this.broken.has(at)) return;
        this.world.contactPair(own, o, (m) => {
          for (let k = 0; k < m.numContacts(); k++) if (m.contactDist(k) < 0.05) tree = at;
        });
      });
    }
    if (tree === null) return;
    const p = this.props[tree];
    const tough = toughOf(woodOf(p)!, p.scale);
    // Somebody whose own computer has already sent them through it is not held up here.
    if (force < tough && !(r.behind && len(r.behind.pos) > 2)) return;
    this.broken.add(tree);
    this.trunks.get(tree)!.setEnabled(false);
    const part = Math.min(1, tough / force);
    const now = body.linvel();
    this.events.push({ type: 'felled', id: r.id, prop: tree, vel: v.expected });
    body.setLinvel(sub(now, mul(v.hit, 1 - part)), true);
    body.setAngvel(add(spin, mul(sub(body.angvel(), spin), part)), true);
    v.hit = mul(v.hit, part);
    v.impact *= part;
  }

  /** Breaks the fences that somebody drives through. `pos` is where they were before a reset in this step. */
  private smash(r: Racer, pos: V3): void {
    const { track } = this;
    const v = r.vehicle;
    for (const i of this.fencesAt(pos.x, pos.z)) {
      const f = this.props[i];
      if (Math.abs(f.x - pos.x) > 3 || Math.abs(f.z - pos.z) > 3 || this.broken.has(i)) continue;
      // On a bridge, the posts of the road below are out of reach.
      if (track.decks.length && Math.abs(f.y - pos.y) > 3) continue;
      const reach = v.spec.half.x + 0.5;
      const dx = f.x - pos.x;
      const dz = f.z - pos.z;
      const along = dx * v.fwd.x + dz * v.fwd.z;
      const side = dx * -v.fwd.z + dz * v.fwd.x;
      if (Math.abs(along) < v.spec.half.z + 0.6 && Math.abs(side) < reach) {
        this.broken.add(i);
        this.events.push({ type: 'fence', prop: i, vel: v.body.linvel() });
        const lv = v.body.linvel();
        const keep = lerp(0.97, 0.992, Math.min(1, v.spec.mass / 2500));
        v.body.setLinvel(v3(lv.x * keep, lv.y, lv.z * keep), true);
      }
    }
  }

  /** Puts everybody in the order of their places, for whoever hears those from the server. */
  line(): void {
    this.order.sort((a, b) => a.place - b.place);
  }

  /** Puts everybody in order. Somebody else may decide the places, and then only the list has to follow. */
  private rank(): void {
    if (!this.judge || this.contest) return this.line();
    // Whoever is out comes after everybody else, so they are in nobody's way.
    if (!this.rules?.arrange(this.order)) this.order.sort((a, b) =>
      a.outAt !== null || b.outAt !== null
        ? +(a.outAt !== null) - +(b.outAt !== null) || this.rules!.order(a, b)
        : a.finishedAt !== null || b.finishedAt !== null
        ? (a.finishedAt ?? Infinity) - (b.finishedAt ?? Infinity)
        : b.progress - a.progress,
    );
    this.order.forEach((r, i) => (r.place = i + 1));
  }

  step(): void {
    if (this.closes !== null && !this.falling(this.closes)) this.close();
    if (this.closed) return;
    this.time += DT;
    const go = this.time >= 0;
    if (!this.contest) this.bots.help();
    this.surf?.look();
    this.weather?.step();
    this.pits?.step();
    for (const r of this.racers) {
      if (r.gone) continue;
      if (r.ease && !r.ease.step(DT)) r.ease = null;
      if (r.remote) this.catchUp(r);
      else if ((r.bot || (r.finishedAt !== null && !this.cliff)) && !this.taught?.(r)) (this.pilot ?? this.ambush ?? this.bots).drive(r);
      // Everybody has the same car, except that bots may have a handicap. In the test yard the player picks how it drives.
      if (this.real) {
        const v = r.vehicle;
        const real = weakened(v.car ?? v.kind, this.weak(r));
        v.racing = true;
        v.arena = !!this.contest;
        v.pro = v.kind !== 'bike';
        v.ride = v.pro ? null : RALLY_RIDDEN;
        if (v.real !== real) [v.real, v.slide, v.weight] = [real, DRIFTS, weightOf(real, specNow(real, v.spec).grip, !v.pro)];
      } else if (!this.practice) {
        const bike = r.vehicle.kind === 'bike';
        r.vehicle.pro = !bike;
        r.vehicle.ride = bike ? RIDE : null;
        const weight = bike ? SADDLE : HEFT;
        // A new weight balances the car anew, so this only happens when it changes.
        if (r.vehicle.weight !== weight) r.vehicle.weight = weight;
      }
      if (!this.real) r.vehicle.racing = !!this.practice || (!this.contest && !this.rules) || this.mode === 'rally';
      r.vehicle.limit = this.rules?.top(r) ?? 1;
      this.hold(r, go);
      this.park(r);
      this.light(r);
      r.vehicle.step(DT, go ? r.controls : { ...r.controls, handbrake: false });
      r.ragdoll?.step(DT);
    }
    const spins = this.racers.map((r) => r.vehicle.body.angvel());
    this.dock?.place();
    this.world.step();
    this.phantom?.place();
    for (const r of this.racers) if (!r.gone) {
      r.vehicle.after(DT);
      // It leaves everything that stands beside the road as it is, because it was never there.
      if (r === this.phantom?.racer) r.vehicle.impact = 0;
      else if (this.fells) this.chop(r, spins[r.id]);
    }
    this.style.blast();
    for (const r of this.racers) {
      if (r.gone) continue;
      const { pos } = r.vehicle;
      if (r === this.phantom?.racer) {
        const { progress } = r;
        this.follows(r, go);
        if (this.time >= 0) r.progress = progress;
        continue;
      }
      this.knock(r, pos);
      this.damage.step(r);
      r.best = Math.max(r.best * 0.96, len(r.vehicle.body.linvel()));
      this.soak(r, pos);
      this.speedUp(r, pos);
      this.wake(r);
      if (!this.contest) this.follows(r, go);
      this.smash(r, pos);
    }
    this.feuds.step(DT);
    this.style.step(DT);
    this.bombs.step(DT);
    this.pickups?.step(DT);
    this.moves.step(DT);
    this.calamity?.step(DT);
    this.bounty?.step();
    this.rules?.step(DT);
    this.surf?.step(DT);
    this.fair?.step(DT);
    this.railway?.step(DT);
    this.dock?.step();
    this.cliff?.step(DT);
    if (this.track.map.drowns) for (const r of this.racers) if (!r.remote && !r.ragdoll && r.vehicle.inWater && r.vehicle.pos.y < WATER_Y + 2 && this.track.heightAt(r.vehicle.pos.x, r.vehicle.pos.z) < WATER_Y - 1) this.reset(r);
    this.outs.step();
    this.rank();
    // What happens to a ghost happened long ago, so nobody sees or hears it.
    if (this.phantom) this.events = this.events.filter((e) => !('id' in e) || e.id !== this.phantom!.racer.id);
  }

  /** How often the bots have used each crossing of an arena. */
  get crossed(): readonly number[] {
    return this.pilot instanceof Raiders ? this.pilot.used : [];
  }

  get standings(): readonly Racer[] {
    return this.order;
  }

  dispose(): void {
    this.world.free();
  }
}
