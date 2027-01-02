import type RAPIER from '@dimforge/rapier3d-compat';
import { between, STEPS } from './cast';
import { againOf, JACK, MAGNET, tossedOf } from './addons';
import { clamp, lerp } from './noise';
import { racing } from './out';
import type { Moving, Race, Racer } from './race';
import { WATER_Y } from './track';
import { add, cross, dot, len, mul, norm, rotate, sub, v3, type V3 } from './vec';
import { chainedTop, DAZED, FLAT, fireproof, G_WORLD, GRAVITY, isBig, type VehicleKind } from './vehicle';

export type Move = 'missile' | 'hop' | 'fire' | 'flip' | 'oil' | 'rockets' | 'glide' | 'ring' | 'slam' | 'barrels';
/** The special move of each vehicle, and how many seconds of the race it takes to be ready again. */
export const MOVES: Record<VehicleKind, { move: Move; again: number }> = {
  jeep: { move: 'missile', again: 16 },
  bike: { move: 'hop', again: 6 },
  buggy: { move: 'fire', again: 12 },
  truck: { move: 'flip', again: 10 },
  tanker: { move: 'oil', again: 17 },
};
/** The other special move of each vehicle, which people can fit instead. */
export const OTHERS: Record<VehicleKind, { move: Move; again: number }> = {
  jeep: { move: 'rockets', again: 14 },
  bike: { move: 'glide', again: 12 },
  buggy: { move: 'ring', again: 13 },
  truck: { move: 'slam', again: 11 },
  tanker: { move: 'barrels', again: 17 },
};
const using = ({ vehicle: { kind, fit } }: Racer): { move: Move; again: number } => (fit.move ? OTHERS : MOVES)[kind];
export const moveOf = (r: Racer): Move => using(r).move;
/** Their move goes after somebody, and a bracket shows whom. */
export const aims = (r: Racer): boolean => moveOf(r) === 'missile' || moveOf(r) === 'rockets';
/** How many seconds their move takes to be ready again, with what is fitted to their vehicle. */
export const waits = (r: Racer): number => using(r).again * againOf(r.vehicle.fit);
/** Whether their move leaves something on the road for others to drive through. */
const lays = (r: Racer): boolean => ['fire', 'oil', 'ring', 'barrels'].includes(moveOf(r));
/** Their move throws whoever is near them at once. */
const throws = (r: Racer): boolean => moveOf(r) === 'flip' || moveOf(r) === 'slam';
/** How ready everybody is at the start, so that the first bend is not all fireworks. */
export const CHARGED = 0.4;

/**
 * The missile of the jeep. It picks whoever is nearest to the line that the nose points along, up to `far` metres away, and
 * turns after them by at most `turn` radians a second. It stays `high` above the ground and falls at most `fall` m/s, so a
 * jump gets out of its way, and so does a sharp bend. Its blast is `power` times as strong as a bomb, and costs `hurts` times as much health.
 */
export const MISSILE = { near: 7, far: 80, cone: 0.3, wide: 2, tall: 16, pace: 48, faster: 20, turn: 1.7, high: 1.2, rise: 26, climb: 7, fall: 13, life: 2.4, power: 0.65, hurts: 0.45, reach: 6 };
/**
 * The jump of the bike: how fast it goes up and forward at once, and for how many seconds the jets hold it up after that. The wheels then
 * land with a burst, which began in the air and lasts `burst` seconds in all, up to `top` times its speed.
 */
export const HOP = { up: 6.4, forward: 4, seconds: 0.55, burst: 2.6, top: 1.14 };
/**
 * The dash of the car, with a burst for `seconds` up to `top` times its speed. It leaves a flame on the road every `gap` metres,
 * and each burns for `burns` seconds. The tyres of whoever touches one, `wide` metres from its middle, burn for `scorch` seconds. That
 * changes nothing about how they drive, but after `pops` seconds they pop, unless water has put them out by then.
 */
export const FIRE = { seconds: 1.3, top: 1.2, gap: 2.4, burns: 5, wide: 1.5, scorch: 4.5, pops: 4, hurts: 0.12, again: 0.4 };
/**
 * The oil of the tanker runs out for `seconds`, and leaves a puddle every `gap` metres that lies there for `lasts` seconds. Whoever
 * touches one, `wide` metres from its middle, has oil on their tyres for `slip` seconds and slides as on ice. Fire and burning tyres set
 * a puddle alight. It then burns for `burns` seconds, and after `spreads` seconds so do all puddles up to `next` metres away.
 * In a heist, a puddle that is less than `fresh` seconds old also stops a missile.
 */
export const OIL = { seconds: 1.8, fresh: 1.2, gap: 2.4, lasts: 30, wide: 2.2, slip: 1.7, burns: 6, spreads: 0.06, next: 4.5 };
/**
 * The bumper of the truck swings up for `seconds`, and throws whoever is up to `far` metres in front of it, from its nose to their nearest side: `up` and `on` are
 * how fast, in m/s, and `roll` how fast they turn over, in radians a second.
 */
export const FLIP = { seconds: 0.15, far: 3, wide: 1.2, tall: 2.4, up: 10.5, on: 3, roll: 2.4, power: 0.3 };
/** Two small rockets, `apart` metres to each side. They go after two vehicles, or both after the same one, and leave them slower for a while. No wheel comes off. */
export const ROCKETS = { apart: 0.7, power: 0.35, hurts: 0.24, reach: 4 };
/** A long jump of the bike, on jets that hold it up for much longer. */
export const GLIDE = { up: 6.6, forward: 3, seconds: 1.9, burst: 3.2, top: 1.12 };
/** The car burns all around for `seconds`. The tyres of whoever gets nearer than `reach` metres to its side catch fire. It drives as fast as before. */
export const RING = { seconds: 3, reach: 2.6 };
/** The truck slams the ground, and everybody up to `far` metres in front of it is pushed away by `push` m/s. At the edge of that it is only `edge` times as much. */
export const SLAM = { far: 3, wide: 1.2, edge: 0.5, push: 9.5, up: 2.2, turn: 1.6, power: 0.24, tall: 3 };
/**
 * The tanker lets `count` burning barrels roll off its back, one every `every` seconds, `apart` metres beside each other. They roll after it at `keep` times its speed,
 * and slow down by `drag` of that each second. One that is hit blows up like a weak bomb, and costs a wheel. They burn out after `lasts` seconds.
 */
