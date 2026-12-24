import type { Race, Racer } from './race';
import { add, dot, len, mul, sub, type V3 } from './vec';

/** What fills the boost: a long jump, a slide, passing somebody very closely, and ramming somebody. */
export type Way = 'air' | 'slide' | 'pass' | 'ram';

/** The boost that people earn. A full one lasts `seconds`, and everybody starts with a bit of it, so that they find the button. */
export const BURST = {
  seconds: 3, top: 1.22, start: 0.35,
  /** This much has to be there to begin, so that an empty one does not stutter. */
  least: 0.08,
};
/** How much of a full boost each thing earns: per second in the air, per metre of a slide, and at once for the others. */
const PAY = { air: 0.24, airMost: 0.5, slide: 0.008, pass: 0.15, ram: 0.25 };
/** Shorter ones happen all the time, and they earn nothing. Seconds in the air, and metres of a slide. */
const LEAST = { air: 0.65, slide: 12 };

/** What somebody did in the race, for the awards at the end: metres of the longest jump and slide, and how often the rest. */
export interface Feats {
  air: number;
  slide: number;
  ram: number;
  lava: number;
  thrown: number;
}
export type Feat = keyof Feats;
export interface Award {
  id: number;
  feat: Feat;
  n: number;
}
/** Fewer than this is nothing to talk about. */
const WORTH: Feats = { air: 25, slide: 20, ram: 2, lava: 1, thrown: 2 };

interface Doing {
  flight: { at: V3; since: number } | null;
  slide: number;
  /** For how long they have not been sliding. */
  still: number;
  hitAt: number;
}

/** Watches how everybody drives, pays them for driving boldly, and remembers the best of it. */
export class Style {
  readonly feats: Feats[];
  private readonly doing: Doing[];
  /** For every pair: how far the second one was ahead of the first, and when the first last passed or rammed them. */
  private readonly ahead: Float32Array;
  private readonly paidAt: Float32Array;

  constructor(private readonly race: Race) {
    const n = race.racers.length;
    this.feats = race.racers.map(() => ({ air: 0, slide: 0, ram: 0, lava: 0, thrown: 0 }));
    this.doing = race.racers.map(() => ({ flight: null, slide: 0, still: 0, hitAt: -9 }));
    this.ahead = new Float32Array(n * n);
    this.paidAt = new Float32Array(n * n).fill(-9);
  }

  /** They have been put somewhere else, so whatever they were doing does not count. */
  moved(r: Racer): void {
    Object.assign(this.doing[r.id], { flight: null, slide: 0 });
  }

  private pay(r: Racer, way: Way, much: number): void {
    // Everybody's own computer keeps count of their boost.
    if (r.remote) return;
    r.fuel = Math.min(1, r.fuel + much);
    this.race.events.push({ type: 'style', id: r.id, way });
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    const { racers, time } = this.race;
    const at = racers.map((r) => r.vehicle.pos);
    for (const r of racers) {
      if (time <= 0 || r.finishedAt !== null) continue;
      const v = r.vehicle;
      const d = this.doing[r.id];
      const well = v.crewed && !r.burn && v.up.y > 0.6;
      if (v.impact > 2.2) d.hitAt = time;
      this.fly(r, d, at[r.id], well);
      this.slide(r, d, well, dt);
      for (const o of racers) if (o !== r) this.meet(r, o, at[r.id], at[o.id], well);
    }
  }

  private fly(r: Racer, d: Doing, at: V3, well: boolean): void {
    const { time } = this.race;
    if (!r.vehicle.grounded) {
      d.flight ??= { at, since: time };
      return;
    }
    const { flight } = d;
    d.flight = null;
    if (!flight || !well || time - flight.since < LEAST.air) return;
    const f = this.feats[r.id];
    f.air = Math.max(f.air, Math.hypot(at.x - flight.at.x, at.z - flight.at.z));
    this.pay(r, 'air', Math.min(PAY.airMost, (time - flight.since) * PAY.air));
  }

  private slide(r: Racer, d: Doing, well: boolean, dt: number): void {
    const v = r.vehicle;
    const pace = len(v.expected);
    if (well && v.sliding > 0.4 && v.grounded >= 2 && pace > 11) {
      d.slide += pace * dt;
      d.still = 0;
      if (!r.remote && d.slide > LEAST.slide) r.fuel = Math.min(1, r.fuel + pace * dt * PAY.slide);
      return;
    }
    if (!d.slide || (well && (d.still += dt) < 0.3)) return;
    const f = this.feats[r.id];
    if (well) f.slide = Math.max(f.slide, d.slide);
    if (well && d.slide > LEAST.slide) this.pay(r, 'slide', LEAST.slide * PAY.slide);
    d.slide = 0;
  }

  private meet(r: Racer, o: Racer, a: V3, b: V3, well: boolean): void {
    const { time, racers } = this.race;
    const pair = r.id * racers.length + o.id;
    const [v, w] = [r.vehicle, o.vehicle];
    const way = sub(b, a);
    const along = dot(way, v.fwd);
    const was = this.ahead[pair];
    this.ahead[pair] = along;
    if (!well || Math.abs(way.y) > 2.5 || Math.abs(along) > 7 || time - this.paidAt[pair] < 3) return;
    const far = len(way);
    const closing = sub(v.expected, w.expected);
    if (v.impact > 3 && w.impact > 1.5 && far < v.spec.half.z + w.spec.half.z + 0.8) {
      // The one who drove into the other did the ramming.
      const dir = mul(way, 1 / far);
      if (dot(closing, dir) < 4 || dot(v.expected, dir) < -dot(w.expected, dir)) return;
      this.paidAt[pair] = time;
      this.feats[r.id].ram++;
      this.pay(r, 'ram', PAY.ram);
      return;
    }
    if (was <= 0 || was > 3 || along > 0 || !w.crewed || dot(closing, v.fwd) < 2) return;
    const side = len(sub(way, add(mul(v.fwd, along), mul(v.up, dot(way, v.up)))));
    if (side - v.spec.wheelX - w.spec.wheelX > 1.8 || time - Math.max(this.doing[r.id].hitAt, this.doing[o.id].hitAt) < 0.5) return;
    this.paidAt[pair] = time;
    this.pay(r, 'pass', PAY.pass);
  }

  /** Who did what best. With friends only the people count, because nobody cheers for a bot then. */
  awards(people: number): Award[] {
    const all = this.race.racers.filter((r) => people < 2 || r.id < people);
    return (Object.keys(WORTH) as Feat[]).flatMap((feat) => {
      const best = all.reduce((a, b) => (this.feats[b.id][feat] > this.feats[a.id][feat] ? b : a), all[0]);
      const n = best ? Math.round(this.feats[best.id][feat]) : 0;
      return n >= WORTH[feat] ? [{ id: best.id, feat, n }] : [];
    });
  }
}
