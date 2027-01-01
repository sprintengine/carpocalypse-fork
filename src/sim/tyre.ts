import { clamp, lerp } from './noise';
import type { VehicleKind } from './vehicle';

/**
 * Rally Pro, which is how everybody drives cars in a race, and people everywhere. Nothing here decides how far a car slides. Each wheel turns at a speed of its own,
 * which the engine, the brakes and the ground change, and it pushes against the ground the way that it slips. The weight
 * moves through the springs. What the car does follows from that, so it can also spin round.
 * Most people drive with keys or thumbs, so the tyres are good and the engine holds back before the wheels only spin.
 */
export const PRO = {
  /** How well tyres hold on loose ground, compared with those of the game. */
  grip: 1,
  /** How much better they hold when a car hardly moves, so that it gets away on a slope, and up to which speed, in m/s. */
  still: 0.35,
  slow: 8,
  /** How much less a tyre holds for its load when it carries twice its share. */
  heavy: 0.12,
  /** How far the front wheels turn when it stands and when it goes `fast`, in radians. */
  lock: [0.62, 0.36],
  fast: 28,
  /** How quickly a key becomes a foot on the gas and on the brake, in shares a second. */
  foot: [7, 7],
  /** The help for keys and thumbs: how much of a slide the front wheels follow by themselves, and how much a spin is held back, in shares a second. */
  help: 0.4,
  calm: 1.8,
  /** The physics engine slows all turning a little. This gives it back, in shares a second. */
  free: 1,
  /** What the brakes and the engine without gas can do, in m/s², and how much of the braking the front does. */
  brake: 10.5,
  engine: 3.5,
  /** How much of the gas is lost with a foot on the brake as well, so that the brakes always win. */
  both: 0.65,
  front: 0.56,
  /** On three wheels: how much of the power is left, how hard the car pulls to that side, and how well the stump grips. */
  lame: 0.9,
  pull: 12,
  limp: 0.85,
  /** How heavy a wheel and what turns with it is, compared with the weight that it carries. */
  wheel: 0.14,
  /** The gas goes away as a wheel spins, from the first to the second of these, compared with the slip at which the tyre holds best. */
  ease: [1, 3],
  /** That help ends while the back slides out, from the first to the second of these, compared with how fast it goes. So gas still holds a slide. */
  loose: [0.15, 0.35],
  /** How firmly the two wheels of an axle, and the two axles, are held to the same speed, in shares a second. */
  axle: 7,
  middle: 5,
};

/** For each car: how much of the power goes to the front, and how well the back holds compared with the front. */
export const DRIVEN: Record<Exclude<VehicleKind, 'bike'>, { front: number; rear: number }> = {
  jeep: { front: 0.36, rear: 0.92 },
  buggy: { front: 0.15, rear: 1 },
  truck: { front: 0.42, rear: 0.93 },
  tanker: { front: 0.42, rear: 0.93 },
};

/** A tyre holds best when it slips by `peak`, compared with how fast it goes. Far beyond that it keeps `keep` of its hold. */
export interface Slip { peak: number; keep: number; /** Below this speed, in m/s, a slip counts as if it went this fast. */ slow?: number }
/** The more slippery the ground, the sooner and the more suddenly a tyre lets go. Mud piles up against it. */
export function slipOn(grip: number, mud: number, given?: Slip): Slip {
  if (given) return { ...given };
  const slick = clamp((1 - grip) / 0.6, 0, 1);
  return { peak: lerp(lerp(0.25, 0.13, slick), 0.34, mud), keep: lerp(lerp(0.88, 0.74, slick), 0.95, mud) };
}

/** How much of its hold a tyre gives when it slips by this much. */
export function held(slip: number, { peak, keep }: Slip): number {
  const a = slip / peak;
  return a < 1 ? Math.sin((a * Math.PI) / 2) : keep + (1 - keep) * Math.exp((1 - a) / 1.5);
}

