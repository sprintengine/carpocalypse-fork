import { fitFrom, type Fit } from './addons';

/** What is bolted to a vehicle for its looks, one thing for each place. The `frame` is another bike, with chrome or all in black, and nobody sees it on anything else. What changes how it drives is in `addons.ts`. */
export const PARTS_OF = {
  front: ['bar', 'wedge', 'plough'],
  sides: ['plates', 'chains', 'saws'],
  top: ['flag', 'spikes', 'claws'],
  trophy: ['horns', 'skull'],
  frame: ['chopper', 'black'],
} as const;
export type Place = keyof typeof PARTS_OF;
export type Looks = { [P in Place]?: (typeof PARTS_OF)[P][number] };
/** Everything that somebody has put on their vehicle: the parts and the add-ons. */
export type Gear = Looks & Fit;
/** What a vehicle wears: the parts, and even more chains and spikes on the angriest bots. */
export type Outfit = Gear & { fury?: boolean };
export type PartName = (typeof PARTS_OF)[Place][number];
export const PLACES = Object.keys(PARTS_OF) as Place[];

/** What each bot wears. The angrier they are, the more is bolted on, and no two of them look alike. Only the furious ones have `fury`, which nobody can buy. */
const WORN: Outfit[] = [
  { front: 'bar', sides: 'chains' }, { front: 'wedge', sides: 'plates', top: 'flag' },
  { front: 'wedge', sides: 'chains', top: 'spikes', trophy: 'skull', fury: true }, { front: 'bar', sides: 'saws', top: 'claws', trophy: 'skull', fury: true },
  { front: 'plough', sides: 'chains', top: 'spikes', trophy: 'skull', fury: true }, { front: 'plough', sides: 'chains', top: 'claws', trophy: 'horns', fury: true },
  { front: 'plough', sides: 'chains', top: 'claws', trophy: 'horns', frame: 'chopper', fury: true }, { front: 'wedge', sides: 'chains', top: 'spikes', trophy: 'horns', frame: 'black', fury: true },
  { front: 'bar' }, { top: 'flag' },
  { front: 'wedge', sides: 'saws', top: 'spikes', trophy: 'horns', fury: true }, { front: 'plough', sides: 'chains', top: 'spikes', trophy: 'horns', fury: true },
  { front: 'bar', top: 'flag' }, { front: 'plough', sides: 'plates' },
  { sides: 'plates' }, {},
  { front: 'wedge', sides: 'saws', top: 'claws', trophy: 'skull', fury: true }, { front: 'bar', sides: 'chains', trophy: 'horns' },
  { front: 'plough', sides: 'saws', top: 'claws', trophy: 'skull', fury: true }, { sides: 'plates', top: 'flag' },
];
export const gearOf = (id: number): Outfit => WORN[id % WORN.length];

/** The parts without the add-ons. They fit every vehicle. */
export const looksOf = (gear: Gear): Looks => Object.fromEntries(PLACES.flatMap((p) => (gear[p] ? [[p, gear[p]]] : []))) as Looks;

/** Keeps only the gear that exists, whatever somebody sent or stored. */
export function gearFrom(x: unknown): Gear {
  const all = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const parts = PLACES.flatMap((p) => ((PARTS_OF[p] as readonly unknown[]).includes(all[p]) ? [[p, all[p]]] : []));
  return { ...Object.fromEntries(parts), ...fitFrom(x) } as Gear;
}
