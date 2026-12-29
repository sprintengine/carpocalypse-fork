/** Small seeded random generator, so that the server and every client build the same world. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(ix: number, iz: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Value noise in the range -1 to 1. */
export function noise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const left = hash(ix, iz);
  const next = hash(ix, iz + 1);
  const a = left + (hash(ix + 1, iz) - left) * u;
  const b = next + (hash(ix + 1, iz + 1) - next) * u;
  return (a + (b - a) * v) * 2 - 1;
}

export function fbm(x: number, z: number, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, z) * amp;
    x = x * 2.03 + 17.1;
    z = z * 2.03 - 9.7;
    amp *= 0.5;
  }
  return sum;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Rises from 0 to 1 in three rocky steps, which gives a wall its layers. */
export function terrace(t: number): number {
  const steps = 3;
  const v = clamp(t, 0, 1) * steps;
  const i = Math.min(steps - 1, Math.floor(v));
  return (i + smoothstep(0.45, 1, v - i)) / steps;
}
