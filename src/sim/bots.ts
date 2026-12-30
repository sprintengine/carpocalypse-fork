import { clamp, lerp } from './noise';
import { PRO, slipOn } from './tyre';
import { dot } from './vec';
import type { Race, Racer } from './race';
import type { Post, Sample } from './track';
import type { Boost } from './boosts';
import { TOP, type Bite } from './cast';
import { CALM, Hunts, ICE } from './hunt';
import { Line } from './line';
import { Quick } from './quick';
import { FIRE, HOP, OIL } from './moves';
import { PIT } from './pit';
import { easing, fireproof, GRAVITY, isBig, pedalsFor } from './vehicle';

/** How fast bots land behind a crest, compared with what the road says. */
const PUSH = 1.05;
/**
 * How well they drive. `bends` is how fast they take bends, compared with what the road says, and faster than in carnage they come off more than they win.
 * `keep` is how much of their boost they save, and `room` how fast the road ahead has to be before they use it, compared with their top speed.
 */
const DRIVE: Record<Bite, { bends: number; keep: number; room: number }> = {
  easy: { bends: 1.05, keep: 0.25, room: 1 },
  carnage: { bends: 1.2, keep: 0.05, room: 0.8 },
};
/**
 * How they judge a bend with the car that everybody drives: how much of the tyres they use, how much less of it on ice, how much of it
 * on a narrow road, how hard they brake in m/s², how many seconds they need to begin with that, and how fast they go beside somebody and with a wheel gone.
 */
const PACE = { tyres: 0.8, slick: 0.1, narrow: 0.8, brakes: 8.5, late: 0.25, beside: 0.93, lame: 0.9 };
/** How much closer to the limit they drive in anger. */
const FURY = 1.06;
/** In an easy race they give up to so much less in front of the leading person, within so many metres. */
const WAITS = { most: 0.16, over: 60 };
/** Below this much grip they lift off when they slide towards the edge. */
const SLICK = 0.95;
/** Whoever rams somebody stays this far from the edge of the road, in metres. */
const EDGE = 2;
/** How hard they can count on stopping a slide to the side, in m/s² on dry ground, how long they need to begin, in seconds, and how much road they want to have left then, in metres. */
const CATCH = { hold: 6, late: 0.25, room: 1.2 };
/** They look for crests in every step with this number. */
const LOOK = 5;
/** With less grip than this they stay in their lane instead of cutting bends. */
const GLAZE = 0.45;
/** How much of a gain counts when they choose between roads, in seconds, how often they still take a road that is much slower, compared with the fastest, so that none of them is ever empty, and for how many metres from the start the crowd takes any road, because all of them do not fit into the fastest one. */
const CHOICE = { gain: 1.5, least: 0.3, crowd: 900 };
/** How hard they count on braking before a bend, in m/s² on dry ground, how long they need to begin, in seconds, and how many seconds ahead they look. */
const BRAKES = { hold: 6, late: 0.35, ahead: 3 };
/** For so many seconds after the start they take bends with this much of the speed that the road says while somebody is so near, in metres. */
const CROWDED = { time: 36, near: 14, bends: 0.85, pace: 0.9 };
/** So many metres behind a strip that pushes them, they take the bends so much slower. */
const STRIP = { after: 40, pace: 0.85 };
/** They think of a gap in the road from so many metres before it, jump so many metres from its edge or further, and so many times as fast as they need to. */
const LEAP = { look: 110, edge: 3.5, spare: 1.08 };
/** They cut a bend from this many radians a metre on, and stay so many metres away from the edge while they do. */
const CUT = { from: 0.004, full: 0.016, edge: 3.2 };
/** On a map with lava, whoever may not fall into it once more stays so many metres further from the edge, and takes bends a little slower. */
const WARY = { edge: 1.4, pace: 0.95 };
/** How far from the edge a bike wants to be when it comes down from a hop. */
const LANDING = 3;

/** So many metres before and behind something that stands or moves on the road, they save their boost as in an easy race. */
const CAREFUL = 200;

/** Drives everybody who has no person at the wheel. */
export class Bots {
  /** How fast each bot may go over the crest that it has seen. */
  private readonly crests: (number | null)[] = [];
  private readonly hunts: Hunts;
  private readonly fast: Line;
  private readonly effort: number[] = [];
  /** Who takes it easier for a while, to let others catch up. They need no boost for that. */
  private readonly eases: boolean[] = [];
  /** The lane in which each of them takes the next jump. */
  private readonly lanes: (number | null)[] = [];

