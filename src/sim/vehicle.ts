import type { Frame } from './gear';
import type RAPIER from '@dimforge/rapier3d-compat';
import { JACK, RAM_PLATE, REDLINE, SOFT, SOLID, WINGS, type Fit } from './addons';
import { BOOST, DOUBLE, GOLD, isDouble } from './boosts';
import { nose, type Feel } from './feel';
import { clamp, lerp } from './noise';
import { BITE, RALLY, type RallyCar } from './rallycars';
import { airOf, drives, holdOf as gripOf, specNow, type Real, UNDERWAY } from './real';
import { bars, FREE, geared, hand, rear, RIDER, swung, type Riding, type Thrown } from './ride';
import { between, SLIDES, sliding, steady, tail, THROW, type Slide } from './slide';
import { DRIVEN, PRO, roll, slipOn, type Turning } from './tyre';
import type { Puddle } from './maps/map';
import { WATER_Y, type Track } from './track';
import { weigh, type Weight } from './weight';
import { add, cross, dot, len, mul, norm, rotate, sub, v3, yawQ, type Q4, type V3 } from './vec';

/**
 * How many seconds of the race go by in one second on the clock. Every jump and bend is tuned to the physics, so the
 * whole race runs faster instead of the vehicles getting higher top speeds, which would fly past every landing.
 * Everything inside the race counts in its own time, and whatever a person sees or waits for is divided by this.
 */
export const PACE = 1;

export type VehicleKind = 'jeep' | 'bike' | 'buggy' | 'truck' | 'tanker';
export const KINDS: VehicleKind[] = ['jeep', 'bike', 'buggy', 'truck', 'tanker'];
/** The truck and the tanker are tall, tough and heavy, and roll on six wheels where the physics has four. */
export const isBig = (kind: VehicleKind): boolean => kind === 'truck' || kind === 'tanker';

export interface Spec {
  mass: number;
  /** Half size of the solid body. */
  half: V3;
  /** Height of the middle of that box above the vehicle's origin. */
  boxY: number;
  wheelR: number;
  wheelX: number;
  front: number;
  rear: number;
  /** Height of the wheel centres when the vehicle stands still. */
  wheelY: number;
  travel: number;
  accel: number;
  vmax: number;
  grip: number;
  /** How well the back tyres hold, compared with the front ones. */
  tail: number;
  steer: number;
  /** How far the back wheels turn the other way when it goes slowly, compared with the front ones. It gets something long round a tight bend. */
  hind: number;
  /** How much of the power goes to the front wheels. Without any, the back kicks out more, and with some the vehicle pulls better on ice. */
  pull: number;
  /** The boost that the driver earns: how many seconds a full one lasts, and the top speed with it, compared with normal. */
  boost: { seconds: number; top: number };
}

export const SPECS: Record<VehicleKind, Spec> = {
  jeep: { mass: 1400, half: v3(0.92, 0.5, 1.85), boxY: 0.32, wheelR: 0.55, wheelX: 0.98, front: 1.3, rear: -1.3, wheelY: -0.42, travel: 0.45, accel: 12.5, vmax: 34.4, grip: 1.5, tail: 0.68, steer: 0.55, hind: 0, pull: 0.3, boost: { seconds: 3, top: 1.22 } },
  bike: { mass: 260, half: v3(0.24, 0.42, 0.8), boxY: 0.28, wheelR: 0.42, wheelX: 0.26, front: 0.8, rear: -0.74, wheelY: -0.3, travel: 0.42, accel: 14.5, vmax: 37, grip: 1.55, tail: 0.82, steer: 0.5, hind: 0, pull: 0, boost: { seconds: 1.8, top: 1.45 } },
  buggy: { mass: 950, half: v3(0.85, 0.42, 1.8), boxY: 0.25, wheelR: 0.54, wheelX: 1.08, front: 1.55, rear: -1.35, wheelY: -0.34, travel: 0.55, accel: 12.6, vmax: 34, grip: 1.55, tail: 0.68, steer: 0.55, hind: 0, pull: 0, boost: { seconds: 3, top: 1.22 } },
  truck: { mass: 2700, half: v3(1.1, 0.68, 2.45), boxY: 0.62, wheelR: 0.78, wheelX: 1.25, front: 1.62, rear: -1.62, wheelY: -0.42, travel: 0.55, accel: 10.6, vmax: 31, grip: 1.42, tail: 0.6, steer: 0.5, hind: 0, pull: 0.3, boost: { seconds: 4, top: 1.14 } },
  tanker: { mass: 3500, half: v3(1.12, 0.95, 3.2), boxY: 0.9, wheelR: 0.78, wheelX: 1.25, front: 2.25, rear: -2, wheelY: -0.42, travel: 0.55, accel: 9.8, vmax: 29.7, grip: 1.42, tail: 0.66, steer: 0.55, hind: 0.5, pull: 0.3, boost: { seconds: 6, top: 1.2 } },
};

/**
 * What is different in the car of a race, so that every vehicle can win one. The bike has the highest top speed, the quickest start and the
 * strongest boost, and is wrecked the soonest. The buggy is the second fastest and pays for it in the bends. The heavy ones are slower, and hold the road better instead.
 */
export const RACING: Record<VehicleKind, Spec> = {
  ...SPECS,
  jeep: { ...SPECS.jeep, accel: 15, vmax: 34.2, grip: 1.75 },
  bike: { ...SPECS.bike, accel: 16, vmax: 38, grip: 1.6 },
  buggy: { ...SPECS.buggy, vmax: 35.4, grip: 1.51 },
  truck: { ...SPECS.truck, accel: 12.8, vmax: 34.4, grip: 1.75, boost: { seconds: 5, top: 1.22 } },
  tanker: { ...SPECS.tanker, accel: 10.8, vmax: 32.5, grip: 1.7, boost: { seconds: 6, top: 1.22 } },
};

/**
 * The chopper that people can buy instead of the bike. It has the same engine, weight and tyres, and only its shape is different: it is
 * half as long again, and its wheels are further apart.
 */
const LONG = { half: v3(0.26, 0.42, 1.2), front: 1.21, rear: -1.21 };
export const CHOPPER: Spec = { ...SPECS.bike, ...LONG };
/** The same one in a race. */
export const RACING_CHOPPER: Spec = { ...RACING.bike, ...LONG };
/** Whether a bike has the shape of the chopper. All the others drive like the usual one, and only look different. */
export const isChopper = (frame?: Frame): boolean => frame === 'chopper' || frame === 'black';
export const specOf = (kind: VehicleKind, chopper = false): Spec => (chopper && kind === 'bike' ? CHOPPER : SPECS[kind]);

export interface Controls {
  throttle: number;
  brake: number;
  /** -1 is left and 1 is right. */
  steer: number;
  handbrake: boolean;
  /** They want to use the boost that they have earned. */
  boost?: boolean;
  /** They want to use the special move of their vehicle. The race takes this back, too. */
  move?: boolean;
  /** They want to drop a bomb. The race takes this back as soon as it has seen it. */
  bomb?: boolean;
}

export const GRAVITY = 12;
/** Going backwards: how hard it pulls away, in m/s², and how fast it gets, in m/s. */
const REVERSE = { push: 10, top: 17 };
/** How hard the jets of a bike push it up, in m/s². */
const JET = 8;
/** How long tyres stay wet after water, in seconds. */
const DAMP = 0.25;
/**
 * Tyres that the fire has popped. They hold badly and are a little slower, and new ones are on after `seconds`. The vehicle sinks
 * until the wheels are only `rim` times as high, and `sink` and `rise` say how quickly that comes and goes, in shares a second.
 * When another computer says that tyres are flat or burn, that counts for `told` seconds, or until its next message.
 */
export const FLAT = { seconds: 6, told: 1, grip: 0.55, top: 0.88, rim: 0.8, sink: 2, rise: 0.4 };
/**
 * Chains on the tyres. They bite a little better everywhere, by `more`, and make up for `lack` of the grip that mud, snow or ice takes
 * away. The mud itself stays the same: it slows people down as much as before. `top` is the top speed that is left, also with a boost of their own. Only a strip on the
 * road throws them as far as everybody else, because a jump may follow it. They cut through oil, so that tyres with oil on
 * them still hold `oiled` times as well as on dry ground. Nobody loses so much that they cannot go `least` m/s, or a tanker would fall short of the river jump.
 */
export const CHAINS = { more: 0.05, lack: 0.42, top: 0.88, least: 27.3, oiled: 0.75 };
/** The truck never drives without chains. How it drives everywhere else has them in it already, so they only change what oil does to it. */
export const alwaysChained = (kind: VehicleKind): boolean => kind === 'truck';
/** The dash of the car sets its own wheels on fire all the time, so no fire does anything to them. Solid tyres do not burn either. */
export const fireproof = ({ kind, tyres }: Pick<Vehicle, 'kind' | 'tyres'>): boolean => kind === 'buggy' || tyres === 'solid';
/** Two small rockets leave whoever they hit slower, for `seconds`. `top` is the top speed that is left. */
export const DAZED = { seconds: 2.5, top: 0.7 };
/** The top speed that chains leave a vehicle, compared with normal. */
export const chainedTop = (kind: VehicleKind): number => (alwaysChained(kind) ? 1 : Math.max(CHAINS.top, Math.min(1, CHAINS.least / SPECS[kind].vmax)));
/** The grip with chains on the tyres, for ground that leaves this much without them. */
export const chained = (grip: number): number => grip * (1 + CHAINS.more) + Math.max(0, 1 - grip) * CHAINS.lack;
/** How well tyres with oil on them hold, compared with dry ground. It is a little worse than on ice. */
export const OILED = 0.3;
/** How well tyres hold on ground that leaves them `ground`, with whatever is on them. */
export function holdOf(ground: number, v: { oiled: number; flat: number; chained: boolean }): number {
  const wet = v.oiled ? Math.min(ground, v.chained ? CHAINS.oiled : OILED) : ground;
  return v.flat ? wet * FLAT.grip : wet;
}
/** Collision groups: the world, the vehicles, and the thrown riders. Riders pass through vehicles. */
export const G_WORLD = (0x0001 << 16) | 0xffff;
export const G_VEHICLE = (0x0002 << 16) | 0x03d3;
/** The space around the wheels. It is solid to other vehicles only, so it never catches on the ground. */
const G_WHEELS = (0x0010 << 16) | 0x03d2;
/**
 * Four teams can each have a tanker that goes through its own teammates as far as the physics engine knows, and is solid to
 * everybody else. What keeps those apart is up to the rules of the game. Each of these tankers is in a group of its own.
 */
