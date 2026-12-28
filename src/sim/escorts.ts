import type { Bots } from './bots';
import type { Heist } from './heist';
import { clamp } from './noise';
import type { Race, Racer } from './race';
import { besides } from './shove';
import { dot, sub, type V3 } from './vec';

/** Without this, those who guard the tanker only drive along the same road. The balance check turns it off to find out what they are good for. */
export const GUARDS = { on: true };
/** The two places behind the tanker: how far to the right of its middle each of them is, in metres. Together they are as wide as it is. */
const PLACES = [-1.25, 1.25];
/** A person this close behind the tanker, in metres, has the place. The bot that was there makes room. */
const TAKEN = { far: 15, wide: 4.5 };
/** A bot that is further away than this gives its place to one who is nearer. */
const LOST = 45;
/** Further behind than this they follow the road, and nearer they steer for their place. */
const NEAR = 20;
/** The others look for attackers so many metres behind the tanker and ahead of it, and for one that is no further from them than `reach`. */
const LOOK = { behind: 45, ahead: 95, reach: 90 };
/** While there is nobody to go for, they drive so many metres ahead of the tanker. */
const LEAD = { least: 14, most: 30 };

/**
 * Drives the bots that guard the tanker of their team. Two drive side by side right behind it, push it, and are in the way of
 * whatever is meant for its back. The others go for the attackers around it. When one is wrecked, or a person takes a place, they sort themselves anew.
 */
export class Escorts {
  /** Who has each of the two places. */
  private places: (Racer | null)[] = [null, null];
  /** Whom each of the others is after. */
  private readonly prey: (Racer | null)[] = [];
  private sortedAt = -1;

  constructor(private readonly race: Race, private readonly heist: Heist, private readonly bots: Bots, private readonly fires: (r: Racer, at: Racer | null) => boolean) {}

  /** The place that somebody has, or -1. */
  placeOf(r: Racer): number {
    return this.places.indexOf(r);
  }

  drive(r: Racer): void {
    const { heist, race, bots } = this;
    const { straight } = heist.road;
    if (r.branchPick.some((pick, i) => pick !== straight[i])) r.branchPick = [...straight];
    if (!GUARDS.on || heist.ended !== null) return bots.drive(r);
    if (race.time !== this.sortedAt) this.sort();
    const place = this.placeOf(r);
    if (place >= 0) this.push(r, PLACES[place]);
    else this.roam(r);
    r.controls.move = this.fires(r, race.moves.target(r));
  }

  private there(r: Racer): boolean {
    return r.vehicle.crewed && !r.wait && !r.burn;
  }

  /** How far somebody is from the place behind the tanker. */
  private away(r: Racer, place: number): number {
    const q = besides(this.heist.tanker, r);
    const back = this.heist.tanker.vehicle.spec.half.z + r.vehicle.spec.half.z;
    return Math.hypot(q.ahead + back, q.across - PLACES[place]);
  }

  /** Hands out the two places, and an attacker to everybody else. */
  private sort(): void {
    const { race, heist } = this;
    const t = heist.tanker;
    this.sortedAt = race.time;
    const crew = race.racers.filter((r) => heist.guards(r) && this.there(r));
    const now: (Racer | null)[] = [null, null];
    for (const r of crew) {
      if (r.bot) continue;
      const { ahead, across } = besides(t, r);
      if (ahead > 0 || ahead < -TAKEN.far || Math.abs(across) > TAKEN.wide) continue;
      const side = across < 0 ? 0 : 1;
      if (!now[side]) now[side] = r;
      else now[1 - side] ??= r;
    }
    const free = crew.filter((r) => r.bot);
    // Whoever has a place already keeps it, or they would swap all the time.
    this.places.forEach((r, i) => {
      if (r && !now[i] && free.includes(r) && this.away(r, i) < LOST) now[i] = r;
    });
    now.forEach((taken, i) => {
      if (taken) return;
      const left = free.filter((r) => !now.includes(r));
      now[i] = left.length ? left.reduce((a, b) => (this.away(b, i) < this.away(a, i) ? b : a)) : null;
    });
    this.places = now;
    const foes = race.racers.filter((o) => heist.attacks(o) && this.there(o) && !o.vehicle.ghost && this.near(o));
    const after = new Set<Racer>();
    for (const r of free) {
      if (now.includes(r)) continue;
      const far = (o: Racer): number => this.flat(o, t) + this.flat(o, r) * 0.7 - (this.prey[r.id] === o ? 15 : 0);
      const best = foes.filter((o) => !after.has(o) && this.flat(o, r) < LOOK.reach).reduce<Racer | null>((a, b) => (a && far(a) <= far(b) ? a : b), null);
      this.prey[r.id] = best;
      if (best) after.add(best);
    }
  }

