import { tideAt } from './arena';
import { teamOf, type Flags } from './flags';
import type { Field } from './nav';
import { clamp } from './noise';
import type { Race, Racer } from './race';
import { slowly, easing } from './vehicle';

/** What a bot does as long as nothing else comes up. The third one follows their own carrier. */
type Role = 'attack' | 'escort' | 'chase' | 'guard';
const ROLES: Role[] = ['attack', 'guard', 'attack', 'chase', 'escort'];

interface Mind {
  role: Role;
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
  /** How long they have hardly moved, how long they still drive backwards, and where they were a while ago. */
  still: number;
  back: number;
  was: { x: number; z: number; at: number };
}

/** How fast somebody has to be at the lip of a jump, and from how far away they line up for it, in metres. */
const LEAP = { pace: 22.5, from: 62, lip: 7 };
/** Whoever comes this `near` to the place where they line up turns towards the jump, until they are `lost` metres away from it or have less than `last` metres left for the run-up. Whoever has to turn right round does that `round` metres before the foot of the ramp. */
const LINES = { near: 6, lost: 18, last: 22, round: 16 };
/** A guard goes for whoever comes this close to the flag. Everybody goes for a foe who is this close in front of them. */
const NEAR = { guard: 66, foe: 30 };
/**
 * Where the others drive while one of their team has the flag, by role: metres ahead of the carrier and to the side. Nobody
 * is right in front of them or right behind them.
 */
const COVER: Record<Role, [ahead: number, side: number]> = { attack: [15, 10], chase: [11, -11], escort: [-10, 8], guard: [-13, -8] };
/** Whoever leads their carrier home stays at least this far ahead, in metres, and turns round where there is this much room on both sides. */
const LEAD = { from: 40, room: 8 };
/** Foes who are this close to their carrier come first. */
const THREAT = 32;
/** They think again after this many steps. */
const THINK = 4;
/** How hard they brake and turn, in m/s². */
const HARD = { brake: 9, turn: 9.5 };
/** How much of that is left on ice. */
const SLICK = 0.45;

/** Drives the bots in capture the flag. */
export class Raiders {
  private readonly minds: Mind[];
  /** How often each crossing was used, for tests and for tuning. */
  readonly used: number[];

  constructor(private readonly race: Race, private readonly flags: Flags, private readonly rand: () => number) {
    this.used = flags.arena.crossings.map(() => 0);
    this.minds = race.racers.map((r) => ({
      role: ROLES[Math.floor(r.id / 2) % ROLES.length], pick: 0, side: 0, x: 0, z: 0, most: 40, jump: false, lines: false, prey: null, still: 0, back: 0, was: { x: 0, z: 0, at: 0 },
    }));
    for (const r of race.racers) this.choose(r);
  }

  /** Short ways are good, but everybody weighs them differently each time. */
  choose(r: Racer): void {
    const { nav, arena } = this.flags;
    const { x, z } = r.vehicle.pos;
    const team = teamOf(r.id);
    const to = this.flags.carried(r) ? team : 1 - team;
    const costs = arena.crossings.map((q, i) => nav.costAt(nav.home(to, i, false), x, z) * (0.7 + this.rand() * 0.6) * (q.seems ?? 1) * (q.downhill && q.downhill > 0 !== (to === 1) ? 1.3 : 1));
    this.minds[r.id].pick = costs.indexOf(Math.min(...costs));
  }

  /** They have been put somewhere else. */
  moved(r: Racer): void {
    const { x, z } = r.vehicle.pos;
    Object.assign(this.minds[r.id], { still: 0, back: 0, side: 0, jump: false, lines: false, prey: null, was: { x, z, at: this.race.time } });
    this.choose(r);
  }

  private far(r: Racer, o: { x: number; z: number }): number {
    const { x, z } = r.vehicle.pos;
    return Math.hypot(o.x - x, o.z - z);
  }

  private there(r: Racer): boolean {
    return !this.flags.out(r) && r.vehicle.crewed;
  }

  /** The one of their own team who has the flag, unless it is themselves. */
  private carrier(r: Racer): Racer | null {
    const { by } = this.flags.flags[1 - teamOf(r.id)];
    return by === null || by === r.id ? null : this.race.racers[by];
  }

