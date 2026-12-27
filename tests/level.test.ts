import { beforeEach, expect, test, vi } from 'vitest';
import { autoFor, Budget, change, changes, changesFrom, CHOICES, choose, isLive, keepPixels, keptPixels, KNOBS, levelFor, LEVELS, lookFor, LOOKS, mostFor, mostIn, needsFilm, ratioFor, reloads, SHARP, suggest, suits, unchange } from '../src/render/level';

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
  const { pixels, ratio } = SHARP.medium;
  expect(ratioFor(pixels, 390, 844, ratio)).toBe(1.6);
  const laptop = ratioFor(pixels, 1710, 896, ratio);
  expect(laptop).toBeGreaterThan(1.1);
  expect(laptop).toBeLessThan(1.3);
  expect(ratioFor(pixels, 5120, 2880, ratio)).toBe(0.75);
  for (const level of ['high', 'ultra'] as const) expect(ratioFor(SHARP[level].pixels, 1710, 896, 2)).toBe(2);
});

test('only a fast graphics card moves up from medium', () => {
  expect(suits(0.4, 1, 1920, 1080)).toBe('ultra');
  expect(suits(1.5, 1, 1920, 1080)).toBe('high');
  expect(suits(6, 1, 1920, 1080)).toBe('medium');
  // A sharp screen gets fewer pixels than it has, and a large ordinary one gets them all.
  expect(suits(0.78, 2, 1920, 1080)).toBe('high');
  expect(suits(0.78, 1, 3840, 2160)).toBe('medium');
  for (const broken of [0, -1, NaN]) expect(suits(broken, 1, 1920, 1080)).toBe('medium');
});

test('the sharpness that worked is kept for each setting', () => {
  expect(keptPixels('medium')).toBeNull();
  keepPixels('medium', 1234567.8);
  expect([keptPixels('medium'), keptPixels('low')]).toEqual([1234568, null]);
  localStorage.setItem('graphics-pixels-medium', 'oops');
  expect(keptPixels('medium')).toBeNull();
});

test('every setting has a choice that exists for every option', () => {
  for (const level of LEVELS) for (const k of KNOBS) expect(CHOICES[k] as readonly number[], `${level} ${k}`).toContain(LOOKS[level][k]);
});

test('phones do not load what only computers can draw', () => {
  expect(LEVELS.map((l) => needsFilm(LOOKS[l]))).toEqual([false, false, true, true, true]);
  for (const level of ['low', 'medium'] as const) expect(LOOKS[level]).toMatchObject({ distant: 0, soft: 0, river: 0, paint: 0, land: 0 });
});

test('a change stays on top of the setting, until it is changed back', () => {
  choose('ultra');
  change('ultra', 'streaks', 0);
  change('ultra', 'smooth', 8);
  expect(lookFor('ultra')).toEqual({ ...LOOKS.ultra, streaks: 0, smooth: 8 });
  change('ultra', 'streaks', 1);
  expect(changes()).toEqual({ smooth: 8 });
  unchange();
  expect(lookFor('ultra')).toEqual(LOOKS.ultra);
});

test('broken changes are left out', () => {
  for (const kept of [null, '', '{oops', 'null', '7', '[]', '{"smooth":3}', '{"smooth":"4"}', '{"other":1}']) expect(changesFrom(kept)).toEqual({});
  expect(changesFrom('{"smooth":2,"glow":9}')).toEqual({ smooth: 2 });
});

test('only what the land is built from makes the game load again', () => {
  const { high, medium } = LOOKS;
  expect(reloads(high, high, true)).toBe(false);
  expect(reloads(high, { ...high, streaks: 1, smooth: 8, scale: 150 }, true)).toBe(false);
  expect(reloads(high, { ...high, textures: 4 }, true)).toBe(true);
  // Medium has nothing loaded that could draw a glow.
  expect(reloads(medium, { ...medium, glow: 1 }, false)).toBe(true);
  expect(reloads(medium, { ...medium, scale: 75, adapt: 0 }, false)).toBe(false);
  // The browser smooths edges there, and it only knows on and off.
  expect([8, 0].map((smooth) => reloads(medium, { ...medium, smooth }, false))).toEqual([false, true]);
  expect([isLive('smooth', true), isLive('smooth', false)]).toEqual([true, false]);
});

test('a chosen resolution counts in pixels of the screen', () => {
  expect(mostFor('high', LOOKS.high, 3)).toBe(2);
  expect(mostFor('high', { ...LOOKS.high, scale: 150 }, 1)).toBe(1.5);
  expect(mostFor('medium', { ...LOOKS.medium, scale: 50 }, 3)).toBe(1.5);
});

test('a sharp laptop does not draw more pixels than anybody sees', () => {
  const pixels = (level: 'medium' | 'high' | 'extreme', wide: number, high: number, dpr: number, look = LOOKS[level]): number => (wide * high * mostIn(level, look, dpr, wide, high) ** 2) / 1e6;
  expect(pixels('medium', 1728, 1117, 2)).toBeCloseTo(3);
  expect(pixels('high', 1728, 1117, 2)).toBeCloseTo(4.5);
  // An ordinary screen and a phone keep all of theirs, and so does whoever asks for them.
  expect(mostIn('high', LOOKS.high, 1, 3840, 2160)).toBe(1);
  expect(mostIn('medium', LOOKS.medium, 3, 844, 390)).toBe(1.6);
  expect(mostIn('high', { ...LOOKS.high, scale: 100 }, 2, 1728, 1117)).toBe(2);
  expect(mostIn('extreme', LOOKS.extreme, 2, 1728, 1117)).toBe(2);
});

test('what an older version picked only counts when it was too slow', () => {
  localStorage.setItem('graphics-auto', 'ultra');
  expect(autoFor()).toBe('medium');
  for (const slow of ['low', 'medium'] as const) {
    localStorage.setItem('graphics-auto', slow);
    expect([autoFor(), localStorage.getItem('graphics-pick')]).toEqual([slow, null]);
  }
  suggest('high');
  expect(autoFor()).toBe('high');
});

test('a slow moment in a small window does not make a big one soft for good', () => {
  const b = new Budget(2.2e6);
  b.drop(1.2e6, 0.9e6);
  b.drop(0.9e6, 0.6e6);
  expect(b.pixels).toBe(0.6e6);
  b.climb(0.9e6);
  expect(b.pixels).toBe(0.9e6);
  b.climb(1.2e6);
  expect(b.pixels).toBe(2.2e6);
});

test('what was too much in a big window is not forgotten in a small one', () => {
  const b = new Budget(Infinity);
  b.drop(5.2e6, 3.7e6);
  b.climb(2e6);
  expect(b.pixels).toBe(3.7e6);
  b.drop(1.2e6, 0.9e6);
  b.climb(1.2e6);
  expect(b.pixels).toBe(3.7e6);
  b.climb(5.2e6);
  expect(b.pixels).toBe(Infinity);
});

test('only extreme has what needs the fastest graphics cards', () => {
  for (const level of ['low', 'medium', 'high', 'ultra'] as const) {
    expect(LOOKS[level]).toMatchObject({ relief: 0, fine: 0, distant: 0, soft: 0, fps: 60 });
    expect([LOOKS[level].land > 2, LOOKS[level].shadows > 4]).toEqual([false, false]);
  }
  expect(LOOKS.extreme).toMatchObject({ relief: 1, fine: 2, land: 3, shadows: 5 });
  // How finely the light is worked out changes nothing where none of it is drawn.
  expect([needsFilm({ ...LOOKS.medium, fine: 2 }), isLive('fine', true), isLive('relief', true)]).toEqual([false, true, false]);
});
