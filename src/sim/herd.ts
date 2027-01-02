import { between, type Bite } from './cast';
import { tideAt } from './arena';
import type { Nav } from './nav';
import type { Infected } from './infected';
import { habitsOf, type Habits } from './habits';
import { clamp } from './noise';
import { Pilot, type Goal, type Mind as Base } from './pilot';
import type { Race, Racer } from './race';

interface Mind extends Base {
  /** The place that somebody healthy flees to, or the one that somebody infected is after. */
  to: [x: number, z: number] | null;
  after: Racer | null;
  /** When they think about that again. */
  until: number;
  /** How fast they want to drive at most, in m/s. */
  pace: number;
  /** Somebody infected is so near that they flee as fast as they can. */
  scared: boolean;
}

/** Somebody healthy flees from everybody who can be with them in about `from` metres of driving. They are more afraid the more are infected. */
const AFRAID = { from: 30, more: 12 };
/** How fast somebody healthy drives while nobody is near, in m/s. */
const STROLL = 13;
/** Whoever is much faster than the one they hunt flies past when that one turns. So this is how much faster they may be, at once and for each metre between them. */
const CLOSING = { least: 8, more: 0.3 };
/** Somebody infected goes straight for whoever is this close and in sight. */
const SEEN = 46;
/** Bots know many places to flee to, and look at so many of them each time, and at one more for each two who are infected. */
const LOOK = 8;
/** How wide the circle is on which they turn round, and how much room it needs, in metres. */
const ROUND = { wide: 6.5, room: 2.5 };
/** Somebody infected heads others off up to `far` metres ahead of them, and counts on driving this fast, in m/s. */
const CUT = { far: 60, pace: 26, round: 1.2 };
/** How well they play on the easiest level and in carnage, from 0 to 1. */
const WITS = { easy: 0.2, carnage: 0.9 };
/** A bomb is for somebody who is right behind, and not more often than this, in seconds. */
const BOMB = 6;

/** Drives the bots in infected. The healthy ones keep away from the others, and the infected ones hunt. */
export class Herd extends Pilot<Mind> {
  /** How each of them plays once they are infected. */
  readonly hunting: Habits[] = [];
  /** The level of everybody healthy, when it is not that of the game. The training lets them play as well as a person. */
  prey: Bite | null = null;
  private readonly havens: [number, number][];
  /** The ways to them that they still have to learn, dry ones and others. */
  private readonly unknown: [nav: Nav, x: number, z: number, dry: boolean][];
  /** When they learnt the last one. */
  private learnt = -Infinity;

  constructor(race: Race, private readonly plague: Infected, rand: () => number) {
    super(race, plague, rand, (_, mind) => ({ ...mind, to: null, after: null, until: -9, pace: 60, scared: false }));
    this.learn();
    this.havens = plague.spots;
    this.unknown = plague.ways.list.flatMap((nav) => [false, true].flatMap((dry) => this.havens.map(([x, z]): [Nav, number, number, boolean] => [nav, x, z, dry])));
  }

  /** Gives everybody the habits of their vehicle on both sides. Here nobody has a character, because all that counts is to catch or to get away. */
  learn(): void {
    const { race, prey } = this;
    for (const r of race.racers) {
      this.hunting[r.id] = habitsOf('infected', race.bite, r.vehicle.kind, 'hunting');
      this.habits[r.id] = habitsOf('infected', prey ?? race.bite, r.vehicle.kind, 'hunted');
    }
  }

  protected override bite(r: Racer): Bite {
    return (!this.plague.sick(r) && this.prey) || this.race.bite;
  }

  /** How well they do this, from 0 to 1. In an easy game that is not well. Nobody would have fun with twelve perfect drivers. */
  private wits(r: Racer): number {
    return between(this.bite(r), WITS.easy, WITS.carnage);
  }

  protected override own(r: Racer): Habits {
    return (this.plague.sick(r) ? this.hunting : this.habits)[r.id];
  }

