import { CAST, isBite, type Bite } from './cast';
import { ALL_IDS, MAPS, type MapId } from './maps';
import type { MapData } from './maps/map';
import { rng } from './noise';
import { KINDS, type VehicleKind } from './vehicle';
import { fresh, PARTS, type Part, type Parts } from './wear';

/** The stages of a rally season, in their order: every map that is only for the rally. A new one joins the season by itself, once it has a line in `PAR`. */
export const STAGES: readonly MapId[] = ALL_IDS.filter((id) => (MAPS[id] as MapData).only === 'rally');

/** When a bot in a jeep passes each tenth of the way, in seconds of the race. The times of the rivals follow from it, because nobody really drives them. */
export const PAR: Partial<Record<MapId, readonly number[]>> = {
  turini: [0, 25.4, 51.8, 73.2, 94.4, 111.3, 128.9, 145.8, 164, 183, 198.7],
  vargasen: [0, 31.1, 53.3, 81.2, 111.7, 134.5, 159.5, 182.8, 218.8, 242.7, 271.5],
  dunesea: [0, 22, 44.7, 63.4, 81.6, 103, 124, 140.9, 165.9, 186.7, 209.7],
};
/** How long each stage is, in kilometres. The whole map would have to be built to find out. */
export const LONG: Partial<Record<MapId, number>> = { turini: 4.4, vargasen: 5.1, dunesea: 5 };

/** Points for the first ones on a stage, as in a real championship. */
export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
/** How many crews there are beside the player. */
const RIVALS = 9;
/** How much of the time of the bot the best of them needs, and how much more the last one does. */
const FIELD: Record<Bite, [best: number, spread: number]> = { easy: [1.16, 0.34], medium: [1.05, 0.28], hard: [0.98, 0.2], carnage: [0.92, 0.13] };
/** On a stage they are so much faster or slower than usual, and now and then something goes wrong and costs them so many seconds. */
const LUCK = { form: 0.022, trouble: 0.12, costs: [12, 40] };

/** How many minutes the mechanics have between two stages. */
export const SERVICE = 20;
/** Whoever needs longer starts the next stage late, and every minute adds so many seconds to their time there. */
export const LATE = 10;
/** The minutes that it takes to mend a part that is all broken. Even a small thing takes a good part of that. */
export const MINUTES: Record<Part, number> = { engine: 16, radiator: 6, gearbox: 13, brakes: 7, steering: 8, suspension: 10, tyres: 5 };
const LEAST = 0.3;
/** Nobody builds a new engine beside the road, so so much of the harm to it stays. */
const STAYS: Partial<Record<Part, number>> = { engine: 0.4 };
/** Less than this is not worth a mechanic. */
const SMALL = 0.02;

/** What is kept of a season. Everything else follows from it. */
export interface Season {
  seed: number;
  bite: Bite;
  /** The car that they drive all of it in, once the first stage has begun. */
  kind: VehicleKind | null;
  /** Their time on each stage that they have finished, with everything that was added. */
  times: number[];
  parts: Parts;
  /** What the mechanics have mended since the last stage, and for how many minutes they have worked. Each part gets one try. */
  mended: Part[];
  worked: number;
  /** Dollars for the whole season, once it is over. */
  prize: number;
}
export const newSeason = (seed: number, bite: Bite): Season => ({ seed, bite, kind: null, times: [], parts: fresh(), mended: [], worked: 0, prize: 0 });

/** The map of the next stage, or null after the last one. */
export const nextStage = (s: Season): MapId | null => STAGES[s.times.length] ?? null;
/** The seconds that come on top of their time on the next stage. */
export const lateBy = (s: Season): number => Math.max(0, s.worked - SERVICE) * LATE;

/** How many minutes it takes to mend a part, or 0 when there is nothing to do. */
export function toMend({ parts, times, mended }: Season, part: Part): number {
  if (!times.length || times.length >= STAGES.length || mended.includes(part) || parts[part] < SMALL) return 0;
  return Math.ceil(MINUTES[part] * (LEAST + (1 - LEAST) * parts[part]));
}
/** Lets the mechanics mend a part. */
export function mend(s: Season, part: Part): void {
  const minutes = toMend(s, part);
  if (!minutes) return;
  s.worked += minutes;
  s.mended.push(part);
  s.parts[part] *= STAYS[part] ?? 0;
}

/** One of the crews against the player: a number in the cast, and their time on every stage. */
interface Rival { who: number; times: number[] }
/** The other crews of a season. The same season always has the same ones, with the same times. */
export function rivals({ seed, bite }: Season): Rival[] {
  const rand = rng(seed * 13 + 7);
  const cast = CAST.map((_, i) => i);
  const [best, spread] = FIELD[bite];
  return Array.from({ length: RIVALS }, (_, i) => {
    const [who] = cast.splice(Math.floor(rand() * cast.length), 1);
    const level = best + (spread * i) / (RIVALS - 1);
    return {
      who,
      times: STAGES.map((id) => {
        const [form, trouble, much] = [rand() * 2 - 1, rand(), rand()];
        return PAR[id]!.at(-1)! * (level + form * LUCK.form) + (trouble < LUCK.trouble ? LUCK.costs[0] + much * (LUCK.costs[1] - LUCK.costs[0]) : 0);
      }),
    };
  });
}

/** A line of the table. `who` is null for the player. */
export interface Row { who: number | null; points: number; total: number; time: number; place: number }
/** Everybody after so many stages, with whoever leads the season first. `time` and `place` are those of the last one of these stages. */
export function table(s: Season, stages = s.times.length): Row[] {
  const all = [{ who: null as number | null, times: s.times }, ...rivals(s)].map(({ who, times }) => ({ who, times, points: 0, total: 0, time: 0, place: 0 }));
  for (let k = 0; k < stages; k++) {
    [...all].sort((a, b) => a.times[k] - b.times[k]).forEach((r, i) => Object.assign(r, { time: r.times[k], place: i + 1, points: r.points + (POINTS[i] ?? 0), total: r.total + r.times[k] }));
  }
  return all.sort((a, b) => b.points - a.points || a.total - b.total).map(({ who, points, total, time, place }) => ({ who, points, total, time, place }));
}

/** When a bot is that far along a stage, from 0 to 1, as a part of its time for all of it. */
export function shareAt(id: MapId, way: number): number {
  const par = PAR[id]!;
  const at = Math.max(0, Math.min(1, way)) * (par.length - 1);
  const i = Math.min(par.length - 2, Math.floor(at));
  return (par[i] + (par[i + 1] - par[i]) * (at - i)) / par.at(-1)!;
}

/** The player has finished a stage in so many seconds, and their car looks like this now. It answers their line of the table. */
export function finishStage(s: Season, time: number, parts: Parts): Row {
  s.times.push(time + lateBy(s));
  Object.assign(s, { parts, mended: [], worked: 0 });
  return table(s).find((r) => r.who === null)!;
}

/** Reads a season that was kept. Whatever is not one, or has other stages than there are now, is thrown away. */
export function readSeason(text: string | null): Season | null {
  try {
    const s = JSON.parse(text ?? '') as Season;
    const good = Number.isFinite(s.seed) && isBite(s.bite) && Array.isArray(s.times) && s.times.length <= STAGES.length && s.times.every((t) => t > 0) && (s.kind === null ? !s.times.length : KINDS.includes(s.kind)) && PARTS.every((p) => s.parts[p] >= 0 && s.parts[p] <= 1) && Math.abs(s.parts.side) === 1 && s.worked >= 0 && Array.isArray(s.mended);
    return good ? s : null;
  } catch {
    return null;
  }
}
