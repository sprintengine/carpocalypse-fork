import { clamp, lerp } from './noise';

/**
 * How everybody rides a bike, bots as well. The front wheel steers it round slow bends without any slide. Going fast, a bend on the gas takes hold from the
 * back tyre, so the back comes out. The rider holds the nose, so that it never snaps back when they let go.
 */
export interface Ride {
  /** How well both tyres hold, compared with those of a car. */
  grip: number;
  /** How tightly it turns in slow bends, compared with normal. */
  turn: number;
  /** How quickly it leans into a bend and comes up again, in shares a second. */
  quick: number;
  /** From which speed gas brings the back out, in m/s. */
  from: number;
  /** How far gas alone brings the back out at most, in radians. */
  slide: number;
  /** How quickly the back comes in again without gas, in shares a second. */
  settle: number;
  /** How much the weight goes to the front wheel when braking and to the back wheel on the gas, compared with a real bike. */
  weight: number;
  /** How far it leans over at most, in radians. This is only for the eye. */
  tip: number;
  /** How fast the nose may swing in or out of a slide, in radians a second. At `FREE` the tyres alone decide. */
  nose: number;
  /** How much of a slide stays without gas, for as long as they steer. */
  stay: number;
  /** After a slide: with 0 the nose swings back to the way that the bike goes, and with 1 the bike goes off to where the nose points. */
  follow: number;
}

/** One who rides another way once the handbrake, with a foot on the gas, has thrown the back out, until the bike is straight again. */
export type Thrown = Ride & { thrown?: Ride };

/** From this `nose` on, nobody holds it. */
export const FREE = 4;

export type RideName = 'drifty' | 'smooth' | 'quick' | 'heavy' | 'dirt';
export const RIDES: Record<RideName, Ride> = {
  /** Slides through every fast bend, and goes off to where it points. */
  drifty: { grip: 1, turn: 1.4, quick: 7, from: 13, slide: 0.65, settle: 2.5, weight: 1, tip: 0.35, nose: 1.6, stay: 0.9, follow: 0.9 },
  /** Never slides on the gas. It goes round on its tyres, and only the handbrake throws the back out. */
  smooth: { grip: 1.15, turn: 1.3, quick: 7, from: 40, slide: 0.25, settle: 4, weight: 0.8, tip: 0.45, nose: 1.4, stay: 0, follow: 0.7 },
  /** The same, but it turns in at once. */
  quick: { grip: 1.35, turn: 1.8, quick: 13, from: 40, slide: 0.2, settle: 6, weight: 0.8, tip: 0.5, nose: 2.4, stay: 0, follow: 0.5 },
  /** Takes its time to lean in and to come up. */
  heavy: { grip: 1, turn: 1.1, quick: 3.5, from: 20, slide: 0.35, settle: 2, weight: 1.2, tip: 0.45, nose: 0.8, stay: 0.4, follow: 0.3 },
  /** The tyres alone decide where the nose goes. */
  dirt: { grip: 1, turn: 1, quick: 8, from: 18, slide: 0.5, settle: 5, weight: 1, tip: 0.62, nose: FREE, stay: 0, follow: 0 },
};
/** How people ride everywhere but in the test yard. */
export const RIDE = RIDES.drifty;

/**
 * The rider, who only has the handlebars and the right hand. The bike itself runs on the tyres of `tyre.ts`, and how far it slides follows from them.
 * The front wheel follows the way that it goes by itself, as the trail of a real one makes it do, and the rider pushes it away from there.
 */
