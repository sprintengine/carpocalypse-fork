import type { Mode } from './arena';
import type { VehicleKind } from './vehicle';
import { TEXT } from '../text';

/** How hard the bots play. People pick it, as they pick a map. */
export type Bite = 'easy' | 'medium' | 'hard' | 'carnage';
export const BITES: Bite[] = ['easy', 'medium', 'hard', 'carnage'];
/** How many steps each level is above the easiest one. */
export const STEPS: Record<Bite, number> = { easy: 0, medium: 1, hard: 2, carnage: 3 };
/** How close to the limit of their car bots drive at best. It is the same car as that of a person on every level. */
const TOP: Record<Bite, number> = { easy: 0.92, medium: 0.998, hard: 0.999, carnage: 1 };
/** The same in games where nobody has learned anything, so that the levels are further apart there. On hard their cars are weaker instead, because people would just fly past a slow one. */
const PLAIN: Record<Bite, number> = { easy: 0.88, medium: 0.91, hard: 0.999, carnage: 1 };
/** In these games the bots drive with what they have learned, in races or in that game. */
const KNOWN: readonly Mode[] = ['race', 'last', 'convoy', 'hardcore', 'rally'];
/** Whether they do so in this game and on this level. In a heist a net only corrects the other bots, so there they keep their own levels. */
export const learns = (bite: Bite, mode: Mode): boolean => STEPS[bite] > 1 && (KNOWN.includes(mode) || mode === 'heist');
export const topOf = (bite: Bite, mode: Mode): number => (KNOWN.includes(mode) ? TOP : PLAIN)[bite];
/** Only on these levels bots have any add-ons. On the others they drive stock vehicles. */
export const built = (bite: Bite): boolean => STEPS[bite] > 1;
/** Something that goes from what it is in an easy game to what it is in carnage, in equal steps. */
export const between = (bite: Bite, easy: number, carnage: number): number => easy * (1 - STEPS[bite] / 3) + carnage * (STEPS[bite] / 3);
export const isBite = (b: unknown): b is Bite => BITES.includes(b as Bite);

/** One of the bots, who is the same in every game. */
export interface Character {
  name: string;
  kind: VehicleKind;
  /** How much they like to ram people, from 0 to 1. Their vehicle looks the part. */
  temper: number;
  /** How much they like bombs and other tricks, from 0 to 1. */
  sly: number;
  /** Their paint, as a number in the list of liveries. */
  colour: number;
}

/** The liveries of the bots come after those of people and of the two teams. */
const PAINT = 22;
/**
 * Everybody who fills an empty place. The angry ones drive in red and black, Crow all in black, the calm ones in blue and green, and the others
 * in yellow, gold and grey. Two who follow each other are on the two teams of an arena, so they have the same kind of vehicle
 * and about the same temper. `TEXT.bots` has their names.
 */
export const CAST: Character[] = ([
  ['ziggy', 'buggy', 0.45, 0.6], ['dusty', 'buggy', 0.5, 0.4],
  ['rusty', 'jeep', 0.9, 0.3], ['skids', 'jeep', 0.85, 0.6],
  ['bigAl', 'truck', 1, 0.2], ['tank', 'truck', 1, 0.4],
  ['roxy', 'bike', 0.8, 0.9], ['crow', 'bike', 0.95, 0.8],
  ['marge', 'jeep', 0.15, 0.3], ['biscuit', 'jeep', 0.1, 0.4],
  ['turboTina', 'buggy', 0.8, 0.8], ['bonk', 'buggy', 0.9, 0.3],
  ['wobble', 'truck', 0.2, 0.2], ['mudge', 'truck', 0.5, 0.5],
  ['sprocket', 'bike', 0.2, 0.5], ['pickles', 'bike', 0.1, 0.7],
  ['granny', 'tanker', 0.95, 0.9], ['clutch', 'tanker', 0.4, 0.5],
  ['pepper', 'tanker', 0.85, 0.9], ['spud', 'tanker', 0.1, 0.1],
] as const).map(([who, kind, temper, sly], i) => ({ name: TEXT.bots[who], kind, temper, sly, colour: PAINT + i }));

export const characterOf = (id: number): Character => CAST[id % CAST.length];

/**
 * What everybody on a grid is called. `cast` are the names of the bots that belong there, and `called` those of the people. When a person
 * has the name of a bot, the bot gets the name of one that has made room for a person, so no two of them are ever called the same.
 */
export function namesOf(cast: readonly string[], called: readonly string[]): string[] {
  const free = cast.filter((name, id) => called[id] && !called.includes(name));
  return cast.map((name, id) => called[id] || (called.includes(name) ? free.shift() ?? name : name));
}

export type Mood = 'calm' | 'cross' | 'furious';
export const moodOf = ({ temper }: Character): Mood => (temper < 0.35 ? 'calm' : temper < 0.75 ? 'cross' : 'furious');