  constructor(private readonly race: Race, private readonly rand: () => number) {
    this.fast = Line.of(race.track);
    this.hunts = new Hunts(race);
  }

  pickBranches(r: Racer): void {
    const heavy = isBig(r.vehicle.kind) ? 0.3 : 0.55;
    // Everybody takes a shortcut now and then, but in carnage they know which ones are worth it.
    const quick = Quick.of(this.race.track);
    const worth = (loses: number, s: number): number => (this.race.bite === 'easy' || (s < CHOICE.crowd && this.race.time < CALM) ? 1 : Math.max(CHOICE.least, Math.exp(-loses / CHOICE.gain)));
    const { net } = this.race.track;
    if (net) {
      // For every place, the number of the road to take from there.
      r.branchPick = Object.keys(net.places).map((name) => {
        const out = net.ways.filter((w) => w.from === name);
        const like = out.map((w) => (w.pull ?? 1) * (w.mark === 'cut' && isBig(r.vehicle.kind) ? 0.6 : 1) * worth(quick.way(w.name), net.places[w.from]));
        let pick = this.rand() * like.reduce((a, b) => a + b, 0);
        return Math.max(0, like.findIndex((l) => (pick -= l) < 0));
      });
      return;
    }
    const { branches } = this.race.track;
    r.branchPick = branches.map((b, i) => (!b.start && this.rand() < heavy / (heavy + (1 - heavy) * worth(-quick.branches[i], b.s0)) ? 1 : 0));
    // Nobody can take two branches that lie beside each other.
    branches.forEach((b, i) => branches.slice(0, i).forEach((o, k) => {
      if (r.branchPick[i] && r.branchPick[k] && b.s0 < o.s1 && o.s0 < b.s1) r.branchPick[this.rand() < 0.5 ? i : k] = 0;
    }));
  }