export const BARRELS = { count: 4, every: 0.3, apart: 2.4, keep: 0.55, drag: 0.12, lasts: 6, safe: 0.25, high: 0.5, power: 0.75, hurts: 0.7, reach: 6 };
/**
 * What a move does more when somebody uses it well.
 * - Whoever keeps the same vehicle in the bracket for `hold` seconds fires a missile that turns `turn` times as sharply, and whose blast is `power` times as strong.
 * - A bike that comes down on somebody with its jets, no longer than `late` seconds after it used them, wrecks a light vehicle and takes a wheel off a heavy one. It bounces off at `bounce` m/s. `low` and `high` are how far its middle may be from their roof.
 * - A dashing car sets the tyres of whoever it passes on fire, up to `beside` metres from its side and at least `pace` m/s faster than they are, and dashes on for `more` seconds.
 * - A bumper that hits somebody less than `near` metres ahead, while the truck comes at them at `rush` m/s or more, throws them `up` times as high, forward at `on` m/s, and turns them over `roll` times as fast.
 * - A tanker that turns its boost on while somebody is in its oil, up to `reach` metres away, sets that puddle alight.
 */
export const SKILL = {
  lock: { hold: 1, turn: 1.7, power: 1.5 },
  stomp: { late: 3.5, bounce: 5, low: 0.1, high: 1.5 },
  scrape: { beside: 1.3, pace: 4, more: 0.6 },
  perfect: { near: 2.2, rush: 7, up: 1.2, on: 11, roll: 1.8 },
  ignite: { reach: 60 },
};
/** A bot leaves people alone who were hit less than so many seconds ago, so that nobody is hit by one after the other. A cunning one waits for less time, and a furious one for hardly any. */
const MERCY = { plain: 22, sly: 13, fury: 4 };
/** One of so many bots is a rival, on whom another bot spends its special move in a race. */
const RIVALS = 4;
/**
 * What another computer may say. No vehicle has its move back `SOON` seconds after the last one, however unevenly the messages arrive, unless it has picked up a refill.
 * Its driver may have seen somebody in a slightly different place. But whoever sees the truck more than `SLACK.far` metres further away than its move reaches is not thrown,
 * or `SLACK.wide` metres further to the side, or with more than `SLACK.back` metres of themselves beside its nose, because nobody can get out of the way of a truck that is not
 * behind them. Between two teams the server has taken their health for it by then, so there everybody believes it up to `JUDGED` metres away, and nobody loses health without being thrown.
 */
const SOON = 1.5;
const SLACK = { far: 3, wide: 1, back: 1 };
const JUDGED = 40;
/** A truck that drives into somebody has its nose up to so many metres in them. */
const TOUCH = 0.5;
/** Bikes that are this cunning jump over bombs, fire and oil. */
const CUNNING = 0.4;

export interface Missile { id: number; owner: number; pos: V3; vel: V3; age: number; /** Whom it is after, or null when it only flies ahead. */ at: number | null; /** It is one of two small ones. */ small?: boolean; /** Whoever fired it had them in the bracket for long enough. */ locked?: boolean }
/** A burning barrel that rolls over the ground. */
export interface Barrel { id: number; owner: number; pos: V3; vel: V3; age: number }
/** Something that somebody has left on the road, and at what time of the race. */
export interface Spot { id: number; owner: number; pos: V3; born: number; age: number; /** For a puddle that burns: at what time it caught fire, and whose fire that was. */ lit?: { at: number; by: number } }

/**
 * The special moves. As with bombs, every computer sees all of them happen, but each one only moves the vehicles that it
 * drives itself. Whoever uses a move says whom it is for, so the bumper and the missile get the one that the player saw.
 */
export class Moves {
  readonly missiles: Missile[] = [];
  readonly flames: Spot[] = [];
  readonly pools: Spot[] = [];
  readonly barrels: Barrel[] = [];
  /** How many barrels of this move each tanker has let go. */
  private readonly rolled = new Map<number, number>();
  /** When each racer was last hit by a move. */
  private readonly struckAt: number[] = [];
  private readonly burntAt: number[] = [];
  /** When each racer last touched a fire. */
  private readonly searedAt: number[] = [];
  /** For how many seconds the tyres of each racer have been burning. */
  private readonly heat: number[] = [];
  /** Whose tyres were flat a step ago. */
  private readonly popped: boolean[] = [];
  /** Where each car left its last flame, and each tanker its last puddle. */
  private readonly trail = new Map<number, V3>();
  private count = 0;
  /** Whom each racer has in the bracket, and for how many seconds. */
  private readonly locks: ({ on: number; held: number } | undefined)[] = [];
  /** Who had the boost on a step ago. */
  private readonly boosted: boolean[] = [];

  constructor(private readonly R: typeof RAPIER, private readonly race: Race) {}

  /** Whether a move could be used now. */
  ready(r: Racer): boolean {
    return r.charge >= 1 && this.can(r) && (r.vehicle.kind !== 'bike' || r.vehicle.airTime < 0.25);
  }

  private can(r: Racer): boolean {
    const { race } = this;
    return r.vehicle.crewed && !r.burn && !r.wait && racing(r) && race.time > 0 && !race.rules?.held(r);
  }

  /** Whether a move may do something to `o`. */
  private open(r: Racer, o: Racer): boolean {
    const { rules } = this.race;
    return this.race.foes(r, o) && o.vehicle.crewed && !o.burn && !o.wait && racing(o) && !rules?.held(o) && !rules?.safe(o);
  }

  /** Whom a missile from here would go after. With `but` it looks for another one. */
  target(r: Racer, but?: Racer): Racer | null {
    const { pos, fwd } = r.vehicle;
    let [best, least]: [Racer | null, number] = [null, Infinity];
    for (const o of this.race.racers) {
      if (o === but || !this.open(r, o)) continue;
      const way = sub(o.vehicle.pos, pos);
      const ahead = way.x * fwd.x + way.z * fwd.z;
      const side = Math.abs(way.x * -fwd.z + way.z * fwd.x);
      if (ahead < MISSILE.near || ahead > MISSILE.far * (o.vehicle.fit.body === 'magnet' ? MAGNET.seen : 1) || side > MISSILE.wide + ahead * MISSILE.cone || Math.abs(way.y) > MISSILE.tall) continue;
      const far = ahead + side * 4 - (this.race.rules?.nearer(r, o) ?? 0);
      if (far < least && this.sees(pos, o.vehicle.pos)) [best, least] = [o, far];
    }
    return best;
  }

