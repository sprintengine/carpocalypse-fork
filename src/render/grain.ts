import { rng } from '../sim/noise';

/**
 * Draws the close-up textures. None of this needs a browser page, so that it can run beside the game, in grainworker.ts.
 * The names are in the order of the layers in the picture.
 */
export const GROUNDS = ['gravel', 'rock', 'grass', 'sand', 'earth', 'snow', 'tar', 'basalt'] as const;
export type GroundKind = (typeof GROUNDS)[number];

/** Something to call every now and then during the work, so that others know that it goes on. */
export const pulse = { beat: (): void => {} };

/** Soft noise that repeats after `cells` squares, added to `out`. */
function lattice(N: number, cells: number, r: () => number, amp: number, out: Float32Array, tall = cells): void {
  pulse.beat();
  const v = Float32Array.from({ length: cells * tall }, () => r() * amp);
  const [left, right, part] = [new Int32Array(N), new Int32Array(N), new Float32Array(N)];
  for (let x = 0; x < N; x++) {
    const fx = (x / N) * cells;
    const u = fx - Math.floor(fx);
    left[x] = Math.floor(fx);
    right[x] = (left[x] + 1) % cells;
    part[x] = u * u * (3 - 2 * u);
  }
  for (let y = 0; y < N; y++) {
    const fy = (y / N) * tall;
    const iy = Math.floor(fy);
    let w = fy - iy;
    w = w * w * (3 - 2 * w);
    const [a, b] = [iy * cells, ((iy + 1) % tall) * cells];
    for (let x = 0, k = y * N; x < N; x++, k++) {
      const i = left[x];
      const j = right[x];
      const u = part[x];
      const top = v[a + i] + (v[a + j] - v[a + i]) * u;
      out[k] += top + (v[b + i] + (v[b + j] - v[b + i]) * u - top) * w;
    }
  }
}

/** Several sizes of noise on top of each other, from 0 to 1. With `tall` it is stretched. */
function cloud(N: number, from: number, octaves: number, r: () => number, tall = from, less = 0.55): Float32Array {
  const out = new Float32Array(N * N);
  let sum = 0;
  for (let o = 0, amp = 1; o < octaves; o++, amp *= less) sum += amp;
  // What is finer than the picture is left out, but it still counts, so that every size of the picture looks alike.
  for (let o = 0, k = 1, amp = 1 / sum; o < octaves; o++, k *= 2, amp *= less) {
    if (Math.max(from, tall) * k <= N / 2) lattice(N, from * k, r, amp, out, tall * k);
    else for (let i = 0; i < out.length; i++) out[i] += amp / 2;
  }
  return out;
}

const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** The mean of everything within `R` pixels, along the rows and then down them. */
function blur(N: number, from: Float32Array, R: number): Float32Array {
  const [mid, out, sums] = [new Float32Array(N * N), new Float32Array(N * N), new Float32Array(N)];
  const n = 1 / (R * 2 + 1);
  for (let o = 0; o < N * N; o += N) {
    let sum = 0;
    for (let x = -R; x <= R; x++) sum += from[o + ((x + N) % N)];
    for (let x = 0; x < N; x++) {
      mid[o + x] = sum * n;
      const [come, go] = [x + R + 1, x - R];
      sum += from[o + (come >= N ? come - N : come)] - from[o + (go < 0 ? go + N : go)];
    }
  }
  // Whole rows at a time, because jumping from row to row is slow in a big picture.
  for (let y = -R; y <= R; y++) for (let x = 0, o = ((y + N) % N) * N; x < N; x++) sums[x] += mid[o + x];
  for (let y = 0; y < N; y++) {
    const [o, come, go] = [y * N, ((y + R + 1) % N) * N, ((y - R + N) % N) * N];
    for (let x = 0; x < N; x++) {
      out[o + x] = sums[x] * n;
      sums[x] += mid[come + x] - mid[go + x];
    }
  }
  return out;
}

type Colour = readonly [number, number, number];
/** What a ground is made of: how high it is, how light, and its colour, where 1 is the colour that the map gives it. */
class Patch {
  readonly height: Float32Array;
  readonly tone: Float32Array;
  readonly hue: Float32Array;
  constructor(readonly N: number, readonly r: () => number) {
    this.height = new Float32Array(N * N);
    this.tone = new Float32Array(N * N);
    this.hue = new Float32Array(N * N * 3);
  }

