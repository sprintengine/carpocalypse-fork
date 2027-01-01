import { between } from './cast';
import type RAPIER from '@dimforge/rapier3d-compat';
import { MAGNET } from './addons';
import { onWheel } from './bigwheel';
import { buildBoosts } from './boosts';
import { FLAT_OUT } from './calamity';
import { fairClear } from './fair';
import { canyon } from './maps/canyon';
import { jungle } from './maps/jungle';
import { snowpark } from './maps/snowpark';
import { lerp, rng } from './noise';
import { racing } from './out';
import { railClear } from './railway';
import { roofed } from './roofs';
import type { Moving, Race, Racer } from './race';
import type { Route, Sample, Track } from './track';
import { add, dot, len, mul, norm, sub, v3, type V3 } from './vec';
import { G_WORLD } from './vehicle';

/** A `charge` fills up the special move at once. A `doom` lets somebody call down a disaster on whoever leads. A `gold` fills their boost and makes it golden until they have used a full one. A `bomb` is one bomb, for whoever has none. */
export type Pickup = 'charge' | 'doom' | 'gold' | 'bomb';

/** Something that hangs over the road until somebody drives through it. */
export interface Place { what: Pickup; route: Route; s: number; lane: number; x: number; y: number; z: number }

/**
 * How many metres of the race there are between two of them, how many seconds one is away after somebody took it, and from
 * when on there are any. On a one-way map everybody passes only once, so there they come more often.
 */
export const PICKUP: Record<Pickup, { every: number; again: number; from: number }> = {
  charge: { every: 380, again: 7, from: 0 },
  doom: { every: 1100, again: 40, from: 20 },
  gold: { every: 1000, again: 15, from: 8 },
  // As late as BOMB.from, so that whoever takes one can drop it at once.
  bomb: { every: 1000, again: 30, from: 15 },
};
/** How far from its middle somebody still gets it, besides half the width of the vehicle, and how far above or below. */
const REACH = { wide: 1.5, high: 3.5 };

/**
 * A disaster comes down `lead` seconds after the call, just ahead of whoever it is for. They have to be `gap` metres in
 * front of whoever calls it, so that it is over when that one gets there. Each piece falls for `falls` seconds, lies there for
 * `lies`, and there are `rest` seconds between the end of one disaster and the next call.
 */
export const DOOM = { lead: 2.6, gap: 55, falls: 1.25, lies: 1, early: 0.3, after: 1.6, rest: 6, pieces: 8, apart: 7 };
/** How much of the free side a vehicle needs, from its middle to either side. */
const ROOM = 1.6;
/** How much further the blow of a landing reaches than the piece itself, and how much room there has to be between a piece and the free lane for that. */
const BLOW = 0.9;
const BESIDE = BLOW + 1.6;
/** Nobody can call down a disaster on somebody who has less than this to go, in metres, or it would come down behind the finish. */
const LAST = 260;
/** Whoever takes one needs a few seconds until they can call it, and the leader drives on meanwhile. */
const SOON = 300;
/** A road that is narrower than this, from its middle to its edge, has no room for a piece and a car beside it. */
const NARROW = 3.4;
/** What is left of their speed, and how fast it throws a jeep up. */
const HIT = { keep: 0.3, up: 4.5, side: 2.5 };
/** For so long a page goes on asking the server for it after somebody has pressed the button, in seconds. */
const ASKS = 1;
/** Bots leave a leader alone who had one less than so many seconds ago. */
const MERCY = { carnage: 50, easy: 90 };

export type Theme = 'rocks' | 'logs' | 'snow' | 'lava';
/** How big a piece is, and half of how long it is besides that. How high it comes from, and from how far beside the road. */
const PIECE: Record<Theme, { r: number; long: number; high: number; side: number }> = {
  rocks: { r: 1.7, long: 0, high: 30, side: 26 },
  logs: { r: 0.8, long: 2.4, high: 26, side: 22 },
  snow: { r: 2, long: 0, high: 24, side: 32 },
  lava: { r: 1.5, long: 0, high: 80, side: 14 },
};
/** What comes down fits the map. */
export const themeOf = (track: Track): Theme => (track.map === snowpark ? 'snow' : track.map === jungle ? 'logs' : track.map === canyon || !track.map.lava ? 'rocks' : 'lava');

