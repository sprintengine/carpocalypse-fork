import type { Arena, Mode } from './arena';
import { Contest } from './contest';
import { RAM_PLATE } from './addons';
import { ARMOUR } from './damage';
import { clamp } from './noise';
import type { Race, Racer } from './race';
import { dot, len, mul, sub, v3 } from './vec';
import { PACE } from './vehicle';

export type Team = 0 | 1;
export type Result = Team | 'draw';
/** People and bots take turns, so that the people are spread evenly over the teams. */
export const teamOf = (id: number): Team => (id % 2) as Team;
/** The paint of each team, as a number in the list of liveries. */
export const PAINT = [20, 21] as const;
/** Whether two teams play against each other in a game. */
export const teamed = (mode: Mode): boolean => mode === 'flags' || mode === 'hill';

/** What every game between two teams has in common. Times are in seconds of the race, so a second on the clock counts for more than one. */
export const FIGHT = {
  size: 5,
  /** How long somebody is out after their vehicle broke. */
  wait: 4 * PACE,
  /** How long nothing can hurt them after that, unless they leave the fort sooner. */
  safe: 3 * PACE,
  health: 100,
  /** Once this little health is left, a wheel comes off for as long as in a race, and only once until they start again. Below the second number the vehicle smokes. */
  weak: 50,
  smoke: 30,
  bomb: 50,
};
/** What a ram costs: this much for every metre a second above `least`, and something at once. `press` is what it costs in a second when two foes stand and push, so that no heap lasts. */
const RAM = { least: 4, each: 2.4, once: 4, again: 0.7, press: 9 };

/** How somebody is doing. */
export interface Health {
  health: number;
  /** How long they are still out, or 0 while they drive. */
  out: number;
  safe: number;
  /** The vehicles that they broke. */
  broke: number;
}
const whole = (): Omit<Health, 'broke'> => ({ health: FIGHT.health, out: 0, safe: FIGHT.safe });

/** Where a team starts: in two rows around its flag, looking out of the entrance. */
export function startOf(arena: Arena, team: Team, i: number): { x: number; z: number; yaw: number } {
  const b = arena.bases[team];
  const row = Math.floor(i / FIGHT.size);
  const lane = ((i % FIGHT.size) - (FIGHT.size - 1) / 2) * 5;
  const back = 9 + row * 7 - Math.abs(lane) * 0.4;
  const [fx, fz] = [Math.sin(b.yaw), Math.cos(b.yaw)];
  return { x: b.x - fx * back - fz * lane, z: b.z - fz * back + fx * lane, yaw: b.yaw };
}

/**
 * Two teams that wreck each other: health, rams, bombs, and the start at the own base after a while. What they fight for is in
 * `flags.ts` and `hill.ts`. Whoever has `race.judge` decides, and every other computer hears about it. What moves a vehicle,
 * such as a vent, happens on the computer that drives it.
 */
export abstract class Teams<L extends Health = Health> extends Contest {
  readonly score: [number, number] = [0, 0];
  readonly lives: L[];
  won: Result | null = null;
  /** The server has said something before. */
  protected heard = false;
  /** Who was out when this computer last told the news. */
  private outs: boolean[];
  /** Who was weak in the last step, so that each of them loses only one wheel. */
  private weak: boolean[];
  private readonly hitAt: Float32Array;

  /** `own` makes what the game counts for each of them besides their health. `length` is how long a match takes, and how much longer it goes on when it is level then. */
  constructor(race: Race, private readonly own: () => Omit<L, keyof Health>, private readonly length: { limit: number; extra: number }) {
    super(race);
    const { racers } = race;
    this.lives = racers.map(() => ({ ...whole(), broke: 0, ...own() }) as L);
    this.outs = racers.map(() => false);
    this.weak = racers.map(() => false);
    this.hitAt = new Float32Array(racers.length ** 2).fill(-9);
  }

  /** Somebody new drives this one from now on, so what it has done for its team so far does not count any more. */
  anew(id: number): void {
    Object.assign(this.lives[id], { broke: 0 }, this.own());
  }

