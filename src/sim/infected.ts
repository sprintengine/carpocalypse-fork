import { Contest } from './contest';
import { wrecked } from './damage';
import { clamp } from './noise';
import type { Race, Racer } from './race';
import { v3, type V3 } from './vec';
import { PACE, type Vehicle } from './vehicle';

/** The rules. Times are in seconds of the race, so a second on the clock counts for more than one. */
export const OUTBREAK = {
  /** How many take part at least. Bots fill up. */
  size: 12,
  rounds: 3,
  /** How long a round takes when somebody stays healthy. */
  limit: 120 * PACE,
  /** Before every round but the first one, everybody stands in their new place for so long. */
  ready: 3.5 * PACE,
  /** How long the first one who is infected has to wait after the others have left. */
  wait: 2 * PACE,
  /** How long everybody drives on after a round. */
  rest: 5 * PACE,
  /** Whoever has just caught it cannot pass it on for so long, so that a heap of vehicles does not turn at once. */
  ripe: 3 * PACE,
  /** How long somebody is out who fell into the lava. */
  out: 3 * PACE,
  /** How near two vehicles have to be, in metres. Two screens never agree to the centimetre, so it is a little more than nothing. */
  touch: 0.35,
  /** How much faster the infected are while there is only one of them. It fades until half of all have it. */
  swift: 0.1,
  /** The longer nobody has been caught, the hungrier the infected get. This is how much faster it makes them in the end, and how many seconds that takes. */
  hunger: { most: 0.15, after: 25 * PACE },
  /** Seconds in which the boost of somebody infected fills up by itself. */
  fuel: 9,
  /** How far away from the first one the others start at least, in metres. They stand around them, so that there is somebody to chase at once. */
  far: 40,
};
/** What people get: for every second that they stay healthy, for everybody they infect, and for being healthy at the end. */
export const WORTH = { second: 1, caught: 25, stood: 20 };
/** The colour of whoever is infected. */
export const SICK = '#39ff14';
/** The liveries that nobody can mistake for it, in the order in which they are given out. */
export const HEALTHY = [0, 1, 2, 3, 4, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17];

export interface Patient {
  sick: boolean;
  /** How long they still cannot pass it on. */
  ripe: number;
  /** How long they are still out, or 0 while they drive. */
  out: number;
  /** How many they have infected, how many rounds they were healthy to the end, and for how many seconds in all. */
  caught: number;
  stood: number;
  lasted: number;
}

/** Everything that a server tells about a match. */
export interface Outbreak {
  round: number;
  /** When this round began, or begins. */
  from: number;
  /** When it ended, or null while it goes on. */
  ended: number | null;
  /** When the whole match was over. */
  overAt: number | null;
  patients: Patient[];
}

export const pointsOf = (p: Patient): number => Math.floor(p.lasted * (WORTH.second / PACE)) + p.caught * WORTH.caught + p.stood * WORTH.stood;

/** How far apart the bodies of two vehicles are, seen from above, or 0 when they touch. It tries the sides of both. */
export function gapOf(a: Vehicle, b: Vehicle): number {
  const [p, q] = [a.pos, b.pos];
  if (Math.abs(p.y + a.spec.boxY - q.y - b.spec.boxY) > a.spec.half.y + b.spec.half.y + 0.5) return Infinity;
  const [dx, dz] = [q.x - p.x, q.z - p.z];
  const wide = (v: Vehicle): number => Math.max(v.spec.half.x, v.kind === 'bike' ? 0 : v.spec.wheelX + 0.16);
  let most = 0;
  for (const v of [a, b]) {
    const flat = Math.hypot(v.fwd.x, v.fwd.z) || 1;
    for (const [x, z] of [[v.fwd.x / flat, v.fwd.z / flat], [-v.fwd.z / flat, v.fwd.x / flat]]) {
      const reach = [a, b].reduce((n, w) => {
        const f = Math.hypot(w.fwd.x, w.fwd.z) || 1;
        return n + Math.abs((w.fwd.x * x + w.fwd.z * z) / f) * w.spec.half.z + Math.abs((-w.fwd.z * x + w.fwd.x * z) / f) * wide(w);
      }, 0);
      most = Math.max(most, Math.abs(dx * x + dz * z) - reach);
    }
  }
  return most;
}

/**
 * The rules of infected. One of them starts infected and has to touch the others, who then join in. A round ends when
 * nobody is left or when the time is up, and after a few rounds whoever has the most points wins.
 */