  /** Whether nothing solid stands between two places. */
  private sees(a: V3, b: V3): boolean {
    const [from, to] = [add(a, v3(0, 1, 0)), add(b, v3(0, 1, 0))];
    return !this.wall(from, to);
  }

  private wall(from: V3, to: V3): boolean {
    const way = sub(to, from);
    const far = len(way);
    return !!this.race.world.castRay(new this.R.Ray(from, mul(way, 1 / (far || 1))), far, true, undefined, (0x0008 << 16) | (G_WORLD >>> 16));
  }

  /**
   * Where somebody is, seen from the nose of a truck that is at `at` and points along `fwd`: how many metres of road are ahead of it up to them, how many
   * are free beside the lines that its sides follow, and how much higher or lower they are. Whoever is beside or behind the truck has less than nothing ahead.
   */
  private seen(r: Racer, o: Racer, at = r.vehicle.pos, fwd = r.vehicle.fwd): { ahead: number; side: number; high: number } {
    const [v, w] = [r.vehicle, o.vehicle];
    const way = sub(w.pos, at);
    const flat = Math.hypot(fwd.x, fwd.z) || 1;
    const right = v3(-fwd.z / flat, 0, fwd.x / flat);
    const [far, beside, half] = [dot(way, fwd), dot(way, right), v.spec.half.x];
    // Their four corners on the ground, one after the other around them.
    const l = Math.hypot(dot(w.fwd, fwd), dot(w.fwd, right)) || 1;
    const [c, s] = [dot(w.fwd, fwd) / l, dot(w.fwd, right) / l];
    const { x, z } = w.spec.half;
    const corners = [[z, x], [z, -x], [-z, -x], [-z, x]].map(([a, b]) => ({ z: far + a * c - b * s, x: beside + a * s + b * c }));
    // Only what is between the lines of the truck can touch its nose. Somebody who stands across may have a corner beside it all the same.
    const within = corners.filter((p) => Math.abs(p.x) <= half).map((p) => p.z);
    corners.forEach((p, i) => {
      const q = corners[(i + 1) % 4];
      for (const line of [-half, half]) if ((p.x - line) * (q.x - line) < 0) within.push(lerp(p.z, q.z, (line - p.x) / (q.x - p.x)));
    });
    return {
      ahead: Math.min(...(within.length ? within : corners.map((p) => p.z))) - v.spec.half.z,
      side: Math.max(0, Math.min(...corners.map((p) => p.x)) - half, -half - Math.max(...corners.map((p) => p.x))),
      high: len(sub(way, add(mul(fwd, far), mul(right, beside)))),
    };
  }

  /** Whether the bumper or the slam of a truck reaches somebody. Both only do so in front of it. */
  private reaches(r: Racer, o: Racer): boolean {
    const { ahead, side, high } = this.seen(r, o);
    const { far, wide, tall } = moveOf(r) === 'slam' ? SLAM : FLIP;
    return ahead > -TOUCH && ahead < far && side < wide && high < tall && this.sees(r.vehicle.pos, o.vehicle.pos);
  }

  /** Whom the move would hit or go after if it were used now. */
  prey(r: Racer): Racer[] {
    const move = moveOf(r);
    if (move === 'missile') return [this.target(r)].filter((o) => o !== null);
    if (move === 'rockets') {
      const first = this.target(r);
      return [first, first && this.target(r, first)].filter((o) => o !== null);
    }
    return throws(r) ? this.race.racers.filter((o) => this.open(r, o) && this.reaches(r, o)) : [];
  }

  private use(r: Racer, whom: number[]): void {
    const v = r.vehicle;
    const move = moveOf(r);
    Object.assign(r, { charge: 0, used: 0, seen: r.fills, late: false, whom, uses: (r.uses + 1) % 16 });
    this.race.events.push({ type: 'move', id: r.id, move, at: v.pos });
    if (move === 'missile') {
      const from = add(v.pos, rotate(v.rot, v3(0, 1.1, 0)));
      let pos = add(v.pos, rotate(v.rot, v3(0, 1.1, v.spec.half.z + 0.4)));
      // With the nose against a thin board it would start behind it.
      if (this.wall(from, pos)) pos = from;
      const flat = norm(v3(v.fwd.x, 0, v.fwd.z));
      this.missiles.push({ id: this.count++, owner: r.id, pos, vel: mul(flat, Math.max(MISSILE.pace, v.speed + MISSILE.faster)), age: 0, at: whom[0] ?? null, locked: whom.length > 0 && this.locks[r.id]?.on === whom[0] && this.locked(r) });
      if (this.missiles.at(-1)!.locked) this.shine(r);
      this.locks[r.id] = undefined;
    } else if (move === 'rockets') {
      const flat = norm(v3(v.fwd.x, 0, v.fwd.z));
      for (const side of [1, -1]) {
        const from = add(v.pos, rotate(v.rot, v3(0, 1.1, 0)));
        let pos = add(v.pos, rotate(v.rot, v3(side * ROCKETS.apart, 1.1, v.spec.half.z + 0.4)));
        if (this.wall(from, pos)) pos = from;
        this.missiles.push({ id: this.count++, owner: r.id, pos, vel: mul(flat, Math.max(MISSILE.pace, v.speed + MISSILE.faster)), age: 0, at: (side > 0 ? whom[0] : whom[1] ?? whom[0]) ?? null, small: true });
      }
    } else if (move === 'barrels') this.rolled.set(r.id, 0);
    else if (move === 'hop' || move === 'glide') {
      const jump = move === 'hop' ? HOP : GLIDE;
      const now = v.body.linvel();
      // What falls faster jumps harder and for a shorter time, so that it gets just as high.
      const quick = Math.sqrt(v.weight.fall);
      v.jet = jump.seconds / quick;
      if (!this.race.rules?.laden(r)) this.burst(r, jump.burst, jump.top);
      if (!r.remote) v.body.setLinvel(v3(now.x + v.fwd.x * jump.forward, Math.max(0, now.y) + jump.up * quick, now.z + v.fwd.z * jump.forward), true);
    } else if (move === 'fire' && !this.race.rules?.laden(r)) {
      // Whoever carries a flag is not allowed to go faster, but the road burns all the same.
      this.burst(r, FIRE.seconds, FIRE.top);
    }
    for (const id of whom) {
      if (move === 'flip') this.flip(r, this.race.racers[id]);
      if (move === 'slam') this.shove(r, this.race.racers[id]);
    }
  }