  /** What the game itself decides in a step, once everybody has been hurt who has to be. */
  protected abstract rule(dt: number): void;
  /** What somebody did for their team, to put them in order after the match. */
  protected abstract merit(r: Racer): number;
  /** Somebody has just been broken, where they are now. */
  protected lost(_r: Racer): void {
    // Not every game has something to drop.
  }

  get over(): boolean {
    return this.won !== null;
  }

  out(r: Racer): boolean {
    return this.lives[r.id].out > 0;
  }

  friends(a: Racer, b: Racer): boolean {
    return teamOf(a.id) === teamOf(b.id);
  }

  safe(r: Racer): boolean {
    return this.lives[r.id].safe > 0;
  }

  /** How long the match still takes. After the usual time it is what is left of the time in which the next point wins. */
  get left(): number {
    const { time, length: { limit, extra } } = this;
    return Math.max(0, (time > limit ? limit + extra : limit) - Math.max(0, time));
  }

  get late(): boolean {
    return this.time > this.length.limit;
  }

  /** The time that the clock shows. It stands still once the match is over, just before the step that ended it, or a match that ends on time would show the extra time. */
  protected get time(): number {
    const { racers, time } = this.race;
    return this.won === null ? time : (racers[0].finishedAt ?? time) - 1.5 * this.race.world.timestep;
  }

  /** The part of a step that is the same in all of these games. */
  protected play(dt: number): void {
    const { race } = this;
    if (race.time > 0 && this.won === null) {
      if (race.judge) this.decide(dt);
      for (const r of race.racers) if (!r.remote && !this.out(r)) this.move(r, dt);
    }
    for (const r of race.racers) {
      const v = r.vehicle;
      v.boost = 1;
      const [weak, was] = [this.lives[r.id].health <= FIGHT.weak, this.weak[r.id]];
      this.weak[r.id] = weak;
      // A bike cannot drive without a wheel, so it only smokes. It is always a front wheel, because the back ones have most of
      // the power, and a truck without one of them cannot get up the hill to its own fort. `damage.ts` puts it back after a while.
      if (r.remote || !v.crewed || v.kind === 'bike') continue;
      if (!weak) v.lost = 0;
      else if (!was) v.lost = 1 << (Math.floor(r.id / 2) % 2);
    }
  }

  private decide(dt: number): void {
    const { race, lives } = this;
    for (const r of race.racers) {
      const l = lives[r.id];
      if (l.out) {
        if ((l.out = Math.max(0, l.out - dt)) === 0) this.start(r);
        continue;
      }
      l.safe = Math.max(0, l.safe - dt);
      const b = this.arena.bases[teamOf(r.id)];
      const { x, z } = r.vehicle.pos;
      if (Math.hypot(x - b.x, z - b.z) > b.radius + 3) l.safe = 0;
      if (r.vehicle.inLava) this.break(r);
    }
    this.rams(dt);
    this.rule(dt);
  }

  private rams(dt: number): void {
    const { race } = this;
    const { racers, time } = race;
    for (const a of racers) {
      for (const b of racers) {
        if (b.id <= a.id || teamOf(a.id) === teamOf(b.id) || this.out(a) || this.out(b)) continue;
        const [v, w] = [a.vehicle, b.vehicle];
        const pair = a.id * racers.length + b.id;
        if (Math.abs(v.speed) < 3 && Math.abs(w.speed) < 3 && len(sub(w.pos, v.pos)) < v.spec.half.z + w.spec.half.z + 0.4) {
          this.hurt(a, RAM.press * dt, b);
          this.hurt(b, RAM.press * dt, a);
        }
        // A truck hardly feels a bike, so one of them is enough. Whoever comes down from a jump has not hit anybody.
        const felt = [v, w].some((q) => q.impact >= 1.5 && !q.cleanLanding);
        if (!felt || time - this.hitAt[pair] < RAM.again) continue;
        const way = sub(w.pos, v.pos);
        const far = len(way);
        if (far > v.spec.half.z + w.spec.half.z + 0.8) continue;
        const dir = mul(way, 1 / (far || 1));
        const hit = dot(sub(v.expected, w.expected), dir);
        if (hit < RAM.least) continue;
        this.hitAt[pair] = time;
        const n = (hit - RAM.least) * RAM.each + RAM.once;
        const plate = (r: Racer): number => (r.vehicle.fit.body === 'ram' ? RAM_PLATE.hits : 1);
        this.hurt(b, n * (race.damage.armour(b, a) ?? ARMOUR.rest) * plate(a), a);
        this.hurt(a, n * (race.damage.armour(a, b) ?? ARMOUR.rest) * plate(b), b);
      }
    }
  }

