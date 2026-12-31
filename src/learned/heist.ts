/** What a net knows in a Tanker Heist. As on an arena, it corrects what the bot of the game does there. */
import type { Heist } from '../sim/heist';
import type { Race, Racer } from '../sim/race';
import type { Tank } from '../sim/tank';
import { look, SEES } from './driver';

const TANK = 10;
export const SEES_HEIST = SEES + 9 + TANK * 3 + 12;
interface Mind { after(r: Racer): Tank | null }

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
  const prey = drives ? null : (race as unknown as { ambush: Mind }).ambush.after(r);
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