const HAULS = [0x0040, 0x0080, 0x0100, 0x0200] as const;
/** Somebody who has just been put back on the road. They stand on the ground, and everybody else goes through them. */
const G_GHOST = (0x0020 << 16) | 0x0001;
export const G_RAGDOLL = (0x0004 << 16) | 0x0001;
const G_WHEEL_RAY = (0x0008 << 16) | 0x0003;
/** How deep under the ground a wheel still finds it, in metres. */
const SUNK = 0.8;

/**
 * How the back slides out in a bend. The nose turns up to `quick` times as fast as the tyres can turn the way that the
 * vehicle goes, until it points `most` radians into the bend. There the slide holds, and `back` is how fast the nose comes
 * round again once the wheel is straight. The second numbers are with the handbrake. With a foot on the gas, `carry` makes up
 * for most of the speed that sliding sideways costs, in m/s² on dry ground, because a slide should be fun and not a brake.
 * `answer` is the least grip that the nose turns with, compared with dry ground.
 */
const DRIFT = { carry: 8, quick: [2.2, 3], most: [0.42, 0.85], back: 2.4, answer: 0.85 };

/**
 * Going fast. The steering asks for no more than `over` times the turn that the tyres can follow at that speed on dry ground,
 * so the faster somebody goes, the less it does. The second number is with the handbrake. Between the speeds `from` and `to`,
 * in m/s, the back tyres get back up to `hold` of what they lack, so that slides belong to slower bends and to the handbrake.
 */
const CALM = { over: [2, 3.5], from: 14, to: 34, hold: 0.8 };
/**
 * Going slowly, for the tight corners of an arena. The wheels turn `lock` times as far, and with a foot on the gas the back
 * kicks out: the nose turns `kick` times as fast, until it points `most` radians into the bend. The first number is for a
 * vehicle that also pulls with its front wheels and for a bike, and the second for a car that only pulls with its back wheels. The tyres spin meanwhile, which costs
 * up to `spin` of the power, or everybody would be too fast for the corner before they are round it. It leaves the back
 * tyres `tail` of their hold. All of it fades between the speeds `from` and `to`, in m/s, so that nothing changes for
 * somebody who goes fast.
 */
const TIGHT = { lock: 1.4, kick: [1.6, 1.9], most: [0.62, 0.82], spin: 0.3, tail: [0.5, 0.38], from: 13, to: 24 };
/**
 * Gas in a fast bend. The tyres cannot pull and turn as hard as they can at once, so with a foot on the gas and the wheel turned
 * they lose up to `gas` of their hold, and the vehicle runs wide. Lifting or braking brings it back. This begins at the speed
 * `from` and counts in full at `to`, in m/s. A slide at that speed gives back only `carry` of what it costs, unless
 * it is one with the handbrake.
 */
const WIDE = { gas: 0.42, from: 11, to: 24, carry: 0.35 };
/**
 * How much loose ground slows people down, in m/s²: beside a road, so that running wide costs something, and on an arena, which is mostly loose ground. Beside a
 * road it is the same as there up to the speed `from`, so that everybody can get back onto the road, and in full at `to`, in m/s.
 */
const VERGE = { road: 5, arena: 2.2, from: 4, to: 12 };
/**
 * A slide with the handbrake, which the driver has to balance. Turning into the bend makes it deeper, and letting go of the
 * wheel or turning against it makes it narrower. `rate` is how fast, in radians a second, and `mid` is how far the wheel has
 * to be turned to hold it. Deeper than `edge` radians the vehicle comes round by itself, `over` times as fast for each
 * radian, unless the driver turns against it.
 */
const BALANCE = { rate: 1.7, mid: 0.4, edge: 0.95, over: 4 };
/**
 * A bike turns by sliding. There is too little grip on dirt to lean into a bend, so the rider throws the back wheel out, up to
 * `most` radians with the wheel all the way round, and it gets there `quick` times a second. How far the back is out is up to the
 * wheel alone, so a bike never spins round without the handbrake. Gas makes it run wide only `wide` times as much as others.
 * The back tyre keeps `tail` of its hold in a full slide, and `hold` is how firmly the rider keeps the slide where it should be.
 * `upright` is the most that the rider can do against falling over, in rad/s².
 */
const BIKE = { most: 0.72, quick: 5, wide: 0.45, tail: 0.7, hold: 14, upright: 160 };
/**
 * What a slide pays at its end. It counts while the nose points more than `least` radians into the bend, and in full from
 * `full`, at more than `pace` m/s. Once the nose is back within `done` radians, a slide that counted for `worth` seconds or
 * more fills the boost by as much as `seconds` of going up to `top` times as fast, for the driver to use when it suits them. Whoever comes round further than `spun` gets nothing. Neither does whoever slides without going round a
 * bend of at least `bend` radians, or weaving down a straight would be the fastest way along it.
 */
export const EXIT = { least: 0.3, full: 0.65, pace: 10, done: 0.14, worth: 0.45, spun: 1.35, bend: 0.8, seconds: [0.45, 1.1], top: 1.16 };
/**
 * Tilting in the air. Gas lifts the nose and the brake drops it, by so much. After `after` seconds in the air, wheels that
 * come down within `clean` radians of the slope give a short burst. From `rough` radians on, a landing costs speed, and at `worst`
 * it costs `cost` of it.
 */
const TILT = { gas: 0.24, brake: 0.55, hold: 4.5, after: 0.6, clean: 0.13, rough: 0.24, worst: 0.6, cost: 0.3, seconds: 0.5, top: 1.12 };
/**
 * Coming down on the wheels after a jump. The springs can take `soft` m/s on their own. What is faster than that ends when the
 * wheels touch, or the body would dig into the ground and lose its speed there. The most that such a landing counts for as
 * a hit is `most`, which is too little to break anything.
 */
const LANDING = { after: 0.25, soft: 6.5, most: 20 };
/**
 * Flying with the boost on, like a rocket. The jets push by `push` m/s² along the nose, up to the top speed of the boost. The
 * steering turns the nose by `turn` radians a second, in the air and also without the boost. The pedals tilt it up to `tilt` radians,
 * steeply enough to climb. `follow` is how quickly the way that it flies comes round to the nose, in shares a second.
 * Above `ceiling` metres the jets no longer lift.
 */
const ROCKET = { push: 24, turn: 1.9, answer: 6, tilt: 0.7, follow: 2, ceiling: 40 };
/** The pedals that tilt a vehicle in the air to `pitch`, in radians, while it goes up or down at `rise` m/s. */
export function pedalsFor(pitch: number, rise: number): { throttle: number; brake: number } {
  const more = pitch - drop(rise);
  return { throttle: clamp(more / TILT.gas, 0, 1), brake: clamp(-more / TILT.brake, 0, 1) };
}
/** How far the nose follows the way that a vehicle flies, without any pedal. */
const drop = (rise: number): number => clamp(rise / 60, -0.2, 0.1);
export const slowly = (pace: number): number => 1 - clamp((pace - TIGHT.from) / (TIGHT.to - TIGHT.from), 0, 1);
/** How much gas a bot gives while it steers this hard, because full gas would make it run wide. */
export const easing = (steer: number, pace: number): number => 1 - 0.8 * clamp((Math.abs(steer) - 0.3) / 0.4, 0, 1) * (1 - slowly(pace));
/** How fast somebody goes, from 0 for slowly to 1 for flat out. */
export const rush = (pace: number): number => clamp((pace - CALM.from) / (CALM.to - CALM.from), 0, 1);

/**
 * What driving on three wheels is like. The axle drags on a stump that is `stump` times as high as the wheel, and holds the
 * road badly. The top speed is lower, the steering is weaker, and the vehicle pulls towards the missing wheel, in radians a second.
 * A bike without its back wheel scrapes along on its tail, and is slower still: `tail` is its top speed.
 */
const LAME = { stump: 0.6, grip: 0.5, top: 0.92, tail: 0.65, steer: 0.9, pull: 0.17 };
/** What full damage takes at worst: a share of the pull and of the top speed, and how much a bent axle turns the vehicle, in radians a second. Nobody gets too slow for a jump. */
const HARMED = { pull: 0.5, top: 0.08, bend: 0.14 };

export interface Wheel {
  local: V3;
  front: boolean;
  /** How far the wheel hangs below its mount, for drawing. */
  drop: number;
  spin: number;
  ground: boolean;
  /** What small thing it is in, such as a puddle. */
  spot: Puddle | null;
}

/** On an arena: below this much grip a car by its parts puts more of it into getting away, because its wheels spin at once, and the driver feels that. */
const SLICK = 0.7;

export class Vehicle {
  get chopper(): boolean {
    return isChopper(this.frame);
  }

  /** How the power is spread, and how well the back holds. */
  private get driven(): { front: number; rear: number } {
    const own = this.car ? { front: RALLY[this.car].fore, rear: RALLY[this.car].hold } : DRIVEN[this.kind as 'jeep'];
    return this.real ? { ...own, front: this.real.front } : own;
  }

