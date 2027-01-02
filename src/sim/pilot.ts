import { tideAt, type Arena } from './arena';
import { between, STEPS, topOf, type Bite } from './cast';
import type { Contest } from './contest';
import { habitsOf, type Habits } from './habits';
import type { Field } from './nav';
import { gasFor, steerTo } from './arc';
import { clamp } from './noise';
import type { Race, Racer } from './race';
import { slowly, easing } from './vehicle';

/** What a bot has in mind. */
export interface Mind {
  /** The crossing that they like at the moment. */
  pick: number;
  side: number;
  /** Where they steer to, and how fast they may be there. */
  x: number;
  z: number;
  most: number;
  /** They are on the run-up of a jump, or in the air. */
  jump: boolean;
  /** They have reached the place in front of a jump, and turn towards it there. */
  lines: boolean;
  /** Somebody they want to hit. */
  prey: Racer | null;
  /** They are on their way out of the hole under a jump. */
  climbs: boolean;
  /** How long they have hardly moved, how long they still drive backwards, and where they were a while ago. */
  still: number;
  back: number;
  was: { x: number; z: number; at: number };
}

/** A place to go to, the way there when it is not right in front of them, and how fast they may arrive. */
export interface Goal { x: number; z: number; way: Field | null; most?: number; /** Whoever they are after. */ who?: Racer }

/** How fast somebody has to be at the lip of a jump, and from how far away they line up for it, in metres. */
const LEAP = { pace: 22.5, from: 62, lip: 7 };
/** How much boost has to be there before they use it: in front of a jump, and anywhere else. In an arena with jumps they keep so much more for `later`, and in an easy game `gentle` more. */
const SAVES = { jump: 0.05, usual: 0.25, later: 0.4, gentle: 0.45 };
/** Whoever comes this `near` to the place where they line up turns towards the jump, until they are `lost` metres away from it or have less than `last` metres left for the run-up. Whoever has to turn right round does that `round` metres before the foot of the ramp. */
const LINES = { near: 6, lost: 18, last: 22, round: 16 };
/** They think again after this many steps in carnage, and after so many more for each level below it. The easier the game, the later they notice what others do. */
const THINK = { least: 4, more: 6 };
/** How hard they brake and turn, in m/s². */
const HARD = { brake: 9, turn: 9.5 };
/** Whoever hunts boosts as soon as they may be this much faster than they are, in m/s, and keeps so much of it. In an easy game they keep `gentle` more. */
const RUSH = { more: 6, saves: 0.12, gentle: 0.2 };
/** For how long they drive backwards to turn round in a narrow place, and when they are stuck, in seconds. */
const BACK = { turns: 2, stuck: 1.1 };
/** They pull the handbrake when they have to turn by more than `angle` at a speed between these, in m/s, until the back is this far out, in radians. */
const HAND = { angle: 1.1, from: 5, to: 15, slide: 0.7 };
/** Whoever is this cunning pushes people into the lava on purpose. */
const SLY = 0.35;
/** How much of that is left on ice. */
const SLICK = 0.45;

/** Drives the bots on an arena: along a way, round whatever is in it, and out of trouble. What they want is up to `goal` and `hunt`. */
export abstract class Pilot<M extends Mind = Mind> {
  protected readonly minds: M[];
  /** How each of them plays. */
  readonly habits: Habits[];

  constructor(protected readonly race: Race, protected readonly contest: Contest, protected readonly rand: () => number, fresh: (r: Racer, mind: Mind) => M) {
    this.habits = race.racers.map(() => habitsOf(race.mode, race.bite));
    this.minds = race.racers.map((r) => fresh(r, { pick: 0, side: 0, x: 0, z: 0, most: 40, jump: false, lines: false, prey: null, climbs: false, still: 0, back: 0, was: { x: 0, z: 0, at: 0 } }));
  }

  /** The habits that count for them now. */
  protected own(r: Racer): Habits {
    return this.habits[r.id];
  }
  /** On which level they play now. */
  protected bite(_r: Racer): Bite {
    return this.race.bite;
  }
  /** Whether they are in a hurry, so that they boost as soon as it helps. */
  protected rushes(_r: Racer): boolean {
    return false;
  }

