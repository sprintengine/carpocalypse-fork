/** What is bolted to a vehicle, one thing for each place. It only changes the looks. */
export const PARTS_OF = {
  front: ['bar', 'wedge', 'plough'],
  sides: ['plates', 'chains', 'saws'],
  top: ['flag', 'spikes', 'claws'],
  trophy: ['horns', 'skull'],
} as const;
export type Place = keyof typeof PARTS_OF;
export type Gear = { [P in Place]?: (typeof PARTS_OF)[P][number] };
export type PartName = (typeof PARTS_OF)[Place][number];
export const PLACES = Object.keys(PARTS_OF) as Place[];

/** The gear of a bot. The same number always wears the same, and no two of the twenty on a grid look alike. */
export function gearOf(id: number): Gear {
  const pick = <T>(of: readonly T[], n: number): T | undefined => of[n % (of.length + 1)];
  return {
    front: PARTS_OF.front[id % 3],
    sides: PARTS_OF.sides[Math.floor(id / 3) % 3],
    top: pick(PARTS_OF.top, id + Math.floor(id / 9)),
    trophy: pick(PARTS_OF.trophy, id + Math.floor(id / 4)),
  };
}

/** Keeps only the gear that exists, whatever somebody sent or stored. */
export function gearFrom(x: unknown): Gear {
  const all = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return Object.fromEntries(PLACES.flatMap((p) => ((PARTS_OF[p] as readonly unknown[]).includes(all[p]) ? [[p, all[p]]] : []))) as Gear;
}
