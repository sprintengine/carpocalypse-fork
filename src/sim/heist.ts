import { CREWS } from './crew';
import { ARMOUR } from './damage';
import { Hauling, type Spot } from './haul';
import { CHARGED, MISSILE } from './moves';
import { clamp, rng } from './noise';
import { racing } from './out';
import { INTRO, type Race, type Racer } from './race';
import type { Blow } from './rules';
import { Seated } from './seated';
import { bump, crushes, helps, hold, PUSH, resist, shove, touches } from './shove';
import { FATES, newTank, type Tank } from './tank';
import { dot, len, mul, sub, v3 } from './vec';
import { PACE } from './vehicle';

/** The rules. Times are in seconds of the race, and distances in metres. */
export const HEIST = {
  /** In each of them somebody else on every team drives the tanker. */
  rounds: 3,
  /** After so long the tanker that got furthest has won the round. */
  limit: 180 * PACE,
  /** Before every round everybody stands in their place for so long. First they see their tanker, and then they get back to their own vehicle. */
  ready: 6 * PACE,
  /** How long everybody drives on after a round. They read meanwhile who has won, and who drives next. */
  rest: 6 * PACE,
  /** The top speed of a tanker, compared with a race, so that every Jeep can catch it. */
  pace: 0.55,
  /** What a tanker can take. This is the number that decides how many get home, so tune it first, with `npm run balance -- heist`. */
  health: 410,
  /** The part of its health that it costs to be put back on the road. */
  reset: 0.1,
  /** A tanker is put back when it has not got `metres` away for so many seconds. */
  still: { seconds: 7 * PACE, metres: 8 },
  /** What a rocket takes, and a bomb right below a tanker. */
  rocket: 45,
  bomb: 50,
  /** How many seconds a rocket of a Jeep takes to be ready again. In a race that is much longer, but here it is what they have come for. */
  reload: 6 * PACE,
  /** On the screen of a driver somewhere else a rocket comes later than on the server, and their oil takes a moment to get there. So it only counts when no oil has come from them for so long after it hit. */
  late: 0.25 * PACE,
  /**
   * How long somebody is away after a wreck. They come back `beside` metres behind their own tanker, already as fast as it is. Once that is gone they come
   * back `behind` metres behind the leading one, because rockets fly forward. Some of the bots lie in wait on a side road `ahead` of it instead.
   */
  wait: 3 * PACE,
  beside: 13,
  behind: 35,
  ahead: 150,
  lurk: 0.3,
  /** The tanker of another team looks so many metres nearer to a rocket than it is. So people shoot at it, unless somebody else is much nearer. */
  first: 25,
  /** Whoever is hit by a rocket this close to their tanker has caught it for the tanker, in metres. */
  shield: 18,
  /** A wreck counts for whoever hit them within so many seconds before it. */
  blame: 3 * PACE,
  /** Nobody comes back closer to the zone than this, as long as there is room before it. */
  short: 40,
  /** Everybody begins with so much boost, and whoever comes back has at least `again`. */
  fuel: 0.6,
  again: 0.35,
};
/**
 * What a ram takes, by how fast the two came at each other in m/s: `once`, and `each` for every m/s above `least`. The armour of
 * `damage.ts` counts as well. One crash is often several hits in a row, and only the first within `again` counts. Whoever only leans on the tanker
 * of another team takes `press` a second, so that no heap lasts, and for two tankers it is less because they are side by side so often.
 */
export const RAM = { least: 4, each: 1.9, once: 3.2, again: 0.7 * PACE, press: 9, both: 4 };
/**
 * What people get for the table, which does not decide which team wins before all else is equal: the driver for the whole way, a part of it at each checkpoint, and for reaching
 * the zone. Everybody gets the damage that they do to the tankers of the others, and more for the last hit. Those who guard their own get so much for each second that they
 * push with all they have, and for a rocket that they catch. A foe who is wrecked counts as well.
 */
export const WORTH = { way: 120, home: 100, last: 50, push: 2, catch: 25, wreck: 20 };
/** The points for the place of the team, as a place in a race. */
const PAY = [1, 4, 8, 14];
/**
 * All four tankers start side by side, each in a lane of its own, so that none is ahead: `lane` metres from one to the next. In each round a team is one lane further.
 * Its Jeeps stand behind it in the same lane, `gap` metres behind its middle and `row` metres apart, so none of them is in anybody's way.
 */