  /** A place beside their carrier that moves along with them, and how fast to go there. */
  private cover(r: Racer, friend: Racer, dry: boolean): { x: number; z: number; way: Field; most: number } {
    const { nav } = this.flags;
    const [ahead, side] = COVER[this.minds[r.id].role];
    const { pos, fwd, body } = friend.vehicle;
    const vel = body.linvel();
    const pace = Math.hypot(vel.x, vel.z);
    // Whoever is further on the way home leads them there. They turn round early and where there is room, and not in a cave.
    const home = nav.home(teamOf(r.id), -1, dry);
    if (nav.costAt(home, r.vehicle.pos.x, r.vehicle.pos.z) < nav.costAt(home, pos.x, pos.z) - 6) {
      const path = nav.path(home, pos.x, pos.z, 160);
      const [u, v] = path.find(([x, z], i) => i * 2.5 > LEAD.from + Math.abs(side) && nav.roomAt(x, z) > LEAD.room) ?? path[path.length - 1] ?? [pos.x, pos.z];
      return { x: u, z: v, way: nav.to(u, v, dry), most: Math.max(10, pace + (this.far(r, { x: u, z: v }) - 10) * 0.6) };
    }
    const [dx, dz] = pace > 3 ? [vel.x / pace, vel.z / pace] : [fwd.x, fwd.z];
    // Two of them attack, and they take one side each.
    const s = Math.floor(r.id / 2) === 2 ? -side * 1.7 : side;
    const [x, z] = nav.nearest(pos.x + dx * ahead - dz * s, pos.z + dz * ahead + dx * s);
    const left = (x - r.vehicle.pos.x) * dx + (z - r.vehicle.pos.z) * dz;
    // They look a little further, so that nobody turns round for a place that they have just passed.
    const [u, v] = nav.nearest(x + dx * 12, z + dz * 12);
    return { x: u, z: v, way: nav.to(u, v, dry), most: Math.max(5, pace + left * 0.6) };
  }

  /** A place on the way home of somebody who has their flag, where they can be first. */
  private ambush(r: Racer, thief: Racer, dry: boolean): { x: number; z: number; way: Field } {
    const { nav } = this.flags;
    const { pos } = thief.vehicle;
    const way = nav.path(nav.home(teamOf(thief.id), -1, dry), pos.x, pos.z, 140);
    let at = way.findIndex(([x, z], i) => this.far(r, { x, z }) < i * 2.5 * 0.9);
    if (at < 0) at = 0;
    // Close to them, they go for the vehicle itself.
    const [x, z] = this.far(r, pos) < 28 || !way.length ? [pos.x, pos.z] : way[at];
    return { x, z, way: nav.to(x, z, dry) };
  }

  /** Where they want to go: a place, and the way there when it is not right in front of them. */
  private goal(r: Racer): { x: number; z: number; way: Field | null; most?: number } {
    const { race, flags } = this;
    const { nav, arena } = flags;
    const mind = this.minds[r.id];
    const team = teamOf(r.id);
    const base = arena.bases[team];
    const [own, prize] = [flags.flags[team], flags.flags[1 - team]];
    // They stay off the path that floods when it is about to.
    const dry = nav.kindAt(r.vehicle.pos.x, r.vehicle.pos.z) !== 'flood' && (tideAt(race.time) > 0 || tideAt(race.time + 3) > 0);
    const to = (f: typeof own): { x: number; z: number; way: Field } => ({ x: f.pos.x, z: f.pos.z, way: f.home ? nav.home(f.team, mind.pick, dry) : nav.to(f.pos.x, f.pos.z, dry) });
    const round = (wide: number): { x: number; z: number; way: null } => {
      // They go round and round, a little ahead of where they are now.
      const a = Math.atan2(r.vehicle.pos.z - base.z, r.vehicle.pos.x - base.x) + 0.75;
      return { x: base.x + wide * Math.cos(a), z: base.z + wide * Math.sin(a), way: null };
    };
    if (prize.by === r.id) return own.home || this.far(r, base) > 24 ? { x: base.x, z: base.z, way: nav.home(team, mind.pick, dry) } : round(15);
    const friend = this.carrier(r);
    if (own.by !== null) {
      // Everybody goes after the thief, apart from one who stays with their own carrier, or goes for the other flag.
      const stays = friend ? mind.role === 'escort' : Math.floor(r.id / 2) === 0;
      if (!stays) return this.ambush(r, race.racers[own.by], dry);
    }
    // When both flags are gone, nobody can score before their own is back.
    const chases = mind.role === 'chase' || mind.role === 'guard' || (friend && mind.role !== 'escort');
    if (!own.home && (chases || this.far(r, own.pos) < 70)) return to(own);
    if (mind.role === 'guard') {
      const foe = race.racers.filter((o) => teamOf(o.id) !== team && this.there(o) && !flags.lives[o.id].safe && Math.hypot(o.vehicle.pos.x - base.x, o.vehicle.pos.z - base.z) < NEAR.guard)
        .sort((a, b) => this.far(r, a.vehicle.pos) - this.far(r, b.vehicle.pos))[0];
      if (foe) return { x: foe.vehicle.pos.x, z: foe.vehicle.pos.z, way: nav.to(foe.vehicle.pos.x, foe.vehicle.pos.z, dry) };
      return this.far(r, base) > 24 ? { x: base.x, z: base.z, way: nav.home(team, mind.pick, dry) } : round(15);
    }
    return friend ? this.cover(r, friend, dry) : to(prize);
  }

