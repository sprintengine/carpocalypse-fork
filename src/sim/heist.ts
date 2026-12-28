import { CREW_PAINT, CREWS } from './crew';
import { CHARGED, MISSILE } from './moves';
import { ARMOUR } from './damage';
import { Hauling, type Spot } from './haul';
import { clamp, rng } from './noise';
import { racing } from './out';
import type { Race, Racer } from './race';
import type { Blow } from './rules';
import { Seated } from './seated';
import { bump, helps, hold, PUSH, shove } from './shove';
import { teamOf, type Result, type Team } from './teams';
import { dot, len, mul, sub, v3 } from './vec';
import { PACE } from './vehicle';

/**
 * The two teams, which are the same as `teamOf` says. The colours are two of a convoy, because people who see few colours can tell those
 * apart, and because the whole bodywork has them. `paint` is a number in the list of liveries.
 */
export const SIDES = [{ name: 'Blue', colour: CREWS[2].colour, paint: CREW_PAINT + 2 }, { name: 'Red', colour: CREWS[1].colour, paint: CREW_PAINT + 1 }] as const;

/** The rules. Times are in seconds of the race, and distances in metres. */
export const HEIST = {
  /** The teams take turns with the tanker, so each has it twice. */
  rounds: 4,
  /** After so long the attackers have won the round. */
  limit: 180 * PACE,
  /** Before every round everybody stands in their place for so long. First they see the tanker, and then they get back to their own vehicle. */
  ready: 6 * PACE,
  /** How long everybody drives on after a round. They read meanwhile who has won, and who drives next. */
  rest: 6 * PACE,
  /** The top speed of the tanker, compared with a race, so that every Jeep can catch it. */
  pace: 0.8,
  /** What the tanker can take. This is the number that decides who wins, so tune it first, with `npm run balance -- heist`. */
  health: 240,
  /** The part of its health that it costs to be put back on the road. */
  reset: 0.1,
  /** The tanker is put back when it has not got `metres` away for so many seconds. */
  still: { seconds: 7 * PACE, metres: 8 },
  /** What a rocket takes, and a bomb right below the tanker. */
  rocket: 45,
  bomb: 50,
  /** How many seconds a rocket of a Jeep takes to be ready again. In a race that is much longer, but here it is what they have come for. */
  reload: 6 * PACE,
  /** On the screen of a driver somewhere else a rocket comes later than on the server, and their oil takes a moment to get there. So it only counts when no oil has come from them for so long after it hit. */
  late: 0.25 * PACE,
  /** How long somebody is away after a wreck. An attacker comes back so far behind the tanker, because rockets fly forward, and some of the bots lie in wait so far ahead of it. */
  wait: 3 * PACE,
  behind: 35,
  ahead: 150,
  lurk: 0.6,
  /** Whoever guards the tanker comes back so far behind it, already as fast as it is. */
  beside: 13,
  /** The tanker looks so many metres nearer to a rocket than it is. So an attacker shoots at it, unless one of those who guard it is much nearer. */
  first: 25,
  /** Whoever is hit by a rocket this close to their tanker has caught it for the tanker, in metres. */
  shield: 18,
  /** A wreck counts for whoever hit them within so many seconds before it. */
  blame: 3 * PACE,
  /** Nobody comes back closer to the zone than this, as long as there is room before it. */
  short: 40,
  /** Everybody begins with so much boost, and an attacker who comes back has at least `again`. */
  fuel: 0.6,
  again: 0.35,
};
/**
 * What a ram takes, by how fast the two came at each other in m/s: `once`, and `each` for every m/s above `least`. Leaning on
 * the tanker is slower than that, so it does nothing. The armour of `damage.ts` counts as well. One crash is often several hits
 * in a row, and only the first within `again` counts.
 */
export const RAM = { least: 4, each: 1.9, once: 3.2, again: 0.7 * PACE };
/**
 * What people get for the table, which does not decide who wins: the driver for the whole way, a part of it at each checkpoint, and for reaching
 * the zone. An attacker gets the damage that they do, and more for the last hit. Those who guard the tanker get so much for each second that they
 * push with all they have, and for a rocket that they catch. A foe who is wrecked counts for everybody.
 */
