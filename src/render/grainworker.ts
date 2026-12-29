import { drawGrain, pulse, type GroundKind } from './grain';

/** Draws one ground after the other, beside the game. */
const self = globalThis as unknown as { onmessage: (e: MessageEvent<{ kind: GroundKind; size: number }>) => void; postMessage: (what: unknown, give?: Transferable[]) => void };
let last = 0;
pulse.beat = () => {
  const now = performance.now();
  if (now - last < 500) return;
  last = now;
  // Nothing but a sign of life.
  self.postMessage(null);
};
self.onmessage = ({ data: { kind, size } }) => {
  const { form, hue } = drawGrain(kind, size);
  self.postMessage({ kind, form, hue }, [form.buffer, hue.buffer]);
};
