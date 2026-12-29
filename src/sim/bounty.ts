import type { Mode } from './maps';
import { racing } from './out';
import type { Race, Racer } from './race';
import { PACE } from './vehicle';

/**
 * Whoever has wrecked at least `least` others, and more than anybody else, has a price on their head: `each` dollars for
 * every wreck, up to `most` of them. A wreck belongs to whoever hit them last, if that was no more than `blame` seconds ago.
 */
export const BOUNTY = { least: 2, each: 50, most: 5, blame: 4 * PACE };
/** The games in which everybody drives for themselves, so that anybody may be worth something. */
const GAMES: readonly Mode[] = ['race', 'hardcore', 'last'];
/** The most that somebody can have in their purse, in wrecks. It fits into every message. */
const PURSE = 31;

/** What the others hear of somebody: how many they have wrecked since they were last caught, and how many wrecks they were paid for. */
export interface Hunted { wrecks: number; purse: number; wanted: boolean }

/** Keeps count of who has wrecked whom. Only the computer that judges the race decides it, and the others are told. */
export class Bounty {
  /** Who has the price on their head. */
  wanted: number | null = null;
  private readonly wrecks: number[];
  private readonly purse: number[];
  private readonly blame: ({ by: Racer; at: number } | null)[];
  private readonly down: boolean[];

  private constructor(private readonly race: Race) {
    this.wrecks = race.racers.map(() => 0);
    this.purse = race.racers.map(() => 0);
    this.blame = race.racers.map(() => null);
    this.down = race.racers.map(() => false);
  }

  static of(race: Race): Bounty | null {
    return GAMES.includes(race.mode) ? new Bounty(race) : null;
  }

  /** What a wreck of the one who is wanted pays, in dollars. */
  get price(): number {
    return this.wanted === null ? 0 : this.wrecks[this.wanted] * BOUNTY.each;
  }

  /** What somebody has got for wrecks so far, in dollars. */
  earned(id: number): number {
    return this.purse[id] * BOUNTY.each;
  }

  of(id: number): Hunted {
    return { wrecks: this.wrecks[id], purse: this.purse[id], wanted: this.wanted === id };
  }

  /** `by` did something to `r`. If that ends in a wreck, it is theirs. */
  wrong(r: Racer, by: Racer): void {
    if (this.race.judge && by !== r && this.race.foes(by, r)) this.blame[r.id] = { by, at: this.race.time };
  }

  /** Somebody takes over a vehicle in the middle of the race. What was done with it so far is not theirs. */
  anew(id: number): void {
    this.wrecks[id] = this.purse[id] = 0;
    this.look();
  }

  /** Runs after every physics step, before the rules put anybody out. Whoever they put out has not been wrecked by anybody. */
  step(): void {
    const { race, blame, down } = this;
    if (!race.judge) return;
    for (const r of race.racers) {
      const v = r.vehicle;
      if (v.crewed && v.impact > 2.5 && !v.cleanLanding) {
        const by = race.damage.culprit(r);
        if (by) this.wrong(r, by);
      }
      const [was, hit] = [down[r.id], blame[r.id]];
      down[r.id] = !v.crewed || r.burn > 0;
      if (!down[r.id] || was) continue;
      blame[r.id] = null;
      if (hit && race.time - hit.at <= BOUNTY.blame && racing(hit.by) && racing(r)) this.wrecked(r, hit.by);
    }
    // Whoever has finished or is out cannot be caught any more.
    if (this.wanted !== null && !racing(race.racers[this.wanted])) this.look();
  }

  private wrecked(r: Racer, by: Racer): void {
    if (this.wanted === r.id) {
      const paid = Math.min(PURSE - this.purse[by.id], this.wrecks[r.id]);
      this.purse[by.id] += paid;
      this.wrecks[r.id] = 0;
      this.race.events.push({ type: 'bounty', id: by.id, whom: r.id, dollars: paid * BOUNTY.each });
    }
    this.wrecks[by.id] = Math.min(BOUNTY.most, this.wrecks[by.id] + 1);
    this.look();
  }

  /** Finds out who is wanted now. It only passes on to somebody who has wrecked more. */
  private look(): void {
    const { racers } = this.race;
    const worth = (id: number): number => (racing(racers[id]) && this.wrecks[id] >= BOUNTY.least ? this.wrecks[id] : 0);
    const best = racers.reduce((a, r) => (worth(r.id) > worth(a) ? r.id : a), this.wanted ?? 0);
    this.mark(worth(best) ? best : null);
  }

  private mark(id: number | null): void {
    if (id === this.wanted) return;
    this.wanted = id;
    if (id !== null) this.race.events.push({ type: 'wanted', id, dollars: this.price });
  }

  /** Takes over what the server says. `fresh` is for a page that has not listened for a while, and hears no old news. */
  hear(all: Hunted[], fresh: boolean): void {
    const before = this.wanted;
    const got = all.map((h, id) => (h.purse - this.purse[id]) * BOUNTY.each);
    all.forEach((h, id) => {
      this.wrecks[id] = h.wrecks;
      this.purse[id] = h.purse;
    });
    const wanted = all.findIndex((h) => h.wanted);
    if (fresh) {
      this.wanted = wanted < 0 ? null : wanted;
      return;
    }
    const id = got.findIndex((n) => n > 0);
    if (id >= 0 && before !== null) this.race.events.push({ type: 'bounty', id, whom: before, dollars: got[id] });
    this.mark(wanted < 0 ? null : wanted);
  }
}
