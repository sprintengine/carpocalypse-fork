/** What a net knows in the games on an arena, and how it takes part. It does not drive alone: it corrects what the bot of the game does there, so at first it drives like that one. */
import { tideAt, ventAt } from '../sim/arena';
import type { Contest } from '../sim/contest';
import type { Pilot } from '../sim/pilot';
import type { Race, Racer } from '../sim/race';
import { teamOf } from '../sim/teams';
import { rotate, type V3 } from '../sim/vec';
import { fireproof, isBig, KINDS } from '../sim/vehicle';
import { DOES, HOLD, type Net } from './driver';
import { lookHeist, SEES_HEIST } from './heist';

/** It looks at the ground in so many directions, up to `FAR` metres away, in steps of `STEP`. */
const RAYS = 16;
const FAR = 60;
const STEP = 2.5;
/** How many of the others it sees who are on the other side, and how many friends. */
const FOES = 5;
const MATES = 3;
const THINGS = 3;
const EACH = 9;
/** It changes the wheel and the pedals, and turns the handbrake, the boost, the special move and the bomb round. */
export const SEES_ARENA = 23 + KINDS.length + RAYS * 3 + 12 + DOES + 10 + (FOES + MATES) * EACH + THINGS * 3 + 4;
/** Where two teams fight, it knows more: where to go, how everybody is, and who has what. */
export const SEES_TEAMS = SEES_ARENA + 3 * 7 + (FOES + MATES) * 2 + 12;
export const seesIn = (race: Race): number => (race.mode === 'heist' ? SEES_HEIST : race.teams ? SEES_TEAMS : SEES_ARENA);

interface Wish { x: number; z: number; most: number; back: number; prey: Racer | null; jump: boolean }
type Hand = Pick<Pilot, 'drive'>;
/** Whoever drives the bots of a game with rules of its own. */
export const pilotOf = (race: Race): Hand => { const { pilot, ambush } = race as unknown as { pilot: Hand | null; ambush: Hand | null }; return (pilot ?? ambush)!; };
const wishOf = (race: Race, r: Racer): Wish => (pilotOf(race) as unknown as { minds: Wish[] }).minds[r.id];

/** The controls that a bot wants, as numbers in the order of `DOES`. */
export function wanted({ controls: c }: Racer): number[] {
  return [c.steer, c.throttle - c.brake, +!!c.handbrake, +!!c.boost, +!!c.move, +!!c.bomb];
}

