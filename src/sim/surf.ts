import type { Race, Racer } from './race';
import { clamp, lerp, rng, smoothstep } from './noise';
import { racing } from './out';
import { WATER_Y } from './track';
import { v3 } from './vec';
import type { VehicleKind } from './vehicle';

/**
 * A strip along the sea that waves wash over, with a road in it. It is straight, also where the road is not: it begins at `x`, `z` and goes `long` metres along
 * `tx`, `tz`, with the sea on its right. `from` and `to` are the same stretch in metres of the race.
 */
export interface Beach {
  x: number; z: number; tx: number; tz: number; long: number;
  from: number; to: number;
  /** Half of the width of the strip in which the road lies, and how far to the right of its middle the sea begins. The road may bend to and fro in it. */
  half: number; shore: number;
  /** How many seconds its waves come before those of the first one. */
  ahead: number;
  /** The place where a road splits off that stays dry, and the name of that road. */
  fork: string; dry: string;
}
/** A hole in the rock beside the sea. Water shoots up through it and throws up whoever stands on it. */
export interface Blowhole { x: number; z: number; at: number }
/** What the sea does to a road map. */
export interface Shore { beaches: Beach[]; holes: Blowhole[] }

/**
 * A wave comes every so many seconds. For `warn` seconds people can see it come, and then the water is on the road for
 * `lasts`. It slows them down to `pace`, and pushes them towards the land. Its crest is `high`, and then the water stands
 * `deep` above the sea. A bit less than half of those who drive on at the usual pace get wet.
 */
export const WAVE = { every: 32, warn: 5, lasts: 5, pace: 8, push: 5, sweep: 0.7, leaves: 1.3, high: 6.2, deep: 1.75 };
/** How far to the right of the middle of the beach the front of the water is when it has drawn back, and how far it runs on past the road up to the land. */
const [OUT, PAST] = [44, 2];
/** The water on the road reaches up to here above the sea. Whoever is higher stays dry. */
const DEEP = 4;
export const HOLE = { every: 7, warn: 1.5, lasts: 1.3, reach: 4.6, high: 12, up: 10.5, ahead: 1.12, again: 2.5 };
/** Water carries off what is light. A tanker only gets wet. */
const LIGHT: Record<VehicleKind, number> = { bike: 1.5, buggy: 1.15, jeep: 1, truck: 0.6, tanker: 0.4 };
/** Bots look at the sea this many metres before the fork. Not all of them care. */
const LOOK = { before: 90, wet: 0.7, calm: 0.25 };

/** Everything here follows from the time of the race alone, so every computer sees the same sea without a message. */
export interface Tide {
  /** 0 while the road is dry, 1 when a wave can be seen to come, and 2 while it is on the road. */
  state: 0 | 1 | 2;
  /** Seconds since the water reached the road. It is negative before that. */
  since: number;
}
export function waveAt(b: Beach, time: number): Tide {
  const t = time + b.ahead;
  if (t < 0) return { state: 0, since: t - WAVE.every };
  const since = (t % WAVE.every) - (WAVE.every - WAVE.lasts);
  return { state: since > 0 ? 2 : since > -WAVE.warn ? 1 : 0, since };
}

/** How far to the right of the middle of the road the front of the water is. The sea draws back first, then it comes in faster and faster. */
export function frontAt(b: Beach, since: number): number {
  const back = WAVE.warn / 2;
  if (since < -back) return lerp(b.shore, OUT, smoothstep(-WAVE.warn, -back, since));
  if (since < 0) return lerp(OUT, b.half, (since / back + 1) ** 1.6);
  const up = -b.half - PAST;
  if (since < WAVE.sweep) return lerp(b.half, up, since / WAVE.sweep);
  return lerp(up, b.shore, clamp((since - WAVE.lasts + WAVE.leaves) / WAVE.leaves, 0, 1));
}

/**
 * How high the crest of a wave is above the sea, and how high the water stands behind its front. The picture is drawn from
 * this, and the water pushes only where it stands, so what people see is what they feel.
 */
export function shapeAt(since: number): { crest: number; level: number } {
  if (since <= -WAVE.warn || since >= WAVE.lasts) return { crest: 0, level: 0 };
  // The front runs back over the road first. Then the water gets lower, beside it.
  const [back, dry] = [WAVE.lasts - WAVE.leaves, WAVE.lasts - WAVE.leaves * 0.3];
  const rise = 0.55 * smoothstep(-WAVE.warn + 0.3, -WAVE.warn / 2, since) + 0.45 * smoothstep(-WAVE.warn / 2, -0.7, since);
  return {
    crest: WAVE.high * rise * lerp(0.13, 1, 1 - smoothstep(0.2, 1.5, since)) * (1 - smoothstep(back, dry, since)),
    level: WAVE.deep * smoothstep(-0.7, 0, since) * (1 - smoothstep(dry, WAVE.lasts, since)),
  };
}
/** The water rises to its full height this far behind its front. */
export const LIP = 0.8;
/** How high the water stands above the sea at a place beside the road, without the crest. */
export const levelAt = (b: Beach, since: number, side: number): number => shapeAt(since).level * smoothstep(0, LIP, side - frontAt(b, since));

