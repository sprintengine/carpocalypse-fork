import { clamp, lerp } from './noise';

/**
 * What a car does in a slide, on top of what its tyres do by themselves. The tyres of `tyre.ts` spend nearly all of their hold on stopping
 * a car that goes sideways, so on their own the engine has nothing to push against: gas in a slide neither keeps the speed nor bends
 * the way that the car goes. All of this only counts for cars that run on those tyres.
 */
export interface Slide {
  /** Compared with the usual: how well all tyres hold, how well the front ones hold as they turn in, and how quickly the front wheels turn. */
  grip: number;
  bite: number;
  hand: number;
  /** How much less the back holds with a foot on the gas and the wheel turned, and with the foot off it. This is how a slide begins without the handbrake. */
  kick: number;
  lift: number;
  /** How hard the handbrake swings the nose round, in rad/s². */
  flick: number;
  /** Gas in a slide: how much of the speed that sliding costs comes back, from 0 to 1, and how quickly the car goes off to where it points, in shares a second. */
  power: number;
  drive: number;
  /** How far out gas holds the back with the wheel all the way into the bend, in radians, and how much of that is left with the wheel straight. */
  angle: number;
  stay: number;
  /** How firmly it is held there, in shares a second. With 0 the tyres alone decide. */
  hold: number;
  /** How much of a full boost a second of a good slide earns. */
  pays: number;
  /** What counts instead once the handbrake, with a foot on the gas and the wheel turned, has thrown the back out, until the car is straight again. */
  thrown?: Slide;
}
/** How long the throw goes on after a tap, in seconds, and below which angle the slide is over, in radians. */
export const THROW = { lasts: 0.35, over: 0.1, gas: 0.3, steer: 0.2, pace: 7, in: 12, out: 4 };
/** Somewhere between two of them, where `t` goes from 0 to 1. */
export function between(a: Slide, b: Slide, t: number): Slide {
  if (t <= 0) return a;
  const made = { ...a };
  for (const key of Object.keys(b) as (keyof Slide)[]) if (key !== 'thrown') made[key] = lerp(a[key], b[key], t);
  return made;
}
export type SlideName = 'today' | 'street' | 'dirt' | 'handbrake';

export const SLIDES: Record<SlideName, Slide> = {
  /** Nothing but the tyres. */
  today: { grip: 1, bite: 1, hand: 1, kick: 0, lift: 0, flick: 0, power: 0, drive: 0, angle: 0.6, stay: 0.5, hold: 0, pays: 0 },
  /** After Grand Theft Auto: a heavy car that holds the road until the handbrake throws it round, and comes straight again as soon as the wheel is. */
  street: { grip: 1.05, bite: 1.12, hand: 1.25, kick: 0, lift: 0.08, flick: 4.5, power: 0.5, drive: 0.6, angle: 0.55, stay: 0.1, hold: 3, pays: 0.08 },
  /** After Dirt 3: a lifted foot or the brake brings the back out rather than the gas. It hangs out a little way, and wants the wheel the other way to go straight. */
  dirt: { grip: 1, bite: 1.15, hand: 1.15, kick: 0.08, lift: 0.32, flick: 3, power: 0.6, drive: 0.9, angle: 0.4, stay: 0.35, hold: 1.1, pays: 0.08 },
  /** The front runs a little wide and the back holds, until a tap on the handbrake with a foot on the gas throws the back out. The gas then holds it there. */
  handbrake: {
    grip: 1, bite: 0.9, hand: 1, kick: -0.12, lift: -0.12, flick: 0, power: 0, drive: 0, angle: 0.12, stay: 0.5, hold: 3, pays: 0.08,
    thrown: { grip: 1, bite: 1.12, hand: 1.2, kick: 0.25, lift: 0.1, flick: 7, power: 0.5, drive: 0.7, angle: 0.65, stay: 0.1, hold: 4, pays: 0.08 },
  },
};

/** From which angle on a car counts as sliding, and in full, and where it is on its way round and nothing holds it any more, in radians. */
const OUT = { from: 0.1, full: 0.28, lost: 1.3, gone: 1.9 };
/** The help begins at the first of these speeds and is all there at the second, in m/s. */
const PACE = [5, 10];
/** How quickly the nose follows, in shares a second, and the hardest that it is turned back, in radians a second. */
const FIRM = 7;
const MOST = 2.2;

/** How much somebody slides, from 0 to 1. `askew` is how far the nose points away from the way that they go, in radians. */
export function sliding(askew: number, pace: number): number {
  const a = Math.abs(askew);
  return clamp((a - OUT.from) / (OUT.full - OUT.from), 0, 1) * clamp((OUT.gone - a) / (OUT.gone - OUT.lost), 0, 1) * clamp((pace - PACE[0]) / (PACE[1] - PACE[0]), 0, 1);
}

/** How well the back holds, compared with the usual. `steer` is how far the wheel is turned, from 0 to 1. */
export const tail = (s: Slide, steer: number, gas: number): number => 1 - lerp(s.lift, s.kick, gas) * steer;

/** How far out the back should be. `lean` is how far the wheel is turned into the bend, from -1 to 1. */
export const wanted = (s: Slide, lean: number): number => s.angle * (lean > 0 ? lerp(s.stay, 1, lean) : s.stay * (1 + lean));

/** How much faster the nose should turn, in rad/s². `askew`, `turning` and `bending` are how far it is out, and how fast the nose and the way that the car goes turn. */
export function steady(s: Slide, lean: number, askew: number, turning: number, bending: number): number {
  const back = clamp((Math.sign(askew) * wanted(s, lean) - askew) * s.hold, -MOST, MOST);
  return (bending + back - turning) * FIRM;
}
