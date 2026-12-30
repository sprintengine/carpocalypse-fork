import { beforeEach, expect, test } from 'vitest';
import { BUTTON, makeOf, Pad } from '../src/pad';

type Raw = Parameters<Pad['poll']>[0][number];
/** A gamepad with these buttons down. */
const raw = (down: number[] = [], x = 0, y = 0, index = 0, count = 17): Raw => ({
  id: 'Xbox 360 Controller', index, connected: true, axes: [x, y, 0, 0],
  buttons: Array.from({ length: count }, (_, i) => ({ pressed: down.includes(i), touched: false, value: down.includes(i) ? 1 : 0 })),
});

let pad: Pad;
beforeEach(() => {
  pad = new Pad();
  pad.poll([raw([BUTTON.A])], 0);
  pad.poll([raw()], 16);
});

test('the first press only says hello', () => {
  const p = new Pad();
  p.poll([null, raw([BUTTON.A], 0, 0, 1)], 0);
  expect(p.on).toBe(true);
  expect(p.hits.size).toBe(0);
});

test('a press counts once, however long it is held', () => {
  pad.poll([raw([BUTTON.B])], 32);
  expect([...pad.hits]).toEqual([BUTTON.B]);
  pad.poll([raw([BUTTON.B])], 48);
  expect(pad.hits.size).toBe(0);
  expect(pad.value(BUTTON.B)).toBe(1);
});

test('a direction steps once, waits, and then repeats', () => {
  const steps = (ms: number): number => {
    let n = 0;
    for (let t = 100; t <= 100 + ms; t += 10) {
      pad.poll([raw([], 0.9)], t);
      n += pad.step.x;
    }
    return n;
  };
  expect(steps(300)).toBe(1);
  pad.poll([raw()], 500);
  expect(steps(600)).toBe(4);
});

test('a slanted stick moves one way only', () => {
  pad.poll([raw([], 0.6, -0.8)], 32);
  expect(pad.step).toEqual({ x: 0, y: -1 });
});

test('the stick and the cross both steer, and a stick at rest does not', () => {
  pad.poll([raw([], 0.1)], 32);
  expect(pad.steer).toBe(0);
  pad.poll([raw([], -1)], 48);
  expect(pad.steer).toBe(-1);
  pad.poll([raw([BUTTON.RIGHT])], 64);
  expect(pad.steer).toBe(1);
});

test('the right stick looks the way that it points, on a gamepad that the browser knows', () => {
  const look = (x: number, y: number, mapping = 'standard'): number => {
    pad.poll([{ ...raw()!, axes: [0, 0, x, y], mapping }], 32);
    return Math.round((pad.look * 180) / Math.PI);
  };
  expect([look(0, 0), look(0.1, 0.1), look(0, -1), look(1, 0), look(-1, 0), look(0, 1)].map(Math.abs)).toEqual([0, 0, 0, 90, 90, 180]);
  expect([look(1, 0), look(-1, 0)]).toEqual([90, -90]);
  // Elsewhere these can be triggers, which rest at one end.
  expect(look(-1, -1, '')).toBe(0);
});

test('the right stick turns the vehicle in the garage only sideways, and rests in the middle', () => {
  const turn = (x: number, y: number, mapping = 'standard'): number => {
    pad.poll([{ ...raw()!, axes: [0, 0, x, y], mapping }], 32);
    return pad.turn;
  };
  expect([turn(0, 0), turn(0.15, 0), turn(0, 1)].map(Math.abs)).toEqual([0, 0, 0]);
  expect([turn(1, 0), turn(-1, 0.3)]).toEqual([1, -1]);
  expect(turn(0.5, 0)).toBeCloseTo(0.43, 2);
  expect(Math.abs(turn(-1, 0, ''))).toBe(0);
});

test('a worn stick that hangs to a side does not take over from the screen', () => {
  const p = new Pad();
  for (let t = 0; t < 100; t += 16) p.poll([raw([], 0.7)], t);
  expect(p.on).toBe(false);
  expect(p.steer).toBe(0);
});

test('a gamepad that goes away lets go of everything', () => {
  pad.poll([raw([BUTTON.RT], 1)], 32);
  expect(pad.value(BUTTON.RT)).toBe(1);
  pad.poll([null], 48);
  expect(pad.on).toBe(false);
  expect(pad.value(BUTTON.RT)).toBe(0);
  expect(pad.steer).toBe(0);
});

test('the gamepad that was used last drives', () => {
  pad.poll([raw(), raw([BUTTON.A], 0, 0, 1)], 32);
  pad.poll([raw([], 1), raw([BUTTON.RT], 0, 0, 1)], 48);
  expect(pad.value(BUTTON.RT)).toBe(1);
  pad.poll([raw([BUTTON.LT]), raw([], 0, 0, 1)], 64);
  expect(pad.value(BUTTON.LT)).toBe(1);
});

test('things with few buttons are not gamepads', () => {
  const p = new Pad();
  p.poll([raw([0], 0, 0, 0, 3)], 0);
  expect(p.on).toBe(false);
});

test('common gamepads are known by their names', () => {
  expect(makeOf('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)')).toBe('xbox');
  expect(makeOf('Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)')).toBe('sony');
  expect(makeOf('DualSense Wireless Controller Extended Gamepad')).toBe('sony');
  expect(makeOf('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)')).toBe('nintendo');
});