/** Everything that the computers have to agree on. The rest follows from it. */
export interface Call {
  n: number;
  /** Who called it, and when. */
  by: number;
  since: number;
  /** Where the leader was: the number of the road, and the place on the lap. */
  route: number;
  s: number;
  /** How many metres further on it comes down, and how fast the leader is thought to go there. */
  far: number;
  pace: number;
  /** The half of the road that stays free: 1 is the right one, and -1 the left one. It is the one where the leader is not. */
  open: number;
}
export interface Piece {
  /** Where it lands, and the way from there to where it comes from. */
  to: V3;
  from: V3;
  /** The line through its middle. It is nothing for whatever is round. */
  along: V3;
  hit: number;
  /** The lane that stays free beside it. */
  free: number;
  p: Sample;
}
/** When somebody last took one of the things on the road, and who that was. */
export interface Taken { at: number | null; by: number }
/** What the server tells about all this. */
export interface PickupNews { taken: Taken[]; call: Call | null }

const known = new WeakMap<Track, Place[]>();

/** Finds good places by itself, so that a new map needs nothing for this: straight and solid road, away from leaps, splits, strips and trees. */
export function placesOf(track: Track): Place[] {
  const old = known.get(track);
  if (old) return old;
  const boosts = buildBoosts(track);
  const out: Place[] = [];
  const good = (route: Route, i: number): boolean => {
    const p = route.samples[i];
    if (p.half < 4 || p.vmax < 18) return false;
    const at = (metres: number): Sample | undefined => {
      const k = i + Math.round(metres / route.step);
      return route.samples[route.closed ? (k + route.samples.length) % route.samples.length : k];
    };
    for (let d = -20; d <= 30; d += 5) if (!at(d)?.solid) return false;
    if (Math.abs(track.apart(track.startS, p.s)) < 80 || (!track.round && track.length - p.s < 80)) return false;
    if (route.posts?.some((q) => Math.abs(track.apart(q.s, p.s)) < 30)) return false;
    if (!track.net && track.branches.some((b) => !b.start && [b.s0, b.s1].some((s) => Math.abs(track.apart(s, p.s)) < 45))) return false;
    // Those that are there already lie beside the middle of the road, and so will this one.
    return boosts.every((b) => Math.hypot(b.x - p.x, b.z - p.z) > 35) && out.every((b) => Math.hypot(b.x - p.x, b.z - p.z) > 42);
  };
  const lay = (what: Pickup, s: number, n: number): void => {
    // Near the end of a one-way map nobody could use a disaster any more.
    const last = track.length - (what === 'doom' && !track.round ? LAST + SOON + 160 : 0);
    const on = track.net ? track.routes.filter((r) => !r.start && s >= r.s0 && s <= r.s1) : [track.main];
    // Where the road splits they lie on one of the ways, and not always on the same one. Nobody comes back to a road from the start.
    for (let k = 0; k < on.length; k++) {
      const route = on[(n + k) % on.length];
      const mid = route.samples.reduce((a, p, i) => (Math.abs(p.s - s) < Math.abs(route.samples[a].s - s) ? i : a), 0);
      for (let d = 0; d < 110; d += route.step) for (const way of [1, -1]) {
        const j = mid + way * Math.round(d / route.step);
        const i = route.closed ? (j + route.samples.length) % route.samples.length : j;
        if (!route.samples[i] || route.samples[i].s > last || !good(route, i)) continue;
        const p = route.samples[i];
        const lane = (n % 2 ? 1 : -1) * Math.min(p.half * 0.5, p.half - 2.4);
        const [x, z] = [p.x - p.tz * lane, p.z + p.tx * lane];
        if (track.map.fair && (onWheel(x, z, 4) || !fairClear(track.map.fair, x, z))) continue;
        if (track.map.rail && !railClear(x, z)) continue;
        out.push({ what, route, s: p.s, lane, x, y: track.roadY(p, x, z), z });
        return;
      }
    }
  };
  // The rarer ones choose first.
  for (const what of ['doom', 'gold', 'charge', 'bomb'] as const) {
    const n = Math.max(1, Math.round((track.length / PICKUP[what].every) * (track.round ? 1 : 1.5)));
    for (let i = 0; i < n; i++) lay(what, ((i + 0.55) / n) * track.length, i + (what === 'charge' ? 0 : 1));
  }
  known.set(track, out);
  return out;
}

