import { clamp } from '../sim/noise';
import { byRails } from '../sim/maps/runawayroute';
import { guards, MINE, mineEnds } from '../sim/maps/runawayworks';
import type { Route, Sample, Track } from '../sim/track';
import type { Cloth } from './carnivalkit';
import { holesOf, onto } from './roadside';
import { TONE } from './runawaykit';

/** The road turns so far within 18 metres where a board with arrows stands, and so far in all where a bend gets any. In radians. */
const SHARP = { here: 0.6, all: 1 };
/** Boards before a leap stand so many metres before its lip, and the first ones only before a leap of at least `big` metres. */
const EARLY = { boards: [62, 40, 20], big: 20 };
/** The land beside the road is at least this much lower where white stones mark its edge. */
const DROP = 3.5;

/**
 * What shows people early where the road goes: white stones where the land falls away beside it, boards with arrows on the outer
 * side of every tight bend, and tall ones with arrows that point up before every big leap. They are too light to stop anybody.
 */
export function signs(track: Track, k: Cloth): void {
  const roads = track.routes.map((r) => r.samples);
  const walls = guards().flat();
  const [from, to] = mineEnds();
  /** Whether nothing else is there: no other road, no wall of boards, and no rails. */
  const free = (own: Route, x: number, z: number): boolean => Math.abs(byRails(x, z)[1]) > 4.5
    && walls.every((w) => (w.x - x) ** 2 + (w.z - z) ** 2 > 16)
    && roads.every((all) => all.every((q) => (q.x - x) ** 2 + (q.z - z) ** 2 > (q.half + (all === own.samples ? 0.1 : 1.2)) ** 2));

  track.routes.forEach((route, n) => {
    const { samples } = route;
    const last = samples[samples.length - 1].d;
    const at = (d: number): Sample => samples[Math.round((clamp(d, 0, last) / last) * (samples.length - 1))];
    /** Draws a thing `room` metres beside the road, or nearer to it at the edge of a cliff. Its front faces whoever comes, and X is to their left. */
    const put = (d: number, side: number, room: number, back: number, draw: (c: Cloth) => void): void => {
      const p = at(d);
      const spot = (wide: number): [x: number, z: number] => [p.x - p.tz * side * (p.half + wide), p.z + p.tx * side * (p.half + wide)];
      const wide = [room, 1, 0.5, 0.2].find((w) => w <= room && p.y - track.heightAt(...spot(w)) < 0.9);
      if (wide === undefined || !p.solid || p.deck || (route.name === MINE.road && d > from - 8 && d < to + 8)) return;
      const [x, z] = spot(wide);
      if (!free(route, x, z)) return;
      const q = at(d - back);
      const l = Math.hypot(x - q.x, z - q.z);
      k.within(onto({ x, y: track.heightAt(x, z), z, ...(back ? { tx: (x - q.x) / l, tz: (z - q.z) / l } : { tx: p.tx, tz: p.tz }) }), draw);
    };
    const turned = (a: number, b: number): number => { const [p, q] = [at(a), at(b)]; return Math.atan2(p.tx * q.tz - p.tz * q.tx, p.tx * q.tx + p.tz * q.tz); };

    for (let d = 10; d < last - 10; d += 2) {
      const right = Math.sign(turned(d - 9, d + 9));
      if (Math.abs(turned(d - 9, d + 9)) < SHARP.here) continue;
      let [end, sum] = [d, 0];
      while (end < last - 10 && turned(end - 9, end + 9) * right > SHARP.here) { sum += Math.abs(turned(end, end + 2)); end += 2; }
      if (sum > SHARP.all) for (let b = d - 2; b <= end + 2; b += 9) put(b, -right, 1.7, 24, (c) => arrows(c, right));
      d = end + 6;
    }

    const way = track.net!.ways[n];
    for (const { d, length } of holesOf(way)) {
      if (length > EARLY.big) for (const b of EARLY.boards) for (const side of [-1, 1]) put(d - b, side, 1.7, 24, leap);
    }

    for (const side of [-1, 1]) for (let d = 6; d < last - 6; d += 5) {
      const p = at(d);
      const beyond = [5, 8].map((o) => track.heightAt(p.x - p.tz * side * (p.half + o), p.z + p.tx * side * (p.half + o)));
      if (Math.min(...beyond) < p.y - DROP) put(d, side, 0.5, 0, stone);
    }
  });
}

/** A white stone with a red top. */
const stone = (c: Cloth): void => void c.box([0.5, 0.8, 0.95], [0, 0.2, 0], TONE.white, 0.12, [0, 0.12, 0]).box([0.42, 0.16, 0.85], [0, 0.66, 0], TONE.red, 0.2, [0, 0.12, 0]);

/** A yellow board on two posts, with three black arrows to the right or to the left. X is to the left here. */
function arrows(c: Cloth, right: number): void {
  for (const x of [-1.15, 1.15]) c.box([0.16, 1.7, 0.16], [x, 0.4, 0.1], TONE.dark);
  c.box([3.3, 1.5, 0.12], [0, 1.7, 0], TONE.yellow, 0.35);
  for (const x of [-1, 0, 1]) for (const s of [-1, 1]) c.box([0.86, 0.26, 0.05], [x, 1.7 + s * 0.27, -0.08], TONE.black, 0, [0, 0, s * right * 0.72]);
}

/** A tall red board with three white arrows that point up. */
function leap(c: Cloth): void {
  for (const x of [-0.6, 0.6]) c.box([0.16, 1.7, 0.16], [x, 0.3, 0.1], TONE.dark);
  c.box([1.9, 2.9, 0.12], [0, 2.2, 0], TONE.red, 0.3);
  for (const y of [1.3, 2.15, 3]) for (const s of [-1, 1]) c.box([0.92, 0.26, 0.05], [s * 0.33, y, -0.08], TONE.white, 0.5, [0, 0, s * -0.72]);
}