  /** Where they want to go. */
  protected abstract goal(r: Racer): Goal;
  /** Somebody whom they can hit from here. */
  protected abstract hunt(r: Racer): Racer | null;
  /** Whether they drop a bomb now. */
  protected abstract bombs(r: Racer): boolean;
  /** How far they steer away from somebody on the other side, who is `ahead` metres in front of them and `off` to the right. */
  protected shy(_r: Racer, _o: Racer, _ahead: number, _off: number): number {
    return 0;
  }
  /** Runs in every step, for whoever wants to know that they have got somewhere. */
  protected passes(_r: Racer, _mind: M): void {}

  /** They have been put somewhere else. */
  moved(r: Racer): void {
    const { x, z } = r.vehicle.pos;
    Object.assign(this.minds[r.id], { still: 0, back: 0, side: 0, jump: false, lines: false, prey: null, was: { x, z, at: this.race.time } });
  }

  protected far(r: Racer, o: { x: number; z: number }): number {
    const { x, z } = r.vehicle.pos;
    return Math.hypot(o.x - x, o.z - z);
  }

  protected there(r: Racer): boolean {
    return !this.contest.out(r) && r.vehicle.crewed;
  }

  /** The jump whose hole somebody lies in, if there is a way out of it. */
  private hole(r: Racer): Arena['crossings'][number] | undefined {
    const { x, y, z } = r.vehicle.pos;
    return this.contest.arena.crossings.find((q) => {
      if (!q.out || y > q.out.below || Math.hypot(q.x - x, q.z - z) > 23) return false;
      // The open floor in front of the hole is no part of it.
      const [dx, dz] = [q.out.x - q.x, q.out.z - q.z];
      return ((x - q.x) * dx + (z - q.z) * dz) / Math.hypot(dx, dz) < 15;
    });
  }
  /**
   * The ways of `nav` follow the road over a jump and know nothing of the hole below it. So whoever fell short drives out of
   * it first, and whoever is after somebody down there drives in from the same side.
   */
  private fallen(r: Racer, goal: Goal): Goal {
    const own = this.hole(r);
    const prey = goal.who ?? this.race.racers.find((o) => o !== r && Math.hypot(o.vehicle.pos.x - goal.x, o.vehicle.pos.z - goal.z) < 4);
    const there = prey && this.hole(prey);
    this.minds[r.id].climbs = !!own && own !== there;
    if (prey && there && (!own || own === there)) {
      const { x, z, below } = there.out!;
      if (own || (r.vehicle.pos.y < below && this.far(r, there.out!) < 14)) return { x: prey.vehicle.pos.x, z: prey.vehicle.pos.z, way: null, most: 16 };
      return { x, z, way: this.contest.nav.to(x, z, false) };
    }
    return own ? { x: own.out!.x, z: own.out!.z, way: null, most: 12 } : goal;
  }