export const WORTH = { way: 120, home: 100, last: 50, push: 2, catch: 25, wreck: 20 };
/** Where those who guard the tanker start: two right behind it, two beside it, and the others in rows behind. Each is so many metres ahead of its middle, and to the right of it. */
const GUARD: readonly (readonly [ahead: number, across: number])[] = [[-7.5, -1.5], [-7.5, 1.5], [3, -5], [3, 5], [-13, 0], [-13, -4], [-13, 4], [-19, -2], [-19, 2]];
/**
 * Where the attackers start. All people are behind the tanker, where they see it from the first moment on, and there are at least
 * `behind` attackers there: `across` of them side by side, the first ones `gap` metres behind it and the others in rows after them.
 * The other bots are along the side roads from `from` metres ahead of it on, `every` metres apart.
 */
const LINE = { behind: 3, across: 3, gap: 38, row: 8, wide: 5, from: 95, every: 45 };
/** The tanker that blows up is thrown so fast into the air. */
const TOSS = { up: 9, roll: 1.6 };
/** The count of resets goes from 0 to this and round again, as in hardcore, and a page tells of no more than so many new ones at once. */
const [COUNT, MOST] = [7, 3];

/** How much the server says before the points: a byte for each small thing, four for each time and for who has driven, and two for the health. Then the three numbers of each team. */
const HEAD = 30;

/** How a round ended: the tanker got home, it blew up, or the time was up. */
export type How = 'home' | 'blown' | 'late';
const HOWS: (How | null)[] = [null, 'home', 'blown', 'late'];
/** One time that the tanker lost health, for whoever counts that. `by` is null when it was put back on the road. */
export interface Hit { n: number; by: Racer | null; what: 'rocket' | 'ram' | 'bomb' | 'road'; from: 'front' | 'side' | 'behind' | null }

/** How a team is doing: the rounds that it has won, how far its tankers got in all, in metres, and how much health they had left then. */
export interface Tally { won: number; metres: number; health: number }

/**
 * Tanker Heist: one team brings a tanker to the zone at the end of the road, and the other one tries to blow it up before that.
 * All the others drive Jeeps with rockets. After each of the four rounds the teams swap. Whoever has won more rounds
 * wins, which is the same as having brought more tankers home. If that is equal, the team whose tankers got further does.
 *
 * Whoever drives the tanker knows best when it was put back on the road, so their computer counts that in `falls`. All the
 * rest is up to whoever judges the match, who sends it in `said`.
 */
export class Heist extends Seated {
  round = 0;
  /** Who drives the tanker in this round. */
  driver = 0;
  /** When this round began, or begins. */
  from = 0;
  /** When it ended, and how. Both are null while it goes on. */
  ended: number | null = null;
  how: How | null = null;
  health = HEIST.health;
  /** How many of the checkpoints it has passed. */
  passed = 0;
  /** Who hit it last, or -1. */
  last = -1;
  readonly points: number[];
  readonly tally: readonly [Tally, Tally] = [{ won: 0, metres: 0, health: 0 }, { won: 0, metres: 0, health: 0 }];
  /** How much the tanker is pushed by its own team, from 0 to 1, and who does. Every computer sees that for itself. */
  push = 0;
  pushers: readonly Racer[] = [];
  readonly road: Hauling;
  /** Told about everything that costs the tanker health. */
  watch: ((hit: Hit) => void) | null = null;
  /** Who drives the tanker in the next round, once this one is over, or -1. */
  next = -1;
  /** Who has driven the tanker. */
  private readonly drove = new Set<number>();
  private readonly rand: () => number;
  private readonly hitAt: number[];
  /** Who hit each of them last, and when, and who was a wreck a step ago. */
  private readonly blame: ({ by: Racer; at: number } | null)[];
  private readonly down: boolean[];
  /** Rockets that have hit the tanker of a driver somewhere else, and do not count yet. */
  private readonly due: { at: number; n: number; by: Racer }[] = [];
  /** How often the tanker had been put back when somebody last looked. */
  private counted = 0;
  /** Where the tanker last was that is far enough from here, and since when. */
  private spot = { at: v3(), since: 0 };
  private heard = false;
  private told: { round: number; ended: boolean; passed: number };