const LINE = { lane: 4.6, gap: 7.5, row: 5.5 };
/** A tanker that blows up is thrown so fast into the air. */
const TOSS = { up: 9, roll: 1.6 };
/** The count of resets goes from 0 to this and round again, as in hardcore, and a page tells of no more than so many new ones at once. */
const [COUNT, MOST] = [7, 3];

/** How much the server says before the points: a byte for each small thing, four for each time and for who has driven. Then so many bytes for each team. */
const [HEAD, EACH] = [15, 12];

/** Why a round is over: a tanker got home, all of them blew up, or the time was up. */
export type Why = 'home' | 'gone' | 'late';
const WHYS: (Why | null)[] = [null, 'home', 'gone', 'late'];
/** One time that a tanker lost health, for whoever counts that. `by` is null when it was put back on the road. */
export interface Hit { team: number; n: number; by: Racer | null; what: 'rocket' | 'ram' | 'press' | 'bomb' | 'road'; from: 'front' | 'side' | 'behind' | null }

/** How a team is doing: the rounds that it has won, and how far its tankers got in all, in metres. */
export interface Tally { won: number; metres: number }

/**
 * Tanker Heist: each of four teams has a tanker, and all of them drive to the zone at the end of the road at the same time. The first one that gets
 * there wins the round for its team, so the others drive Jeeps with rockets, protect their own tanker and blow up those of the others. Without any at
 * the zone the one that got furthest has won. After three rounds the team with the most of them wins, and then the one whose tankers got furthest in all.
 *
 * Whoever drives a tanker knows best when it was put back on the road, so their computer counts that in `falls`. All the
 * rest is up to whoever judges the match, who sends it in `said`.
 */
export class Heist extends Seated {
  round = 0;
  /** When this round began, or begins. */
  from = 0;
  /** When it ended, why, and which team has won it. All of them are null while it goes on. */
  ended: number | null = null;
  why: Why | null = null;
  took: number | null = null;
  readonly tanks: readonly Tank[] = CREWS.map((_, team) => newTank(team));
  readonly points: number[];
  readonly tally: readonly Tally[] = CREWS.map(() => ({ won: 0, metres: 0 }));
  readonly road: Hauling;
  /** Told about everything that costs a tanker health. */
  watch: ((hit: Hit) => void) | null = null;
  /** Who has driven a tanker. */
  private readonly drove = new Set<number>();
  private readonly rand: () => number;
  /** In which lane each team starts in the first round. */
  private readonly lanes: number[];
  /** When each of them last hit the tanker of each team. */
  private readonly hitAt: number[][];
  /** Who hit each of them last, and when, and who was a wreck a step ago. */
  private readonly blame: ({ by: Racer; at: number } | null)[];
  private readonly down: boolean[];
  /** Rockets that have hit the tanker of a driver somewhere else, and do not count yet. */
  private readonly due: { tank: Tank; at: number; n: number; by: Racer }[] = [];
  private heard = false;
  private told: ReturnType<Heist['now']>;

  constructor(race: Race, seed: number) {
    super(race);
    // They have dice of their own, so that all the others fall as they do in a race.
    this.rand = rng(seed + 90210);
    this.road = Hauling.of(race.track);
    this.points = race.racers.map(() => 0);
    this.hitAt = this.tanks.map(() => race.racers.map(() => -9));
    this.blame = race.racers.map(() => null);
    this.down = race.racers.map(() => false);
    this.lanes = this.tanks.map((t) => t.team);
    this.shuffle(this.lanes);
    // The first one also waits for the loading screen.
    this.begin(race.time + INTRO + HEIST.ready);
    // Everybody is there from the start.
    race.events = [];
    this.told = this.now();
  }

  private now(): { round: number; ended: boolean; tanks: Pick<Tank, 'fate' | 'passed' | 'jeep'>[] } {
    return { round: this.round, ended: this.ended !== null, tanks: this.tanks.map(({ fate, passed, jeep }) => ({ fate, passed, jeep })) };
  }

  private shuffle(all: unknown[]): void {
    for (let i = all.length - 1; i > 0; i--) {
      const k = Math.floor(this.rand() * (i + 1));
      [all[i], all[k]] = [all[k], all[i]];
    }
  }

  override side(r: Racer): number {
    return this.race.crew!.side[r.id];
  }

  /** The tanker of somebody's own team. */
  own(r: Racer): Tank {
    return this.tanks[this.side(r)];
  }

  /** Who drives this one, and with that also where it is. */
  at(t: Tank): Racer {
    return this.race.racers[t.driver];
  }

  /** The tanker that somebody drives, also as a wreck, or null for whoever is in a Jeep. */
  drives(r: Racer): Tank | null {
    const t = this.own(r);
    return t.driver === r.id && !t.jeep ? t : null;
  }

