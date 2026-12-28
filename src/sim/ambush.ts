import type { Bots } from './bots';
import { Escorts } from './escorts';
import type { Crossing } from './haul';
import type { Heist } from './heist';
import { clamp, rng } from './noise';
import type { Race, Racer } from './race';
import { dot, len, sub } from './vec';

/** How somebody waits beside a crossing: in seconds, when they leave before the right moment, and how much a bot is off. In metres, where they go straight for the tanker, and where they use their boost. */
const CROSS = { early: 0.15, off: 0.7, aim: 38, boost: 45 };
/** Whoever is further than this ahead of the tanker without a crossing lets it come, and stands nearly still when it is twice as far. */
const LEAD = 60;
/** Whoever is not more than this behind it may still wait for it. */
const LEVEL = 12;
/** Whoever is this far behind it takes a short cut. */
const LOST = 160;
/** A rocket that is behind the tanker by no more than so many metres flies into its oil. A bot is slow to think of that, in this many seconds. */
const OILS = { near: 34, slow: 0.35 };
/** A tanker that has stood still for `after` seconds backs off for `long`. */
const BACK = { after: 0.8, long: 1.3 };

/** Whoever comes from behind goes for those who push the tanker, unless they are nearer to it than so many metres. Every second one does, and the others only when somebody is in their way. */
const PICK = { near: 11, way: 26 };

/** Drives the bots of a heist: the tanker down the main road, its own team as `Escorts` says, and the others against it from behind, from in front and from the side. */
export class Ambush {
  private readonly rand: () => number;
  /** Where each of them waits for the tanker, and how many seconds too early or too late they come. */
  private readonly plans: ({ x: Crossing; slack: number } | null)[] = [];
  /** How long the tanker has stood still, and how long it still backs off. */
  private stuck = 0;
  private backs = 0;
  /** For how long a rocket has been after the tanker. */
  private chased = 0;
  readonly escorts: Escorts;

  constructor(private readonly race: Race, private readonly heist: Heist, private readonly bots: Bots, seed: number) {
    this.rand = rng(seed + 1974);
    this.escorts = new Escorts(race, heist, bots, (r, at) => this.fires(r, at));
    for (const r of race.racers) this.moved(r);
  }

  /** Somebody goes on from another place. */
  moved(r: Racer): void {
    this.plans[r.id] = null;
    const { net } = this.race.track;
    if (this.heist.isTanker(r)) [this.stuck, this.backs] = [0, 0];
    if (net) r.branchPick = Object.keys(net.places).map((name) => Math.floor(this.rand() * net.ways.filter((w) => w.from === name).length));
    else this.bots.pickBranches(r);
  }

  drive(r: Racer): void {
    if (this.heist.isTanker(r)) return this.haul(r);
    if (this.heist.guards(r)) return this.escorts.drive(r);
    // Nobody is after a wreck.
    if (this.heist.ended !== null) return this.bots.drive(r);
    const { track } = this.race;
    const t = this.heist.tanker;
    const gap = t.progress - r.progress;
    if (gap > LOST) this.shorten(r);
    if (gap < LEVEL) {
      const plan = this.plan(r);
      if (plan) return this.wait(r, t, plan, track.sampleAt(r.route, r.s).d);
      if (gap < -LEAD) return this.linger(r, -gap - LEAD);
    } else this.plans[r.id] = null;
    this.raging(r, this.prey(r, gap), () => this.bots.drive(r));
    r.controls.move = this.fires(r, this.race.moves.target(r));
  }

  /** Whom an attacker goes for: the tanker, or one of those who keep them from it. */
  private prey(r: Racer, gap: number): Racer {
    const { heist, race } = this;
    const t = heist.tanker;
    if (gap < PICK.near) return t;
    let [best, most]: [Racer, number] = [t, (r.id >> 1) % 2 ? Infinity : PICK.way];
    for (const o of race.racers) {
      if (!heist.guards(o) || !o.vehicle.crewed || o.vehicle.ghost || o.wait) continue;
      const far = o.progress - r.progress;
      // Whoever is beside the tanker or ahead of it is in nobody's way.
      if (far > -4 && far < most && o.progress < t.progress - 3) [best, most] = [o, far];
    }
    return best;
  }

  /** They have only this one in mind while they do this. */
  private raging(r: Racer, at: Racer, act: () => void): void {
    r.fury = { at: at.id, left: 9 };
    act();
    r.fury = null;
  }

  /** Whether they have a clean line to somebody for a rocket, and nobody else has just hit them. */
  private fires(r: Racer, at: Racer | null): boolean {
    let on = false;
    if (at) this.raging(r, at, () => (on = this.race.moves.wise(r, () => false, at)));
    return on;
  }