export class Infected extends Contest {
  readonly patients: Patient[];
  round = 0;
  from = 0;
  ended: number | null = null;
  overAt: number | null = null;
  /** Places to start from, far from each other. */
  readonly spots: [x: number, z: number][];
  /** The server has said something before. */
  private heard = false;
  /** What everybody has been told, to find out what is new. */
  private told: { round: number; ended: boolean; patients: { sick: boolean; out: boolean; caught: number }[] };
  /** Who began a round infected. Nobody has to twice before everybody has. */
  private readonly began = new Set<number>();
  /** Who began this round infected, or -1 when this page came too late to know. */
  private first = -1;
  /** The last one who caught it in this round, or -1. */
  private last = -1;
  /** When somebody was last caught. */
  private fed = -Infinity;
  /** Who has caught it in this step, and from whom. Only whoever decides that knows it. */
  private readonly givers = new Map<number, number>();

  constructor(race: Race, private readonly rand: () => number) {
    super(race);
    this.spots = spread(this);
    this.patients = race.racers.map(() => ({ sick: false, ripe: 0, out: 0, caught: 0, stood: 0, lasted: 0 }));
    this.told = this.now();
    this.begin(0);
    // Everybody is there from the start.
    race.events = [];
    this.told = { ...this.now(), round: 0 };
  }

  private now(): Infected['told'] {
    return { round: this.round, ended: this.ended !== null, patients: this.patients.map(({ sick, out, caught }) => ({ sick, out: out > 0, caught })) };
  }

  get over(): boolean {
    return this.overAt !== null;
  }

  sick(r: Racer): boolean {
    return this.patients[r.id].sick;
  }

  out(r: Racer): boolean {
    return this.patients[r.id].out > 0;
  }

  friends(a: Racer, b: Racer): boolean {
    return this.sick(a) === this.sick(b);
  }

  held(r: Racer): boolean {
    return this.out(r) || this.race.time < this.leaves(r);
  }

  get early(): boolean {
    return this.race.time < this.from;
  }

  /** When they may leave in this round. */
  leaves(r: Racer): number {
    return this.from + (r.id === this.first ? OUTBREAK.wait : 0);
  }

  get healthy(): number {
    return this.patients.reduce((n, p) => n + (p.sick ? 0 : 1), 0);
  }

  /** How hungry the infected are, from 0 to 1. It grows until they catch somebody. */
  get hunger(): number {
    return this.ended === null ? clamp((this.race.time - Math.max(this.fed, this.from + OUTBREAK.wait)) / OUTBREAK.hunger.after, 0, 1) : 0;
  }

  /** How long this round still takes. */
  get left(): number {
    return clamp(this.from + OUTBREAK.limit - (this.ended ?? this.race.time), 0, OUTBREAK.limit);
  }

  bombed(): void {
    // The blast throws them, and `damage.ts` takes a wheel. That is enough.
  }

  step(dt: number): void {
    const { race } = this;
    this.givers.clear();
    if (race.time > 0 && !this.over) {
      if (race.judge) this.decide(dt);
      for (const r of race.racers) if (!r.remote && !this.out(r)) this.drive(r, dt);
    }
    // Whoever may not leave yet stands still, also on a slope or on ice.
    for (const r of race.racers) if (!r.remote) r.wait = this.over || this.out(r) ? 0 : Math.max(0, this.leaves(r) - race.time);
    const n = this.patients.length;
    const more = OUTBREAK.swift * clamp((n / 2 - (n - this.healthy)) / Math.max(1, n / 2 - 1), 0, 1) + OUTBREAK.hunger.most * this.hunger;
    // A realistic car has more than enough power, and on an arena its tyres are what keeps it from going faster.
    for (const r of race.racers) r.vehicle.boost = r.vehicle.holds = this.sick(r) ? 1 + more : 1;
    this.tell();
  }

  private drive(r: Racer, dt: number): void {
    if (r.ragdoll) {
      if (r.ragdoll.age > wrecked(r.vehicle.kind)) this.stand(r);
      return;
    }
    if (this.sick(r) && !this.held(r)) r.fuel = Math.min(1, r.fuel + dt / OUTBREAK.fuel);
    this.move(r, dt);
  }

