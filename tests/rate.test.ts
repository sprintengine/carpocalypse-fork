import { beforeEach, expect, test, vi } from 'vitest';
import { Rate } from '../src/rate';

const box = { hidden: false, textContent: '' };
/** A graphics card that answers one picture later. */
function card(ms: number, broken = false): { gl: WebGL2RenderingContext; asked: number[]; lose: () => void; back: () => void } {
  const asked = [0, 0];
  const events: Record<string, () => void> = {};
  let ready = false;
  const gl = {
    canvas: { addEventListener: (type: string, f: () => void) => (events[type] = f) },
    getExtension: () => ({ TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }), QUERY_RESULT: 3, QUERY_RESULT_AVAILABLE: 4,
    createQuery: () => ({}), deleteQuery: () => {}, beginQuery: () => asked[0]++, endQuery: () => asked[1]++,
    getQueryParameter: (_: unknown, what: number) => (what === 4 ? (ready = !ready) : ms * 1e6), getParameter: () => broken,
  };
  return { gl: gl as unknown as WebGL2RenderingContext, asked, lose: () => events.webglcontextlost(), back: () => events.webglcontextrestored() };
}
const run = (rate: Rate, pictures: number, busy = false): void => {
  for (let i = 0; i < pictures; i++) {
    rate.start(busy);
    rate.tick(1 / 60, { width: 1920, height: 1080 });
  }
};

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  vi.stubGlobal('document', { querySelector: () => box });
  box.textContent = '';
});

test('it shows the frames per second and how long the graphics card needs', () => {
  const { gl, asked } = card(5.25);
  const rate = new Rate(gl);
  run(rate, 40);
  expect([box.hidden, box.textContent, asked[0]]).toEqual([true, '', 0]);
  const told = vi.fn();
  rate.told.push(told);
  rate.on = true;
  run(rate, 40);
  expect(told).toHaveBeenCalledOnce();
  expect(box.textContent).toMatch(/^60 FPS · slowest 17 ms · GPU 5\.[23] ms · 1920 × 1080$/);
  expect(asked[0] - asked[1]).toBeLessThan(2);
  expect(new Rate(gl).on).toBe(true);
});

test('only one question at a time goes to the graphics card, and a wrong answer does not count', () => {
  const one = card(5);
  const rate = new Rate(one.gl);
  rate.on = true;
  run(rate, 40, true);
  expect([one.asked[0], box.textContent.includes('GPU')]).toEqual([0, false]);
  const two = new Rate(card(5, true).gl);
  two.on = true;
  run(two, 40);
  expect(box.textContent).not.toContain('GPU');
});

test('it goes on after the browser took the graphics card away', () => {
  const { gl, asked, lose, back } = card(5);
  const rate = new Rate(gl);
  rate.on = true;
  rate.start(false);
  lose();
  run(rate, 10);
  expect(asked[0]).toBe(1);
  back();
  run(rate, 40);
  expect(asked[0]).toBeGreaterThan(2);
  expect(box.textContent).toContain('GPU 5.0 ms');
});
