import { DOUBLE } from '../boosts';
import { nearestOf } from '../nearest';
import { clamp, fbm, lerp, noise, smoothstep } from '../noise';
import { curve } from '../track';
import type { MapData, P, Scatter, Way } from './map';
import { START_ROAD, startRoad } from './startroad';
import { TEXT } from '../../text';

/**
 * A lap around the top of a volcano, with the lava always on the left and the crater wall on the right. The road splits five
 * times. Then the rim road runs along the top, and the ledge road hangs just below it on the inside, with nothing between it
 * and the lava. Three shortcuts go out over the lava itself. Once a lap the road is broken, and everybody has to jump. `s` is the distance along the middle line, and `off` is how far to the right of
 * it a place is, so a negative `off` lies on the lava side.
 */
const LAVA = 8;
const FLOOR = 0;
const HALF: [number, number] = [500, 400];
/** How far the rim road and the ledge road are from the middle line, and how much higher and lower they lie. */
const [APART, UP, DOWN] = [17, 3.5, -5];
const ROAD = 8;
const SHARED = 11;

const CORNERS: [number, number][] = [
  [-190, 292], [-10, 312], [165, 294],
  // A tight corner on the way to the gallows.
  [270, 282], [312, 268], [334, 236], [342, 190],
  [388, 30], [365, -140], [250, -255], [70, -302], [-110, -292], [-275, -235],
  [-390, -112], [-424, -30],
  // A quick left and right before the hot crust.
  [-418, 2], [-388, 24], [-376, 52],
  [-384, 90], [-335, 202],
];

/** Where the road is broken for everybody, as metres along the lap, and the straight that they jump on. */
const CHASM = { at: 965, length: 42 };

/** Makes points straight from `a` to `b`, which count along them, and bends them back over `ease` on both sides. */
function straighten<T extends number[]>(points: T[], a: number, b: number, ease: number): T[] {
  const [p, q] = [points[a], points[b]];
  return points.map((o, i) => {
    const w = smoothstep(a - ease, a, i) * (1 - smoothstep(b, b + ease, i));
    const t = (i - a) / (b - a);
    const out = [...o] as T;
    for (const k of [0, 1]) out[k] = lerp(o[k], lerp(p[k], q[k], t), w);
    return out;
  });
}

/** The middle line, with a point on about every metre. It is a closed loop. */
const LINE = ((): [x: number, z: number][] => {
  const n = CORNERS.length;
  const round = Array.from({ length: n + 5 }, (_, i): P => [...CORNERS[(i + n - 2) % n], 0]);
  const all = curve(round);
  const near = ([x, z]: [number, number], from: number, to: number): number => {
    let best = from;
    for (let i = from; i < to; i++) if (Math.hypot(all[i][0] - x, all[i][1] - z) < Math.hypot(all[best][0] - x, all[best][1] - z)) best = i;
    return best;
  };
  const middle = Math.floor(all.length / 2);
  const loop = all.slice(near(CORNERS[0], 0, middle), near(CORNERS[0], middle, all.length) + 1);
  const far = [0];
  for (let i = 1; i < loop.length; i++) far.push(far[i - 1] + Math.hypot(loop[i][0] - loop[i - 1][0], loop[i][1] - loop[i - 1][1]));
  const count = Math.round(far[far.length - 1]);
  let j = 0;
  const even = Array.from({ length: count }, (_, i): [number, number] => {
    const d = (i / count) * far[far.length - 1];
    while (far[j + 1] < d) j++;
    const t = (d - far[j]) / (far[j + 1] - far[j]);
    return [lerp(loop[j][0], loop[j + 1][0], t), lerp(loop[j][1], loop[j + 1][1], t)];
  });
  return straighten(even, CHASM.at - 40, CHASM.at + 90, 45);
})();
const L = LINE.length;
const wrap = (s: number): number => ((s % L) + L) % L;