  isTanker(r: Racer): boolean {
    return this.drives(r) !== null;
  }

  /** Those that can still get home. */
  get left(): Tank[] {
    return this.tanks.filter((t) => t.fate === null);
  }

  /** How long the road of the tankers is, in metres. */
  get long(): number {
    return this.road.haul.zone.s - this.road.haul.start;
  }

  /** How far a tanker is from where it started, or how far it got, in metres. Past a checkpoint that it has missed nothing counts, or a short cut would win the round. */
  far(t: Tank): number {
    const { start, checkpoints, zone } = this.road.haul;
    return t.fate ? t.metres : clamp(this.road.metres(this.at(t)) - start, 0, (checkpoints[t.passed] ?? zone.s) - start);
  }

  /** The tankers from the first to the last. One that has blown up counts as far as it got, because it can still win that way. */
  get ranks(): Tank[] {
    const home = (t: Tank): number => +(t.fate === 'home');
    return [...this.tanks].sort((a, b) => home(b) - home(a) || this.far(b) - this.far(a) || a.team - b.team);
  }

  /** The first one of those that still drive, or of all once there is none. */
  get lead(): Tank {
    const all = this.ranks;
    return all.find((t) => t.fate === null) ?? all[0];
  }

  /** How much of its health a tanker has left, from 0 to 1. */
  whole(t: Tank): number {
    return t.health / HEIST.health;
  }

  /** How long this round still takes at most. */
  get rest(): number {
    return clamp(this.from + HEIST.limit - (this.ended ?? this.race.time), 0, HEIST.limit);
  }

  /** Where a tanker has to go next: a checkpoint, or the zone once it has passed them all. */
  goal(t: Tank): Spot {
    const { checkpoints, zone } = this.road.haul;
    return this.road.on(checkpoints[t.passed] ?? zone.s);
  }

  /** It has gone past a checkpoint without passing it, and has to turn round. */
  missed(t: Tank): boolean {
    const at = this.road.haul.checkpoints[t.passed];
    return at !== undefined && this.ended === null && t.fate === null && this.road.metres(this.at(t)) > at + 30;
  }

  /** Whether this computer knows how the match stands. A page that has just come in only guesses until the first news. */
  get known(): boolean {
    return this.race.judge || this.heard;
  }

  /** The teams in their order now: by rounds, then by how far their tankers got, and then by the points of all of them. */
  get table(): number[] {
    const sums = this.tally.map(() => 0);
    for (const r of this.race.racers) sums[this.side(r)] += Math.round(this.points[r.id]);
    const { tally } = this;
    return this.tanks.map((t) => t.team).sort((a, b) => tally[b].won - tally[a].won || tally[b].metres - tally[a].metres || sums[b] - sums[a] || a - b);
  }

  /** The last round is over, so nothing changes the result any more. */
  get done(): boolean {
    return this.round >= HEIST.rounds && this.ended !== null;
  }

  // What the race asks.

  override friends(a: Racer, b: Racer): boolean {
    return this.side(a) === this.side(b);
  }

  /** Rockets and bombs go through the vehicles of teammates, and their rams break nothing. */
  override harmless(a: Racer, b: Racer): boolean {
    return a !== b && this.friends(a, b);
  }

  override held(r: Racer): boolean {
    return super.held(r) || this.race.time < this.from || this.stops(r);
  }

  /** A tanker that is home stops there, and so do the others once the round is over. */
  override stops(r: Racer): boolean {
    const t = this.drives(r);
    return !!t && (t.fate !== null || this.ended !== null);
  }

  override safe(r: Racer): boolean {
    return this.stops(r);
  }

  override patient(r: Racer): boolean {
    return this.isTanker(r);
  }

  override top(r: Racer): number {
    const t = this.drives(r);
    return t ? HEIST.pace * (1 + (r.vehicle.boosting ? PUSH.lit : PUSH.top) * t.push) : 1;
  }

  override nearer(r: Racer, o: Racer): number {
    return this.isTanker(o) && !this.friends(r, o) ? HEIST.first : 0;
  }

  override again(r: Racer): number | null {
    return this.isTanker(r) ? null : HEIST.reload;
  }

  /** So the driver has something to do about a rocket. */
  override get oilStops(): boolean {
    return true;
  }

  override tough(r: Racer): boolean {
    return this.isTanker(r);
  }

  override get even(): boolean {
    return true;
  }

  override get pickups(): boolean {
    return false;
  }

  override get endless(): boolean {
    return true;
  }