  /** Whether they have had somebody in the bracket for long enough. */
  locked(r: Racer): boolean {
    return (this.locks[r.id]?.held ?? 0) >= SKILL.lock.hold;
  }

  /** They have used their move well. */
  private shine(r: Racer): void {
    this.race.events.push({ type: 'skill', id: r.id, move: moveOf(r), at: r.vehicle.pos });
  }

  /** Looks at whom somebody has in the bracket. */
  private lock(r: Racer, dt: number): void {
    const on = moveOf(r) === 'missile' && this.ready(r) ? this.target(r) : null;
    const was = this.locks[r.id];
    this.locks[r.id] = on ? { on: on.id, held: was?.on === on.id ? was.held + dt : 0 } : undefined;
  }

  /** A bike that comes down on somebody. */
  private stomp(r: Racer): void {
    const v = r.vehicle;
    const now = v.body.linvel();
    if (r.used > SKILL.stomp.late || v.grounded || now.y > -0.5 || !v.crewed || r.wait || r.burn) return;
    for (const o of this.race.racers) {
      if (r.whom.includes(o.id) || !this.open(r, o)) continue;
      const { pos, rot, spec } = o.vehicle;
      const at = rotate({ x: -rot.x, y: -rot.y, z: -rot.z, w: rot.w }, sub(v.pos, pos));
      const over = at.y - (spec.boxY + spec.half.y);
      if (over < SKILL.stomp.low || over > SKILL.stomp.high || Math.abs(at.x) > spec.half.x + 0.5 || Math.abs(at.z) > spec.half.z + 0.7) continue;
      r.whom.push(o.id);
      this.strike(r, o, FLIP.power);
      this.shine(r);
      if (!o.remote) {
        if (isBig(o.vehicle.kind)) this.race.damage.bombed(o, v.pos);
        else if (!this.race.rules?.tough(o)) this.race.throwRider(o);
      }
      if (!r.remote) v.body.setLinvel(v3(now.x, SKILL.stomp.bounce * Math.sqrt(v.weight.fall), now.z), true);
      return;
    }
  }

  /** A dashing car that passes somebody closely. */
  private scrape(r: Racer): void {
    const v = r.vehicle;
    if (!v.crewed || !v.grounded || v.damp || r.burn || r.wait) return;
    for (const o of this.race.racers) {
      const w = o.vehicle;
      if (r.whom.includes(o.id) || w.damp || fireproof(w) || !this.open(r, o)) continue;
      const way = sub(w.pos, v.pos);
      const ahead = way.x * v.fwd.x + way.z * v.fwd.z;
      const side = Math.abs(way.x * -v.fwd.z + way.z * v.fwd.x) - v.spec.half.x - w.spec.half.x;
      if (Math.abs(ahead) > w.spec.half.z || side > SKILL.scrape.beside || Math.abs(way.y) > 2 || dot(sub(v.expected, w.expected), v.fwd) < SKILL.scrape.pace) continue;
      this.trap(r, o);
      this.shine(r);
      if (!o.remote && !w.flat) Object.assign(w, { oiled: 0, scorched: FIRE.scorch, burntBy: r.id });
      this.searedAt[o.id] = this.race.time;
      if (!this.race.rules?.laden(r)) this.burst(r, v.nitro + SKILL.scrape.more, FIRE.top);
    }
  }

  /** A tanker that turns its boost on sets its oil alight under whoever is in it. */
  private ignite(r: Racer): void {
    const { racers, time } = this.race;
    const mine = this.pools.filter((p) => p.owner === r.id && !p.lit && len(sub(p.pos, r.vehicle.pos)) < SKILL.ignite.reach);
    const p = mine.find((q) => racers.some((o) => o !== r && this.touches(o, [q], OIL.wide)));
    if (!p) return;
    p.lit = { at: time, by: r.id };
    p.born = Math.min(p.born, time + OIL.burns - OIL.lasts);
    this.race.events.push({ type: 'lit', id: r.id, at: p.pos });
    this.shine(r);
  }

  private burst(r: Racer, seconds: number, top: number): void {
    const v = r.vehicle;
    if (v.chained) top *= chainedTop(v.kind);
    v.nitroTop = v.nitro ? Math.max(v.nitroTop, top) : top;
    v.nitro = Math.max(v.nitro, seconds);
  }

  /** Whether to believe another computer that the move of `r`, who is at `at` and points along `fwd`, was for `o`. */
  private may(r: Racer, o: Racer, at: V3, fwd: V3): boolean {
    // Who is a friend changes while people infect each other, and the news of that may come first.
    if (!this.race.infected && !this.race.foes(r, o)) return false;
    if (!throws(r)) return true;
    const { far, wide, tall } = moveOf(r) === 'slam' ? SLAM : FLIP;
    if (this.race.rules?.wounds) return len(sub(o.vehicle.pos, at)) < JUDGED;
    // Whoever is beside or behind a truck on their own screen is safe from it, whatever its driver saw.
    const { ahead, side, high } = this.seen(r, o, at, fwd);
    return ahead > -SLACK.back && ahead < far + SLACK.far && side < wide + SLACK.wide && high < tall + SLACK.far;
  }