function onLine(s: number): { x: number; z: number; tx: number; tz: number } {
  const i = Math.floor(wrap(s));
  const f = wrap(s) - i;
  const [a, b] = [LINE[i], LINE[(i + 1) % L]];
  const [p, q] = [LINE[wrap(i - 4)], LINE[(i + 5) % L]];
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  return { x: lerp(a[0], b[0], f), z: lerp(a[1], b[1], f), tx: (q[0] - p[0]) / l, tz: (q[1] - p[1]) / l };
}

/** The top of the volcano is not quite level. */
const top = (s: number): number => 30 + 2.5 * Math.sin((s / L) * Math.PI * 4 + 1);

type Kind = 'apart' | 'touch' | 'cross';
interface Cut { name: string; reach: number; half: number; pull: number; deck?: [number, number]; gap?: { u: number; length: number } }
/** One place where the road splits. Everything in `rim`, `ledge` and `cut` is given as a part of the way, from 0 to 1. */
interface Split {
  name: string;
  from: number;
  to: number;
  kind: Kind;
  ground: string;
  rim: { patches?: [string, number, number][]; hops?: number[]; strips?: number[] };
  ledge: { patches?: [string, number, number][]; hops?: number[]; strips?: number[] };
  cut?: Cut;
}
const SPLITS: Split[] = [
  {
    name: 'hangman fork', from: 0.055, to: 0.198, kind: 'apart', ground: 'ash',
    rim: { patches: [['humps', 0.32, 0.62]], hops: [0.7], strips: [0.2, 0.58] }, ledge: { hops: [0.5], strips: [0.7] },
    cut: { name: 'the rib', reach: 28, half: 4.5, pull: 0.6 },
  },
  {
    name: 'the gallows', from: 0.242, to: 0.385, kind: 'touch', ground: 'ash',
    rim: { hops: [0.27], strips: [0.7] }, ledge: { patches: [['glass', 0.42, 0.56]], strips: [0.24] },
  },
  {
    name: 'the breach', from: 0.478, to: 0.632, kind: 'apart', ground: 'rock',
    rim: { patches: [['glass', 0.42, 0.55]], hops: [0.8], strips: [0.2, 0.66] }, ledge: { patches: [['humps', 0.34, 0.6]], strips: [0.72] },
    cut: { name: 'the big jump', reach: 42, half: 8, pull: 0.7, gap: { u: 0.4, length: 38 }},
  },
  {
    name: 'widowmaker', from: 0.675, to: 0.82, kind: 'cross', ground: 'rock',
    rim: { hops: [0.24], strips: [0.78] }, ledge: { patches: [['glass', 0.2, 0.32]], strips: [0.74] },
  },
  {
    name: 'hot crust', from: 0.865, to: 0.997, kind: 'apart', ground: 'crust',
    rim: { hops: [0.34, 0.62], strips: [0.18, 0.78] }, ledge: { patches: [['glass', 0.4, 0.6]] },
    cut: { name: 'the broken bridge', reach: 27, half: 4.5, pull: 0.6, deck: [0.34, 0.66] },
  },
];

/** How far a road has moved out to its own side, from 0 to 1. Halfway through a touch, both roads are back side by side. */
function out(kind: Kind, u: number): number {
  const e = smoothstep(0, 0.26, u) * (1 - smoothstep(0.74, 1, u));
  return kind === 'touch' ? e * (1 - (1 - ROAD / APART) * smoothstep(0.3, 0.43, u) * (1 - smoothstep(0.57, 0.7, u))) : e;
}
/** Which side the rim road is on: 1 is outside. It changes over at a crossing, and goes over the other road there. */
const side = (kind: Kind, u: number): number => (kind === 'cross' ? 1 - 2 * smoothstep(0.34, 0.66, u) : 1);

