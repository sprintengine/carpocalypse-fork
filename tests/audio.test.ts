import { expect, test, vi } from 'vitest';
import { Sound } from '../src/audio';

/** Anything that a node of the sound can be asked for. Setting and calling do nothing. */
const node = (): unknown => new Proxy(() => {}, { get: (_, k) => (k === 'then' ? undefined : node()), set: () => true, apply: () => node() });

test('sounds from before the browser allows any are left out, and do not all go off later', async () => {
  let started = 0;
  const ctx = {
    state: 'suspended', currentTime: 0, sampleRate: 48000, destination: {},
    resume: async () => {}, decodeAudioData: async () => ({}),
    createGain: node, createDynamicsCompressor: node,
    createBufferSource: () => ({ playbackRate: {}, connect: node, start: () => started++ }),
  };
  vi.stubGlobal('document', { addEventListener: () => {} });
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('fetch', async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) }));
  vi.stubGlobal('AudioContext', function () {
    return ctx;
  });
  const sound = new Sound();
  vi.spyOn(sound.music, 'start').mockImplementation(() => {});
  sound.start();
  // The recordings arrive.
  await new Promise((done) => setTimeout(done, 20));
  for (let i = 0; i < 30; i++) sound.beep();
  expect(started).toBe(0);
  ctx.state = 'running';
  sound.beep();
  expect(started).toBe(1);
});

test('a recording that did not arrive is fetched again by itself a while later', async () => {
  vi.useFakeTimers();
  let online = false;
  const fetched = vi.fn(async () => ({ ok: online, arrayBuffer: async () => new ArrayBuffer(0) }));
  const ctx = { state: 'running', currentTime: 0, sampleRate: 48000, destination: {}, decodeAudioData: async () => ({}), createGain: node, createDynamicsCompressor: node, createBufferSource: node };
  vi.stubGlobal('document', { addEventListener: () => {} });
  vi.stubGlobal('localStorage', { getItem: () => null });
  vi.stubGlobal('fetch', fetched);
  vi.stubGlobal('AudioContext', function () {
    return ctx;
  });
  const sound = new Sound();
  vi.spyOn(sound.music, 'start').mockImplementation(() => {});
  sound.start();
  await vi.advanceTimersByTimeAsync(1000);
  const first = fetched.mock.calls.length;
  expect(first).toBeGreaterThan(10);
  online = true;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetched).toHaveBeenCalledTimes(first * 2);
  // Once they are there, nothing asks any more.
  await vi.advanceTimersByTimeAsync(30_000);
  expect(fetched).toHaveBeenCalledTimes(first * 2);
  vi.useRealTimers();
});

test('a recording that goes round is joined in step with its own beat', () => {
  const rate = 8000;
  // A note of 50 Hz whose length is not a whole number of waves, so that a plain join would be out of step.
  const all = Float32Array.from({ length: rate * 2 + 77 }, (_, i) => Math.sin((i / rate) * 50 * Math.PI * 2));
  const sound = new Sound();
  const buffer = (length: number): unknown => {
    const d = new Float32Array(length);
    return { sampleRate: rate, length, getChannelData: () => d };
  };
  Object.assign(sound, { ctx: { createBuffer: (_: number, length: number) => buffer(length) } });
  const out = sound['seamless']({ sampleRate: rate, getChannelData: () => all } as unknown as AudioBuffer).getChannelData(0);
  const loud = (from: number): number => Math.sqrt(Array.from({ length: 160 }, (_, i) => out[(from + i) % out.length] ** 2).reduce((a, b) => a + b) / 160);
  for (let from = 0; from < out.length; from += 160) expect(loud(from)).toBeCloseTo(Math.SQRT1_2, 1);
  expect(Math.abs(out[0] - out[out.length - 1])).toBeLessThan(0.06);
});
