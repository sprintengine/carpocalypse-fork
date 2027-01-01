import { ADDONS_OF, fitFrom, slotOf, SLOTS, SPARES, type Addon, type Fit, type Fits, type Slot, type Spare } from './sim/addons';
import { gearFrom, PARTS_OF, PLACES, type Gear, type Looks, type PartName, type Place } from './sim/gear';
import type { Skulls } from './sim/maps/map';
import { alwaysChained, KINDS, type VehicleKind } from './sim/vehicle';

/** What each part costs, in dollars. The first is about one good race, and the last about five. The other bikes are something to save up for, and whoever buys one of the two choppers gets both. */
export const PRICE: Record<PartName, number> = {
  bar: 300, wedge: 750, plough: 1350,
  plates: 450, chains: 600, saws: 1500,
  flag: 300, spikes: 600, claws: 900,
  horns: 750, skull: 1200,
  chopper: 10_000, black: 10_000,
  superbike: 8_000, warhog: 12_000, hellhound: 15_000,
};
/** What each add-on costs. One for every slot is free, so everybody has a choice from the first race on. They fit every vehicle, but the other special move is bought for one vehicle at a time. */
export const COST: Record<Addon, number> = {
  chained: 0, solid: 600, soft: 600,
  charger: 0, tank: 600, daredevil: 600, redline: 750,
  ram: 0, rack: 750, wings: 600, magnet: 600, jack: 600,
  other: 900,
};
/** An add-on as something to own. */
export type Ware = Exclude<Addon, 'other'> | `other-${VehicleKind}`;
export const wareOf = (a: Addon, kind: VehicleKind): Ware => (a === 'other' ? `other-${kind}` : a);
const WARES: readonly Ware[] = [...Object.values(ADDONS_OF).flat().filter((a) => a !== 'other'), ...KINDS.map((k): Ware => `other-${k}`)];
/** The slots of a vehicle that something can go into. */
export const slotsOf = (kind: VehicleKind): Slot[] => SLOTS.filter((s) => s !== 'tyres' || !alwaysChained(kind));
/** What can go into a vehicle: something for each slot, and a spare for the pit lane. */
export type Berth = Slot | 'pit';
export const berthsOf = (kind: VehicleKind): Berth[] => [...slotsOf(kind), 'pit'];
/** An amount as people read it. */
export const cash = (n: number): string => `$${n.toLocaleString('en-US')}`;
/** What each of their stunts in a race is worth, and the most that all of them add up to. */
const STUNT = { each: 9, most: 90 };

/** How many times the money a race on a harder map pays. */
const TIMES: Record<Skulls, number> = { 1: 1, 2: 1.5, 3: 2 };

/** The dollars for a race. Everybody who gets to the finish earns some. Capture the flag has no skulls and pays them once. `part` is less than 1 for whoever went out early. */
export function earned(place: number, stunts: number, skulls: Skulls = 1, part = 1): number {
  const base = place < 4 ? [300, 255, 225][place - 1] : Math.max(30, 222 - (place - 3) * 12);
  return Math.round((base + Math.min(STUNT.most, stunts * STUNT.each)) * TIMES[skulls] * part);
}

/** What the furthest fall down the cliff behind the finish line is worth. */
export const fallen = (skulls: Skulls = 1): number => 150 * TIMES[skulls];

/** People used to earn points. Each of them became this many dollars, and so did the prices. */
const POINT = 3;
/** Points were under `garage`. A page that is still open from back then goes on writing there, and must not wipe the money. */
const KEY = 'wallet';

interface Kept {
  dollars: number;
  owned: PartName[];
  worn: Looks;
  /** The add-ons that they have paid for, and what is fitted to each vehicle. */
  bought: Ware[];
  fits: Fits;
  /** The race that they were paid for last. */
  paid: number;
  /** The race that they got the money for the furthest fall for. */
  fell: number;
}
const PAIR: readonly PartName[] = ['chopper', 'black'];
const placeOf = (part: PartName): Place => PLACES.find((p) => (PARTS_OF[p] as readonly string[]).includes(part))!;

type Stored = Partial<Record<keyof Kept | 'points', unknown>> | null;
function parsed(text: string | null): Stored {
  try {
    return JSON.parse(text ?? '') as Stored;
  } catch {
    // They have not earned anything yet.
    return null;
  }
}

/** Whether this add-on is theirs on this vehicle. */
const has = (bought: readonly Ware[], a: Addon, kind: VehicleKind): boolean => !COST[a] || bought.includes(wareOf(a, kind));

/** Reads what was stored. Nobody wears or fits what they do not own. */
export function keptFrom(text: string | null): Kept {
  const x = parsed(text);
  const list = Array.isArray(x?.owned) ? (x.owned as unknown[]) : [];
  const owned = (Object.keys(PRICE) as PartName[]).filter((p) => list.includes(p));
  const worn = Object.fromEntries(Object.entries(gearFrom(x?.worn)).filter(([, p]) => (owned as string[]).includes(p))) as Looks;
  const had = Array.isArray(x?.bought) ? (x.bought as unknown[]) : [];
  const bought = WARES.filter((w) => had.includes(w));
  // The chains used to be one thing for all vehicles, before there were other add-ons.
  const old = x?.fits === undefined && fitFrom(x?.worn).tyres === 'chained';
  const stored = (x?.fits && typeof x.fits === 'object' ? x.fits : {}) as Record<string, unknown>;
  const fits: Fits = {};
  for (const kind of KINDS) {
    const fit = Object.fromEntries(Object.entries(old ? { tyres: 'chained' } : fitFrom(stored[kind])).filter(([s, a]) => slotsOf(kind).includes(s === 'pit' ? slotOf(a as Addon) : s as Slot) && has(bought, a as Addon, kind))) as Fit;
    if (Object.keys(fit).length) fits[kind] = fit;
  }
  const whole = (n: unknown): number => (Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : 0);
  const dollars = x?.dollars === undefined ? whole(x?.points) * POINT : whole(x.dollars);
  return { dollars, owned, worn, bought, fits, paid: Number(x?.paid) || 0, fell: Number(x?.fell) || 0 };
}

