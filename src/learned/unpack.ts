import { Net } from './driver';

/** Reads what `pack.ts` has written. */
export function unpack(file: ArrayBuffer): Net {
  let at = 0;
  const whole = (n: number): number[] => {
    const l = Array.from(new Float32Array(file.slice(at, at + n * 4)));
    at += n * 4;
    return l;
  };
  const [sees, count] = whole(2);
  const sizes = whole(count);
  const mean = whole(sees);
  const std = whole(sees);
  const layers = sizes.map((out, l) => {
    const [most] = whole(1);
    const b = whole(out);
    const n = out * (l ? sizes[l - 1] : sees);
    const w = Array.from(new Int16Array(file.slice(at, at + n * 2)), (x) => (x / 32767) * most);
    at += n * 2;
    return { w, b };
  });
  return new Net({ mean, std, layers, spread: [0, 0] });
}
