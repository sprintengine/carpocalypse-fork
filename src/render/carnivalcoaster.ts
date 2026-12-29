import * as THREE from 'three';
import { guardAt, guarded, type Deck } from '../sim/course';
import type { Side } from '../sim/maps/map';
import { LEAP } from '../sim/maps/carnivalways';
import { BOOTHS, TOWER } from '../sim/maps/carnivalwalls';
import type { Route, Sample, Track } from '../sim/track';
import { BULB } from './carnival';
import type { Gather } from './carnivalrides';
import { isMain, off, onto, routeOf } from './roadside';

const { abs, sin, cos, atan2, PI, max, hypot } = Math;
/** The timber under the coaster and under its blue ramps. */
const WHITE = ['#efeaf6', '#dcd4ea'];
/** Nobody can drive between the legs, but everybody can drive under the beams. So they hang this high above whatever is below. */
const ROOM = 4.8;
/** A bend that is tighter than this has boards with arrows, one after so many metres. */
const SHARP = { r: 33, every: 15 };

/** White timber with crosses under the coaster and its ramps, lamps along their edges, arrows in the bends, and neon arches over the crests and before the leap. */
export function coaster(track: Track, g: Gather, phone: boolean): void {
  const cloth = new Set(routeOf(track, BOOTHS.road).samples);
  const main = new Set(track.routes.filter(isMain).flatMap((r) => r.samples));
  for (const d of track.decks) {
    for (const p of d.piers) g.k.rod(0.5, [p.x, p.low, p.z], [p.x, p.high, p.z], WHITE[0], 0.12, phone ? 6 : 8);
    if (cloth.has(d.samples[0])) continue;
    timber(track, d, g);
    edges(d, g, main.has(d.samples[0]) ? 900 : 300);
    if (main.has(d.samples[0])) crests(d, g, phone);
  }
  for (const r of track.routes) boards(track, r, g);
  jump(track, g, phone);
  tower(track, g, phone);
}

/** How high the highest thing below a place on a bridge is: the ground, or another road that goes through below it. */
function below(track: Track, p: Sample): number {
  let low = track.heightAt(p.x, p.z);
  for (const r of track.routes) for (const q of r.samples) if (q.y > low && q.y < p.y - 4 && abs(q.x - p.x) < 18 && hypot(q.x - p.x, q.z - p.z) < q.half + p.half) low = q.y;
  return low;
}

function timber(track: Track, deck: Deck, { k }: Gather): void {
  const rows: { p: Sample; high: number }[] = [];
  for (let i = 3; i < deck.samples.length - 3; i += 6) rows.push({ p: deck.samples[i], high: deck.samples[i].y - below(track, deck.samples[i]) });
  const wide = (p: Sample): number => p.half - 0.4;
  rows.forEach(({ p, high }, i) => {
    const w = wide(p);
    const from = ROOM - high;
    if (from > -2) return;
    k.rod(0.16, off(p, -w, from), off(p, w, from), WHITE[0], 0.14, 4);
    k.rod(0.13, off(p, -w, from), off(p, w, -1), WHITE[1], 0.14, 4).rod(0.13, off(p, w, from), off(p, -w, -1), WHITE[1], 0.14, 4);
    const next = rows[i + 1];
    const from2 = next ? ROOM - next.high : 0;
    // Where a road goes through below, the beams along the coaster stop.
    if (!next || from2 > -2 || abs(p.y + from - next.p.y - from2) > 4) return;
    for (const s of [-1, 1]) {
      const w2 = wide(next.p);
      k.rod(0.15, off(p, s * w, from), off(next.p, s * w2, from2), WHITE[0], 0.14, 4);
      k.rod(0.12, off(p, s * w, from), off(next.p, s * w2, -1), WHITE[1], 0.14, 4).rod(0.12, off(p, s * w, -1), off(next.p, s * w2, from2), WHITE[1], 0.14, 4);
    }
  });
}

/** Lamps show both edges from far away. They stand on the rail where there is one. */
function edges(deck: Deck, { lights }: Gather, first: number): void {
  deck.samples.forEach((p, i) => {
    if (i % 2) return;
    for (const side of ['left', 'right'] as Side[]) {
      const up = i > 0 && guarded(deck.samples, i, side) ? guardAt(deck.samples, i, side) : 0;
      const [x, y, z] = off(p, (side === 'left' ? -1 : 1) * (p.half + 0.45), up + 0.28);
      lights.push({ x, y, z, k: i / 2 + first, size: 1.05 });
    }
  });
}

/** An arch of neon over the road, with bulbs along it. */
function arch(p: Sample, n: number, high: number, { k, lights, glows }: Gather, phone: boolean): void {
  const m = onto(p);
  const w = p.half + 0.55;
  const at = (a: number, more = 0): THREE.Vector3 => new THREE.Vector3(cos(a) * w, 0.6 + sin(a) ** 0.8 * high + more, 0);
  const arc = Array.from({ length: 13 }, (_, i) => at((i / 12) * PI));
  k.within(m, (q) => q.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(arc), phone ? 14 : 24, 0.28, 6), BULB[n % 3], 0.8));
  for (let i = 0; i <= 18; i++) { const c = at((i / 18) * PI, 0.35).applyMatrix4(m); lights.push({ x: c.x, y: c.y, z: c.z, k: i, size: 1.35, colour: n % 3 }); }
  glows.push({ x: p.x, y: p.y + 7, z: p.z, size: 15, colour: BULB[n % 3], much: 0.16 });
}
/** An arch stands on the rails at every crest. */
function crests(deck: Deck, g: Gather, phone: boolean): void {
  const { samples } = deck;
  const high = (from: number, to: number): number => max(...samples.slice(max(0, from), to).map((q) => q.y));
  samples.filter((p, i) => i > 12 && i < samples.length - 8 && p.y > high(i - 9, i) && p.y >= high(i, i + 10) && p.y > samples[i - 9].y + 0.8).forEach((p, n) => arch(p, n, 9.2, g, phone));
}