export const RIDER = {
  /** The tyres, compared with those of a car: how well they hold, and at which slip they hold best. Below the speed `slow`, in m/s, a slip counts for less. */
  hold: 1.2,
  peak: 0.7,
  slow: 8,
  /** How well the back tyre holds compared with the front one: when it rolls, and when it digs itself loose ground in a slide on the gas. */
  rear: [1.04, 0.78],
  /** Slow bends: how fast the way that it goes turns, in radians a second, and the smallest circle, in m. */
  rate: 1.8,
  tight: 2.2,
  /** How much of its hold the front tyre may use, how far the front wheel turns, in radians, and how quickly the arms turn it, in radians a second. */
  most: 0.95,
  lock: 0.8,
  /** How far it turns to catch a slide, in radians. This has to be as far as the deepest slide, or whoever brakes in one spins round. */
  reach: 1,
  arms: 9,
  /** How much of that they use to roll backwards, where the front wheel swings the nose round quickly. */
  reverse: 0.6,
  /** How far the back is out in a bend without a slide, in radians, because tyres have to slip to hold. */
  slip: 0.07,
  /** How hard the rider steers against a slide that is too deep, for each radian, and against a nose that turns faster than the bend, for each radian a second. */
  counter: 3,
  damp: 0.25,
  /** A slide on the gas is as deep as it gets at `span` times the speed at which it begins. It goes out `out` shares a second. */
  span: 1.4,
  out: 5,
  /** On ground so slippery that tyres hold best at less slip than this, the rider keeps the slide smaller, because the front tyre could not catch it. */
  sure: 0.15,
  /** How deep a slide the rider wants with the handbrake, in radians. A locked wheel takes it a little further. */
  hand: 0.6,
  /** How far the back wheel spins on the gas to bring the back out, for each radian of the slide, and for each radian that is still missing. */
  spin: 0.8,
  more: 2,
  /** For a slide the rider shifts down and lets the clutch go, which leaves `kick` times the pull. Once the back is out, the engine pulls as at `gear` times the speed. */
  kick: 0.85,
  gear: 0.8,
  /** Straight on they sit back and use all the gears, so the engine pulls `pull` times as hard, and the back tyre holds `dig` times as well on the gas. Otherwise the bots would leave them behind. */
  pull: 1.28,
  dig: 1.35,
  /** In a bend without a slide they leave the engine only this much of its pull, so that the bike does not run wide. */
  bend: 0.25,
  /** The least that the back wheel may slip on the gas when the bend needs all its hold, compared with the slip at which it holds best. */
  least: 0.25,
  /** The brakes, in m/s², the most of them that somebody uses compared with what the ground holds, and how much less they brake while they lean in all the way. */
  brake: 18,
  sense: 0.75,
  trail: 0.6,
  /** How much of the braking the front does, and how far below the middle of the weight the ground pushes along the bike, in m. This moves the weight. */
  front: 0.78,
  high: 0.3,
  /** Knees and body: how much of a spin they hold back, in shares a second. */
  calm: 2,
  /** The physics engine slows all turning of a bike. This gives it back, in shares a second. */
  free: 2.2,
  /** For a rider who holds the nose: how firmly, and how quickly they correct it, both in shares a second. `still` is how firmly they keep it where it points. */
  firm: 14,
  still: 45,
  correct: 6,
  /**
   * From this angle on, in radians, the rider gets their weight forward against a front wheel that comes up, and at twice as much they ease the gas.
   * `forward` and `steady` are how hard they work against the angle and its speed, and `press` is the most that they can do, in rad/s².
   */
  lift: 0.07,
  forward: 160,
  steady: 16,
  press: 70,
};

/** What a rider notices. Angles are in radians and count to the left. `lean` is how far they lean in, and `swing` how far they want the back out. */
export interface Riding {
  lean: number;
  swing: number;
  /** How far the nose points to the left of the way that the bike goes. */
  askew: number;
  /** Where the front wheel goes, seen from the bike. */
  way: number;
  /** How much faster the nose turns than the way that it goes, in radians a second. */
  extra: number;
  /** In m/s, and 0 backwards, which is what `back` says. */
  pace: number;
  back: boolean;
  /** The hardest that the tyres push, in m/s², and at which slip. */
  hold: number;
  peak: number;
  /** How hard a slope pulls them to the right, compared with `hold`. */
  slope: number;
}

