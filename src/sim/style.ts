import { DAREDEVIL, RAM_PLATE, tossedOf } from './addons';
import { clamp } from './noise';
import { racing } from './out';
import type { Race, Racer } from './race';
import { sliding } from './slide';
import { EXIT } from './vehicle';
import { add, dot, len, mul, sub, type V3 } from './vec';

/** What fills the boost: a long jump, a slide, passing somebody very closely, ramming somebody, a bomb that hits, a special move that hits, a disaster that hits, a clean end of a slide, and a clean landing. */
export type Way = 'air' | 'slide' | 'pass' | 'ram' | 'bomb' | 'move' | 'strike' | 'exit' | 'landing';

/** The boost that people earn. What it does is part of each vehicle. Everybody starts with a bit of it, so that they find the button. */
export const BURST = {
  start: 0.35,
  /** This much has to be there to begin, so that an empty one does not stutter. */
  least: 0.08,
};
/** How much of a full boost each thing earns: per second in the air, per metre of a slide, and at once for the others. A clean end of a slide earns what it is worth, which the vehicle knows. */
const PAY = { air: 0.12, airMost: 0.3, slide: 0.006, slideMost: 0.25, pass: 0.1, ram: 0.2, bomb: 0.1, move: 0.1, strike: 0.1, landing: 0.03 };
/** What pays more with the engine of a daredevil. */
const BOLD: readonly Way[] = ['air', 'slide', 'pass', 'exit', 'landing'];
/** Shorter ones happen all the time, and they earn nothing. Seconds in the air, and metres of a slide. */
const LEAST = { air: 0.9, slide: 15 };
/** The back slips out in every hard bend. That earns nothing until the nose points further away from the way they go than the steering alone can turn it, as a sine. */
const ANGLE = 0.62;
/** A slide pays from the first to the second of these on, in radians a second that the way they go turns, and in full at so many metres a second. */
const BEND = [0.12, 0.35];
const FAST = 18;
/** Whoever rams somebody with the boost on hits this many times as hard, up to so many metres a second on top. */
const BLAST = { times: 2, most: 10, lift: 0.25 };