  protected override rushes(r: Racer): boolean {
    return this.plague.sick(r) || this.minds[r.id].scared;
  }

  /** In a chase every second counts, so they only drive backwards when something stands on the circle that they would drive round. */
  protected override narrow(r: Racer, angle: number): boolean {
    const { nav } = this.plague;
    const { pos, fwd } = r.vehicle;
    const side = Math.sign(angle) || 1;
    for (let a = 0.35; a < Math.min(Math.abs(angle), 2.8); a += 0.35) {
      const [on, out] = [ROUND.wide * Math.sin(a), ROUND.wide * (1 - Math.cos(a)) * side];
      const [x, z] = [pos.x + fwd.x * on - fwd.z * out, pos.z + fwd.z * on + fwd.x * out];
      if (nav.roomAt(x, z) < ROUND.room * this.own(r).turns || nav.kindAt(x, z) === 'gap') return true;
    }
    return false;
  }

  moved(r: Racer): void {
    super.moved(r);
    Object.assign(this.minds[r.id], { to: null, after: null, until: -9 });
  }

  /** While they wait for the start, they learn the ways to their havens one by one. All of them at once would make the game stutter. */
  drive(r: Racer): void {
    const { time } = this.race;
    if (this.unknown.length && time > this.learnt && this.plague.held(r)) {
      this.learnt = time;
      while (this.unknown.length) {
        const [nav, ...to] = this.unknown.shift()!;
        if (nav.learn(...to)) break;
      }
    }
    super.drive(r);
  }

  /** Healthy bots get careless when somebody who hunts alone catches nobody for long, from 0 to 1. Otherwise a round could go by without anything happening. */
  private get careless(): number {
    return this.plague.healthy === this.race.racers.length - 1 ? this.plague.hunger : 0;
  }

  /** The infected who matter to somebody, with how far they are. */
  private foes(r: Racer): { o: Racer; far: number }[] {
    return this.race.racers.filter((o) => this.plague.sick(o) && this.there(o)).map((o) => ({ o, far: this.far(r, o.vehicle.pos) })).sort((a, b) => a.far - b.far);
  }

  protected goal(r: Racer): Goal {
    const { nav } = this.plague;
    const { x, z } = r.vehicle.pos;
    // They stay off the path that floods when it is about to.
    const dry = nav.kindAt(x, z) !== 'flood' && (tideAt(this.race.time) > 0 || tideAt(this.race.time + 3) > 0);
    return this.plague.sick(r) ? this.chase(r, dry) : this.flee(r, dry);
  }

  protected think(r: Racer): void {
    super.think(r);
    const mind = this.minds[r.id];
    const { prey, pace } = mind;
    const own = this.own(r);
    mind.most = Math.min(mind.most, prey ? prey.vehicle.speed + CLOSING.least * own.closing + CLOSING.more * own.closes * this.far(r, prey.vehicle.pos) : pace);
  }

