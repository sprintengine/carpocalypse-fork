import { ventAt, VENT, type Arena } from './arena';
import { clamp } from './noise';
import { navOf, type Nav } from './nav';
import type { Race, Racer } from './race';
import { dot, len, mul, sub, v3, type V3 } from './vec';
import { PACE } from './vehicle';

export type Team = 0 | 1;
export type Result = Team | 'draw';
/** People and bots take turns, so that the people are spread evenly over the teams. */
export const teamOf = (id: number): Team => (id % 2) as Team;
/** The paint of each team, as a number in the list of liveries. */
export const PAINT = [20, 21] as const;

/** The rules. Times are in seconds of the race, so a second on the clock counts for more than one. */
export const RULES = {
  size: 5,
  goal: 3,
  /** How long a match takes, and how much longer the next flag wins when it is level then. */
  limit: 8 * 60 * PACE,
  extra: 2 * 60 * PACE,
  /** How long a flag lies on the ground before it goes home by itself. */
  back: 20 * PACE,
  /** How long somebody is out after their vehicle broke. */
  wait: 4 * PACE,
  /** How long nothing can hurt them after that, unless they leave the fort sooner. */
  safe: 3 * PACE,
  health: 100,
  /** With this much health left, a wheel comes off. Below the second number the vehicle smokes. */
  weak: 50,
  smoke: 30,
  /** How near somebody has to be to a flag to take it, and to their own base to score, in metres. */
  touch: 4.5,
  score: 6,
  bomb: 50,
};
/** What a ram costs: this much for every metre a second above `least`, and something at once. `nose` is the part that whoever hits with the nose takes. `press` is what it costs in a second when two foes stand and push, so that no heap lasts. */
const RAM = { least: 4, each: 2.4, once: 4, nose: 0.42, again: 0.7, press: 9 };
/** Seconds that somebody has to lie on the roof, or to be stuck, before they are put upright. */
const LIES = 1.5 * PACE;
const STUCK = 3 * PACE;

export interface Flag {
  team: Team;
  pos: V3;
  home: boolean;
  /** Who carries it. */
  by: number | null;
  /** How long it still lies on the ground. */
  loose: number;
}

export interface Life {
  health: number;
  /** How long they are still out, or 0 while they drive. */
  out: number;
  safe: number;
  /** Flags that they brought home from the others, their own flags that they sent home, and vehicles that they broke. */
  scored: number;
  sent: number;
  broke: number;
}

/** Everything that a server tells about a match. The times can be a little rough. */
export interface Match {
  score: [number, number];
  won: Result | null;
  overAt: number;
  flags: { by: number | null; home: boolean; loose: number; pos: V3 }[];
  lives: Life[];
}

/** Where a team starts: in two rows around its flag, looking out of the entrance. */
export function startOf(arena: Arena, team: Team, i: number): { x: number; z: number; yaw: number } {
  const b = arena.bases[team];
  const row = Math.floor(i / RULES.size);
  const lane = ((i % RULES.size) - (RULES.size - 1) / 2) * 5;
  const back = 9 + row * 7 - Math.abs(lane) * 0.4;
  const [fx, fz] = [Math.sin(b.yaw), Math.cos(b.yaw)];
  return { x: b.x - fx * back - fz * lane, z: b.z - fz * back + fx * lane, yaw: b.yaw };
}

/**
 * The rules of capture the flag. Whoever has `race.judge` decides about flags, health and points, and every other computer
 * hears about it with `hear`. What moves a vehicle, such as a vent, happens on the computer that drives it.
 */
export class Flags {
  readonly flags: [Flag, Flag];
  readonly score: [number, number] = [0, 0];
  readonly lives: Life[];
  won: Result | null = null;
  readonly nav: Nav;
  readonly arena: Arena;
  /** The server has said something before. */
  private heard = false;
  /** What everybody has been told, to find out what is new. */
  private told: { flags: { by: number | null; home: boolean }[]; score: number[]; lives: { out: boolean; scored: number; sent: number }[] };
  private readonly hitAt: Float32Array;
  private readonly blown: Float32Array;
  private readonly trouble: { lies: number; stuck: number }[];

  constructor(private readonly race: Race) {
    const { track, racers } = race;
    this.arena = track.map.arena!;
    this.nav = navOf(track);
    this.flags = [this.fresh(0), this.fresh(1)];
    this.lives = racers.map(() => ({ health: RULES.health, out: 0, safe: RULES.safe, scored: 0, sent: 0, broke: 0 }));
    this.trouble = racers.map(() => ({ lies: 0, stuck: 0 }));
    this.hitAt = new Float32Array(racers.length ** 2).fill(-9);
    this.blown = new Float32Array(racers.length).fill(-99);
    this.told = this.now();
  }

  private fresh(team: Team): Flag {
    const { x, z } = this.arena.bases[team];
    return { team, pos: v3(x, this.race.track.heightAt(x, z), z), home: true, by: null, loose: 0 };
  }

