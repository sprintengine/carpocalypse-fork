import { drawGrain, type GroundKind } from './grain';

/** Draws one ground after the other, beside the game. */
const self = globalThis as unknown as { onmessage: (e: MessageEvent<{ kind: GroundKind; size: number }>) => void; postMessage: (what: unknown, give: Transferable[]) => void };
self.onmessage = ({ data: { kind, size } }) => {
  const { form, hue } = drawGrain(kind, size);
  self.postMessage({ kind, form, hue }, [form.buffer, hue.buffer]);
};
