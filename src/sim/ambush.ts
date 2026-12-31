import { steerAt } from './arc';
import { between } from './cast';
import type { Bots } from './bots';
import { Escorts, GUARDS } from './escorts';
import type { Crossing } from './haul';
import type { Heist } from './heist';
import { clamp, rng } from './noise';
import type { Race, Racer } from './race';
import { besides, touches } from './shove';
import type { Tank } from './tank';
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

/** The bots look so often who stays with their tanker and who attacks, in seconds. */
const SORTS = 0.4;
/** So many stay with it: usually, when it leads, and when it is more than `far` metres behind the first one. */
const STAY = { usual: 2, first: 3, late: 1, far: 70 };
/** Whom an attacker goes for: the nearest tanker, where the leading one counts as so many metres nearer, the one that they are after already as `keeps`, and one that a teammate is after as `mates` further. */
const PICK = { first: 60, keeps: 35, mates: 45 };
/** Whoever has leaned on a tanker for `lean` seconds backs off, until there are `room` metres for a run-up or `long` seconds are over. They boost into it from `run` metres away, once it is in front of them: 1 is right ahead, and 0 beside them. */
const OFF = { lean: 0.3, room: 17, long: 3.2, run: 26, faces: 0.95 };

/** Drives the bots of a heist: each tanker down the main road, some of its team with it as `Escorts` says, and the others against the tankers of the other teams, from behind, from in front and from the side. */
export class Ambush {
  private readonly rand: () => number;
  /** Where each of them waits for a tanker, and how many seconds too early or too late they come. */
  private readonly plans: ({ x: Crossing; slack: number } | null)[] = [];
  /** How long a tanker has stood still, how long it still backs off, and for how long a rocket has been after it. */
  private readonly stuck: { still: number; backs: number; chased: number }[];
  /** The tanker that each attacker is after, for how long they have leaned on it, and for how long they still back off. */
  private readonly prey: (Tank | null)[] = [];
  private readonly leans: number[];
  private readonly offs: number[];
  private readonly escorts: readonly Escorts[];
  private sortedAt = -9;

  constructor(private readonly race: Race, private readonly heist: Heist, private readonly bots: Bots, seed: number) {
    this.rand = rng(seed + 1974);
    this.escorts = heist.tanks.map((t) => new Escorts(race, heist, t, bots, (r, at) => this.fires(r, at)));
    this.stuck = heist.tanks.map(() => ({ still: 0, backs: 0, chased: 0 }));
    this.leans = race.racers.map(() => 0);
    this.offs = race.racers.map(() => 0);
    for (const r of race.racers) this.moved(r);
  }

  /** The bots of one team that stay with their tanker, sorted by what they do there. */
  with(t: Tank): Escorts {
    return this.escorts[t.team];
  }

  /** The tanker that a bot is after, or null for whoever stays with their own. */
  after(r: Racer): Tank | null {
    return this.prey[r.id] ?? null;
  }

  /** Somebody goes on from another place. */
  moved(r: Racer): void {
    this.plans[r.id] = null;
    const { net } = this.race.track;
    [this.leans[r.id], this.offs[r.id]] = [0, 0];
    if (this.heist.isTanker(r)) Object.assign(this.stuck[this.heist.side(r)], { still: 0, backs: 0 });
    if (net) r.branchPick = Object.keys(net.places).map((name) => Math.floor(this.rand() * net.ways.filter((w) => w.from === name).length));
    else this.bots.pickBranches(r);
  }

  drive(r: Racer): void {
    const { heist, race } = this;
    if (heist.isTanker(r)) return this.haul(r);
    // Nobody is after a wreck.
    if (!GUARDS.on || heist.ended !== null || !heist.left.length) return this.along(r);
    if (Math.abs(race.time - this.sortedAt) > SORTS) this.sort();
    const t = this.prey[r.id];
    if (t && t.fate === null) return this.attack(r, heist.at(t));
    if (heist.own(r).fate !== null) return this.along(r);
    this.straight(r);
    this.with(heist.own(r)).drive(r);
  }

  private along(r: Racer): void {
    this.straight(r);
    this.bots.drive(r);
  }

  private straight(r: Racer): void {
    const { straight } = this.heist.road;
    if (r.branchPick.some((pick, i) => pick !== straight[i])) r.branchPick = [...straight];
  }