  /** Somebody of the other team whom they can hit from here. */
  private hunt(r: Racer): Racer | null {
    const { race, flags } = this;
    const v = r.vehicle;
    const own = flags.flags[teamOf(r.id)];
    const friend = this.carrier(r)?.vehicle.pos;
    if (flags.carried(r) || v.speed < 6) return null;
    let [best, least]: [Racer | null, number] = [null, Infinity];
    for (const o of race.racers) {
      if (teamOf(o.id) === teamOf(r.id) || !this.there(o) || flags.lives[o.id].safe) continue;
      const q = o.vehicle.pos;
      const [dx, dz] = [q.x - v.pos.x, q.z - v.pos.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const side = Math.abs(dx * -v.fwd.z + dz * v.fwd.x);
      // Whoever has their flag, or gets close to their carrier.
      const thief = own.by === o.id || (!!friend && Math.hypot(q.x - friend.x, q.z - friend.z) < THREAT);
      if (ahead < 0 || Math.hypot(ahead, side) > NEAR.foe * (thief ? 1.7 : 1) || side > (thief ? 4 + ahead : 2 + ahead * 0.4) || Math.abs(q.y - v.pos.y) > 4) continue;
      // Whoever is on the way to a flag does not turn round for everybody.
      if (!thief && this.minds[r.id].role === 'attack' && (r.id + o.id) % 3) continue;
      const far = ahead + side - (own.by === o.id ? 100 : thief ? 50 : 0);
      if (far < least && flags.nav.clear(v.pos.x, v.pos.z, q.x, q.z, 3)) [best, least] = [o, far];
    }
    return best;
  }

  private think(r: Racer): void {
    const { nav } = this.flags;
    const mind = this.minds[r.id];
    const v = r.vehicle;
    const { pos, fwd } = v;
    const speed = Math.max(0, v.speed);
    const hold = this.holds(pos.x + fwd.x * speed * 0.4, pos.z + fwd.z * speed * 0.4);
    const goal = this.goal(r);
    mind.most = 60;
    mind.jump = false;
    const { lines } = mind;
    mind.lines = false;
    mind.prey = this.hunt(r);
    if (mind.prey) {
      const w = mind.prey.vehicle;
      const lead = Math.min(0.8, this.far(r, w.pos) / Math.max(12, speed));
      const vel = w.body.linvel();
      const [x, z] = [w.pos.x + vel.x * lead, w.pos.z + vel.z * lead];
      // They must be able to stop behind them, too.
      const [fx, fz] = [(x - pos.x) * 1.2, (z - pos.z) * 1.2];
      if (nav.clear(pos.x, pos.z, pos.x + fx, pos.z + fz, 4)) return void Object.assign(mind, { x, z });
    }
    if (!goal.way || (this.far(r, goal) < 22 && nav.clear(pos.x, pos.z, goal.x, goal.z, 3))) {
      mind.most = goal.most ?? (goal.way ? 10 + this.far(r, goal) * 0.7 : 12);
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
    const reach = 10 + speed * 1.1;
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
      mind.most = Math.sqrt(hold * ((HARD.turn * 11) / (turn + 0.02) + 2 * HARD.brake * Math.max(0, a - 4)));
    }
    const off = Math.abs(Math.atan2(ax * -fwd.z + az * fwd.x, ax * fwd.x + az * fwd.z));
    if (off > 0.15) mind.most = Math.min(mind.most, Math.max(7, Math.sqrt((hold * HARD.turn * a) / (2 * Math.sin(Math.min(off, 1.57))))));
    // A narrow place needs a steady hand, and the paths over the lake start with a drop.
    const soon = path.slice(0, Math.max(3, Math.ceil(speed / 2.5)));
    const tight = Math.min(...soon.map(([x, z]) => nav.roomAt(x, z)));
    if (soon.some(([x, z]) => nav.kindAt(x, z) === 'flood')) mind.most = Math.min(mind.most, 13);
    if (leap) mind.most = Math.min(mind.most, leap.most);
    if (tight < 13) mind.most = Math.min(mind.most, 8 + tight * 1.5);
    if (goal.most && this.far(r, goal) < 40) mind.most = Math.min(mind.most, goal.most);
  }

  /**
   * A jump is taken straight and fast. Whoever is lined up for it goes, and everybody else gets the way to the place in
   * front of it first. It is null when the jump is still far away.
   */
  private leap(r: Racer, mind: Mind, [gx, gz]: [number, number], lines: boolean): { way: Field; most: number } | 'goes' | null {
    const { arena, nav } = this.flags;
    const { pos, fwd, speed } = r.vehicle;
    const far = (c: { x: number; z: number }): number => Math.hypot(c.x - gx, c.z - gz);
    const q = arena.crossings.filter((c) => c.jump).sort((a, b) => far(a) - far(b))[0];
    const [jx, jz] = [q.x - q.jump!.x, q.z - q.jump!.z];
    const long = Math.hypot(jx, jz);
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
    const lined = (left < 6 && Math.abs(side) < 10 && speed > LEAP.pace - 4) || (left < LEAP.from && Math.abs(side) < 3 + left * 0.1 && askew < 0.12 + left * 0.012 && pace > LEAP.pace);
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

  /** How well the ground holds a vehicle, from 0 to 1. */
  private holds(x: number, z: number): number {
    return this.flags.nav.kindAt(x, z) === 'ice' ? SLICK : 1;
  }

  /** Lava that they would slide into if nothing changed. */
  private danger(r: Racer): boolean {
    const { nav } = this.flags;
    const { pos, body } = r.vehicle;
    const v = body.linvel();
    const pace = Math.hypot(v.x, v.z);
    if (pace < 2) return false;
    const tide = tideAt(this.race.time + 0.8) === 2 && nav.kindAt(pos.x, pos.z) !== 'flood';
    const stop = (pace * pace) / (2 * 8.5 * this.holds(pos.x, pos.z)) + 2;
    for (let d = 3; d < stop; d += 2.5) {
      const kind = nav.kindAt(pos.x + (v.x / pace) * d, pos.z + (v.z / pace) * d);
      if (kind === 'wall') return false;
      if (kind === 'lava' || kind === 'gap' || (tide && kind === 'flood')) return true;
    }
    return false;
  }

  /** Whether a foe is close behind somebody who has a bomb. */
  private chased(r: Racer): boolean {
    const { pos, fwd } = r.vehicle;
    if (r.dropped < (this.flags.carried(r) ? 4 : 14) || r.vehicle.speed < 8) return false;
    return this.race.racers.some((o) => {
      if (teamOf(o.id) === teamOf(r.id) || !this.there(o)) return false;
      const [dx, dz] = [o.vehicle.pos.x - pos.x, o.vehicle.pos.z - pos.z];
      const back = -(dx * fwd.x + dz * fwd.z);
      return back > 7 && back < 26 && Math.abs(dx * -fwd.z + dz * fwd.x) < 3.5;
    });
  }

  drive(r: Racer): void {
    const { race, flags } = this;
    const { nav, arena } = flags;
    const mind = this.minds[r.id];
    const v = r.vehicle;
    const { pos } = v;
    const c = r.controls;
    Object.assign(c, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, bomb: false });
    if (flags.won !== null) c.brake = v.speed > 1 ? 1 : 0;
    if (flags.won !== null || flags.out(r) || race.time < 0) return;

    // They pick again on the other shore.
    const side = Math.sign(nav.costAt(nav.home(0, -1, false), pos.x, pos.z) - nav.costAt(nav.home(1, -1, false), pos.x, pos.z));
    if (side && mind.side && side !== mind.side) {
      const far = arena.crossings.map((q) => Math.hypot(q.x - pos.x, q.z - pos.z));
      this.used[far.indexOf(Math.min(...far))]++;
      mind.side = side;
      this.choose(r);
    }
    mind.side ||= side;

    if ((Math.round(race.time / race.world.timestep) + r.id) % THINK === 0 || !mind.x) this.think(r);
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
      if (teamOf(o.id) === teamOf(r.id)) {
        // They make room for a friend in good time, and they brake when there is no room.
        const theirs = o.vehicle.body.linvel();
        const closing = speed - (theirs.x * v.fwd.x + theirs.z * v.fwd.z);
        const long = v.spec.half.z + o.vehicle.spec.half.z;
        // Their carrier comes up from behind, so they clear the way.
        if (flags.carried(o) && ahead < 0 && closing < -0.5 && Math.abs(off) < 4 && -ahead < long + 4 - closing * 1.5 && nav.roomAt(pos.x, pos.z) > 5) push += off > 0 ? -0.4 : 0.4;
        if (ahead <= 0 || closing < 0.5 || Math.abs(off) > 3.4 || ahead > long + 3 + closing * 1.2) continue;
        if (nav.roomAt(pos.x, pos.z) > 5) push += off > 0 ? -0.4 : 0.4;
        if (Math.abs(off) < 2.6) behind = Math.min(behind, Math.max(4, speed - closing + (ahead - long - 1.5) * 1.2));
        continue;
      }
      if (ahead > 0 && ahead < 5 + speed * 0.6 && Math.abs(off) < 2.6 && o.vehicle.speed < speed + 1 && nav.roomAt(pos.x, pos.z) > 5) push += off > 0 ? -0.2 : 0.2;
    }
    const vel = v.body.linvel();
    const slip = speed > 6 ? Math.atan2(vel.x * -v.fwd.z + vel.z * v.fwd.x, speed) : 0;
    // A bike slides round every bend, so what counts is where it goes and not where its nose points.
    const bike = v.kind === 'bike';
    const angle = Math.atan2(tx * -v.fwd.z + tz * v.fwd.x, tx * v.fwd.x + tz * v.fwd.z) - (bike ? slip : 0);
    // With the wheel all the way round, a slow vehicle spins on the spot.
    const wheel = 1 - 0.3 * slowly(speed);
    c.steer = clamp((angle + clamp(push, -0.5, 0.5) + (bike ? 0 : slip * 0.4)) * 2.6, -wheel, wheel);
    let most = Math.min(mind.most, behind);
    if (!mind.jump && v.grounded && this.danger(r)) most = 0;
    c.throttle = speed < most ? easing(c.steer, speed) : 0;
    c.brake = speed > most + 2 ? clamp((speed - most) / 6, 0.25, 1) : 0;
    if (Math.abs(angle) > 1.3 && speed > 8) c.brake = 0.7;
    const straight = Math.abs(angle) < 0.2 && most > v.spec.vmax;
    const far = Math.hypot(tx, tz);
    c.boost = v.grounded > 1 && r.fuel > (v.lit ? 0 : 0.25) && straight && (mind.jump || (mind.prey ? far > 6 : far > 24 && nav.roomAt(pos.x, pos.z) > 6));
    c.bomb = this.chased(r);
    if (!v.grounded) Object.assign(c, { throttle: 0.5, brake: 0, steer: 0, boost: false });
    this.free(r, mind, angle);
  }