/** How far the back should come out, in radians, for this much gas at this speed. */
export function swung(ride: Ride, lean: number, gas: number, handbrake: boolean, pace: number, peak: number): number {
  if (handbrake) return lean * RIDER.hand;
  // On ice the front tyre could not catch a deep slide.
  return lean * gas * ride.slide * clamp((pace / ride.from - 1) / (RIDER.span - 1), 0, 1) ** 1.5 * clamp(peak / RIDER.sure, 0.6, 1);
}

/** Where the rider points the front wheel. */
export function bars(ride: Ride, r: Riding): number {
  const asked = r.lean * Math.min(RIDER.most, (ride.turn * r.pace * Math.min(RIDER.rate, r.pace / RIDER.tight)) / r.hold);
  const wanted = Math.abs(r.swing) > Math.abs(r.lean) * RIDER.slip ? r.swing : r.lean * RIDER.slip;
  const push = clamp(asked + r.slope + RIDER.counter * (wanted - r.askew) - RIDER.damp * r.extra, -RIDER.most, RIDER.most);
  const slip = ((Math.asin(push) * 2) / Math.PI) * r.peak * (Math.max(RIDER.slow, r.pace) / Math.max(r.pace, 1));
  // Hardly moving, the wheel just points where they want to go.
  return clamp(lerp(r.lean * RIDER.lock * (r.back ? RIDER.reverse : 1), r.way + Math.atan(slip), clamp((r.pace - 2) / 3, 0, 1)), -RIDER.reach, RIDER.reach);
}

/** How far the back wheel may slip on the gas. The bend takes its part of the hold first, and a slide needs a wheel that spins. */
export function hand(r: Riding, side: number): number {
  const left = Math.sqrt(Math.max(RIDER.least ** 2, 1 - (side / r.peak) ** 2)) * r.peak;
  const wanted = Math.abs(r.swing);
  const missing = clamp(wanted - r.askew * Math.sign(r.swing), 0, 0.3);
  return left + wanted * RIDER.spin + missing * RIDER.more * Math.min(1, wanted * 5);
}

/** How far a slide on the gas is on, from 0 to 1. */
export const sliding = (ride: Ride, swing: number): number => clamp((Math.abs(swing) / Math.max(0.1, ride.slide) - 0.2) * 2, 0, 1);

/** How far the bike is upright, from 0 in any real bend to 1. */
const straightened = (lean: number): number => 1 - clamp(Math.abs(lean) / 0.3, 0, 1);

/** How well the back tyre holds compared with the front one, and `grip` times as well straight on with gas. A wheel that spins digs itself loose ground, whatever the tyre and however hard it is pressed down. */
export const rear = (ride: Ride, swing: number, gas: number, lean: number, grip: number): number =>
  lerp(RIDER.rear[0] * lerp(1, RIDER.dig * grip, gas * straightened(lean)), RIDER.rear[1] / Math.max(1, ride.grip * (0.7 + 0.3 * ride.weight)), sliding(ride, swing) * gas);

/** How much of its pull the engine gives, compared with that of a bot, when the back wheel turns at `rim` m/s. */
export function geared(ride: Ride, { lean, swing, askew }: Riding, rim: number, pace: number, top: number): number {
  const slide = sliding(ride, swing);
  const curve = (at: number): number => Math.max(0, 1 - Math.max(0, at / top) ** 3);
  // Hardly moving, a bend needs so little of the hold that they can give more.
  const straight = curve(rim) * lerp(1, RIDER.pull, straightened(lean)) * (1 - (1 - Math.min(1, RIDER.bend / ride.turn)) * Math.abs(lean) * clamp(pace / RIDER.slow, 0.3, 1));
  // Nobody gets faster by sliding, so the pull ends at the top speed.
  const kick = RIDER.kick * clamp((top * 1.05 - pace) / 1.5, 0, 1);
  const slid = curve(rim * RIDER.gear) * clamp((top - pace) / 1.5, 0, 1);
  return lerp(straight, lerp(kick, slid, clamp((askew / (swing || 1)) * 1.5, 0, 1)), slide);
}