  private now(): Flags['told'] {
    return {
      flags: this.flags.map(({ by, home }) => ({ by, home })), score: [...this.score],
      lives: this.lives.map(({ out, scored, sent }) => ({ out: out > 0, scored, sent })),
    };
  }

  /** The flag that somebody carries. */
  carried(r: Racer): Flag | null {
    return this.flags.find((f) => f.by === r.id) ?? null;
  }

  out(r: Racer): boolean {
    return this.lives[r.id].out > 0;
  }

  /** How long the match still takes. After the usual time it is what is left of the time in which the next flag wins. */
  get left(): number {
    const { time } = this;
    return Math.max(0, (time > RULES.limit ? RULES.limit + RULES.extra : RULES.limit) - Math.max(0, time));
  }

  get late(): boolean {
    return this.time > RULES.limit;
  }

  /** The time that the clock shows. It stands still once the match is over, just before the step that ended it, or a match that ends on time would show the two minutes more. */
  private get time(): number {
    const { racers, time } = this.race;
    return this.won === null ? time : (racers[0].finishedAt ?? time) - 1.5 * this.race.world.timestep;
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    const { race } = this;
    if (race.time > 0 && this.won === null) {
      if (race.judge) this.decide(dt);
      for (const r of race.racers) if (!r.remote && !this.out(r)) this.move(r, dt);
    }
    for (const f of this.flags) if (f.by !== null) f.pos = race.racers[f.by].vehicle.pos;
    for (const r of race.racers) {
      const v = r.vehicle;
      // Everybody sees who is weak. A bike cannot drive without a wheel, so it only smokes. It is always a front wheel, because
      // the back ones have most of the power, and a truck without one of them cannot get up the hill to its own fort.
      if (!r.remote && v.crewed && v.kind !== 'bike') v.lost = this.lives[r.id].health <= RULES.weak ? 1 << (Math.floor(r.id / 2) % 2) : 0;
    }
    this.tell();
  }

