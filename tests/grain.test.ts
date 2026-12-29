import { describe, expect, it, vi } from 'vitest';
import { drawGrain, GROUNDS, HUE_RANGE } from '../src/render/grain';
import { drawSurfaces, LAYER, quality, resendSurfaces, surfaces } from '../src/render/surface';

describe('the close-up textures', () => {
  it.each(GROUNDS)('%s is as light as the colour of the map on average, and repeats without a seam', (kind) => {
    const N = 256;
    const { form, hue } = drawGrain(kind, N);
    let [tone, spread] = [0, 0];
    for (let k = 3; k < form.length; k += 4) tone += form[k] / (N * N);
    for (let k = 3; k < form.length; k += 4) spread += Math.abs(form[k] - tone) / (N * N);
    expect(Math.abs(tone - 127.5)).toBeLessThan(4);
    expect(spread).toBeGreaterThan(5);
    for (let c = 0; c < 3; c++) {
      let sum = 0;
      for (let k = c; k < hue.length; k += 4) sum += hue[k] / (hue.length / 4);
      expect(Math.abs((sum / 255) * HUE_RANGE - 1)).toBeLessThan(0.03);
    }
    // The step from the last column to the first is like the one between any two others.
    const step = (a: number, b: number): number => {
      let sum = 0;
      for (let y = 0; y < N; y++) sum += Math.abs(form[(y * N + a) * 4] - form[(y * N + b) * 4]) / N;
      return sum;
    };
    let usual = 0;
    for (let x = 1; x < N; x++) usual = Math.max(usual, step(x - 1, x));
    expect(step(N - 1, 0)).toBeLessThanOrEqual(usual * 1.2);
  });
});

describe('getting them on the screen', () => {
  it('draws them on the page where there are no workers, and sends the others only to a map that shows them', async () => {
    Object.assign(quality, { size: 64 });
    await drawSurfaces('frost');
    const { form, sent, drawn, there } = surfaces();
    await vi.waitFor(() => expect(drawn.size).toBe(GROUNDS.length));
    expect([...sent].sort()).toEqual(['earth', 'rock', 'snow']);
    // As if the graphics card had it, and lost it again.
    for (const t of [form, surfaces().hue]) there.add(t);
    const before = form.version;
    expect(drawSurfaces('frost')).toBeNull();
    expect(form.version).toBe(before);
    expect(drawSurfaces('dunes')).toBeNull();
    expect([...form.layerUpdates]).toEqual([LAYER.sand]);
    resendSurfaces();
    expect(form.layerUpdates.size).toBe(0);
    expect(there.size).toBe(0);
    expect(form.version).toBeGreaterThan(before);
  });
});
