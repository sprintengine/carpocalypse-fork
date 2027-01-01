/**
 * What a car by its parts finds on a surface: how well a good tyre holds, compared with a dry road, how much it slips before it lets go, and how much
 * of its hold it then keeps. `drag` holds the wheels back, in m/s², and `help` is the least traction control on it, from 0 to 1.
 */
export interface Hold { grip: number; peak: number; keep: number; drag: number; help: number }
export type SurfaceName = 'tarmac' | 'wet' | 'gravel' | 'dirt' | 'sand' | 'snow' | 'mud' | 'ice';
/** Every surface is the same on every map, so that people know what to expect of it. */
export const SURFACES: Record<SurfaceName, Hold> = {
  tarmac: { grip: 1, peak: 0.25, keep: 0.88, drag: 0, help: 0 },
  wet: { grip: 0.85, peak: 0.22, keep: 0.84, drag: 0, help: 0 },
  gravel: { grip: 0.72, peak: 0.19, keep: 0.82, drag: 0, help: 0 },
  dirt: { grip: 1, peak: 0.25, keep: 0.88, drag: 0, help: 0 },
  sand: { grip: 0.71, peak: 0.19, keep: 0.81, drag: 0, help: 0 },
  snow: { grip: 0.8, peak: 0.22, keep: 0.87, drag: 0, help: 0 },
  mud: { grip: 0.95, peak: 0.27, keep: 0.95, drag: 0.5, help: 0 },
  // Wheels spin less here than elsewhere, or nobody could steer.
  ice: { grip: 0.56, peak: 0.2, keep: 0.86, drag: 0, help: 0.5 },
};
/** How much there is of each surface at a place. Whatever is left of 1 is dirt. */
export type Lies = Partial<Record<SurfaceName, number>>;
export function blend(lies: Lies): Hold {
  const all = Object.entries(lies) as [SurfaceName, number][];
  const rest = Math.max(0, 1 - all.reduce((n, [, w]) => n + w, 0));
  const out: Hold = { grip: 0, peak: 0, keep: 0, drag: 0, help: 0 };
  for (const [name, w] of [...all, ['dirt', rest] as const]) for (const k of Object.keys(out) as (keyof Hold)[]) out[k] += SURFACES[name][k] * w;
  return out;
}