/** All the roads that somebody can be on who drives on for so many metres from here. */
function onwards(track: Track, route: Route, s: number, metres: number): Sample[] {
  const found: Sample[] = [];
  const put = (p: Sample): void => {
    if (!found.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 9)) found.push(p);
  };
  if (track.net) {
    const go = (r: Route, d: number, deep: number): void => {
      const over = d - track.lengthOf(r);
      if (over > 0 && r.next?.length && deep < 6) for (const q of r.next) go(q, over, deep + 1);
      else put(r.samples[Math.max(0, Math.min(r.samples.length - 1, Math.round(d / r.step)))]);
    };
    go(route, track.ahead(route, s, 0, []).d + metres, 0);
    return found;
  }
  if (route !== track.main && s + metres < route.s1) return [track.sampleAt(route, s + metres)];
  const p = track.sampleAt(track.main, (s + metres) % track.length);
  put(p);
  for (const b of track.branches) if (p.s > b.s0 && p.s < b.s1 && track.apart(s, b.s0) > 0) put(track.sampleAt(b, p.s));
  return found;
}

/** Where a piece is so many seconds after the call. */
export function pieceAt(q: Piece, t: number): V3 | null {
  const u = (q.hit - t) / DOOM.falls;
  if (u > 1 || t > q.hit + DOOM.lies) return null;
  return u <= 0 ? q.to : add(q.to, v3(q.from.x * u, q.from.y * u * (1.6 - 0.6 * u), q.from.z * u));
}

/** A disaster that is on its way. */
export interface Strike extends Call {
  pieces: Piece[];
  /** Everybody whom it has hit, as far as this computer knows. Nobody is hit twice. */
  hits: Set<number>;
  /** The pieces that have broken on somebody. */
  broken: Set<number>;
  end: number;
}

/**
 * The things that anybody can pick up in a race. Only one of them gets each. The computer that judges the race decides who that is, and
 * when a disaster begins, and the others are told. As with everything else, each computer only pushes the vehicles that it drives.
 */
export class Pickups {
  readonly places: Place[];
  readonly theme: Theme;
  readonly taken: Taken[];
  strike: Strike | null = null;
  private count = 0;
  /** Whether there was a place for one ahead of the leader the last time that somebody looked. */
  private looked: { id: number; at: number; fits: boolean } | null = null;
  /** When the newest call was, so that late news of it does not begin it again. */
  private calledAt = -Infinity;
  /** When the last disaster was over, and when each racer last had one come down on them. */
  private overAt = -Infinity;
  private readonly meantAt: number[] = [];
  private readonly gotAt: number[] = [];

  private constructor(private readonly R: typeof RAPIER, private readonly race: Race) {
    this.places = placesOf(race.track);
    this.theme = themeOf(race.track);
    this.taken = this.places.map(() => ({ at: null, by: -1 }));
  }

  /** There are none on an arena, where nobody leads. A game on a road says for itself whether it has any. */
  static of(R: typeof RAPIER, race: Race): Pickups | null {
    return Pickups.on(race) ? new Pickups(R, race) : null;
  }

  /** Whether there are any in this game. */
  static on(race: Race): boolean {
    return race.mode === 'race' || (!race.contest && !!race.rules?.pickups);
  }

  /** Whether it is there now. */
  up(i: number): boolean {
    const { at } = this.taken[i];
    const { again, from } = PICKUP[this.places[i].what];
    return at === null ? this.race.time > from : this.race.time - at > again;
  }

  private fit(r: Racer): boolean {
    return r.vehicle.crewed && !r.burn && !r.wait && racing(r);
  }

  /** Whether this one could pick it up now. Whoever is in first place gets nothing, so that they do not get away from the others. Nobody can take a disaster who is so close to the front that there is nobody to call it on, or when the race is nearly over. */
  mayTake(r: Racer, what: Pickup): boolean {
    const { standings, rules } = this.race;
    if (!this.fit(r) || (rules ? rules.leads(r) : standings[0] === r && standings.length > 1)) return false;
    if (what === 'bomb') return !r.armed && r.vehicle.fit.body !== 'jack';
    if (what !== 'doom') return true;
    const lead = standings.find(racing);
    return !r.holds && !!lead && lead.progress - r.progress > DOOM.gap && this.left(lead) > LAST + SOON;
  }

