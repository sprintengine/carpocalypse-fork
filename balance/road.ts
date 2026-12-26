import { racing } from '../src/sim/out';
import type { Race, RaceEvent } from '../src/sim/race';
import type { Route } from '../src/sim/track';
import type { Line } from './check';
import { mean, percent, share, sum } from './stats';

/** How long a place on the road is, in metres, when wrecks are counted by place. */
const PLACE = 100;
/** Fewer than this take a road that nobody needs. */
const FEW = 0.1;

/** For each road that has another one beside it, how many took it and how many could have. */
export type Taken = Record<string, [took: number, could: number]>;

/** Counts who takes which road. Each road counts in its middle, against everybody who comes by there on any road. */
export class Roads {
  readonly taken: Taken = {};
  private readonly gates: { s: number; roads: Map<Route, string> }[];
  /** How often each racer has come by each gate. */
  private readonly rounds: number[][];

  constructor(private readonly race: Race) {
    const { main, routes } = race.track;
    this.gates = routes.filter((r) => !r.closed).flatMap((r) => {
      const s = (r.s0 + r.s1) / 2;
      const beside = routes.filter((o) => o.closed || (o.s0 < s && s < o.s1));
      // The main road of a lap has no middle, so it counts beside each of the others.
      const roads = new Map([[r, r.name], ...(main.closed ? [[main, `main road beside ${r.name}`] as const] : [])]);
      return beside.length > 1 ? [{ s, roads }] : [];
    });
    for (const g of this.gates) for (const name of g.roads.values()) this.taken[name] = [0, 0];
    this.rounds = race.racers.map((r) => this.gates.map((g) => this.round(r.progress, g.s)));
  }

  private round(progress: number, s: number): number {
    const { startS, length } = this.race.track;
    return Math.floor((startS + progress - s) / length);
  }

  step(): void {
    for (const r of this.race.racers) {
      if (!racing(r)) continue;
      this.gates.forEach((g, i) => {
        const round = this.round(r.progress, g.s);
        // Whoever is put back a little comes by twice, and counts once.
        if (round <= this.rounds[r.id][i]) return;
        this.rounds[r.id][i] = round;
        for (const [road, name] of g.roads) {
          this.taken[name][1]++;
          if (r.route === road) this.taken[name][0]++;
        }
      });
    }
  }

  static lines(all: readonly Taken[]): Line[] {
    const names = [...new Set(all.flatMap((t) => Object.keys(t)))];
    const roads = names.map((name) => ({ name, took: sum(all.map((t) => t[name][0])), could: sum(all.map((t) => t[name][1])) })).sort((a, b) => a.took / a.could - b.took / b.could);
    const few = roads.filter((r) => r.took < r.could * FEW);
    const shown = few.length ? few : roads.slice(0, 1);
    return shown.map((r) => ({ name: few.length ? 'too few take' : 'least taken road', value: `${r.name}: ${percent(r.took / r.could)}`, aim: `at least ${percent(FEW)}` }));
  }
}

/** How many wrecks happened in each place, as the number of the place on the lap. */
export type Places = Record<number, number>;

/** Counts wrecks, riders who are thrown off, and whoever falls into lava. All of those cost a life in a mode that has lives. */
export class Wrecks {
  readonly places: Places = {};
  /** Who lies in a wreck, or is out. */
  private readonly down = new Set<number>();

  constructor(private readonly race: Race) {}

  step(events: readonly RaceEvent[]): void {
    for (const e of events) {
      if (e.type === 'reset') this.down.delete(e.id);
      // Whoever is put out is thrown off as well, right after this. That is only for show, and no wreck.
      if (e.type === 'out') this.down.add(e.id);
      if (e.type !== 'thrown' && e.type !== 'lava') continue;
      const r = this.race.racers[e.id];
      // A rider who is thrown off into the lava is wrecked once. A wreck may also be what put them out in this very step.
      if (this.down.has(e.id) || !(racing(r) || r.outAt === this.race.time)) continue;
      this.down.add(e.id);
      const place = Math.floor(r.s / PLACE);
      this.places[place] = (this.places[place] ?? 0) + 1;
    }
  }

  /** `racers` is how many took part in each match. */
  static lines(all: readonly Places[], racers: number): Line[] {
    const total: Places = {};
    for (const places of all) for (const [at, n] of Object.entries(places)) total[+at] = (total[+at] ?? 0) + n;
    const n = sum(Object.values(total));
    const [worst, most] = Object.entries(total).reduce((a, b) => (b[1] > a[1] ? b : a), ['', 0]);
    return [
      { name: 'wrecks', value: all.length ? `${(mean(all.map((p) => sum(Object.values(p)))) / racers).toFixed(1)} for each racer` : 'none to count' },
      { name: 'worst place', value: n ? `${+worst * PLACE} to ${(+worst + 1) * PLACE} m along: ${share(most, n)} of all wrecks` : 'nobody was wrecked', aim: 'at most 20%' },
    ];
  }
}
