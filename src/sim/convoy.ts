import { CREWS } from './crew';
import { racing } from './out';
import { Nap, type Awake } from './nap';
import type { Race, Racer } from './race';
import { Rules } from './rules';
import { len, sub } from './vec';
import { isBig, PACE } from './vehicle';

/**
 * What makes people work together. The tanker fills the boost of every teammate within `far` metres by `fill` a second.
 * Whoever was wrecked comes back beside the nearest teammate who is at most `reach` metres ahead, and lies and waits only
 * for this part of the usual time. Somebody who drives on gets further than `reach` in the time that a wreck costs, so nobody crashes
 * to get ahead. With `on` false there is none of it, which only the balance check does.
 */
export const HELP = { on: true, fill: 0.07 / PACE, far: 26, reach: 100, wait: 0.65 };
/** The match goes on for so long after the first team is done, for whoever is nearly there. The others cannot win any more. */
export const LAST_CALL = 12 * PACE;
/** A quick bot that is more than `from` metres ahead of the last one of its team drives slower, by up to `most` when it is `full` metres ahead. */
const STAY = { from: 60, full: 200, most: 0.14 };
/** A team gets past another one only when its last one is so many metres ahead of the other last one, or the places would jump to and fro. */
const PAST = 8;
/** How much more a bot likes to ram the tanker of another team, and a truck. */
const PRIZE = { tanker: 0.2, truck: 0.1 };
/** The points: for the place of the team, as a place in a race. Everybody gets `least` of them, and the rest for being within `far` metres of the last one of the team for `half` of the time. */
const PAY = { places: [1, 4, 8, 14], least: 0.7, far: 70, half: 0.5 };

/**
 * Convoy: four teams of five race down the mountain. A team is done when all of it is at the bottom, and the first team that
 * is done wins. So what counts is always the last one of each team.
 */
export class Convoy extends Rules {
  /** For how long each of them has been near the last one of their team, and for how long this computer has looked. */
  private readonly near: number[];
  private looked = 0;
  /** Whether the person at this page still plays, or null where nobody sits. */
  nap: Nap | null = null;
  /** When the match ended. */
  private endedAt: number | null = null;
  /** How far the last one of each team still had to go when the match ended. From then on nothing changes any more, although everybody drives on. */
  private ends: number[] | null = null;
  private readonly teams: Racer[][];
  /** The teams from the first to the last, as whoever judges the race sees them. */
  private readonly ranks: number[] = CREWS.map((_, side) => side);

  constructor(race: Race) {
    super(race);
    this.near = race.racers.map(() => 0);
    this.teams = CREWS.map((_, side) => race.racers.filter((r) => this.side(r) === side));
  }

  override side(r: Racer): number {
    return this.race.crew!.side[r.id];
  }

  /** The five of one team. */
  team(side: number): readonly Racer[] {
    return this.teams[side];
  }

  override friends(a: Racer, b: Racer): boolean {
    return this.side(a) === this.side(b);
  }

  /** Nobody is hurt by a teammate. */
  override harmless(a: Racer, b: Racer): boolean {
    return HELP.on && a !== b && this.friends(a, b);
  }

  /** When all of a team were at the bottom, or null. */
  done(side: number): number | null {
    return this.teams[side].reduce<number | null>((at, r) => (at === null || r.finishedAt === null ? null : Math.max(at, r.finishedAt)), -Infinity);
  }

  private get first(): number | null {
    const all = this.teams.flatMap((_, side) => this.done(side) ?? []);
    return all.length ? Math.min(...all) : null;
  }

  override get over(): boolean {
    const { first } = this;
    return first !== null && (this.race.time >= first + LAST_CALL || !this.race.racers.some(racing));
  }

  /** Whoever is at the bottom still waits for the others. */
  override through(): boolean {
    return this.over;
  }

  /** The one of a team who has the furthest to go, or who came last once all of them are there. */
  last(side: number): Racer {
    const left = this.teams[side].filter((r) => r.finishedAt === null);
    return left.length ? left.reduce((a, b) => (b.progress < a.progress ? b : a)) : this.teams[side].reduce((a, b) => (b.finishedAt! > a.finishedAt! ? b : a));
  }

  /** How many metres the last one of a team still has to go. */
  left(side: number): number {
    return this.ends?.[side] ?? Math.max(0, this.race.goal - this.last(side).progress);
  }

  /** The teams in their order now. */
  get table(): number[] {
    return [...new Set(this.race.standings.map((r) => this.side(r)))];
  }

  /** The place of a team, from 1 to 4. */
  placeOf(side: number): number {
    return this.table.indexOf(side) + 1;
  }

