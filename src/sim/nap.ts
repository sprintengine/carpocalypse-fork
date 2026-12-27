import { racing } from './out';
import type { Race, Racer } from './race';
import { PACE } from './vehicle';

/** After so many seconds of the race without a touch, a bot drives on for somebody. */
export const NAP = 9 * PACE;
/** For this long after a touch they count as busy. */
const BUSY = PACE;

/** What a page has to remember when it loads itself again. */
export interface Awake { from: number | null; at: number | null; driven: number }

/**
 * Watches whether the person at this page still plays, for a game in which they would let others down. A phone that lies on
 * the table with the page open goes on sending where its vehicle is, so only the page itself can tell. When nobody has touched
 * anything for a while, a bot drives on here, and it gives the wheel back at the first touch.
 */
export class Nap {
  /** Since when they have been in this race, when they last did something, and for how long they have driven until then. */
  private from: number | null;
  private at: number | null = null;
  private driven = 0;

  /** `from` is 0 for whoever was there from the start, also when they look at the page only later. For whoever has just jumped in it is null, until the news say what time it is. */
  constructor(private readonly race: Race, readonly r: Racer, from: number | null = 0, kept?: Awake) {
    this.from = from;
    if (kept) Object.assign(this, kept);
  }

  get kept(): Awake {
    return { from: this.from, at: this.at, driven: this.driven };
  }

  private get since(): number {
    return this.race.time - (this.at ?? this.from ?? this.race.time);
  }

  get asleep(): boolean {
    return this.since > NAP;
  }

  /** Whether they have touched anything since this time of the race. */
  touched(since: number): boolean {
    return this.at !== null && this.at >= since;
  }

  /** Nobody is touching anything at the moment. On a phone the gas is always down, so the pedals do not tell. */
  get still(): boolean {
    return this.at === null || this.since > BUSY;
  }

  /** Call this once per frame, before the race goes on. `busy` says whether they touch anything. */
  tick(busy: boolean): void {
    const { race, r } = this;
    if (race.time < 0 || !racing(r) || race.settled) return;
    this.from ??= race.time;
    if (busy) {
      // What a bot has driven meanwhile, here or on the server, is not theirs.
      if (!this.asleep) this.driven += this.since;
      this.at = race.time;
    }
    const bot = this.asleep;
    // It starts afresh, or it would think that it has been stuck for all this time.
    if (bot && !r.bot) Object.assign(r, { trouble: 0, far: -Infinity });
    r.bot = bot;
  }

  /** Nobody may drive at the moment, so nobody is asleep either. */
  waits(): void {
    if (this.asleep) return;
    const { time } = this.race;
    if (this.at === null) this.from = time;
    else [this.driven, this.at] = [this.driven + this.since, time];
  }

  /** Which part of the race they have driven themselves, from 0 to 1, when it ended for them at this time. */
  share(until: number): number {
    const from = this.from ?? until;
    const rest = until - (this.at ?? from);
    const all = this.driven + (this.at !== null && rest <= NAP ? Math.max(0, rest) : 0);
    return Math.min(1, all / Math.max(1, until - from));
  }
}