  /** Another computer says how often somebody has used their move, and on whom the last time. `seen` is how many refills they had heard of then. `at` and `fwd` are where they are and point by that news, which their vehicle here may not have caught up with. With `old` that is no news. */
  hear(r: Racer, { uses, whom, seen }: Moving['move'], old: boolean, at = r.vehicle.pos, fwd = r.vehicle.fwd): void {
    // Every computer finds out for itself who drives through fire or oil. Whoever is named here already would not count any more.
    const named = whom.filter((id) => id < this.race.racers.length);
    const known = lays(r) ? [] : named.filter((id) => this.may(r, this.race.racers[id], at, fwd));
    const more = (uses - r.uses + 16) % 16;
    // Whoever has counted fewer was away while a bot used the move for them. Its victims of before have flown already.
    if (!old && more >= 8 && r.used < SOON) return;
    if (!old && (!more || (r.used < SOON && r.seen === r.fills))) {
      r.uses = uses;
      // The bumper may have caught one more since the last message.
      if (moveOf(r) === 'flip' && !more && r.used < SOON) for (const id of known) if (!r.whom.includes(id)) {
        r.whom.push(id);
        this.flip(r, this.race.racers[id]);
      }
      if (throws(r) && !more) this.settle(r, named);
      return;
    }
    // Fewer is no news either.
    const news = more > 0 && more < 8;
    // A move from just before a refill can arrive just after it, and then the refill is still there. Nobody can have heard of more refills than there were, and only one move per refill can be late.
    const ahead = (seen - r.seen + 16) % 16 <= (r.fills - r.seen + 16) % 16;
    let heard = old || ahead ? seen : r.seen;
    if (news && !old && r.late) heard = r.fills;
    if (news && !old) this.use(r, known);
    if (news || old) r.seen = heard;
    if (news) Object.assign(r, { charge: r.seen === r.fills ? 0 : 1, late: r.seen !== r.fills });
    // A page that slept has not counted the seconds, and the next move must not look too early.
    if (old && r.remote) r.used = Math.max(r.used, SOON);
    // Whoever has driven through it already does not count again.
    Object.assign(r, { uses, whom: lays(r) && !more ? r.whom : known });
    if (throws(r)) this.settle(r, named);
  }

  /** Whoever was too far away when the news came has got away. The same news comes again and again, and must not throw them once the truck is near. */
  private settle(r: Racer, named: number[]): void {
    r.whom = [...new Set([...r.whom, ...named])];
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    const { racers } = this.race;
    for (const r of racers) {
      r.used += dt;
      r.charge = Math.min(1, r.charge + (this.race.time > 0 ? dt / (this.race.rules?.again(r) ?? waits(r)) : 0));
      if (r.controls.move && !r.remote && this.ready(r)) this.use(r, this.prey(r).map((o) => o.id));
      // One press is one move.
      r.controls.move = false;
      const move = moveOf(r);
      this.lock(r, dt);
      if (r.vehicle.lit && !this.boosted[r.id] && move === 'oil') this.ignite(r);
      this.boosted[r.id] = r.vehicle.lit;
      if (move === 'hop' || move === 'glide') this.stomp(r);
      if (move === 'fire' && r.used < FIRE.seconds) this.scrape(r);
      if (move === 'flip' && !r.remote && r.used < FLIP.seconds) this.swing(r);
      if (move === 'fire' && r.used < FIRE.seconds) this.lay(r, this.flames, FIRE.gap);
      if (move === 'oil' && r.used < OIL.seconds) this.lay(r, this.pools, OIL.gap);
      if (move === 'barrels') this.unload(r);
    }
    for (const m of [...this.missiles]) this.fly(m, dt);
    for (const b of [...this.barrels]) this.roll(b, dt);
    for (const [list, most] of [[this.flames, FIRE.burns], [this.pools, OIL.lasts]] as const) for (const f of [...list]) {
      // A page that slept makes up for the time that it missed without any steps, and this must not lie there for longer than for everybody else.
      f.age = this.race.time - f.born;
      if (f.age > most) list.splice(list.indexOf(f), 1);
    }
    this.kindle();
    for (const r of racers) {
      this.scorch(r);
      if (this.pools.length) this.grease(r);
      this.singe(r, dt);
    }
  }

  /** Whether a car burns all around at the moment. */
  ringed(r: Racer): boolean {
    return moveOf(r) === 'ring' && r.used < RING.seconds && r.vehicle.crewed && !r.vehicle.damp && !r.burn && !r.wait;
  }

  /** Lets the next barrel go. */
  private unload(r: Racer): void {
    const n = this.rolled.get(r.id) ?? BARRELS.count;
    const v = r.vehicle;
    if (n >= BARRELS.count || r.used < n * BARRELS.every) return;
    this.rolled.set(r.id, v.crewed ? n + 1 : BARRELS.count);
    if (!v.crewed) return;
    const flat = norm(v3(v.fwd.x, 0, v.fwd.z));
    const pos = add(v.pos, rotate(v.rot, v3((n - (BARRELS.count - 1) / 2) * BARRELS.apart, 0.4, -v.spec.half.z - 0.8)));
    this.barrels.push({ id: this.count++, owner: r.id, pos, vel: mul(flat, Math.max(4, v.speed * BARRELS.keep)), age: 0 });
  }

  private roll(b: Barrel, dt: number): void {
    const { racers, track } = this.race;
    b.age += dt;
    const keep = 1 - BARRELS.drag * dt;
    b.vel = v3(b.vel.x * keep, b.vel.y - GRAVITY * dt, b.vel.z * keep);
    let next = add(b.pos, mul(b.vel, dt));
    // It stops at whatever is in its way.
    if (this.wall(b.pos, v3(next.x, b.pos.y, next.z))) {
      next = v3(b.pos.x, next.y, b.pos.z);
      b.vel = v3(0, b.vel.y, 0);
    }
    const floor = track.floorAt(next.x, next.y, next.z) + BARRELS.high;
    if (next.y < floor) {
      next.y = floor;
      b.vel.y = Math.max(0, b.vel.y);
    }
    b.pos = next;
    const hit = b.age > BARRELS.safe ? racers.find((o) => this.open(racers[b.owner], o) && this.meets(o, b.pos)) : undefined;
    const drowned = next.y < this.race.lavaAt(next.x, next.z);
    if (!hit && !drowned && b.age < BARRELS.lasts) return;
    this.barrels.splice(this.barrels.indexOf(b), 1);
    if (drowned) return;
    if (hit) this.strike(racers[b.owner], hit, 0);
    this.race.bombs.blast(b.pos, racers[b.owner], hit, BARRELS.power, BARRELS.reach, BARRELS.hurts);
  }