  override get kickoff(): number {
    return this.from;
  }

  /** There is always one more round to come, except in the last one. */
  override get open(): boolean {
    return this.round < HEIST.rounds || (this.ended === null && this.rest > HEIST.limit / 4 && this.far(this.lead) < this.long / 2);
  }

  override get reach(): number {
    return this.race.track.length / 2;
  }

  override lies(_: Racer): number {
    return HEIST.wait;
  }

  override arrange(order: Racer[]): boolean {
    // The team wins, so all of it comes first. Until then nobody sees any places.
    const { table } = this;
    const worth = (r: Racer): number => this.points[r.id] - (this.done ? table.indexOf(this.side(r)) * 1e6 : 0);
    order.sort((a, b) => worth(b) - worth(a) || a.id - b.id);
    return true;
  }

  /** Everybody on a team gets the points for its place, whoever of them did the most. */
  override paid(r: Racer): number {
    return PAY[this.table.indexOf(this.side(r))];
  }

  /** A tanker goes on where it was, as in a race, and pays for it. Everybody else comes back right behind the tanker of their team, or near the leading one once that is gone. */
  override returns(r: Racer): boolean {
    if (this.race.time < this.from) return true;
    const own = this.own(r);
    if (this.drives(r)) {
      if (this.stops(r)) return true;
      r.falls = (r.falls + 1) & COUNT;
      return false;
    }
    const wait = Math.max(0, HEIST.wait - (r.ragdoll?.age ?? HEIST.wait));
    const lead = this.at(own.fate === null ? own : this.lead);
    // It drives on while they wait.
    const near = this.road.metres(lead) + Math.max(0, lead.vehicle.speed) * wait;
    const lurks = r.bot && this.rand() < HEIST.lurk;
    if (lurks) {
      const first = this.at(this.lead);
      const at = this.road.metres(first) + Math.max(0, first.vehicle.speed) * wait;
      this.place(r, this.landing(r, Math.min(at + HEIST.ahead + (this.rand() - 0.3) * 30, this.road.haul.zone.s - HEIST.short), at));
    } else if (own.fate === null) {
      // Whoever has waited already drives on at once, or the tanker would be gone before they are up to speed.
      this.place(r, this.road.after(near - HEIST.beside, this.free(r)), wait ? 0 : Math.max(0, lead.vehicle.speed));
    } else this.place(r, this.road.after(near - HEIST.behind, this.free(r)));
    r.wait = wait;
    r.fuel = Math.max(r.fuel, HEIST.again);
    r.armed = true;
    return true;
  }

  /** Whoever has lost their tanker goes on in a Jeep. The judge decides when, because the page of the driver may have the wheel of the wreck. */
  private climb(t: Tank): void {
    t.jeep = true;
    this.seat(this.at(t));
    this.returns(this.at(t));
  }

  private landing(r: Racer, at: number, lead: number): Spot {
    return this.road.landing(at, lead, this.rand, this.free(r, 40));
  }

  /** Whether nobody else is where somebody comes back. `room` is how far away the tankers have to be, in metres. */
  private free(r: Racer, room = 7): (q: Spot) => boolean {
    return (q) => {
      const { x, z } = this.point(q);
      return this.race.racers.every((o) => o === r || Math.hypot(o.vehicle.pos.x - x, o.vehicle.pos.z - z) > (this.isTanker(o) ? room : 6));
    };
  }

  private point({ p, lane }: Spot): { x: number; z: number } {
    return { x: p.x - p.tz * lane, z: p.z + p.tx * lane };
  }

  /** Puts somebody down on a road, from where they go on with this speed. */
  private place(r: Racer, q: Spot, speed = 0): void {
    const { race, road } = this;
    const { x, z } = this.point(q);
    const [at, yaw] = [v3(x, race.track.roadY(q.p, x, z) + 1.1, z), Math.atan2(q.p.tx, q.p.tz)];
    race.put(r, at, yaw);
    if (speed) r.vehicle.place(at, yaw, speed);
    // Behind the end of a lap everybody goes on counting, so it is the leading tanker that says how far along they are.
    const near = this.race.time < this.from ? road.haul.start : road.metres(this.at(this.lead));
    const progress = near + race.track.apart(race.track.placeOf(near - race.track.startS), q.p.s) - race.track.startS;
    Object.assign(r, { s: q.p.s, route: q.route, progress, far: -Infinity, farAt: race.time, trouble: 0, wait: 0, offTrack: 0 });
    race.haunt(r);
  }

  // The rounds.