  constructor(race: Race, seed: number) {
    super(race);
    // They have dice of their own, so that all the others fall as they do in a race.
    this.rand = rng(seed + 90210);
    this.road = Hauling.of(race.track);
    this.points = race.racers.map(() => 0);
    this.hitAt = race.racers.map(() => -9);
    this.blame = race.racers.map(() => null);
    this.down = race.racers.map(() => false);
    this.begin(race.time + HEIST.ready);
    // Everybody is there from the start.
    race.events = [];
    this.told = this.now();
  }

  private now(): Heist['told'] {
    return { round: this.round, ended: this.ended !== null, passed: this.passed };
  }

  get tanker(): Racer {
    return this.race.racers[this.driver];
  }

  isTanker(r: Racer): boolean {
    return r.id === this.driver;
  }

  /** The team that has the tanker in this round. */
  get hauls(): Team {
    return teamOf(this.driver);
  }

  /** They are on the team of the tanker, and do not drive it. */
  guards(r: Racer): boolean {
    return !this.isTanker(r) && teamOf(r.id) === this.hauls;
  }

  attacks(r: Racer): boolean {
    return teamOf(r.id) !== this.hauls;
  }

  /** Which team has won the round that is over. */
  get took(): Team | null {
    return this.how === null ? null : this.how === 'home' ? this.hauls : ((1 - this.hauls) as Team);
  }

  /** Which team is ahead: by rounds, then by how far its tankers got, and then by how whole they were. */
  get ahead(): Result {
    const [a, b] = this.tally;
    const more = a.won - b.won || a.metres - b.metres || a.health - b.health;
    return more > 0 ? 0 : more < 0 ? 1 : 'draw';
  }

  /** Who has won the match, or null until its last round is over. */
  get won(): Result | null {
    return this.round >= HEIST.rounds && this.ended !== null ? this.ahead : null;
  }

  /** How much of the health is left, from 0 to 1. */
  get whole(): number {
    return this.health / HEIST.health;
  }

  /** How long this round still takes at most. */
  get left(): number {
    return clamp(this.from + HEIST.limit - (this.ended ?? this.race.time), 0, HEIST.limit);
  }

  /** What part of the way the tanker has done, from 0 to 1. */
  get way(): number {
    const { start, zone } = this.road.haul;
    return this.how === 'home' ? 1 : clamp((this.road.metres(this.tanker) - start) / (zone.s - start), 0, 1);
  }

  /** Where the tanker has to go next: a checkpoint, or the zone once it has passed them all. */
  get goal(): Spot {
    const { checkpoints, zone } = this.road.haul;
    return this.road.on(checkpoints[this.passed] ?? zone.s);
  }

  /** It has gone past a checkpoint without passing it, and has to turn round. */
  get missed(): boolean {
    const at = this.road.haul.checkpoints[this.passed];
    return at !== undefined && this.ended === null && this.road.metres(this.tanker) > at + 30;
  }

  /** Whether this computer knows how the match stands. A page that has just come in only guesses until the first news. */
  get known(): boolean {
    return this.race.judge || this.heard;
  }

  // What the race asks.

  override friends(a: Racer, b: Racer): boolean {
    return teamOf(a.id) === teamOf(b.id);
  }

  /** Rockets and bombs go through the vehicles of teammates, and their rams break nothing. */
  override harmless(a: Racer, b: Racer): boolean {
    return a !== b && this.friends(a, b);
  }

  override held(r: Racer): boolean {
    return super.held(r) || this.race.time < this.from || this.stops(r);
  }

  override stops(r: Racer): boolean {
    return this.isTanker(r) && this.ended !== null;
  }

  override safe(r: Racer): boolean {
    return this.stops(r);
  }

  override heavy(r: Racer): boolean {
    return this.isTanker(r);
  }

  override patient(r: Racer): boolean {
    return this.isTanker(r);
  }

  override top(r: Racer): number {
    return this.isTanker(r) ? HEIST.pace * (1 + (r.vehicle.boosting ? PUSH.lit : PUSH.top) * this.push) : 1;
  }

  override nearer(r: Racer, o: Racer): number {
    return this.isTanker(o) && this.attacks(r) ? HEIST.first : 0;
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
    return this.round < HEIST.rounds || (this.ended === null && this.left > HEIST.limit / 4 && this.way < 0.5);
  }

  override get reach(): number {
    return this.race.track.length / 2;
  }