  /** `at` sets the height and the tone of every place, and gives how far its colour is on the way from `low` to `high`. */
  fill(low: Colour, high: Colour, at: (k: number, x: number, y: number) => number): void {
    const { N, hue } = this;
    const [r, g, b] = low;
    const [dr, dg, db] = high.map((v, c) => v - low[c]);
    for (let y = 0, k = 0, o = 0; y < N; y++) {
      for (let x = 0; x < N; x++, k++, o += 3) {
        const t = at(k, x, y);
        hue[o] = r + dr * t;
        hue[o + 1] = g + dg * t;
        hue[o + 2] = b + db * t;
      }
    }
  }

  /**
   * Lays broken stones on the ground, the big ones first. Each is cut from a few straight sides and has a top of three faces,
   * and `round` wears its corners off. `sunk` is how much of it is in the ground, `where` says how many of them lie at a place.
   */
  stones(count: number, small: number, big: number, { round = 0.5, sunk = 0.3, high = 1, colours, where }: { round?: number; sunk?: number; high?: number; colours: readonly Colour[]; where?: (k: number) => number }): void {
    const { N, r, height, tone, hue } = this;
    for (let i = 0; i < count; i++) {
      if (i % 100 === 0) pulse.beat();
      const R = (big * (small / big) ** Math.sqrt(i / count) * N) / 2;
      const [cx, cy] = [r() * N, r() * N];
      const sides = 5 + Math.floor(r() * 4);
      const [turn, long, light, pick, luck] = [r() * 6.283, 0.62 + r() * 0.38, r(), Math.floor(r() * colours.length), r()];
      const cut = Array.from({ length: sides }, () => 0.72 + r() * 0.28);
      const tilt = Array.from({ length: 3 }, () => [(r() - 0.5) * 0.9, (r() - 0.5) * 0.9, 0.82 + r() * 0.3]);
      const at = (Math.floor(cy) % N) * N + (Math.floor(cx) % N);
      // Less than a pixel is only noise.
      if (R < 0.8 || (where && luck > where(at))) continue;
      const [c, s, base, size] = [Math.cos(turn), Math.sin(turn), height[at], ((R * 2) / N) * 5.5 * high];
      const own = colours[pick];
      const dirs = cut.map((d, j) => {
        const a = ((j + 0.3 * Math.sin(j * 7 + i)) / sides) * 6.283;
        return [Math.cos(a) / d, Math.sin(a) / d];
      });
      const E = Math.ceil(R);
      for (let dy = -E; dy <= E; dy++) {
        const row = ((Math.floor(cy) + dy + N) % N) * N;
        for (let dx = -E; dx <= E; dx++) {
          if (dx * dx + dy * dy > R * R) continue;
          const [px, py] = [(dx * c + dy * s) / R, (dy * c - dx * s) / (R * long)];
          let side = 0;
          for (const [a, b] of dirs) side = Math.max(side, px * a + py * b);
          const d = side + (Math.sqrt(px * px + py * py) - side) * round * 0.7;
          if (d >= 1) continue;
          let top = Math.sqrt(1 - d * d);
          const dome = top;
          for (const [a, b, h] of tilt) top = Math.min(top, h + px * a + py * b);
          top = top + (dome - top) * round;
          const k = row + ((Math.floor(cx) + dx + N) % N);
          const h = base + (top - sunk) * size;
          if (h <= height[k]) continue;
          height[k] = h;
          // A little of what the ground had stays, as dust on the stone.
          const dust = clamp(0.55 - top * 0.6) * 0.8;
          tone[k] = tone[k] * dust + (0.26 + light * 0.56 + (top - 0.6) * 0.12) * (1 - dust);
          for (let q = 0; q < 3; q++) hue[k * 3 + q] = hue[k * 3 + q] * dust + own[q] * (1 - dust);
        }
      }
    }
  }