  /** The numbers of its kind, or those of the chopper or of a rally car. */
  get spec(): Spec {
    const plain = this.plain;
    if (!this.real || !this.racing) return plain;
    // It only changes with the car, and everybody asks for it many times in every step.
    if (this.known?.real !== this.real || this.known.top !== this.real.top || this.known.grip !== this.real.grip || this.known.plain !== plain) this.known = { real: this.real, top: this.real.top, grip: this.real.grip, plain, spec: specNow(this.real, plain) };
    return this.known.spec;
  }
  private known: { real: Real; top: number; grip: number; plain: Spec; spec: Spec } | null = null;
  private get plain(): Spec {
    if (this.car) return RALLY[this.car];
    if (!this.racing || !(this.pro || this.ride)) return specOf(this.kind, this.chopper);
    return this.chopper && this.kind === 'bike' ? RACING_CHOPPER : RACING[this.kind];
  }
  readonly body: RAPIER.RigidBody;
  readonly wheels: Wheel[] = [];
  steerAngle = 0;
  /** The same for the back wheels, which only turn on something long. */
  hindAngle = 0;
  /** Speed along the nose. */
  speed = 0;
  grounded = 0;
  airTime = 0;
  /** How hard the last step's collision was, as a change of speed in m/s. */
  impact = 0;
  /** True when that collision came straight from below, with the vehicle the right way up. */
  cleanLanding = false;
  inWater = false;
  inLava = false;
  mud = 0;
  /** How well the ground holds in the weather, compared with dry ground. The race changes it. */
  sky = 1;
  sliding = 0;
  /** How high the lava is at a place. The race changes it where the lava rises and falls. */
  lavaAt: (x: number, z: number) => number = (x, z) => this.track.lavaAt(x, z);
  /** False once the driver has been thrown out. */
  crewed = true;
  /** The add-ons that its driver has picked. */
  fit: Fit = {};
  /** What is on the tyres, as far as the driver of this vehicle can choose. */
  get tyres(): Fit['tyres'] {
    return alwaysChained(this.kind) ? undefined : this.fit.tyres;
  }
  /** There are chains on its tyres. */
  get chained(): boolean {
    return this.tyres === 'chained' || alwaysChained(this.kind);
  }
  /** How hot the engine is from boosting without any boost left, from 0 to 1. Only an engine that can do that gets hot. */
  heat = 0;
  /** Seconds that the engine is still off, because it got too hot. */
  stalled = 0;
  /** How little boost has to be left for a bot to go on with it. Whoever can boost without any stops before the engine gets too hot. */
  get dregs(): number {
    return this.fit.engine === 'redline' && this.heat < 0.65 ? -1 : 0;
  }
  /** Seconds that it is still slower, because small rockets have hit it. */
  dazed = 0;
  /** The wheels that have come off, with one bit for each. */
  lost = 0;
  /** Only with full damage: how much of its pull a broken engine has lost, and how bent the front axle is, to its left above 0. `calm` is how long ago it last got worse, in seconds. */
  harm = { engine: 0, bent: 0, calm: 0 };
  /** What is left of each of these when the parts of the car wear out (`wear.ts`), from 0 to 1. It stays when the car is put back on the road. */
  readonly worn = { pull: 1, top: 1, brake: 1, grip: 1, springs: 1 };
  /** How hard the engine pulls and how fast it goes at most, compared with normal. In a race it is the same for everybody. */
  boost = 1;
  /** How well its tyres hold, compared with normal. */
  holds = 1;
  /** How fast the rules of the game let it go, with a boost or without, compared with normal. */
  limit = 1;
  /** They are on an arena. Those are steeper and icier than any road, and nobody has a run-up there, so the cars get away from a stand better. */
  arena = false;
  /** Seconds of speed left from a boost strip. */
  nitro = 0;
  /** The top speed that the last strip allows, compared with normal. */
  nitroTop = 1;
  /** Seconds that a double strip still counts. Whatever it gives this vehicle, the flame is golden. */
  double = 0;
  /** Seconds that the jets of a bike still push. */
  jet = 0;
  /** Seconds that the tyres still burn from driving through fire. They hold as well as ever until they pop. */
  scorched = 0;
  /** Whose fire that is, as the number of a racer. */
  burntBy = 0;
  /** Seconds that the tyres are still too wet to catch fire or to pick up oil. */
  damp = 0;
  /** Seconds that the tyres are still flat, because the fire has popped them. */
  flat = 0;
  /** Water has just put out the fire on the tyres. The special moves take this back once they have told everybody. */
  doused = false;
  /** How high the wheels are, compared with normal. */
  round = 1;
  /** Seconds that there is still oil on the tyres. */
  oiled = 0;
  /** The boost that the driver earned is on. */
  lit = false;
  /** Their own boost is a golden one. */
  golden = false;
  up = v3(0, 1, 0);
  fwd = v3(0, 0, 1);
  /** The speed that the last step should end with, which is the speed just before a collision. */
  expected = v3();
  /** How the last step changed the speed, beyond our own forces. `impact` is how much that was. */
  hit = v3();
  /** What the driver has just earned something for, in this step. */
  won: 'exit' | 'landing' | null = null;
  /** How much of a full boost the end of that slide is worth. */
  gain = 0;
  /** How hard the wheels came down in this step, in m/s. */
  private thump = 0;
  /** For how many seconds the slide of this moment counts. */
  private slid = 0;
  /** How far the way that it goes has turned since the last slide began, in radians, and where it went a step ago. */
  bent = 0;
  private headed: number | null = null;
  /** How far the driver turns the wheel, from -1 for left to 1 for right. */
  private asked = 0;
  /** How far the nose points to the left of the way that the vehicle goes, in radians. */
  askew = 0;
  /** Another way to steer. Only the test yard sets it. */
  feel: Feel | null = null;
  /** How somebody rides a bike, on the tyres of Rally Pro. Without it, a bike goes in a simpler way, which only the test yard still has. */
  ride: Thrown | null = null;
  /** Rally Pro: the tyres alone decide. It is how everybody drives cars, bots as well. The other way is only for the test yard. */
  get pro(): boolean {
    return this.tyred;
  }
  set pro(on: boolean) {
    // The wheels turn as fast as it goes now, and not as they did when somebody last drove this way.
    if (on && !this.tyred) this.wind(this.speed);
    this.tyred = on;
  }
  private tyred = false;
  /** The boost works in the air as well, and the wheel steers there. Only the test yard turns this on. */
  rocket = false;
  /** For `ride`: how far the rider leans to the left, from -1 to 1, and how far the back should be out, in radians. */
  private lean = 0;
  private swing = 0;
  /** Whether it has the numbers of `RACING`. The games in an arena do without them. */
  racing = false;
  /** What a slide is like. It counts for `pro` only. */
  slide: Slide = SLIDES.today;
  /** How much of `slide.thrown` counts, from 0 to 1, and how much longer the throw itself goes on, in seconds. */
  thrown = 0;
  throwing = 0;
  /** The slide with that in it. */
  private way: Slide = SLIDES.today;
  /** A car by its horsepower, its weight and its tyres. It counts for `pro` only, and only the drift yard sets it. */
  real: Real | null = null;
  /** How heavy the car feels. It counts for `pro` only. */
  get weight(): Weight {
    return this.weighs;
  }
  set weight(to: Weight) {
    this.weighs = to;
    this.body.setGravityScale(to.fall, true);
    this.shell.setMassProperties(...this.balance());
    // Otherwise the body would only know at the next step.
    this.body.recomputeMassPropertiesFromColliders();
  }
  private weighs = weigh();
  private readonly shell: RAPIER.Collider;
  /** The space around the wheels. A bike has none. */
  private readonly skirt: RAPIER.Collider | null = null;
  /** Other vehicles go through this one, because it has only just been put back on the road. */
  get ghost(): boolean {
    return this.faint;
  }
  set ghost(on: boolean) {
    if (on === this.faint) return;
    this.faint = on;
    this.sort();
  }
  private faint = false;
  /** Nothing moves it from its place or turns it, neither a slope nor a push, as before the start. Only its springs still work. */
  get still(): boolean {
    return this.stuck;
  }
  set still(on: boolean) {
    if (on) {
      // Should two of them ever touch, they may not push each other up into the air either.
      this.body.setLinvel(v3(0, Math.min(0, this.body.linvel().y), 0), true);
      this.wind(0);
    }
    if (on === this.stuck) return;
    this.stuck = on;
    this.body.setEnabledTranslations(!on, true, !on, true);
    this.body.setEnabledRotations(true, !on, true, true);
  }
  private stuck = false;
  /** The team that it plays for, and whether it is the tanker of that team, which `HAULS` explains. */
  join(team: number, hauls: boolean): void {
    this.crew = { bit: HAULS[team], hauls };
    this.sort();
  }
  private crew: { bit: number; hauls: boolean } | null = null;

  private sort(): void {
    const { crew } = this;
    const own = (groups: number): number => (!crew ? groups : crew.hauls ? (crew.bit << 16) | (groups & 0xffff) : groups & ~crew.bit);
    this.shell.setCollisionGroups(this.faint ? G_GHOST : own(G_VEHICLE));
    this.skirt?.setCollisionGroups(this.faint ? 0 : own(G_WHEELS));
  }
  /** For `pro`: how fast the rim of each wheel goes, in m/s, and how far the feet are on the pedals. */
  private readonly rims = [0, 0, 0, 0];
  /** How much faster than the ground each wheel turns, in km/h. */
  get spinning(): number[] {
    return this.rims.map((rim) => (rim - this.speed) * 3.6);
  }
  private gas = 0;
  /** The speed along its nose a step ago. */
  private before = 0;
  private stop = 0;
  /** The brake becomes the gas of the reverse gear once the car has stood still, until there is gas again. */
  private reverse = false;
  /** For `feel`: how fast the way that it goes turns, in radians a second, where it went a step ago, and where the wheel was lately. */
  bending = 0;
  private went: number | null = null;
  private lately = 0;