  /** The tanker lies where it blew up until the next round. */
  override lies(r: Racer): number {
    return this.isTanker(r) ? Infinity : HEIST.wait;
  }

  override arrange(order: Racer[]): boolean {
    // The team wins, so all of it comes first. Until then nobody sees any places.
    const { won } = this;
    const worth = (r: Racer): number => (won !== null && won === teamOf(r.id) ? 1e6 : 0) + this.points[r.id];
    order.sort((a, b) => worth(b) - worth(a) || a.id - b.id);
    return true;
  }

  /** The tanker goes on where it was, as in a race, and pays for it. Its own team comes back right behind it. Attackers come back further behind it, and some of the bots ahead of it. */
  override returns(r: Racer): boolean {
    if (this.race.time < this.from || this.stops(r)) return true;
    if (this.isTanker(r)) {
      r.falls = (r.falls + 1) & COUNT;
      return false;
    }
    const wait = Math.max(0, HEIST.wait - (r.ragdoll?.age ?? 0));
    const t = this.tanker;
    // It drives on while they wait.
    const lead = this.road.metres(t) + Math.max(0, t.vehicle.speed) * wait;
    const at = lead + HEIST.ahead + (this.rand() - 0.3) * 30;
    if (this.guards(r)) {
      // Whoever has waited already drives on at once, or the tanker would be gone before they are up to speed.
      const q = this.road.after(lead - HEIST.beside, this.free(r, 5.5));
      this.place(r, q, wait ? 0 : Math.max(0, t.vehicle.speed));
    } else this.place(r, r.bot && this.rand() < HEIST.lurk ? this.landing(r, Math.min(at, this.road.haul.zone.s - HEIST.short), lead) : this.road.after(lead - HEIST.behind, this.free(r)));
    r.wait = wait;
    r.fuel = Math.max(r.fuel, HEIST.again);
    r.armed = true;
    return true;
  }

  private landing(r: Racer, at: number, lead: number): Spot {
    return this.road.landing(at, lead, this.rand, this.free(r, 40));
  }