  private flat(a: Racer, b: Racer): number {
    const [p, q] = [a.vehicle.pos, b.vehicle.pos];
    return Math.hypot(p.x - q.x, p.z - q.z);
  }

  private near(o: Racer): boolean {
    const gap = o.progress - this.heist.tanker.progress;
    return gap > -LOOK.behind && gap < LOOK.ahead;
  }

  /** Drives up to the back of the tanker, and leans on it with all it has. */
  private push(r: Racer, side: number): void {
    const { heist: { tanker: t }, bots } = this;
    const { vehicle: v, controls: c } = r;
    const w = t.vehicle;
    const q = besides(t, r);
    bots.drive(r);
    c.bomb = false;
    const gap = -q.ahead - w.spec.half.z - v.spec.half.z;
    if (gap > NEAR || q.ahead > 0 || !v.grounded) {
      // Whoever has got ahead of it lets it come past.
      if (q.ahead > 0) Object.assign(c, { throttle: v.speed < w.speed - 6 ? 1 : 0, brake: v.speed > w.speed - 4 ? 0.7 : 0, boost: false });
      else if (r.fuel > 0.1 && v.speed > 14 && Math.abs(c.steer) < 0.35 && !c.brake) c.boost = true;
      return;
    }
    // They steer for a point ahead of their place, so that they come up to it straight.
    const on = 4 + v.speed * 0.22;
    const at = (k: 'x' | 'z'): number => w.pos[k] + q.fwd[k] * (on - w.spec.half.z - v.spec.half.z) + q.right[k] * side - v.pos[k];
    this.steer(r, at('x'), at('z'));
    const want = w.speed + clamp(gap * 1.3, -2, 14) + 2;
    Object.assign(c, { throttle: v.speed < want ? 1 : 0.3, brake: v.speed > want + 4 ? 0.5 : 0, handbrake: false, boost: gap > 7 && r.fuel > 0.15 && Math.abs(c.steer) < 0.3 });
    // The road says nothing about being stuck when the tanker is.
    if (gap < 3) Object.assign(r, { farAt: this.race.time, trouble: Math.min(r.trouble, 1) });
  }

  private steer({ vehicle: v, controls }: Racer, x: number, z: number): void {
    const vel: V3 = v.body.linvel();
    const slip = v.speed > 6 ? Math.atan2(vel.x * -v.fwd.z + vel.z * v.fwd.x, v.speed) : 0;
    controls.steer = clamp((Math.atan2(x * -v.fwd.z + z * v.fwd.x, x * v.fwd.x + z * v.fwd.z) + slip * 0.4) * 2.6, -1, 1);
  }

  /** Goes for an attacker, or drives ahead of the tanker until there is one. */
  private roam(r: Racer): void {
    const { bots, heist: { tanker: t }, race } = this;
    const { vehicle: v, controls: c } = r;
    const prey = this.prey[r.id] ?? null;
    if (prey) r.fury = { at: prey.id, left: 9 };
    bots.drive(r);
    r.fury = null;
    if (prey) {
      // Whoever comes at the tanker from behind does not have to be fetched there.
      const back = dot(sub(prey.vehicle.pos, v.pos), v.fwd) < 0;
      if (back && v.speed > t.vehicle.speed - 2 && r.progress > t.progress + 4) Object.assign(c, { throttle: 0, brake: 0.4, boost: false });
      return;
    }
    const lead = r.progress - t.progress;
    if (lead > LEAD.most) Object.assign(c, { throttle: v.speed < t.vehicle.speed - 5 ? 0.7 : 0, brake: v.speed > t.vehicle.speed - 1 ? 0.5 : 0, boost: false });
    else if (lead < LEAD.least && r.fuel > 0.3 && v.speed > 14 && Math.abs(c.steer) < 0.3 && !c.brake) c.boost = true;
    else if (lead >= LEAD.least && v.speed > t.vehicle.speed + 1) Object.assign(c, { throttle: 0, boost: false });
    // It waits for the tanker, and is not stuck.
    if (lead > LEAD.least) Object.assign(r, { farAt: race.time, trouble: Math.min(r.trouble, 1) });
  }
}
