import { afterEach, describe, expect, it, vi } from 'vitest';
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
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  /** Starts with four cores, and with workers that `good` says something about: whether this one can draw this ground. `null` is no answer. */
  async function start(good: (worker: number, kind: string) => boolean | null): Promise<{ fresh: typeof import('../src/render/surface'); isReady: () => boolean; asked: string[] }> {
    vi.useFakeTimers();
    vi.resetModules();
    const fresh = await import('../src/render/surface');
    Object.assign(fresh.quality, { size: 64 });
    let made = 0;
    const asked: string[] = [];
    vi.stubGlobal('navigator', { hardwareConcurrency: 4 });
    vi.stubGlobal('Worker', class {
      private readonly id = made++;
      private gone = false;
      onmessage: ((e: unknown) => void) | null = null;
      onerror: (() => void) | null = null;
      postMessage({ kind, size }: { kind: (typeof GROUNDS)[number]; size: number }): void {
        asked.push(kind);
        const can = good(this.id, kind);
        if (can !== null) setTimeout(() => !this.gone && (can ? this.onmessage?.({ data: { kind, ...drawGrain(kind, size) } }) : this.onerror?.()), 100);
      }
      terminate(): void {
        this.gone = true;
      }
    });
    let ready = false;
    void fresh.drawSurfaces('canyon')!.then(() => (ready = true));
    return { fresh, isReady: () => ready, asked };
  }

  it.each([['fails', false], ['never answers', null]])('gives the ground to another worker when one %s', async (_, how) => {
    const { fresh, isReady, asked } = await start((id) => id > 0 || how);
    await vi.advanceTimersByTimeAsync(40_000);
    expect(isReady()).toBe(true);
    // One was asked for twice, and the page drew none.
    expect(asked.length).toBe(GROUNDS.length + 1);
    expect(fresh.surfaces().drawn.size).toBe(GROUNDS.length);
    expect([...fresh.surfaces().sent].sort()).toEqual(['earth', 'grass', 'rock', 'sand']);
  });

  it.each([['fail', false], ['never answer', null]])('draws what the map shows on the page when all workers %s', async (_, how) => {
    const { fresh, isReady } = await start(() => how);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(isReady()).toBe(true);
    expect([...fresh.surfaces().drawn].sort()).toEqual(['earth', 'grass', 'rock', 'sand']);
  });

  it('does not lose more than two workers to one ground', async () => {
    const { fresh, isReady, asked } = await start((_, kind) => kind !== 'rock');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(isReady()).toBe(true);
    expect(asked.filter((k) => k === 'rock').length).toBe(2);
    // The page drew that one, and a worker the rest.
    expect(fresh.surfaces().drawn.size).toBe(GROUNDS.length);
    expect(asked.length).toBe(GROUNDS.length + 1);
  });

  it('draws them on the page where there are no workers, and sends the others only to a map that shows them', async () => {
    Object.assign(quality, { size: 64 });
    await drawSurfaces('frost');
    const { form, sent, drawn, there } = surfaces();
    expect([...drawn].sort()).toEqual(['earth', 'rock', 'snow']);
    expect([...sent].sort()).toEqual(['earth', 'rock', 'snow']);
    // As if the graphics card had it, and lost it again.
    for (const t of [form, surfaces().hue]) there.add(t);
    const before = form.version;
    expect(drawSurfaces('frost')).toBeNull();
    expect(form.version).toBe(before);
    await drawSurfaces('dunes');
    expect(drawn.has('grass')).toBe(false);
    expect([...form.layerUpdates]).toEqual([LAYER.sand]);
    resendSurfaces();
    expect(form.layerUpdates.size).toBe(0);
    expect(there.size).toBe(0);
    expect(form.version).toBeGreaterThan(before);
  });
});
