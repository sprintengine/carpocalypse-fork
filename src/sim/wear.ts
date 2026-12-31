import type { Racer } from './race';
import type { Damage } from './damage';
import { isBig, PACE } from './vehicle';

/** What can break on a car in a rally, and what mechanics can mend. */
export const PARTS = ['engine', 'radiator', 'gearbox', 'brakes', 'steering', 'suspension', 'tyres'] as const;
export type Part = (typeof PARTS)[number];
/** How broken each part is, from 0 for new to 1. `side` is the way that bent steering pulls: 1 to the left, and -1 to the right. */
export type Parts = Record<Part, number> & { side: number };
export const fresh = (): Parts => ({ engine: 0, radiator: 0, gearbox: 0, brakes: 0, steering: 0, suspension: 0, tyres: 0, side: 1 });

/** A part works as well as new until so much of it is gone. So nobody is slower on a clean stage. */
export const SOUND = 0.2;
/** How much of a part's work is lost, from 0 to 1. */
export const lack = (much: number): number => Math.max(0, much - SOUND) / (1 - SOUND);

/**
 * What a hit does, for every metre per second of it above `from`. The engine sits behind the radiator, and the gearbox takes
 * what comes from behind. A landing on all four wheels only counts from `landing` on, and only the springs feel it.
 */
const HIT = { from: 5, engine: 0.013, radiator: 0.03, gearbox: 0.032, steering: 0.024, suspension: 0.018, landing: 9, springs: 0.016 };
/** What using them costs: the tyres for every metre and for every second of sliding, the brakes for every metre with the foot down, the engine for every second with the boost on, and the gearbox for every shift. */
const USE = { roll: 0.000018, slide: 0.0035, brake: 0.00016, boost: 0.0012, shift: 0.0004 };
/** What a wreck does to everything, on top of the hit itself. */
const WRECK: Record<Part, number> = { engine: 0.14, radiator: 0.16, gearbox: 0.1, brakes: 0.06, steering: 0.14, suspension: 0.14, tyres: 0.05 };
/** Without its radiator an engine cooks itself. It loses this much of itself every second with the foot down. */
const COOK = 0.0045;
/** What the worst part of each kind takes from the car. */
const COSTS = { brakes: 0.6, grip: { tyres: 0.2, suspension: 0.12 }, springs: 0.5, top: 0.12 };
/** A gear for every so many metres per second. A broken gearbox takes up to so many seconds to find the next one. */
const GEAR = { each: 7, slow: 0.9 };
/** How long the co-driver takes to change a wheel, and to get a wreck going again, on top of the usual wait. In seconds of the race. */
export const REPAIRS = { wheel: 5 * PACE, wreck: 3 * PACE };

/** Wears down the parts of one car. Nothing here mends by itself, and only the service between two stages does anything about it. */
export class Wear {
  private gear = 0;
  /** How long the gearbox still looks for the next gear. */
  private between = 0;

  constructor(private readonly r: Racer, private readonly damage: Damage, readonly parts: Parts = fresh()) {}

  /** Runs after every physics step. */
  step(dt: number): void {
    const { r, parts } = this;
    const v = r.vehicle;
    if (v.crewed && !r.wait && r.finishedAt === null) {
      this.use(dt);
      this.hit();
    }
    const { worn } = v;
    this.between = Math.max(0, this.between - dt);
    worn.pull = this.between ? 0.1 : 1;
    worn.top = 1 - lack(parts.gearbox) * COSTS.top;
    worn.brake = 1 - lack(parts.brakes) * COSTS.brakes;
    worn.grip = 1 - lack(parts.tyres) * COSTS.grip.tyres - lack(parts.suspension) * COSTS.grip.suspension;
    worn.springs = 1 - lack(parts.suspension) * COSTS.springs;
    // The engine and the front axle do what they do in any race with full damage, only that nothing mends them.
    v.harm.engine = lack(parts.engine);
    v.harm.bent = lack(parts.steering) * parts.side;
    v.harm.calm = 0;
  }

  private add(part: Part, much: number): void {
    this.parts[part] = Math.min(1, this.parts[part] + much);
  }

  private use(dt: number): void {
    const { controls, vehicle: v } = this.r;
    const pace = Math.abs(v.speed);
    if (v.grounded) {
      this.add('tyres', (pace * USE.roll + (v.sliding > 0.3 ? USE.slide * v.sliding : 0)) * dt);
      if (v.speed > 1) this.add('brakes', controls.brake * pace * USE.brake * dt);
    }
    if (v.lit) this.add('engine', USE.boost * dt);
    this.add('engine', lack(this.parts.radiator) * COOK * controls.throttle * dt);
    const gear = Math.floor(pace / GEAR.each);
    if (gear > this.gear) {
      this.add('gearbox', USE.shift);
      this.between = lack(this.parts.gearbox) * GEAR.slow;
    }
    // Going back and forth between two gears is no shift.
    if (gear > this.gear || pace < this.gear * GEAR.each - 1.5) this.gear = gear;
  }

  private hit(): void {
    const { r } = this;
    const v = r.vehicle;
    const soft = isBig(v.kind) ? 1.5 : 1;
    if (v.cleanLanding) return this.add('suspension', (Math.max(0, v.impact - HIT.landing) / soft) * HIT.springs);
    const hard = (this.damage.felt(r) - HIT.from) / soft;
    const at = hard > 0 ? this.damage.hitAt(r) : null;
    if (!at) return;
    const [ahead, aside] = [at.z / v.spec.half.z, Math.abs(at.x) / v.spec.wheelX];
    if (ahead > 0.55) {
      this.add('engine', hard * HIT.engine);
      this.add('radiator', hard * HIT.radiator);
    } else if (ahead < -0.55) this.add('gearbox', hard * HIT.gearbox);
    if (aside > 0.45) {
      this.add('suspension', hard * HIT.suspension);
      if (ahead > 0) {
        this.add('steering', hard * HIT.steering);
        this.parts.side = Math.sign(at.x) || 1;
      }
    }
  }

  /** They are about to be put back on the road in one piece. It answers how long that takes, on top of the usual wait. */
  mend(wreck: boolean): number {
    if (wreck) {
      for (const part of PARTS) this.add(part, WRECK[part]);
      return REPAIRS.wreck;
    }
    return this.r.vehicle.lost ? REPAIRS.wheel : 0;
  }
}