  /** Whom a disaster would be for: whoever leads, or the next one when that one is down already. */
  target(r: Racer): Racer | null {
    const o = this.race.standings.find((q) => this.fit(q) && !this.race.mates(r, q));
    return o && o !== r && o.progress - r.progress > DOOM.gap ? o : null;
  }

  /** Whether somebody could call down a disaster now, or is waiting for the answer. The button belongs to it for as long as that. */
  ready(r: Racer): boolean {
    return r.holds && (!!r.calls || this.free(r));
  }

  /** Whether there is a place for it ahead of somebody. A narrow shortcut can be too long to wait for its end. It looks again a few times per second. */
  private fits(r: Racer, o: Racer): boolean {
    const { time } = this.race;
    if (this.looked?.id !== o.id || time - this.looked.at > 0.2 || time < this.looked.at) this.looked = { id: o.id, at: time, fits: !!this.seek(r, o) };
    return this.looked.fits;
  }

  /** Whether nothing stands in the way of a disaster now. */
  private free(r: Racer): boolean {
    const { race } = this;
    if (!r.holds || !this.fit(r) || this.strike || race.time - this.overAt < DOOM.rest) return false;
    const o = this.target(r);
    // It must not come down behind the finish. The map also has one of its own, and two at once would be too much.
    return !!o && this.left(o) > LAST && !race.calamity?.looms(o) && this.fits(r, o);
  }

  /** How far somebody still has to go, in metres. */
  private left(r: Racer): number {
    return this.race.goal - r.progress;
  }

  /** Somebody asks for it. */
  call(r: Racer): void {
    if (!r.calls && this.ready(r)) r.calls = ASKS;
  }

  /** Begins it. Where there is no place for it at all, they keep it and it is tried again a moment later. */
  private begin(r: Racer): void {
    const { time, racers } = this.race;
    const o = this.target(r);
    const best = o && this.seek(r, o);
    if (!best) return;
    Object.assign(r, { holds: false, calls: 0 });
    this.meantAt[o.id] = time;
    this.start(best.call, best.pieces);
    this.race.events.push({ type: 'strike', id: r.id, at: racers[o.id].vehicle.pos });
  }

  /** Works out where it has to come down so that it meets `o`, or null where there is no place for it. */
  private seek(r: Racer, o: Racer): { call: Call; pieces: Piece[] } | null {
    const { track, time } = this.race;
    const { spec, speed, pos } = o.vehicle;
    const here = onwards(track, o.route, o.s, 0)[0];
    const across = (pos.z - here.z) * here.tx - (pos.x - here.x) * here.tz;
    const [gain, bends] = this.race.real ? FLAT_OUT : [3, 1.05];
    let [v, t, far] = [Math.max(12, speed), 0, 0];
    while (t < DOOM.lead) {
      const p = onwards(track, o.route, o.s, far)[0];
      v = Math.min(Math.sqrt(v * v + 2 * gain * 4), Math.max(v * 0.97, spec.vmax), Math.max(12, p.vmax * bends));
      far += 4;
      t += 4 / v;
    }
    const call: Call = { n: (this.count + 1) % 256, by: r.id, since: time, route: track.routes.indexOf(o.route), s: Math.fround(o.s), far, pace: Math.fround(far / t), open: across > 0 ? -1 : 1 };
    // These numbers are as exact as what the others get to hear.
    // Over a gap, or below a roof, it comes down a little later.
    let best: { call: Call; pieces: Piece[] } | null = null;
    for (let more = 0; more < 150 && far + more + DOOM.pieces * DOOM.apart < this.left(o); more += 10) {
      const tried = { ...call, far: far + more };
      const pieces = this.plan(tried);
      if (pieces.length > (best?.pieces.length ?? DOOM.pieces / 2 - 1)) best = { call: tried, pieces };
      if (pieces.length >= DOOM.pieces - 1) break;
    }
    return best;
  }

  private start(call: Call, pieces = this.plan(call)): void {
    this.count = call.n;
    this.calledAt = call.since;
    this.strike = { ...call, pieces, hits: new Set(), broken: new Set(), end: Math.max(DOOM.lead, ...pieces.map((q) => q.hit)) + DOOM.lies + DOOM.after };
  }