  /** Thin cracks around plates that do not all have the same size. It gives how deep a crack is at each place. */
  cracks(cells: number, wide: number, bend: Float32Array, far: number): { deep: Float32Array; plate: Float32Array } {
    const { N, r } = this;
    const pts = Float32Array.from({ length: cells * cells * 3 }, () => r());
    const [deep, plate] = [new Float32Array(N * N), new Float32Array(N * N)];
    const W = Math.max(wide, 1.3 / N) * cells;
    const M = N * N;
    const other = N * (N >> 1) + (N >> 2);
    for (let y = 0, k = 0; y < N; y++) {
      if (y % 64 === 0) pulse.beat();
      for (let x = 0; x < N; x++, k++) {
        const px = (x / N) * cells + (bend[k] - 0.5) * far + cells;
        const py = (y / N) * cells + (bend[k + other < M ? k + other : k + other - M] - 0.5) * far + cells;
        const [ix, iy] = [px | 0, py | 0];
        let [f1, f2, id] = [9, 9, 0];
        for (let j = iy - 1; j <= iy + 1; j++) {
          const row = (j % cells) * cells;
          for (let i = ix - 1; i <= ix + 1; i++) {
            const o = (row + (i % cells)) * 3;
            const ax = i + pts[o] - px;
            const ay = j + pts[o + 1] - py;
            const d = ax * ax + ay * ay;
            if (d < f1) {
              f2 = f1;
              f1 = d;
              id = pts[o + 2];
            } else if (d < f2) f2 = d;
          }
        }
        deep[k] = 1 - smooth(W * 0.35, W * 1.6, Math.sqrt(f2) - Math.sqrt(f1));
        plate[k] = id;
      }
    }
    return { deep, plate };
  }

  /** Whatever is lower than its surroundings gets less light. It is this that makes stones lie on the ground, and not float. */
  shade(much: number, sizes: readonly number[] = [0.006, 0.02]): void {
    const { N, height, tone } = this;
    for (const s of sizes) {
      const round = blur(N, height, Math.max(1, Math.round(s * N)));
      for (let k = 0; k < tone.length; k++) {
        const d = (height[k] - round[k]) * much;
        tone[k] += d < 0 ? Math.max(d, -0.4) : Math.min(d * 0.45, 0.13);
      }
    }
  }
}

const ONE: Colour = [1, 1, 1];
/** The colours that broken stone has beside that of the land: rust, grey, cream and dark. */
const MIXED: readonly Colour[] = [ONE, [1.16, 0.93, 0.74], [0.8, 0.98, 1.24], [1.14, 1.06, 0.84], [0.95, 0.95, 1.02], [1.28, 0.82, 0.64], [0.87, 1.0, 1.12]];

