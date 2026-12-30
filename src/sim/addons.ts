import type { Character } from './cast';
import type { VehicleKind } from './vehicle';

/** What somebody has fitted to each of their vehicles. */
export type Fits = Partial<Record<VehicleKind, Fit>>;

/** What can be fitted to a vehicle, one thing for each slot. Each makes one thing better and another one worse, so none of them is better than an empty slot everywhere. `move` is the other special move of a vehicle. */
export const ADDONS_OF = {
  tyres: ['chained', 'solid', 'soft'],
  engine: ['charger', 'tank', 'daredevil', 'redline'],
  body: ['ram', 'rack', 'wings', 'magnet', 'jack'],
  move: ['other'],
} as const;
export type Slot = keyof typeof ADDONS_OF;
export const SLOTS = Object.keys(ADDONS_OF) as Slot[];
export type Addon = (typeof ADDONS_OF)[Slot][number];
/** The slots that the pit lane can change. The special move of a vehicle stays the same for a whole race. */
export const PIT_SLOTS = ['tyres', 'engine', 'body'] as const;
/** What somebody can bring along as a spare. */
export type Spare = (typeof ADDONS_OF)[(typeof PIT_SLOTS)[number]][number];
export const SPARES: readonly Spare[] = PIT_SLOTS.flatMap((s) => [...ADDONS_OF[s]] as Spare[]);
/** What is fitted to one vehicle, and the spare for the pit lane. */
export type Fit = { [S in Slot]?: (typeof ADDONS_OF)[S][number] } & { pit?: Spare };
export const slotOf = (a: Addon): Slot => SLOTS.find((s) => (ADDONS_OF[s] as readonly string[]).includes(a))!;

/** Keeps only the add-ons that exist, whatever somebody sent or stored. */
export function fitFrom(x: unknown): Fit {
  const all = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  const fit = Object.fromEntries(SLOTS.flatMap((s) => ((ADDONS_OF[s] as readonly unknown[]).includes(all[s]) ? [[s, all[s]]] : []))) as Fit;
  const pit = SPARES.find((a) => a === all.pit);
  return pit && fit[slotOf(pit)] !== pit ? { ...fit, pit } : fit;
}

/** Tyres without air: they hold `grip` times as well, no fire does anything to them, a crash has to be `tough` times as hard to take a wheel off or to throw a rider, and hits throw them `tossed` times as far. */
export const SOLID = { grip: 0.94, tough: 2.2, rider: 1.4, tossed: 0.75 };
/** Soft tyres: on dry ground the engine pulls `pull` times as hard, and they hold `grip` times as well. On slippery ground they lose up to `lack` of their grip, and in full once the ground takes away `from` of it. */
export const SOFT = { pull: 1.22, grip: 1.05, lack: 0.12, from: 0.3 };
/** The special move is back in `again` times the time, and a full boost lasts `boost` times as long. */
export const CHARGER = { again: 0.65, boost: 2 / 3 };
export const TANK = { again: 1.5, boost: 1.25 };
/** Whatever takes some courage fills `pays` times as much boost. A wreck empties it. */
export const DAREDEVIL = { pays: 1.5 };
/**
 * The boost goes on when there is none left. The engine is too hot after `lasts` seconds of that and cuts out for `out` seconds.
 * With less than `empty` of a full boost there is none left. After that it cools down in `cools` seconds. Until then it is tired: it earns no boost, and goes `top` times as fast. So all that it lends has to be paid back.
 */
export const REDLINE = { lasts: 2.4, out: 2.5, cools: 5, top: 0.92, empty: 0.02 };
/** The plate on the nose: rams hit `hits` times as hard, what comes from the front hurts `nose` times as much, and the engine pulls `pull` times as hard. */
export const RAM_PLATE = { hits: 2, nose: 0.4, pull: 0.98 };
/** It carries so many bombs. Hits from the side and from behind hurt `weak` times as much. */
export const RACK = { bombs: 2, weak: 1.2 };
/** The nose turns in the air by up to `turn` radians a second, and the way that it flies follows. Landings may be `clean` times as far off. Every hit throws them `tossed` times as far. */
export const WINGS = { turn: 1.1, answer: 5, follow: 1.4, clean: 1.6, tossed: 1.2 };
/** Things on the road come from `reach` times as far, and missiles find them from `seen` times as far away. */
export const MAGNET = { reach: 3, seen: 1.3 };
/** A lost wheel is back after `back` times the time, and so are flat tyres. The engine pulls `pull` times as hard, and there is no room for a bomb. */
export const JACK = { back: 0.8, pull: 0.98 };

/** The three ways to play a vehicle. They change nothing but its looks, so that everybody can see what is coming. */
export type Role = 'smash' | 'race' | 'trick';
const ROLE_OF: Partial<Record<Addon, Role>> = {
  solid: 'smash', redline: 'smash', ram: 'smash',
  soft: 'race', tank: 'race', daredevil: 'race', wings: 'race',
  chained: 'trick', charger: 'trick', rack: 'trick', magnet: 'trick',
};
/** The way that at least two add-ons agree on. */
export function roleOf({ tyres, engine, body }: Fit): Role | undefined {
  const ways = [tyres, engine, body].flatMap((a) => (a && ROLE_OF[a]) ?? []);
  return ways.find((w, i) => ways.indexOf(w) < i);
}

/** The engine takes this much of the usual time for the special move, and this much longer for a boost. */
export const againOf = ({ engine }: Fit): number => (engine === 'charger' ? CHARGER.again : engine === 'tank' ? TANK.again : 1);
export const lastsOf = ({ engine }: Fit): number => (engine === 'charger' ? CHARGER.boost : engine === 'tank' ? TANK.boost : 1);
export const tossedOf = ({ tyres, body }: Fit): number => (tyres === 'solid' ? SOLID.tossed : 1) * (body === 'wings' ? WINGS.tossed : 1);
/** How many bombs somebody has at the start of a round, where everybody gets `all`. */
export const bombsOf = ({ body }: Fit, all: number): number => (body === 'rack' ? RACK.bombs : body === 'jack' ? 0 : all);
export const weakOf = ({ body }: Fit): number => (body === 'rack' ? RACK.weak : 1);

/**
 * What a bot drives with. The furious ones pick what hits people, the calm ones what gets them round in one piece, and the cunning
 * ones what brings back their tricks. Two of the same kind and temper still differ, because the number of the bot decides between two choices.
 */
export function fitOf({ temper, sly }: Pick<Character, 'temper' | 'sly'>, kind: VehicleKind, id: number): Fit {
  const odd = id % 2 === 1;
  const tyres = kind === 'truck' ? undefined : temper < 0.35 ? (odd ? 'chained' : 'solid') : temper > 0.75 ? (odd ? 'solid' : undefined) : 'soft';
  const engine = sly >= 0.6 ? 'charger' : temper < 0.35 ? 'tank' : temper > 0.75 ? (odd ? 'redline' : 'charger') : 'daredevil';
  const body = temper > 0.75 ? (sly >= 0.6 ? 'rack' : 'ram') : temper < 0.35 ? (odd ? 'magnet' : 'jack') : odd ? 'magnet' : 'wings';
  // Slam, ring and glide keep others away or get out of trouble. The rockets and the barrels attack.
  const attacks = kind === 'jeep' || kind === 'tanker';
  const other = temper < 0.35 ? !attacks : temper > 0.75 ? attacks && odd : odd;
  return { ...(tyres && { tyres }), engine, body, ...(other && { move: 'other' as const }) };
}