  private decide(dt: number): void {
    const { patients, race } = this;
    const { racers, time } = race;
    for (const r of racers) {
      const p = patients[r.id];
      if (p.out) {
        if ((p.out = Math.max(0, p.out - dt)) === 0) this.start(r, this.nearby(r));
        continue;
      }
      p.ripe = Math.max(0, p.ripe - dt);
      if (!r.vehicle.inLava) continue;
      // Otherwise the lava would be the best place to hide.
      if (this.ended === null && time >= this.from) this.catches(r, null);
      p.out = OUTBREAK.out;
    }
    if (this.ended !== null) {
      if (time < this.ended + OUTBREAK.rest) return;
      if (this.round >= OUTBREAK.rounds) this.finish();
      else this.begin(time + OUTBREAK.ready);
      return;
    }
    if (time < this.from) return;
    for (const p of patients) if (!p.sick) p.lasted += dt;
    for (const a of racers) {
      const p = patients[a.id];
      if (!p.sick || p.ripe || p.out || this.held(a) || a.ragdoll) continue;
      for (const b of racers) {
        if (patients[b.id].sick || patients[b.id].out) continue;
        const [u, v] = [a.vehicle.pos, b.vehicle.pos];
        if ((u.x - v.x) ** 2 + (u.z - v.z) ** 2 < 49 && gapOf(a.vehicle, b.vehicle) < OUTBREAK.touch) this.catches(b, a);
      }
    }
    if (this.healthy && time < this.from + OUTBREAK.limit) return;
    this.ended = time;
    for (const p of patients) if (!p.sick) p.stood++;
  }

  private catches(r: Racer, by: Racer | null): void {
    const p = this.patients[r.id];
    if (p.sick) return;
    Object.assign(p, { sick: true, ripe: OUTBREAK.ripe });
    if (!by) return;
    this.patients[by.id].caught++;
    this.givers.set(r.id, by.id);
  }

  /** Puts everybody in a new place, and infects one of them. */
  private begin(from: number): void {
    const { racers } = this.race;
    this.round++;
    this.from = from;
    this.ended = null;
    if (this.began.size === racers.length) this.began.clear();
    const fresh = racers.filter((r) => !this.began.has(r.id));
    const first = fresh[Math.floor(this.rand() * fresh.length)];
    this.began.add(first.id);
    this.first = first.id;
    for (const r of racers) {
      Object.assign(this.patients[r.id], { sick: r === first, ripe: 0, out: 0 });
      this.race.bombs.arm(r);
    }
    // The first one starts anywhere, and the others in the nearest places that are not too near.
    const spots = [...this.spots];
    const [[x, z]] = spots.splice(Math.floor(this.rand() * spots.length), 1);
    const near = ([a, b]: [number, number]): number => Math.hypot(a - x, b - z);
    spots.sort((a, b) => near(a) - near(b));
    const rest = [...spots.filter((s) => near(s) > OUTBREAK.far), ...spots.filter((s) => near(s) <= OUTBREAK.far).reverse()].slice(0, racers.length - 1);
    this.start(first, [x, z], rest[0], -1);
    // Browsers sort in different ways, so a sort by chance would not give the same places everywhere.
    for (let i = rest.length - 1; i > 0; i--) {
      const k = Math.floor(this.rand() * (i + 1));
      [rest[i], rest[k]] = [rest[k], rest[i]];
    }
    racers.filter((r) => r !== first).forEach((r, i) => this.start(r, rest[i % rest.length], [x, z]));
  }

  /** A free place not far from where they are. */
  private nearby(r: Racer): [number, number] {
    const { x, z } = r.vehicle.pos;
    const free = this.spots.filter(([a, b]) => this.race.racers.every((o) => o === r || Math.hypot(o.vehicle.pos.x - a, o.vehicle.pos.z - b) > 12));
    return (free.length ? free : this.spots).reduce((a, b) => (Math.hypot(b[0] - x, b[1] - z) < Math.hypot(a[0] - x, a[1] - z) ? b : a));
  }

