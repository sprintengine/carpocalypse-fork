import type { Race, Racer } from './race';
import { DERAIL, type Railway } from './railway';

/** Bots look at the train so many metres before the roads split, and take the bridge or the dip when it would be in their way. */
const LOOK = 45;
/** One bot in so many never looks. It is another one in every lap. */
const RECKLESS = 5;
/** Somebody needs this much room between the train and themselves, in metres of the rails, to choose the crossing, and to drive over it. */
const SPARE = { choose: 12, cross: 5 };
/** They stop so many metres before the rails, and look at how fast they have to go from `far` metres on. A tanker takes `long` metres to get over them. */
const STOP = { before: 17, far: 110, long: 26 };
/** After the crash they are careful from `before` metres before the crossing on. For the first `slides` seconds the cars still slide, and they go `slow`. Then they weave between them. */
const CRASH = { before: 95, slides: 9, slow: 9, weave: 15 };
/** They see a car that lies on the road from so far away, and leave so much room to the edge of the road when they pass it, in metres. */
const PASS = { far: 40, edge: 3.4 };

/** A crossing as a bot sees it: where the roads split before it, the number of that place and of the main road there, and how many roads there are. */
interface Fork { crossing: number; split: number; place: number; main: number; roads: number }

/** How bots live with the train. */
export class TrainWise {
  private readonly forks: Fork[];
  /** Which split each of them has looked at already, and in which lap. */
  private readonly looked: string[];

  constructor(private readonly race: Race, private readonly railway: Railway) {
    const { net, routes } = race.track;
    this.looked = race.racers.map(() => '');
    this.forks = railway.rail.crossings.map(({ s }, crossing) => {
      const main = routes.findIndex((r) => r.name.startsWith('main') && r.s0 < s && r.s1 > s);
      const { from } = net!.ways[main];
      const roads = net!.ways.filter((w) => w.from === from);
      return { crossing, split: routes[main].s0, place: Object.keys(net!.places).indexOf(from), main: roads.indexOf(net!.ways[main]), roads: roads.length };
    });
  }

  private reckless(r: Racer): boolean {
    return (r.id * 7 + Math.floor(r.progress / this.race.track.length) * 3) % RECKLESS === 0;
  }

  /** Runs in every step. Once before each split, they think about which road to take. */
  think(r: Racer): void {
    const { track, time } = this.race;
    for (const f of this.forks) {
      const gap = track.apart(r.s, f.split);
      if (gap < 0 || gap > LOOK) continue;
      const key = `${f.crossing} ${Math.floor(r.progress / track.length)}`;
      if (this.looked[r.id] === key) continue;
      this.looked[r.id] = key;
      if (this.reckless(r) || r.branchPick[f.place] !== f.main) continue;
      const comes = time + track.apart(r.s, this.railway.rail.crossings[f.crossing].s) / Math.max(18, r.vehicle.speed);
      if (![-1, 0, 1].some((late) => this.railway.shut(comes + late, f.crossing, SPARE.choose))) continue;
      const others = Array.from({ length: f.roads }, (_, i) => i).filter((i) => i !== f.main);
      r.branchPick[f.place] = others[(r.id + r.place) % others.length];
    }
  }

  /** The most speed that a bot should have now. They slow down so that they get to a shut crossing just when it opens. */
  most(r: Racer): number {
    const { race: { track, time }, railway } = this;
    if (!r.route.name.startsWith('main')) return Infinity;
    const { jumps, rail: { crossings } } = railway;
    const past = track.apart(crossings[0].s, r.s);
    if (jumps !== null && time > jumps && past > -CRASH.before && past < DERAIL.far) return time < jumps + CRASH.slides ? CRASH.slow : CRASH.weave;
    if (this.reckless(r)) return Infinity;
    const f = this.forks.find((q) => track.apart(q.split, r.s) > 0 && track.apart(r.s, crossings[q.crossing].s) > 0);
    if (!f) return Infinity;
    const gap = track.apart(r.s, crossings[f.crossing].s) - STOP.before;
    if (gap < 0 || gap > STOP.far) return Infinity;
    const v = Math.max(8, r.vehicle.speed);
    const shut = (t: number): boolean => railway.shut(time + t, f.crossing, SPARE.cross);
    // From the moment that their front gets there until all of them is over it.
    const blocked = (t: number): boolean => [0, 0.5, 1].some((k) => shut(t + (k * STOP.long) / v));
    let t = gap / v;
    if (!blocked(t)) return Infinity;
    while (t < 16 && blocked(t)) t += 0.1;
    return Math.max(1, gap / t);
  }

  /** The place across the road that a bot takes instead of the one that it wants. They weave between the cars that lie on the road. */
  lane(r: Racer, lane: number): number {
    const { jumps, cars } = this.railway;
    const { track, time } = this.race;
    if (jumps === null || time < jumps || !r.route.name.startsWith('main')) return lane;
    const { pos, fwd } = r.vehicle;
    let [near, to] = [PASS.far, lane];
    for (const c of cars) {
      const ahead = (c.x - pos.x) * fwd.x + (c.z - pos.z) * fwd.z;
      if (!c.off || ahead < -5 || ahead > near) continue;
      const { p } = track.locateOn(c.x, pos.y, c.z, r.s, r.route);
      const there = (c.z - p.z) * p.tx - (c.x - p.x) * p.tz;
      if (Math.abs(there) > p.half + 5) continue;
      [near, to] = [ahead, (there > 0 ? -1 : 1) * (p.half - PASS.edge)];
    }
    return to;
  }
}
