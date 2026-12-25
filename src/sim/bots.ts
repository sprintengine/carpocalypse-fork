import { clamp } from './noise';
import type { Race, Racer } from './race';
import type { Sample } from './track';
import { easing, GRAVITY, pedalsFor } from './vehicle';

/** How fast bots take bends, compared with what the road says. */
const PUSH = 1.05;

/** Drives everybody who has no person at the wheel. */
export class Bots {
  constructor(private readonly race: Race, private readonly rand: () => number) {}

  pickBranches(r: Racer): void {
    const heavy = r.vehicle.kind === 'truck' ? 0.3 : 0.55;
    const { net } = this.race.track;
    if (net) {
      // For every place, the number of the road to take from there.
      r.branchPick = Object.keys(net.places).map((name) => {
        const out = net.ways.filter((w) => w.from === name);
        const like = out.map((w) => (w.pull ?? 1) * (w.mark === 'cut' && r.vehicle.kind === 'truck' ? 0.6 : 1));
        let pick = this.rand() * like.reduce((a, b) => a + b, 0);
        return Math.max(0, like.findIndex((l) => (pick -= l) < 0));
      });
      return;
    }
    const { branches } = this.race.track;
    r.branchPick = branches.map(() => (this.rand() < heavy ? 1 : 0));
    // Nobody can take two branches that lie beside each other.
    branches.forEach((b, i) => branches.slice(0, i).forEach((o, k) => {
      if (r.branchPick[i] && r.branchPick[k] && b.s0 < o.s1 && o.s0 < b.s1) r.branchPick[this.rand() < 0.5 ? i : k] = 0;
    }));
  }

  /** Whoever was knocked off the branch that they wanted takes the road that they are on now, or they would drive into the wall between the two. */
  private forget(r: Racer): void {
    const { track } = this.race;
    if (track.net) return;
    track.branches.forEach((b, i) => {
      if (r.branchPick[i] && r.route !== b && r.s > b.s0 + 100 && r.s < b.s1) r.branchPick[i] = 0;
    });
  }

  /** The point on the road that a bot aims for. */
  private aim(r: Racer, s: number): Sample {
    const { track } = this.race;
    if (track.net) return track.ahead(r.route, r.s, s - r.s, r.branchPick);
    const w = ((s % track.length) + track.length) % track.length;
    for (let i = 0; i < track.branches.length; i++) {
      const b = track.branches[i];
      // At the start of a branch both roads lie on top of each other, so a bot that does not want this one keeps to the other.
      const on = r.branchPick[i] ? r.route === b || r.route === track.main : r.route === b && r.s > b.s0 + 50;
      if (on && w >= b.s0 && w <= b.s1) return track.sampleAt(b, w);
    }
    return track.sampleAt(track.main, w);
  }