/** Where a road is, as [off, height above the top]. */
function lane(split: Split, road: 'rim' | 'ledge' | 'cut', u: number): [off: number, up: number] {
  const [o, turn] = [out(split.kind, u), side(split.kind, u)];
  // Roads that still overlap, or touch, are level with each other.
  const high = smoothstep(0.45, 1, o);
  if (road === 'cut') return [-APART * o - split.cut!.reach * Math.sin(Math.PI * u) ** 2, DOWN * high];
  const which = road === 'rim' ? turn : -turn;
  let up = high * lerp(DOWN, UP, (which + 1) / 2);
  if (split.kind === 'cross') up += (road === 'rim' ? 4.6 : -4.4) * smoothstep(0.24, 0.44, u) * (1 - smoothstep(0.56, 0.76, u));
  return [which * APART * o, up];
}

const place = (s: number, off: number, up: number): P => {
  const p = onLine(s);
  return [p.x - p.tz * off, p.z + p.tx * off, top(s) + up];
};
const flat = (a: P, b: P): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
const long = (p: P[]): number => p.reduce((n, q, i) => (i ? n + flat(p[i - 1], q) : 0), 0);

const start = SPLITS[SPLITS.length - 1].to * L - L;
const ways: Way[] = [];
const places: Record<string, number> = {};
SPLITS.forEach((split, i) => {
  const before = i ? SPLITS[i - 1].to * L : start;
  const [from, to] = [split.from * L, split.to * L];
  const [open, close] = [`split ${i}`, `meet ${(i + 1) % SPLITS.length}`];
  places[`meet ${i}`] = before - start;
  places[open] = from - start;
  const many = (a: number, b: number, f: (s: number) => P): P[] => {
    const n = Math.round((b - a) / 3);
    return Array.from({ length: n + 1 }, (_, k) => f(a + ((b - a) * k) / n));
  };
  ways.push({
    name: i ? `before ${split.name}` : 'start', mark: 'none', from: `meet ${i}`, to: open, half: SHARED, bank: 3, ground: split.ground,
    points: many(before, from, (s) => place(s, 0, 0)),
    kickers: split.kind === 'cross' ? [{ d: 40, rise: 1.6, ramp: 14, land: 22 }] : [],
    ...(split.name === 'the breach' && {
      gap: { d: CHASM.at - before, length: CHASM.length, ramp: 24, rise: 4.6, deep: 30 },
      // They lie side by side without room between them, or cars slip through and fall short.
      strips: [-7.05, -2.35, 2.35, 7.05].map((lane) => ({ d: CHASM.at - before - 34, lane, top: DOUBLE.top })),
    }),
  });
  const line = (road: 'rim' | 'ledge' | 'cut'): P[] => many(from, to, (s) => place(s, ...lane(split, road, (s - from) / (to - from))));
  const lower = line('ledge');
  for (const road of ['rim', 'ledge'] as const) {
    const { patches = [], hops = [], strips = [] } = split[road];
    const points = road === 'rim' ? line('rim') : lower;
    const total = long(points);
    const way: Way = {
      name: `${split.name}, ${road}`, mark: road === 'rim' ? 'red' : 'black', colour: road === 'rim' ? '#efe3cf' : '#9a4dff',
      from: open, to: close, half: ROAD, bank: 3, ground: split.ground, points,
      // The ledge road gets tighter in the middle, where the lava is close.
      widths: road === 'ledge' && split.kind === 'apart' ? [[0, ROAD], [0.25 * total, ROAD], [0.4 * total, 6.5], [0.62 * total, 6.5], [0.76 * total, ROAD], [total, ROAD]] : undefined,
      patches: patches.map(([ground, a, b]) => ({ ground, from: a * total, to: b * total, fade: 24 })),
      kickers: hops.map((u) => ({ d: u * total, rise: 1.5, ramp: 14, land: 20 })),
      // The boosts of the ledge road lie at the very edge, so whoever wants one risks a fall.
      strips: strips.map((u, k) => ({ d: u * total, lane: road === 'ledge' ? -4.6 : k % 2 ? 3.5 : -3.5, top: 1.25 })),
    };
    if (split.kind === 'cross' && road === 'rim') {
      // The bridge goes on until the other road and its banks are clear of it.
      let d = 0;
      points.forEach((p, k) => {
        if (k) d += flat(points[k - 1], p);
        const u = k / (points.length - 1);
        if (u > 0.3 && u < 0.7 && lower.some((q) => flat(p, q) < 21)) way.deck = [way.deck?.[0] ?? d, d];
      });
    }
    ways.push(way);
  }
  const { cut } = split;
  if (!cut) return;
  const round = line('cut');
  // A jump has to be straight, from before the boosts until everybody has landed. In a bend they push cars off the side of the ramp.
  const part = (u: number): number => Math.round((round.length - 1) * u);
  const points = cut.gap ? straighten(round, part(0.25), part(0.64), part(0.11)) : round;
  const total = long(points);
  ways.push({
    name: cut.name, mark: 'cut', colour: '#ff6a1a', from: open, to: close, half: cut.half, bank: 3, ground: split.ground, points, pull: cut.pull,
    // The road is wide where people land.
    widths: cut.gap ? [[0, ROAD], [0.42 * total, ROAD], [0.5 * total, 12], [0.64 * total, 12], [0.8 * total, ROAD], [total, ROAD]] : [[0, ROAD], [total * 0.1, ROAD], [total * 0.25, cut.half], [total * 0.75, cut.half], [total * 0.9, ROAD], [total, ROAD]],
    deck: cut.deck && [cut.deck[0] * total, cut.deck[1] * total],
    rails: false,
    gap: cut.gap && { d: cut.gap.u * total, length: cut.gap.length, ramp: 24, rise: 4, deep: 30 },
    // A double boost in every lane to make the jump with, and one as a prize for landing it.
    strips: cut.gap && [...[0, -4.4, 4.4].map((lane) => ({ d: cut.gap!.u * total - 46, lane, top: DOUBLE.top })), { d: 0.8 * total, lane: 0, top: 1.25 }],
  });
});