/** A wheel in one step. `along` and `across` are how fast it moves over the ground, and `most` is the hardest that it can push. It is 0 in the air. */
export interface Turning { front: boolean; along: number; across: number; most: number; /** How fast its rim goes, in m/s. */ rim: number }
/** What acts on the wheels, in newtons for all of them together. `mass` is what one wheel carries. */
export interface Acting {
  mass: number; drive: (rim: number) => number; brake: number; handbrake: boolean; front: number;
  /** For a bike: how much of the braking the front does. Its rider holds the gas back alone, so there is no help from here. */
  rider?: number;
  /** How much of the help against spinning wheels there is, from 0 to 1. Without a number it is all there. */
  traction?: number;
  /** How much of their hold tyres put into the gas on a car that hardly moves, from 0 to 1, and how much of that limit is over, because it goes fast. The rest spins. A slide ends it. */
  launch?: [share: number, over: number];
}

/** How far the car slides, from 0 to 1. Only the back wheels tell, because the front ones also point elsewhere when somebody steers. */
function skid(wheels: Turning[]): number {
  const sides = wheels.filter((w) => !w.front && w.most).map((w) => Math.abs(w.across) / Math.max(4, Math.abs(w.along)));
  return clamp((Math.max(0, ...sides) - PRO.loose[0]) / (PRO.loose[1] - PRO.loose[0]), 0, 1);
}

/** How much of the gas an axle still gets, so that its wheels do not just spin. A driver with a key cannot give half of it. A wheel in the air has no say. */
function eased(wheels: Turning[], front: boolean, { peak }: Slip): number {
  const over = wheels.filter((w) => w.front === front && w.most).map((w) => (w.rim - w.along) / Math.max(4, Math.abs(w.along)));
  return 1 - clamp((Math.max(0, ...over) / peak - PRO.ease[0]) / (PRO.ease[1] - PRO.ease[0]), 0, 1);
}

const PARTS = 8;
/** Turns the wheels for a step, and says how hard each of them pushes the car along and across itself. */
export function roll(dt: number, wheels: Turning[], on: Acting, slip: Slip): [along: number, across: number][] {
  const out = wheels.map((): [number, number] => [0, 0]);
  const h = dt / PARTS;
  const heavy = on.mass * PRO.wheel;
  const slide = on.rider === undefined ? skid(wheels) : 1;
  const least = on.launch ? lerp(on.launch[0], 1, Math.max(on.launch[1], skid(wheels))) : 1;
  const stopping = on.rider ?? PRO.front;
  const mean = (front: boolean): number => wheels.reduce((n, w) => n + (w.front === front ? w.rim / 2 : 0), 0);
  for (let part = 0; part < PARTS; part++) {
    const [fore, aft] = [mean(true), mean(false)];
    const drive = on.drive(fore * on.front + aft * (1 - on.front));
    const gas = (front: boolean): number => drive * (front ? on.front : 1 - on.front) * (drive > 0 ? lerp(eased(wheels, front, slip), 1, on.traction === undefined ? slide : 1 - on.traction) : 1);
    const [pull, push] = [gas(true), gas(false)];
    // The handbrake takes the back off the engine, as in a rally car.
    const tie = on.front && !on.handbrake ? ((fore - aft) / 2) * PRO.middle * on.mass : 0;
    wheels.forEach((w, i) => {
      const own = w.front ? fore : aft;
      let turn = (own - w.rim) * PRO.axle * on.mass + (w.front ? -tie : tie);
      if (w.front || !on.handbrake) turn += (w.front ? pull : push) / 2;
      if (w.most) {
        const [x, y] = [w.rim - w.along, -w.across];
        const s = Math.hypot(x, y);
        const f = s > 1e-6 ? (w.most * held(s / Math.max(slip.slow ?? 4, Math.abs(w.along), Math.abs(w.rim)), slip)) / s : 0;
        const along = f * x * (x > 0 && w.along > -1 && drive > 0 ? least : 1);
        out[i][0] += along / PARTS;
        out[i][1] += (f * y) / PARTS;
        turn -= along;
      }
      const rim = w.rim + (turn / heavy) * h;
      const stop = (((on.brake * (w.front ? stopping : 1 - stopping)) / 2 + (on.handbrake && !w.front ? on.mass * 40 : 0)) / heavy) * h;
      w.rim = Math.sign(rim) * Math.max(0, Math.abs(rim) - stop);
    });
  }
  return out;
}
