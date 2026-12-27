import { racing } from './out';
import type { Race, Racer } from './race';

/**
 * What a game answers that is more than a plain race. An arena has its own kind of this, which is `Contest`. A game on a
 * road, which `roads.ts` lists, extends this one and says only where it differs from a race. Whoever has `race.judge`
 * decides, with `race.putOut` and `finishedAt`, and every other computer hears about it.
 */
export abstract class Rules {
  constructor(protected readonly race: Race) {}

  /** Runs after every physics step, on every computer. */
  abstract step(dt: number): void;

  /** Nothing changes any more. On a road that is so once everybody has finished or is out, so the last one who is left has to get a `finishedAt`. */
  get over(): boolean {
    return !this.race.racers.some(racing);
  }

  /** They take no part at the moment. */
  out(r: Racer): boolean {
    return r.outAt !== null;
  }

  /** The two are on the same side. */
  friends(_a: Racer, _b: Racer): boolean {
    return false;
  }

  /** They cannot drive at the moment. */
  held(r: Racer): boolean {
    return this.out(r);
  }

  /** Nothing can harm them at the moment. */
  safe(_: Racer): boolean {
    return false;
  }

  /** A hard knock throws a rider off their bike, as in a race. */
  get rough(): boolean {
    return true;
  }

  /** They carry something that is too heavy for a boost. */
  laden(_: Racer): boolean {
    return false;
  }

  /** A bomb went off. `near` runs from 0 at the edge of the blast to 1 in its middle, and it is 1 for whoever drove over it. */
  bombed(_r: Racer, _near: number, _owner: Racer): void {
    // The blast itself is the same in every game.
  }

  // Only games on roads need what follows.

  /** Things hang over the road for anybody to pick up. */
  get pickups(): boolean {
    return true;
  }

  /** There is no finish line, and people go round until the rules say that it is over. */
  get endless(): boolean {
    return false;
  }

  /**
   * People can still take over a bot. Once somebody is out nobody can, or whoever is out would quit and come back as somebody new.
   * The room also looks how far the leader is, where there is a finish.
   */
  get open(): boolean {
    return !this.race.racers.some((r) => r.outAt !== null);
  }

  /** From now on this computer drives them. It may take them over in the middle of an accident that another one has seen begin. */
  taken(_: Racer): void {
    // Only a game that counts accidents has to know.
  }

  /** The order of two who are out: it is negative when `a` comes before `b`. Whoever lasted longer does. */
  order(a: Racer, b: Racer): number {
    return b.outAt! - a.outAt! || b.progress - a.progress;
  }

  /** Whoever the rules are about to get, or null. Everybody sees who that is, and a bot does all it can to get out of it. */
  get marked(): Racer | null {
    return null;
  }

  /** Whom a bot keeps from getting past, because that is good for it, or null. */
  bars(_: Racer): Racer | null {
    return null;
  }

  /** An accident would cost them so much that a bot keeps away from the lava. */
  wary(_: Racer): boolean {
    return false;
  }

  /** What part of the points for their place somebody gets, from 0 to 1. */
  worth(_: Racer): number {
    return 1;
  }

  /** What the server tells about this game beyond `finishedAt` and `outAt`: up to 255 bytes, which `heed` gets on every other computer. */
  get said(): number[] {
    return [];
  }

  heed(_said: number[]): void {
    // There is nothing to hear where nothing is said.
  }
}