  /** The slam of `r` pushes somebody away. */
  private shove(r: Racer, o: Racer): void {
    this.strike(r, o, SLAM.power);
    if (o.remote || o.burn || o.wait) return;
    const v = o.vehicle;
    const k = clamp((1400 / v.spec.mass) ** 0.25, 0.85, 1.15) * tossedOf(v.fit) * lerp(1, SLAM.edge, clamp(this.seen(r, o).ahead / SLAM.far, 0, 1));
    const way = sub(v.pos, r.vehicle.pos);
    const flat = Math.hypot(way.x, way.z) || 1;
    v.body.setLinvel(add(v.body.linvel(), v3((way.x / flat) * SLAM.push * k, SLAM.up * k, (way.z / flat) * SLAM.push * k)), true);
    v.body.setAngvel(add(v.body.angvel(), v3(0, (o.id % 2 ? 1 : -1) * SLAM.turn * k, 0)), true);
  }

  /** Sets the oil alight that touches a flame, burning tyres or other burning oil. */
  private kindle(): void {
    const dark = this.pools.filter((p) => !p.lit);
    if (!dark.length) return;
    const { time, racers } = this.race;
    const near = (p: Spot, at: V3, far: number): boolean => Math.hypot(p.pos.x - at.x, p.pos.z - at.z) < far && Math.abs(p.pos.y - at.y) < 2.5;
    const hot = this.pools.filter((p) => p.lit && time - p.lit.at > OIL.spreads);
    const torches = racers.filter((r) => r.vehicle.scorched && r.vehicle.grounded);
    for (const p of dark) {
      const by = this.flames.find((f) => near(p, f.pos, OIL.wide + FIRE.wide / 2))?.owner
        ?? hot.find((q) => near(p, q.pos, OIL.next))?.lit!.by
        ?? racers.find((r) => this.ringed(r) && near(p, r.vehicle.pos, OIL.wide + RING.reach + r.vehicle.spec.half.x))?.id
        ?? torches.find((r) => near(p, r.vehicle.pos, OIL.wide + r.vehicle.spec.half.x))?.vehicle.burntBy;
      if (by === undefined) continue;
      p.lit = { at: time, by };
      this.race.events.push({ type: 'lit', id: by, at: p.pos });
      // It is gone once it has burnt, or when the ground would have soaked it up.
      p.born = Math.min(p.born, time + OIL.burns - OIL.lasts);
    }
  }

  /** How far the tyres of somebody have burnt, from 0 to 1, which is when they pop. */
  burnt(r: Racer): number {
    return clamp((this.heat[r.id] ?? 0) / FIRE.pops, 0, 1);
  }

  /** Pops the tyres that have burnt for too long, and tells everybody on this computer about it. */
  private singe(r: Racer, dt: number): void {
    const v = r.vehicle;
    // New tyres that catch fire at once last as long as the first ones.
    this.heat[r.id] = v.scorched && !v.flat ? (this.heat[r.id] ?? 0) + dt : 0;
    // Only the computer that drives a vehicle decides this, and the others copy it.
    if (!r.remote && v.crewed && !v.flat && this.heat[r.id] > FIRE.pops && !this.race.rules?.tough(r)) {
      v.flat = FLAT.seconds * (v.fit.body === 'jack' ? JACK.back : 1);
      // The bang blows the fire out.
      v.scorched = 0;
    }
    if (v.flat && !this.popped[r.id]) this.race.events.push({ type: 'pop', id: r.id, at: v.pos });
    this.popped[r.id] = !!v.flat;
    if (v.doused) this.race.events.push({ type: 'doused', id: r.id, at: v.pos });
    v.doused = false;
  }

  private swing(r: Racer): void {
    for (const o of this.race.racers) {
      if (r.whom.includes(o.id) || !this.open(r, o) || !this.reaches(r, o)) continue;
      r.whom.push(o.id);
      this.flip(r, o);
    }
  }

  /** Whether the bumper swings at the last moment, and the truck comes at them fast. */
  private perfect(r: Racer, o: Racer): boolean {
    const [v, w] = [r.vehicle, o.vehicle];
    const way = sub(w.pos, v.pos);
    const along = Math.abs(dot(w.fwd, v.fwd));
    const gap = way.x * v.fwd.x + way.z * v.fwd.z - v.spec.half.z - along * w.spec.half.z - (1 - along) * w.spec.half.x;
    return gap < SKILL.perfect.near && dot(sub(v.expected, w.expected), v.fwd) > SKILL.perfect.rush;
  }

  private flip(r: Racer, o: Racer): void {
    this.strike(r, o, FLIP.power);
    if (o.remote || o.burn || o.wait) return;
    const v = o.vehicle;
    const k = clamp((1400 / v.spec.mass) ** 0.25, 0.85, 1.15) * tossedOf(v.fit);
    const now = v.body.linvel();
    const way = r.vehicle.fwd;
    // What falls faster is thrown harder, so that it gets just as high.
    const well = this.perfect(r, o);
    if (well) this.shine(r);
    const up = FLIP.up * k * Math.sqrt(v.weight.fall) * (well ? SKILL.perfect.up : 1);
    const on = (well ? SKILL.perfect.on : FLIP.on) * k;
    v.body.setLinvel(v3(now.x + way.x * on, Math.max(0, now.y) + up, now.z + way.z * on), true);
    // They turn over the way that the bumper pushes them.
    v.body.setAngvel(add(v.body.angvel(), mul(cross(v3(0, 1, 0), way), FLIP.roll * k * (well ? SKILL.perfect.roll : 1))), true);
  }

  /** Leaves something on the road behind somebody, every `gap` metres. */
  private lay(r: Racer, list: Spot[], gap: number): void {
    const { track } = this.race;
    const v = r.vehicle;
    const back = add(v.pos, rotate(v.rot, v3(0, 0, -v.spec.half.z)));
    const last = this.trail.get(r.id);
    // Whoever is put back on the road in the middle of it stands still there, and it is over.
    if (!v.crewed || !v.grounded || v.damp || v.inLava || Math.hypot(v.expected.x, v.expected.z) < 1 || (last && Math.hypot(last.x - back.x, last.z - back.z) < gap)) return;
    back.y = track.floorAt(back.x, back.y, back.z);
    this.trail.set(r.id, back);
    list.push({ id: this.count++, owner: r.id, pos: back, born: this.race.time, age: 0 });
  }