  protected think(r: Racer): void {
    const { nav } = this.contest;
    const mind = this.minds[r.id];
    const own = this.own(r);
    const v = r.vehicle;
    const { pos, fwd } = v;
    const speed = Math.max(0, v.speed);
    const hold = this.holds(pos.x + fwd.x * speed * 0.4, pos.z + fwd.z * speed * 0.4);
    const goal = this.fallen(r, this.goal(r));
    mind.most = 60;
    mind.jump = false;
    const { lines } = mind;
    mind.lines = false;
    mind.prey = this.hunt(r);
    if (mind.prey) {
      const w = mind.prey.vehicle;
      const lead = Math.min(0.8, this.far(r, w.pos) / Math.max(12, speed)) * own.lead;
      const vel = w.body.linvel();
      const [sx, sz] = this.push(r, mind.prey);
      const [x, z] = [w.pos.x + vel.x * lead + sx, w.pos.z + vel.z * lead + sz];
      // They must be able to stop behind them, too.
      const [fx, fz] = [(x - pos.x) * 1.2, (z - pos.z) * 1.2];
      if (nav.clear(pos.x, pos.z, pos.x + fx, pos.z + fz, 4)) return void Object.assign(mind, { x, z });
    }
    if (!goal.way || (this.far(r, goal) < 22 && nav.clear(pos.x, pos.z, goal.x, goal.z, 3))) {
      mind.most = goal.most ?? (goal.way ? (10 + this.far(r, goal) * 0.7) * own.arrive : 12);
      return void Object.assign(mind, { x: goal.x, z: goal.z });
    }
    let path = nav.path(goal.way, pos.x, pos.z, 50 + speed * 2);
    const hole = path.find(([x, z]) => nav.kindAt(x, z) === 'gap');
    const leap = hole && v.grounded ? this.leap(r, mind, hole, lines) : null;
    if (leap === 'goes') return;
    if (leap) path = nav.path(leap.way, pos.x, pos.z, 50 + speed * 2);
    const gap = path.findIndex(([x, z]) => nav.kindAt(x, z) === 'gap');
    // The furthest place on the way that they can see, without getting closer to lava than the way itself does.
    let least = 4;
    // Over a ramp or a steep hill they would fly, and land who knows where.
    let smooth = !nav.roughAt(pos.x, pos.z);
    let at = Math.min(1, path.length - 1);
    const reach = (10 + speed * 1.1) * own.look;
    path.forEach(([x, z], i) => {
      if (i * 2.5 > reach || (gap >= 0 && i >= gap)) return;
      least = Math.min(least, nav.roomAt(x, z) * 0.75);
      smooth &&= !nav.roughAt(x, z);
      if (i > at && nav.clear(pos.x, pos.z, x, z, least, smooth)) at = i;
    });
    if (path.length < 2) return void Object.assign(mind, { x: path[0]?.[0] ?? goal.x, z: path[0]?.[1] ?? goal.z, most: 10 });
    [mind.x, mind.z] = path[at];
    // How fast they may be there follows from the bend after it.
    const next = path[Math.min(path.length - 1, at + 6)];
    const [ax, az] = [mind.x - pos.x, mind.z - pos.z];
    const [bx, bz] = [next[0] - mind.x, next[1] - mind.z];
    const [a, b] = [Math.hypot(ax, az), Math.hypot(bx, bz)];
    if (b > 4 && a > 1) {
      const turn = Math.acos(clamp((ax * bx + az * bz) / (a * b), -1, 1));
      mind.most = Math.sqrt(hold * ((HARD.turn * own.turn * 11) / (turn + 0.02) + 2 * HARD.brake * own.brake * Math.max(0, a - 4)));
    }
    const off = Math.abs(Math.atan2(ax * -fwd.z + az * fwd.x, ax * fwd.x + az * fwd.z));
    if (off > 0.15) mind.most = Math.min(mind.most, Math.max(7, Math.sqrt((hold * HARD.turn * own.turn * a) / (2 * Math.sin(Math.min(off, 1.57))))));
    // A narrow place needs a steady hand, and the paths over the lake start with a drop.
    const soon = path.slice(0, Math.max(3, Math.ceil(speed / 2.5)));
    const tight = Math.min(...soon.map(([x, z]) => nav.roomAt(x, z)));
    if (soon.some(([x, z]) => nav.kindAt(x, z) === 'flood')) mind.most = Math.min(mind.most, 13);
    if (leap) mind.most = Math.min(mind.most, leap.most);
    if (tight < 13) mind.most = Math.min(mind.most, (8 + tight * 1.5) * own.tight);
    if (goal.most && this.far(r, goal) < 40) mind.most = Math.min(mind.most, goal.most);
  }