/** Where a place is on a beach: how far along it, and how far to the right of the middle of the road. */
export function onBeach(b: Beach, x: number, z: number): [along: number, side: number] {
  const [dx, dz] = [x - b.x, z - b.z];
  return [dx * b.tx + dz * b.tz, dz * b.tx - dx * b.tz];
}
/** Whether the water of a wave is at a place now. */
export function washed(b: Beach, time: number, x: number, y: number, z: number): boolean {
  const { state, since } = waveAt(b, time);
  if (state !== 2 || y > WATER_Y + DEEP) return false;
  const [along, side] = onBeach(b, x, z);
  return along > 0 && along < b.long && side > frontAt(b, since) + LIP * 0.7 && side < b.shore + 10;
}

/** Whether a wave would be on the beach together with somebody who is at `s` metres of the race now and drives on at this pace. */
export function catches(b: Beach, time: number, s: number, pace: number): boolean {
  for (let at = Math.max(s, b.from); at < b.to; at += 10) if (waveAt(b, time + (at - s) / pace).state === 2) return true;
  // The end of the beach counts as well.
  return s < b.to && waveAt(b, time + (b.to - s) / pace).state === 2;
}

/** 0 while a blowhole is quiet, 1 while it bubbles, and 2 while it blows. */
export function holeAt(h: Blowhole, time: number): Tide {
  const since = ((((time + h.at) % HOLE.every) + HOLE.every) % HOLE.every) - (HOLE.every - HOLE.lasts);
  return { state: since > 0 ? 2 : since > -HOLE.warn ? 1 : 0, since };
}

/** The sea in one race. Every computer lets it push all vehicles, as it does with vents, and gives back to the road those that it drives itself. */
export class Surf {
  private readonly rand: () => number;
  private readonly wet: boolean[];
  private readonly blown: number[];
  /** For each racer, the last fork at which they looked at the sea. */
  private readonly looked: (string | null)[];

  constructor(private readonly race: Race, private readonly shore: Shore, seed: number) {
    // It has dice of its own, so that the bots throw the same as they would without it.
    this.rand = rng(seed * 7919 + 5);
    this.wet = race.racers.map(() => false);
    this.blown = race.racers.map(() => -HOLE.again);
    this.looked = race.racers.map(() => null);
  }

  /** Before anybody drives: most bots take the dry road when a wave would catch them. */
  look(): void {
    const { track, racers, time } = this.race;
    const net = track.net!;
    for (const b of this.shore.beaches) {
      const [fork, i] = [net.places[b.fork], Object.keys(net.places).indexOf(b.fork)];
      const out = net.ways.filter((w) => w.from === b.fork);
      for (const r of racers) {
        if (!r.bot || r.remote || this.looked[r.id] === b.fork || r.s < fork - LOOK.before || r.s > fork) continue;
        this.looked[r.id] = b.fork;
        const dry = this.rand() < (catches(b, time, r.s, Math.max(18, r.vehicle.speed)) ? LOOK.wet : LOOK.calm);
        r.branchPick[i] = out.findIndex((w) => (w.name === b.dry) === dry);
      }
    }
  }

  step(dt: number): void {
    if (this.race.time <= 0) return;
    for (const r of this.race.racers) if (racing(r) && !r.wait) {
      this.wash(r, dt);
      this.throwUp(r);
      this.giveBack(r);
    }
  }

  private wash(r: Racer, dt: number): void {
    const { race, wet } = this;
    const v = r.vehicle;
    const { x, y, z } = v.pos;
    const b = this.shore.beaches.find((q) => washed(q, race.time, x, y, z));
    if (!b) {
      if (this.shore.beaches.every((q) => waveAt(q, race.time).state !== 2 || !(r.s > q.from && r.s < q.to))) wet[r.id] = false;
      return;
    }
    if (!wet[r.id]) race.events.push({ type: 'wave', id: r.id, at: v.pos });
    wet[r.id] = true;
    v.douse();
    const light = LIGHT[v.kind];
    const now = v.body.linvel();
    const pace = Math.hypot(now.x, now.z);
    const slow = light * pace > WAVE.pace ? ((WAVE.pace - pace) / pace) * 1.9 * light * dt : 0;
    /** How much faster to the right they should go. */
    const side = (-(now.z * b.tx - now.x * b.tz) - WAVE.push * light) * 1.2 * dt;
    v.body.setLinvel(v3(now.x * (1 + slow) - b.tz * side, now.y, now.z * (1 + slow) + b.tx * side), true);
  }

  private throwUp(r: Racer): void {
    const { race } = this;
    const v = r.vehicle;
    const { x, y, z } = v.pos;
    for (const h of this.shore.holes) {
      if (holeAt(h, race.time).state !== 2 || race.time - this.blown[r.id] < HOLE.again || Math.hypot(x - h.x, z - h.z) > HOLE.reach || y > race.track.heightAt(h.x, h.z) + HOLE.high) continue;
      this.blown[r.id] = race.time;
      const now = v.body.linvel();
      // What falls faster is thrown harder, so that it gets just as high.
      v.body.setLinvel(v3(now.x * HOLE.ahead, HOLE.up * Math.sqrt(v.weight.fall), now.z * HOLE.ahead), true);
      race.events.push({ type: 'vent', id: r.id, at: v.pos });
    }
  }

  /** Nobody swims. The sea gives them back to the road at once. */
  private giveBack(r: Racer): void {
    const { pos, inWater } = r.vehicle;
    // A wreck that has just been put back on a bridge still says that it is in the water below.
    if (!r.remote && !r.ragdoll && inWater && pos.y < WATER_Y + 2 && this.race.track.heightAt(pos.x, pos.z) < WATER_Y - 1) this.race.reset(r);
  }
}