/** Everything that it knows, as the car sees it. `own` is what the bot of the game would do now, and `last` how it was corrected the last time. */
export function lookAround(race: Race, r: Racer, own: ArrayLike<number>, last: ArrayLike<number>, out: Float32Array): void {
  if (race.mode === 'heist') return lookHeist(race, r, own, last, out);
  const contest = race.contest as Contest;
  const { nav, arena } = contest;
  const v = r.vehicle;
  const { pos, rot: q } = v;
  const back = { x: -q.x, y: -q.y, z: -q.z, w: q.w };
  const world = v.body.linvel();
  const vel = rotate(back, world);
  const ang = rotate(back, v.body.angvel());
  const up = rotate(back, { x: 0, y: 1, z: 0 });
  const flat = Math.hypot(v.fwd.x, v.fwd.z) || 1;
  const [fx, fz] = [v.fwd.x / flat, v.fwd.z / flat];
  let n = 0;
  const put = (x: number): void => void (out[n++] = x);
  put(vel.x / 10); put(vel.y / 10); put(vel.z / 20);
  put(ang.x / 2); put(ang.y / 2); put(ang.z / 2);
  put(up.x); put(up.y); put(up.z);
  put(v.grounded / 4); put(Math.min(3, v.airTime)); put(v.steerAngle * 2);
  put(r.fuel); put(r.charge); put(v.lit ? 1 : 0); put(v.lost ? 1 : 0);
  put(r.armed ? 1 : 0); put(Math.min(10, r.dropped) / 10); put(v.boost - 1);
  put(v.flat ? 1 : 0); put(v.oiled ? 1 : 0); put(v.dazed ? 1 : 0); put(v.fit.tyres ? 1 : 0);
  for (const kind of KINDS) put(v.kind === kind ? 1 : 0);

  // How far it is to lava and to a wall in every direction, and how the ground rises. A path that floods is lava when it is about to.
  const wet = tideAt(race.time) > 0 || tideAt(race.time + 1.5) > 0;
  const floor = race.track.heightAt(pos.x, pos.z);
  for (let i = 0; i < RAYS; i++) {
    const a = (i / RAYS) * Math.PI * 2;
    // To the right first, as somebody turns with the wheel.
    const [dx, dz] = [fx * Math.cos(a) - fz * Math.sin(a), fz * Math.cos(a) + fx * Math.sin(a)];
    let [hot, hard] = [FAR, FAR];
    for (let d = STEP; d < FAR; d += STEP) {
      const kind = nav.kindAt(pos.x + dx * d, pos.z + dz * d);
      if (kind === 'wall') { hard = d; break; }
      if (kind === 'lava' || kind === 'gap' || (wet && kind === 'flood')) { hot = d; break; }
    }
    put(1 - hot / FAR); put(1 - hard / FAR);
    put(Math.max(-1, Math.min(1, (race.track.heightAt(pos.x + dx * 10, pos.z + dz * 10) - floor) / 5)));
  }
  const here = nav.kindAt(pos.x, pos.z);
  put(Math.min(20, nav.roomAt(pos.x, pos.z)) / 20); put(nav.roughAt(pos.x, pos.z) ? 1 : 0); put(here === 'ice' ? 1 : 0); put(here === 'flood' ? 1 : 0); put(here === 'bridge' || here === 'cave' ? 1 : 0);
  put(wet ? 1 : 0); put(Math.max(-1, Math.min(5, pos.y - floor)) / 3);
  const seen = (p: { x: number; z: number }): [side: number, ahead: number] => [(p.x - pos.x) * -fz + (p.z - pos.z) * fx, (p.x - pos.x) * fx + (p.z - pos.z) * fz];
  const vent = arena.vents.map((w) => ({ w, far: Math.hypot(w.x - pos.x, w.z - pos.z) })).sort((a, b) => a.far - b.far)[0];
  const near = vent && vent.far < 30 ? seen(vent.w) : null;
  put(near ? 1 - vent.far / 30 : 0); put(near ? near[0] / 10 : 0); put(near ? near[1] / 10 : 0); put(near ? ventAt(vent.w, race.time) / 2 : 0); put(near ? ventAt(vent.w, race.time + 1) / 2 : 0);

  for (let i = 0; i < DOES; i++) put(own[i]);
  const wish = wishOf(race, r);
  const [side, ahead] = seen(wish);
  const far = Math.hypot(side, ahead) || 1;
  put(side / far); put(ahead / far); put(Math.min(60, far) / 30); put(Math.min(40, wish.most) / 40); put(wish.back > 0 ? 1 : 0); put(wish.jump ? 1 : 0); put(wish.prey ? 1 : 0);
  put(last[0]); put(last[1]); put(last[3]);

  const others = race.racers.flatMap((o) => (o === r || o.gone || contest.out(o) || !o.vehicle.crewed ? [] : [{ o, far: Math.hypot(o.vehicle.pos.x - pos.x, o.vehicle.pos.z - pos.z), mate: contest.friends(r, o) }])).sort((a, b) => a.far - b.far);
  const shown: (Racer | null)[] = [];
  for (const [mate, many] of [[false, FOES], [true, MATES]] as const) {
    const all = others.filter((o) => o.mate === mate);
    for (let i = 0; i < many; i++) {
      shown.push(all[i]?.o ?? null);
      if (i >= all.length) { for (let k = 0; k < EACH; k++) put(0); continue; }
      const { o, far: away } = all[i];
      const p = o.vehicle.pos;
      const w = o.vehicle.body.linvel();
      const [s, a] = seen(p);
      const [dx, dz] = [w.x - world.x, w.z - world.z];
      const d = away || 1;
      put(Math.exp(-away / 12)); put(Math.min(100, away) / 50); put(s / d); put(a / d); put(Math.max(-2, Math.min(2, (p.y - pos.y) / 3)));
      put((dx * -fz + dz * fx) / 15); put((dx * fx + dz * fz) / 15); put(isBig(o.vehicle.kind) ? 1 : 0); put(away < 80 && nav.clear(pos.x, pos.z, p.x, p.z, 2) ? 1 : 0);
    }
  }
  const { pools, flames, barrels } = race.moves;
  const things = [...race.bombs.list, ...barrels, ...pools, ...(fireproof(v) ? [] : flames)].flatMap(({ pos: p }: { pos: V3 }) => {
    const [s, a] = seen(p);
    return a > 0 && a < 40 && Math.abs(s) < 9 && Math.abs(p.y - pos.y) < 4 ? [[s, a]] : [];
  }).sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < THINGS; i++) {
    const t = things[i];
    put(t ? 1 - t[1] / 40 : 0); put(t ? t[0] / 5 : 0); put(t ? 1 : 0);
  }
  // How the game stands.
  const { infected } = race;
  put(infected?.sick(r) ? 1 : 0); put(infected ? infected.healthy / race.racers.length : 0); put(infected ? infected.left / 90 : 0); put(infected && infected.patients[r.id].ripe ? 1 : 0);
  const { flags, hill, teams } = race;
  if (teams) {
    const mine = teamOf(r.id);
    /** A place that matters: where it is, how long the way there is, and two things about it. */
    const mark = (p: { x: number; z: number } | null, a = 0, b = 0): void => {
      if (!p) { for (let i = 0; i < 7; i++) put(0); return; }
      const [s, h] = seen(p);
      const d = Math.hypot(s, h) || 1;
      const base = arena.bases.findIndex((q) => q.x === p.x && q.z === p.z);
      const way = base >= 0 ? nav.home(base, -1, false) : nav.to(p.x, p.z, false);
      put(s / d); put(h / d); put(Math.min(150, d) / 50); put(Math.exp(-d / 12)); put(Math.min(150, nav.costAt(way, pos.x, pos.z)) / 50); put(a); put(b);
    };
    if (flags) {
      const [own2, prize] = [flags.flags[mine], flags.flags[1 - mine]];
      mark(prize.by === r.id ? null : prize.pos, prize.by !== null ? 1 : 0, prize.home ? 1 : 0);
      mark(own2.pos, own2.by !== null ? 1 : 0, own2.home ? 1 : 0);
      mark(arena.bases[mine], prize.by === r.id ? 1 : 0, own2.home ? 1 : 0);
    } else if (hill) {
      mark(hill.spot, hill.inside[mine] ? 1 : 0, hill.inside[1 - mine] ? 1 : 0);
      mark(hill.next);
      mark(arena.bases[mine]);
    } else for (let i = 0; i < 3; i++) mark(null);
    const laden = (o: Racer): boolean => (flags ? flags.laden(o) : !!hill?.holds(o));
    for (const o of shown) { put(o ? teams.lives[o.id].health / 100 : 0); put(o && laden(o) ? 1 : 0); }
    const { health, safe, out: gone } = teams.lives[r.id];
    const [us, them] = [teams.score[mine], teams.score[1 - mine]].map((x) => x / (hill ? 90 : 3));
    put(health / 100); put(safe > 0 ? 1 : 0); put(gone > 0 ? 1 : 0); put(laden(r) ? 1 : 0); put(us); put(them); put(us - them); put(Math.min(1, teams.left / 300)); put(teams.late ? 1 : 0);
    put(hill ? Math.min(40, hill.stays) / 40 : 0); put(hill ? (hill.owner === null ? 0 : hill.owner === mine ? 1 : -1) : 0); put(hill?.next ? 1 : 0);
  }
  if (n !== seesIn(race)) throw new Error(`It sees ${n} things`);
}