const PAINT: Record<GroundKind, (p: Patch) => number> = {
  /** Loose broken stones of all sizes, with grit between them. */
  gravel(p) {
    const { N, r, height, tone } = p;
    const [soft, grit] = [cloud(N, 3, 4, r), cloud(N, 60, 3, r, 60, 0.8)];
    p.fill([1.06, 0.97, 0.9], [0.97, 1.01, 1.06], (k) => {
      height[k] = soft[k] * 0.22 + grit[k] * 0.12;
      tone[k] = 0.2 + soft[k] * 0.22 + grit[k] * 0.36;
      return soft[k];
    });
    p.stones(5200, 0.006, 0.022, { colours: MIXED, round: 0.35, sunk: 0.15 });
    p.stones(620, 0.018, 0.075, { colours: MIXED, round: 0.45, sunk: 0.35, high: 0.8 });
    p.stones(2600, 0.005, 0.014, { colours: MIXED, round: 0.4, sunk: 0.2, where: (k) => (soft[k] > 0.5 ? 0.9 : 0.25) });
    p.shade(3.2);
    return 5.5;
  },
  /** Sandstone: rough beds of different hardness, flakes that have broken off, pits and a few long cracks. */
  rock(p) {
    const { N, r, height, tone } = p;
    const [bend, bed, face, fine, wide] = [cloud(N, 3, 4, r), cloud(N, 3, 6, r, 22, 0.62), cloud(N, 5, 6, r), cloud(N, 48, 4, r, 48, 0.75), cloud(N, 2, 3, r)];
    const { deep } = p.cracks(4, 0.004, bend, 1.3);
    const { deep: chips, plate } = p.cracks(13, 0.005, face, 1.5);
    p.fill([1.13, 0.92, 0.82], [0.93, 1.03, 1.1], (k) => {
      // Flakes are cut into flat steps with rough edges.
      const t = (face[k] * 0.55 + bed[k] * 0.45 + (fine[k] - 0.5) * 0.05) * 9;
      const f = t - Math.floor(t);
      const step = (Math.floor(t) + Math.min(1, f * 4)) / 9;
      const crack = deep[k] * smooth(0.42, 0.56, wide[k]);
      const chip = chips[k] * smooth(0.52, 0.42, face[k]) * 0.6;
      const pit = smooth(0.36, 0.24, fine[k]);
      height[k] = step * 0.62 + bed[k] * 0.28 + fine[k] * 0.09 + plate[k] * 0.05 - crack * 0.22 - chip * 0.08 - pit * 0.05;
      tone[k] = 0.3 + step * 0.2 + (bed[k] - 0.5) * 0.35 + (fine[k] - 0.5) * 0.28 + plate[k] * 0.06 - crack * 0.4 - chip * 0.18 - pit * 0.08;
      return smooth(0.34, 0.66, bed[k] * 0.6 + face[k] * 0.4 + (plate[k] - 0.5) * 0.12);
    });
    p.shade(2.6);
    return 7;
  },
  /** Thousands of bent blades in tufts, green, yellow and dry ones, with dark soil below. */
  grass(p) {
    const { N, r, height, tone, hue } = p;
    const [soft, patch, grit] = [cloud(N, 4, 3, r), cloud(N, 3, 3, r), cloud(N, 60, 2, r)];
    p.fill([1.12, 0.86, 0.9], ONE, (k) => {
      height[k] = soft[k] * 0.22;
      tone[k] = 0.06 + soft[k] * 0.1 + grit[k] * 0.1;
      return 0;
    });
    const kinds: readonly Colour[] = [ONE, [0.86, 1.05, 0.9], [1.12, 1.03, 0.8], [0.94, 1.03, 1.1], [1.32, 1.02, 0.95]];
    const blades = 13000;
    const thick = N / 512;
    for (let i = 0; i < blades; i++) {
      if (i % 1000 === 0) pulse.beat();
      let [x, y, a] = [r() * N, r() * N, r() * 6.283];
      const [long, bend, luck, young, wide] = [N * (0.022 + r() * 0.05), ((r() - 0.5) * 0.11) / thick, r(), r(), (0.8 + r() * 1.1) * thick];
      const here = patch[Math.floor(y) * N + Math.floor(x)];
      const own = kinds[luck < 0.06 + smooth(0.55, 0.7, here) * 0.25 ? 4 : Math.floor(((here * 2 + young) * 1.7) % 4)];
      const top = 0.25 + (i / blades) * 0.45 + r() * 0.18;
      const light = 0.3 + r() * 0.42;
      for (let s = 0; s < long; s++) {
        const t = s / long;
        const half = Math.max(0.5, wide * (1 - t * t));
        const [ca, sa] = [Math.cos(a), Math.sin(a)];
        for (let w = -Math.ceil(half); w <= half; w++) {
          if (Math.abs(w) > half) continue;
          const k = ((Math.round(y + ca * w) + N) % N) * N + ((Math.round(x - sa * w) + N) % N);
          // A blade has a fold along its middle, and leans up from the ground to its tip.
          const h = top * (0.45 + 0.55 * t) - (Math.abs(w) / (half + 1)) * 0.07;
          if (h < height[k]) continue;
          height[k] = h;
          tone[k] = light * (0.42 + 0.58 * t) + (w < 0 ? 0.05 : 0) + 0.08;
          for (let c = 0; c < 3; c++) hue[k * 3 + c] = own[c];
        }
        x += ca;
        y += sa;
        a += bend;
      }
    }
    p.shade(1.1, [0.006, 0.03]);
    return 3.2;
  },
  /** Fine sand in ripples that the wind has left, which split and end, with grains of many colours and a few small stones. */
  sand(p) {
    const { N, r, height, tone } = p;
    const [warp, grit, wide, speck] = [cloud(N, 3, 4, r), cloud(N, 90, 3, r, 90, 0.9), cloud(N, 3, 4, r), cloud(N, 128, 2, r, 128, 0.9)];
    p.fill([1.08, 0.95, 0.86], [0.96, 1.02, 1.08], (k, _, y) => {
      const t = (y / N) * 14 + warp[k] * 3.2;
      const f = t - Math.floor(t);
      const up = f < 0.72 ? f / 0.72 : (1 - f) / 0.28;
      const some = smooth(0.36, 0.56, wide[k]);
      const ripple = up * up * (3 - 2 * up) * some;
      height[k] = ripple * 0.11 + warp[k] * 0.3 + grit[k] * 0.07;
      tone[k] = 0.24 + (grit[k] - 0.5) * 0.4 + ripple * 0.09 + wide[k] * 0.12 + (speck[k] > 0.72 ? 0.14 : speck[k] < 0.27 ? -0.1 : 0);
      return clamp(ripple * 0.5 + (grit[k] - 0.5) * 1.6 + wide[k] * 0.5);
    });
    p.stones(240, 0.004, 0.016, { colours: MIXED, round: 0.7, sunk: 0.35, where: (k) => smooth(0.56, 0.4, wide[k]) });
    p.shade(2.4);
    return 4.5;
  },
  /** Earth that wheels have packed hard, with crushed stone pressed into it and grit in the hollows. */
  earth(p) {
    const { N, r, height, tone } = p;
    const [soft, lumps, grit, wide] = [cloud(N, 5, 5, r), cloud(N, 15, 4, r, 15, 0.65), cloud(N, 80, 3, r, 80, 0.85), cloud(N, 3, 4, r)];
    p.fill([1.09, 0.95, 0.86], [0.95, 1.02, 1.08], (k) => {
      height[k] = soft[k] * 0.3 + lumps[k] * 0.2 + grit[k] * 0.07;
      tone[k] = 0.27 + (soft[k] - 0.5) * 0.2 + (lumps[k] - 0.5) * 0.2 + (grit[k] - 0.5) * 0.3;
      return clamp(0.5 + (soft[k] - 0.5) * 2 + (lumps[k] - 0.5));
    });
    p.stones(6500, 0.004, 0.013, { colours: MIXED, round: 0.3, sunk: 0.25, where: (k) => smooth(0.6, 0.36, soft[k]) * 0.8 + 0.15 });
    p.stones(1700, 0.012, 0.05, { colours: MIXED, round: 0.35, sunk: 0.42, high: 0.85, where: (k) => smooth(0.72, 0.34, wide[k]) });
    p.shade(3.4);
    return 5;
  },
  /** Snow with the hard ridges that wind cuts into it, soft hollows, and a crust that has broken here and there. */
  snow(p) {
    const { N, r, height, tone } = p;
    const [drift, ridge, fine, wide] = [cloud(N, 3, 4, r, 5), cloud(N, 5, 5, r, 13, 0.6), cloud(N, 80, 3, r, 80, 0.85), cloud(N, 3, 3, r)];
    p.fill([0.93, 0.98, 1.06], [1.03, 1.01, 0.98], (k) => {
      const crust = smooth(0.48, 0.56, ridge[k] * 0.75 + drift[k] * 0.25) * smooth(0.38, 0.6, wide[k]);
      height[k] = drift[k] * 0.42 + ridge[k] * 0.15 + crust * 0.06 + fine[k] * 0.035;
      tone[k] = 0.34 + drift[k] * 0.22 + crust * 0.05 + (fine[k] - 0.5) * 0.32 + (fine[k] > 0.7 ? 0.3 : 0);
      return clamp(drift[k] * 0.9 + crust * 0.25);
    });
    p.shade(2.2, [0.01, 0.04]);
    return 4.2;
  },
  /** Tar with small stones in it, worn smooth, with cracks and darker patches. */
  tar(p) {
    const { N, r, height, tone } = p;
    const [soft, grit, wide] = [cloud(N, 3, 5, r), cloud(N, 90, 3, r, 90, 0.9), cloud(N, 2, 3, r)];
    const { deep } = p.cracks(5, 0.003, soft, 1.8);
    p.fill([1.04, 0.99, 0.94], [0.97, 1.0, 1.05], (k) => {
      const crack = deep[k] * smooth(0.5, 0.58, wide[k]);
      height[k] = soft[k] * 0.12 + grit[k] * 0.08 - crack * 0.12;
      tone[k] = 0.2 + (soft[k] - 0.5) * 0.36 + grit[k] * 0.2 - crack * 0.34;
      return soft[k];
    });
    p.stones(11000, 0.0055, 0.0125, { colours: MIXED, round: 0.45, sunk: 0.5, high: 0.8, where: (k) => 0.95 - deep[k] * smooth(0.5, 0.58, wide[k]) });
    p.shade(3.4, [0.005, 0.014]);
    return 4.6;
  },
  /** Black rock from lava: broken into sharp faces, full of small holes, rusty in the cracks. */
  basalt(p) {
    const { N, r, height, tone } = p;
    const [bend, face, fine, wide] = [cloud(N, 4, 4, r), cloud(N, 5, 6, r, 5, 0.6), cloud(N, 60, 3, r, 60, 0.8), cloud(N, 3, 4, r)];
    const [big, small] = [p.cracks(5, 0.006, bend, 0.9), p.cracks(17, 0.005, face, 0.9)];
    const M = N * N;
    p.fill([1.24, 0.94, 0.8], [0.97, 1.0, 1.04], (k, x, y) => {
      // Every piece leans its own way, which gives it a flat face.
      const [a, b] = [big.plate[k], small.plate[k]];
      const lean = Math.sin(((x / N) * Math.round(6 * a + 2) + (y / N) * Math.round(6 * b + 1)) * 6.283) * 0.05;
      const crack = Math.max(big.deep[k], small.deep[k] * 0.55 * smooth(0.55, 0.4, wide[k]));
      const hole = smooth(0.39, 0.29, fine[k]) * smooth(0.42, 0.6, wide[(k + (M >> 1)) % M]);
      height[k] = face[k] * 0.42 + a * 0.16 + b * 0.09 + lean + fine[k] * 0.07 - crack * 0.18 - hole * 0.12;
      tone[k] = 0.26 + (face[k] - 0.5) * 0.4 + a * 0.12 + b * 0.12 + (fine[k] - 0.5) * 0.34 - crack * 0.3 - hole * 0.26;
      return clamp(1 - crack * 0.9 - smooth(0.52, 0.68, wide[k]) * 0.6);
    });
    p.shade(2.6);
    return 6.5;
  },
};