  /** Teams that are done come first, and then whichever has the least to go for its last one. Within a team whoever is ahead does. */
  override arrange(order: Racer[]): boolean {
    if (this.ends) return true;
    const done = this.teams.map((_, side) => this.done(side) ?? Infinity);
    const far = this.teams.map((_, side) => this.last(side).progress);
    const { ranks, over } = this;
    // At the end every metre counts.
    if (over) ranks.sort((a, b) => (done[a] === done[b] ? far[b] - far[a] : done[a] - done[b]));
    else for (let i = ranks.length - 1; i > 0; i--) {
      const [a, b] = [ranks[i - 1], ranks[i]];
      if (done[b] < done[a] || (done[a] === done[b] && far[b] > far[a] + PAST)) [ranks[i - 1], ranks[i]] = [b, a];
    }
    order.sort((a, b) => {
      const [p, q] = [this.side(a), this.side(b)];
      if (p !== q) return ranks.indexOf(p) - ranks.indexOf(q);
      return a.finishedAt === null && b.finishedAt === null ? b.progress - a.progress : (a.finishedAt ?? Infinity) - (b.finishedAt ?? Infinity);
    });
    if (over) this.close();
    return true;
  }

  private close(): void {
    this.endedAt = this.race.time;
    this.ends = this.teams.map((_, side) => this.left(side));
  }

  /** Nobody of the first team gets anything from the road, or the others would never catch up. */
  override leads(r: Racer): boolean {
    return this.side(r) === this.side(this.race.standings[0]);
  }

  /** Somebody at this page drives `r`. `from` is when they came in, or null for whoever is only just coming. */
  sit(r: Racer, from: number | null = 0, kept?: Awake): void {
    this.nap = new Nap(this.race, r, from, kept);
  }

  override still(r: Racer): boolean {
    return this.nap?.r === r && this.nap.still;
  }

  /** The tanker that fills up somebody at the moment, or null. */
  fills(r: Racer): Racer | null {
    if (!HELP.on || !this.drives(r) || this.race.time < 0) return null;
    const t = this.teams[this.side(r)].find((o) => o.vehicle.kind === 'tanker');
    return t && t !== r && this.drives(t) && len(sub(t.vehicle.pos, r.vehicle.pos)) < HELP.far ? t : null;
  }

  private drives(r: Racer): boolean {
    return racing(r) && r.vehicle.crewed && !r.burn && !r.wait;
  }

  step(dt: number): void {
    const { race } = this;
    if (race.time < 0) return;
    // Elsewhere the order comes from whoever judges the race.
    if (!race.judge && this.over && !this.ends) this.close();
    this.looked += dt;
    for (const r of race.racers) {
      if (!r.remote && this.fills(r)) r.fuel = Math.min(1, r.fuel + HELP.fill * dt);
      // While a bot drives for them, they help nobody.
      if (this.nap?.r === r && this.nap.asleep) continue;
      const last = this.last(this.side(r));
      // Whoever is the last one themselves does what they can.
      if (r.finishedAt === null ? last === r || Math.abs(last.progress - r.progress) < PAY.far : this.near[r.id] > 0) this.near[r.id] += dt;
    }
  }

  override beside(r: Racer): { mate: Racer; wait: number } | null {
    if (!HELP.on) return null;
    const ahead = this.teams[this.side(r)].filter((o) => o !== r && this.drives(o) && o.offTrack < 0 && o.progress > r.progress && o.progress < r.progress + HELP.reach);
    const mate = ahead.reduce<Racer | null>((a, b) => (!a || b.progress < a.progress ? b : a), null);
    return mate && { mate, wait: HELP.wait };
  }

  /** The quick ones do not leave the slow ones behind, because alone at the bottom they are of no use. */
  override pace(r: Racer): number {
    const last = this.last(this.side(r));
    if (last.finishedAt !== null) return 1;
    const lead = r.progress - last.progress - STAY.from;
    return 1 - STAY.most * Math.min(1, Math.max(0, lead / (STAY.full - STAY.from)));
  }

  override prize(o: Racer): number {
    return o.vehicle.kind === 'tanker' ? PRIZE.tanker : isBig(o.vehicle.kind) ? PRIZE.truck : 0;
  }

  /** Everybody on a team gets the points for its place, whoever of them was first. */
  override paid(r: Racer): number {
    return PAY.places[this.placeOf(this.side(r)) - 1];
  }

  /** They are paid only for the part of the match that they have driven themselves. */
  override worth(r: Racer): number {
    const own = this.nap?.r === r ? this.nap.share(r.finishedAt ?? this.endedAt ?? this.race.time) : 1;
    return own * (PAY.least + (1 - PAY.least) * Math.min(1, this.near[r.id] / Math.max(1, this.looked * PAY.half)));
  }
}

/** The rules of this game, where people play it. */
export const convoyOf = (race: Race): Convoy | null => (race.rules instanceof Convoy ? race.rules : null);
