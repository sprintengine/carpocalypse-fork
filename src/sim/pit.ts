import { slotOf, type Addon, type Fit } from './addons';
import { buildBoosts } from './boosts';
import { fairClear } from './fair';
import { railClear } from './railway';
import type { Mode } from './maps';
import { racing } from './out';
import { Pickups, placesOf } from './pickups';
import { DT, type Race, type Racer } from './race';
import { WATER_Y, type Route, type Sample, type Track } from './track';
import { v3 } from './vec';

/**
 * The pit lane is so long and so wide, along the edge of the road. Whoever has a spare add-on is held at `top` there, with `brakes`
 * in metres per second squared. They have to come in before `enter` of the way, and at `fits` of it the spare is on.
 */
export const PIT = { long: 54, wide: 4.4, top: 22, brakes: 40, enter: 0.3, fits: 0.74 };
const GAMES: readonly Mode[] = ['race', 'hardcore'];
/** Bots that want a new add-on move over so many metres before the lane. */
const EARLY = 95;

/** What is fitted after the pit lane. The spare goes on, and what it replaces is the new spare. */
export function swapped({ pit, ...fit }: Fit): Fit {
  if (!pit) return fit;
  const slot = slotOf(pit);
  const old = fit[slot] as Addon | undefined;
  return { ...fit, [slot]: pit, ...(old && { pit: old as Fit['pit'] }) };
}

export interface PitLane {
  route: Route;
  /** The road from where the lane begins to where it ends. */
  samples: Sample[];
  /** How far the middle of the lane is from the middle of the road. */
  lane: number;
}

/** The rails are at least this many metres behind the end of a lane. */
const CROSSING = 60;
const known = new WeakMap<Track, PitLane[]>();
/** There are at most so many, next to each other within so many metres. It is worth so many metres more when everybody comes past. */
const [MOST, NEAR, ALL] = [3, 450, 300];
/** It is also worth that much less where the road is narrower than twice this, and a lot less where it goes through water. */
const [WIDE, WET] = [7.4, 900];

/**
 * Finds good places by itself, as the pickups do: a straight and solid piece of road soon after the start of a lap, or in the last
 * third of a road without laps, and best where everybody comes past. Where the road has split there, other ways can get one too.
 */
export function pitsOf(track: Track): PitLane[] {
  const old = known.get(track);
  if (old) return old;
  const things = [...buildBoosts(track), ...placesOf(track)];
  const routes = track.net ? track.routes.filter((r) => !r.start) : [track.main];
  /** Whether everybody comes past here. */
  const only = (r: Route, s: number): boolean => track.net ? routes.every((q) => q === r || s <= q.s0 || s >= q.s1) : track.branches.every((b) => b.start || b.s0 > b.s1 || s < b.s0 - 20 || s > b.s1 + 20);
  const crossings = track.map.rail ? routes.flatMap((r) => r.samples.filter((p) => !railClear(p.x, p.z)).map((p) => p.s)) : [];
  const found: { lane: PitLane; s: number; worth: number }[] = [];
  const goal = track.distance(1);
  const target = track.startS + (track.round ? 110 : goal * 0.68);
  const look = (route: Route, tight: boolean): void => {
    const n = Math.round(PIT.long / route.step);
    const [before, after] = [Math.round(26 / route.step), Math.round(18 / route.step)];
    for (let i = before; i + n + after < route.samples.length; i += Math.max(1, Math.round(4 / route.step))) {
      const all = route.samples.slice(i - before, i + n + after);
      const samples = route.samples.slice(i, i + n + 1);
      const mid = samples[n >> 1];
      // Whoever stops for a spare is slower than `top` anyway, so on a road that winds all the time a bend may come soon after the lane.
      if (all.some((p, k) => !p.solid || p.half < 6.4 || p.vmax < (!tight || k < before ? 24 : k <= before + n ? 20 : 13))) continue;
      if (Math.abs(track.apart(track.startS, mid.s)) < 75) continue;
      const turn = samples.slice(1).reduce((sum, p, k) => sum + Math.abs(samples[k].tx * p.tz - samples[k].tz * p.tx), 0);
      if (turn > 0.7) continue;
      const half = Math.min(...samples.map((p) => p.half));
      // Not long before the end of a lap, because nobody would come for the last bit of a race.
      const far = track.round ? (mid.s - target + track.length) % track.length : Math.abs(mid.s - target);
      if (!track.round && mid.s > track.startS + goal * 0.9) continue;
      for (const side of [1, -1]) {
        const lane = side * (half - PIT.wide / 2 - 0.4);
        // They must be able to stay in the lane, also just before and after it.
        if (route.posts?.some((q) => Math.abs(track.apart(q.s, mid.s)) < 55 && Math.abs(q.lane - lane) < q.r + PIT.wide / 2 + 1.5)) continue;
        const spots = samples.map((p) => ({ x: p.x - p.tz * lane, z: p.z + p.tx * lane }));
        if (things.some((q) => spots.some((p) => Math.hypot(p.x - q.x, p.z - q.z) < 5.5))) continue;
        if (track.map.fair && spots.some((p) => !fairClear(track.map.fair!, p.x, p.z))) continue;
        const wet = !track.map.lava && spots.some((p) => track.heightAt(p.x, p.z) < WATER_Y + 0.2);
        // Nobody should have to slow down right in front of a train.
        if (track.map.rail && (spots.some((p) => !railClear(p.x, p.z)) || crossings.some((s) => track.apart(mid.s, s) > 0 && track.apart(mid.s, s) < PIT.long / 2 + CROSSING))) continue;
        found.push({ lane: { route, samples, lane }, s: mid.s, worth: far + turn * 400 + (all.every((p) => only(route, p.s)) ? 0 : ALL) + (wet ? WET : 0) + (half < WIDE ? ALL : 0) });
      }
    }
  };
  for (const tight of [false, true]) if (!found.length) for (const route of routes) look(route, tight);
  found.sort((a, b) => a.worth - b.worth);
  const out = found.slice(0, 1);
  if (out.length && track.net && !only(out[0].lane.route, out[0].s)) {
    for (const f of found) if (out.length < MOST && Math.abs(f.s - out[0].s) < NEAR && out.every(({ lane: { route: r } }) => r !== f.lane.route && r.s0 < f.lane.route.s1 && f.lane.route.s0 < r.s1)) out.push(f);
  }
  const lanes = out.map((f) => f.lane);
  known.set(track, lanes);
  return lanes;
}

