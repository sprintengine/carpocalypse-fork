/** The habits of the bots on an arena, which `neural/habits.ts` tunes. Each one is a factor for a number in `pilot.ts`, `herd.ts`, `keepers.ts` or `raiders.ts`, and 1 leaves it as it is there. */
import type { Mode } from './arena';
import { between, type Bite } from './cast';

/** How they drive: how hard they think they can brake and turn, how fast they go in narrow places, how much boost they save and how far away something has to be for it, how far they look ahead, how fast they arrive, how far they aim ahead of somebody, how late they pull the handbrake, and how much room they leave to the lava. */
export const DRIVING = ['brake', 'turn', 'tight', 'save', 'boost', 'look', 'arrive', 'lead', 'hand', 'danger'] as const;
/** What they do in each game. The text beside the number says what it is. */
export const PLAYING = {
  infected: ['afraid', 'stroll', 'closing', 'closes', 'seen', 'past', 'round', 'tries', 'again', 'others', 'meet', 'shy', 'bomb', 'swerve'],
  hill: ['foe', 'guard', 'door', 'comes', 'more', 'edge', 'stands', 'cone', 'bomb'],
  flags: ['foe', 'guard', 'threat', 'hot', 'cover', 'cone', 'bomb', 'back'],
} as const;
export type Habit = (typeof DRIVING)[number] | (typeof PLAYING)[keyof typeof PLAYING][number];
export type Habits = Record<Habit, number>;

const ALL = [...new Set<Habit>([...DRIVING, ...Object.values(PLAYING).flat()])];
export const habits = (own: Partial<Habits> = {}): Habits => ({ ...(Object.fromEntries(ALL.map((k) => [k, 1])) as Habits), ...own });

/** What was learned, for each game. */
const LEARNED: Partial<Record<Mode, Partial<Habits>>> = {
  infected: { brake: 1.89, turn: 1.64, tight: 2.62, save: 0.8, boost: 1.2, look: 2.46, arrive: 1.07, lead: 1.17, hand: 1.43, danger: 0.77, afraid: 2.98, stroll: 4.45, closing: 3.58, closes: 1.65, seen: 0.98, past: 0.86, round: 0.89, tries: 4.48, again: 0.74, others: 0.22, meet: 1.38, shy: 0.43, bomb: 0.77, swerve: 0.81 },
  hill: { brake: 1.96, turn: 1.18, tight: 4.16, save: 0.6, boost: 0.41, look: 1.6, arrive: 0.61, lead: 0.22, hand: 3.7, danger: 0.49, foe: 0.23, guard: 0.57, door: 0.43, comes: 0.22, more: 1.19, edge: 0.23, stands: 1.54, cone: 0.66, bomb: 0.32 },
  flags: { brake: 1.1, turn: 2.52, tight: 4.48, save: 2.41, boost: 1.68, look: 2.78, arrive: 4.48, lead: 0.82, hand: 1.53, danger: 0.73, foe: 4.48, guard: 1.19, threat: 0.65, hot: 1.36, cover: 1.5, cone: 0.78, bomb: 3.21, back: 0.44 },
};
/** On the easier levels they have less of it, and none on the easiest one. */
export const habitsOf = (mode: Mode, bite: Bite): Habits => {
  const all = habits();
  for (const [k, x] of Object.entries(LEARNED[mode] ?? {})) all[k as Habit] = x ** between(bite, 0, 1);
  return all;
};
