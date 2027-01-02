/** The habits of the bots on an arena, which `neural/habits.ts` tunes. Each one is a factor for a number in `pilot.ts`, `herd.ts`, `keepers.ts` or `raiders.ts`, and 1 leaves it as it is there. */
import type { Mode } from './arena';
import { between, type Bite } from './cast';
import type { VehicleKind } from './vehicle';

/** How they drive: how hard they think they can brake and turn, how fast they go in narrow places, how much boost they save and how far away something has to be for it, how far they look ahead, how fast they arrive, how far they aim ahead of somebody, how late they pull the handbrake, and how much room they leave to the lava. */
export const DRIVING = ['brake', 'turn', 'tight', 'save', 'boost', 'look', 'arrive', 'lead', 'hand', 'danger'] as const;
/** What they do in each game. The text beside the number says what it is. */
export const PLAYING = {
  hunting: ['closing', 'closes', 'seen', 'others', 'round', 'meet', 'cut', 'rush', 'askew', 'turns'],
  hunted: ['afraid', 'stroll', 'past', 'round', 'tries', 'again', 'shy', 'bomb', 'swerve', 'rush', 'askew', 'turns', 'hop'],
  hill: ['foe', 'guard', 'door', 'comes', 'more', 'edge', 'stands', 'cone', 'bomb'],
  flags: ['foe', 'guard', 'threat', 'hot', 'cover', 'cone', 'bomb', 'back'],
} as const;
export type Habit = (typeof DRIVING)[number] | (typeof PLAYING)[keyof typeof PLAYING][number];
export type Habits = Record<Habit, number>;

const ALL = [...new Set<Habit>([...DRIVING, ...Object.values(PLAYING).flat()])];
export const habits = (own: Partial<Habits> = {}): Habits => ({ ...(Object.fromEntries(ALL.map((k) => [k, 1])) as Habits), ...own });

