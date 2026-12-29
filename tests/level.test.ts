import { beforeEach, expect, test, vi } from 'vitest';
import { autoFor, Budget, change, changes, changesFrom, CHOICES, choose, custom, heavy, isCustom, isLive, Judge, keepPixels, keptPixels, KNOBS, levelFor, LEVELS, lookFor, LOOKS, mostFor, mostIn, needsFilm, preset, ratioFor, reloads, seenHere, SHARP, softer, suggest, startFrom, suits, tooMuch, VIEWS } from '../src/render/level';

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

test('a machine moves up as far as it has time to spare', () => {
  const full = [1, 1920, 1080] as const;
  expect(suits({ medium: 0.5 }, 'medium', ...full)).toBe('ultra');
  expect(suits({ medium: 1.8 }, 'medium', ...full)).toBe('high');
  // This one may slow itself down because it has little to do, so it gets to try.
  expect(suits({ medium: 3 }, 'medium', ...full)).toBe('high');
  expect(suits({ medium: 6 }, 'medium', ...full)).toBe('medium');
  // A sharp screen gets fewer pixels than it has, and a large ordinary one gets them all.
  expect(suits({ medium: 1.5 }, 'medium', 2, 1920, 1080)).toBe('high');
  expect(suits({ medium: 1.5 }, 'medium', 1, 3840, 2160)).toBe('medium');
  expect(suits({}, 'medium', ...full)).toBe('medium');
});

test('what a machine showed counts for more than a guess, and it does not go up and down', () => {
  const full = [1, 1920, 1080] as const;
  expect(suits({ medium: 3, high: 1.6 }, 'high', ...full)).toBe('ultra');
  expect(suits({ medium: 3, high: 3, ultra: 7 }, 'ultra', ...full)).toBe('high');
  expect(suits({ medium: 3, high: 3, ultra: 7 }, 'high', ...full)).toBe('high');
  // 11 milliseconds are fine for a machine that is there already, but not enough to come back.
  expect(suits({ high: 3, ultra: 5.3 }, 'ultra', ...full)).toBe('ultra');
  expect(suits({ high: 3, ultra: 5.3 }, 'high', ...full)).toBe('high');
  // Only a machine that had trouble goes down to low.
  expect(suits({ medium: 30 }, 'medium', ...full)).toBe('medium');
  expect([suits({ low: 9 }, 'low', ...full), suits({ low: 3 }, 'low', ...full), suits({ low: 0.1 }, 'low', ...full)]).toEqual(['low', 'medium', 'medium']);
});

test('a setting that was too much gets another chance after two weeks', () => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('screen', { width: 1920, height: 1080 });
  tooMuch('high');
  expect([autoFor(), Object.keys(seenHere())]).toEqual(['medium', ['high']]);
  tooMuch('medium');
  expect([autoFor(), Object.keys(seenHere())]).toEqual(['low', ['medium', 'high']]);
  expect(seenHere(Date.now() + 15 * 864e5)).toEqual({});
  for (const broken of ['', '{', 'null', '7', '{"at":1}', '{"high":7}', '{"high":{"ms":"2","at":1}}']) {
    localStorage.setItem('graphics-times', broken);
    expect(seenHere(2)).toEqual({});
  }
});

/** A graphics card that needs this many milliseconds for every picture. */
function card(ms: number): WebGL2RenderingContext {
  let asked = 0;
  return {
    getExtension: () => ({ TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }), canvas: { addEventListener: () => {} }, createQuery: () => ({}), deleteQuery: () => {}, beginQuery: () => asked++, endQuery: () => {}, getParameter: () => false,
    getQueryParameter: (_: unknown, what: number) => (what === 3 ? true : ms * 1e6), QUERY_RESULT_AVAILABLE: 3, QUERY_RESULT: 4,
  } as unknown as WebGL2RenderingContext;
}
test('the judge learns on every visit, but never on a phone or against a choice', () => {
  for (const [name, value] of Object.entries({ devicePixelRatio: 1, screen: { width: 1920, height: 1080 }, innerWidth: 1920, innerHeight: 1080, outerWidth: 1920, outerHeight: 1080 })) vi.stubGlobal(name, value);
  const visit = (ms: number, phone = false): string => {
    const judge = new Judge(card(ms * 2.0736), levelFor(), phone);
    for (let i = 0; i < 2000; i++) {
      judge.start();
      judge.stop(1);
    }
    return autoFor();
  };
  expect(visit(0.5, true)).toBe('medium');
  expect([visit(3), visit(1.6), visit(9), visit(3)]).toEqual(['high', 'ultra', 'high', 'high']);
  // A small window says nothing bad about a full screen.
  vi.stubGlobal('innerWidth', 960);
  vi.stubGlobal('outerWidth', 960);
  expect(visit(9)).toBe('high');
  choose('medium');
  expect(visit(0.1)).toBe('high');
});

test('whoever plays every week still gets another chance', () => {
  for (const [name, value] of Object.entries({ devicePixelRatio: 1, screen: { width: 1920, height: 1080 }, innerWidth: 1920, innerHeight: 1080, outerWidth: 1920, outerHeight: 1080 })) vi.stubGlobal(name, value);
  vi.useFakeTimers();
  tooMuch('medium');
  expect(autoFor()).toBe('low');
  const picks = [1, 2, 3].map(() => {
    vi.advanceTimersByTime(7 * 864e5);
    const judge = new Judge(card(1), levelFor(), false);
    for (let i = 0; i < 2000; i++) {
      judge.start();
      judge.stop(1);
    }
    return autoFor();
  });
  vi.useRealTimers();
  expect(picks).toEqual(['low', 'medium', 'ultra']);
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
  startFrom('ultra');
  expect(lookFor('ultra')).toEqual(LOOKS.ultra);
});

