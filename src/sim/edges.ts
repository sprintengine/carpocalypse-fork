import { clamp } from './noise';
import { buildProps, shapeOf } from './props';
import type { Route, Sample, Track } from './track';

/** What it is worth to push somebody off the road here: to the left and to the right, each from 0 to 1. */
export type Peril = [left: number, right: number];

/** How far beside the road they look, in metres. */
const LOOK = [2.5, 5, 8];
/** Rocks and trunks are kept in squares of this size. */
const CELL = 4;
/** A fall of so many metres is as bad as it gets, and one of less than `least` is only a bump. */
const FALL = { least: 1.5, deep: 6 };
/** Hitting something solid stops a race for less time than a fall. */
const SOLID = 0.6;

const made = new WeakMap<Track, Edges>();

/** Knows what lies beside each road. The bots use it to choose where to push somebody, and from which side. */
export class Edges {
  private readonly known = new Map<Sample, Peril>();
  private readonly solid = new Set<string>();

  private constructor(private readonly track: Track) {
    for (const p of buildProps(track)) {
      const { solid } = shapeOf(track, p.kind);
      if (solid !== 'no' && solid !== 'breaks') this.solid.add(this.cell(p.x, p.z));
    }
  }

  /** A server runs many races on one track, so they share it. */
  static of(track: Track): Edges {
    let e = made.get(track);
    if (!e) made.set(track, (e = new Edges(track)));
    return e;
  }

  private cell(x: number, z: number): string {
    return `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
  }

  at(route: Route, s: number): Peril {
    const p = this.track.sampleAt(route, s);
    let peril = this.known.get(p);
    if (!peril) this.known.set(p, (peril = [this.look(p, -1), this.look(p, 1)]));
    return peril;
  }

  private look(p: Sample, side: 1 | -1): number {
    const { track } = this;
    if (p.deck) {
      if (p.guard === 'both' || p.guard === (side < 0 ? 'left' : 'right')) return 0;
      const rails = track.decks.find((d) => d.samples.includes(p))?.rails ?? true;
      return rails === true || rails === (side < 0 ? 'left' : 'right') ? 0 : 1;
    }
    let worst = 0;
    for (const far of LOOK) {
      const lane = (p.half + far) * side;
      const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
      const floor = track.heightAt(x, z);
      // A wall keeps them on the road, but it hurts.
      if (floor > p.y + 2.5) return Math.max(worst, SOLID * 0.6);
      if (track.lavaAt(x, z) > floor) return 1;
      worst = Math.max(worst, clamp((p.y - floor - FALL.least) / (FALL.deep - FALL.least), 0, 1), this.solid.has(this.cell(x, z)) ? SOLID : 0);
    }
    return worst;
  }
}