/** One ground: `form` holds its height, which way it slopes and how light it is, and `hue` its colour, at half the size. */
export interface Grain { form: Uint8Array; hue: Uint8Array }
/** How much brighter than the middle a colour can be. The shader takes it back out. */
export const HUE_RANGE = 2;

export function drawGrain(kind: GroundKind, N: number): Grain {
  const p = new Patch(N, rng(101 + GROUNDS.indexOf(kind)));
  const steep = PAINT[kind](p);
  const { height, tone, hue } = p;
  // The slopes are measured over the same distance whatever the size of the picture.
  const f = (steep * N) / 512;
  let [mean, level] = [0, 0];
  const tint = [0, 0, 0];
  for (let k = 0; k < tone.length; k++) {
    mean += tone[k] / tone.length;
    level += height[k] / tone.length;
    for (let c = 0; c < 3; c++) tint[c] += hue[k * 3 + c] / tone.length;
  }
  // Deep cracks are cut off at the darkest value, which would leave the rest a little too light.
  let cut = 0;
  for (const t of tone) cut += (clamp(t - mean + 0.5) - 0.5) / tone.length;
  mean += cut;
  const form = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    const [up, down] = [((y + N - 1) % N) * N, ((y + 1) % N) * N];
    for (let x = 0; x < N; x++) {
      const k = y * N + x;
      const dx = (height[y * N + ((x + N - 1) % N)] - height[y * N + ((x + 1) % N)]) * f;
      const dy = (height[up + x] - height[down + x]) * f;
      const l = Math.sqrt(dx * dx + dy * dy + 1);
      form[k * 4] = clamp(height[k] - level + 0.42) * 255;
      form[k * 4 + 1] = ((dx / l) * 0.5 + 0.5) * 255;
      form[k * 4 + 2] = ((dy / l) * 0.5 + 0.5) * 255;
      // The averages are the same for all of them, so that a texture never makes the land lighter or darker as a whole.
      form[k * 4 + 3] = clamp(tone[k] - mean + 0.5) * 255;
    }
  }
  // Colours change more slowly than light does, so a quarter of the pixels is enough. Their average is 1 as well.
  const H = N / 2;
  const small = new Uint8Array(H * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < H; x++) {
      const [o, k] = [(y * H + x) * 4, y * 2 * N + x * 2];
      for (let c = 0; c < 3; c++) small[o + c] = clamp((hue[k * 3 + c] + hue[k * 3 + 3 + c] + hue[(k + N) * 3 + c] + hue[(k + N) * 3 + 3 + c]) / 4 / tint[c] / HUE_RANGE) * 255;
      small[o + 3] = 255;
    }
  }
  return { form, hue: small };
}