  /** Whoever this bot wants to ram: somebody just ahead or beside it, and people before other bots. `lane` is where they are on the road. */
  private prey(r: Racer): { id: number; lane: number } | null {
    const v = r.vehicle;
    // A bike would only throw its own rider, and in a tight bend everybody has enough to do.
    if (v.kind === 'bike' || !v.grounded || v.speed < 12 || r.finishedAt !== null || this.aim(r, r.s + v.speed).vmax * r.skill < v.speed) return null;
    const pos = v.pos;
    let best: Racer | null = null;
    let near = Infinity;
    for (const o of this.race.racers) {
      // Some leave the other bots alone, so that the whole field does not end up in one heap.
      if (o === r || o.ragdoll || o.burn || o.finishedAt !== null || (o.bot && (r.id + o.id) % 3)) continue;
      const q = o.vehicle.pos;
      const [dx, dz] = [q.x - pos.x, q.z - pos.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const side = Math.abs(dx * -v.fwd.z + dz * v.fwd.x);
      if (ahead < -2 || ahead > 38 || side > 3.5 + ahead * 0.35 || Math.abs(q.y - pos.y) > 3) continue;
      const far = ahead + side + (o.bot ? 25 : 0);
      if (far < near) [best, near] = [o, far];
    }
    if (!best) return null;
    const p = this.aim(r, best.s);
    const q = best.vehicle.pos;
    return { id: best.id, lane: (q.z - p.z) * p.tx - (q.x - p.x) * p.tz };
  }

  /** Keeps a place across the road clear of whatever stands in the way. Bots pass on the side where they already are, and those in the middle spread out. */
  private past(r: Racer, lane: number): number {
    const { track } = this.race;
    const next = track.net && r.route.next?.[r.branchPick[r.route.end!]];
    for (const route of next ? [r.route, next] : [r.route]) {
      for (const post of route.posts ?? []) {
        const gap = track.apart(r.s, post.s);
        if (gap < -post.r - 4 || gap > 80) continue;
        const [p, { pos, spec }] = [this.aim(r, r.s), r.vehicle];
        const own = (pos.z - p.z) * p.tx - (pos.x - p.x) * p.tz - post.lane;
        const lap = Math.floor(r.progress / track.length);
        const side = gap < 30 || Math.abs(own) > 2 ? Math.sign(own) || 1 : (r.id + lap + Math.round(post.s)) % 2 ? 1 : -1;
        return post.lane + side * Math.max((lane - post.lane) * side, post.r + spec.wheelX + 2);
      }
    }
    return lane;
  }

  /** The speed at which a bot can still make the turn where a branch leaves the main road or meets it again. The road itself knows only its own bends. */
  private join(r: Racer): number {
    const { track } = this.race;
    if (track.net) return Infinity;
    // The turn into a branch counts as well as the turn out of it.
    if (r.route === track.main && !track.branches.some((b, i) => r.branchPick[i] && Math.abs(b.s0 - r.s) < 60)) return Infinity;
    let most = Infinity;
    for (let d = 0; d <= 60; d += 10) {
      const [p, q] = [this.aim(r, r.s + d), this.aim(r, r.s + d + 20)];
      const turn = Math.acos(clamp(p.tx * q.tx + p.tz * q.tz, -1, 1));
      const slow = clamp(Math.sqrt(9.5 / (turn / 20 + 1e-4)), 11, 60);
      most = Math.min(most, Math.sqrt(slow * slow + 2 * 7 * d));
    }
    return most;
  }

  /** The side of the main road from which a bot turns into the branch that it wants, once that is near. */
  private towards(r: Racer): number | undefined {
    const { track } = this.race;
    if (track.net || r.route !== track.main) return undefined;
    const b = track.branches.find((o, i) => r.branchPick[i] && track.apart(r.s, o.s0) > 0 && track.apart(r.s, o.s0) < 130);
    if (!b) return undefined;
    const [p, q] = [track.sampleAt(track.main, b.s0 + 50), track.sampleAt(b, b.s0 + 50)];
    return Math.sign((q.z - p.z) * p.tx - (q.x - p.x) * p.tz) * (p.half - 3.5);
  }

  /** Whether somebody is close behind a bot that has boost to spare for a bomb. They do it to people more often than to each other. */
  private chased(r: Racer): boolean {
    if (r.fuel < 0.4 || r.dropped < 20 || !r.bot || r.vehicle.speed < 12) return false;
    const { pos, fwd } = r.vehicle;
    return this.race.racers.some((o) => {
      if (o === r || (o.bot && (o.id + r.id) % 4) || !o.vehicle.crewed) return false;
      const way = o.vehicle.pos;
      const [dx, dy, dz] = [way.x - pos.x, way.y - pos.y, way.z - pos.z];
      const back = -(dx * fwd.x + dz * fwd.z);
      return back > 9 && back < 24 && Math.abs(dx * -fwd.z + dz * fwd.x) < 2.5 && Math.abs(dy) < 4;
    });
  }

  /** How steep the ground is where somebody in the air comes down, in radians. It is negative downhill. */
  private slope(r: Racer): number {
    const { track } = this.race;
    const { pos, body } = r.vehicle;
    const vel = body.linvel();
    const pace = Math.hypot(vel.x, vel.z);
    if (pace < 5) return 0;
    let t = 0.1;
    const floor = (d: number): number => track.floorAt(pos.x + (vel.x / pace) * d, pos.y, pos.z + (vel.z / pace) * d);
    while (t < 3 && pos.y - 0.8 + vel.y * t - (GRAVITY * t * t) / 2 > floor(pace * t)) t += 0.1;
    return Math.atan2(floor(pace * t + 2) - floor(pace * t - 2), 4);
  }

  drive(r: Racer): void {
    this.forget(r);
    const v = r.vehicle;
    const pos = v.pos;
    const speed = Math.max(0, v.speed);
    const look = 7 + speed * 0.55;
    const target = this.aim(r, r.s + look);

    const prey = this.prey(r);
    // Move over for anybody slower who is just ahead.
    let push = 0;
    for (const o of this.race.racers) {
      if (o === r) continue;
      const q = o.vehicle.pos;
      const dx = q.x - pos.x;
      const dz = q.z - pos.z;
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      if (ahead < 0 || ahead > 6 + speed * 0.7 || Math.abs(q.y - pos.y) > 4) continue;
      const side = dx * -v.fwd.z + dz * v.fwd.x;
      if (o.id !== prey?.id && Math.abs(side) < 3 && o.vehicle.speed < speed + 1) push += (side > 0 ? -1 : 1) * (3 - Math.abs(side)) * 1.3;
    }
    // Most of them see a bomb on the road in time.
    for (const b of this.race.bombs.list) {
      const [dx, dz] = [b.pos.x - pos.x, b.pos.z - pos.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const side = dx * -v.fwd.z + dz * v.fwd.x;
      if ((r.id + b.id) % 3 && ahead > 0 && ahead < 8 + speed && Math.abs(side) < 2.8 && Math.abs(b.pos.y - pos.y) < 4) push += (side > 0 ? -1 : 1) * (2.8 - Math.abs(side)) * 1.4;
    }
    // Bots go for about two thirds of the strips, and for different ones on each lap. They land in the middle of the road.
    let line = v.nitro > 0 ? 0 : r.lane;
    line = this.towards(r) ?? line;
    // Before a gap they stay in the lane that they are in, because whoever crosses the road there also crosses it in the air.
    const gap = [0.4, 0.8, 1.2, 1.6].some((t) => !this.aim(r, r.s + speed * t).solid);
    if (gap) {
      const p = this.aim(r, r.s);
      line = (pos.z - p.z) * p.tx - (pos.x - p.x) * p.tz;
    }
    const lap = Math.floor(r.progress / this.race.track.length);
    this.race.boosts.forEach((b, i) => {
      const far = b.s - r.s;
      const mine = this.race.track.net ? b.route === r.route : far > -4 && far < 60 && this.aim(r, b.s) === this.race.track.sampleAt(b.route, b.s);
      if (far > -4 && far < 60 && mine && (r.id * 7 + i * 3 + lap * 5) % 11 < 7) line = b.lane;
    });
    // Go for whoever they are after, instead of the empty road.
    if (prey && !gap) line = prey.lane;
    const lane = clamp(this.race.calamity?.lane(r, this.past(r, line + push)) ?? this.past(r, line + push), Math.min(0, 2.2 - target.half), Math.max(0, target.half - 2.2));
    const tx = target.x - target.tz * lane - pos.x;
    const tz = target.z + target.tx * lane - pos.z;
    const ahead = tx * v.fwd.x + tz * v.fwd.z;
    const side = tx * -v.fwd.z + tz * v.fwd.x;
    const c = r.controls;
    const vel = v.body.linvel();
    const slip = speed > 6 ? Math.atan2(vel.x * -v.fwd.z + vel.z * v.fwd.x, speed) : 0;
    // A bike always slides round a bend, so what counts is where it goes and not where its nose points.
    const bike = v.kind === 'bike';
    const angle = Math.atan2(side, ahead) - (bike ? slip : 0);
    // The others countersteer a little when the back slides out.
    c.steer = clamp((angle + (bike ? 0 : slip * 0.4)) * 2.6, -1, 1);
    const bend = this.aim(r, r.s + speed * 0.35);
    const hot = !!this.race.track.map.lava;
    const join = this.join(r);
    // The road knows how fast its bends are with tyres that all hold equally well, and the back ones hold less.
    const limit = Math.min(Math.min(bend.vmax, join) * r.skill * PUSH, this.race.calamity?.most(r) ?? Infinity);
    c.throttle = speed < limit ? easing(c.steer, speed) : 0;
    c.brake = speed > limit + 2.5 ? clamp((speed - limit) / 7, 0.2, 1) : 0;
    if (Math.abs(angle) > 1.3 && speed > 8) c.brake = 0.6;
    c.handbrake = false;
    // They blast into somebody, and otherwise use it wherever the road stays fast for a moment.
    // Whoever has too much speed flies past the landing of a jump.
    const jump = [1, 1.5, 2, 2.5].some((t) => !this.aim(r, r.s + speed * t).solid);
    const clear = !jump && (this.race.calamity?.most(r) ?? Infinity) > speed && join > v.spec.vmax && this.aim(r, r.s + speed * 0.8).vmax * r.skill > v.spec.vmax * (hot ? 1.1 : 0.9);
    c.boost = r.fuel > (v.lit ? 0 : prey ? 0.1 : 0.25) && Math.abs(angle) < (prey ? 0.3 : 0.2) && clear;
    c.bomb = this.chased(r);
    c.move = this.race.moves.wise(r, (metres) => Math.abs(angle) < 0.2 && join > speed && [0.2, 0.4, 0.6, 0.8, 1].every((t) => {
      const p = this.aim(r, r.s + metres * t);
      return p.solid && p.vmax * r.skill > speed;
    }));
    // They slide through wide bends on purpose, because that earns boost. A bike would fall over, and beside lava it ends badly.
    if (!hot && v.kind !== 'bike' && !v.lit && r.fuel < 0.4 && speed > 17 && bend.vmax < 45 && bend.half > 5 && Math.abs(angle) > 0.07 && Math.abs(angle) < 0.6 && r.offTrack < -2 && !prey) {
      c.handbrake = true;
      // Halfway round is enough. Whoever keeps turning in comes round too far.
      const out = -slip * Math.sign(angle);
      c.steer = Math.sign(angle) * (out < 0.4 ? 1 : clamp(0.4 + (0.65 - out) * 2.5, -1, 1));
    }
    if (!v.grounded) {
      // Most of them tilt to match the ground, and some forget it.
      Object.assign(c, (r.id + Math.floor(r.s / 90)) % 4 ? pedalsFor(this.slope(r), vel.y) : { throttle: 0.5, brake: 0 });
      c.steer = 0;
    }
    if (r.trouble > 1.1 && r.trouble < 2.3 && v.grounded) {
      // Back away from whatever we are stuck on.
      c.throttle = 0;
      c.brake = 1;
      c.steer = -Math.sign(angle || 1);
    }
  }

  /** Bots push when they are behind the people, and ease off only a little when they are far ahead. */
  help(): void {
    const { racers } = this.race;
    const lead = racers.reduce((m, r) => (r.bot ? m : Math.max(m, r.progress)), -Infinity);
    if (lead === -Infinity) return;
    for (const r of racers) if (r.bot) r.vehicle.boost = 1 - clamp((r.progress - lead) / 260, -0.1, 0.08);
  }
}