  /** Whether nobody else is where somebody comes back. `room` is how far away the tanker has to be, in metres. */
  private free(r: Racer, room = 7): (q: Spot) => boolean {
    return (q) => {
      const { x, z } = this.point(q);
      return this.race.racers.every((o) => o === r || Math.hypot(o.vehicle.pos.x - x, o.vehicle.pos.z - z) > (this.isTanker(o) ? room : 7));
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
    // Behind the end of a lap everybody goes on counting, so it is the tanker that says how far along they are.
    const near = this.isTanker(r) ? this.road.haul.start : road.metres(this.tanker);
    const progress = near + race.track.apart(race.track.placeOf(near - race.track.startS), q.p.s) - race.track.startS;
    Object.assign(r, { s: q.p.s, route: q.route, progress, far: -Infinity, farAt: race.time, trouble: 0, wait: 0, offTrack: 0 });
    race.haunt(r);
  }

  // The rounds.

  /** Finds the driver of the next round, on the team whose turn it is. People come before bots, and nobody has to twice while somebody else on their team has not. */
  private pick(): void {
    const fresh = this.race.racers.filter((r) => teamOf(r.id) === this.round % 2 && !this.drove.has(r.id));
    const people = fresh.filter((r) => !r.bot);
    const from = people.length ? people : fresh;
    // Whoever has been named keeps it, unless they have left, or somebody has come for whom a bot has to stand back.
    if (!from.some((r) => r.id === this.next)) this.next = from[Math.floor(this.rand() * from.length)].id;
  }

  private begin(from: number): void {
    const { racers } = this.race;
    this.pick();
    Object.assign(this, { round: this.round + 1, driver: this.next, next: -1, from, ended: null, how: null, health: HEIST.health, passed: 0, last: -1 });
    this.drove.add(this.driver);
    this.equip();
    const { start } = this.road.haul;
    this.place(this.tanker, this.road.on(start));
    // The people on its team are right behind it, where they can push at once.
    const crew = racers.filter((r) => this.guards(r)).sort((a, b) => +a.bot - +b.bot);
    crew.forEach((r, i) => {
      const [ahead, lane] = GUARD[i % GUARD.length];
      this.place(r, { ...this.road.on(start + ahead), lane });
    });
    // The bots that begin behind the tanker do not begin there every time.
    const rest = racers.filter((r) => this.attacks(r));
    for (let i = rest.length - 1; i > 0; i--) {
      const k = Math.floor(this.rand() * (i + 1));
      [rest[i], rest[k]] = [rest[k], rest[i]];
    }
    rest.sort((a, b) => +a.bot - +b.bot);
    const behind = Math.max(LINE.behind, rest.filter((r) => !r.bot).length);
    rest.forEach((r, i) => this.place(r, i < behind
      ? { ...this.road.on(start - LINE.gap - Math.floor(i / LINE.across) * LINE.row), lane: ((i % LINE.across) - (LINE.across - 1) / 2) * LINE.wide }
      : this.landing(r, start + LINE.from + ((i - behind) % 6) * LINE.every + this.rand() * 20, start)));
  }

  /** Everybody gets the vehicle that they need in this round, whole and with everything in it. */
  private equip(): void {
    const { race } = this;
    for (const r of race.racers) {
      race.recast(r, this.isTanker(r) ? 'tanker' : 'jeep');
      r.vehicle.part = this.isTanker(r) ? 'guarded' : this.guards(r) ? 'guard' : null;
      Object.assign(r, { fuel: HEIST.fuel, gold: 0, charge: CHARGED, armed: !this.isTanker(r), fury: null });
    }
    this.counted = this.tanker.falls;
    this.hitAt.fill(-9);
    this.blame.fill(null);
    this.down.fill(false);
    [this.push, this.pushers] = [0, []];
    this.due.length = 0;
    this.spot = { at: v3(), since: this.from };
    // Nothing of the last round lies around any more. There are no bombs yet while the match is being made.
    race.bombs?.list.splice(0);
  }

  private end(how: How): void {
    Object.assign(this, { how, ended: this.race.time });
    this.tally[this.took!].won++;
    const own = this.tally[this.hauls];
    // Whole numbers, so that every computer comes to the same end.
    own.metres += Math.round(this.way * (this.road.haul.zone.s - this.road.haul.start));
    own.health += Math.ceil(this.health);
    if (this.round < HEIST.rounds) this.pick();
    if (how === 'home') this.points[this.driver] += WORTH.home;
    if (how !== 'blown') return;
    if (this.last >= 0) this.points[this.last] += WORTH.last;
    const t = this.tanker;
    this.race.throwRider(t);
    const { body, fwd } = t.vehicle;
    const now = body.linvel();
    body.setLinvel(v3(now.x * 0.5, Math.max(0, now.y) + TOSS.up, now.z * 0.5), true);
    body.setAngvel(mul(fwd, TOSS.roll), true);
  }

  /** What a bot has done so far does not belong to whoever takes over from it, and they can still drive the tanker. */
  anew(id: number): void {
    this.points[id] = 0;
    if (id !== this.driver) this.drove.delete(id);
  }

  step(): void {
    const { race } = this;
    const { time } = race;
    this.together();
    if (!this.over) {
      this.shoves();
      if (!this.tanker.remote) this.hurry(this.tanker);
      if (race.judge) this.decide();
    }
    // Whoever may not leave yet stands still, also on a slope.
    if (time < this.from) {
      for (const r of race.racers) if (!r.remote) r.wait = this.from - time;
      this.nap?.waits();
    }
    this.tell();
  }

  /** On a lap, whoever drives on alone may be half a lap away. From there on they count as being behind the tanker, and not ahead of it. */
  private together(): void {
    const { racers, track } = this.race;
    if (!track.round) return;
    for (const r of racers) {
      const laps = Math.round((r.progress - this.tanker.progress) / track.length);
      if (laps) r.progress -= laps * track.length;
    }
  }

  /** Lets its own team push the tanker, and keeps them out of it. */
  private shoves(): void {
    const { race, tanker: t } = this;
    const dt = race.world.timestep;
    const on = race.time > this.from && this.ended === null;
    const crew = race.racers.filter((r) => this.guards(r));
    const by = on ? crew.map((r) => ({ r, much: helps(t, r) })).filter((q) => q.much > 0) : [];
    for (const { r } of by) if (!this.pushers.includes(r)) race.events.push({ type: 'push', id: r.id, at: r.vehicle.pos });
    this.pushers = by.map((q) => q.r);
    const much = Math.min(1, by.reduce((n, q) => n + q.much, 0));
    this.push += (much - this.push) * Math.min(1, PUSH.quick * dt);
    if (this.push < 0.01) this.push = 0;
    if (!t.remote) shove(t, this.push, t.vehicle.spec.vmax * this.top(t), dt);
    for (const r of crew) if (!r.remote) {
      bump(t, r);
      if (on) hold(t, r, dt);
    }
    if (race.judge) for (const { r, much } of by) this.points[r.id] += (WORTH.push * much * dt) / PACE;
  }

  /** Puts the tanker back that gets nowhere. */
  private hurry(t: Racer): void {
    const { race, spot } = this;
    const { pos } = t.vehicle;
    // Whoever is not there does not pay for standing still. A bot soon takes over from them.
    const nobody = !t.bot && this.nap?.r === t && !this.nap.touched(this.from);
    if (nobody || this.ended !== null || race.time < this.from || t.wait || t.ragdoll || len(sub(pos, spot.at)) > HEIST.still.metres) this.spot = { at: { ...pos }, since: race.time };
    else if (race.time > spot.since + HEIST.still.seconds) race.reset(t);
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
    const t = this.tanker;
    const falls = (t.falls - this.counted) & COUNT;
    this.counted = t.falls;
    if (falls && falls <= MOST) this.take(HEIST.health * HEIST.reset * falls, { by: null, what: 'road', from: null });
    this.settle();
    this.rams();
    this.wrecks();
    if (this.how !== null) return;
    const { checkpoints, zone } = road.haul;
    if (road.passes(checkpoints[this.passed] ?? zone.s, t.vehicle.pos)) {
      if (this.passed === checkpoints.length) return this.end('home');
      this.passed++;
      this.points[this.driver] += WORTH.way / checkpoints.length;
    }
    if (time > this.from + HEIST.limit) this.end('late');
  }

  /** Counts the rockets for which no oil has come in time. */
  private settle(): void {
    const { time } = this.race;
    while (this.due.length && time > this.due[0].at + HEIST.late) {
      const { at, n, by } = this.due.shift()!;
      if (this.tanker.used > time - at) this.take(n, { by, what: 'rocket', from: null });
    }
  }

  private rams(): void {
    const { race } = this;
    const t = this.tanker;
    const v = t.vehicle;
    for (const r of race.racers) {
      const w = r.vehicle;
      if (!this.attacks(r) || !w.crewed || w.ghost || this.how !== null || race.time - this.hitAt[r.id] < RAM.again) continue;
      // Whoever comes down from a jump has not hit anybody.
      if (![v, w].some((q) => q.impact >= 1.5 && !q.cleanLanding)) continue;
      const way = sub(w.pos, v.pos);
      const far = len(way);
      if (far > v.spec.half.z + w.spec.half.z + 0.8) continue;
      const hit = dot(sub(v.expected, w.expected), mul(way, 1 / (far || 1)));
      if (hit < RAM.least) continue;
      this.hitAt[r.id] = race.time;
      const part = race.damage.armour(t, r) ?? ARMOUR.rest;
      const behind = dot(way, v.fwd) / v.spec.half.z < -0.75 && Math.abs(way.z * v.fwd.x - way.x * v.fwd.z) / v.spec.half.x < 1.6;
      this.take(((hit - RAM.least) * RAM.each + RAM.once) * part, { by: r, what: 'ram', from: part === ARMOUR.nose ? 'front' : behind ? 'behind' : 'side' });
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
    // Its blast only shoves. What counts is whom it hits, so whoever is in its way has saved the tanker.
    const hit = what === 'missile' && near === MISSILE.hurts;
    if (this.guards(r) && hit && len(sub(r.vehicle.pos, this.tanker.vehicle.pos)) < HEIST.shield) {
      race.events.push({ type: 'tanker', what: 'saved', id: r.id, at: r.vehicle.pos });
      if (race.judge) this.points[r.id] += WORTH.catch;
    }
    if (!race.judge) return;
    this.blame[r.id] = { by: owner, at: race.time };
    if (!this.isTanker(r)) return;
    if (what === 'missile' && !hit) return;
    if (hit && r.remote) this.due.push({ at: race.time, n: HEIST.rocket, by: owner });
    else if (hit) this.take(HEIST.rocket, { by: owner, what: 'rocket', from: null });
    else this.take(HEIST.bomb * near, { by: owner, what: 'bomb', from: null });
  }

  /** The tanker loses health. Nobody gets points for more than it has left. */
  private take(n: number, hit: Omit<Hit, 'n'>): void {
    if (this.how !== null) return;
    n = Math.min(n, this.health);
    this.health -= n;
    if (hit.by) {
      this.points[hit.by.id] += n;
      this.last = hit.by.id;
    }
    this.watch?.({ n, ...hit });
    if (this.health <= 0) this.end('blown');
  }

  // The network.

  override get said(): number[] {
    const v = new DataView(new ArrayBuffer(HEAD + this.points.length * 2));
    [this.round, this.driver, HOWS.indexOf(this.how), this.passed, this.last & 255].forEach((n, i) => v.setUint8(i, n));
    v.setFloat32(5, this.from);
    v.setFloat32(9, this.ended ?? -1);
    // Rounded up, so that it is only at zero when it has blown up.
    v.setUint16(13, Math.ceil(this.health));
    v.setUint32(15, [...this.drove].reduce((n, id) => n | (1 << id), 0));
    v.setInt8(19, this.next);
    this.tally.forEach((t, i) => {
      v.setUint8(20 + i * 5, t.won);
      v.setUint16(21 + i * 5, t.metres);
      v.setUint16(23 + i * 5, t.health);
    });
    this.points.forEach((n, i) => v.setUint16(HEAD + i * 2, Math.round(n)));
    return [...new Uint8Array(v.buffer)];
  }

  override heed(said: number[]): void {
    const v = new DataView(new Uint8Array(said).buffer);
    const [round, driver] = [v.getUint8(0), v.getUint8(1)];
    if (!this.race.racers[driver] || said.length !== HEAD + this.points.length * 2) return;
    const fresh = round !== this.round || driver !== this.driver;
    const ended = v.getFloat32(9);
    Object.assign(this, { round, driver, how: HOWS[v.getUint8(2)] ?? null, passed: v.getUint8(3), last: v.getInt8(4), from: v.getFloat32(5), ended: ended < 0 ? null : ended, health: v.getUint16(13), next: v.getInt8(19) });
    this.tally.forEach((t, i) => Object.assign(t, { won: v.getUint8(20 + i * 5), metres: v.getUint16(21 + i * 5), health: v.getUint16(23 + i * 5) }));
    this.points.forEach((_, i) => (this.points[i] = v.getUint16(HEAD + i * 2)));
    this.drove.clear();
    for (const r of this.race.racers) if (v.getUint32(15) & (1 << r.id)) this.drove.add(r.id);
    // The others need their new vehicles before the news says where they are.
    if (fresh) this.equip();
    // What happened before this page was there is not news.
    if (!this.heard) this.told = { ...this.now(), round: this.race.time < this.from + 1 ? 0 : round };
    this.heard = true;
  }

  /** The server knows who has been put back until now. */
  override taken(r: Racer): void {
    if (this.isTanker(r)) this.counted = r.falls;
  }

  /** Tells this computer what has happened since the last step, whoever decided it. */
  private tell(): void {
    const { race, told: was } = this;
    // A page that has just come in may be in another round by now, and only the server knows.
    if (!this.known) return;
    const now = this.now();
    if (now.round === was.round && now.ended === was.ended && now.passed === was.passed) return;
    this.told = now;
    const [id, at] = [this.driver, this.tanker.vehicle.pos];
    if (now.round !== was.round) {
      for (const r of race.racers) race.events.push({ type: 'back', id: r.id, at: r.vehicle.pos });
      race.events.push({ type: 'round', what: 'begins', id, at });
      return;
    }
    if (now.passed > was.passed) race.events.push({ type: 'tanker', what: 'passed', id, at });
    if (!now.ended || was.ended) return;
    if (this.how !== 'late') race.events.push({ type: 'tanker', what: this.how!, id, at });
    // From here on the server has the wheel, or the page of the driver would go on driving what has blown up.
    if (this.how === 'blown') race.events.push({ type: 'broke', id, at });
    race.events.push({ type: 'round', what: 'ends', id, at });
  }
}

/** The rules of this game, where people play it. */
export const heistOf = (race: Race): Heist | null => (race.rules instanceof Heist ? race.rules : null);