/** Drives as the bot of the game wants, `own`, with the corrections of the net. */
export function correct(r: Racer, own: ArrayLike<number>, a: ArrayLike<number>): void {
  const c = r.controls;
  const pedals = Math.max(-1, Math.min(1, own[1] + a[1]));
  c.steer = Math.max(-1, Math.min(1, own[0] + a[0]));
  c.throttle = Math.max(0, pedals);
  c.brake = Math.max(0, -pedals);
  const on = (i: number): boolean => own[i] > 0.5 !== a[i] > 0.5;
  c.handbrake = on(2);
  c.boost = on(3);
  c.move = on(4);
  c.bomb = on(5);
}

/** `net` says who corrects a bot. Where that is nobody yet, it drives as the bots of the game always did. */
export function corrected(race: Race, net: (r: Racer) => Net | null, who: (r: Racer) => boolean = () => true): void {
  const last = race.racers.map((): number[] => Array(DOES).fill(0));
  const see = new Float32Array(seesIn(race));
  let step = 0;
  let at = race.time;
  race.taught = (r) => {
    const mind = who(r) && race.time >= 0 && !race.rules!.held(r) ? net(r) : null;
    if (!mind) return false;
    if (race.time !== at) [at, step] = [race.time, step + 1];
    pilotOf(race).drive(r);
    const own = wanted(r);
    const did = last[r.id];
    // They take turns, so that no step has more to do than another.
    if ((step + r.id) % HOLD === 0) {
      lookAround(race, r, own, did, see);
      const a = mind.run(see);
      for (let i = 0; i < DOES; i++) did[i] = i < 2 ? Math.max(-2, Math.min(2, a[i])) : a[i] > 0 ? 1 : 0;
      correct(r, own, did);
    } else correct(r, own, [did[0], did[1], did[2], did[3], 0, 0]);
    return true;
  };
}