/** The second road from the start runs along the wall of the crater, above the first fork, and comes down where that ends. */
const OUTER = { off: 41, up: 6 };
const first = SPLITS[0].to * L - start;
const beyond = (d: number): number => 1 - smoothstep(first - 125, first - 8, d);
/** It lies away from the lava and has no fork, so it bends more, or it would be the quicker one. */
const outerOff = (d: number): number => OUTER.off * beyond(d) + 2.5 * Math.sin((d - 70) * Math.PI * 2 / 120) * smoothstep(70, 100, d) * (1 - smoothstep(280, 340, d));
/** It is as high as the rim road wherever the two are close to each other. */
function outerUp(d: number): number {
  const { from, to } = SPLITS[0];
  const [off, up] = lane(SPLITS[0], 'rim', clamp((start / L + d / L - from) / (to - from), 0, 1));
  return top(start + d) + lerp(up, OUTER.up, smoothstep(15, 27, outerOff(d) - off));
}
places.wall = 0;
ways.push({
  name: 'start road', mark: 'none', colour: '#ffb52e', from: 'wall', to: 'meet 1', half: START_ROAD, bank: 3, ground: 'ash', start: 'right',
  points: startRoad(first, (d) => onLine(start + d), outerOff, outerUp),
});

/** For each metre of the lap: the off of the outer and the inner edge of the roads, without the shortcuts. */
const EDGES = Array.from({ length: L }, (_, i): [outer: number, inner: number] => {
  const split = SPLITS.find((q) => i >= q.from * L && i <= q.to * L);
  const d = wrap(i - start);
  // The wall stands behind the second road from the start as well.
  const wall = d < first ? OUTER.off * beyond(d) + START_ROAD : 0;
  if (!split) return [Math.max(SHARED, wall), -SHARED];
  const u = (i / L - split.from) / (split.to - split.from);
  const [a, b] = [lane(split, 'rim', u)[0], lane(split, 'ledge', u)[0]];
  return [Math.max(a + ROAD, b + ROAD, wall), Math.min(a, b) - ROAD];
});

