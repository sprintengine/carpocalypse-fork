import { clamp, lerp } from './noise';

/**
 * Other ways to steer, for trying out in the test yard. A vehicle without one of these drives as the game does.
 *
 * - `drift`: the wheel sets how far the back is out, at any speed, and turning it straight ends the slide.
 * - `rally`: the pedals matter. Lifting off or braking while turning brings the back out, gas holds the slide and pulls the
 *   vehicle along, and steering the other way straightens it. The driver has to balance it.
 * - `look`: the vehicle turns towards where the player looks, and its tyres follow later, so it swings round and floats.
 * - `carve`: for a bike. It leans into the bend and its tyres hold, so it goes where it points, and only the handbrake slides it.
 * - `scramble`: for a bike, between that and a full slide. The back steps out a little.
 */
export type FeelName = 'drift' | 'rally' | 'look' | 'carve' | 'scramble';
export interface Feel {
  name: FeelName;
  /** How well the tyres hold, compared with normal, and the back ones compared with the front ones. */
  grip: number;
  tail: number;
  /** How much of the usual running wide gas brings in a fast bend. */
  wide: number;
  /** How much of the speed that a slide costs comes back, with a foot on the gas. */
  carry: number;
  /** How firmly the nose follows, in shares a second. */
  firm: number;
  /** For a bike that mostly holds: how far the back comes out with the wheel all the way over, in radians, and how far the bike leans. */
  out?: number;
  lean?: number;
}
export const FEELS: Record<FeelName, Feel> = {
  drift: { name: 'drift', grip: 1, tail: 0.85, wide: 0.2, carry: 1.6, firm: 12 },
  rally: { name: 'rally', grip: 0.92, tail: 0.85, wide: 0.4, carry: 1.4, firm: 12 },
  look: { name: 'look', grip: 0.8, tail: 0.9, wide: 0.3, carry: 1.3, firm: 10 },
  carve: { name: 'carve', grip: 1.2, tail: 1, wide: 0.1, carry: 0.6, firm: 14, out: 0.1, lean: 0.6 },
  scramble: { name: 'scramble', grip: 1.1, tail: 0.95, wide: 0.2, carry: 1, firm: 14, out: 0.32, lean: 0.35 },
};

/** What the vehicle does at the moment. Angles are in radians and positive to the left, but `asked` is positive to the right. */
export interface Moment {
  asked: number;
  /** How far the nose points away from the way that it goes, and how fast that way turns. */
  askew: number;
  way: number;
  /** How fast the nose would turn if the tyres simply rolled. */
  rolling: number;
  gas: number;
  brake: number;
  handbrake: boolean;
  pace: number;
  /** How slippery the ground is, from 0 for dry dirt. */
  slick: number;
  /** How far the driver has just thrown the wheel over to the other side, from 0 to 1. */
  flick: number;
}

/** The wheel sets the slide: this far out, with a foot on the gas, without one, and with the handbrake. */
const DRIFT = { gas: 0.72, lift: 0.4, hand: 1, fast: 0.3, quick: 3.6, most: 2.8 };
/**
 * In a rally slide, `turn` is how fast the wheel makes it deeper or narrower, and `mid` how far the wheel has to be turned to
 * hold it on the gas. The rest is what starts one: gas alone, lifting, braking, the handbrake, and a flick. Beyond `edge`
 * the tyres push back.
 */
const RALLY = { turn: 1.9, mid: 0.45, gas: 0.4, lift: 0.9, brake: 1.3, hand: 1.9, flick: 1.2, edge: 0.5, back: 4, caught: 0.28 };
/** A bike that holds: how far the handbrake throws the back out, how quickly it gets there, and the fastest that it turns for that. */
const GRIPS = { hand: 0.75, quick: 6, most: 2.4 };
/** How fast the nose swings to where the player looks, and how far it may get away from the way that the vehicle goes. */
const LOOK = { quick: 2.5, most: 1.15 };

/** How fast the nose should turn, in radians a second. */
export function nose(feel: Feel, m: Moment): number {
  const { askew, way, pace } = m;
  if (feel.name === 'look') {
    const rate = -m.asked * LOOK.quick * Math.min(1, pace / 5);
    return rate * askew > 0 ? rate * (1 - clamp((Math.abs(askew) - LOOK.most + 0.3) / 0.3, 0, 1)) : rate;
  }
  // Going slowly there is nothing to slide with.
  const sliding = clamp((pace - 4) / 5, 0, 1);
  let rate: number;
  if (feel.out) {
    const most = m.handbrake ? GRIPS.hand : feel.out;
    rate = way + clamp(GRIPS.quick * (-m.asked * most - askew), -GRIPS.most, GRIPS.most);
  } else if (feel.name === 'drift') {
    const most = m.handbrake ? DRIFT.hand : lerp(DRIFT.lift, DRIFT.gas, m.gas) * (1 - DRIFT.fast * clamp((pace - 18) / 16, 0, 1));
    rate = way + clamp(DRIFT.quick * (-m.asked * most - askew), -DRIFT.most, DRIFT.most);
  } else {
    // While the back is not out yet, the pedals decide how quickly it comes.
    const lift = 1 - Math.max(m.gas, m.brake);
    const start = (RALLY.gas * m.gas + RALLY.lift * lift + RALLY.brake * m.brake + (m.handbrake ? RALLY.hand : 0) + RALLY.flick * m.flick) * (1 + m.slick);
    const straight = 1 - clamp(Math.abs(m.asked) / 0.1, 0, 1);
    const begin = -m.asked * start - askew * 2.5 * straight;
    // Once it is out, the driver balances it.
    const side = Math.sign(askew);
    const lean = -m.asked * side;
    const deeper = RALLY.turn * (lean - RALLY.mid) + Math.max(0, lean) * (0.5 * lift + 0.5 * m.brake + (m.handbrake ? 1.2 : 0)) - RALLY.back * Math.max(0, Math.abs(askew) - RALLY.edge);
    rate = way + lerp(begin, side * deeper, clamp(Math.abs(askew) / RALLY.caught, 0, 1));
  }
  return lerp(m.rolling, rate, sliding);
}
