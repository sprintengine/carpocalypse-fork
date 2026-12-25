import { beforeEach, expect, test, vi } from 'vitest';
import { autoFor, choose, keepPixels, keptPixels, levelFor, LOOKS, ratioFor, suggest, suits } from '../src/render/level';

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k),
  });
});

test('a device starts on medium, and the choice of the player comes first', () => {
  expect(levelFor()).toBe('medium');
  suggest('high');
  expect([autoFor(), levelFor()]).toEqual(['high', 'high']);
  choose('ultra');
  expect([autoFor(), levelFor()]).toEqual(['high', 'ultra']);
});

test('a laptop starts softer than a phone, and high and ultra stay as sharp as they can be', () => {
  const { pixels, ratio } = LOOKS.medium;
  expect(ratioFor(pixels, 390, 844, ratio)).toBe(1.6);
  const laptop = ratioFor(pixels, 1710, 896, ratio);
  expect(laptop).toBeGreaterThan(1.1);
  expect(laptop).toBeLessThan(1.3);
  expect(ratioFor(pixels, 5120, 2880, ratio)).toBe(0.75);
  for (const level of ['high', 'ultra'] as const) expect(ratioFor(LOOKS[level].pixels, 1710, 896, 2)).toBe(2);
});

test('only a fast graphics card moves up from medium', () => {
  // A full HD screen has about two million pixels.
  expect(suits(0.4, 2.07)).toBe('ultra');
  expect(suits(1.5, 2.07)).toBe('high');
  expect(suits(6, 2.07)).toBe('medium');
  expect(suits(1.5, 8.3)).toBe('medium');
  for (const broken of [0, -1, NaN]) expect(suits(broken, 2.07)).toBe('medium');
});

test('the sharpness that worked is kept for each setting', () => {
  expect(keptPixels('medium')).toBeNull();
  keepPixels('medium', 1234567.8);
  expect([keptPixels('medium'), keptPixels('low')]).toEqual([1234568, null]);
  localStorage.setItem('graphics-pixels-medium', 'oops');
  expect(keptPixels('medium')).toBeNull();
});