  /** Puts somebody down where there is the most room in front of them, and not with their nose towards `from`, or right at it when `side` is -1. */
  private start(r: Racer, [x, z]: [number, number], from?: [number, number], side = 1): void {
    let [yaw, most] = [0, -Infinity];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const [dx, dz] = [Math.sin(a), Math.cos(a)];
      let far = 0;
      while (far < 60 && this.nav.clear(x + dx * far, z + dz * far, x + dx * (far + 5), z + dz * (far + 5), 4)) far += 5;
      const away = from ? ((x - from[0]) * dx + (z - from[1]) * dz) / (Math.hypot(x - from[0], z - from[1]) || 1) : 0;
      if (far + away * side * 25 > most) [yaw, most] = [a, far + away * side * 25];
    }
    this.race.put(r, v3(x, this.race.track.heightAt(x, z) + 1.1, z), yaw);
  }

  /** The match is over, and whoever has the most points comes first. */
  private finish(): void {
    const { time } = this.race;
    this.overAt = time;
    this.ranking.forEach((r, i) => Object.assign(r, { place: i + 1, finishedAt: time }));
  }

  override get ranking(): readonly Racer[] {
    const points = (r: Racer): number => pointsOf(this.patients[r.id]);
    return [...this.race.racers].sort((a, b) => points(b) - points(a) || a.id - b.id);
  }

  get state(): Outbreak {
    const { round, from, ended, overAt, patients } = this;
    return { round, from, ended, overAt, patients };
  }

  /** The server says how things are. */
  hear({ patients, ...rest }: Outbreak): void {
    Object.assign(this, rest);
    patients.forEach((p, i) => Object.assign(this.patients[i], p));
    // While only one of them has it, that is who began.
    const sick = this.patients.filter((p) => p.sick);
    if (sick.length === 1) this.began.add((this.first = this.patients.indexOf(sick[0])));
    // What happened before this page was there is not news.
    if (!this.heard) Object.assign(this, { fed: this.race.time, told: { ...this.now(), round: this.race.time < this.from + 1 ? 0 : this.round } });
    this.heard = true;
  }

  /** Tells this computer what has happened since the last step, whoever decided it. */
  private tell(): void {
    const was = this.told;
    const { race, patients } = this;
    // A page that has just come in may be in another round by now, and only the server knows.
    if (!race.judge && !this.heard) return;
    const fresh = this.round !== was.round;
    if (!fresh && (this.ended !== null) === was.ended && patients.every((p, i) => p.sick === was.patients[i].sick && p.out > 0 === was.patients[i].out)) return;
    this.told = this.now();
    const at = (id: number): V3 => race.racers[Math.max(0, id)].vehicle.pos;
    if (fresh) {
      const id = patients.findIndex((p) => p.sick);
      this.last = -1;
      for (const r of race.racers) race.events.push({ type: 'back', id: r.id, at: r.vehicle.pos });
      race.events.push({ type: 'round', what: 'begins', id, at: at(id) });
      return;
    }
    const hunters = patients.flatMap((p, id) => Array.from({ length: Math.max(0, p.caught - was.patients[id].caught) }, () => id));
    patients.forEach((p, id) => {
      const old = was.patients[id];
      if (p.out > 0 !== old.out) race.events.push({ type: p.out > 0 ? 'broke' : 'back', id, at: at(id) });
      if (!p.sick || old.sick) return;
      this.last = id;
      this.fed = race.time;
      // Whoever fell into the lava has nobody to thank for it.
      race.events.push({ type: 'caught', id, by: p.out > 0 ? -1 : this.givers.get(id) ?? hunters.shift() ?? -1, at: at(id) });
    });
    if (this.ended !== null && !was.ended) race.events.push({ type: 'round', what: 'ends', id: this.healthy ? -1 : this.last, at: at(this.last) });
  }
}

const known = new WeakMap<object, [number, number][]>();
/** Places all over an arena with room around them, each as far as possible from the ones before it. All matches on a map share them. */
function spread({ ways: { sure: nav }, arena }: Contest): [number, number][] {
  const kept = known.get(arena);
  if (kept) return kept;
  const all: [number, number][] = [];
  const [w, h] = nav.reach;
  // Nobody can get away quickly from the foot of a steep bank.
  const even = (x: number, z: number): boolean => [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].every(([a, b]) => !nav.roughAt(x + a, z + b));
  for (let x = -w; x <= w; x += 7) for (let z = -h; z <= h; z += 7) {
    const kind = nav.kindAt(x, z);
    if ((kind === 'open' || kind === 'ice') && nav.good(x, z) && nav.roomAt(x, z) > 9 && even(x, z)) all.push([x, z]);
  }
  const out: [number, number][] = [all.reduce((a, b) => (Math.hypot(...b) < Math.hypot(...a) ? b : a))];
  const far = all.map(() => Infinity);
  while (out.length < Math.min(28, all.length)) {
    const [x, z] = out[out.length - 1];
    let best = 0;
    all.forEach(([a, b], i) => {
      far[i] = Math.min(far[i], Math.hypot(a - x, b - z));
      if (far[i] > far[best]) best = i;
    });
    out.push(all[best]);
  }
  known.set(arena, out);
  return out;
}
