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