  /** Where every piece of a disaster lands, and when. It walks along the road with the leader, and leaves one side of the road free. */
  private plan({ n, route, s, far, pace, open }: Call): Piece[] {
    const { track } = this.race;
    const from = track.routes[route];
    if (!from) return [];
    const { r, high, side: wide, long } = PIECE[this.theme];
    const rand = rng(n * 7919 + Math.round(s));
    const out: Piece[] = [];
    for (let i = 0; i < DOOM.pieces; i++) {
      const x = (i - 1) * DOOM.apart;
      const [a, b, c, late] = [rand(), rand(), rand(), rand()];
      for (const p of onwards(track, from, s, far + x)) {
        if (!p.solid || p.half < NARROW) continue;
        const right = v3(-p.tz, 0, p.tx);
        // From the middle of the road to the closed side, one after the other. On a narrow road they stay further out, so that there is room beside them.
        const free = p.half - ROOM;
        const inner = Math.min(p.half * 0.05, free - r - long - BESIDE);
        const lane = open * Math.min(inner, lerp(inner, -p.half * 0.8, (i % 3) / 2) + (a - 0.5) * p.half * 0.15);
        const to = add(v3(p.x, 0, p.z), mul(right, lane));
        to.y = track.roadY(p, to.x, to.z) + r * 0.65;
        if (this.covered(to)) continue;
        // Rocks, trees and snow come down the slope beside the road.
        const height = (d: number): number => track.heightAt(p.x + right.x * d, p.z + right.z * d);
        const slope = this.theme === 'lava' ? open : height(28) + height(40) >= height(-28) + height(-40) ? 1 : -1;
        const way = add(mul(right, slope * wide * (0.8 + b * 0.4)), v3(p.tx * (c - 0.3) * 14, high * (0.85 + b * 0.3), p.tz * (c - 0.3) * 14));
        const turn = (c - 0.5) * 0.7;
        const along = long ? mul(norm(add(right, v3(p.tx * turn, 0, p.tz * turn))), long) : v3();
        out.push({ to, from: way, along, hit: DOOM.lead - DOOM.early + (x + far - pace * DOOM.lead) / pace + late * 0.12, free: open * free, p });
      }
    }
    return out;
  }

  /** Whether there is a roof or a bridge over a place. */
  private covered(at: V3): boolean {
    return roofed(this.race.track.map, at.x, at.z) || !!this.race.world.castRay(new this.R.Ray(add(at, v3(0, 2.2, 0)), v3(0, 1, 0)), 22, true, undefined, (0x0008 << 16) | (G_WORLD >>> 16));
  }

  /** How long ago the call was. */
  get age(): number {
    return this.strike ? this.race.time - this.strike.since : -1;
  }

  /** Runs after every physics step, and before the special moves, because the two share a button. */
  step(dt: number): void {
    const { race } = this;
    for (const r of race.racers) {
      if (!r.holds) r.calls = 0;
      if (r.controls.move && !r.remote && !r.bot && this.ready(r)) {
        // Pressing it again while the server has not answered yet must not use up the special move.
        r.controls.move = false;
        r.calls ||= ASKS;
      }
      if (r.calls && race.judge && this.free(r)) this.begin(r);
      r.calls = Math.max(0, r.calls - dt);
    }
    if (race.judge) this.hand();
    if (this.strike) this.fall(this.strike);
  }

  /** Gives everything that is there to whoever is nearest to it. */
  private hand(): void {
    this.places.forEach((q, i) => {
      if (!this.up(i)) return;
      let [who, least]: [Racer | null, number] = [null, Infinity];
      for (const r of this.race.racers) {
        const { pos, fwd, spec } = r.vehicle;
        if (Math.abs(pos.x - q.x) > 6 || Math.abs(pos.z - q.z) > 6 || Math.abs(pos.y - q.y) > REACH.high) continue;
        const [dx, dz] = [q.x - pos.x, q.z - pos.z];
        const [along, side] = [Math.abs(dx * fwd.x + dz * fwd.z), Math.abs(dx * -fwd.z + dz * fwd.x)];
        if (along > spec.half.z + 0.5 || side > spec.half.x + REACH.wide * (r.vehicle.fit.body === 'magnet' ? MAGNET.reach : 1) || !this.mayTake(r, q.what)) continue;
        const far = Math.hypot(dx, dz);
        if (far < least) [who, least] = [r, far];
      }
      if (!who) return;
      this.taken[i] = { at: this.race.time, by: who.id };
      this.give(who, i);
    });
  }

