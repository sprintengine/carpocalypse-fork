import { racing } from './out';
import type { Race, Racer } from './race';

/** What has hit somebody: a bomb, the blast of a missile, or any other special move. */
export type Blow = 'bomb' | 'missile' | 'move';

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

  /** A round has not begun yet, so everybody stands still in their place. */
  get early(): boolean {
    return false;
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

  /** Whether the bumper or the slam of a truck costs health here. Then the server has taken it before anybody else hears of the hit. */
  get wounds(): boolean {
    return false;
  }

  /** A bomb went off. `near` runs from 0 at the edge of the blast to 1 in its middle, and it is 1 for whoever drove over it. */
  bombed(_r: Racer, _near: number, _owner: Racer, _what: Blow = 'move'): void {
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

  /** The person who drives them has not touched anything for a moment, as far as the game looks at that. */
  still(_: Racer): boolean {
    return false;
  }

  /** The number of the team that somebody is on, in a game with more than two sides. */
  side(_: Racer): number | null {
    return null;
  }

  /** Nothing that `a` does hurts `b`: no ram, no bomb and no disaster. */
  harmless(_a: Racer, _b: Racer): boolean {
    return false;
  }

  /** They have nothing to do in this game any more. */
  through(r: Racer): boolean {
    return !racing(r);
  }

  /** Puts everybody in order, if this game does not go by who is ahead. It answers whether it has done that. */
  arrange(_order: Racer[]): boolean {
    return false;
  }

  /** They are in front, and get nothing from the road. */
  leads(r: Racer): boolean {
    const { standings } = this.race;
    return standings[0] === r && standings.length > 1;
  }

  /** Beside whom somebody comes back who was wrecked, and what part of the usual time they wait. */
  beside(_: Racer): { mate: Racer; wait: number } | null {
    return null;
  }

  /** How fast a bot drives here, compared with a race. */
  pace(_: Racer): number {
    return 1;
  }

  /** How much more than in a race a bot likes to ram somebody. A good reason counts for about half a point. */
  prize(_: Racer): number {
    return 0;
  }

  /** When what people play now began, or begins, in seconds of the race. For a moment after that nobody drops a bomb. */
  get kickoff(): number {
    return 0;
  }

  /** The rules see for themselves when a bot in this vehicle is stuck. Otherwise it is put back as soon as it gets nowhere for a moment. */
  patient(_: Racer): boolean {
    return false;
  }

  /** The top speed that somebody has here, also with a boost, compared with normal. */
  top(_: Racer): number {
    return 1;
  }

  /** How many seconds the special move of somebody takes to be ready again, when that is not as in a race. */
  again(_: Racer): number | null {
    return null;
  }

  /** How many metres nearer than it is somebody looks to a missile of `r`, in a game in which some are worth more than others. */
  nearer(_r: Racer, _o: Racer): number {
    return 0;
  }

  /** A missile that flies into the oil just behind a tanker blows up there. */
  get oilStops(): boolean {
    return false;
  }

  /** Nothing breaks on them, because their health says how they are. */
  tough(_: Racer): boolean {
    return false;
  }

  /** They have to stop where they are. */
  stops(_: Racer): boolean {
    return false;
  }

  /** The same for everybody: bots are as fast as they are, and nobody bears a grudge. In an easy race they wait for the people, which is of no use where people do not race. */
  get even(): boolean {
    return false;
  }

  /** How long somebody lies in a wreck, when that is not as in a race. */
  lies(_: Racer): number | null {
    return null;
  }

  /** Somebody has to be put back. It answers whether the rules have done that in their own way. */
  returns(_: Racer): boolean {
    return false;
  }

  /** How many metres along the road somebody may come back from where they were, when that is further than the search for their road looks. */
  get reach(): number {
    return 0;
  }

  /** What a crash breaks stays broken until somebody mends it, and does not get better by itself. */
  get lasting(): boolean {
    return false;
  }

  /** They are about to be put back on the road in one piece. It answers how many seconds of the race that takes on top of the usual wait. */
  repairs(_: Racer): number {
    return 0;
  }

  /** The place that somebody gets points for. */
  paid(r: Racer): number {
    return r.place;
  }

  /** What the server tells about this game beyond `finishedAt` and `outAt`: up to 255 bytes, which `heed` gets on every other computer. */
  get said(): number[] {
    return [];
  }

  heed(_said: number[]): void {
    // There is nothing to hear where nothing is said.
  }
}
