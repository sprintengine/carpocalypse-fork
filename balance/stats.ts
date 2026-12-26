/** How many standard deviations the margins of error reach. This one holds the true share 95 times out of 100. */
const Z = 1.96;

/**
 * Between which shares the true one probably lies, after `hits` out of `n`. This is the interval of Wilson. The usual plus or
 * minus says that a vehicle which never won in 8 races can never win, and this one does not.
 */
export function margin(hits: number, n: number): [low: number, high: number] {
  if (!n) return [0, 1];
  const p = hits / n;
  const mid = (p + Z ** 2 / (2 * n)) / (1 + Z ** 2 / n);
  const half = (Z / (1 + Z ** 2 / n)) * Math.sqrt((p * (1 - p)) / n + Z ** 2 / (4 * n ** 2));
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** The value that this part of all of them is below, from 0 to 1. It lies between two of them where it has to. */
export function quantile(values: readonly number[], part: number): number {
  const all = [...values].sort((a, b) => a - b);
  const at = (all.length - 1) * part;
  const low = Math.floor(at);
  return all.length ? all[low] + ((all[low + 1] ?? all[low]) - all[low]) * (at - low) : NaN;
}

export const mean = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0) / values.length;
export const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/** The same things in an order by chance. */
export function shuffled<T>(list: readonly T[], rand: () => number): T[] {
  const all = [...list];
  for (let i = all.length - 1; i > 0; i--) {
    const k = Math.floor(rand() * (i + 1));
    [all[i], all[k]] = [all[k], all[i]];
  }
  return all;
}

/** One of those with the most points. The game puts the lowest number first when some are level, which would favour its vehicle. */
export function best<T>(list: readonly T[], points: (v: T) => number, rand: () => number): T {
  const most = Math.max(...list.map(points));
  const level = list.filter((v) => points(v) === most);
  return level[Math.floor(rand() * level.length)];
}

const round = (share: number): string => (share * 100).toFixed();
export const percent = (share: number): string => `${round(share)}%`;
export const seconds = (s: number): string => `${s.toFixed()} s`;

/** A share with its margin of error, such as `25% (7 to 59)`. */
export function share(hits: number, n: number): string {
  return n ? `${percent(hits / n)} (${margin(hits, n).map(round).join(' to ')})` : 'none to count';
}

/** The middle, where 8 out of 10 lie, and the two ends. */
export function spread(values: readonly number[], say: (v: number) => string = (v) => v.toFixed(1)): string {
  const [low, tenth, middle, ninetieth, high] = [0, 0.1, 0.5, 0.9, 1].map((q) => say(quantile(values, q)));
  return values.length ? `median ${middle}, most ${tenth} to ${ninetieth}, all ${low} to ${high}` : 'none to count';
}