  /** Something took health. A truck shrugs off more than a bike does. */
  private hurt(r: Racer, n: number, by: Racer): void {
    const l = this.lives[r.id];
    if (l.safe || l.out || this.won !== null) return;
    l.health -= n * clamp((1400 / r.vehicle.spec.mass) ** 0.25, 0.8, 1.3);
    if (l.health > 0) return;
    this.lives[by.id].broke++;
    this.break(r);
  }

  override get wounds(): boolean {
    return true;
  }

  bombed(r: Racer, near: number, owner: Racer): void {
    if (this.race.judge && teamOf(r.id) !== teamOf(owner.id)) this.hurt(r, FIGHT.bomb * near, owner);
  }

  /** The vehicle is broken, or lies in lava. It starts again at its own base after a while. */
  private break(r: Racer): void {
    Object.assign(this.lives[r.id], { health: 0, out: FIGHT.wait, safe: 0 });
    this.lost(r);
    if (!r.vehicle.inLava) this.race.throwRider(r);
  }

  private start(r: Racer): void {
    const { race } = this;
    Object.assign(this.lives[r.id], whole());
    const spots = Array.from({ length: FIGHT.size * 2 }, (_, i) => startOf(this.arena, teamOf(r.id), i));
    const free = (s: { x: number; z: number }): boolean => race.racers.every((o) => o === r || Math.hypot(o.vehicle.pos.x - s.x, o.vehicle.pos.z - s.z) > 4.5);
    const own = spots[Math.floor(r.id / 2) % spots.length];
    const { x, z, yaw } = free(own) ? own : spots.find(free) ?? own;
    race.put(r, v3(x, race.track.heightAt(x, z) + 1.1, z), yaw);
    race.haunt(r);
  }

  /** The match is over. The winners come first, and in each team whoever did the most. */
  protected finish(won: Result): void {
    this.won = won;
    const { time } = this.race;
    this.lineUp(won).forEach((r, i) => Object.assign(r, { place: i + 1, finishedAt: time }));
  }

  /** The people of the team that is `ahead` first, and in each team whoever has done the most. */
  private lineUp(ahead: Result): Racer[] {
    const worth = (r: Racer): number => (teamOf(r.id) === ahead ? 1000 : 0) + this.merit(r);
    return [...this.race.racers].sort((a, b) => worth(b) - worth(a) || a.id - b.id);
  }

  override get ranking(): readonly Racer[] {
    const [a, b] = this.score;
    return this.lineUp(this.won ?? (a === b ? 'draw' : a > b ? 0 : 1));
  }

  /** The server says how the teams stand. */
  protected take({ score, won, lives }: { score: readonly [number, number]; won: Result | null; lives: readonly L[] }): void {
    [this.score[0], this.score[1]] = score;
    this.won = won;
    lives.forEach((l, i) => Object.assign(this.lives[i], l));
    // What happened before this page was there is not news.
    if (!this.heard) this.forget();
    this.heard = true;
  }

  /** From now on, only what changes after this is news. */
  protected forget(): void {
    this.outs = this.lives.map((l) => l.out > 0);
    this.weak = this.lives.map((l) => l.health <= FIGHT.weak);
  }

  /** Tells this computer who has been broken and who is back, whoever decided it. */
  protected tell(): void {
    const { race } = this;
    this.lives.forEach((l, id) => {
      if (l.out > 0 === this.outs[id]) return;
      this.outs[id] = l.out > 0;
      race.events.push({ type: l.out ? 'broke' : 'back', id, at: race.racers[id].vehicle.pos });
    });
  }
}