  /** Whoever was pushed past the branch that they wanted stays on the main road, and so does whoever is put back beside it. They would drive across the land to it otherwise. */
  missed(r: Racer, route = r.route, s = r.s, after = 70): void {
    const { track } = this.race;
    if (track.net || route !== track.main) return;
    track.branches.forEach((b, i) => {
      if (s > b.s0 + after && s < b.s1) r.branchPick[i] = 0;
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
      // Nobody picks a road from the start. They are on it or not.
      const on = b.start ? r.route === b : r.branchPick[i] ? r.route === b || r.route === track.main : r.route === b && r.s > b.s0 + 50;
      if (on && w >= b.s0 && w <= b.s1) return track.sampleAt(b, w);
    }
    return track.sampleAt(track.main, w);
  }

  /** How much the road turns to the right between two distances ahead, in radians a metre. */
  private bends(r: Racer, from: number, to: number): number {
    const [p, q] = [this.aim(r, r.s + from), this.aim(r, r.s + to)];
    return Math.atan2(p.tx * q.tz - p.tz * q.tx, p.tx * q.tx + p.tz * q.tz) / (to - from);
  }

  /** Whether the next fall into the lava is one too many for them. */
  private wary(r: Racer): boolean {
    return !!this.race.track.map.lava && !!this.race.rules?.wary(r);
  }

  /** The way through the bends: from the outside to the inside and out again, so that it is as wide as the road lets it be. */
  private cuts(r: Racer, target: Sample): number {
    const { track } = this.race;
    // The inside of a bend is where the lava is near.
    if (this.wary(r)) return r.lane;
    const speed = Math.max(8, r.vehicle.speed);
    // Where roads part or meet, and beside a post, the inside of the bend is full of things.
    const near = (s: number): boolean => Math.abs(track.apart(r.s, s)) < 70;
    // And while something big comes down, everybody watches that.
    if (this.looms(r) || r.route.posts?.some((q) => near(q.s))) return r.lane;
    if (track.net ? near(r.route.s0) || near(r.route.s1) : track.branches.some((b) => !b.start && (near(b.s0) || near(b.s1)))) return r.lane;
    const amount = (k: number): number => Math.sign(k) * clamp((Math.abs(k) - CUT.from) / (CUT.full - CUT.from), 0, 1);
    const [here, soon] = [amount(this.bends(r, speed * 0.3, speed * 1.1)), amount(this.bends(r, speed * 1.4, speed * 2.4))];
    const room = Math.max(0, target.half - CUT.edge);
    const want = here ? here : -soon * 0.7;
    return r.lane * (1 - Math.abs(want)) + want * room * 0.8;
  }

  /**
   * Looks for a crest that throws them into the air at this speed. Nobody can steer up there, so they have to leave the
   * ground straight, and so slowly that they come down on the road and not beside the next bend. That speed is what this
   * returns, or null without a crest.
   */
  private crest(r: Racer): number | null {
    const { speed, weight } = r.vehicle;
    const g = GRAVITY * (this.race.rules?.even ? 1 : weight.fall);
    if (speed < 14 || r.offTrack > -1) return null;
    const step = 5;
    const road = Array.from({ length: Math.ceil((speed * 3.4) / step) }, (_, i) => this.aim(r, r.s + i * step));
    for (let i = 1; i * step < speed * 1.1; i++) {
      const [a, p, b] = [road[i - 1], road[i], road[i + 1]];
      // Where two roads part, the next point may be on the other one.
      if ([a, b].some((q) => Math.hypot(q.x - p.x, q.z - p.z) > step * 1.3)) return null;
      if (!p.solid || !b.solid || ((a.y - 2 * p.y + b.y) / step ** 2) * speed ** 2 > -g) continue;
      const up = ((p.y - a.y) / step) * speed;
      const high = (k: number): number => p.y + up * (((k - i) * step) / speed) - (g * (((k - i) * step) / speed) ** 2) / 2;
      let k = i + 1;
      while (k < road.length - 1 && high(k) > road[k].y + 0.3) k++;
      if (k < i + 3) continue;
      const q = road[k];
      // How far beside the road they come down, if they leave the ground along it.
      const off = Math.abs((p.x + p.tx * (k - i) * step - q.x) * -q.tz + (p.z + p.tz * (k - i) * step - q.z) * q.tx);
      const most = off < q.half * 0.7 ? Infinity : speed * Math.sqrt((q.half * 0.7) / off);
      // Nobody can brake in the air either.
      return Math.min(most, q.vmax * PUSH);
    }
    return null;
  }

  /** How fast they have to be at the edge of the next gap in the road to come down behind it, and how far away it is. */
  private leap(r: Racer): { need: number; far: number } | null {
    let far = 0;
    while (this.aim(r, r.s + far).solid) if ((far += 4) > LEAP.look) return null;
    let wide = 4;
    while (!this.aim(r, r.s + far + wide).solid) if ((wide += 4) > LEAP.look) return null;
    if (far < 4) return null;
    const [run, lip, land] = [this.aim(r, r.s + far - 8), this.aim(r, r.s + far - 4), this.aim(r, r.s + far + wide)];
    const long = Math.hypot(land.x - lip.x, land.z - lip.z);
    const up = (lip.y - run.y) / Math.max(1, Math.hypot(lip.x - run.x, lip.z - run.z));
    const fall = up * long + lip.y - land.y;
    return fall > 0.5 ? { need: Math.sqrt((GRAVITY * r.vehicle.weight.fall * long * long) / (2 * fall)) * LEAP.spare, far } : null;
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
        const row = route.posts!.filter((q) => Math.abs(q.s - post.s) < 1);
        if (row.length > 1) return this.between(row, own + post.lane, spec.wheelX, p.half);
        const lap = Math.floor(r.progress / track.length);
        const side = gap < 30 || Math.abs(own) > 2 ? Math.sign(own) || 1 : (r.id + lap + Math.round(post.s)) % 2 ? 1 : -1;
        return post.lane + side * Math.max((lane - post.lane) * side, post.r + spec.wheelX + 2);
      }
    }
    return lane;
  }

  /** The way through several posts that stand side by side: the free place that is nearest to where they are. */
  private between(row: Post[], own: number, wheelX: number, half: number): number {
    const tight = (lane: number): number => Math.min(half - 1.2 - wheelX - Math.abs(lane), ...row.map((q) => Math.abs(lane - q.lane) - q.r - wheelX));
    let [best, least] = [0, Infinity];
    for (let lane = -half; lane <= half; lane += 0.5) {
      // Less than this much room is worth a longer way.
      const cost = Math.abs(lane - own) * 0.3 + Math.max(0, 1.4 - tight(lane)) * 8;
      if (cost < least) [best, least] = [lane, cost];
    }
    // In a bend they come out a little beside the lane that they want, so they aim further.
    return best + (best - own) * 0.5;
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

  /** How fast they may go now to be slow enough for every bend ahead. The road thinks of better brakes than they have, and in the air they have none. */
  private brakes(r: Racer, hold: number, speed: number): number {
    let most = Infinity;
    for (let d = 10; d <= speed * BRAKES.ahead; d += 10) most = Math.min(most, Math.sqrt(this.aim(r, r.s + d).vmax ** 2 + 2 * BRAKES.hold * hold * Math.max(0, d - speed * BRAKES.late)));
    return most;
  }

  /** Whether a strip lies on the way that they take. */
  private meets(r: Racer, { route, s }: Boost): boolean {
    const { track } = this.race;
    return track.net ? route === r.route || route === r.route.next?.[r.branchPick[r.route.end!]] : this.aim(r, s) === track.sampleAt(route, s);
  }

  /** How fast they may go now on the racing line, with tyres that hold so well, to be slow enough for all of it that lies ahead, or for the next `far` metres. */
  private pace(r: Racer, hold: number, speed: number, far = Infinity): number {
    const { spec, weight } = r.vehicle;
    const bike = r.vehicle.kind === 'bike';
    const down = GRAVITY * weight.fall;
    // Sideways in m/s², of what the tyres can do.
    const full = spec.grip * (bike ? 1 : weight.grip) * GRAVITY * PACE.tyres;
    const now = this.aim(r, r.s);
    const ground = (p: Sample): number => (this.race.track.map.grip?.(p.x, p.z) ?? 1) * (p.grip ?? 1);
    const here = hold / ground(now);
    // A strip pushes them on although they brake, so they come to the bend behind it slower.
    const { track, boosts } = this.race;
    const strips: number[] = [];
    for (const b of boosts) {
      const far = track.apart(r.s, b.s);
      if (far > -STRIP.after && far < speed * 3 && this.meets(r, b)) strips.push(far);
    }
    let most = Infinity;
    for (let d = 0; d <= Math.min(far, speed * 3 + 10); d += 6) {
      const p = this.aim(r, r.s + d);
      if (!p.solid) continue;
      const { turn, rise } = this.fast.at(p);
      const there = here * ground(p);
      const side = full * lerp(PACE.narrow, 1, clamp((p.half - 5) / 3, 0, 1)) * there * (1 - PACE.slick * clamp((1 - there) / 0.5, 0, 1));
      const holds = side - Math.sign(turn) * (p.tilt ?? 0) * down;
      // Over a crest there is less weight on the tyres, and in a dip there is more.
      const need = Math.abs(turn) - (side / down) * clamp(rise, -0.05, 0.02) * clamp(Math.abs(turn) / 0.01, 0, 1);
      const fast = (need > 1e-4 ? Math.sqrt(Math.max(9, holds / need)) : 99) * (strips.some((b) => d > b && d < b + STRIP.after) ? STRIP.pace : 1);
      // Downhill the brakes also have to hold the weight.
      most = Math.min(most, Math.sqrt(Math.max(fast * fast * 0.8, fast * fast + 2 * PACE.brakes * Math.min(hold, there) * Math.max(0, d - speed * PACE.late) - 2 * down * (now.y - p.y))));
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

  /** Whether somebody is close behind a bot that has boost to spare for a bomb. They do it to people more often than to each other, and the cunning ones do it most. Nobody waits for a better moment who has to keep `bars` behind them, or who is about to go out. */
  private chased(r: Racer, bars: Racer | null): boolean {
    const now = !!bars || this.race.rules?.marked === r;
    const rest = now ? 0 : (28 - 16 * (r.mind?.sly ?? 0.4)) * (this.race.bite === 'easy' ? 2 : 1);
    if (!r.armed || r.fuel < 0.4 || r.dropped < rest || !r.bot || r.vehicle.speed < 12) return false;
    const { pos, fwd } = r.vehicle;
    return this.race.racers.some((o) => {
      if (!this.race.foes(r, o) || (bars ? o !== bars : !now && o.bot && (o.id + r.id) % 4) || !o.vehicle.crewed) return false;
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

  /** Whether a calamity is under way close to them. */
  private looms(r: Racer): boolean {
    const { calamity, track } = this.race;
    if (typeof calamity?.since !== 'number' || calamity.age >= calamity.plan.end) return false;
    // It may have come a long way since it met the leader.
    const { pos } = r.vehicle;
    const now = calamity.plan.at(calamity.age);
    return Math.abs(track.apart(r.s, calamity.plan.meets(r.route).s)) < CAREFUL || (!!now && Math.hypot(now.a.x - pos.x, now.a.z - pos.z) < CAREFUL);
  }

  /** Whether something on the road or above it needs time to get round. A heist lives from tankers that others can catch, so nobody hurries there either. */
  private careful(r: Racer): boolean {
    const { pickups, rules, track } = this.race;
    if (rules?.even || pickups?.threatens(r)) return true;
    const near = (s: number): boolean => Math.abs(track.apart(r.s, s)) < CAREFUL;
    const next = track.net && r.route.next?.[r.branchPick[r.route.end!]];
    if ([r.route, next].some((q) => q && q.posts?.some((o) => near(o.s)))) return true;
    return this.looms(r);
  }

  drive(r: Racer): void {
    const v = r.vehicle;
    const pos = v.pos;
    const bike = v.kind === 'bike';
    const speed = Math.max(0, v.speed);
    const hold = this.hunts.hold(r);
    this.missed(r);
    // Whoever drives the car of a race. In a heist they drive as they always did.
    const own = (v.pro || !!v.ride) && !this.race.rules?.even;
    const effort = own ? this.effort[r.id] ?? 1 : 1;
    const look = 7 + speed * (own ? (bike ? 0.7 : 0.6) : 0.55);
    const target = this.aim(r, r.s + look);

    const hunt = this.hunts.of(r);
    const prey = hunt?.prey;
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
    // Half of them see a trail of oil or fire in time. The puddles overlap, so only the one that is most in the way counts.
    let dodge = 0;
    const { pools, flames } = this.race.moves;
    for (const p of fireproof(v) ? pools : [...pools, ...flames]) {
      if (p.lit && fireproof(v)) continue;
      const [dx, dz] = [p.pos.x - pos.x, p.pos.z - pos.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const side = dx * -v.fwd.z + dz * v.fwd.x;
      const near = (flames.includes(p) ? FIRE.wide : OIL.wide) + v.spec.half.x + 0.4 - Math.abs(side);
      if ((r.id + p.owner) % 2 && ahead > 0 && ahead < 8 + speed && near > Math.abs(dodge) && Math.abs(p.pos.y - pos.y) < 4) dodge = side > 0 ? -near : near;
    }
    // Barrels roll towards whoever comes from behind, so they look further ahead for those.
    for (const b of this.race.moves.barrels) {
      const [dx, dz] = [b.pos.x - pos.x, b.pos.z - pos.z];
      const ahead = dx * v.fwd.x + dz * v.fwd.z;
      const side = dx * -v.fwd.z + dz * v.fwd.x;
      if ((r.id + b.owner) % 2 && ahead > 0 && ahead < 8 + speed && Math.abs(side) < 2.4 && Math.abs(b.pos.y - pos.y) < 4) push += (side > 0 ? -1 : 1) * (2.4 - Math.abs(side)) * 1.4;
    }
    push += dodge * 1.4;
    // Bots go for about two thirds of the strips, and for different ones on each lap. They land in the middle of the road.
    const best = this.fast.at(target);
    const wide = Math.max(0, target.half - 3);
    let line = own ? best.lane + r.lane * 0.15 * (1 - clamp(Math.abs(best.lane) / Math.max(1, wide), 0, 1)) : v.nitro > 0 ? 0 : hold < GLAZE ? r.lane : this.cuts(r, target);
    line = this.towards(r) ?? line;
    // Before a gap they stay in the lane that they are in, because whoever crosses the road there also crosses it in the air.
    if ((Math.round(this.race.time / this.race.world.timestep) + r.id) % LOOK === 0) this.crests[r.id] = v.grounded && !bike ? this.crest(r) : null;
    const crest = this.crests[r.id] ?? null;
    const hole = [0.4, 0.8, 1.2, 1.6].some((t) => !this.aim(r, r.s + speed * t).solid);
    const gap = hole || crest !== null;
    const now = this.aim(r, r.s);
    const across = (pos.z - now.z) * now.tx - (pos.x - now.x) * now.tz;
    // They pick that lane once. If they followed the lane that they are in, they would go on drifting to the edge.
    if (!gap) this.lanes[r.id] = null;
    else if (!own) line = across;
    else line = this.lanes[r.id] ??= clamp(across, -Math.max(0, now.half - LEAP.edge), Math.max(0, now.half - LEAP.edge));
    const vel = v.body.linvel();
    // Where they end up if they begin now to stop going to the side. Beyond the edge, everything else has to wait.
    const slide = vel.z * now.tx - vel.x * now.tz;
    const ends = across + slide * CATCH.late + (slide * Math.abs(slide)) / (2 * CATCH.hold * hold);
    const slips = v.grounded && !gap && !r.fury && Math.abs(ends) > now.half - CATCH.room && ends * slide > 0;
    const lap = Math.floor(r.progress / this.race.track.length);
    this.race.boosts.forEach((b, i) => {
      const far = b.s - r.s;
      const mine = this.race.track.net ? b.route === r.route : far > -4 && far < 60 && this.aim(r, b.s) === this.race.track.sampleAt(b.route, b.s);
      if (far > -4 && far < 60 && mine && (own || !b.heavy) && (r.id * 7 + i * 3 + lap * 5) % 11 < 7) line = b.lane;
    });
    // Whoever is after somebody lets them hang there.
    const wish = prey ? null : this.race.pickups?.wish(r, lap) ?? null;
    if (wish !== null && !gap) line = wish;
    const pit = gap ? null : this.race.pits?.lane(r) ?? null;
    if (this.race.pickups?.wise(r)) this.race.pickups.call(r);
    // Go for whoever they are after, instead of the empty road.
    // In a tight bend everybody has enough to do, unless it is a matter of honour.
    const later = this.aim(r, r.s + speed * 0.8).vmax;
    const busy = !r.fury && later * r.skill < speed;
    const ram = hunt && !slips && !gap && !busy && pit === null ? this.hunts.aim(r, hunt) : null;
    // Whoever is out for revenge does not care where the road ends.
    const wary = this.wary(r);
    const brave = ram && r.fury && !wary ? 4 : 0;
    if (ram) line = ram.lane;
    // Whoever they are after may still be behind them, so they get in the way and let them come.
    const waits = r.fury ? this.hunts.waits(r) : null;
    if (waits && !gap) line = waits.lane;
    // Somebody behind them must not get past, so they stay right in front of them.
    const bars = this.race.rules?.bars(r) ?? null;
    if (bars && !gap && !ram && !busy && bars.route === r.route) line = this.hunts.place(bars);
    if (pit !== null) line = pit;
    // Whoever is about to go out uses all that they have.
    const hurry = this.race.rules?.marked === r;
    // Whoever slides goes back at least to the middle, and further where the bend goes that way.
    const free = this.past(r, !slips ? line + push : slide > 0 ? Math.min(0, line) : Math.max(0, line));
    let want = this.race.calamity?.lane(r, free) ?? free;
    want = this.race.railway?.lane(r, want) ?? want;
    want = this.race.pickups?.lane(r, want) ?? want;
    // In a bend they come out a little beside the lane that they want. That is too close to a boulder, so they aim further.
    if (want !== free) want += (want - across) * 0.5;
    const edge = 2.2 + (wary ? WARY.edge : 0);
    const lane = clamp(want, Math.min(0, edge - target.half) - brave, Math.max(0, target.half - edge) + brave);
    let tx = target.x - target.tz * lane - pos.x;
    let tz = target.z + target.tx * lane - pos.z;
    if (ram?.near) {
      // They go straight for them, but most of them stop at the edge.
      const { at } = ram;
      const most = Math.max(0, at.half - EDGE - (wary ? WARY.edge : 0)) + brave;
      const out = clamp(ram.lane, -most, most) - ram.lane;
      [tx, tz] = [ram.x - at.tz * out - pos.x, ram.z + at.tx * out - pos.z];
    }
    const ahead = tx * v.fwd.x + tz * v.fwd.z;
    const side = tx * -v.fwd.z + tz * v.fwd.x;
    const c = r.controls;
    const slip = speed > 6 ? Math.atan2(vel.x * -v.fwd.z + vel.z * v.fwd.x, speed) : 0;
    // A bot's bike always slides round a bend, so what counts is where it goes and not where its nose points.
    const angle = Math.atan2(side, ahead) - (bike ? slip : 0);
    // The others countersteer a little when the back slides out.
    c.steer = clamp((angle + (bike ? 0 : slip * 0.4)) * (own && bike ? 1.6 : 2.6), -1, 1);
    let used = 0;
    if (own && !bike) {
      // The arc that leads from the way that they go now to the point that they aim for.
      const course = Math.atan2(side, ahead) - slip;
      const arc = (2 * Math.sin(clamp(course, -1.5, 1.5))) / Math.max(6, Math.hypot(tx, tz));
      const { front, grip } = v.spec;
      const most = grip * v.weight.grip * GRAVITY * hold * 0.9;
      used = clamp((speed * speed * Math.abs(arc)) / most, 0, 1);
      const peak = slipOn(hold, v.mud).peak * v.weight.peak;
      const spin = -dot(v.body.angvel(), v.up);
      const bite = Math.sign(arc) * peak * (2 / Math.PI) * Math.asin(used);
      const lock = lerp(PRO.lock[0], PRO.lock[1], clamp(speed / PRO.fast, 0, 1));
      c.steer = clamp((slip * (1 - PRO.help) + (front * spin) / Math.max(speed, 6) + bite) / lock, -1, 1);
    }
    const bend = this.aim(r, r.s + speed * 0.35);
    const hot = !!this.race.track.map.lava;
    const join = this.join(r);
    // The road knows how fast its bends are with tyres that all hold equally well, and the back ones hold less.
    const danger = Math.min(this.race.calamity?.most(r) ?? Infinity, this.race.fair?.most(r) ?? Infinity, this.race.railway?.most(r) ?? Infinity);
    // Beside somebody else there is no room for a slide.
    const beside = !r.fury && this.race.racers.some((o) => o !== r && !o.vehicle.ghost && Math.abs(o.vehicle.pos.y - pos.y) < 4 && Math.hypot(o.vehicle.pos.x - pos.x, o.vehicle.pos.z - pos.z) < CROWDED.near);
    const crowded = beside && this.race.time < CROWDED.time;
    const drive = DRIVE[danger < Infinity || this.careful(r) ? 'easy' : this.race.bite];
    // A road that is wet or white all over makes every bend slower.
    const wet = this.race.weather?.pace(r) ?? 1;
    const bends = crowded ? CROWDED.bends : own ? 1.35 : drive.bends;
    let limit = Math.min(own ? Math.min(join * wet * bends, this.pace(r, hold, speed) * (crowded ? CROWDED.pace : beside ? PACE.beside : 1) * (v.lost ? PACE.lame : 1)) * r.skill * effort : Math.min(bend.vmax, join, this.brakes(r, hold, speed)) * wet * r.skill * bends, danger);
    // The road never asks for less than this, but on ice that is still too much for a hairpin.
    if (bend.vmax < 12) limit *= Math.sqrt(clamp(hold / v.sky / SLICK, 0.3, 1));
    if (wary) limit *= WARY.pace;
    // Somebody who is about to hit another one needs no brakes for that, because the other one does the braking.
    if (ram) limit *= r.fury ? 1.15 : this.hunts.gap(r, prey!) > 0 && this.hunts.hold(prey!) < ICE ? 1.12 : 1;
    // Whoever is too slow for a jump falls short of the other side, so before one only the bends on this side of it hold them back.
    const leap = own ? this.leap(r) : null;
    const short = !!leap && speed < leap.need;
    if (short) limit = Math.max(limit, Math.min(leap.need, danger, this.pace(r, hold, speed, leap.far) * r.skill));
    if (waits) limit = Math.min(limit, waits.most);
    // Behind the finish they roll on slowly, but a jump needs a run-up.
    if (own && r.finishedAt !== null && !leap) limit = Math.min(limit, 22);
    // Whoever takes it easy does not go flat out on a straight either.
    if (effort < 1 && !short) limit = Math.min(limit, v.spec.vmax * effort * 1.02);
    if (this.race.pits?.busy(r)) limit = Math.min(limit, PIT.top);
    if (crest !== null) limit = Math.min(limit, crest);
    // Whoever is about to slide off the road lifts off in time.
    const off = across + slide * 0.6;
    if (Math.abs(off) > now.half - 0.5 && hold < SLICK) limit *= 0.85;
    // A tyre that already has to hold them in the bend has little left for the engine, and less still while the back slides out.
    const eased = own && !bike ? 1 - Math.max(clamp((used - 0.7) / 0.3, 0, 1), clamp((Math.abs(slip) - 0.15) / 0.2, 0, 1)) * 0.9 : easing(c.steer, speed);
    c.throttle = speed < limit ? eased : 0;
    c.brake = own ? clamp((speed - limit - 0.7) / 3, 0, 1) : speed > limit + 2.5 ? clamp((speed - limit) / 7, 0.2, 1) : 0;
    if (Math.abs(angle) > 1.3 && speed > 8) c.brake = 0.6;
    c.handbrake = false;
    // They blast into somebody, and otherwise use it wherever the road stays fast for a moment.
    // Whoever has too much speed flies past the landing of a jump.
    const jump = [1, 1.5, 2, 2.5, ...(r.gold ? [3, 3.5, 4] : [])].some((t) => !this.aim(r, r.s + speed * t).solid);
    // Nobody blasts towards a bend that they have to brake for.
    const soon = Math.min(limit, later * wet * r.skill * bends);
    const clear = !jump && danger > speed && join * wet > v.spec.vmax && later * wet * r.skill > v.spec.vmax * (hot ? 1.1 : 0.9) * drive.room;
    const charge = !!ram?.near && !jump && bend.vmax * wet > speed;
    c.boost = r.fuel > (v.lit ? v.dregs : prey || hurry ? Math.min(0.1, drive.keep) : drive.keep) && Math.abs(angle) < (prey ? 0.3 : 0.2) && ((short && leap.far < speed * 2.2) || clear || charge || (hurry && !jump && bend.vmax * wet * r.skill > speed * 1.1)) && !waits && (short || !this.eases[r.id]) && !slips && (short || speed < soon) && pit === null;
    // In the crowd at the start every hit takes several others along.
    // Whoever is about to go out cannot wait, nor can those who keep somebody behind them or are out for revenge.
    const calm = !bars && !hurry && !r.fury && this.race.time < this.hunts.calm(r) * (1 + ((r.id * 7) % 20) / 20);
    c.bomb = !calm && this.chased(r, bars);
    // A hop goes where the bike is sliding to, and not where it points.
    const hop = { x: vel.x + v.fwd.x * HOP.forward, z: vel.z + v.fwd.z * HOP.forward };
    const far = Math.hypot(hop.x, hop.z) || 1;
    c.move = !calm && this.race.moves.wise(r, (metres, landing) => Math.abs(angle) < 0.2 && join > speed && [0.2, 0.4, 0.6, 0.8, 1].every((t) => {
      const p = this.aim(r, r.s + metres * t);
      if (!p.solid || p.vmax * r.skill < speed) return false;
      // Nobody can steer in the air, so a hop has to come down on the road by itself.
      return !landing || Math.abs((pos.x + (hop.x / far) * metres * t - p.x) * -p.tz + (pos.z + (hop.z / far) * metres * t - p.z) * p.tx) < p.half - LANDING;
    }), prey);
    // They slide through wide bends on purpose, because that earns boost. A bike would fall over, and beside lava it ends badly.
    if (!own && !hot && v.kind !== 'bike' && !v.lit && r.fuel < 0.4 && speed > 17 && bend.vmax < 45 && bend.half > 5 && Math.abs(angle) > 0.07 && Math.abs(angle) < 0.6 && r.offTrack < -2 && !prey) {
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

  /**
   * How much each bot gives. Everybody has the same car, so this only changes how close to its limit they drive. In an easy race
   * they never go all the way, and take it easier still in front of the leading person.
   */
  help(): void {
    const { racers, bite, rules } = this.race;
    const lead = bite === 'easy' && !rules?.even ? racers.reduce((m, r) => (r.bot || r.outAt !== null ? m : Math.max(m, r.progress)), -Infinity) : -Infinity;
    for (const r of racers) {
      if (!r.bot) {
        // Whoever comes back to a car that a bot drove for them finds it as it was.
        r.vehicle.boost = this.effort[r.id] = 1;
        this.eases[r.id] = false;
        continue;
      }
      const wait = lead === -Infinity ? 0 : WAITS.most * clamp((r.progress - lead) / WAITS.over, 0, 1);
      const want = TOP[bite] * (rules?.pace(r) ?? 1) * (r.fury ? FURY : 1);
      this.effort[r.id] = want * (1 - wait);
      this.eases[r.id] = !rules?.even && (wait > 0.03 || (rules?.pace(r) ?? 1) < 0.97);
      // A heist still has the old cars, and there the engine makes the difference.
      r.vehicle.boost = rules?.even ? want : 1;
    }
  }
}