  /** Finds who drives for each team in the next round. People come before bots, and nobody has to twice while somebody else on their team has not. */
  private pick(): void {
    for (const t of this.tanks) {
      const fresh = this.race.racers.filter((r) => this.side(r) === t.team && !this.drove.has(r.id));
      const people = fresh.filter((r) => !r.bot);
      const from = people.length ? people : fresh;
      // Whoever has been named keeps it, unless they have left, or somebody has come for whom a bot has to stand back.
      if (!from.some((r) => r.id === t.next)) t.next = from[Math.floor(this.rand() * from.length)].id;
    }
  }

  private begin(from: number): void {
    const { racers } = this.race;
    this.pick();
    Object.assign(this, { round: this.round + 1, from, ended: null, why: null, took: null });
    for (const t of this.tanks) {
      Object.assign(t, { driver: t.next, next: -1, health: HEIST.health, fate: null, metres: 0, jeep: false, passed: 0, last: -1 });
      this.drove.add(t.driver);
    }
    this.equip();
    const { start } = this.road.haul;
    for (const t of this.tanks) {
      const lane = (((this.lanes[t.team] + this.round) % this.tanks.length) - (this.tanks.length - 1) / 2) * LINE.lane;
      const put = (r: Racer, back: number): void => this.place(r, { ...this.road.on(start - back), lane });
      put(this.at(t), 0);
      // The people on its team are right behind it, where they can push at once.
      racers.filter((r) => this.own(r) === t && !this.isTanker(r)).sort((a, b) => +a.bot - +b.bot).forEach((r, i) => put(r, LINE.gap + i * LINE.row));
    }
  }

  /** Everybody gets the vehicle that they need in this round, whole and with everything in it. */
  private equip(): void {
    const { race } = this;
    for (const r of race.racers) this.seat(r);
    for (const t of this.tanks) Object.assign(t, { counted: this.at(t).falls, push: 0, pushers: [], pressers: [], speed: 0, spot: { at: v3(), since: this.from } });
    for (const all of this.hitAt) all.fill(-9);
    this.blame.fill(null);
    this.down.fill(false);
    this.due.length = 0;
    // Nothing of the last round lies around any more. There are no bombs yet while the match is being made.
    race.bombs?.list.splice(0);
  }

  private seat(r: Racer): void {
    const hauls = this.isTanker(r);
    this.race.recast(r, hauls ? 'tanker' : 'jeep');
    r.vehicle.join(this.side(r), hauls);
    Object.assign(r, { fuel: HEIST.fuel, gold: 0, charge: CHARGED, armed: !hauls, fury: null });
  }

  /** The round is over. */
  private end(why: Why): void {
    for (const t of this.tanks) t.metres = Math.round(this.far(t));
    const { team } = this.ranks[0];
    Object.assign(this, { why, took: team, ended: this.race.time });
    this.tally[team].won++;
    for (const t of this.tanks) this.tally[t.team].metres += t.metres;
    if (this.round < HEIST.rounds) this.pick();
  }

  private home(t: Tank): void {
    Object.assign(t, { fate: 'home', metres: Math.round(this.long) });
    this.points[t.driver] += WORTH.home;
    this.end('home');
  }

  private blow(t: Tank): void {
    const r = this.at(t);
    Object.assign(t, { metres: Math.round(this.far(t)), fate: 'blown', health: 0, gone: this.race.time });
    if (t.last >= 0) this.points[t.last] += WORTH.last;
    this.race.throwRider(r);
    const { body, fwd } = r.vehicle;
    const now = body.linvel();
    body.setLinvel(v3(now.x * 0.5, Math.max(0, now.y) + TOSS.up, now.z * 0.5), true);
    body.setAngvel(mul(fwd, TOSS.roll), true);
    if (!this.left.length) this.end('gone');
  }

  /** What a bot has done so far does not belong to whoever takes over from it, and they can still drive the tanker. */
  anew(id: number): void {
    this.points[id] = 0;
    if (!this.tanks.some((t) => t.driver === id)) this.drove.delete(id);
  }

  step(): void {
    const { race } = this;
    const { time } = race;
    this.together();
    if (!this.over) {
      for (const t of this.tanks) {
        this.crowd(t);
        if (!this.at(t).remote) this.hurry(t);
      }
      if (race.judge) this.decide();
    }
    // Whoever may not leave yet stands still, also on a slope.
    if (time < this.from) {
      for (const r of race.racers) if (!r.remote) r.wait = this.from - time;
      this.nap?.waits();
    }
    this.tell();
  }

