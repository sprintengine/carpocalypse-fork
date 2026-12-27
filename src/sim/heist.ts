import { CHARGED, MISSILE } from './moves';
import { ARMOUR } from './damage';
import { Hauling, type Spot } from './haul';
import { clamp, rng } from './noise';
import { racing } from './out';
import type { Race, Racer } from './race';
import type { Blow } from './rules';
import { Seated } from './seated';
import { dot, len, mul, sub, v3 } from './vec';
import { PACE } from './vehicle';

/** The rules. Times are in seconds of the race, and distances in metres. */
export const HEIST = {
  /** How many take part at least, with the tanker. Bots fill up. */
  size: 10,
  rounds: 3,
  /** After so long the attackers have won the round. */
  limit: 180 * PACE,
  /** Before every round everybody stands in their place for so long. First they see the tanker, and then they get back to their own vehicle. */
  ready: 6 * PACE,
  /** How long everybody drives on after a round. They read meanwhile who has won, and who drives next. */
  rest: 6 * PACE,
  /** The top speed of the tanker, compared with a race, so that every Jeep can catch it. */
  pace: 0.85,
  /** What the tanker can take. This is the number that decides who wins, so tune it first, with `npm run balance -- heist`. */
  health: 660,
  /** The part of its health that it costs to be put back on the road. */
  reset: 0.1,
  /** The tanker is put back when it has not got `metres` away for so many seconds. */
  still: { seconds: 7 * PACE, metres: 8 },
  /** What a rocket takes, and a bomb right below the tanker. */
  rocket: 45,
  bomb: 50,
  /** How many seconds a rocket of a Jeep takes to be ready again. In a race that is much longer, but here it is what they have come for. */
  reload: 8 * PACE,
  /** On the screen of a driver somewhere else a rocket comes later than on the server, and their oil takes a moment to get there. So it only counts when no oil has come from them for so long after it hit. */
  late: 0.25 * PACE,
  /** How long an attacker is away after a wreck. A person comes back so far behind the tanker, because rockets fly forward. A bot lies in wait so far ahead of it. */
  wait: 3 * PACE,
  behind: 35,
  ahead: 150,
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
/** What people get: the driver for the whole way, a part of it at each checkpoint, and for reaching the zone. An attacker gets the damage that they do, and more for the last hit. */
export const WORTH = { way: 120, home: 150, last: 50 };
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

/** How much the server says before the points: a byte for each small thing, four for each time and for who has driven, and two for the health. */
const HEAD = 20;

/** How a round ended: the tanker got home, it blew up, or the time was up. */
export type How = 'home' | 'blown' | 'late';
const HOWS: (How | null)[] = [null, 'home', 'blown', 'late'];
/** One time that the tanker lost health, for whoever counts that. `by` is null when it was put back on the road. */
export interface Hit { n: number; by: Racer | null; what: 'rocket' | 'ram' | 'bomb' | 'road'; from: 'front' | 'side' | 'behind' | null }

/**
 * Tanker Heist: one of them drives a tanker to the zone at the end of the road, and all the others try to blow it up before
 * that, in Jeeps with rockets. After three rounds, each with another driver, whoever has the most points wins.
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
  readonly road: Hauling;
  /** Told about everything that costs the tanker health. */
  watch: ((hit: Hit) => void) | null = null;
  /** Who drives the tanker in the next round, once this one is over, or -1. */
  next = -1;
  /** Who has driven the tanker. */
  private readonly drove = new Set<number>();
  private readonly rand: () => number;
  private readonly hitAt: number[];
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
    return !this.isTanker(a) && !this.isTanker(b);
  }

  /** The rockets and bombs of the attackers go through each other's vehicles, and their rams break nothing. */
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
    return this.isTanker(r) ? HEIST.pace : 1;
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
    order.sort((a, b) => this.points[b.id] - this.points[a.id] || a.id - b.id);
    return true;
  }

  /** The tanker goes on where it was, as in a race, and pays for it. People come back behind it, and bots in front of it. */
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
    this.place(r, r.bot ? this.landing(r, Math.min(at, this.road.haul.zone.s - HEIST.short), lead) : this.road.after(lead - HEIST.behind, this.free(r)));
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

  /** Puts somebody down on a road, from where they go on. */
  private place(r: Racer, q: Spot): void {
    const { race, road } = this;
    const { x, z } = this.point(q);
    race.put(r, v3(x, race.track.roadY(q.p, x, z) + 1.1, z), Math.atan2(q.p.tx, q.p.tz));
    // Behind the end of a lap everybody goes on counting, so it is the tanker that says how far along they are.
    const near = this.isTanker(r) ? this.road.haul.start : road.metres(this.tanker);
    const progress = near + race.track.apart(race.track.placeOf(near - race.track.startS), q.p.s) - race.track.startS;
    Object.assign(r, { s: q.p.s, route: q.route, progress, far: -Infinity, farAt: race.time, trouble: 0, wait: 0, offTrack: 0 });
    race.haunt(r);
  }

  // The rounds.

  /** People come before bots, and nobody has to twice while somebody else has not. */
  private pick(): void {
    const fresh = this.race.racers.filter((r) => !this.drove.has(r.id));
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
    // The bots that begin behind the tanker do not begin there every time.
    const rest = racers.filter((r) => !this.isTanker(r));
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
      Object.assign(r, { fuel: HEIST.fuel, gold: 0, charge: CHARGED, armed: !this.isTanker(r), fury: null });
    }
    this.counted = this.tanker.falls;
    this.hitAt.fill(-9);
    this.due.length = 0;
    this.spot = { at: v3(), since: this.from };
    // Nothing of the last round lies around any more. There are no bombs yet while the match is being made.
    race.bombs?.list.splice(0);
  }

  private end(how: How): void {
    Object.assign(this, { how, ended: this.race.time });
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
      if (r === t || !w.crewed || w.ghost || this.how !== null || race.time - this.hitAt[r.id] < RAM.again) continue;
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

  override bombed(r: Racer, near: number, owner: Racer, what: Blow): void {
    const { race } = this;
    if (!race.judge || !near || !this.isTanker(r) || owner === r || this.ended !== null || race.time < this.from) return;
    const rocket = HEIST.rocket * Math.min(1, near / MISSILE.hurts);
    if (what === 'missile' && r.remote) this.due.push({ at: race.time, n: rocket, by: owner });
    else if (what === 'missile') this.take(rocket, { by: owner, what: 'rocket', from: null });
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