/** What was learned, for each game. */
const LEARNED: Partial<Record<Mode, Partial<Habits>>> = {
  hill: { brake: 1.96, turn: 1.18, tight: 4.16, save: 0.6, boost: 0.41, look: 1.6, arrive: 0.61, lead: 0.22, hand: 3.7, danger: 0.49, foe: 0.23, guard: 0.57, door: 0.43, comes: 0.22, more: 1.19, edge: 0.23, stands: 1.54, cone: 0.66, bomb: 0.32 },
  flags: { brake: 1.1, turn: 2.52, tight: 4.48, save: 2.41, boost: 1.68, look: 2.78, arrive: 4.48, lead: 0.82, hand: 1.53, danger: 0.73, foe: 4.48, guard: 1.19, threat: 0.65, hot: 1.36, cover: 1.5, cone: 0.78, bomb: 3.21, back: 0.44 },
};
/** In infected each vehicle has learned two things apart from each other: to catch the others, and to get away from them. */
export type Side = 'hunting' | 'hunted';
export const SIDES: Record<Side, Record<VehicleKind, Partial<Habits>>> = {
  hunting: {
    jeep: { brake: 1.96, turn: 1.97, tight: 6.05, save: 0.82, boost: 0.67, look: 1, arrive: 1.53, lead: 1.07, hand: 1.03, danger: 0.5, closing: 2.18, closes: 1.29, seen: 1.74, others: 0.68, round: 1.77, meet: 1.09, cut: 1.26, rush: 1.43, askew: 0.9, turns: 0.92 },
    buggy: { brake: 1.48, turn: 2.26, tight: 4.34, save: 1.1, boost: 1.76, look: 3.59, arrive: 1.26, lead: 1.04, hand: 0.61, danger: 0.57, closing: 4.11, closes: 1.18, seen: 2.69, others: 0.25, round: 1.58, meet: 1.8, cut: 1.22, rush: 1.34, askew: 1.16, turns: 0.96 },
    truck: { brake: 2.15, turn: 2.51, tight: 4.37, save: 0.46, boost: 0.4, look: 3.61, arrive: 0.29, lead: 1, hand: 2.19, danger: 0.5, closing: 3.77, closes: 1.34, seen: 2.51, others: 0.56, round: 1.73, meet: 1.74, cut: 0.95, rush: 1.81, askew: 0.93, turns: 0.8 },
    bike: { brake: 1.91, turn: 1.49, tight: 4.67, save: 0.73, boost: 0.78, look: 4.26, arrive: 2.22, lead: 1.03, hand: 1.44, danger: 0.35, closing: 2.55, closes: 1.39, seen: 1.12, others: 0.46, round: 1.3, meet: 1.43, cut: 1.3, rush: 1.03, askew: 1.54, turns: 1.35 },
    tanker: { brake: 1.53, turn: 2.31, tight: 5.09, save: 1.06, boost: 0.58, look: 1.86, arrive: 1.28, lead: 0.97, hand: 1.36, danger: 0.34, closing: 2.54, closes: 1.35, seen: 2.47, others: 0.43, round: 1.01, meet: 1.33, cut: 0.74, rush: 1.09, askew: 1.22, turns: 0.97 },
  },
  hunted: {
    jeep: { brake: 1.61, turn: 2.78, tight: 3.61, save: 0.71, boost: 1.1, look: 2.25, arrive: 0.9, lead: 1.46, hand: 1.48, danger: 0.71, afraid: 4.3, stroll: 4.01, past: 0.97, round: 0.8, tries: 3.98, again: 0.43, shy: 0.36, bomb: 1.07, swerve: 0.68, rush: 1.01, askew: 0.73, turns: 0.99, hop: 1.08 },
    buggy: { brake: 2.06, turn: 2.75, tight: 1.73, save: 1.12, boost: 1.12, look: 1.57, arrive: 1.17, lead: 1.09, hand: 1.71, danger: 0.92, afraid: 2.81, stroll: 5.58, past: 1.55, round: 1.13, tries: 6.05, again: 0.74, shy: 0.4, bomb: 0.69, swerve: 0.62, rush: 0.85, askew: 1, turns: 1.56, hop: 0.99 },
    truck: { brake: 3.44, turn: 1.74, tight: 3.83, save: 1.12, boost: 1.52, look: 3.8, arrive: 1.19, lead: 1.01, hand: 2, danger: 1.11, afraid: 3.27, stroll: 2.92, past: 1.13, round: 1.39, tries: 4.88, again: 0.46, shy: 0.43, bomb: 0.55, swerve: 0.82, rush: 0.68, askew: 1.05, turns: 1.01, hop: 0.98 },
    bike: { brake: 2.28, turn: 2.3, tight: 2.95, save: 1.03, boost: 0.87, look: 3.43, arrive: 1.37, lead: 0.92, hand: 1.75, danger: 0.74, afraid: 3.3, stroll: 5.26, past: 1.2, round: 1.72, tries: 4.25, again: 0.9, shy: 0.43, bomb: 0.97, swerve: 0.34, rush: 0.86, askew: 0.93, turns: 1.04, hop: 0.79 },
    tanker: { brake: 1.35, turn: 2.24, tight: 4, save: 1.34, boost: 1.28, look: 2.45, arrive: 1.13, lead: 0.73, hand: 1.62, danger: 0.97, afraid: 3.66, stroll: 3.12, past: 1.44, round: 0.91, tries: 4.3, again: 0.86, shy: 0.35, bomb: 0.65, swerve: 0.76, rush: 1.09, askew: 0.91, turns: 1.19, hop: 1.37 },
  },
};
/** On the easier levels they have less of it, and none on the easiest one. */
export function habitsOf(mode: Mode, bite: Bite, kind: VehicleKind = 'jeep', side: Side = 'hunted'): Habits {
  const all = habits();
  for (const [k, x] of Object.entries((mode === 'infected' ? SIDES[side][kind] : LEARNED[mode]) ?? {})) all[k as Habit] = x ** between(bite, 0, 1);
  return all;
}