/** The nearest place on the middle line. */
const middle = nearestOf(LINE.filter((_, i) => i % 8 === 0));
function nearest(x: number, z: number): { s: number; off: number } {
  const best = middle(x, z) * 8;
  const p = onLine(best);
  const s = wrap(best + clamp((x - p.x) * p.tx + (z - p.z) * p.tz, -5, 5));
  const q = onLine(s);
  const right = (x - q.x) * -q.tz + (z - q.z) * q.tx;
  return { s, off: Math.sign(right) * Math.hypot(x - q.x, z - q.z) };
}

function land(x: number, z: number): number {
  const { s, off } = nearest(x, z);
  const [outer, inner] = EDGES[Math.floor(s) % L];
  const rough = noise(x * 0.09, z * 0.09);
  // Outside, the wall of the crater rises above the road, and behind it the volcano falls away.
  const past = Math.max(0, off - outer - 4);
  const wide = clamp((off - inner) / (outer - inner), 0, 1);
  const spread = smoothstep(2 * SHARED, 2 * (APART + ROAD), outer - inner);
  const wall = smoothstep(2, 13, past) * (11 + fbm(x * 0.035, z * 0.035) * 9 + rough * 1.5) - Math.max(0, past - 17) * 0.8;
  let y = top(s) + spread * lerp(DOWN, UP, wide) + wall;
  // The lava comes through the gap, up to the wall.
  const broken = smoothstep(-2, 2, s - CHASM.at + rough) * (1 - smoothstep(-2, 2, s - CHASM.at - CHASM.length + rough));
  y = lerp(y, FLOOR, broken * (1 - smoothstep(2, 9, past)));
  // Inside, it drops straight into the lava.
  return lerp(FLOOR + rough, Math.max(y, LAVA - 4), smoothstep(-9, -4, off - inner + rough));
}

function scatter({ r, slope, roadDist, add }: Scatter): void {
  // Boulders lie behind the wall and on it, so that everybody can see the lava.
  for (let i = 0; i < 2600; i++) {
    const [x, z] = [(r() * 2 - 1) * (HALF[0] - 10), (r() * 2 - 1) * (HALF[1] - 10)];
    const size = r();
    const { s, off } = nearest(x, z);
    if (off < EDGES[Math.floor(s) % L][0] + 7 || roadDist(x, z) < 7 || slope(x, z) > 0.8) continue;
    add('rock', x, z, 0.7 + size * size * 3, 0.3);
  }
}

export const cauldron: MapData = {
  ...TEXT.maps.cauldron,
  skulls: 2,
  also: ['hardcore', 'last', 'rally'],
  half: HALF,
  net: { loop: true, ways, places, finish: L },
  grounds: {
    rock: { grip: 1.08, colour: '#776c6b' },
    ash: { grip: 0.8, top: 0.95, colour: '#b9aaa0', dust: '#d8cdc6' },
    crust: { grip: 0.94, colour: '#a14f33', dust: '#c98a6a' },
    glass: { grip: 0.45, colour: '#17121f', sound: 'ice' },
    humps: { on: 'dirt', grip: 1, colour: '#8a6a58', bumps: { rise: 0.45, every: 10 } },
  },
  lava: (x, z) => {
    const { s, off } = nearest(x, z);
    return off < 0 || (off < 22 && s > CHASM.at - 6 && s < CHASM.at + CHASM.length + 6) ? LAVA : -Infinity;
  },
  main: { points: [], half: ROAD },
  branches: [],
  river: [],
  cliff: [-75, 382, 35],
  startS: 62,
  land,
  ground: () => [0, 0, 0],
  surface: () => 'dirt',
  strips: [],
  scatter,
};