  constructor(
    private readonly R: typeof RAPIER,
    private readonly world: RAPIER.World,
    private readonly track: Track,
    readonly kind: VehicleKind,
    pos: V3,
    yaw: number,
    /** The bike that its driver has instead of the usual one. It counts only while they are on a bike, but they keep it for when they are on one again. */
    readonly frame?: Frame,
    /** The rally car that it is. Only the race of a rally sets it. */
    readonly car?: RallyCar,
  ) {
    const s = this.spec;
    this.body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation(yawQ(yaw))
        .setAngularDamping(kind === 'bike' ? 2.2 : 1.1)
        .setLinearDamping(0.02)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    this.shell = world.createCollider(
      R.ColliderDesc.roundCuboid(s.half.x - 0.12, s.half.y - 0.12, s.half.z - 0.12, 0.12)
        .setTranslation(0, s.boxY, 0)
        .setFriction(0.25)
        .setRestitution(0.15)
        .setCollisionGroups(G_VEHICLE)
        .setMassProperties(...this.balance()),
      this.body,
    );
    if (kind !== 'bike') {
      this.skirt = world.createCollider(
        R.ColliderDesc.cuboid(s.wheelX + 0.16, s.wheelR * 0.72, (s.front - s.rear) / 2 + s.wheelR * 0.85)
          .setTranslation(0, s.wheelY + 0.1, (s.front + s.rear) / 2)
          .setDensity(0)
          .setFriction(0.2)
          .setRestitution(0.15)
          .setCollisionGroups(G_WHEELS),
        this.body,
      );
    }
    for (const front of [true, false]) {
      for (const side of [1, -1]) {
        this.wheels.push({ local: v3(side * s.wheelX, s.wheelY, front ? s.front : s.rear), front, drop: 0, spin: 0, ground: false, spot: null });
      }
    }
  }

  /** Spreads the mass over the body, which decides how hard it is to turn. */
  private balance(): [mass: number, middle: V3, inertia: V3, frame: Q4] {
    const { mass, half } = this.spec;
    const [w, h, l, m] = [half.x * 2, half.y * 2, half.z * 2, mass / 12];
    return [
      mass,
      // A truck and a tanker are tall, so their weight sits lower. Otherwise they roll over in every fast bend.
      v3(0, { bike: 0, jeep: -0.12, buggy: -0.12, truck: -0.4, tanker: -0.75 }[this.kind], 0),
      // Most of the oil lies near the middle, or the tanker would hardly turn at all. The chopper turns as easily as the shorter bike.
      v3(m * (h * h + l * l) * 1.3, m * (w * w + l * l) * (this.chopper && this.kind === 'bike' ? 0.5 : this.kind === 'tanker' ? 0.8 : 1.15) * this.weighs.inertia, m * (w * w + h * h) * 1.9),
      { x: 0, y: 0, z: 0, w: 1 },
    ];
  }

  /** How much faster than normal their own boost makes them. A light car, as in the test yard, would fly past every landing with all of a golden one. */
  private get ownTop(): number {
    const { top } = this.spec.boost;
    if (!this.golden) return top;
    return this.kind !== 'bike' && this.weighs.fall <= 1 ? Math.max(top, DOUBLE.light) : Math.max(DOUBLE.top, top + GOLD.more);
  }

  /** The strongest kind of boost is on, which burns gold. */
  get blazing(): boolean {
    return (this.lit && this.golden) || this.double > 0 || (this.nitro > 0 && isDouble(this.nitroTop));
  }

  /** Any boost is on, from a strip or from the driver. */
  get boosting(): boolean {
    return this.lit || this.nitro > 0;
  }

  get pos(): V3 {
    return this.body.translation();
  }

  get rot(): Q4 {
    return this.body.rotation();
  }

  place(pos: V3, yaw: number, speed: number): void {
    this.body.setTranslation(pos, true);
    this.body.setRotation(yawQ(yaw), true);
    this.body.setLinvel(v3(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed), true);
    this.body.setAngvel(v3(), true);
    this.expected = this.body.linvel();
    this.steerAngle = this.hindAngle = 0;
    this.airTime = 0;
    this.nitro = this.double = this.jet = this.scorched = this.oiled = this.flat = this.damp = this.heat = this.stalled = this.dazed = 0;
    this.round = 1;
    [this.slid, this.headed] = [0, null];
    [this.bending, this.went, this.lately] = [0, null, 0];
    this.wind(speed);
    this.lean = this.swing = 0;
    this.lit = false;
    this.impact = 0;
    this.crewed = true;
    this.lost = 0;
    this.harm = { engine: 0, bent: 0, calm: 0 };
  }

  /** Water washes the oil off the tyres, and puts out any fire. */
  douse(): void {
    if (this.scorched) this.doused = true;
    this.damp = DAMP;
    this.oiled = this.scorched = 0;
  }

  /** For `pro`: sets all wheels turning at this speed, with no foot on a pedal. */
  private wind(speed: number): void {
    this.rims.fill(speed);
    this.before = speed;
    this.gas = this.stop = 0;
    this.reverse = false;
  }