/** Where somebody is in the pit lane. */
interface Visit {
  /** They came in at its beginning, so they get their spare. */
  whole: boolean;
  /** It is done, so nothing holds them back any more. */
  done: boolean;
}

/**
 * The pit lane, where people swap one add-on for the spare that they brought. It does nothing for whoever has none. Each computer
 * does this for the vehicles that it drives, and the others are told what is fitted now.
 */
export class Pits {
  private readonly in: (Visit | null)[] = [];

  private constructor(private readonly race: Race, readonly lanes: PitLane[]) {}

  static of(race: Race): Pits | null {
    const lanes = GAMES.includes(race.mode) && Number.isFinite(race.goal) && race.laps < 10 ? pitsOf(race.track) : [];
    return lanes.length ? new Pits(race, lanes) : null;
  }

  /** How far along the lane somebody is, from 0 to 1, or null when they are not in it. */
  along({ vehicle: v }: Racer, { samples, lane }: PitLane): number | null {
    const { pos } = v;
    const mid = samples[samples.length >> 1];
    if (Math.hypot(pos.x - mid.x, pos.z - mid.z) > PIT.long) return null;
    let i = 0;
    samples.forEach((p, k) => {
      if (Math.hypot(pos.x - p.x, pos.z - p.z) < Math.hypot(pos.x - samples[i].x, pos.z - samples[i].z)) i = k;
    });
    const p = samples[i];
    const [dx, dz] = [pos.x - p.x, pos.z - p.z];
    if (Math.abs(dx * p.tx + dz * p.tz) > 3 || Math.abs(pos.y - p.y) > 4) return null;
    return Math.abs(dz * p.tx - dx * p.tz - lane) < PIT.wide / 2 ? i / (samples.length - 1) : null;
  }

  /** Whether somebody is being served now. */
  busy(r: Racer): boolean {
    return !!this.in[r.id]?.whole && !this.in[r.id]!.done;
  }

  /** Runs before every physics step. */
  step(): void {
    const { race } = this;
    for (const r of race.racers) {
      const v = r.vehicle;
      const away = r.remote || !v.crewed || r.burn || r.wait || !racing(r) || race.time < 0;
      const lane = away ? undefined : this.lanes.find((l) => this.along(r, l) !== null);
      if (!lane) {
        this.in[r.id] = null;
        continue;
      }
      const at = this.along(r, lane)!;
      const p = lane.samples[0];
      const visit = (this.in[r.id] ??= { whole: at < PIT.enter && !!v.fit.pit && v.fwd.x * p.tx + v.fwd.z * p.tz > 0.3, done: false });
      if (!visit.whole || visit.done || !v.grounded) continue;
      const now = v.body.linvel();
      const speed = Math.hypot(now.x, now.z);
      if (speed > PIT.top) {
        const less = Math.max(PIT.top, speed - PIT.brakes * DT) / speed;
        v.body.setLinvel(v3(now.x * less, now.y, now.z * less), true);
      }
      if (at < PIT.fits || !v.fit.pit) continue;
      visit.done = true;
      const { pit } = v.fit;
      const { body } = v.fit;
      race.equip(r.id, swapped(v.fit), true);
      // The rack comes with one more bomb, and whoever gives the repair kit back gets the usual one, where there is one.
      if (pit === 'rack' && r.armed) r.spare = true;
      else if (pit === 'rack' || (body === 'jack' && v.fit.body !== 'jack' && !Pickups.on(race))) r.armed = true;
      race.events.push({ type: 'pit', id: r.id, on: pit });
    }
  }

  /** The lane of the road where a bot wants to be who is about to come in, or null. They fetch chains when the road is about to get slippery. */
  lane(r: Racer): number | null {
    if (r.vehicle.fit.pit !== 'chained' || !this.race.weather?.since) return null;
    const { track } = this.race;
    const ways = r.route.next ?? [];
    const next = this.lanes.find(({ route, samples }) => (r.route === route || ways.includes(route)) && track.apart(r.s, samples[0].s) < EARLY && track.apart(r.s, samples[samples.length - 1].s) > 0);
    if (!next) return null;
    // Where the road splits before the lane, they take the way that leads there.
    if (next.route !== r.route) r.branchPick[r.route.end!] = ways.indexOf(next.route);
    return next.lane;
  }
}