  /**
   * A jump is taken straight and fast. Whoever is lined up for it goes, and everybody else gets the way to the place in
   * front of it first. It is null when the jump is still far away.
   */
  protected leap(r: Racer, mind: M, [gx, gz]: [number, number], lines: boolean): { way: Field; most: number } | 'goes' | null {
    const { arena, nav } = this.contest;
    const { pos, fwd, speed } = r.vehicle;
    const far = (c: { x: number; z: number }): number => Math.hypot(c.x - gx, c.z - gz);
    const q = arena.crossings.filter((c) => c.jump).sort((a, b) => far(a) - far(b))[0];
    const [jx, jz] = [q.x - q.jump!.x, q.z - q.jump!.z];
    const long = Math.hypot(jx, jz);
    const least = q.jump!.pace ?? LEAP.pace;
    // From the other shore it goes the other way.
    const s = (gx - q.x) * jx + (gz - q.z) * jz < 0 ? 1 : -1;
    const [dx, dz] = [(jx / long) * s, (jz / long) * s];
    const along = (pos.x - q.x) * dx + (pos.z - q.z) * dz;
    const side = (pos.x - q.x) * -dz + (pos.z - q.z) * dx;
    const left = -LEAP.lip - along;
    if (left > LEAP.from + 40) return null;
    const askew = Math.abs(Math.atan2(fwd.x * -dz + fwd.z * dx, fwd.x * dx + fwd.z * dz));
    const pace = Math.sqrt(Math.max(0, speed) ** 2 + 2 * 8 * Math.max(0, left));
    // Close to the lip there is no way back.
    const lined = (left < 6 && Math.abs(side) < 10 && speed > least - 4) || (left < LEAP.from && Math.abs(side) < 3 + left * 0.1 && askew < 0.12 + left * 0.012 && pace > least);
    if (!lined) {
      // Whoever comes from the shore has to turn right round, and needs more room for the run-up after that.
      const back = long + (askew > 1.6 ? LINES.round : 6);
      const [x, z] = nav.nearest(q.x - dx * back, q.z - dz * back);
      const [ax, az] = [x - pos.x, z - pos.z];
      const away = Math.hypot(ax, az);
      // From there on only the jump counts. Whoever comes in at the wrong angle and still wants to be at that very place drives round it for ever.
      mind.lines = left > LINES.last && away < (lines ? LINES.lost : LINES.near);
      if (mind.lines) {
        Object.assign(mind, { x: q.x + dx * (along + 12), z: q.z + dz * (along + 12), most: askew > 0.6 ? 7 : 14 });
        return 'goes';
      }
      // They arrive there so slowly that they can turn towards the jump.
      const turn = away < 3 ? askew : Math.acos(clamp((ax * dx + az * dz) / away, -1, 1));
      return { way: nav.to(x, z, false), most: Math.sqrt(90 / (turn + 0.05) + 2 * HARD.brake * Math.max(0, away - 6)) };
    }
    const look = along + 9 + Math.max(0, speed) * 0.5;
    Object.assign(mind, { x: q.x + dx * look, z: q.z + dz * look, most: 60, jump: left < 28 });
    return 'goes';
  }

  /**
   * Where to hit somebody, as a step to the side of their middle. When there is lava beside them, that is the side away from
   * it, so that they are pushed in. Only a cunning bot thinks of that.
   */
  protected push(r: Racer, prey: Racer): [x: number, z: number] {
    if (this.bite(r) === 'easy' || (r.mind?.sly ?? 0) < SLY) return [0, 0];
    const { nav } = this.contest;
    const [{ pos }, w] = [r.vehicle, prey.vehicle];
    const [dx, dz] = [w.pos.x - pos.x, w.pos.z - pos.z];
    const far = Math.hypot(dx, dz) || 1;
    // To the right of the line between the two.
    const [ox, oz] = [-dz / far, dx / far];
    const hot = (k: number): boolean => [5, 9, 13].some((d) => ['lava', 'gap'].includes(nav.kindAt(w.pos.x + ox * d * k, w.pos.z + oz * d * k)));
    const [left, right] = [hot(-1), hot(1)];
    if (left === right) return [0, 0];
    const step = (right ? -1 : 1) * w.spec.half.x;
    return [ox * step, oz * step];
  }

  /** How well the ground holds a vehicle, from 0 to 1. */
  protected holds(x: number, z: number): number {
    return this.contest.nav.kindAt(x, z) === 'ice' ? SLICK : 1;
  }

  /** Lava that they would slide into if nothing changed. */
  protected danger(r: Racer): boolean {
    const { nav } = this.contest;
    const { pos, body } = r.vehicle;
    const v = body.linvel();
    const pace = Math.hypot(v.x, v.z);
    // Whoever is down in a hole already cannot fall into it.
    if (pace < 2 || this.hole(r)) return false;
    const tide = tideAt(this.race.time + 0.8) === 2 && nav.kindAt(pos.x, pos.z) !== 'flood';
    const stop = (pace * pace) / (2 * 8.5 * this.holds(pos.x, pos.z)) * this.own(r).danger + 2;
    for (let d = 3; d < stop; d += 2.5) {
      const kind = nav.kindAt(pos.x + (v.x / pace) * d, pos.z + (v.z / pace) * d);
      if (kind === 'wall') return false;
      if (kind === 'lava' || kind === 'gap' || (tide && kind === 'flood')) return true;
    }
    return false;
  }

  /** Whether a foe is close behind them. */
  protected chased(r: Racer): boolean {
    const { pos, fwd } = r.vehicle;
    return this.race.racers.some((o) => {
      if (this.contest.friends(r, o) || !this.there(o)) return false;
      const [dx, dz] = [o.vehicle.pos.x - pos.x, o.vehicle.pos.z - pos.z];
      const back = -(dx * fwd.x + dz * fwd.z);
      return back > 7 && back < 26 && Math.abs(dx * -fwd.z + dz * fwd.x) < 3.5;
    });
  }