/** What somebody did in the race, for the awards at the end: metres of the longest jump and slide, and how often the rest. */
export interface Feats {
  air: number;
  slide: number;
  ram: number;
  bomb: number;
  move: number;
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
const WORTH: Feats = { air: 25, slide: 20, ram: 2, bomb: 2, move: 2, lava: 1, thrown: 5 };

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
    this.feats = race.racers.map(() => ({ air: 0, slide: 0, ram: 0, bomb: 0, move: 0, lava: 0, thrown: 0 }));
    this.doing = race.racers.map(() => ({ flight: null, slide: 0, still: 0, hitAt: -9 }));
    this.ahead = new Float32Array(n * n);
    this.paidAt = new Float32Array(n * n).fill(-9);
  }

  /** They have been put somewhere else, so whatever they were doing does not count. */
  moved(r: Racer): void {
    Object.assign(this.doing[r.id], { flight: null, slide: 0 });
    // Nobody has passed them, and they have passed nobody.
    const n = this.race.racers.length;
    for (let o = 0; o < n; o++) this.ahead[r.id * n + o] = this.ahead[o * n + r.id] = 0;
  }

  private pay(r: Racer, way: Way, much: number): void {
    // Everybody's own computer keeps count of their boost.
    if (r.remote) return;
    const { fit, heat } = r.vehicle;
    // An engine that ran without any boost has to cool down first.
    if (heat) much = 0;
    if (fit.engine === 'daredevil' && BOLD.includes(way)) much *= DAREDEVIL.pays;
    r.fuel = Math.min(1, r.fuel + much);
    this.race.events.push({ type: 'style', id: r.id, way });
  }

  /** Somebody drove over the bomb of this racer. */
  bombed(r: Racer): void {
    if (!racing(r)) return;
    this.feats[r.id].bomb++;
    this.pay(r, 'bomb', PAY.bomb);
  }

  /** The special move of this racer hit somebody, or their disaster did. */
  struck(r: Racer, way: 'move' | 'strike'): void {
    if (!racing(r)) return;
    this.feats[r.id].move++;
    this.pay(r, way, PAY[way]);
  }

  /**
   * Runs right after the physics, while everybody still knows how fast they were before a collision. Whoever is rammed by
   * somebody with the boost on is thrown away twice as hard, and the one who did it hardly slows down. A plate on the nose makes any ram harder.
   */
  blast(): void {
    const { racers } = this.race;
    for (const r of racers) {
      const v = r.vehicle;
      const hits = (v.lit ? BLAST.times : 1) * (v.fit.body === 'ram' ? RAM_PLATE.hits : 1);
      if (hits === 1 || v.impact < 1.5) continue;
      for (const o of racers) {
        const w = o.vehicle;
        if (o === r || w.impact < 1.5 || this.race.mates(r, o)) continue;
        const way = sub(w.pos, v.pos);
        const far = len(way);
        if (far > v.spec.half.z + w.spec.half.z + 0.8) continue;
        const dir = mul(way, 1 / far);
        if (dot(sub(v.expected, w.expected), dir) < 3 || dot(v.expected, dir) < -dot(w.expected, dir)) continue;
        const now = w.body.linvel();
        const more = Math.min(BLAST.most, Math.max(0, dot(sub(now, w.expected), dir)) * (hits - 1)) * tossedOf(w.fit);
        w.body.setLinvel(add(now, add(mul(dir, more), { x: 0, y: more * BLAST.lift, z: 0 })), true);
        w.impact += more;
        if (!v.lit) continue;
        const mine = v.body.linvel();
        v.body.setLinvel(add(mine, mul(sub(v.expected, mine), 0.6)), true);
      }
    }
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    const { racers, time } = this.race;
    const at = racers.map((r) => r.vehicle.pos);
    for (const r of racers) {
      if (time <= 0 || !racing(r)) continue;
      const v = r.vehicle;
      const d = this.doing[r.id];
      const well = v.crewed && !r.burn && v.up.y > 0.6;
      if (v.impact > 2.2) d.hitAt = time;
      this.fly(r, d, at[r.id], well);
      this.slide(r, d, well, dt);
      if (well) this.earn(r, dt);
      // The jets of a bike land it cleanly without any skill, so that is not worth anything either.
      if (well && v.won && !(v.won === 'landing' && v.kind === 'bike' && r.used < 3)) this.pay(r, v.won, v.won === 'exit' ? v.gain : PAY[v.won]);
      // Nobody earns anything by bumping into their own team.
      for (const o of racers) if (this.race.foes(r, o)) this.meet(r, o, at[r.id], at[o.id], well);
    }
  }

  private fly(r: Racer, d: Doing, at: V3, well: boolean): void {
    const { time } = this.race;
    if (!r.vehicle.grounded) {
      // The jets of a bike do the work, so that jump earns nothing.
      if (r.vehicle.jet) d.flight = { at, since: Infinity };
      d.flight ??= { at, since: time };
      return;
    }
    const { flight } = d;
    d.flight = null;
    // A heavy car comes down sooner, so its time counts for more, and the same jump pays the same.
    const long = flight ? (time - flight.since) * r.vehicle.weight.fall : 0;
    if (!flight || !well || long < LEAST.air) return;
    const f = this.feats[r.id];
    f.air = Math.max(f.air, Math.hypot(at.x - flight.at.x, at.z - flight.at.z));
    this.pay(r, 'air', Math.min(PAY.airMost, long * PAY.air));
  }

  /** A slide on the gas round a bend fills the boost while it lasts. Weaving down a straight does not. */
  private earn(r: Racer, dt: number): void {
    const v = r.vehicle;
    const { pays } = v.slide;
    if (!pays || !(v.pro || v.ride) || r.remote || v.heat || v.lit || v.grounded < 2 || !r.controls.throttle || r.controls.brake) return;
    const pace = Math.hypot(v.expected.x, v.expected.z);
    const round = clamp((v.bending * Math.sign(v.askew) - BEND[0]) / (BEND[1] - BEND[0]), 0, 1);
    const much = pays * sliding(v.askew, pace) * round * clamp(pace / FAST, 0, 1) * (v.fit.engine === 'daredevil' ? DAREDEVIL.pays : 1) * dt;
    r.drifted += much;
    r.fuel = Math.min(1, r.fuel + much);
  }

  private slide(r: Racer, d: Doing, well: boolean, dt: number): void {
    const v = r.vehicle;
    const pace = len(v.expected);
    const askew = pace > 11 ? len(sub(v.expected, mul(v.fwd, dot(v.expected, v.fwd)))) / pace : 0;
    if (well && v.sliding > 0.4 && v.grounded >= 2 && askew > ANGLE) {
      d.slide += pace * dt;
      d.still = 0;
      return;
    }
    if (!d.slide || (well && (d.still += dt) < 0.3)) return;
    const f = this.feats[r.id];
    if (well) f.slide = Math.max(f.slide, d.slide);
    if (well && d.slide > LEAST.slide && Math.abs(v.bent) > EXIT.bend) this.pay(r, 'slide', Math.min(PAY.slideMost, d.slide * PAY.slide));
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
    if (was <= 0 || was > 3 || along > 0 || !w.crewed || v.ghost || w.ghost || dot(closing, v.fwd) < 2) return;
    const side = len(sub(way, add(mul(v.fwd, along), mul(v.up, dot(way, v.up)))));
    if (side - v.spec.wheelX - w.spec.wheelX > 1.8 || time - Math.max(this.doing[r.id].hitAt, this.doing[o.id].hitAt) < 0.5) return;
    this.paidAt[pair] = time;
    this.pay(r, 'pass', PAY.pass);
  }

  /** Who did what best. With friends only the people count, because nobody cheers for a bot then. */
  awards(people: number, late: ReadonlySet<number> = new Set()): Award[] {
    const all = this.race.racers.filter((r) => r !== this.race.phantom?.racer && (people + late.size < 2 || r.id < people || late.has(r.id)));
    return (Object.keys(WORTH) as Feat[]).flatMap((feat) => {
      const best = all.reduce((a, b) => (this.feats[b.id][feat] > this.feats[a.id][feat] ? b : a), all[0]);
      const n = best ? Math.round(this.feats[best.id][feat]) : 0;
      return n >= WORTH[feat] ? [{ id: best.id, feat, n }] : [];
    });
  }
}