  private decide(dt: number): void {
    const { race, lives, flags } = this;
    const { racers } = race;
    for (const r of racers) {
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
    for (const r of racers) if (!lives[r.id].out && r.vehicle.crewed) this.touch(r);
    for (const f of flags) if (!f.home && f.by === null && (f.loose -= dt) <= 0) this.send(f);
    const [a, b] = this.score;
    const { limit, extra } = RULES;
    if (Math.max(a, b) >= RULES.goal || (race.time > limit && a !== b)) this.finish(a > b ? 0 : 1);
    else if (race.time > limit + extra) this.finish('draw');
  }

  private touch(r: Racer): void {
    const { x, y, z } = r.vehicle.pos;
    const mine = teamOf(r.id);
    const base = this.arena.bases[mine];
    for (const f of this.flags) {
      if (f.by !== null || Math.hypot(f.pos.x - x, f.pos.z - z) > RULES.touch || Math.abs(f.pos.y - y) > 4) continue;
      if (f.team !== mine) Object.assign(f, { by: r.id, home: false, loose: 0 });
      else if (!f.home) {
        this.lives[r.id].sent++;
        this.send(f);
      }
    }
    const prize = this.flags[1 - mine];
    if (prize.by !== r.id || !this.flags[mine].home || Math.hypot(base.x - x, base.z - z) > RULES.score) return;
    this.score[mine]++;
    this.lives[r.id].scored++;
    this.send(prize);
  }

  private send(f: Flag): void {
    Object.assign(f, this.fresh(f.team));
  }

  private rams(dt: number): void {
    const { racers, time } = this.race;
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
        this.hurt(b, n * (dot(w.fwd, dir) < -0.75 ? RAM.nose : 1), a);
        this.hurt(a, n * (dot(v.fwd, dir) > 0.75 ? RAM.nose : 1), b);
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

  /** A bomb went off. `near` runs from 0 at the edge of the blast to 1 in its middle, and it is 1 for whoever drove over it. */
  bombed(r: Racer, near: number, owner: Racer): void {
    if (this.race.judge && teamOf(r.id) !== teamOf(owner.id)) this.hurt(r, RULES.bomb * near, owner);
  }

  /** The vehicle is broken, or lies in lava. It drops the flag, and starts again at its own base after a while. */
  private break(r: Racer): void {
    const l = this.lives[r.id];
    Object.assign(l, { health: 0, out: RULES.wait, safe: 0 });
    const f = this.carried(r);
    if (f) this.drop(f, r.vehicle.pos);
    if (!r.vehicle.inLava) this.race.throwRider(r);
  }

  private drop(f: Flag, at: V3): void {
    const [x, z] = this.nav.nearest(at.x, at.z, true);
    Object.assign(f, { by: null, loose: RULES.back, pos: v3(x, this.race.track.floorAt(x, at.y + 3, z), z) });
  }

  private start(r: Racer): void {
    const { race } = this;
    Object.assign(this.lives[r.id], { health: RULES.health, out: 0, safe: RULES.safe });
    const spots = Array.from({ length: RULES.size * 2 }, (_, i) => startOf(this.arena, teamOf(r.id), i));
    const free = (s: { x: number; z: number }): boolean => race.racers.every((o) => o === r || Math.hypot(o.vehicle.pos.x - s.x, o.vehicle.pos.z - s.z) > 4.5);
    const own = spots[Math.floor(r.id / 2) % spots.length];
    const { x, z, yaw } = free(own) ? own : spots.find(free) ?? own;
    race.put(r, v3(x, race.track.heightAt(x, z) + 1.1, z), yaw);
  }

  /** Vents, and help for whoever lies on the roof or cannot get away. */
  private move(r: Racer, dt: number): void {
    const { race } = this;
    const v = r.vehicle;
    const { x, y, z } = v.pos;
    for (const [i, q] of this.arena.vents.entries()) {
      // Every vent has numbers of its own, or somebody who comes from one would drive over the next one and nothing would happen.
      const blow = Math.floor((race.time - q.at) / VENT.every) * this.arena.vents.length + i;
      if (ventAt(q, race.time) !== 2 || this.blown[r.id] === blow || Math.hypot(q.x - x, q.z - z) > q.radius || y > race.track.heightAt(q.x, q.z) + 3) continue;
      this.blown[r.id] = blow;
      const now = v.body.linvel();
      v.body.setLinvel(v3(now.x, q.up, now.z), true);
      race.events.push({ type: 'vent', id: r.id, at: v.pos });
    }
    const t = this.trouble[r.id];
    const pace = len(v.body.linvel());
    t.lies = v.up.y < 0.3 && pace < 4 ? t.lies + dt : 0;
    const { throttle, brake } = r.controls;
    // Bots know for themselves when they are stuck.
    t.stuck = !r.bot && pace < 1 && (throttle > 0.3 || brake > 0.3) ? t.stuck + dt : 0;
    if (t.lies > LIES || t.stuck > STUCK) this.upright(r);
  }

  /** Puts somebody on their wheels where they are, or on the nearest free ground. A bot that got stuck goes further from the lava and the walls, and looks at where it wants to go. */
  upright(r: Racer, to?: { x: number; z: number }): void {
    if (this.out(r) || this.won !== null || r.vehicle.inLava || len(r.vehicle.body.linvel()) > 6) return;
    const { pos, fwd } = r.vehicle;
    const [x, z] = this.nav.nearest(pos.x, pos.z, !!to);
    Object.assign(this.trouble[r.id], { lies: 0, stuck: 0 });
    this.race.put(r, v3(x, this.race.track.floorAt(x, pos.y + 1, z) + 1.1, z), to ? Math.atan2(to.x - x, to.z - z) : Math.atan2(fwd.x, fwd.z));
  }

  /** The match is over. The winners come first, and in each team whoever did the most. */
  private finish(won: Result): void {
    this.won = won;
    const { racers, time } = this.race;
    const worth = (r: Racer): number => {
      const l = this.lives[r.id];
      return (teamOf(r.id) === won ? 1000 : 0) + l.scored * 5 + l.sent * 2 + l.broke;
    };
    [...racers].sort((a, b) => worth(b) - worth(a) || a.id - b.id).forEach((r, i) => Object.assign(r, { place: i + 1, finishedAt: time }));
  }

  get state(): Match {
    return { score: [...this.score], won: this.won, overAt: this.race.racers[0].finishedAt ?? 0, flags: this.flags, lives: this.lives };
  }

  /** The server says how things are. */
  hear(m: Match): void {
    this.score[0] = m.score[0];
    this.score[1] = m.score[1];
    this.won = m.won;
    m.flags.forEach((f, i) => Object.assign(this.flags[i], f));
    m.lives.forEach((l, i) => Object.assign(this.lives[i], l));
    // What happened before this page was there is not news.
    if (!this.heard) this.told = this.now();
    this.heard = true;
  }

  /** Tells this computer what has happened since the last step, whoever decided it. */
  private tell(): void {
    const was = this.told;
    const { race } = this;
    if (this.lives.every((l, i) => l.out > 0 === was.lives[i].out && l.sent === was.lives[i].sent && l.scored === was.lives[i].scored) && this.flags.every((f, i) => f.by === was.flags[i].by && f.home === was.flags[i].home)) return;
    this.told = this.now();
    this.lives.forEach((l, id) => {
      const old = was.lives[id];
      if (l.out > 0 !== old.out) race.events.push({ type: l.out ? 'broke' : 'back', id, at: race.racers[id].vehicle.pos });
    });
    this.flags.forEach((f, i) => {
      const old = was.flags[i];
      const whose = (what: 'sent' | 'scored', team: number): number => this.lives.findIndex((l, id) => teamOf(id) === team && l[what] > was.lives[id][what]);
      const say = (what: 'taken' | 'dropped' | 'home' | 'scored', id: number): void => void race.events.push({ type: 'flag', what, team: f.team, id, at: f.pos });
      const scorer = whose('scored', 1 - f.team);
      if (scorer >= 0) return say('scored', scorer);
      if (f.home && !old.home) say('home', whose('sent', f.team));
      else if (f.by !== null && f.by !== old.by) say('taken', f.by);
      else if (f.by === null && old.by !== null) say('dropped', old.by);
    });
  }
}