  /** Gets away from whatever they are stuck on: backwards first, and later with some help. */
  private free(r: Racer, mind: Mind, angle: number): void {
    const { time } = this.race;
    const { pos, speed, grounded } = r.vehicle;
    const c = r.controls;
    if (mind.back > 0) {
      mind.back -= this.race.world.timestep;
      Object.assign(c, { throttle: 0, brake: 1, steer: -Math.sign(angle || 1), boost: false });
      // Behind them there may be lava, too.
      if ((Math.abs(angle) < 0.5 && speed < -2) || (speed < 0 && this.danger(r))) mind.back = 0;
      return;
    }
    mind.still = Math.abs(speed) < 1.5 && grounded ? mind.still + this.race.world.timestep : 0;
    // In a narrow place they turn round in several goes.
    if (Math.abs(angle) > 1.7 && Math.abs(speed) < 8 && (mind.lines || this.flags.nav.roomAt(pos.x, pos.z) < 9) && !mind.prey) Object.assign(mind, { back: 0.9, still: 0 });
    if (mind.still > 0.6) Object.assign(mind, { back: 1.1, still: 0 });
    // Not when there is lava behind them.
    const { fwd } = r.vehicle;
    if (mind.back > 0 && [4, 7, 10].some((d) => ['lava', 'gap'].includes(this.flags.nav.kindAt(pos.x - fwd.x * d, pos.z - fwd.z * d)))) mind.back = 0;
    if (Math.hypot(pos.x - mind.was.x, pos.z - mind.was.z) > 5) mind.was = { x: pos.x, z: pos.z, at: time };
    else if (time - mind.was.at > 6) {
      this.flags.upright(r, mind);
      this.moved(r);
    }
  }
}
