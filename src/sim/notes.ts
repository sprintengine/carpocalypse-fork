import type { Track } from './track';

/** What a co-driver reads out: a bend, or a jump. */
export interface Note {
  /** Where it begins and ends, along the stage. */
  from: number;
  to: number;
  /** -1 for a bend to the left, 1 for one to the right, and 0 for a jump. */
  side: -1 | 0 | 1;
  /** How fast the bend is: 1 is the slowest and 6 is nearly flat out. A hairpin is 0. */
  speed: number;
  /** How far the road turns, in radians. */
  turn: number;
  /** The end of the bend is much tighter than its beginning. */
  tightens: boolean;
  /** The kind of ground of the map in it that holds so much worse than the road before it that people have to know. */
  slick: string | null;
}

/** Up to this radius, in metres, a bend has the number 1, then 2, and so on. Beyond the last one it needs no note. */
const RADII = [22, 32, 45, 62, 88, 130];
/** Whatever turns this far within so small a radius is a hairpin. */
const HAIRPIN = { turn: 2.3, radius: 24 };
/** The road turns at least this far in a bend that is worth a note. */
const LEAST = 0.3;
/** The bend of the road is measured over so many metres before and after a place. */
const REACH = 8;
/** Ground that holds so much worse than what comes before it gets a warning. */
const SLICK = 0.72;

/** The notes for a road from a start to a finish, in their order. */
export function notesOf(track: Track): Note[] {
  const { samples, step } = track.main;
  const k = Math.max(1, Math.round(REACH / step));
  const last = samples.length - 1;
  const bend = samples.map((_, i) => {
    const [a, b] = [Math.max(0, i - k), Math.min(last, i + k)];
    const [p, q] = [samples[a], samples[b]];
    return Math.atan2(p.tx * q.tz - p.tz * q.tx, p.tx * q.tx + p.tz * q.tz) / ((b - a) * step);
  });
  const flat = 1 / RADII[RADII.length - 1];
  const grip = (i: number): number => {
    const { x, y, z } = samples[Math.max(0, Math.min(last, i))];
    return track.tyresAt(x, y, z).grip;
  };
  const notes: Note[] = [];
  for (let i = 0; i <= last;) {
    const side = Math.sign(bend[i]) as -1 | 1;
    let j = i;
    let [turn, most, where] = [0, 0, i];
    while (j <= last && Math.sign(bend[j]) === side && Math.abs(bend[j]) > flat) {
      turn += Math.abs(bend[j]) * step;
      if (Math.abs(bend[j]) > most) [most, where] = [Math.abs(bend[j]), j];
      j++;
    }
    if (turn > LEAST) {
      const radius = 1 / most;
      // The tightest place says most about a bend, but not when it comes late.
      const early = Math.max(...bend.slice(i, i + Math.max(1, Math.round((j - i) * 0.4))).map(Math.abs));
      const [before, inside] = [grip(i - Math.round(30 / step)), Math.min(...[0, 0.25, 0.5, 0.75, 1].map((u) => grip(Math.round(i + (j - i) * u))))];
      const worst = inside < before * SLICK || inside < 0.35;
      notes.push({
        from: samples[i].s, to: samples[Math.min(j, last)].s, side, turn,
        speed: turn > HAIRPIN.turn && radius < HAIRPIN.radius ? 0 : RADII.findIndex((r) => radius <= r) + 1 || RADII.length,
        tightens: where > i + (j - i) * 0.6 && most > early * 1.5,
        slick: worst ? slickest(track, i, j) : null,
      });
    }
    i = Math.max(j, i + 1);
  }
  for (const w of track.net?.ways ?? []) if (w.from === 'start') for (const { d, rise } of w.kickers ?? []) if (rise > 1) notes.push({ from: d - 4, to: d + 25, side: 0, speed: 6, turn: 0, tightens: false, slick: null });
  return notes.sort((a, b) => a.from - b.from);
}

/** The name of the ground between two samples that holds worst. */
function slickest(track: Track, from: number, to: number): string | null {
  let [name, least]: [string | null, number] = [null, Infinity];
  for (let i = from; i <= Math.min(to, track.main.samples.length - 1); i += 4) {
    const { x, y, z } = track.main.samples[i];
    const { grip } = track.tyresAt(x, y, z);
    if (grip < least) [name, least] = [track.groundNamed(x, y, z), grip];
  }
  return name;
}
