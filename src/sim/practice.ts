import { Contest } from './contest';
import { wrecked } from './damage';
import { DRIFT_START } from './maps/drift';
import { JUMPS, KICKS, runUp, START } from './maps/yard';
import type { Race, Racer } from './race';
import { len, v3, type V3 } from './vec';

/**
 * What somebody in the yard does: stand there, chase you as in infected, come after you with rams, bombs and special moves
 * as in a race, or run away as somebody with a flag does.
 */
export const MOODS = ['parked', 'chases', 'attacks', 'flees'] as const;
export type Mood = (typeof MOODS)[number];
/** How many can be there at once. */
export const POOL = 8;
/** How many seconds it takes until the boost and the special move of the player are full again. */
const REFILL = { fuel: 1.5, charge: 0.8, foe: 6 };
/** A flight that is shorter than this, in seconds, is not worth telling about. */
const HOP = 0.45;

export interface Leap { metres: number; high: number; seconds: number; speed: number }
/** How things were, for when the player takes another vehicle and the race is made anew. */
export interface Kept { me: { at: V3; yaw: number }; foes: { mood: Mood | null; at: V3; yaw: number }[] }

const yawOf = (r: Racer): number => Math.atan2(r.vehicle.fwd.x, r.vehicle.fwd.z);

/** The rules of the test yard: there is nothing to win, everything fills up quickly, and foes come and go as the player likes. The player is always the first racer. */
export class Practice extends Contest {
  readonly over = false;
  readonly moods: (Mood | null)[];
  /** The last flight of the player, until somebody takes it from here. */
  leap: Leap | null = null;
  private flight: { from: V3; top: number; seconds: number; speed: number } | null = null;
  private next = 1;
  /** The ramp that the player drove up last. */
  private ramp: (typeof KICKS)[number] | null = null;

  constructor(race: Race) {
    super(race);
    this.moods = race.racers.map(() => null);
    // There is no countdown.
    race.time = 2;
    this.jumps = race.track.map.name === 'Test yard';
    this.home();
    for (const r of race.racers.slice(1)) this.away(r);
    race.events = [];
  }

  /** Whether the jumps and ramps of the test yard are there. */
  private readonly jumps: boolean;
  /** Whether the boost fills up by itself. */
  free = true;

  /** Puts the player back where they began. */
  home(): void {
    const at = this.jumps ? START : DRIFT_START;
    this.place(this.me, at.x, at.z, at.yaw);
  }

  get me(): Racer {
    return this.race.racers[0];
  }

  out(r: Racer): boolean {
    return r !== this.me && this.moods[r.id] === null;
  }

  friends(a: Racer, b: Racer): boolean {
    return a !== this.me && b !== this.me;
  }

  override get rough(): boolean {
    return true;
  }

  bombed(): void {
    // The blast throws them, and `damage.ts` takes a wheel, as in a race.
  }

  step(dt: number): void {
    const { me, race } = this;
    // It does not fill up in the air, or somebody could fly for ever.
    if (this.free && me.vehicle.grounded) me.fuel = Math.min(1, me.fuel + dt / REFILL.fuel);
    me.charge = Math.min(1, me.charge + dt / REFILL.charge);
    for (const r of race.racers) {
      if (this.out(r)) continue;
      if (!r.armed) race.bombs.arm(r);
      if (this.moods[r.id] === 'attacks') {
        r.fuel = Math.min(1, r.fuel + dt / REFILL.foe);
        r.charge = Math.min(1, r.charge + dt / REFILL.foe);
      }
      if (!r.ragdoll) this.move(r, dt);
      else if (r.ragdoll.age > wrecked(r.vehicle.kind)) this.stand(r);
    }
    const { x, z } = me.vehicle.pos;
    this.ramp = KICKS.find(([a, b, , long]) => Math.abs(b - z) < 9 && x > a && x < a + long) ?? this.ramp;
    this.fly(dt);
  }

