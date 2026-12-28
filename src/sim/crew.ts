import type { Mode } from './arena';
import { CAST, type Character } from './cast';
import { rng } from './noise';
import type { VehicleKind } from './vehicle';

/**
 * The four teams of Convoy and of Tanker Heist. People who see few colours have to tell them apart too, so two are light and two are dark, and
 * they stay far apart for all three kinds of colour blindness.
 */
export const CREWS = [
  { name: 'Yellow', colour: '#ffd21f' },
  { name: 'Red', colour: '#ff2e4d' },
  { name: 'Sky', colour: '#6fe3ff' },
  { name: 'Violet', colour: '#7a2cff' },
] as const;
/** Whether four teams play against each other in a game. */
export const crewed = (mode: Mode): boolean => mode === 'convoy' || mode === 'heist';
/** The number of the first of their paints in the list of liveries. The paints of people, arenas and bots come before them. */
export const CREW_PAINT = 42;
/** Every team has one of each, and they start in these rows. The slow ones are in front, so that the quick ones do not lose them at once. In a heist everybody gets another vehicle for the match, and only the driver behind the wheel comes from here. */
const ROWS: readonly VehicleKind[] = ['tanker', 'truck', 'jeep', 'buggy', 'bike'];
export const CREW = ROWS.length;

/** A place in a team, which belongs to one vehicle. */
export interface Seat { side: number; kind: VehicleKind }

/**
 * Gives everybody a team and a vehicle. The list is in the order in which they came. A party stays on one team, and one of
 * more than five fills the next one. Strangers spread out, so that no team has all the people. Whoever came first keeps the
 * vehicle that they want, and nobody loses theirs to somebody whose own wish could not come true.
 */
export function seats(people: readonly { party: string; kind: VehicleKind }[]): Seat[] {
  const parties = new Map<string, number[]>();
  people.forEach((p, i) => parties.set(p.party, [...(parties.get(p.party) ?? []), i]));
  const groups = [...parties.values()]
    .flatMap((all) => Array.from({ length: Math.ceil(all.length / CREW) }, (_, i) => all.slice(i * CREW, (i + 1) * CREW)))
    .sort((a, b) => b.length - a.length);
  const teams: number[][] = CREWS.map(() => []);
  for (const group of groups) {
    const fits = teams.filter((t) => t.length + group.length <= CREW);
    if (fits.length) fits.reduce((a, b) => (b.length < a.length ? b : a)).push(...group);
    // No team has room for all of them any more, so as many as possible stay together.
    else for (let left = group; left.length;) {
      const most = teams.reduce((a, b) => (b.length < a.length ? b : a));
      const n = CREW - most.length;
      most.push(...left.slice(0, n));
      left = left.slice(n);
    }
  }
  const out: Seat[] = [];
  teams.forEach((team, side) => {
    const free = [...ROWS].reverse();
    const take = (i: number, kind: VehicleKind): void => {
      out[i] = { side, kind };
      free.splice(free.indexOf(kind), 1);
    };
    const came = team.sort((a, b) => a - b);
    const late = came.filter((i) => {
      if (!free.includes(people[i].kind)) return true;
      take(i, people[i].kind);
      return false;
    });
    for (const i of late) take(i, free[0]);
  });
  return out;
}

/** Whose vehicle somebody cannot have, because a friend who came before them has it: the vehicle, and the number of that friend. */
export function gone(seats: readonly Seat[], wishes: readonly VehicleKind[], you: number): Map<VehicleKind, number> {
  return new Map(seats.flatMap((s, id): [VehicleKind, number][] => (id < you && s.side === seats[you].side && s.kind === wishes[id] ? [[s.kind, id]] : [])));
}

/** Who is on which team in one match, who drives what there while no person does, and where they start. Every computer works out the same. */
export class Crew {
  /** The team of every racer. */
  readonly side: number[] = [];
  /** The bot that belongs to the vehicle of every racer. */
  readonly cast: Character[] = [];
  /**
   * The place on the grid of every racer. Each row has the same vehicle of all four teams, so none of them starts in front. A team
   * keeps to one half of the grid, because the halves start on two roads, and its vehicles take turns on the left and on the right there.
   */
  readonly slot: number[] = [];

  /** `sides` are the teams of the people. Without them, everybody goes to the first team where their vehicle is free. */
  constructor(people: readonly VehicleKind[], seed: number, sides: readonly number[] = []) {
    // It has dice of its own, so that the bots of a plain race stay as they are.
    const rand = rng(seed * 31 + 977);
    const drawn = <T>(all: readonly T[]): T[] => {
      const left = [...all];
      return all.map(() => left.splice(Math.floor(rand() * left.length), 1)[0]);
    };
    const lanes = drawn(CREWS.map((_, i) => i));
    const all = ROWS.flatMap((kind, row) => drawn(CAST.filter((c) => c.kind === kind)).map((who, side) => ({ kind, side, who, slot: row * CREWS.length + (lanes[side] ^ (row % 2)) })));
    people.forEach((kind, i) => {
      const own = all.find((s) => s.kind === kind && s.side === sides[i]) ?? all.find((s) => s.kind === kind) ?? all[0];
      this.sit(all.splice(all.indexOf(own), 1)[0]);
    });
    all.sort((a, b) => CAST.indexOf(a.who) - CAST.indexOf(b.who)).forEach((s) => this.sit(s));
  }

  private sit({ side, who, slot }: { side: number; who: Character; slot: number }): void {
    this.side.push(side);
    this.cast.push(who);
    this.slot.push(slot);
  }
}