  drive(r: Racer): void {
    const { race, contest } = this;
    const { nav } = contest;
    const mind = this.minds[r.id];
    const own = this.own(r);
    const v = r.vehicle;
    const { pos } = v;
    const c = r.controls;
    Object.assign(c, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, bomb: false, move: false });
    if (contest.over) c.brake = v.speed > 1 ? 1 : 0;
    // Nobody is stuck while they may not drive.
    if (contest.held(r)) mind.was.at = race.time;
    if (contest.over || contest.held(r) || race.time < 0) return;

    this.passes(r, mind);
    if ((Math.round(race.time / race.world.timestep) + r.id) % (THINK.least + THINK.more * (3 - STEPS[this.bite(r)])) === 0 || !mind.x) this.think(r);
    const [tx, tz] = [mind.x - pos.x, mind.z - pos.z];
    const speed = Math.max(0, v.speed);
    let push = 0;
    let behind = Infinity;
    for (const b of race.bombs.list) {
      const [dx, dz] = [b.pos.x - pos.x, b.pos.z - pos.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const off = dx * -v.fwd.z + dz * v.fwd.x;
      // Most of them see a bomb in time, but not on a bridge.
      if ((r.id + b.id) % 3 && ahead > 0 && ahead < 8 + speed && Math.abs(off) < 3 && nav.roomAt(pos.x, pos.z) > 7) push += off > 0 ? -0.35 : 0.35;
    }
    for (const o of race.racers) {
      // Friends do not push each other.
      if (o === r || o === mind.prey || mind.jump) continue;
      const [dx, dz] = [o.vehicle.pos.x - pos.x, o.vehicle.pos.z - pos.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const off = dx * -v.fwd.z + dz * v.fwd.x;
      if (contest.friends(r, o)) {
        // They make room for a friend in good time, and they brake when there is no room.
        const theirs = o.vehicle.body.linvel();
        const closing = speed - (theirs.x * v.fwd.x + theirs.z * v.fwd.z);
        const long = v.spec.half.z + o.vehicle.spec.half.z;
        // Their carrier comes up from behind, so they clear the way.
        if (contest.laden(o) && ahead < 0 && closing < -0.5 && Math.abs(off) < 4 && -ahead < long + 4 - closing * 1.5 && nav.roomAt(pos.x, pos.z) > 5) push += off > 0 ? -0.4 : 0.4;
        if (ahead <= 0 || closing < 0.5 || Math.abs(off) > 3.4 || ahead > long + 3 + closing * 1.2) continue;
        if (nav.roomAt(pos.x, pos.z) > 5) push += off > 0 ? -0.4 : 0.4;
        if (Math.abs(off) < 2.6) behind = Math.min(behind, Math.max(4, speed - closing + (ahead - long - 1.5) * 1.2));
        continue;
      }
      push += this.shy(r, o, ahead, off);
      if (ahead > 0 && ahead < 5 + speed * 0.6 && Math.abs(off) < 2.6 && o.vehicle.speed < speed + 1 && nav.roomAt(pos.x, pos.z) > 5) push += off > 0 ? -0.2 : 0.2;
    }
    const vel = v.body.linvel();
    const slip = speed > 6 ? Math.atan2(vel.x * -v.fwd.z + vel.z * v.fwd.x, speed) : 0;
    // A bot's bike slides round every bend, so what counts is where it goes and not where its nose points.
    const bike = v.kind === 'bike';
    const angle = Math.atan2(tx * -v.fwd.z + tz * v.fwd.x, tx * v.fwd.x + tz * v.fwd.z) - (bike ? slip : 0);
    // With the wheel all the way round, a slow vehicle spins on the spot.
    const wheel = 1 - 0.3 * slowly(speed);
    c.steer = clamp((angle + clamp(push, -0.5, 0.5) + (bike ? 0 : slip * 0.4)) * 2.6, -wheel, wheel);
    let gas = easing(c.steer, speed);
    if (v.pro) {
      const to = steerTo(v, angle + clamp(push, -0.5, 0.5), Math.min(Math.hypot(tx, tz), 5 + speed * 0.6), slip, this.holds(pos.x, pos.z));
      [c.steer, gas] = [to.steer, gasFor(to.used, slip)];
    }
    // Everybody has the same car on every level, and only in carnage they go all the way.
    const top = topOf(this.bite(r), race.mode);
    let most = Math.min(mind.most, behind) * top;
    if (!mind.jump && v.grounded && this.danger(r)) most = 0;
    c.throttle = speed < most && (this.bite(r) === 'carnage' || speed < v.spec.vmax * v.boost * top) ? gas : 0;
    c.brake = speed > most + 2 ? clamp((speed - most) / 6, 0.25, 1) : 0;
    if (Math.abs(angle) > 1.3 && speed > 8) Object.assign(c, { brake: 0.7, throttle: v.pro ? 0 : c.throttle });
    // With the handbrake they come round where there is no room for a wide bend.
    if (v.pro && Math.abs(angle) > HAND.angle * own.hand && speed > HAND.from && speed < HAND.to && -slip * Math.sign(angle) < HAND.slide) Object.assign(c, { handbrake: true, steer: Math.sign(angle) });
    const rush = this.rushes(r);
    const straight = Math.abs(angle) < 0.2 * own.askew && most > (rush ? Math.min(v.spec.vmax, speed + RUSH.more * own.rush) : v.spec.vmax);
    const far = Math.hypot(tx, tz);
    // Where there are jumps they keep some of their boost for the next one.
    const later = !mind.jump && contest.arena.crossings.some((q) => q.jump) ? SAVES.later : 0;
    c.boost = v.grounded > 1 && r.fuel > (v.lit ? v.dregs : mind.jump ? SAVES.jump : (rush ? RUSH.saves : SAVES.usual + later) * own.save + between(this.bite(r), rush ? RUSH.gentle : SAVES.gentle, 0)) && straight && (mind.jump || (mind.prey ? far > 6 * own.boost : far > 24 * own.boost && nav.roomAt(pos.x, pos.z) > 6));
    c.bomb = this.bombs(r);
    c.move = race.moves.wise(r, (metres) => Math.abs(angle) < 0.2 && nav.clear(pos.x, pos.z, pos.x + v.fwd.x * metres, pos.z + v.fwd.z * metres, 4), mind.prey, own.hop);
    if (!v.grounded) Object.assign(c, { throttle: 0.5, brake: 0, steer: 0, boost: false });
    this.free(r, mind, angle);
  }

  /** There is no room to turn round by `angle` without driving backwards. */
  protected narrow(r: Racer, _angle: number): boolean {
    const { x, z } = r.vehicle.pos;
    return this.contest.nav.roomAt(x, z) < 9;
  }

  /** Gets away from whatever they are stuck on: backwards first, and later with some help. */
  protected free(r: Racer, mind: M, angle: number): void {
    const { time } = this.race;
    const { pos, speed, grounded } = r.vehicle;
    const c = r.controls;
    if (mind.back > 0) {
      // A heavy car has to stop first.
      if (speed < 1) mind.back -= this.race.world.timestep;
      Object.assign(c, { throttle: 0, brake: 1, steer: -Math.sign(angle || 1), boost: false });
      // Behind them there may be lava, too.
      if ((Math.abs(angle) < 0.5 && speed < -2) || (speed < 0 && this.danger(r))) mind.back = 0;
      return;
    }
    // A realistic bike takes a moment to get going on ice.
    const { real } = r.vehicle;
    mind.still = Math.abs(speed) < (real ? 0.8 : 1.5) && grounded ? mind.still + this.race.world.timestep : 0;
    // In a narrow place they turn round in several goes.
    if (Math.abs(angle) > 1.7 && Math.abs(speed) < 8 && (mind.lines || this.narrow(r, angle)) && !mind.prey) Object.assign(mind, { back: BACK.turns, still: 0 });
    if (mind.still > (real ? 1 : 0.6)) Object.assign(mind, { back: BACK.stuck, still: 0 });
    // Not when there is lava behind them.
    const { fwd } = r.vehicle;
    if (mind.back > 0 && !this.hole(r) && [4, 7, 10].some((d) => ['lava', 'gap'].includes(this.contest.nav.kindAt(pos.x - fwd.x * d, pos.z - fwd.z * d)))) mind.back = 0;
    // On the way out of a hole they may go back and forth between its walls for ever, so there it does not count that they move.
    if (Math.hypot(pos.x - mind.was.x, pos.z - mind.was.z) > 5 && !mind.climbs) mind.was = { x: pos.x, z: pos.z, at: time };
    else if (time - mind.was.at > 6) {
      this.contest.upright(r, mind);
      this.moved(r);
    }
  }
}
