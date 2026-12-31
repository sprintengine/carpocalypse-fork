/** What a net knows in a Tanker Heist, and how it takes part. It does not drive alone: it corrects what the bot of the game does there, so at first it drives like that one. */
import type { Heist } from '../sim/heist';
import type { Race, Racer } from '../sim/race';
import type { Tank } from '../sim/tank';
import { DOES, HOLD, look, SEES, type Net } from './driver';
import { hold, type Held } from './held';

const TANK = 10;
export const SEES_HEIST = SEES + 9 + TANK * 3 + 12;
/** Whoever drives the bots of a heist. */
interface Hand { drive(r: Racer): void; after(r: Racer): Tank | null }
export const ambushOf = (race: Race): Hand => (race as unknown as { ambush: Hand }).ambush;

/** Everything that it knows. `own` is what the bot of the game would do now, and `last` how it was corrected the last time. */
export function lookHeist(race: Race, r: Racer, own: ArrayLike<number>, last: ArrayLike<number>, out: Float32Array): void {
  const heist = race.rules as Heist;
  look(race, r, own, out, r.mind?.temper ?? 0, r.mind?.sly ?? 0);
  let n = SEES;
  const put = (x: number): void => void (out[n++] = x);
  for (let i = 0; i < 6; i++) put(own[i]);
  put(last[0]); put(last[1]); put(last[3]);
  const { pos, fwd, body } = r.vehicle;
  const flat = Math.hypot(fwd.x, fwd.z) || 1;
  const [fx, fz] = [fwd.x / flat, fwd.z / flat];
  const vel = body.linvel();
  const seen = (x: number, z: number): [side: number, ahead: number] => [x * -fz + z * fx, x * fx + z * fz];
  const tank = (t: Tank | null): void => {
    if (!t || t.fate !== null || heist.at(t) === r) { for (let i = 0; i < TANK; i++) put(0); return; }
    const { progress, vehicle: v } = heist.at(t);
    const [s, a] = seen(v.pos.x - pos.x, v.pos.z - pos.z);
    const d = Math.hypot(s, a) || 1;
    const w = v.body.linvel();
    const [ds, da] = seen(w.x - vel.x, w.z - vel.z);
    put(1); put(s / d); put(a / d); put(Math.min(150, d) / 50); put(Math.exp(-d / 12)); put(ds / 15); put(da / 15); put(heist.whole(t)); put(Math.max(-2, Math.min(2, (progress - r.progress) / 80))); put(Math.max(-1, Math.min(1, (v.pos.y - pos.y) / 4)));
  };
  const mine = heist.own(r);
  const drives = heist.isTanker(r);
  const prey = drives ? null : ambushOf(race).after(r);
  tank(mine);
  tank(prey);
  // The one ahead of all, or the next one when that is their own.
  const others = heist.ranks.filter((t) => t !== mine && t.fate === null);
  tank(others[0] ?? null);
  put(drives ? 1 : 0); put(prey ? 1 : 0); put(heist.whole(mine)); put(mine.fate === null ? 1 : 0); put(heist.ranks.indexOf(mine) / 3); put(heist.rest / 180); put(others.length / 3); put(mine.push);
  const rocket = race.moves.missiles.filter((m) => m.at === r.id).map((m) => seen(m.pos.x - pos.x, m.pos.z - pos.z)).sort((a, b) => Math.hypot(...a) - Math.hypot(...b))[0];
  put(rocket ? 1 : 0); put(rocket ? rocket[0] / 20 : 0); put(rocket ? rocket[1] / 40 : 0); put(race.moves.missiles.some((m) => m.at === heist.at(mine).id) ? 1 : 0);
  if (n !== SEES_HEIST) throw new Error(`It sees ${n} things`);
}

/** The controls that a bot wants, as numbers in the order of `DOES`. */
export function wanted({ controls: c }: Racer): number[] {
  return [c.steer, c.throttle - c.brake, +!!c.handbrake, +!!c.boost, +!!c.move, +!!c.bomb];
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

/** How it holds back on hard. */
const HELD: Held = { top: 0.9, bends: 99, keep: 0.5 };

/** `net` says who corrects a bot. Where that is nobody yet, it drives as the bots of the game always did. */
export function corrected(race: Race, net: (r: Racer) => Net | null, who: (r: Racer) => boolean = () => true): void {
  const last = race.racers.map((): number[] => Array(DOES).fill(0));
  const see = new Float32Array(SEES_HEIST);
  // Below carnage it lifts off early and saves its boost.
  const less = race.bite === 'carnage' ? null : HELD;
  let step = 0;
  let at = race.time;
  race.taught = (r) => {
    const mind = who(r) && race.time >= 0 && !race.rules!.held(r) ? net(r) : null;
    if (!mind) return false;
    if (race.time !== at) [at, step] = [race.time, step + 1];
    ambushOf(race).drive(r);
    const own = wanted(r);
    const did = last[r.id];
    // They take turns, so that no step has more to do than another.
    if ((step + r.id) % HOLD === 0) {
      lookHeist(race, r, own, did, see);
      const a = mind.run(see);
      for (let i = 0; i < DOES; i++) did[i] = i < 2 ? Math.max(-2, Math.min(2, a[i])) : a[i] > 0 ? 1 : 0;
      correct(r, own, did);
    } else correct(r, own, [did[0], did[1], did[2], did[3], 0, 0]);
    if (less) hold(r, r.vehicle.spec.vmax * less.top, less);
    return true;
  };
}
