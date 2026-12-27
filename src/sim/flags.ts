import type { Race, Racer } from './race';
import { FIGHT, teamOf, Teams, type Health, type Result, type Team } from './teams';
import { v3, type V3 } from './vec';
import { PACE } from './vehicle';

export { teamOf, type Result, type Team };

/** The rules. Times are in seconds of the race, so a second on the clock counts for more than one. */
export const RULES = {
  ...FIGHT,
  goal: 3,
  /** How long a match takes, and how much longer the next flag wins when it is level then. */
  limit: 8 * 60 * PACE,
  extra: 2 * 60 * PACE,
  /** How long a flag lies on the ground before it goes home by itself. */
  back: 20 * PACE,
  /** How near somebody has to be to a flag to take it, and to their own base to score, in metres. */
  touch: 4.5,
  score: 6,
};

export interface Flag {
  team: Team;
  pos: V3;
  home: boolean;
  /** Who carries it. */
  by: number | null;
  /** How long it still lies on the ground. */
  loose: number;
}

export interface Life extends Health {
  /** Flags that they brought home from the others, and their own flags that they sent home. */
  scored: number;
  sent: number;
}

/** Everything that a server tells about a match. The times can be a little rough. */
export interface Match {
  score: [number, number];
  won: Result | null;
  overAt: number;
  flags: { by: number | null; home: boolean; loose: number; pos: V3 }[];
  lives: Life[];
}

/**
 * The rules of capture the flag. Whoever has `race.judge` decides about flags and points, and every other computer hears
 * about it with `hear`. Health and wrecks are in `teams.ts`.
 */
export class Flags extends Teams<Life> {
  readonly flags: [Flag, Flag];
  /** What everybody has been told, to find out what is new. */
  private told: { flags: { by: number | null; home: boolean }[]; lives: { scored: number; sent: number }[] };

  constructor(race: Race) {
    super(race, () => ({ scored: 0, sent: 0 }), RULES);
    this.flags = [this.fresh(0), this.fresh(1)];
    this.told = this.now();
  }

  private fresh(team: Team): Flag {
    const { x, z } = this.arena.bases[team];
    return { team, pos: v3(x, this.race.track.heightAt(x, z), z), home: true, by: null, loose: 0 };
  }

  private now(): Flags['told'] {
    return { flags: this.flags.map(({ by, home }) => ({ by, home })), lives: this.lives.map(({ scored, sent }) => ({ scored, sent })) };
  }

  /** The flag that somebody carries. */
  carried(r: Racer): Flag | null {
    return this.flags.find((f) => f.by === r.id) ?? null;
  }

  laden(r: Racer): boolean {
    return !!this.carried(r);
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    this.play(dt);
    for (const f of this.flags) if (f.by !== null) f.pos = this.race.racers[f.by].vehicle.pos;
    this.tell();
  }

  protected rule(dt: number): void {
    const { race, lives, flags } = this;
    for (const r of race.racers) if (!lives[r.id].out && r.vehicle.crewed) this.touch(r);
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

  /** Whoever is broken drops the flag. */
  protected override lost(r: Racer): void {
    const f = this.carried(r);
    if (f) this.drop(f, r.vehicle.pos);
  }

  private drop(f: Flag, at: V3): void {
    const [x, z] = this.nav.nearest(at.x, at.z, true);
    Object.assign(f, { by: null, loose: RULES.back, pos: v3(x, this.race.track.floorAt(x, at.y + 3, z), z) });
  }

  protected merit(r: Racer): number {
    const l = this.lives[r.id];
    return l.scored * 5 + l.sent * 2 + l.broke;
  }

  get state(): Match {
    return { score: [...this.score], won: this.won, overAt: this.race.racers[0].finishedAt ?? 0, flags: this.flags, lives: this.lives };
  }

  /** The server says how things are. */
  hear(m: Match): void {
    m.flags.forEach((f, i) => Object.assign(this.flags[i], f));
    this.take(m);
  }

  protected override forget(): void {
    super.forget();
    this.told = this.now();
  }

  /** Tells this computer what has happened since the last step, whoever decided it. */
  protected override tell(): void {
    super.tell();
    const was = this.told;
    const { race } = this;
    if (this.lives.every((l, i) => l.sent === was.lives[i].sent && l.scored === was.lives[i].scored) && this.flags.every((f, i) => f.by === was.flags[i].by && f.home === was.flags[i].home)) return;
    this.told = this.now();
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
