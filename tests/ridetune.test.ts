import { expect, test } from 'vitest';
import { ends, moved, PARTS, RIDE_NAMES, rideOf, said, shown, told, tunedFrom } from '../src/ridetune';
import { RIDES } from '../src/sim/ride';

const none = { pick: 'sharp', own: Object.fromEntries(RIDE_NAMES.map((n) => [n, {}])) };

test('every way to ride fits on the sliders, which reach half and about double of the usual one', () => {
  for (const part of PARTS) {
    const [low, high] = ends(part);
    if (['tip', 'nose', 'stay', 'follow', 'button'].includes(part)) continue;
    for (const n of RIDE_NAMES) {
      const at = shown(part, RIDES[n][part]);
      expect(at).toBeGreaterThanOrEqual(low);
      expect(at).toBeLessThanOrEqual(high);
    }
    expect(low).toBeLessThanOrEqual(shown(part, RIDES.dirt[part] / 2));
    expect(high).toBeGreaterThanOrEqual(shown(part, RIDES.dirt[part] * (part === 'weight' ? 1.65 : 2)));
  }
});

test('a slider stays where it was put, and moving it back takes the change away', () => {
  const before = structuredClone(RIDES);
  for (const name of RIDE_NAMES) for (const part of PARTS) {
    const home = shown(part, RIDES[name][part]);
    const [low, high] = ends(part);
    for (let at = low; at <= high; at++) {
      const own = moved(name, {}, part, at);
      expect(shown(part, rideOf(name, own)[part])).toBe(at);
      expect(part in own).toBe(at !== home);
    }
    expect(moved(name, moved(name, {}, part, low), part, home)).toEqual({});
  }
  expect(RIDES).toEqual(before);
  expect(rideOf('dirt', {})).not.toBe(RIDES.dirt);
});

test('the numbers read well', () => {
  expect(said('from', 10)).toBe('36 km/h');
  expect(said('slide', Math.PI / 6)).toBe('30°');
  expect(said('weight', 1.2)).toBe('120%');
  const own = moved('dirt', {}, 'from', 72);
  expect(told('dirt', own)).toMatch(/^dirt \(changed\): \{ grip: .*from: 20,.* \}$/);
  expect(told('loose', {})).toMatch(/^loose: \{/);
});

test('what was kept comes back', () => {
  const tuned = { pick: 'loose', own: { ...none.own, loose: moved('loose', {}, 'grip', 120) } };
  expect(tunedFrom(JSON.stringify(tuned))).toEqual(tuned);
});

test('broken or old things that were kept do no harm', () => {
  for (const bad of [null, '', '{', 'null', '7', '[]', '"x"', '{"pick":"toString","own":5}', '{"own":{"dirt":null,"grip":[1],"x":{}}}', '{"own":{"dirt":{"grip":"1","turn":null,"speed":3}}}'])
    expect(tunedFrom(bad), String(bad)).toEqual(none);
  const wild = tunedFrom('{"pick":"now","own":{"dirt":{"grip":1e300,"from":-5,"turn":1.3}}}');
  expect(wild.pick).toBe('now');
  expect(shown('grip', wild.own.dirt.grip!)).toBe(ends('grip')[1]);
  expect(shown('from', wild.own.dirt.from!)).toBe(ends('from')[0]);
  expect(wild.own.dirt.turn).toBe(1.3);
});
