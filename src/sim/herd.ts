import { tideAt } from './arena';
import type { Infected } from './infected';
import { clamp } from './noise';
import { Pilot, type Goal, type Mind as Base } from './pilot';
import type { Race, Racer } from './race';

interface Mind extends Base {
  /** The place that somebody healthy flees to, or the one that somebody infected is after. */
  to: [x: number, z: number] | null;
  after: Racer | null;
  /** When they think about that again. */
  until: number;
  /** How well they do this, from 0 to 1. It is their cunning, and in an easy game they have little of it. Nobody would have fun with twelve perfect drivers. */
  wits: number;
}

/** Somebody healthy flees from everybody who can be with them in about this many metres of driving. */
const AFRAID = 95;
/** Somebody infected goes straight for whoever is this close and in sight. */
const SEEN = 46;
/** Bots know this many places to flee to, and look at so many of them each time. */
const LOOK = 9;
/** A bomb is for somebody who is right behind, and not more often than this, in seconds. */
const BOMB = 6;

/** Drives the bots in infected. The healthy ones keep away from the others, and the infected ones hunt. */
export class Herd extends Pilot<Mind> {
  private readonly havens: [number, number][];

  constructor(race: Race, private readonly plague: Infected, rand: () => number) {
    super(race, plague, rand, (r, mind) => ({ ...mind, to: null, after: null, until: -9, wits: race.bite === 'easy' ? 0.35 * (r.mind?.sly ?? 0.5) : 0.25 + 0.65 * (r.mind?.sly ?? 0.5) }));
    this.havens = plague.spots;
  }

  moved(r: Racer): void {
    super.moved(r);
    Object.assign(this.minds[r.id], { to: null, after: null, until: -9 });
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

  private flee(r: Racer, dry: boolean): Goal {
    const { nav } = this.plague;
    const { pos, fwd } = r.vehicle;
    const mind = this.minds[r.id];
    const foes = this.foes(r).slice(0, 5);
    const scared = !!foes.length && foes[0].far < AFRAID;
    const there = !mind.to || Math.hypot(mind.to[0] - pos.x, mind.to[1] - pos.z) < 24;
    if (there || this.race.time > mind.until) {
      let most = -Infinity;
      for (let i = 0; i < LOOK; i++) {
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
        const worth = least - past * 0.6 - turn * 14 + Math.min(own, 60) * 0.15 + (i ? 0 : 12) + this.rand() * (26 - 20 * mind.wits);
        if (worth > most) [most, mind.to] = [worth, [x, z]];
      }
      mind.until = this.race.time + (scared ? 0.7 + 0.8 * (1 - mind.wits) : 3);
    }
    const [x, z] = mind.to ?? [pos.x, pos.z];
    // Nobody hurries while nobody is near.
    return { x, z, way: nav.to(x, z, dry), most: scared ? 60 : 17 };
  }

  private chase(r: Racer, dry: boolean): Goal {
    const { nav } = this.plague;
    const { race } = this;
    const { pos } = r.vehicle;
    const mind = this.minds[r.id];
    if (!mind.after || this.plague.sick(mind.after) || !this.there(mind.after) || race.time > mind.until) {
      let least = Infinity;
      const old = mind.after;
      mind.after = null;
      const way = nav.to(pos.x, pos.z, dry);
      for (const o of race.racers) {
        if (this.plague.sick(o) || !this.there(o)) continue;
        // The others who are after the same one count, so that they spread out.
        const others = race.racers.filter((q) => q !== r && this.plague.sick(q) && this.minds[q.id].after === o).length;
        // Somebody may stand where no way leads, such as close to a wall, and is not safe there.
        const far = nav.costAt(way, ...nav.nearest(o.vehicle.pos.x, o.vehicle.pos.z)) * (o === old ? 0.8 : 1) + others * 14 + this.rand() * 8;
        if (far < least) [least, mind.after] = [far, o];
      }
      mind.until = race.time + 2 + this.rand();
    }
    if (!mind.after) {
      const [x, z] = this.havens[(r.id * 5 + Math.floor(race.time / 6)) % this.havens.length];
      return { x, z, way: nav.to(x, z, dry), most: 17 };
    }
    const near = this.corner(r, mind.after);
    if (near) return near;
    // They head for where the other one will be.
    const { pos: q, body } = mind.after.vehicle;
    const vel = body.linvel();
    const t = clamp(this.far(r, q) / 45, 0, 1.6) * (0.5 + 0.5 * mind.wits);
    const [x, z] = nav.nearest(q.x + vel.x * t, q.z + vel.z * t);
    return { x, z, way: nav.to(x, z, dry), most: 60 };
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
      if (far > SEEN || ahead < 0 || side > 6 + ahead || Math.abs(q.y - pos.y) > 6 || far + side >= least) continue;
      if (this.plague.nav.clear(pos.x, pos.z, q.x, q.z, 2.5)) [best, least] = [o, far + side];
    }
    return best;
  }

  protected shy(r: Racer, o: Racer, ahead: number, off: number): number {
    if (this.plague.sick(r) || !this.there(o)) return 0;
    const { speed } = r.vehicle;
    if (ahead < -2 || ahead > 10 + speed * 0.9 || Math.abs(off) > 9) return 0;
    return (off > 0 ? -0.55 : 0.55) * (1 - Math.abs(off) / 12);
  }

  protected bombs(r: Racer): boolean {
    return !this.plague.sick(r) && r.dropped > BOMB + 6 * (1 - this.minds[r.id].wits) && r.vehicle.speed > 8 && this.chased(r);
  }
}