  private give(r: Racer, i: number): void {
    const { what } = this.places[i];
    if (what === 'charge') {
      r.charge = 1;
      this.filled(r, (r.fills + 1) % 16);
    } else if (what === 'gold') r.fuel = r.gold = 1;
    else if (what === 'bomb') r.armed = true;
    else r.holds = true;
    this.tell(r, i);
  }

  /** They have had so many refills now. Only one can wait to be used, so the oldest ones are let go. With more than seven in between nobody could tell which of two counts is the newer one. */
  private filled(r: Racer, fills: number): void {
    const seen = (fills - r.seen + 16) % 16 > 7 ? (fills + 9) % 16 : r.seen;
    Object.assign(r, { fills, seen, late: false });
  }

  private tell(r: Racer, i: number): void {
    const { what, x, y, z } = this.places[i];
    if (what === 'doom') this.gotAt[r.id] = this.race.time;
    this.race.events.push({ type: 'pickup', id: r.id, what, at: v3(x, y + 1.3, z) });
  }

  private fall(s: Strike): void {
    const { race } = this;
    const t = this.age;
    if (t > s.end) {
      this.overAt = s.since + s.end;
      this.strike = null;
      return;
    }
    const { r: size } = PIECE[this.theme];
    s.pieces.forEach((q, i) => {
      const at = s.broken.has(i) ? null : pieceAt(q, t);
      if (!at || at.y > q.to.y + 9) return;
      for (const r of race.racers) {
        // Whoever called it drives through what is left of it.
        if (r.id === s.by || race.mates(race.racers[s.by], r) || s.hits.has(r.id) || !this.fit(r)) continue;
        const v = r.vehicle;
        if (Math.abs(v.pos.x - at.x) > 9 || Math.abs(v.pos.z - at.z) > 9) continue;
        // The blow of the landing reaches a little further than the thing itself.
        const reach = size + v.spec.half.x + (t > q.hit && t < q.hit + 0.2 ? BLOW : 0.1);
        const near = [0, 1, -1].map((k) => add(v.pos, mul(v.fwd, k * (v.spec.half.z - v.spec.half.x)))).find((p) => len(sub(p, this.nearest(at, q.along, p))) < reach);
        if (!near) continue;
        s.hits.add(r.id);
        s.broken.add(i);
        this.hit(r, race.racers[s.by], at);
        return;
      }
    });
  }

  private nearest(at: V3, along: V3, p: V3): V3 {
    const l = dot(along, along);
    return l ? add(at, mul(along, Math.max(-1, Math.min(1, dot(sub(p, at), along) / l)))) : at;
  }

  /** It takes most of their speed, and leaves the vehicle whole. Every computer sees it, and only their own one moves them. */
  private hit(r: Racer, by: Racer, at: V3): void {
    this.race.events.push({ type: 'crushed', id: r.id, by: by.id, at });
    this.race.praise(by, 'strike');
    this.race.bounty?.wrong(r, by);
    if (r.remote) return;
    this.race.feuds.wrong(r, by, 0.5);
    const { body, pos, spec } = r.vehicle;
    const light = Math.min(1.15, Math.max(0.8, (1400 / spec.mass) ** 0.3));
    const out = norm(v3(pos.x - at.x, 0, pos.z - at.z));
    const now = body.linvel();
    body.setLinvel(v3(now.x * HIT.keep + out.x * HIT.side, Math.max(0, now.y) + HIT.up * light, now.z * HIT.keep + out.z * HIT.side), true);
    body.setAngvel(add(body.angvel(), v3(0, (r.id % 2 ? 1 : -1) * 1.1, 0)), true);
  }

  /** Whether it comes down in front of somebody, so that they should be warned. */
  threatens(r: Racer): boolean {
    const { strike } = this;
    if (!strike || r.id === strike.by || this.race.mates(this.race.racers[strike.by], r) || strike.hits.has(r.id) || !this.fit(r)) return false;
    const { pos, fwd } = r.vehicle;
    return strike.pieces.some((q) => {
      if (this.age > q.hit + DOOM.lies) return false;
      const way = sub(q.to, pos);
      const ahead = way.x * fwd.x + way.z * fwd.z;
      return ahead > 0 && ahead < 150 && Math.abs(way.x * -fwd.z + way.z * fwd.x) < 45 && Math.abs(way.y) < 25;
    });
  }