  private flee(r: Racer, dry: boolean): Goal {
    const { nav } = this.plague;
    const { pos, fwd } = r.vehicle;
    const mind = this.minds[r.id];
    const like = this.own(r);
    const foes = this.foes(r).slice(0, 5);
    const sick = this.race.racers.length - this.plague.healthy;
    const scared = !!foes.length && foes[0].far < (AFRAID.from + AFRAID.more * sick) * like.afraid;
    mind.scared = scared;
    const there = !mind.to || Math.hypot(mind.to[0] - pos.x, mind.to[1] - pos.z) < 24;
    if (there || this.race.time > mind.until) {
      let most = -Infinity;
      for (let i = 0; i < (LOOK + sick / 2) * like.tries; i++) {
        const [x, z] = i || !mind.to || there ? this.havens[Math.floor(this.rand() * this.havens.length)] : mind.to;
        const way = nav.to(x, z, dry);
        const own = nav.costAt(way, pos.x, pos.z);
        if (own === Infinity || own < 12) continue;
        // A good place is one that they reach long before anybody else, over a way that does not lead past them.
        let least = 60;
        for (const { o } of foes) least = Math.min(least, nav.costAt(way, o.vehicle.pos.x, o.vehicle.pos.z) - own);
        let past = 0;
        nav.path(way, pos.x, pos.z, 90).forEach(([u, v], k) => {
          if (k % 4) return;
          for (const { o } of foes) {
            const vel = o.vehicle.body.linvel();
            // Where the other one could be by then.
            const t = Math.min(1.5, (k * 2.5) / 28);
            const d = Math.hypot(o.vehicle.pos.x + vel.x * t - u, o.vehicle.pos.z + vel.z * t - v);
            past += Math.max(0, 34 - d) * (k < 16 ? 1.5 : 0.8);
          }
        });
        const [first, second] = nav.path(way, pos.x, pos.z, 12).slice(-1).map(([u, v]) => [u - pos.x, v - pos.z])[0] ?? [0, 0];
        const turn = 1 - (first * fwd.x + second * fwd.z) / (Math.hypot(first, second) || 1);
        const worth = least - past * 0.6 * like.past - turn * 14 * like.round + Math.min(own, 60) * 0.15 + (i ? 0 : 12) + this.rand() * (26 - 20 * this.wits(r));
        if (worth > most) [most, mind.to] = [worth, [x, z]];
      }
      mind.until = this.race.time + (scared ? 0.7 * like.again + 0.8 * (1 - this.wits(r)) + 3 * this.careless : 3);
    }
    const [x, z] = mind.to ?? [pos.x, pos.z];
    // Nobody hurries while nobody is near.
    mind.pace = scared ? 60 - 45 * this.careless : STROLL * like.stroll;
    return { x, z, way: nav.to(x, z, dry), most: 60 };
  }

  private chase(r: Racer, dry: boolean): Goal {
    const { nav } = this.plague;
    const { race } = this;
    const { pos } = r.vehicle;
    const mind = this.minds[r.id];
    const like = this.own(r);
    mind.pace = 60;
    if (!mind.after || this.plague.sick(mind.after) || !this.there(mind.after) || race.time > mind.until) {
      let least = Infinity;
      const old = mind.after;
      mind.after = null;
      const way = nav.to(pos.x, pos.z, dry);
      for (const o of race.racers) {
        if (this.plague.sick(o) || !this.there(o)) continue;
        // The others who are after the same one count, so that they spread out.
        const others = race.racers.filter((q) => q !== r && q.bot && this.plague.sick(q) && this.minds[q.id].after === o).length;
        // Somebody may stand where no way leads, such as close to a wall, and is not safe there.
        const far = nav.costAt(way, ...nav.nearest(o.vehicle.pos.x, o.vehicle.pos.z)) * (o === old ? 0.8 : 1) + others * 14 * like.others + this.behind(r, o) * 8 * like.round + this.rand() * 8;
        if (far < least) [least, mind.after] = [far, o];
      }
      mind.until = race.time + 2 + this.rand();
    }
    if (!mind.after) {
      const [x, z] = this.havens[(r.id * 5 + Math.floor(race.time / 6)) % this.havens.length];
      mind.pace = STROLL;
      return { x, z, way: nav.to(x, z, dry), most: 60 };
    }
    const near = this.corner(r, mind.after);
    if (near) return near;
    // They head for where the other one will be. Somebody who hunts alone does it as well as they can.
    const wits = this.plague.healthy === race.racers.length - 1 ? 1 : this.wits(r);
    const { pos: q, body } = mind.after.vehicle;
    const vel = body.linvel();
    const t = clamp(this.far(r, q) / 45, 0, 1.6) * like.meet * (0.5 + 0.5 * wits);
    const lead = [vel.x * t, vel.z * t];
    // The first place on the line that the other one drives along where they are no later. They mix that with the guess above.
    const pace = Math.hypot(vel.x, vel.z);
    const cut = clamp(0.5 * like.cut * wits, 0, 1);
    if (pace > 4 && cut > 0.05) {
      let far = 0;
      for (let d = 6; d <= CUT.far; d += 6) {
        const [a, b] = [q.x + (vel.x / pace) * d, q.z + (vel.z / pace) * d];
        if (!nav.good(a, b)) break;
        far = d;
        // Their own way there is a little longer than the straight line.
        if ((Math.hypot(a - pos.x, b - pos.z) * CUT.round) / CUT.pace <= d / pace) break;
      }
      // Nothing is known about what lies behind a ramp or a jump.
      if (far) {
        lead[0] += ((vel.x / pace) * far - lead[0]) * cut;
        lead[1] += ((vel.z / pace) * far - lead[1]) * cut;
      }
    }
    const [x, z] = nav.nearest(q.x + lead[0], q.z + lead[1]);
    return { x, z, way: nav.to(x, z, dry), most: 60, who: mind.after };
  }