  /** Every team shares out its bots anew: some stay with the tanker, the more the better it does, and the others each go for one of another team. */
  private sort(): void {
    const { race, heist, prey } = this;
    this.sortedAt = race.time;
    const { lead } = heist;
    for (const own of heist.tanks) {
      const t = heist.at(own);
      const all = race.racers.filter((r) => r.bot && !heist.isTanker(r) && heist.own(r) === own);
      const stay = own.fate !== null ? 0 : own === lead ? STAY.first : heist.far(lead) - heist.far(own) > STAY.far ? STAY.late : STAY.usual;
      // The nearest ones stay, and whoever does so already before anybody else.
      const far = (r: Racer): number => Math.abs(r.progress - t.progress) + (prey[r.id] ? 30 : 0) + (r.vehicle.crewed ? 0 : 40);
      all.sort((a, b) => far(a) - far(b));
      const near = all.slice(0, stay);
      for (const r of near) prey[r.id] = null;
      const taken: Tank[] = [];
      const others = heist.left.filter((o) => o !== own);
      for (const r of all.slice(stay)) {
        const gap = (o: Tank): number => Math.abs(heist.at(o).progress - r.progress) - (o === lead ? PICK.first : 0) - (prey[r.id] === o ? PICK.keeps : 0) + PICK.mates * taken.filter((q) => q === o).length;
        const best = others.length ? others.reduce((a, b) => (gap(b) < gap(a) ? b : a)) : null;
        prey[r.id] = best;
        if (best) taken.push(best);
      }
      if (own.fate === null) this.with(own).sort(near.filter((r) => this.with(own).there(r)));
    }
  }

  /** Goes for a tanker of another team. Whoever has hit it backs off and comes again, because leaning on it brings little. */
  private attack(r: Racer, t: Racer): void {
    const { track, world } = this.race;
    const { id, vehicle: v, controls: c } = r;
    const gap = t.progress - r.progress;
    if (gap > LOST) this.shorten(r);
    if (gap < LEVEL) {
      const plan = this.plan(r);
      if (plan) return this.wait(r, t, plan, track.sampleAt(r.route, r.s).d);
      if (gap < -LEAD) return this.linger(r, -gap - LEAD);
    } else this.plans[id] = null;
    this.leans[id] = touches(t, r) ? this.leans[id] + world.timestep : 0;
    if (this.leans[id] > OFF.lean) [this.leans[id], this.offs[id]] = [0, OFF.long];
    if (this.offs[id] > 0) this.back(r, t);
    else {
      this.raging(r, t, () => this.bots.drive(r));
      if (gap > 0 && gap < OFF.run && v.grounded && v.speed > 12 && r.fuel > 0.08 && this.faces(r, t)) Object.assign(c, { throttle: 1, brake: 0, boost: true });
    }
    c.move = this.fires(r, this.race.moves.target(r));
  }

  /** Whether somebody is right in front of them. */
  private faces({ vehicle: v }: Racer, { vehicle: { pos } }: Racer): boolean {
    const way = sub(pos, v.pos);
    return dot(way, v.fwd) > Math.hypot(way.x, way.z) * OFF.faces;
  }

  /** Lets go of a tanker and falls back beside its way, until there is room for a run-up. */
  private back(r: Racer, t: Racer): void {
    const { vehicle: v, controls: c } = r;
    const q = besides(t, r);
    this.offs[r.id] = -q.ahead > OFF.room ? 0 : this.offs[r.id] - this.race.world.timestep;
    this.bots.drive(r);
    const slower = t.vehicle.speed - (Math.abs(q.ahead) < 6 ? 7 : 5);
    Object.assign(c, { throttle: v.speed < slower ? 0.7 : 0, brake: v.speed > slower + 1 ? 0.7 : 0, boost: false, bomb: false });
    if (q.aside < 0.8 && q.ahead > -8 && v.speed > 5) c.steer = clamp(c.steer + (Math.sign(q.across) || 1) * 0.35, -1, 1);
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

  /** A tanker keeps to the main road, where the checkpoints are, and backs away from whatever it is stuck on. */
  private haul(t: Racer): void {
    const { time, world } = this.race;
    const own = this.stuck[this.heist.side(t)];
    this.along(t);
    this.oils(t, own);
    const stands = time > this.heist.from + 2 && !t.wait && Math.abs(t.vehicle.speed) < 1.5;
    own.still = stands ? own.still + world.timestep : 0;
    if (own.still > BACK.after) Object.assign(own, { still: 0, backs: BACK.long });
    if ((own.backs -= world.timestep) > 0) Object.assign(t.controls, { throttle: 0, brake: 1, steer: -Math.sign(t.controls.steer), boost: false });
  }

  /** It keeps the oil for a rocket right behind it. */
  private oils(t: Racer, own: { chased: number }): void {
    const { moves, world } = this.race;
    const { pos, fwd } = t.vehicle;
    const near = moves.missiles.some((m) => {
      const way = sub(m.pos, pos);
      return m.at === t.id && len(way) < OILS.near && dot(way, fwd) < 0;
    });
    own.chased = near ? own.chased + world.timestep : 0;
    t.controls.move = own.chased > OILS.slow;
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
    return x ? (this.plans[r.id] = { x, slack: (this.rand() + this.rand() - 1) * between(this.race.bite, 3 * CROSS.off, CROSS.off) }) : null;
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
      if (Math.abs(angle) < 1.2) Object.assign(c, { steer: steerAt(v, ax, az), throttle: 1, brake: 0 });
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