  /** On a lap, whoever drives on alone may be half a lap away. From there on they count as being behind the leading tanker, and not ahead of it. */
  private together(): void {
    const { racers, track } = this.race;
    if (!track.round) return;
    const lead = this.at(this.lead).progress;
    for (const r of racers) {
      const laps = Math.round((r.progress - lead) / track.length);
      if (laps) r.progress -= laps * track.length;
    }
  }

  /** Lets its own team push a tanker and keeps them out of it, and lets nobody else make it faster. */
  private crowd(t: Tank): void {
    const { race } = this;
    const dt = race.world.timestep;
    const on = race.time > this.from && this.ended === null && t.fate === null;
    const r = this.at(t);
    const crew = race.racers.filter((o) => o !== r && this.own(o) === t);
    const by = on ? crew.map((o) => ({ r: o, much: helps(r, o) })).filter((q) => q.much > 0) : [];
    for (const q of by) if (!t.pushers.includes(q.r)) race.events.push({ type: 'push', id: q.r.id, at: q.r.vehicle.pos });
    t.pushers = by.map((q) => q.r);
    const much = Math.min(1, by.reduce((n, q) => n + q.much, 0));
    t.push += (much - t.push) * Math.min(1, PUSH.quick * dt);
    if (t.push < 0.01) t.push = 0;
    t.pressers = on ? race.racers.filter((o) => !this.friends(o, r) && !this.stops(o) && touches(r, o)) : [];
    if (!r.remote) {
      const top = r.vehicle.spec.vmax * this.top(r);
      shove(r, t.push, top, dt);
      if (on) resist(r, race.racers.filter((o) => !this.friends(o, r)), t.speed, top, dt);
      t.speed = r.vehicle.speed;
    }
    if (t.fate === null) for (const o of crew) if (!o.remote) {
      bump(r, o);
      if (on) hold(r, o, dt);
    }
    // Whoever drives them decides what breaks, as in every crash.
    if (on) for (const o of race.racers) {
      if (this.friends(o, r) || this.isTanker(o) || !crushes(r, o)) continue;
      this.blame[o.id] = { by: r, at: race.time };
      if (!o.remote) race.throwRider(o);
    }
    if (race.judge) for (const q of by) this.points[q.r.id] += (WORTH.push * q.much * dt) / PACE;
  }

  /** Puts a tanker back that gets nowhere. */
  private hurry(t: Tank): void {
    const { race } = this;
    const r = this.at(t);
    const { pos } = r.vehicle;
    // Whoever is not there does not pay for standing still. A bot soon takes over from them.
    const nobody = !r.bot && this.nap?.r === r && !this.nap.touched(this.from);
    if (nobody || t.fate !== null || this.ended !== null || race.time < this.from || r.wait || r.ragdoll || len(sub(pos, t.spot.at)) > HEIST.still.metres) t.spot = { at: { ...pos }, since: race.time };
    else if (race.time > t.spot.since + HEIST.still.seconds) race.reset(r);
  }

  private decide(): void {
    const { race, road } = this;
    const { time } = race;
    if (this.ended !== null) {
      if (time < this.ended + HEIST.rest) return void (this.round < HEIST.rounds && this.pick());
      if (this.round < HEIST.rounds) this.begin(time + HEIST.ready);
      else for (const r of race.racers) if (racing(r)) r.finishedAt = time;
      return;
    }
    if (time < this.from) return;
    for (const t of this.tanks) if (t.fate === 'blown' && !t.jeep && time > t.gone + HEIST.wait) this.climb(t);
    this.settle();
    for (const t of this.left) {
      const r = this.at(t);
      const falls = (r.falls - t.counted) & COUNT;
      t.counted = r.falls;
      if (falls && falls <= MOST) this.take(t, HEIST.health * HEIST.reset * falls, { by: null, what: 'road', from: null });
      this.rams(t);
    }
    this.wrecks();
    if (this.ended !== null) return;
    const { checkpoints, zone } = road.haul;
    for (const t of this.ranks) {
      if (t.fate !== null || !road.passes(checkpoints[t.passed] ?? zone.s, this.at(t).vehicle.pos)) continue;
      if (t.passed === checkpoints.length) return this.home(t);
      t.passed++;
      this.points[t.driver] += WORTH.way / checkpoints.length;
    }
    if (time > this.from + HEIST.limit) this.end('late');
  }

  /** Counts the rockets for which no oil has come in time. */
  private settle(): void {
    const { time } = this.race;
    while (this.due.length && time > this.due[0].at + HEIST.late) {
      const { tank, at, n, by } = this.due.shift()!;
      if (this.at(tank).used > time - at) this.take(tank, n, { by, what: 'rocket', from: null });
    }
  }