  /** How much they would have to turn round for somebody, from 0 to 1. */
  private behind(r: Racer, o: Racer): number {
    const { pos, fwd } = r.vehicle;
    const [dx, dz] = [o.vehicle.pos.x - pos.x, o.vehicle.pos.z - pos.z];
    return (1 - (dx * fwd.x + dz * fwd.z) / (Math.hypot(dx, dz) || 1)) / 2;
  }

  /** The last metres to somebody who hides where no way leads. Only lava keeps them away. */
  private corner(r: Racer, o: Racer): Goal | null {
    const { nav } = this.plague;
    const { x, z } = r.vehicle.pos;
    const q = o.vehicle.pos;
    const far = this.far(r, q);
    if (nav.good(q.x, q.z) || far > 18) return null;
    for (let d = 2; d < far; d += 2) if (['lava', 'gap'].includes(this.contest.arena.kind(x + ((q.x - x) * d) / far, z + ((q.z - z) * d) / far))) return null;
    return { x: q.x, z: q.z, way: null, most: 12 };
  }

  /** A touch is enough, so nobody has to be pushed anywhere. */
  protected override push(): [x: number, z: number] {
    return [0, 0];
  }

  protected hunt(r: Racer): Racer | null {
    if (!this.plague.sick(r)) return null;
    const { pos, fwd } = r.vehicle;
    let [best, least]: [Racer | null, number] = [null, Infinity];
    for (const o of this.race.racers) {
      if (this.plague.sick(o) || !this.there(o)) continue;
      const q = o.vehicle.pos;
      const [dx, dz] = [q.x - pos.x, q.z - pos.z];
      const far = Math.hypot(dx, dz);
      const ahead = dx * fwd.x + dz * fwd.z;
      const side = Math.abs(dx * -fwd.z + dz * fwd.x);
      if (far > SEEN * this.own(r).seen || ahead < 0 || side > 6 + ahead || Math.abs(q.y - pos.y) > 6 || far + side >= least) continue;
      if (this.plague.nav.clear(pos.x, pos.z, q.x, q.z, 2.5)) [best, least] = [o, far + side];
    }
    return best;
  }

  protected shy(r: Racer, o: Racer, ahead: number, off: number): number {
    if (this.plague.sick(r) || !this.there(o)) return 0;
    const { speed } = r.vehicle;
    if (ahead < -2 || ahead > (10 + speed * 0.9) * this.own(r).swerve || Math.abs(off) > 9) return 0;
    return (off > 0 ? -0.55 : 0.55) * (1 - Math.abs(off) / 12) * this.own(r).shy * (1 - this.careless);
  }

  protected bombs(r: Racer): boolean {
    return !this.plague.sick(r) && r.dropped > (BOMB + 6 * (1 - this.wits(r))) * this.own(r).bomb && r.vehicle.speed > 8 && this.chased(r);
  }
}