  /** Brings somebody in near the player: behind them when they are after them, and in front of them otherwise. When all are there, the one that came first goes. */
  bring(mood: Mood): Racer {
    const { racers } = this.race;
    const free = racers.find((r) => this.out(r));
    const r = free ?? racers[this.next];
    if (!free) this.next = (this.next % (racers.length - 1)) + 1;
    const { pos } = this.me.vehicle;
    const hunts = mood === 'chases' || mood === 'attacks';
    let [x, z, most] = [pos.x, pos.z, -Infinity];
    for (let i = 0; i < 9; i++) {
      const a = yawOf(this.me) + (hunts ? Math.PI : 0) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.35;
      const [u, v] = this.nav.nearest(pos.x + Math.sin(a) * 28, pos.z + Math.cos(a) * 28, true);
      // Not on top of anybody, and not far from straight behind or ahead.
      const near = Math.min(...racers.filter((o) => o !== r && !this.out(o)).map((o) => Math.hypot(o.vehicle.pos.x - u, o.vehicle.pos.z - v)));
      const worth = Math.min(near, 12) - i * 0.5;
      if (worth > most) [x, z, most] = [u, v, worth];
    }
    this.moods[r.id] = mood;
    r.fuel = r.charge = 1;
    r.vehicle.body.setEnabled(true);
    this.place(r, x, z, Math.atan2(pos.x - x, pos.z - z) + (hunts ? 0 : mood === 'flees' ? Math.PI : Math.PI / 2));
    return r;
  }

  /** Sends everybody away. */
  clear(): void {
    for (const r of this.race.racers.slice(1)) this.away(r);
  }

  private away(r: Racer): void {
    this.moods[r.id] = null;
    this.place(r, -200 + r.id * 6, 342, 0);
    Object.assign(r.controls, { throttle: 0, brake: 0, steer: 0, handbrake: false, boost: false, bomb: false, move: false });
    r.vehicle.body.setEnabled(false);
  }

  private place(r: Racer, x: number, z: number, yaw: number): void {
    this.race.put(r, v3(x, this.race.track.heightAt(x, z) + 1.1, z), yaw);
    if (r === this.me) this.flight = null;
  }

  /** The player goes back to the run-up of the jump or the ramp that they are at, and is put upright anywhere else. This works at any speed. */
  override upright(r: Racer, to?: { x: number; z: number }): void {
    if (r !== this.me || !this.jumps) return super.upright(r, to);
    const { pos } = r.vehicle;
    const jump = JUMPS.find((j) => Math.abs(j.z - pos.z) < 13);
    // Whoever lands from one ramp is on the run-up of the next one already, and still wants the first one again.
    const near = (q: (typeof KICKS)[number], from: number, to: number): boolean => Math.abs(q[1] - pos.z) < 13 && pos.x > q[0] + from && pos.x < q[0] + to;
    const ramp = this.ramp && near(this.ramp, 0, 118) ? this.ramp : KICKS.find((q) => near(q, -65, 53));
    if (jump) this.place(r, runUp(jump), jump.z, Math.PI / 2);
    else if (ramp) this.place(r, ramp[0] - 60, ramp[1], Math.PI / 2);
    else this.stand(r);
    this.flight = null;
  }

  /** Measures how far and how high the player flies. */
  private fly(dt: number): void {
    const v = this.me.vehicle;
    if (this.me.ragdoll) this.flight = null;
    else if (!v.grounded) {
      this.flight ??= { from: v.pos, top: v.pos.y, seconds: 0, speed: len(v.body.linvel()) };
      this.flight.top = Math.max(this.flight.top, v.pos.y);
      this.flight.seconds += dt;
    } else if (this.flight) {
      const { from, top, seconds, speed } = this.flight;
      if (seconds > HOP) this.leap = { metres: Math.hypot(v.pos.x - from.x, v.pos.z - from.z), high: top - from.y, seconds, speed };
      this.flight = null;
    }
  }

  keep(): Kept {
    const of = (r: Racer): { at: V3; yaw: number } => ({ at: { ...r.vehicle.pos }, yaw: yawOf(r) });
    return { me: of(this.me), foes: this.race.racers.slice(1).map((r) => ({ mood: this.moods[r.id], ...of(r) })) };
  }

  restore({ me, foes }: Kept): void {
    const [x, z] = this.nav.nearest(me.at.x, me.at.z);
    this.place(this.me, x, z, me.yaw);
    foes.forEach(({ mood, at, yaw }, i) => {
      const r = this.race.racers[i + 1];
      if (!mood) return;
      this.moods[r.id] = mood;
      r.vehicle.body.setEnabled(true);
      this.place(r, at.x, at.z, yaw);
    });
  }
}