  /** Runs before the physics step and turns the controls into forces. */
  step(dt: number, c: Controls): void {
    const { spec, body, R } = this;
    const s = spec;
    const pos = body.translation();
    const q = body.rotation();
    const vel = body.linvel();
    const ang = body.angvel();
    const up = (this.up = rotate(q, v3(0, 1, 0)));
    const fwd = (this.fwd = rotate(q, v3(0, 0, 1)));
    const left = rotate(q, v3(1, 0, 0));
    this.speed = dot(vel, fwd);
    const bike = this.kind === 'bike';
    const floor = pos.y + s.wheelY - s.wheelR;
    const lava = this.lavaAt(pos.x, pos.z);
    this.inLava = floor < lava - 0.1 && this.track.heightAt(pos.x, pos.z) < lava;
    let ctl: Controls = this.crewed && !this.inLava ? c : { throttle: 0, brake: 0, steer: 0, handbrake: false };
    const { feel } = this;
    // Whoever looks far to the side brakes a little without noticing, so that the vehicle comes round.
    if (feel?.name === 'look' && this.speed > 12) ctl = { ...ctl, throttle: ctl.throttle * (1 - 0.35 * Math.abs(ctl.steer)), brake: Math.max(ctl.brake, 0.12 * Math.abs(ctl.steer)) };

    // Less steering at speed, so that a tap on a keyboard does not spin the vehicle round. Going sideways counts as speed too.
    // Otherwise the steering would get sharper the further a slide goes, and whoever brakes in a bend would end up backwards.
    const pace = Math.hypot(vel.x, vel.z);
    // A bike is so short that the same angle turns it more, but it hardly slides.
    const long = bike ? 3.4 : s.front - s.rear;
    const most = Math.atan((CALM.over[ctl.handbrake ? 1 : 0] * s.grip * GRAVITY * long) / Math.max(pace, 1) ** 2);
    const maxSteer = Math.min(most, (s.steer * (1 + (TIGHT.lock - 1) * slowly(pace) * (1 - ctl.brake))) / (1 + (pace / 17) ** 1.6)) * (this.crewed && this.lost ? LAME.steer : 1);
    this.asked = ctl.steer;
    const target = -ctl.steer * maxSteer;
    // A bike that somebody rides runs on the same tyres.
    const ridden = bike && this.crewed ? this.ride : null;
    if (ridden) this.throwOut(ridden, ctl, pace, dt);
    const ride = ridden && this.thrown > 0.5 ? ridden.thrown ?? ridden : ridden;
    const pro = this.pro || !!ride;
    const { weight, driven, real } = this;
    const gravity = GRAVITY * weight.fall;
    if (pro) {
      // A crash, or news from another computer, changed its speed at once. The wheels go along with that.
      if (Math.abs(this.speed - this.before) > 3) this.rims.fill(this.speed);
      this.before = this.speed;
      // A rider who brakes lets go of the gas, even with both keys down. It takes the same hand.
      const gas = ride ? ctl.throttle * (1 - ctl.brake) : ctl.throttle;
      this.gas += clamp(gas - this.gas, -PRO.foot[0] * dt, PRO.foot[0] * dt);
      this.stop += clamp(ctl.brake - this.stop, -PRO.foot[1] * dt, PRO.foot[1] * dt);
    }
    if (pro && !ride) {
      this.throwOut(this.slide, ctl, pace, dt);
      this.way = this.slide.thrown ? between(this.slide, this.slide.thrown, this.thrown) : this.slide;
      const slide = this.speed > 3 ? -Math.atan2(dot(vel, left), this.speed) * clamp((pace - 4) / 4, 0, 1) : 0;
      const lock = lerp(PRO.lock[0], PRO.lock[1], clamp(pace / PRO.fast, 0, 1)) * (this.lost ? LAME.steer : 1) * (real ? real.lock / PRO.lock[0] : this.car ? RALLY[this.car].lock : 1);
      const hand = weight.hand * this.way.hand * dt;
      this.steerAngle += clamp(clamp(-ctl.steer * lock - slide * (real?.counter ?? PRO.help), -0.7, 0.7) - this.steerAngle, -hand, hand);
    } else if (!ride) this.steerAngle += clamp(target - this.steerAngle, -3.2 * dt, 3.2 * dt);

    this.hindAngle = -this.steerAngle * s.hind * slowly(pace);

    const depth = WATER_Y - floor;
    this.inWater = !this.track.map.lava && depth > 0.15 && this.track.heightAt(pos.x, pos.z) < WATER_Y && !this.track.drops(pos.x, pos.z);
    const verge = this.track.map.arena ? VERGE.arena : lerp(VERGE.arena, VERGE.road, clamp((pace - VERGE.from) / (VERGE.to - VERGE.from), 0, 1));
    const deck = this.track.deckAt(pos.x, pos.y, pos.z) !== null;
    const road = deck ? 1 : this.track.maskAt(pos.x, pos.z, 0);
    this.mud = deck ? 0 : this.track.maskAt(pos.x, pos.z, 1);
    const under = this.track.tyresAt(pos.x, pos.y, pos.z, !!this.real);
    const ground = (this.track.landGrip?.(pos.x, pos.z, !!this.real) ?? 1) * under.grip * this.sky;
    if (this.inWater) this.douse();
    const hold = holdOf(ground, this);
    const swift = clamp((pace - WIDE.from) / (WIDE.to - WIDE.from), 0, 1);
    const wide = 1 - WIDE.gas * (feel ? feel.wide : bike ? BIKE.wide : 1) * ctl.throttle * clamp(Math.abs(this.steerAngle) / maxSteer, 0, 1) * swift;
    const lies = real ? this.track.holdOn?.(pos.x, pos.y, pos.z) ?? null : null;
    /** A car by its parts finds mud as one of the surfaces. For the others it takes some grip away, and holds the wheels back. */
    const mire = real ? 0 : this.mud;
    const soft = 1 - mire * 0.14 - (this.inWater ? 0.12 : 0);
    const { tyres: shoes } = this;
    /** How slippery it is for soft tyres, from 0 for dry ground to 1. */
    const slick = clamp((1 - soft * ground) / SOFT.from, 0, 1);
    const dry = (shoes === 'chained' ? chained(soft * ground) : soft * ground) * (shoes === 'solid' ? SOLID.grip : shoes === 'soft' ? lerp(SOFT.grip, 1 - SOFT.lack, slick) : 1);
    const { worn } = this;
    const strong = s.accel * (this.fit.body === 'ram' ? RAM_PLATE.pull : this.fit.body === 'jack' ? JACK.pull : 1) * (shoes === 'soft' ? lerp(SOFT.pull, 1, slick) : 1) * (1 - this.harm.engine * HARMED.pull) * worn.pull;
    const bare = !this.oiled ? dry : this.chained ? Math.min(dry, CHAINS.oiled) : soft * Math.min(ground, OILED);
    const gripMul = bare * (feel?.grip ?? 1) * (this.flat ? FLAT.grip : 1) * (ctl.handbrake || pro ? 1 : wide) * worn.grip * this.holds;

    const slip = slipOn(hold, mire, this.oiled || !pro ? undefined : lies ?? (real ? undefined : this.track.groundOn?.(pos.x, pos.y, pos.z)?.slip));
    const traction = real ? Math.max(real.traction, lies?.help ?? 0) : undefined;
    if (real && pro) slip.keep = clamp(slip.keep * real.keep / 0.85, 0.2, 1);
    let riding: Riding | null = null;
    if (ride) {
      Object.assign(slip, { peak: slip.peak * RIDER.peak, slow: RIDER.slow });
      this.lean += (-ctl.steer - this.lean) * Math.min(1, ride.quick * dt);
      const push = this.pushing(ride, ctl);
      // A bike in the air has nothing to slide on, and one that came down with a slide wound up would go right round.
      const wish = this.speed > 0 && this.airTime < 0.1 ? swung(ride, this.lean, push, ctl.handbrake, pace, slip.peak) : 0;
      this.swing += (wish - this.swing) * Math.min(1, (wish * this.swing >= 0 && Math.abs(wish) > Math.abs(this.swing) ? RIDER.out : ride.settle) * dt);
      const [across, turning] = [dot(vel, left), dot(ang, up)];
      const ahead = Math.max(this.speed, 1);
      const most = s.grip * Math.max(0.05, (real ? gripOf(real, s.grip) : ride.grip * RIDER.hold) * gripMul) * GRAVITY;
      riding = {
        lean: this.lean, swing: this.swing, askew: -Math.atan2(across, ahead), way: Math.atan2(across + turning * s.front, ahead),
        extra: turning - this.bending, pace: Math.max(0, this.speed), back: this.speed < -1, hold: most, peak: slip.peak,
        // The rider stands more upright than the slope, by the 0.6 further down.
        slope: this.grounded ? (left.y * 1.6 * gravity) / most : 0,
      };
      this.steerAngle += clamp(bars(ride, riding) - this.steerAngle, -RIDER.arms * dt, RIDER.arms * dt);
    }

    const perWheel = s.mass / 4;
    /** How hard the springs are, for a kilogram. */
    const spring = 105 * (real?.stiff ?? 1);
    const k = perWheel * spring;
    const damp = weight.damp.map((d) => perWheel * 2 * d * Math.sqrt(spring) * worn.springs);
    /** How well the tyres of a bike hold, compared with those of a car. */
    const held = ride ? (real ? gripOf(real, s.grip) : ride.grip * RIDER.hold) : 1;
    const lame = this.crewed && !!this.lost;
    const limp = (lame ? (bike ? LAME.tail : LAME.top) : 1) * (this.flat ? FLAT.top : 1) * (this.dazed ? DAZED.top : 1) * (this.heat && !this.lit ? REDLINE.top : 1) * (1 - this.harm.engine * HARMED.top) * worn.top;
    const sag = gravity / spring;
    this.nitro = Math.max(0, this.nitro - dt);
    this.double = Math.max(0, this.double - dt);
    this.scorched = Math.max(0, this.scorched - dt);
    this.oiled = Math.max(0, this.oiled - dt);
    this.flat = Math.max(0, this.flat - dt);
    this.damp = Math.max(0, this.damp - dt);
    this.dazed = Math.max(0, this.dazed - dt);
    this.round = this.flat ? Math.max(FLAT.rim, this.round - FLAT.sink * dt) : Math.min(1, this.round + FLAT.rise * dt);
    if (this.jet) {
      this.jet = Math.max(0, this.jet - dt);
      body.applyImpulse(v3(0, s.mass * JET * weight.fall * dt, 0), true);
    }
    // The two kinds do not add up, so nobody flies further than the strips allow.
    const own = this.lit ? this.ownTop * (this.chained ? chainedTop(this.kind) : 1) : 0;
    const fast = Math.max(own, this.nitro > 0 ? this.nitroTop : 0) * this.limit;
    const shove = BOOST.push * (this.blazing && isDouble(fast) ? DOUBLE.push : 1);
    // The back only lets go while the driver turns hard. Otherwise the vehicle would go on turning after a tap.
    const loose = 1 - (1 - s.tail) * (1 - CALM.hold * rush(pace)) * clamp((Math.abs(this.steerAngle) / maxSteer - 0.35) / 0.5, 0, 1);
    const spin = 1 - TIGHT.spin * slowly(pace) * clamp(Math.abs(this.steerAngle) / maxSteer, 0, 1);
    // Going fast, the power is spread evenly, or whoever keeps a foot on the gas would run wide in every bend.
    const slow = lame ? 0 : slowly(pace);
    const front = 0.5 + (s.pull - 0.5) * slow;
    const kicked = 1 - (1 - TIGHT.tail[this.wild]) * slow * ctl.throttle * clamp(Math.abs(this.steerAngle) / maxSteer, 0, 1);
    /** What is left of the top speed. */
    const spared = this.limit * (this.chained ? chainedTop(this.kind) : 1) * under.top * limp;
    const top = s.vmax * this.boost * (1 - this.mud * 0.12) * spared;
    // The weight of a bike sits above its origin. The others count from the origin, and are tuned to that.
    const heart = ride ? body.worldCom() : pos;
    const high = ride ? Math.min(0.5, RIDER.high * ride.weight) : 0;
    this.grounded = 0;
    this.sliding = 0;
    let normal = v3();
    const middle = under.grip;
    /** The wheels of Rally Pro, and what is needed to push where they touch the ground. */
    const turning: Turning[] = this.wheels.map((w, i) => ({ front: w.front, along: 0, across: 0, most: 0, rim: this.rims[i] }));
    const touching: { i: number; f: V3; side: V3; at: V3; drag: number }[] = [];

    for (const [i, w] of this.wheels.entries()) {
      const gone = !!(this.lost & (1 << i));
      if (gone && !this.crewed) {
        // A wreck lies on its belly.
        w.ground = false;
        continue;
      }
      const full = s.travel + s.wheelR * (gone ? LAME.stump : this.round);
      const mount = add(pos, rotate(q, v3(w.local.x, w.local.y + s.travel - sag, w.local.z)));
      const below = (from: V3, far: number): ReturnType<RAPIER.World['castRayAndGetNormal']> => this.world.castRayAndGetNormal(
        new R.Ray(from, mul(up, -1)), far, true, undefined, G_WHEEL_RAY, undefined, body,
      );
      // A whole wheel can be under the ground when the body leans on its edge. It pushes up as hard as it can then, or the vehicle would stay like that.
      const under = below(mount, full);
      const hit = under ?? (!bike && up.y > 0.3 ? below(add(mount, mul(up, SUNK)), SUNK) : null);
      w.ground = false;
      w.spot = null;
      if (!hit || dot(hit.normal, up) < 0.2) {
        w.drop += (s.travel - w.drop) * Math.min(1, dt * 10);
        w.spin += ((pro ? this.rims[i] : this.speed) / s.wheelR) * dt;
        continue;
      }
      const dist = under ? under.timeOfImpact : 0;
      w.drop = Math.max(0, dist - s.wheelR * (gone ? 1 : this.round));
      w.ground = true;
      this.grounded++;
      const n = hit.normal;
      normal = add(normal, n);
      const contact = add(mount, mul(up, -dist));
      const arm = sub(contact, heart);
      const pv = add(vel, cross(ang, arm));
      // The ground itself decides how fast a spring closes. Measured along the body, a bike with its nose up would count its own speed and lift off.
      const closing = ride ? dot(pv, n) / dot(up, n) : dot(pv, up);
      const load = clamp(k * (full - dist) - damp[closing < 0 ? 0 : 1] * closing, 0, perWheel * 75);
      body.applyImpulseAtPoint(mul(up, load * dt), contact, true);

      const a = w.front ? this.steerAngle : this.hindAngle;
      let f = add(mul(fwd, Math.cos(a)), mul(left, Math.sin(a)));
      f = norm(sub(f, mul(n, dot(f, n))));
      const side = cross(n, f);
      const vf = dot(pv, f);
      const vs = dot(pv, side);
      w.spin += ((pro ? this.rims[i] : vf) / s.wheelR) * dt;
      if (pro) {
        const share = load / (perWheel * gravity);
        // A real tyre holds as well as the ground right under it, and not under the middle of the car.
        w.spot = this.track.patchAt?.(contact.x, contact.y, contact.z, !!real) ?? null;
        let there = real && !this.oiled ? this.track.tyresAt(contact.x, contact.y, contact.z, true).grip / middle : 1;
        if (w.spot) there = Math.min(there, w.spot.grip / Math.max(hold, 0.01));
        const heavy = real ? (this.track.holdOn?.(contact.x, contact.y, contact.z)?.drag ?? 0) * Math.min(1, pace / 10) : 0;
        const most = ((s.grip * (ride ? held : PRO.grip * weight.grip * this.way.grip)) / weight.fall) * (1 + PRO.still * clamp(1 - pace / PRO.slow, 0, 1)) * gripMul * (gone ? PRO.limp : 1) * (w.front ? (ride ? 1 : this.way.bite) : ride ? rear(ride, this.swing, this.pushing(ride, ctl), this.lean, weight.grip) : driven.rear * tail(this.way, Math.abs(ctl.steer), this.gas)) * load * clamp(1 - PRO.heavy * (share - 1), 0.6, 1.1) * there;
        Object.assign(turning[i], { along: vf, across: vs, most });
        touching.push({ i, f, side, at: add(contact, mul(up, ride ? -dot(arm, up) - high : -dot(arm, up) * weight.raise)), drag: clamp(vf, -1, 1) * (0.25 + (1 - road) * verge * hold + mire * 0.7 + heavy + (w.spot ? w.spot.drag * Math.min(1, pace / 10) : 0)) * perWheel });
        this.sliding = Math.max(this.sliding, clamp((Math.hypot(vs, this.rims[i] - vf) - 2) / 7, 0, 1));
        continue;
      }

      let mu = s.grip * gripMul * (gone ? LAME.grip : 1);
      if (!w.front) mu *= ctl.handbrake ? s.tail * 0.65 : feel ? feel.tail : bike ? 1 - (1 - BIKE.tail) * Math.abs(ctl.steer) : loose * kicked;
      const limit = mu * Math.max(load, perWheel * 4) * dt;
      let drive = 0;
      const share = 2 * (w.front ? front : 1 - front);
      if (ctl.throttle > 0 && !gone) {
        drive = share * spin * ctl.throttle * strong * this.boost * Math.max(0, 1 - Math.max(0, vf / top) ** 3);
      }
      if (fast && vf > 0 && !gone) drive += share * shove * clamp((s.vmax * fast * limp - vf) / 4, 0, 1);
      if (ctl.brake > 0) drive -= vf > 0.8 ? ctl.brake * (this.car ? RALLY[this.car].brake : 15) * worn.brake : ctl.brake * REVERSE.push * Math.max(0, 1 + vf / REVERSE.top);
      if (ctl.throttle === 0 && ctl.brake === 0) drive -= clamp(vf * 0.5, -1.6, 1.6);
      drive -= clamp(vf, -1, 1) * (0.25 + (1 - road) * verge + this.mud * 0.7);
      let jf = drive * perWheel * dt;
      let js = -vs * perWheel * 0.42;
      const total = Math.hypot(jf, js);
      if (total > limit) {
        // Keep most of the drive when the tyres let go, so that a slide feels lively instead of dead.
        js *= limit / total;
        jf *= Math.max(limit / total, 0.6);
        this.sliding = Math.max(this.sliding, clamp(Math.abs(vs) / 5, 0, 1));
      }
      // Pushing sideways nearer the centre of mass stops the vehicle rolling over in every bend. A rider balances all of it,
      // or a bike that lands in a bend would be flat on its side at once.
      const at = add(contact, mul(up, -dot(arm, up) * (bike ? 1 : 0.9)));
      body.applyImpulseAtPoint(add(mul(f, jf), mul(side, js)), at, true);
    }

    if (pro) {
      // The brake is the reverse gear, too, once the car stands.
      if (ctl.throttle > 0 || this.speed > 1) this.reverse = false;
      else if (ctl.brake > 0 && pace < 1) this.reverse = true;
      const back = this.reverse && ctl.brake > 0;
      // The rider holds the gas back before the back wheel spins further than they want.
      const aft = turning.filter((w) => !w.front && w.most);
      const along = aft.reduce((n, w) => n + w.along / aft.length, 0);
      const over = Math.max(slip.slow ?? 4, Math.abs(along));
      const may = riding && aft.length ? hand(riding, aft[0].across / over) : 0;
      const level = ride && real ? 1 - clamp((dot(fwd, norm(normal)) - RIDER.lift * 2) / RIDER.lift, 0, 0.8) : 1;
      const eased = (rim: number): number => level * (may ? lerp(1, clamp((may - (rim - along) / over) / (0.4 * slip.peak), 0, 1), traction ?? 1) : 1);
      // Without gas they pull the clutch once the engine drags at a tyre that slides, or it would take what holds the bend.
      const slips = (rim: number): number => (ride && !back ? 1 - clamp((along - rim) / over / slip.peak * 2, 0, 1) : 1);
      const pull = (rim: number): number => (ride && riding ? geared(ride, riding, rim, pace, real ? 500 : top) : Math.max(0, 1 - Math.max(0, rim / top) ** 3));
      const engine = (rim: number): number => s.mass * ((back ? -this.stop * REVERSE.push * Math.max(0, 1 + rim / REVERSE.top) : this.gas * (lame ? PRO.lame : 1) * (1 - PRO.both * this.stop) * (real ? strong / s.accel * drives(real, rim) * (ride ? pull(rim) : 1) : strong * weight.power * pull(rim)) - (1 - this.gas) ** 3 * PRO.engine * weight.engine * clamp(rim / 3, -1, 1))
        // The boost lets go on the brakes, or it would push against them.
        + (fast && !back ? shove * (1 - this.stop) * clamp(((real ? real.top / 3.6 : s.vmax) * fast * limp - rim) / 4, 0, 1) : 0));
      const drive = (rim: number): number => { const f = engine(rim); return f * (f > 0 ? eased(rim) : slips(rim)); };
      // What a hill takes comes on top of what gets them away on the flat, or nobody could start on a steep one. Only the back wheel of a bike pushes.
      const climbs = real && this.arena ? (Math.max(0, fwd.y) * (ride ? 1.3 : 1) * gravity) / (real.grip * 9.81 * Math.max(0.2, gripMul)) : 0;
      const pushes = roll(dt, turning, {
        mass: perWheel, drive, brake: back ? 0 : this.stop * (ride && riding ? Math.min(RIDER.brake, riding.hold * RIDER.sense) * (1 - RIDER.trail * Math.abs(this.lean)) : this.car ? Math.min(RALLY[this.car].brake, s.grip * weight.grip * GRAVITY * gripMul * BITE) : real?.brake ?? PRO.brake) * worn.brake * s.mass, handbrake: ctl.handbrake,
        ...(real && !fast && !this.inWater ? { launch: [Math.min(1, real.launch / (this.arena ? clamp(gripMul / SLICK, 0.3, 1) : 1) + climbs), clamp(pace / UNDERWAY, 0, 1) ** 1.5] as [number, number] } : {}),
        ...(ride ? { front: 0, rider: RIDER.front } : { front: driven.front, traction }),
      }, { ...slip, peak: slip.peak * weight.peak });
      turning.forEach((w, i) => (this.rims[i] = w.rim));
      if (real && pace > 1) body.applyImpulse(mul(v3(vel.x, 0, vel.z), (-airOf(real, pace, this.limit < 1 ? Math.max(spared, fast) : spared) / pace) * s.mass * dt), true);
      // In the air the pedals tilt the car. The wheels keep up with the ground, or everybody who brakes there would land on locked ones.
      if (!this.grounded) this.rims.fill(this.speed);
      for (const { i, f, side, at, drag } of touching) {
        const across = mul(side, pushes[i][1] * dt);
        body.applyImpulseAtPoint(add(mul(f, (pushes[i][0] - drag) * dt), ride ? v3() : across), at, true);
        // The rider leans against all of the push from the side, so the bike does not fall over.
        if (ride) body.applyImpulseAtPoint(across, add(at, mul(up, high)), true);
      }
    }

    if (this.crewed && !this.grounded && this.airTime > 0.12) {
      if (this.rocket) this.fly(dt, ctl, pos);
      else if (this.fit.body === 'wings') this.glide(dt, ctl);
    }

    this.thump = 0;
    this.won = null;
    this.askew = 0;
    if (this.crewed && this.grounded && this.airTime > TILT.after) this.touchDown(norm(normal));
    if (this.crewed && this.grounded && this.airTime > LANDING.after) {
      const n = norm(normal);
      const now = body.linvel();
      const down = -dot(now, n);
      if (n.y > 0.6 && down > LANDING.soft) {
        this.thump = Math.min(LANDING.most, down);
        body.setLinvel(add(now, mul(n, down - LANDING.soft)), true);
      }
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    const av = body.angvel();
    if (this.crewed) {
      if (bike) {
        // The rider keeps the bike upright.
        const want = this.grounded ? norm(add(norm(normal), v3(0, 0.6, 0))) : v3(0, 1, 0);
        const err = cross(up, want);
        const roll = dot(err, fwd);
        const rollRate = dot(av, fwd);
        const pitch = dot(err, left);
        const pitchRate = dot(av, left);
        let dw = mul(fwd, clamp(roll * 90 - rollRate * 14, -BIKE.upright, BIKE.upright) * dt);
        if (!this.grounded) {
          const lean = this.tilt(vel.y, ctl) * 40;
          dw = add(dw, mul(left, (pitch * 40 - pitchRate * 11 - lean) * dt));
        } else {
          dw = add(dw, mul(left, clamp(pitch * 14 - pitchRate * 3, -20, 20) * dt));
          // A strong engine lifts the front wheel. The rider then gets their weight forward, so it comes up a little and never goes over.
          const nose = dot(fwd, norm(normal));
          if (real && nose > RIDER.lift) dw = add(dw, mul(left, clamp(dot(cross(up, norm(normal)), left) * RIDER.forward - pitchRate * RIDER.steady, -RIDER.press, RIDER.press) * clamp((nose - RIDER.lift) / RIDER.lift, 0, 1) * dt));
        }
        body.setAngvel(add(body.angvel(), dw), true);
      } else if (!this.grounded && this.airTime > 0.12) {
        // In the air a car slowly levels itself, and the steering turns it a little.
        const tilt = this.tilt(vel.y, ctl);
        const flat = Math.hypot(fwd.x, fwd.z) || 1;
        const nose = Math.asin(clamp(fwd.y, -1, 1));
        const err = add(mul(fwd, dot(cross(up, v3(0, 1, 0)), fwd)), mul(v3(fwd.z / flat, 0, -fwd.x / flat), (nose - tilt) * TILT.hold / 3.2));
        body.setAngvel(add(av, mul(sub(mul(err, 3.2), mul(av, 0.9)), dt)), true);
      }
      if (pro && this.grounded >= 2) {
        const now = body.linvel();
        this.askew = -Math.atan2(dot(now, left), this.speed);
        // A little help against spinning round, which a big slide overcomes.
        const turning = dot(body.angvel(), up);
        let ease = ((this.follow(now, pace, dt) - turning) * (ride ? RIDER.calm : PRO.calm * (real?.calm ?? 1)) + turning * (ride ? RIDER.free : PRO.free)) * clamp((pace - 5) / 5, 0, 1);
        if (!ride && this.speed > -pace * 0.5) ease = this.slip(ctl, vel, pace, turning, ease, Math.min(strong * weight.power * Math.max(0, 1 - (pace / top) ** 3), s.grip * weight.grip * gripMul * GRAVITY), Math.min(1, gripMul), dt);
        body.setAngvel(add(body.angvel(), mul(up, (ease + this.pull() * PRO.pull * Math.min(1, gripMul)) * dt)), true);
        if (ride && ride.nose < FREE && this.speed > 0) {
          const wanted = Math.abs(this.swing) > Math.abs(this.lean) * RIDER.slip ? this.swing : this.lean * RIDER.slip;
          const beside = this.bending + clamp((wanted - this.askew) * RIDER.correct, -ride.nose, ride.nose);
          // Once they no longer steer, the nose can stay where it points, and the way that the bike goes comes round to it.
          const steady = ride.follow * (1 - clamp(Math.abs(this.lean) * 2, 0, 1)) * clamp(Math.abs(this.askew) / 0.1, 0, 1);
          // The rider then goes along with the slide as it is, and does not steer it back.
          this.swing = lerp(this.swing, this.askew, steady);
          const spin = dot(body.angvel(), up);
          body.setAngvel(add(body.angvel(), mul(up, (lerp(beside, 0, steady) - spin) * Math.min(1, lerp(RIDER.firm, RIDER.still, steady) * dt) * clamp((pace - 5) / 5, 0, 1))), true);
        }
        this.slideOut(Math.abs(this.askew), pace, dt);
      } else if (this.grounded >= 2) {
        // A gentle push towards the turn that the driver asked for.
        const wanted = (feel ? this.felt(feel, ctl, pace, hold, long, dt) : this.turn(ctl.handbrake, ctl.throttle, s.grip * gripMul * GRAVITY, pace)) + this.pull();
        const yawRate = dot(body.angvel(), up);
        const now = body.linvel();
        const fast = Math.hypot(now.x, now.z);
        if (this.speed > 3 && ctl.throttle && fast < s.vmax) {
          const lost = Math.min(0.7, Math.sqrt(Math.max(0, 1 - (this.speed / Math.max(fast, this.speed)) ** 2)));
          body.setLinvel(add(now, mul(v3(now.x, 0, now.z), (DRIFT.carry * (feel ? feel.carry : ctl.handbrake || bike ? 1 : 1 - (1 - WIDE.carry) * swift) * Math.min(1, gripMul) * lost * ctl.throttle * dt) / fast)), true);
        }
        let yaw = yawRate + (wanted - yawRate) * Math.min(1, dt * (feel ? feel.firm : ctl.handbrake ? 3.5 : bike ? BIKE.hold : 5) * Math.max(0.6, hold));
        // Braking takes the hold from the back tyres, and that alone may not spin anybody round. The handbrake may.
        const askew = (this.askew = -Math.atan2(dot(now, left), this.speed));
        if (!feel && !ctl.handbrake && this.speed > 0 && fast > 6 && yaw * askew > 0) yaw *= 1 - clamp((Math.abs(askew) - this.out(ctl.throttle, pace)) / 0.4, 0, 1);
        body.setAngvel(add(body.angvel(), mul(up, yaw - yawRate)), true);
        this.slideOut(Math.abs(askew), pace, dt);
      }
    } else [this.slid, this.headed, this.went] = [0, null, null];
    if (this.inWater) {
      const drag = clamp(depth, 0, 1.6) * 0.42 * dt;
      const v = body.linvel();
      body.setLinvel(v3(v.x * (1 - drag), v.y * (1 - drag * 0.6), v.z * (1 - drag)), true);
    }
    if (this.inLava) {
      // Lava is thick. It stops everybody within a few metres, and they sink slowly.
      const v = body.linvel();
      const keep = 1 - 2.6 * dt;
      body.setLinvel(v3(v.x * keep, Math.max(v.y * keep, -1.3), v.z * keep), true);
    }
    this.expected = body.linvel();
  }

  /** How far the nose should point up in the air, in radians. */
  private tilt(rise: number, c: Controls): number {
    if (this.rocket && this.lit) return (c.throttle - c.brake) * ROCKET.tilt;
    return drop(rise) + c.throttle * TILT.gas - c.brake * TILT.brake;
  }

  /** Wings let the driver steer in the air: the nose turns, and the way that the vehicle flies comes round to it. */
  private glide(dt: number, c: Controls): void {
    const { body, fwd } = this;
    const ang = body.angvel();
    body.setAngvel(v3(ang.x, ang.y + (-c.steer * WINGS.turn - ang.y) * Math.min(1, dt * WINGS.answer), ang.z), true);
    const now = body.linvel();
    const flat = norm(v3(fwd.x, 0, fwd.z));
    const pace = Math.hypot(now.x, now.z);
    const along = dot(now, flat);
    if (pace < 1 || along < pace * 0.5 || !c.steer) return;
    // It turns without getting faster or slower.
    const way = norm(add(v3(now.x / pace, 0, now.z / pace), mul(flat, WINGS.follow * dt)));
    body.setLinvel(v3(way.x * pace, now.y, way.z * pace), true);
  }

  /** Steers in the air, and flies with the boost on. */
  private fly(dt: number, c: Controls, pos: V3): void {
    const { body, fwd } = this;
    const ang = body.angvel();
    body.setAngvel(v3(ang.x, ang.y + (-c.steer * ROCKET.turn - ang.y) * Math.min(1, dt * ROCKET.answer), ang.z), true);
    if (!this.lit) return;
    const now = body.linvel();
    const along = dot(now, fwd);
    const push = ROCKET.push * clamp((this.spec.vmax * this.ownTop * (this.chained ? chainedTop(this.kind) : 1) - along) / 4, 0, 1);
    const high = clamp((pos.y - this.track.heightAt(pos.x, pos.z) - ROCKET.ceiling + 10) / 10, 0, 1);
    const flat = norm(v3(fwd.x, 0, fwd.z));
    // What goes past the nose sideways turns into the way that it points, or it would fly on as before.
    const past = sub(v3(now.x, 0, now.z), mul(flat, dot(now, flat)));
    const more = add(mul(fwd, push), mul(past, -ROCKET.follow));
    body.setLinvel(add(now, mul(v3(more.x, more.y > 0 ? more.y * (1 - high) : more.y, more.z), dt)), true);
  }

  /** A tap on the handbrake in a bend, with a foot on the gas, throws the back out, and the car then drives as `thrown` says for as long as it slides. */
  private throwOut(how: { thrown?: object }, ctl: Controls, pace: number, dt: number): void {
    if (!how.thrown) return void (this.thrown = this.throwing = 0);
    const on = this.speed > THROW.pace && this.gas > THROW.gas;
    this.throwing = ctl.handbrake && on && Math.abs(ctl.steer) > THROW.steer ? THROW.lasts : on ? Math.max(0, this.throwing - dt) : 0;
    const stays = this.throwing > 0 || (this.thrown > 0 && this.speed > 0 && pace > THROW.pace && (this.airTime > 0 || Math.abs(this.askew) > THROW.over));
    this.thrown = clamp(this.thrown + (stays ? THROW.in : -THROW.out) * dt, 0, 1);
  }

  /**
   * Lets gas do something in a slide, as `Slide` says: the car keeps its speed, but never gets faster than straight on, and goes off to where it points.
   * It answers how much faster the nose should turn, in rad/s², where `ease` is the usual help. `was` is how it went before its tyres pushed, and `pull` is
   * how hard the engine would push it straight on, in m/s².
   */
  private slip(ctl: Controls, was: V3, pace: number, turning: number, ease: number, pull: number, hold: number, dt: number): number {
    const { way: slide, askew, body } = this;
    const lean = -ctl.steer * Math.sign(askew || -ctl.steer);
    if (ctl.handbrake || this.throwing > 0) ease -= ctl.steer * slide.flick * clamp(pace / 10, 0, 1) * (lean > 0 ? clamp(1.4 - Math.abs(askew) / slide.angle, 0, 1) : 1);
    const out = sliding(askew, pace);
    if (!out) return ease;
    const gas = this.gas * (1 - this.stop);
    const now = body.linvel();
    const going = v3(was.x / pace, 0, was.z / pace);
    const more = slide.power * out * Math.max(0, pull * gas - (dot(now, going) - pace) / dt) * gas * dt;
    const turn = Math.sin(askew) * slide.drive * out * gas * hold * dt;
    const [x, z] = [now.x + going.x * more, now.z + going.z * more];
    body.setLinvel(v3(x * Math.cos(turn) + z * Math.sin(turn), now.y, z * Math.cos(turn) - x * Math.sin(turn)), true);
    return lerp(ease, steady(slide, lean, askew, turning, this.bending), out * Math.min(1, slide.hold) * (ctl.handbrake ? 0.25 : lerp(0.5, 1, gas)));
  }

  /** Counts how long the back is out, and pays for it once the nose is straight again. `askew` is how far it is out, in radians. */
  private slideOut(askew: number, pace: number, dt: number): void {
    if (askew <= EXIT.done) this.headed = null;
    else {
      const { x, z } = this.body.linvel();
      const way = Math.atan2(x, z);
      if (this.headed === null) this.bent = 0;
      else this.bent += Math.atan2(Math.sin(way - this.headed), Math.cos(way - this.headed));
      this.headed = way;
    }
    if (askew > EXIT.spun || pace < EXIT.pace) this.slid = 0;
    else if (askew > EXIT.done) this.slid += dt * clamp((askew - EXIT.least) / (EXIT.full - EXIT.least), 0, 1);
    else {
      if (this.slid > EXIT.worth && Math.abs(this.bent) > EXIT.bend) {
        const { seconds, top } = this.spec.boost;
        this.won = 'exit';
        // A boost that is stronger than the burst would have been counts for more, so there is less of it.
        this.gain = (clamp(this.slid / 2, EXIT.seconds[0], EXIT.seconds[1]) / seconds) * Math.min(1, (EXIT.top - 1) / (top - 1));
      }
      this.slid = 0;
    }
  }

  /** The wheels touch the ground again, which has this normal. How well they match it decides what the landing is worth. */
  private touchDown(normal: V3): void {
    const off = Math.abs(Math.asin(clamp(dot(this.fwd, normal), -1, 1)));
    const easy = this.fit.body === 'wings' ? WINGS.clean : 1;
    if (off < TILT.clean * easy) return this.burst('landing', TILT.seconds, TILT.top);
    const v = this.body.linvel();
    const keep = 1 - TILT.cost * clamp((off - TILT.rough * easy) / (TILT.worst - TILT.rough), 0, 1);
    this.body.setLinvel(v3(v.x * keep, v.y, v.z * keep), true);
  }

  /** A short burst of speed. One from a strip that is still on is better, so it stays. */
  private burst(why: 'landing', seconds: number, top: number): void {
    this.won = why;
    if (this.chained) top *= chainedTop(this.kind);
    if (this.nitro > 0 && this.nitroTop > top) return;
    this.nitro = Math.max(this.nitro, seconds);
    this.nitroTop = top;
  }

  /** Which numbers of TIGHT count. A bike would spin right round with the second ones. */
  private get wild(): 0 | 1 {
    return this.spec.pull || this.kind === 'bike' ? 0 : 1;
  }

  /** How far the back may come out without the handbrake, in radians. */
  private out(gas: number, pace: number): number {
    if (this.kind === 'bike') return BIKE.most;
    return DRIFT.most[0] + (TIGHT.most[this.wild] - DRIFT.most[0]) * slowly(pace) * gas;
  }

  /** How fast the nose should turn, in radians a second. `hold` is the hardest that the tyres can push sideways, in m/s². */
  private turn(handbrake: boolean, gas: number, hold: number, pace: number): number {
    const { front, rear, tail } = this.spec;
    const push = slowly(pace) * gas;
    const kick = 1 + (TIGHT.kick[this.wild] - 1) * push;
    const asked = clamp((this.speed * (Math.tan(this.steerAngle) - Math.tan(this.hindAngle)) * kick) / (front - rear), -2.2 * kick, 2.2 * kick);
    if (pace < 6 || this.speed < 0) return asked;
    const i = handbrake ? 1 : 0;
    const vel = this.body.linvel();
    const left = rotate(this.body.rotation(), v3(1, 0, 0));
    // How far the nose points to the left of the way that it goes.
    const askew = -Math.atan2(dot(vel, left), this.speed);
    const way = (hold * (1 + tail)) / 2 / pace;
    // The nose answers the wheel on slippery ground as well, and the slide is what differs there.
    const least = (DRIFT.answer * this.spec.grip * GRAVITY * (1 + tail)) / 2 / pace;
    const most = Math.min(Math.abs(asked), Math.max(way, least) * DRIFT.quick[i] * kick);
    if (handbrake && Math.abs(askew) > DRIFT.most[0]) {
      const side = Math.sign(askew);
      const lean = clamp(-this.asked * side, -1, 1);
      return side * (way + BALANCE.rate * (lean - BALANCE.mid) + BALANCE.over * Math.max(0, Math.abs(askew) - BALANCE.edge));
    }
    if (this.kind === 'bike' && !handbrake) return way * -this.asked + BIKE.quick * (BIKE.most * -this.asked - askew);
    const furthest = handbrake ? DRIFT.most[1] : this.out(gas, pace);
    // The nearer it is to a full slide, the more it only follows the bend.
    const full = clamp((askew * Math.sign(asked)) / furthest, 0, 2.5);
    const steady = Math.min(most, way);
    const nose = Math.sign(asked) * (most + (steady - most) * full);
    const straight = 1 - clamp(Math.abs(this.steerAngle) / 0.06, 0, 1);
    return nose - askew * DRIFT.back * straight;
  }

  /** How much a rider keeps the back out, with the gas or only by steering. */
  private pushing(ride: Thrown, c: Controls): number {
    return Math.max(this.gas, ride.stay * (1 - c.brake));
  }

  /** How fast the way that it goes turns, in radians a second, without the jitter. */
  private follow({ x, z }: V3, pace: number, dt: number): number {
    const way = Math.atan2(x, z);
    const turned = this.went === null || pace < 3 ? 0 : Math.atan2(Math.sin(way - this.went), Math.cos(way - this.went)) / dt;
    this.went = way;
    return (this.bending += (clamp(turned, -3, 3) - this.bending) * Math.min(1, dt * 10));
  }

  /** The same for another way to steer. */
  private felt(feel: Feel, c: Controls, pace: number, hold: number, long: number, dt: number): number {
    const vel = this.body.linvel();
    const { x, z } = vel;
    this.follow(vel, pace, dt);
    const flick = clamp(-c.steer * Math.sign(this.lately) * Math.abs(this.lately) * 2, 0, 1);
    this.lately += (c.steer - this.lately) * Math.min(1, dt * 2.5);
    const left = rotate(this.body.rotation(), v3(1, 0, 0));
    return nose(feel, {
      asked: c.steer, askew: this.speed > 0 ? -Math.atan2(dot(v3(x, 0, z), left), this.speed) : 0, way: this.bending,
      rolling: clamp((this.speed * Math.tan(this.steerAngle)) / long, -2.2, 2.2), gas: c.throttle, brake: this.speed > 0 ? c.brake : 0, handbrake: c.handbrake,
      pace: this.speed > 0 || feel.name === 'look' ? pace : 0, slick: clamp(1 - hold, 0, 1), flick,
    });
  }

  /** Where the front wheels point on the screen. In a slide they point down the road, as those of a rally driver do. */
  get shown(): number {
    if (!this.feel || this.feel.name === 'look' || this.speed < 3) return this.steerAngle;
    return clamp(this.steerAngle * 0.4 - this.askew * clamp(Math.abs(this.askew) / 0.2, 0, 1), -0.65, 0.65);
  }

  /** How much a missing wheel turns the vehicle, in radians a second. */
  private pull(): number {
    const side = this.wheels.reduce((n, w, i) => n + (this.lost & (1 << i) ? Math.sign(w.local.x) : 0), 0);
    return (side * LAME.pull + this.harm.bent * HARMED.bend) * clamp(this.speed / 15, -1, 1);
  }

  /** Runs after the physics step. Whatever speed changed beyond our own forces came from hitting something. */
  after(dt: number): void {
    const v = this.body.linvel();
    const hit = this.hit = sub(v, v3(this.expected.x, this.expected.y - GRAVITY * this.weighs.fall * dt, this.expected.z));
    this.impact = len(hit);
    this.cleanLanding = this.up.y > 0.75 && hit.y > this.impact * 0.75;
    if (this.thump > this.impact) [this.impact, this.cleanLanding] = [this.thump, true];
  }
}
