import { beforeEach, expect, test, vi } from 'vitest';
import { leanOf, sharpFrom, Tilt, wheelOf } from '../src/tilt';

/** The angles that a browser tells for a phone on its side. `back` is how far the screen leans back, `right` how far its right side is down, and `turned` 90 or -90. */
function held(back: number, right: number, turned: number): [number, number] {
  const [k, r, t] = [back, right, turned].map((d) => (d * Math.PI) / 180);
  // The way up in the directions of the screen, turned to those of the phone.
  const across = -Math.sin(r);
  const along = Math.cos(r) * Math.cos(k);
  const x = across * Math.cos(t) + along * Math.sin(t);
  const y = -across * Math.sin(t) + along * Math.cos(t);
  const z = Math.cos(r) * Math.sin(k);
  // Browsers keep gamma between -90 and 90.
  const deg = 180 / Math.PI;
  return z >= 0 ? [Math.asin(y) * deg, Math.atan2(-x, z) * deg] : [(Math.PI - Math.asin(y)) * deg, Math.atan2(x, -z) * deg];
}

test('a phone that lies on its left side and stands upright', () => {
  expect(leanOf(0, -90, 90)).toBeCloseTo(0);
  // Its top points to the left. When that end goes up, the right side of the screen goes down.
  expect(leanOf(20, -90, 90)).toBeCloseTo(20);
  expect(leanOf(20, 90, -90)).toBeCloseTo(-20);
});

test.each([90, -90, 270])('tilting says the same however far the screen leans back, turned by %i', (turned) => {
  for (const back of [-30, 0, 5, 40, 85]) for (const right of [-35, -10, 0, 10, 35]) {
    const [beta, gamma] = held(back, right, turned);
    expect(leanOf(beta, gamma, turned)).toBeCloseTo(right, 4);
  }
});

test('the wheel rests in the middle and goes all the way', () => {
  expect(wheelOf(1, 50)).toBeCloseTo(0);
  expect(wheelOf(40, 0)).toBe(1);
  expect(wheelOf(-60, 0)).toBe(-1);
  expect(wheelOf(-10, 50)).toBe(-wheelOf(10, 50));
  expect(wheelOf(10, 100)).toBeGreaterThan(wheelOf(10, 50));
  expect(wheelOf(10, 50)).toBeGreaterThan(wheelOf(10, 0));
});

test('the slider starts in the middle', () => {
  expect([null, '', 'x', '-1', '101'].map(sharpFrom)).toEqual([50, 50, 50, 50, 50]);
  expect(sharpFrom('0')).toBe(0);
});

let kept: Map<string, string>;
let tell: (beta: number | null, gamma: number | null) => void;
beforeEach(() => {
  kept = new Map();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  vi.stubGlobal('window', { orientation: 90 });
  vi.stubGlobal('addEventListener', (_: string, f: (e: object) => void) => (tell = (beta, gamma) => f({ beta, gamma })));
  vi.stubGlobal('removeEventListener', () => {});
  vi.stubGlobal('DeviceOrientationEvent', undefined);
});

test('a phone steers by tilting unless somebody would rather swipe, and only once it says how it is held', () => {
  const tilt = new Tilt(true);
  expect([tilt.on, tilt.live]).toEqual([true, false]);
  tell(null, null);
  expect(tilt.live).toBe(false);
  tell(20, -90);
  expect(tilt.live).toBe(true);
  expect(tilt.wheel).toBeGreaterThan(0.5);
  tilt.on = false;
  expect([tilt.live, tilt.wheel]).toEqual([false, 0]);
  expect(new Tilt(true).on).toBe(false);
  expect(new Tilt(false).on).toBe(false);
});

test('a phone on a table is nobody who plays', () => {
  const tilt = new Tilt(true);
  tell(0, -90);
  tell(1, -90);
  expect(tilt.stir()).toBe(false);
  tell(5, -90);
  expect(tilt.stir()).toBe(true);
  expect(tilt.stir()).toBe(false);
});

test('whoever says yes tilts, and a phone without a sensor is known then', async () => {
  vi.stubGlobal('DeviceOrientationEvent', { requestPermission: () => Promise.resolve('granted') });
  const tilt = new Tilt(true);
  expect(tilt.silent).toBe(false);
  tilt.ask();
  await new Promise((go) => setTimeout(go));
  expect([tilt.refused, tilt.silent]).toEqual([false, true]);
  tell(20, -90);
  expect([tilt.live, tilt.silent]).toEqual([true, false]);
});

test('a browser asks the player once, and again after a press that did not count', async () => {
  const requestPermission = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue('denied');
  vi.stubGlobal('DeviceOrientationEvent', { requestPermission });
  const tilt = new Tilt(true);
  for (let i = 0; i < 3; i++) {
    tilt.ask();
    await Promise.resolve().then(() => {}).then(() => {});
  }
  expect(requestPermission).toHaveBeenCalledTimes(2);
  expect([tilt.refused, tilt.live]).toEqual([true, false]);
});