/** Two bright arrows on a dark board. They point to +X, and up before a leap. Both sides look the same. */
function arrows(g: Gather, m: THREE.Matrix4, way: 1 | -1, colour: string): void {
  g.k.within(m, (q) => {
    q.box([3.5, 1.7, 0.16], [0, 0, 0], '#2a1650', 0.12).box([3.7, 0.14, 0.24], [0, 0.88, 0], '#ffd23c', 0.7).box([3.7, 0.14, 0.24], [0, -0.88, 0], '#ffd23c', 0.7);
    for (const x of [-0.8, 0.75]) for (const s of [-1, 1]) q.box([0.95, 0.3, 0.3], [x * way, s * 0.29, 0], colour, 1.5, [0, 0, -s * way * PI / 4]);
  });
}
/** Boards with arrows on the outside of the sharp bends up high. */
function boards(track: Track, r: Route, g: Gather): void {
  let last = -99;
  const n = Math.round(10 / r.step);
  for (let i = n; i < r.samples.length - n; i++) {
    const [a, p, b] = [r.samples[i - n], r.samples[i], r.samples[i + n]];
    if (!p.deck || !p.solid || !a.solid || p.d - last < SHARP.every) continue;
    const turn = atan2(a.tx * b.tz - a.tz * b.tx, a.tx * b.tx + a.tz * b.tz);
    if (abs(turn) < (2 * n * r.step) / SHARP.r) continue;
    // It stands outside, and looks at whoever comes. No other road may be there.
    const out = -Math.sign(turn);
    const [x, y, z] = off(p, out * (p.half + 1.3), 2.75);
    if (track.routes.some((q) => q !== r && q.samples.some((o) => abs(o.y - p.y) < 5 && hypot(o.x - x, o.z - z) < o.half + 2.5))) continue;
    last = p.d;
    const m = new THREE.Matrix4().makeRotationY(atan2(a.tx, a.tz)).setPosition(x, y, z);
    // +X is to the left of the road.
    arrows(g, m, turn > 0 ? -1 : 1, '#ffd23c');
    for (const s of [-1.3, 1.3]) { const foot = new THREE.Vector3(s, 0, 0).applyMatrix4(m); g.k.rod(0.09, [foot.x, y - 3.6, foot.z], [foot.x, y - 0.8, foot.z], '#8f7fb8', 0.1, 4); }
  }
}

/** Before the leap of the coaster an arch says so, with arrows that point up. */
function jump(track: Track, g: Gather, phone: boolean): void {
  const p = track.routes.filter(isMain).flatMap((r) => r.samples).reduce((best, q) => (abs(q.s - (LEAP.d - 30)) < abs(best.s - (LEAP.d - 30)) ? q : best));
  arch(p, 2, 10.5, g, phone);
  const m = onto(p);
  g.k.within(m, (k) => {
    k.box([7.4, 3.6, 0.3], [0, 8.6, 0], '#2a1650', 0.12);
    for (const y of [-0.8, 0.7]) for (const s of [-1, 1]) for (const x of [-2.1, 0, 2.1]) k.box([1.25, 0.36, 0.5], [x + s * 0.38, 8.4 + y, 0], '#ff4fa0', 1.6, [0, 0, -s * PI / 4]);
  });
}

/** The helter-skelter: a striped tower with windows and a pointed roof, which the coaster winds round. */
function tower(track: Track, { k, lights, glows, pools }: Gather, phone: boolean): void {
  const { x, z, r, high } = TOWER;
  const y = track.heightAt(x, z);
  const n = phone ? 14 : 20;
  k.within(new THREE.Matrix4().makeTranslation(x, y, z), (t) => {
    t.turned([[r, -1.5], [r, 2], [r * 0.94, high * 0.5], [r * 0.86, high]], n, '#e8344a', '#fff1d2', [0.34, 0.3, 0.2, 0.3]);
    t.turned([[r * 0.86, high], [r + 0.9, high + 0.5], [r + 0.9, high + 1.5], [r * 0.7, high + 1.6]], n, '#ffd23c', '#ffd23c', 0.45);
    t.turned([[r * 0.7, high + 1.5], [r * 0.7, high + 5]], n, '#ffb347', '#6b3fc0', 0.8);
    t.turned([[r + 1.4, high + 4.8], [r * 0.5, high + 10], [0.4, high + 19]], n, '#7a3bff', '#ffd23c', [0.5, 0.35, 0.3]);
    t.ball(1.5, [0, high + 20, 0], '#ff4fa0', 1.4, 2);
    // Lit windows go round it like the road does.
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * PI * 4;
      const h = 4 + (i / 16) * (high - 7);
      const w = r * (1 - 0.14 * (h / high)) + 0.05;
      t.box([1.7, 2.3, 0.3], [sin(a) * w, h, cos(a) * w], '#ffcf6a', 1.3, [0, a, 0]);
    }
  });
  const ring = (rad: number, up: number, m: number): void => { for (let i = 0; i < m; i++) { const a = (i / m) * 2 * PI; lights.push({ x: x + cos(a) * rad, y: y + up, z: z + sin(a) * rad, k: i, size: 1.4 }); } };
  ring(r + 1.1, high + 1.2, 36);
  ring(r + 1.5, high + 4.7, 36);
  glows.push({ x, y: y + high + 6, z, size: 34, colour: '#ff8ac0', much: 0.3 });
  pools.push({ x, z, r: 40, colour: '#ff7a9a', much: 0.8 }, { x, z, r: 22, colour: '#ffd27a', much: 0.7 });
}