  private scorch(o: Racer): void {
    const v = o.vehicle;
    const { time, racers } = this.race;
    if (!v.grounded || v.damp || fireproof(v) || v.scorched > FIRE.scorch - 0.1) return;
    const f = this.touches(o, this.flames, FIRE.wide) ?? this.touches(o, this.pools.filter((p) => p.lit), OIL.wide);
    const owner = f ? racers[f.lit?.by ?? f.owner] : racers.find((r) => this.ringed(r) && this.open(r, o) && this.warms(r, o));
    if (!owner) return;
    if (time - (this.searedAt[o.id] ?? -9) > FIRE.scorch) this.trap(owner, o);
    this.searedAt[o.id] = time;
    // Their own computer says whether their tyres burn. Otherwise oil that they set alight would burn for some and not for others. Tyres that have popped have nothing left to burn.
    if (!o.remote && !v.flat) {
      // The fire burns the oil off the tyres.
      v.oiled = 0;
      v.scorched = FIRE.scorch;
      v.burntBy = owner.id;
    }
    if (time - (this.burntAt[o.id] ?? -9) < FIRE.again) return;
    this.burntAt[o.id] = time;
    this.race.rules?.bombed(o, FIRE.hurts, owner);
  }

  /** Whether the fire around a car reaches somebody. */
  private warms(r: Racer, o: Racer): boolean {
    const [a, b] = [r.vehicle.pos, o.vehicle.pos];
    return Math.hypot(a.x - b.x, a.z - b.z) < RING.reach + r.vehicle.spec.half.x + o.vehicle.spec.half.x && Math.abs(a.y - b.y) < 2.5;
  }

  /** Puts oil on the tyres of whoever drives through a puddle. */
  private grease(o: Racer): void {
    const v = o.vehicle;
    if (!v.grounded || v.damp || v.oiled > OIL.slip - 0.1) return;
    const p = this.touches(o, this.pools.filter((q) => !q.lit), OIL.wide);
    if (!p) return;
    if (!v.oiled) this.trap(this.race.racers[p.owner], o);
    v.oiled = OIL.slip;
  }

  /** What a foe of theirs has left on the road, or set alight there, right below them. */
  private touches(o: Racer, list: Spot[], wide: number): Spot | undefined {
    const { pos, spec } = o.vehicle;
    return list.find((q) => Math.hypot(q.pos.x - pos.x, q.pos.z - pos.z) < wide + spec.half.x && Math.abs(q.pos.y - pos.y) < 2.5 && this.open(this.race.racers[q.lit?.by ?? q.owner], o));
  }

  /** Driving along a trail is one hit after the other, but it counts once for each of them, and pays once for all. */
  private trap(owner: Racer, o: Racer): void {
    if (owner.whom.includes(o.id)) return;
    this.strike(owner, o, 0, !owner.whom.length);
    owner.whom.push(o.id);
  }

  private fly(m: Missile, dt: number): void {
    const { racers } = this.race;
    m.age += dt;
    const prey = m.at === null ? null : racers[m.at];
    if (prey?.vehicle.crewed) {
      // It turns towards where they are, like a wheel that can only turn so far.
      const way = sub(prey.vehicle.pos, m.pos);
      const off = Math.atan2(way.x * m.vel.z - way.z * m.vel.x, way.x * m.vel.x + way.z * m.vel.z);
      const turn = MISSILE.turn * (m.locked ? SKILL.lock.turn : 1);
      // Once it has passed them it does not come back.
      if (Math.abs(off) < 1.6) {
        const a = clamp(off, -turn * dt, turn * dt);
        m.vel = v3(m.vel.x * Math.cos(a) + m.vel.z * Math.sin(a), 0, m.vel.z * Math.cos(a) - m.vel.x * Math.sin(a));
      }
    }
    const next = add(m.pos, mul(v3(m.vel.x, 0, m.vel.z), dt));
    const pace = Math.hypot(m.vel.x, m.vel.z);
    const ground = (d: number): number => this.top(next.x + (m.vel.x / pace) * d, next.y, next.z + (m.vel.z / pace) * d);
    const floor = ground(0);
    // It begins to climb a little before a slope, but it does not fly over a cliff.
    const ahead = Math.max(...[4, 8, 12, 16].map((d) => ground(d) - d * 0.35));
    const want = (ahead - floor < MISSILE.climb ? Math.max(floor, ahead) : floor) + MISSILE.high;
    next.y = clamp(want, m.pos.y - MISSILE.fall * dt, m.pos.y + MISSILE.rise * dt);
    m.vel.y = (next.y - m.pos.y) / dt;
    const wall = next.y < floor || this.wall(m.pos, next);
    if (!wall) m.pos = next;
    const hit = racers.find((o) => this.open(racers[m.owner], o) && this.meets(o, m.pos));
    const caught = !hit && this.caught(m);
    if (!hit && !wall && m.age < MISSILE.life && !caught) return;
    this.missiles.splice(this.missiles.indexOf(m), 1);
    if (hit) this.strike(racers[m.owner], hit, 0);
    if (m.small) {
      if (hit) hit.vehicle.dazed = DAZED.seconds;
      this.race.bombs.blast(m.pos, racers[m.owner], hit, ROCKETS.power, ROCKETS.reach, ROCKETS.hurts, false);
    } else this.race.bombs.blast(m.pos, racers[m.owner], hit, MISSILE.power * (m.locked ? SKILL.lock.power : 1), MISSILE.reach, caught ? 0 : MISSILE.hurts);
  }

  /** Whether a missile has flown into oil that has only just come out of a tanker, in a game in which that stops it. Its blast still shoves, but it hurts nobody. */
  private caught(m: Missile): boolean {
    const { rules, racers } = this.race;
    return !!rules?.oilStops && this.pools.some((p) => p.age < OIL.fresh && Math.hypot(p.pos.x - m.pos.x, p.pos.z - m.pos.z) < OIL.wide && Math.abs(p.pos.y - m.pos.y) < 4 && this.race.foes(racers[p.owner], racers[m.owner]));
  }

