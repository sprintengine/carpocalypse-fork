/** The sounds of a steam train, worked out by hand. Each of these gives the samples of one of them. */

const { sin, exp, min, random, PI } = Math;

/** Noise that has lost its high notes. `soft` runs from 0 to 1. */
function hiss(n: number, soft: number): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0, y = 0; i < n; i++) out[i] = y += (random() * 2 - 1 - y) * (1 - soft);
  return out;
}

/** Steam that shoots up through the chimney: a dull thump of air that goes over into a hiss. */
export function chuff(rate: number): Float32Array {
  const n = Math.floor(rate * 0.26);
  const [low, high] = [hiss(n, 0.93), hiss(n, 0.55)];
  return low.map((v, i) => {
    const t = i / rate;
    return min(1, t / 0.012) * (v * 3.4 * exp(-t * 15) + high[i] * 0.34 * exp(-t * 20)) * min(1, (0.26 - t) / 0.03);
  });
}

/** Three pipes that are a little out of tune with each other. They rise as the steam comes, and sink at the end. */
export function whistle(rate: number, long: number): Float32Array {
  const n = Math.floor(rate * long);
  const air = hiss(n, 0.4);
  const turn = [0, 0, 0];
  return air.map((v, i) => {
    const t = i / rate;
    const on = min(1, t / 0.09) * min(1, (long - t) / 0.22);
    const bend = 1 - 0.07 * exp(-t * 14) - 0.09 * Math.max(0, 1 - (long - t) / 0.3) + 0.004 * sin(t * 33);
    let y = 0;
    [392, 494, 587].forEach((f, k) => {
      turn[k] += (2 * PI * f * bend) / rate;
      y += sin(turn[k]) + 0.28 * sin(turn[k] * 2) + 0.08 * sin(turn[k] * 3);
    });
    return on * (y * 0.17 + v * 0.10);
  });
}

/** A small bell of brass. Its notes do not fit together, and the high ones fade first. */
export function bell(rate: number): Float32Array {
  const long = 0.9;
  return new Float32Array(Math.floor(rate * long)).map((_, i) => {
    const t = i / rate;
    const y = [[1, 0.5, 4], [2.0, 0.3, 6], [2.76, 0.26, 8], [5.4, 0.13, 14]].reduce((sum, [f, a, d]) => sum + a * exp(-t * d) * sin(2 * PI * 830 * f * t), 0);
    return y * min(1, t / 0.002) * min(1, (long - t) / 0.05) * 0.7;
  });
}
