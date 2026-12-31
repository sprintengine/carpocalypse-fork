import { between } from './cast';
import { tideAt } from './arena';
import { teamOf, type Flags } from './flags';
import type { Field } from './nav';
import type { Race, Racer } from './race';
import { Pilot, type Goal, type Mind as Base } from './pilot';

/** What a bot does as long as nothing else comes up. The third one follows their own carrier. */
type Role = 'attack' | 'escort' | 'chase' | 'guard';
const ROLES: Role[] = ['attack', 'guard', 'attack', 'chase', 'escort'];

interface Mind extends Base {
  /** They are past the middle, and pick again once they have left the crossing. */
  across: boolean;
  role: Role;
}

/** A guard goes for whoever comes this close to the flag. Everybody goes for a foe who is this close in front of them, and a hot temper for one who is up to `hot` metres further away. Somebody they are furious with counts from further still. */
const NEAR = { guard: 66, foe: 20, hot: 22, fury: 90 };
/** Whoever attacks and is hotter than this rams everybody on the way. The others leave most of them alone. */
const HOT = 0.7;
/**
 * Where the others drive while one of their team has the flag, by role: metres ahead of the carrier and to the side. Nobody
 * is right in front of them or right behind them.
 */
const COVER: Record<Role, [ahead: number, side: number]> = { attack: [15, 10], chase: [11, -11], escort: [-10, 8], guard: [-13, -8] };
/** Whoever leads their carrier home stays at least this far ahead, in metres, and turns round where there is this much room on both sides. */
const LEAD = { from: 40, room: 8 };
/** Foes who are this close to their carrier come first. */
const THREAT = 32;

/** Drives the bots in capture the flag. */
export class Raiders extends Pilot<Mind> {
  /** How often each crossing was used, for tests and for tuning. */
  readonly used: number[];

  constructor(race: Race, private readonly flags: Flags, rand: () => number) {
    super(race, flags, rand, (r, mind) => ({ ...mind, role: ROLES[Math.floor(r.id / 2) % ROLES.length], across: false }));
    this.used = flags.arena.crossings.map(() => 0);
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

  moved(r: Racer): void {
    super.moved(r);
    this.choose(r);
  }

  /** The one of their own team who has the flag, unless it is themselves. */
  private carrier(r: Racer): Racer | null {
    const { by } = this.flags.flags[1 - teamOf(r.id)];
    return by === null || by === r.id ? null : this.race.racers[by];
  }

  /** A place beside their carrier that moves along with them, and how fast to go there. */
  private cover(r: Racer, friend: Racer, dry: boolean): { x: number; z: number; way: Field; most: number } {
    const { nav } = this.flags;
    const [ahead, side] = COVER[this.minds[r.id].role].map((x) => x * this.habits[r.id].cover);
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
  protected goal(r: Racer): Goal {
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
    if (!own.home && (chases || this.far(r, own.pos) < 70 * this.habits[r.id].back)) return to(own);
    if (mind.role === 'guard') {
      const foe = race.racers.filter((o) => teamOf(o.id) !== team && this.there(o) && !flags.lives[o.id].safe && Math.hypot(o.vehicle.pos.x - base.x, o.vehicle.pos.z - base.z) < NEAR.guard * this.habits[r.id].guard)
        .sort((a, b) => this.far(r, a.vehicle.pos) - this.far(r, b.vehicle.pos))[0];
      if (foe) return { x: foe.vehicle.pos.x, z: foe.vehicle.pos.z, way: nav.to(foe.vehicle.pos.x, foe.vehicle.pos.z, dry) };
      return this.far(r, base) > 24 ? { x: base.x, z: base.z, way: nav.home(team, mind.pick, dry) } : round(15);
    }
    return friend ? this.cover(r, friend, dry) : to(prize);
  }

  /** Somebody of the other team whom they can hit from here. */
  protected hunt(r: Racer): Racer | null {
    const { race, flags } = this;
    const v = r.vehicle;
    const easy = race.bite === 'easy';
    const temper = r.mind?.temper ?? 0.4;
    const like = this.habits[r.id];
    const reach = (NEAR.foe + between(race.bite, 0, NEAR.hot * temper)) * like.foe;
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
      const thief = own.by === o.id || (!!friend && Math.hypot(q.x - friend.x, q.z - friend.z) < THREAT * like.threat);
      const foul = r.fury?.at === o.id;
      if (ahead < 0 || Math.hypot(ahead, side) > (foul ? NEAR.fury : reach * (thief ? 1.7 : 1)) || side > (foul || thief ? 4 + ahead : 2 + ahead * 0.4) * like.cone || Math.abs(q.y - v.pos.y) > 4) continue;
      // Whoever is on the way to a flag does not turn round for everybody.
      if (!thief && !foul && (easy || temper < HOT * like.hot) && this.minds[r.id].role === 'attack' && (r.id + o.id) % 3) continue;
      const far = ahead + side - (own.by === o.id ? 100 : foul ? 80 : thief ? 50 : 0);
      if (far < least && flags.nav.clear(v.pos.x, v.pos.z, q.x, q.z, 3)) [best, least] = [o, far];
    }
    return best;
  }

  protected bombs(r: Racer): boolean {
    return r.dropped > (this.flags.carried(r) ? 4 : 14) * this.habits[r.id].bomb && r.vehicle.speed > 8 && this.chased(r);
  }

  /** They pick again on the other shore. */
  protected passes(r: Racer, mind: Mind): void {
    const { nav, arena } = this.flags;
    const { pos } = r.vehicle;
    const side = Math.sign(nav.costAt(nav.home(0, -1, false), pos.x, pos.z) - nav.costAt(nav.home(1, -1, false), pos.x, pos.z));
    if (side && mind.side && side !== mind.side) {
      const far = arena.crossings.map((q) => Math.hypot(q.x - pos.x, q.z - pos.z));
      this.used[far.indexOf(Math.min(...far))]++;
      mind.side = side;
      mind.across = true;
    }
    // In the middle of one crossing no way leads over the others, so they wait until they have left it.
    if (mind.across && nav.gateAt(pos.x, pos.z) < 0) {
      mind.across = false;
      this.choose(r);
    }
    mind.side ||= side;
  }
}
