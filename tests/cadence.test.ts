import { expect, test } from 'vitest';
import { Cadence, isDesktopCard, onBattery } from '../src/cadence';

/** How many pictures there are in a second, and the shortest and the longest time between two of them in steps of the screen. */
function run(screen: number, most: number, step = (i: number): number => (i * 1000) / screen): [pictures: number, least: number, longest: number] {
  const c = new Cadence();
  const at: number[] = [];
  for (let i = 1; i <= screen * 3; i++) if (c.due(step(i), most) && i > screen) at.push(i);
  const gaps = at.slice(1).map((n, i) => n - at[i]);
  return [Math.round(at.length / 2), Math.min(...gaps), Math.max(...gaps)];
}

test('a fast screen gets no more pictures than it needs, and all of them stay equally long', () => {
  expect(run(60, 60)).toEqual([60, 1, 1]);
  expect(run(75, 60)).toEqual([75, 1, 1]);
  expect(run(90, 60)).toEqual([90, 1, 1]);
  expect(run(100, 60)).toEqual([50, 2, 2]);
  expect(run(120, 60)).toEqual([60, 2, 2]);
  expect(run(144, 60)).toEqual([72, 2, 2]);
  expect(run(240, 60)).toEqual([60, 4, 4]);
  expect(run(60, 30)).toEqual([30, 2, 2]);
  expect(run(120, 30)).toEqual([30, 4, 4]);
});

test('without a limit every step of the screen gets one', () => {
  expect(run(144, 0)).toEqual([144, 1, 1]);
});

test('a browser that rounds its clock changes nothing', () => {
  expect(run(60, 60, (i) => Math.round((i * 1000) / 60))).toEqual([60, 1, 1]);
  expect(run(120, 60, (i) => Math.round((i * 1000) / 120))).toEqual([60, 2, 2]);
});

test('a machine that cannot keep up is not held back further', () => {
  expect(run(40, 60)).toEqual([40, 1, 1]);
});

test('a picture that misses one step of a fast screen does not miss another one', () => {
  const c = new Cadence();
  const step = 1000 / 120;
  let [now, pictures] = [0, 0];
  for (; now < 500; now += step) c.due(now, 60);
  // Each picture now takes longer than one step, so the screen calls again after two.
  const from = now;
  while (now < from + 1000) now += c.due(now, 60) ? (pictures++, step * 2) : step;
  expect(pictures).toBeGreaterThanOrEqual(59);
});

/** Pictures per second on Auto, for each second, when every one takes `needs(second)` milliseconds to draw. */
function auto(screen: number, needs: (second: number) => number, seconds: number, strong = true): number[] {
  const c = new Cadence(strong);
  const step = 1000 / screen;
  const all = Array<number>(seconds).fill(0);
  let last = 0;
  for (let i = 1; i * step < seconds * 1000; ) {
    const now = i * step;
    if (!c.due(now, -1)) {
      i++;
      continue;
    }
    c.took(now, now - last);
    last = now;
    const second = Math.floor(now / 1000);
    all[second]++;
    // Every third picture is easier, as it is in a game, so a machine that is too slow gets an uneven mix.
    i += Math.max(1, Math.ceil((needs(second) * (i % 3 ? 1 : 0.6)) / step));
  }
  return all;
}

test('Auto shows every step of a fast screen on a desktop graphics card, and keeps a laptop cool', () => {
  for (const n of auto(144, () => 5, 5).slice(1)) expect(n).toBeGreaterThanOrEqual(143);
  for (const n of auto(144, () => 5, 5, false).slice(1)) expect(n).toBeLessThanOrEqual(73);
});

test('Auto keeps the pictures even on a card that is too slow for every step', () => {
  for (const n of auto(144, () => 9, 10).slice(2)) expect(Math.abs(n - 72)).toBeLessThanOrEqual(1);
  for (const n of auto(240, () => 7, 10).slice(2)) expect(Math.abs(n - 120)).toBeLessThanOrEqual(1);
});

test('a slow moment, such as loading, does not hold Auto back for good', () => {
  const all = auto(144, (s) => (s < 6 ? 9 : 5), 60);
  expect(all[5]).toBeLessThan(75);
  for (const n of all.slice(30)) expect(n).toBeGreaterThanOrEqual(143);
});

test('it knows the graphics card of a desktop computer by its name', () => {
  for (const name of [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x00002206) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce GTX 980, or similar',
    'ANGLE (AMD, AMD Radeon RX 6800 XT (0x000073BF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)',
  ]) expect(isDesktopCard(name), name).toBe(true);
  for (const name of [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 Laptop GPU (0x0000249C) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce GTX 1060 with Max-Q Design', 'NVIDIA GeForce GTX 980M', 'NVIDIA GeForce MX450',
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Unspecified Version)', 'Apple GPU', 'AMD Radeon(TM) Graphics', 'AMD Radeon(TM) RX Vega 10 Graphics', 'AMD Radeon RX 6800M', 'Intel(R) Arc(TM) Graphics', 'Intel(R) Iris(R) Xe Graphics', '',
  ]) expect(isDesktopCard(name), name).toBe(false);
});

test('a battery in use gives a laptop away', () => {
  expect(onBattery({ charging: true, level: 1 })).toBe(false);
  expect(onBattery({ charging: false, level: 1 })).toBe(true);
  expect(onBattery({ charging: true, level: 0.8 })).toBe(true);
});