  /** What everybody who touches a tanker does to it: a ram takes something at once, and pressing against it all the time. */
  private rams(t: Tank): void {
    const { race } = this;
    const r = this.at(t);
    const v = r.vehicle;
    for (const o of t.pressers) this.take(t, ((this.isTanker(o) ? RAM.both : RAM.press) * race.world.timestep) / PACE, { by: o, what: 'press', from: null });
    for (const o of race.racers) {
      const w = o.vehicle;
      if (this.friends(o, r) || !w.crewed || w.ghost || this.stops(o) || t.fate !== null || race.time - this.hitAt[t.team][o.id] < RAM.again) continue;
      // Whoever comes down from a jump has not hit anybody.
      if (![v, w].some((q) => q.impact >= 1.5 && !q.cleanLanding)) continue;
      const way = sub(w.pos, v.pos);
      const far = len(way);
      if (far > v.spec.half.z + w.spec.half.z + 0.8) continue;
      const hit = dot(sub(v.expected, w.expected), mul(way, 1 / (far || 1)));
      if (hit < RAM.least) continue;
      this.hitAt[t.team][o.id] = race.time;
      const part = race.damage.armour(r, o) ?? ARMOUR.rest;
      const behind = dot(way, v.fwd) / v.spec.half.z < -0.75 && Math.abs(way.z * v.fwd.x - way.x * v.fwd.z) / v.spec.half.x < 1.6;
      this.take(t, ((hit - RAM.least) * RAM.each + RAM.once) * part, { by: o, what: 'ram', from: part === ARMOUR.nose ? 'front' : behind ? 'behind' : 'side' });
    }
  }

  /** Finds out who has wrecked whom. */
  private wrecks(): void {
    const { race, blame, down } = this;
    for (const r of race.racers) {
      const v = r.vehicle;
      if (v.crewed && v.impact > 2.5 && !v.cleanLanding) {
        const by = race.damage.rammer(r)?.by;
        if (by && race.foes(by, r)) blame[r.id] = { by, at: race.time };
      }
      const [was, hit] = [down[r.id], blame[r.id]];
      down[r.id] = !v.crewed;
      if (v.crewed || was || this.isTanker(r) || !hit || race.time - hit.at > HEIST.blame) continue;
      this.points[hit.by.id] += WORTH.wreck;
      blame[r.id] = null;
    }
  }

  override bombed(r: Racer, near: number, owner: Racer, what: Blow): void {
    const { race } = this;
    if (!near || !race.foes(owner, r) || this.ended !== null || race.time < this.from) return;
    const own = this.own(r);
    // Its blast only shoves. What counts is whom it hits, so whoever is in its way has saved the tanker.
    const hit = what === 'missile' && near === MISSILE.hurts;
    if (!this.isTanker(r) && own.fate === null && hit && len(sub(r.vehicle.pos, this.at(own).vehicle.pos)) < HEIST.shield) {
      race.events.push({ type: 'tanker', what: 'saved', id: r.id, at: r.vehicle.pos });
      if (race.judge) this.points[r.id] += WORTH.catch;
    }
    if (!race.judge) return;
    this.blame[r.id] = { by: owner, at: race.time };
    if (!this.isTanker(r)) return;
    if (what === 'missile' && !hit) return;
    if (hit && r.remote) this.due.push({ tank: own, at: race.time, n: HEIST.rocket, by: owner });
    else if (hit) this.take(own, HEIST.rocket, { by: owner, what: 'rocket', from: null });
    else this.take(own, HEIST.bomb * near, { by: owner, what: 'bomb', from: null });
  }

  /** A tanker loses health. Nobody gets points for more than it has left. */
  private take(t: Tank, n: number, hit: Omit<Hit, 'n' | 'team'>): void {
    if (t.fate !== null || this.ended !== null) return;
    n = Math.min(n, t.health);
    t.health -= n;
    if (hit.by) {
      this.points[hit.by.id] += n;
      t.last = hit.by.id;
    }
    this.watch?.({ team: t.team, n, ...hit });
    if (t.health <= 0) this.blow(t);
  }

  // The network.