test('custom starts as what is on the screen, and comes back after a preset', () => {
  suggest('high');
  custom(levelFor());
  expect([isCustom(), levelFor(), lookFor(levelFor())]).toEqual([true, 'high', LOOKS.high]);
  change('high', 'grain', 1);
  change('high', 'grain', 0);
  expect(isCustom()).toBe(true);
  change('high', 'view', 0);
  preset('ultra');
  expect([isCustom(), lookFor(levelFor())]).toEqual([false, LOOKS.ultra]);
  preset(null);
  expect([isCustom(), levelFor()]).toEqual([false, 'high']);
  suggest('low');
  custom(levelFor());
  expect(lookFor(levelFor())).toEqual({ ...LOOKS.high, view: 0 });
  startFrom('low');
  expect([isCustom(), lookFor(levelFor())]).toEqual([true, LOOKS.low]);
  // Whoever had changes from an older version, and takes them back, keeps the setting that they are on.
  localStorage.removeItem('graphics');
  change('low', 'grain', 1);
  change('low', 'grain', 0);
  suggest('ultra');
  expect(levelFor()).toBe('low');
  for (const broken of ['{', '7', 'null', '{"level":"best","own":3}']) {
    localStorage.setItem('graphics-custom', broken);
    custom(levelFor());
    expect(lookFor(levelFor())).toEqual(LOOKS.low);
  }
});

test('broken changes are left out', () => {
  for (const kept of [null, '', '{oops', 'null', '7', '[]', '{"smooth":3}', '{"smooth":"4"}', '{"other":1}']) expect(changesFrom(kept)).toEqual({});
  expect(changesFrom('{"smooth":2,"glow":9}')).toEqual({ smooth: 2 });
  // Strengths have steps in between, and colours go both ways.
  expect(changesFrom('{"glow":0.5,"bright":-2,"contrast":-3}')).toEqual({ glow: 0.5, bright: -2 });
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
  // The camera sees wider at once on every setting. What only says how strong an effect is needs nothing by itself.
  expect(reloads(medium, { ...medium, wide: 16, dark: 1.5, rays: 2 }, false)).toBe(false);
  expect(reloads(high, { ...high, filter: 3, vignette: 2, bright: -1, mood: 4 }, true)).toBe(false);
});

test('every preset has plain colours', () => {
  for (const level of LEVELS) {
    expect(LOOKS[level]).toMatchObject({ wide: 0, dark: 1, around: 1, rays: 1, curve: 0, bright: 0, contrast: 0, colours: 0, mood: 0, fringe: 0 });
  }
  // Darker colours need the camera effects as much as brighter ones.
  expect([needsFilm(LOOKS.medium), needsFilm({ ...LOOKS.medium, bright: -1 })]).toEqual([false, true]);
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
    expect([autoFor(), localStorage.getItem('graphics-suits')]).toEqual([slow, null]);
  }
  // Ultra has become harder, so whoever got it from the game begins below it. What the player chose stays.
  localStorage.setItem('graphics-pick', 'ultra');
  localStorage.setItem('graphics-seen', JSON.stringify({ medium: { ms: 1, at: Date.now() }, ultra: { ms: 2, at: Date.now() } }));
  expect([autoFor(), seenHere()]).toEqual(['high', { medium: 1, ultra: 4 }]);
  choose('ultra');
  expect(levelFor()).toBe('ultra');
  choose(null);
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

test('better settings never show less of the distance', () => {
  for (const k of Object.keys(VIEWS[0]) as (keyof (typeof VIEWS)[0])[]) VIEWS.slice(1).forEach((v, i) => expect(v[k], k).toBeGreaterThanOrEqual(VIEWS[i][k]));
  expect(LEVELS.map((l) => LOOKS[l].view)).toEqual([0, 1, 2, 3, 3]);
});

test('only ultra and extreme have what needs a fast graphics card', () => {
  for (const level of ['low', 'medium', 'high'] as const) expect(LOOKS[level]).toMatchObject({ relief: 0, fine: 0, distant: 0, soft: 0, bounce: 0, fps: 60 });
  expect(LOOKS.ultra).toMatchObject({ relief: 0.5, fine: 1, distant: 1, soft: 1, bounce: 1, beams: 2, land: 2, shadows: 4, fps: 60 });
  expect(LOOKS.extreme).toMatchObject({ relief: 1, fine: 2, land: 3, shadows: 5, corners: 3 });
  // How finely the light is worked out changes nothing where none of it is drawn.
  expect([needsFilm({ ...LOOKS.medium, fine: 2 }), isLive('fine', true), isLive('relief', true)]).toEqual([false, true, false]);
});

test('a picture that takes far too long gets softer at once', () => {
  expect([softer(1 / 40), softer(1 / 5), heavy(1 / 40)]).toEqual([0.85, 0.6, 1]);
  // Five pictures per second come down to the softest one, and so do three, long before anybody has looked for the settings.
  for (const real of [1 / 5, 1 / 3]) {
    let [ratio, slow, time] = [2, 0, 0];
    while (ratio > 0.75) {
      time += real;
      slow += 3 * heavy(real);
      if (slow > 80) [ratio, slow] = [ratio * softer(real), 0];
    }
    expect(time).toBeLessThan(5);
  }
});