  /** How high the ground is, or whatever lies over it. */
  private top(x: number, y: number, z: number): number {
    const { track } = this.race;
    return Math.max(track.floorAt(x, y, z), this.race.lavaAt(x, z), track.map.lava ? -Infinity : WATER_Y);
  }

  private meets(o: Racer, at: V3): boolean {
    const { pos, rot, spec } = o.vehicle;
    const q = rotate({ x: -rot.x, y: -rot.y, z: -rot.z, w: rot.w }, sub(at, pos));
    return Math.abs(q.x) < spec.half.x + 0.7 && Math.abs(q.z) < spec.half.z + 0.7 && q.y > -1.2 && q.y < spec.boxY + spec.half.y + 0.9;
  }

  /** The move of `r` has got `o`. `power` is what it costs their health, compared with a bomb. */
  private strike(r: Racer, o: Racer, power: number, pays = true): void {
    this.struckAt[o.id] = this.race.time;
    this.race.events.push({ type: 'struck', id: o.id, by: r.id, move: moveOf(r), at: o.vehicle.pos });
    if (pays) this.race.praise(r);
    if (power) this.race.rules?.bombed(o, power, r);
    this.race.bounty?.wrong(o, r);
    // A missile makes them angry with its blast.
    if (!aims(r) && moveOf(r) !== 'barrels') this.race.feuds.wrong(o, r, moveOf(r) === 'flip' ? 0.8 : 0.4);
  }

  /** Whether a missile is after somebody. */
  chased(r: Racer): boolean {
    return this.missiles.some((m) => m.at === r.id);
  }

  /**
   * Whether this is a good moment for a bot to use its move. `clear` says whether the way ahead is straight and free for so
   * many metres, and `prey` is whoever the bot is after. The bot then only has to set `controls.move`.
   */
  wise(r: Racer, clear: (metres: number, landing?: boolean) => boolean, prey?: Racer | null, hop = 1): boolean {
    if (!this.ready(r)) return false;
    // They look a few times a second, and not all in the same step.
    const { time, racers, world, bite } = this.race;
    if ((Math.round(time / world.timestep) + r.id) % 10) return false;
    // In an easy game they forget about it most of the time, and on medium now and then.
    if ((Math.floor(time / 5) + r.id) % 3 > STEPS[bite]) return false;
    const { pos, fwd, speed, kind, grounded } = r.vehicle;
    const move = moveOf(r);
    // In infected nobody has a character.
    const sly = this.race.infected ? 0.5 : r.mind?.sly;
    const mercy = r.fury || this.race.rules?.marked === r ? MERCY.fury : lerp(MERCY.plain, MERCY.sly, sly ?? 0.4) * between(bite, 1.5, 1);
    // In a race the bots would only hold each other up, so they keep it for whoever made them furious and for a few rivals. It makes no difference who of those is a person.
    const rival = (o: Racer): boolean => bite === 'easy' || !!this.race.rules || r.fury?.at === o.id || (o.id + r.id) % RIVALS === 0;
    const fair = (o: Racer): boolean => rival(o) && time - (this.struckAt[o.id] ?? -99) > mercy && !this.chased(o);
    if (kind === 'jeep') {
      const o = this.target(r);
      // Whoever is furious keeps it for the one who made them so.
      return !!o && fair(o) && (!r.fury || o === prey) && len(sub(o.vehicle.pos, pos)) > 12;
    }
    // The slam is for getting rid of somebody in front of them.
    if (move === 'slam') return this.prey(r).some(fair);
    if (kind === 'truck') return this.prey(r).some((o) => fair(o) && (!r.fury || o === prey));
    if (!grounded || speed < 14) return false;
    const near = (from: number, to: number, side: number, whom: (o: Racer) => boolean = () => true): boolean => racers.some((o) => {
      if (!whom(o) || !this.open(r, o)) return false;
      const way = sub(o.vehicle.pos, pos);
      const ahead = way.x * fwd.x + way.z * fwd.z;
      return ahead > from && ahead < to && Math.abs(way.x * -fwd.z + way.z * fwd.x) < side && Math.abs(way.y) < 4;
    });
    if (kind === 'bike') {
      // A cunning one also jumps over what others have left on the road.
      const trap = (sly ?? 0) > CUNNING && [...this.race.bombs.list, ...this.flames.filter((f) => f.owner !== r.id), ...this.pools].some((b) => {
        const way = sub(b.pos, pos);
        const ahead = way.x * fwd.x + way.z * fwd.z;
        return ahead > speed * 0.2 && ahead < speed * 0.6 && Math.abs(way.x * -fwd.z + way.z * fwd.x) < 1.6 && Math.abs(way.y) < 3;
      });
      // A hop is worth more than a missile in the back, even just before a bend.
      if (this.missiles.some((m) => m.at === r.id && len(sub(m.pos, pos)) < 30)) return clear((speed + HOP.forward) * (move === 'glide' ? 3 : 1.7), true);
      const { infected } = this.race;
      // Somebody infected wants to touch them and not to fly over them, but the burst brings them closer.
      if (infected?.sick(r)) return (trap || near(20, 45, 4, (o) => o === prey)) && clear(speed * (move === 'glide' ? 3.6 : 2.4), true);
      if (infected && near(-13 * hop, -1, 4) && clear(speed * (move === 'glide' ? 3.6 : 2.4), true)) return true;
      return (trap || near(4, move === 'glide' ? 34 : 16, 3)) && clear(speed * (move === 'glide' ? 3.6 : 2.4), true);
    }
    if (move === 'barrels') return near(-32, -9, 4, (o) => rival(o) && fair(o));
    if (move === 'ring') return near(-6, 6, 5, (o) => rival(o) && fair(o) && !fireproof(o.vehicle));
    // Oil is best with a few of them behind, and one is enough.
    if (kind === 'tanker') return near(-40, -7, 5, rival);
    // The dash is also a way to hit somebody harder.
    return (near(-28, -5, 4, rival) || near(5, 22, 2, (o) => o === prey && rival(o))) && clear(speed * 2.8);
  }
}
