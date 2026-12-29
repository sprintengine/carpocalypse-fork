import type { Route, Sample, Track } from './track';

/** Bots count with about this speed where the road lets them, in m/s, and with bends that are so much faster than the road says. */
const PACE = { top: 36, bends: 1.1 };

const made = new WeakMap<Track, Quick>();

/** Knows how long each road takes, so that bots can tell a real shortcut from a road that only looks like one. */
export class Quick {
  /** For each way of a map that is made of ways: how many seconds it costs more than the fastest one from the same place, all the way to the finish. */
  private readonly loses = new Map<string, number>();
  /** For each branch: how many seconds it costs more than the main road beside it. Less than nothing is a gain. */
  readonly branches: number[];

  private constructor(track: Track) {
    this.branches = track.branches.map((b) => seconds(b.samples) - seconds(track.main.samples.filter((p) => p.s >= b.s0 && p.s <= b.s1)));
    const { net } = track;
    if (!net) return;
    const took = new Map(net.ways.map((w) => [w.name, seconds(track.routes.find((r: Route) => r.name === w.name)!.samples)]));
    // From the last place back to the first one, so that what comes after each way is known already.
    const left: Record<string, number> = {};
    for (const at of Object.keys(net.places).sort((a, b) => net.places[b] - net.places[a])) {
      const out = net.ways.filter((w) => w.from === at);
      // The way that closes a lap leads back to the first place.
      const all = out.map((w) => took.get(w.name)! + (net.places[w.to] > net.places[at] ? left[w.to] : 0));
      left[at] = out.length ? Math.min(...all) : 0;
      out.forEach((w, i) => this.loses.set(w.name, all[i] - left[at]));
    }
  }

  /** A server runs many races on one track, so they share it. */
  static of(track: Track): Quick {
    let q = made.get(track);
    if (!q) made.set(track, (q = new Quick(track)));
    return q;
  }

  way(name: string): number {
    return this.loses.get(name) ?? 0;
  }
}

/** How long a bot takes for a piece of road, about. */
const seconds = (road: Sample[]): number => road.reduce((t, p, i) => (i ? t + Math.max(0, p.d - road[i - 1].d) / Math.min(PACE.top * (p.top ?? 1), p.vmax * PACE.bends * Math.sqrt(p.grip ?? 1)) : 0), 0);