  override get said(): number[] {
    const v = new DataView(new ArrayBuffer(HEAD + this.tanks.length * EACH + this.points.length * 2));
    [this.round, WHYS.indexOf(this.why), (this.took ?? -1) & 255].forEach((n, i) => v.setUint8(i, n));
    v.setFloat32(3, this.from);
    v.setFloat32(7, this.ended ?? -1);
    v.setUint32(11, [...this.drove].reduce((n, id) => n | (1 << id), 0));
    this.tanks.forEach((t, i) => {
      const at = HEAD + i * EACH;
      [t.driver, t.next & 255, FATES.indexOf(t.fate) * 2 + +t.jeep, t.passed, t.last & 255, this.tally[i].won].forEach((n, k) => v.setUint8(at + k, n));
      // Rounded up, so that it is only at zero when it has blown up.
      [Math.ceil(t.health), t.metres, this.tally[i].metres].forEach((n, k) => v.setUint16(at + 6 + k * 2, n));
    });
    this.points.forEach((n, i) => v.setUint16(HEAD + this.tanks.length * EACH + i * 2, Math.round(n)));
    return [...new Uint8Array(v.buffer)];
  }

  override heed(said: number[]): void {
    const v = new DataView(new Uint8Array(said).buffer);
    if (said.length !== HEAD + this.tanks.length * EACH + this.points.length * 2) return;
    const place = (i: number): number => HEAD + i * EACH;
    if (this.tanks.some((_, i) => !this.race.racers[v.getUint8(place(i))])) return;
    const round = v.getUint8(0);
    const fresh = round !== this.round || this.tanks.some((t, i) => t.driver !== v.getUint8(place(i)));
    const [took, ended] = [v.getInt8(2), v.getFloat32(7)];
    Object.assign(this, { round, why: WHYS[v.getUint8(1)] ?? null, took: took < 0 ? null : took, from: v.getFloat32(3), ended: ended < 0 ? null : ended });
    const climbed: Tank[] = [];
    this.tanks.forEach((t, i) => {
      const at = place(i);
      const how = v.getUint8(at + 2);
      if (how & 1 && !t.jeep) climbed.push(t);
      Object.assign(t, { driver: v.getUint8(at), next: v.getInt8(at + 1), fate: FATES[how >> 1] ?? null, jeep: !!(how & 1), passed: v.getUint8(at + 3), last: v.getInt8(at + 4), health: v.getUint16(at + 6), metres: v.getUint16(at + 8) });
      Object.assign(this.tally[i], { won: v.getUint8(at + 5), metres: v.getUint16(at + 10) });
    });
    this.points.forEach((_, i) => (this.points[i] = v.getUint16(place(this.tanks.length) + i * 2)));
    this.drove.clear();
    for (const r of this.race.racers) if (v.getUint32(11) & (1 << r.id)) this.drove.add(r.id);
    // The others need their new vehicles before the news says where they are.
    if (fresh) this.equip();
    else for (const t of climbed) this.seat(this.at(t));
    // What happened before this page was there is not news.
    if (!this.heard) this.told = { ...this.now(), round: this.race.time < this.from + 1 ? 0 : round };
    this.heard = true;
  }

  /** The server knows who has been put back until now. */
  override taken(r: Racer): void {
    if (this.isTanker(r)) this.own(r).counted = r.falls;
  }

  /** Tells this computer what has happened since the last step, whoever decided it. */
  private tell(): void {
    const { race, told: was } = this;
    // A page that has just come in may be in another round by now, and only the server knows.
    if (!this.known) return;
    const now = this.now();
    const lead = this.lead.driver;
    this.told = now;
    if (now.round !== was.round) {
      for (const r of race.racers) race.events.push({ type: 'back', id: r.id, at: r.vehicle.pos });
      race.events.push({ type: 'round', what: 'begins', id: lead, at: race.racers[lead].vehicle.pos });
      return;
    }
    this.tanks.forEach((t, i) => {
      const old = was.tanks[i];
      const [id, at] = [t.driver, this.at(t).vehicle.pos];
      if (t.passed > old.passed) race.events.push({ type: 'tanker', what: 'passed', id, at });
      if (t.fate && !old.fate) race.events.push({ type: 'tanker', what: t.fate, id, at });
      // Until they have their Jeep the server has the wheel, or the page of the driver would go on driving what has blown up.
      if (t.fate === 'blown' && !old.fate) race.events.push({ type: 'broke', id, at });
      if (t.jeep && !old.jeep) race.events.push({ type: 'back', id, at });
    });
    if (now.ended && !was.ended) race.events.push({ type: 'round', what: 'ends', id: this.tanks[this.took!].driver, at: this.at(this.tanks[this.took!]).vehicle.pos });
  }
}

/** The rules of this game, where people play it. */
export const heistOf = (race: Race): Heist | null => (race.rules instanceof Heist ? race.rules : null);
