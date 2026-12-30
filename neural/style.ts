/** What each character likes, in points, where ten metres of road are one point. Practice pays them that way, and so does the search for their add-ons. */
import type { Race, Racer } from '../src/sim/race';

/**
 * A hit on somebody ahead or beside counts for the temper, and one on somebody behind, who drives into a trap, for how sly they are. The calm ones mind it more
 * when they are hit themselves, or fall off. The same two count once in `again` seconds.
 */
const LIKES = { hit: 1.2, trap: 0.8, wreck: 2.5, bounty: 3, hurt: 0.8, again: 3 };
/** What a fall costs a calm one, on top of the point that it costs everybody. */
export const FALL = 1;

/** Pays everybody for what they do to others, as much as they like it. */
export function judge(race: Race, who: (r: Racer) => { temper: number; sly: number }, pay: (r: Racer, points: number) => void): void {
  const { bounty } = race;
  if (!bounty) return;
  const inner = bounty as unknown as { wrong(r: Racer, by: Racer): void; wrecked(r: Racer, by: Racer): void };
  const [wrong, wrecked] = [inner.wrong.bind(bounty), inner.wrecked.bind(bounty)];
  const since = new Map<number, number>();
  inner.wrong = (r, by) => {
    wrong(r, by);
    const pair = r.id * 100 + by.id;
    if (r === by || race.time - (since.get(pair) ?? -99) < LIKES.again) return;
    since.set(pair, race.time);
    const o = who(by);
    pay(by, race.track.apart(by.s, r.s) < -3 ? LIKES.trap * o.sly : LIKES.hit * o.temper);
    pay(r, -LIKES.hurt * (1 - who(r).temper));
  };
  inner.wrecked = (r, by) => {
    pay(by, LIKES.wreck * Math.max(who(by).temper, who(by).sly) + (bounty.wanted === r.id ? LIKES.bounty : 0));
    wrecked(r, by);
  };
}
