import type { Race, Racer } from './race';
import { roundOf, type Spot } from './hills';
import { teamOf, Teams, type Health, type Result, type Team } from './teams';
import { v3, type V3 } from './vec';
import { PACE } from './vehicle';

/** The rules. Times are in seconds of the race, so a second on the clock counts for more than one. */
export const HILL = {
  /** Half the width of the ring, in metres, and how far above its ground somebody still counts, so that nobody holds it in flight. */
  radius: 7,
  high: 4,
  /** A team gets one point for each second on the clock, and wins with so many. */
  goal: 90,
  /** How long a match takes, and how much longer the next point wins when it is level then. */
  limit: 5 * 60 * PACE,
  extra: 60 * PACE,
  /** How long the hill stays in one place, and for how long the next one shows before that. */
  stays: 40 * PACE,
  shows: 8 * PACE,
  /** A team has to be alone in the ring for so long before it counts as theirs. Two who push each other in and out would make a noise all the time. */
  sure: 0.4 * PACE,
  /** Nobody can take over a bot once a team is this close to the goal, in points. */
  nearly: 15,
};
/** What somebody has to do for all of their points: so many seconds in the ring, where breaking a vehicle counts for `broke` of them. */
const SHARE = { full: 20, broke: 6 };

export interface Holder extends Health {
  /** For how many seconds on the clock they were in the ring. */
  held: number;
}

/** Everything that a server tells about a match. Where the hill is, everybody knows from the seed and the time. */
export interface Hold {
  score: [number, number];
  won: Result | null;
  overAt: number;
  /** Which teams have somebody in the ring. */
  inside: [boolean, boolean];
  /** Whom the ring belongs to. */
  owner: Team | null;
  lives: Holder[];
}

/** What somebody did for their team, in seconds in the ring. */
export const meritOf = (l: Holder): number => l.held + l.broke * SHARE.broke;

/** The points as people see them. A part of one does not count. */
export const points = (score: number): number => Math.floor(score + 1e-4);

/**
 * The rules of King of the Hill. A team gets points while it is in the ring and the other one is not. The ring moves, and
 * everybody works out by themselves where to. Health and wrecks are in `teams.ts`.
 */
export class Hill extends Teams<Holder> {
  readonly inside: [boolean, boolean] = [false, false];
  /** Whom the ring belongs to: the last team that was alone in it for a moment, since it came here. */
  owner: Team | null = null;
  /** Every place in the order in which the ring goes there. */
  readonly round: readonly V3[];
  /** How long the team that is in the ring now has been alone there. */
  private alone = 0;
  /** Which place in the round this computer has told about. */
  private toldAt: number;
  /** Whom the ring belonged to when this computer last told about it. */
  private told: Team | null = null;

  constructor(race: Race, seed: number) {
    super(race, () => ({ held: 0 }), HILL);
    this.round = roundOf(race.track.map, seed).map(({ x, z }) => v3(x, race.track.heightAt(x, z), z));
    this.toldAt = this.turn;
  }

  /** How often the hill has moved. */
  get turn(): number {
    return Math.max(0, Math.floor(this.time / HILL.stays));
  }

  private at(turn: number): V3 {
    return this.round[turn % this.round.length];
  }

  /** The middle of the ring. */
  get spot(): V3 {
    return this.at(this.turn);
  }

  /** How long the ring still stays here. */
  get stays(): number {
    return (this.turn + 1) * HILL.stays - Math.max(0, this.time);
  }

  /** Where it goes next, once people may know that. */
  get next(): V3 | null {
    return this.stays <= HILL.shows && !this.over ? this.at(this.turn + 1) : null;
  }

  /** Which team is in the ring by itself, or null while both or none are. */
  get holder(): Team | null {
    const [a, b] = this.inside;
    return a === b ? null : a ? 0 : 1;
  }

  get fought(): boolean {
    return this.inside[0] && this.inside[1];
  }

  /** Whether somebody holds the ring, or keeps the others from holding it. */
  holds(r: Racer, at: Spot & { y: number } = this.spot): boolean {
    const { x, y, z } = r.vehicle.pos;
    return Math.hypot(at.x - x, at.z - z) < HILL.radius && y < this.race.track.heightAt(x, z) + HILL.high && r.vehicle.crewed && !this.out(r) && !this.safe(r);
  }

  /** Whoever comes when the match is nearly won can do nothing about it any more. */
  override get open(): boolean {
    return Math.max(...this.score) < HILL.goal - HILL.nearly;
  }

  /** Whoever only stands around gets nothing, also when their team wins. */
  override worth(r: Racer): number {
    return Math.min(1, this.merit(r) / SHARE.full);
  }

  protected merit(r: Racer): number {
    return meritOf(this.lives[r.id]);
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    this.play(dt);
    this.claim(dt);
    this.tell();
  }

  protected rule(dt: number): void {
    const { race, inside, score } = this;
    inside.fill(false);
    for (const r of race.racers) {
      if (!this.holds(r)) continue;
      inside[teamOf(r.id)] = true;
      this.lives[r.id].held += dt / PACE;
    }
    const { holder } = this;
    if (holder !== null) score[holder] += dt / PACE;
    // People see whole points, so only those decide, and nobody loses with the same number on the screen.
    const [a, b] = score.map(points);
    const { goal, limit, extra } = HILL;
    if (Math.max(a, b) >= goal || (race.time > limit && a !== b)) this.finish(a > b ? 0 : 1);
    else if (race.time > limit + extra) this.finish('draw');
  }

  /** Finds out whom the ring belongs to. Once a server says it, only that counts, because somebody who is in the ring for a moment may be missing here. */
  private claim(dt: number): void {
    if (this.heard) return;
    const { holder } = this;
    if (this.turn !== this.toldAt) Object.assign(this, { owner: null, alone: 0 });
    this.alone = holder === null || this.over ? 0 : this.alone + dt;
    if (this.alone > HILL.sure) this.owner = holder;
  }

  get state(): Hold {
    return { score: [...this.score], won: this.won, overAt: this.race.racers[0].finishedAt ?? 0, inside: [...this.inside], owner: this.owner, lives: this.lives };
  }

  /** The server says how things are. */
  hear(m: Hold): void {
    [this.inside[0], this.inside[1]] = m.inside;
    this.owner = m.owner;
    this.take(m);
  }

  protected override forget(): void {
    super.forget();
    this.toldAt = this.turn;
    this.told = this.owner;
  }

  /** Tells this computer what has happened since the last step, whoever decided it. */
  protected override tell(): void {
    super.tell();
    const { turn, owner } = this;
    if (owner !== this.told && owner !== null) this.race.events.push({ type: 'hill', what: 'taken', team: owner, id: -1, at: this.spot });
    this.told = owner;
    if (turn === this.toldAt) return;
    this.toldAt = turn;
    this.race.events.push({ type: 'hill', what: 'moves', team: null, id: -1, at: this.spot });
  }
}