  /** The lane of whatever a bot wants to pick up just ahead, or null. They do not all go for the same thing. */
  wish(r: Racer, lap: number): number | null {
    const { track, bite, racers } = this.race;
    for (let i = 0; i < this.places.length; i++) {
      const q = this.places[i];
      if (q.route !== r.route || !this.up(i)) continue;
      const far = track.apart(r.s, q.s);
      if (far < -2 || far > 60 || !this.mayTake(r, q.what)) continue;
      // In an easy game nobody pushes for them, so they leave one to whoever is beside them.
      if (bite === 'easy' && racers.some((o) => o !== r && Math.hypot(o.vehicle.pos.x - r.vehicle.pos.x, o.vehicle.pos.z - r.vehicle.pos.z) < 14)) return null;
      if (q.what === 'gold' ? !r.gold && (r.id * 3 + i * 2 + lap) % 5 < 2 : q.what === 'charge' ? r.charge < 0.75 && (r.id * 5 + i * 3 + lap) % 7 < 4 : q.what === 'bomb' ? (r.mind?.sly ?? 0.4) * 10 > (r.id * 3 + i * 7 + lap) % 10 : (r.id * 3 + i + lap) % 5 < 3) return q.lane;
    }
    return null;
  }

  /** The lane that a bot takes when it sees a disaster come down ahead. Fewer than half of them see it in time. */
  lane(r: Racer, lane: number): number {
    const { strike } = this;
    if (!strike || (r.id * 7 + strike.n * 3) % 10 > 3 || !this.threatens(r) || this.age < 0.7) return lane;
    const { pos, fwd, speed } = r.vehicle;
    const q = strike.pieces.find((e) => {
      const way = sub(e.to, pos);
      const ahead = way.x * fwd.x + way.z * fwd.z;
      return ahead > -2 && ahead < 30 + speed * 1.5 && Math.abs(way.x * -fwd.z + way.z * fwd.x) < e.p.half * 2 && Math.abs(way.y) < 6;
    });
    return q ? q.free : lane;
  }

  /** Whether this is a good moment for a bot to call one down. */
  wise(r: Racer): boolean {
    if (!r.holds) return false;
    const { time, bite, world } = this.race;
    if (r.calls || (Math.round(time / world.timestep) + r.id) % 20 || time - (this.gotAt[r.id] ?? 0) < 2 + (r.id % 5) || !this.free(r)) return false;
    const o = this.target(r);
    return !!o && time - (this.meantAt[o.id] ?? -Infinity) > between(bite, MERCY.easy, MERCY.carnage);
  }

  get news(): PickupNews {
    return { taken: this.taken, call: this.strike };
  }

  /** The server says how many refills somebody has had, and how many of those they had heard of at their last move. Call this before the moves of the same message count. `mine` is for whoever drives here, and `all` when a bot has driven for them. */
  refill(r: Racer, { fills, move: { seen } }: Moving, mine: boolean, all: boolean): void {
    // Whoever drives here knows best what they have used, unless a bot has used something since.
    if (mine && (all || (seen - r.seen + 16) % 16 < 8)) r.seen = seen;
    if (fills === r.fills) return;
    this.filled(r, fills);
    if (fills !== (mine ? r.seen : seen)) r.charge = 1;
  }

  /** Takes over what the server says. With `old` nothing of it has only just happened. `mine` says whether golden arrows still count that whoever drives here took meanwhile. */
  hear({ taken, call }: PickupNews, old: boolean, mine = !old): void {
    const { time } = this.race;
    taken.forEach((q, i) => {
      if (!this.places[i] || q.at === this.taken[i].at) return;
      this.taken[i] = q;
      const r = this.race.racers[q.by];
      if (!r || q.at === null) return;
      // Everybody keeps count of their own boost, so whoever drives here fills it when the news arrives, also when that was held up.
      if (mine && this.places[i].what === 'gold' && !r.remote) r.fuel = r.gold = 1;
      if (mine && this.places[i].what === 'bomb' && !r.remote) r.armed = true;
      if (!old && time - q.at < 2) this.tell(r, i);
    });
    if (!call) {
      if (this.strike) this.overAt = time;
      this.strike = null;
    } else if (this.calledAt !== call.since) {
      this.start(call);
      const at = this.race.racers[call.by]?.vehicle.pos;
      if (at && !old) this.race.events.push({ type: 'strike', id: call.by, at });
    }
  }
}