  /** The tanker keeps to the main road, where the checkpoints are, and backs away from whatever it is stuck on. */
  private haul(t: Racer): void {
    const { time, world } = this.race;
    const { straight } = this.heist.road;
    if (t.branchPick.some((pick, i) => pick !== straight[i])) t.branchPick = [...straight];
    this.bots.drive(t);
    this.oils(t);
    const stands = time > this.heist.from + 2 && !t.wait && Math.abs(t.vehicle.speed) < 1.5;
    this.stuck = stands ? this.stuck + world.timestep : 0;
    if (this.stuck > BACK.after) [this.stuck, this.backs] = [0, BACK.long];
    if ((this.backs -= world.timestep) > 0) Object.assign(t.controls, { throttle: 0, brake: 1, steer: -Math.sign(t.controls.steer), boost: false });
  }

  /** It keeps the oil for a rocket right behind it. */
  private oils(t: Racer): void {
    const { moves, world } = this.race;
    const { pos, fwd } = t.vehicle;
    const near = moves.missiles.some((m) => {
      const way = sub(m.pos, pos);
      return m.at === t.id && len(way) < OILS.near && dot(way, fwd) < 0;
    });
    this.chased = near ? this.chased + world.timestep : 0;
    t.controls.move = this.chased > OILS.slow;
  }

  /** From the main road, the next short cut brings them back to the tanker. */
  private shorten(r: Racer): void {
    const { net } = this.race.track;
    if (!net || !this.heist.road.isMain(r.route) || !r.route.next?.length) return;
    const cut = r.route.next.findIndex((q) => q.name.startsWith('cut'));
    if (cut >= 0) r.branchPick[r.route.end!] = cut;
  }

  /** The crossing ahead of them at which they wait, if there is one. */
  private plan(r: Racer): { x: Crossing; slack: number } | null {
    const { d } = this.race.track.sampleAt(r.route, r.s);
    const old = this.plans[r.id];
    if (old) return old.x.route === r.route && d < old.x.d + 5 ? old : null;
    const x = this.heist.road.crossings.filter((q) => q.route === r.route && q.d - d > (q.run > 60 ? 100 : 35)).sort((a, b) => a.d - b.d)[0];
    return x ? (this.plans[r.id] = { x, slack: (this.rand() + this.rand() - 1) * CROSS.off }) : null;
  }

  /** How many seconds somebody needs to get there from where they are. */
  private takes(r: Racer, left: number): number {
    const { spec, speed } = r.vehicle;
    const top = Math.min(spec.vmax, 30) * 0.8;
    if (speed > 15) return left / Math.max(speed, top * 0.9);
    const pull = spec.accel * 0.62;
    const ramp = (top * top - speed ** 2) / (2 * pull);
    return left < ramp ? (Math.sqrt(speed ** 2 + 2 * pull * left) - speed) / pull : (top - speed) / pull + (left - ramp) / top;
  }

  /** They stand beside a crossing until the tanker is so near that both get there at the same time, and then go for its side. */
  private wait(r: Racer, t: Racer, { x, slack }: { x: Crossing; slack: number }, d: number): void {
    const { race } = this;
    const { vehicle: v, controls: c } = r;
    const left = x.d - d;
    const due = race.track.apart(t.s, x.s) / Math.max(12, t.vehicle.speed) + slack;
    this.bots.drive(r);
    c.move = false;
    // They are not stuck, they only wait.
    r.farAt = race.time;
    if (due > this.takes(r, left) + CROSS.early) {
      const room = left - x.run;
      this.slow(r, room > 0 ? Math.sqrt(2 * 6 * room) : 0);
      r.trouble = 0;
      return;
    }
    const way = sub(t.vehicle.pos, v.pos);
    const far = Math.hypot(way.x, way.z);
    if (far < CROSS.aim && v.grounded) {
      // Straight for where it will be.
      const vel = t.vehicle.body.linvel();
      const k = far / Math.max(14, v.speed + 6);
      const [ax, az] = [way.x + vel.x * k, way.z + vel.z * k];
      const angle = Math.atan2(az * v.fwd.x - ax * v.fwd.z, ax * v.fwd.x + az * v.fwd.z);
      if (Math.abs(angle) < 1.2) Object.assign(c, { steer: clamp(angle * 2.6, -1, 1), throttle: 1, brake: 0 });
    }
    if (v.grounded && left > 30) c.throttle = 1;
    if (left < CROSS.boost && r.fuel > 0.1 && v.speed > 14) c.boost = true;
    c.move = this.fires(r, race.moves.target(r));
  }

  /** They have nothing to wait beside, so they let the tanker come. */
  private linger(r: Racer, far: number): void {
    this.bots.drive(r);
    const near = clamp(far / LEAD, 0, 1);
    this.slow(r, 26 * (1 - near) + 3 * near);
    if (r.vehicle.speed > 4) return;
    r.farAt = this.race.time;
    r.trouble = Math.min(r.trouble, 1);
  }

  private slow({ vehicle: { speed }, controls }: Racer, most: number): void {
    if (speed > most + 1) Object.assign(controls, { throttle: 0, brake: speed > 0.6 ? 0.8 : 0, boost: false });
    else if (most < 1) Object.assign(controls, { throttle: 0, brake: 0, handbrake: true, boost: false });
  }
}