/** The money and the parts that somebody has. They stay on this device, and the parts fit every vehicle, but for the other bikes. */
export class Garage {
  /** What they are trying on without owning it. */
  trying: PartName | null = null;
  /** The same for an add-on. */
  testing: Addon | null = null;
  /** The vehicle that they are in front of. Each has its own add-ons. */
  kind: VehicleKind = 'jeep';
  onWear: (gear: Gear) => void = () => {};

  constructor(private readonly store: Pick<Storage, 'getItem' | 'setItem'> = localStorage) {}

  /** This always reads the store, because the game may be open in two tabs. */
  get kept(): Kept {
    return keptFrom(this.store.getItem(KEY) ?? this.store.getItem('garage'));
  }

  private keep(k: Kept): void {
    this.store.setItem(KEY, JSON.stringify(k));
  }

  /** What the vehicle in the garage looks like right now. */
  get shown(): Gear {
    const { gear } = this;
    if (this.trying) return { ...gear, [placeOf(this.trying)]: this.trying };
    return this.testing ? { ...gear, [slotOf(this.testing)]: this.testing } : gear;
  }

  /** What this vehicle goes into the next race with. */
  get gear(): Gear {
    const { worn, fits } = this.kept;
    return { ...worn, ...fits[this.kind] };
  }

  /** Whether an add-on is theirs on this vehicle. */
  has(a: Addon): boolean {
    return has(this.kept.bought, a, this.kind);
  }

  /** Goes over to another vehicle, which has its own add-ons. */
  enter(kind: VehicleKind): void {
    if (kind === this.kind) return;
    const before = JSON.stringify(this.gear);
    this.kind = kind;
    this.testing = null;
    if (JSON.stringify(this.gear) !== before) this.onWear(this.gear);
  }

  /** Pays for a race, but only once, because the end of a race with friends comes back when the page loads again. */
  earn(dollars: number, race: number): void {
    const k = this.kept;
    if (k.paid !== race) this.keep({ ...k, dollars: k.dollars + dollars, paid: race });
  }

  /** The same for the furthest fall, which is only known once everybody is down. */
  fall(dollars: number, race: number): void {
    const k = this.kept;
    if (k.fell !== race) this.keep({ ...k, dollars: k.dollars + dollars, fell: race });
  }

  /** Puts on what they own or takes it off again, and tries on what they do not own. */
  tap(part: PartName): void {
    const k = this.kept;
    if (!k.owned.includes(part)) {
      this.trying = this.trying === part ? null : part;
      return;
    }
    const place = placeOf(part);
    // Whoever goes back to their own part from one that they only tried on keeps it on.
    const off = this.shown[place] === part;
    this.trying = null;
    const worn = { ...k.worn, [place]: part } as Looks;
    if (off) delete worn[place];
    this.keep({ ...k, worn });
    this.onWear(this.gear);
  }

  /** What they could bring as a spare: everything of theirs that is not fitted. */
  get spares(): Spare[] {
    const { gear } = this;
    return SPARES.filter((a) => slotsOf(this.kind).includes(slotOf(a)) && this.has(a) && gear[slotOf(a)] !== a);
  }

  private setUp(k: Kept, slot: Berth, a: Addon | null): void {
    const fit = { ...k.fits[this.kind], [slot]: a } as Fit;
    if (!a) delete fit[slot];
    // The spare is on the vehicle now, so there is none any more.
    if (slot !== 'pit' && a && fit.pit === a) delete fit.pit;
    this.testing = null;
    this.keep({ ...k, fits: { ...k.fits, [this.kind]: fit } });
    this.onWear(this.gear);
  }

  /** Fits an add-on, or nothing with null. What they do not own is only tried on. */
  mount(slot: Berth, a: Addon | null): void {
    if (slot === 'pit' ? a && !this.spares.includes(a as Spare) : !slotsOf(this.kind).includes(slot)) return;
    if (a && !this.has(a)) this.testing = a;
    else this.setUp(this.kept, slot, a);
  }

  /** Buys the add-on that they are trying on, and leaves it fitted. */
  pay(): boolean {
    const a = this.testing;
    const k = this.kept;
    if (!a || k.dollars < COST[a]) return false;
    this.setUp({ ...k, dollars: k.dollars - COST[a], bought: [...new Set([...k.bought, wareOf(a, this.kind)])] }, slotOf(a), a);
    return true;
  }

  /** Buys what they are trying on, and keeps it on. */
  buy(): boolean {
    const part = this.trying;
    const k = this.kept;
    if (!part || k.dollars < PRICE[part]) return false;
    this.trying = null;
    const worn = { ...k.worn, [placeOf(part)]: part } as Looks;
    const got: readonly PartName[] = PAIR.includes(part) ? PAIR : [part];
    this.keep({ ...k, dollars: k.dollars - PRICE[part], owned: [...new Set([...k.owned, ...got])], worn });
    this.onWear(this.gear);
    return true;
  }
}
