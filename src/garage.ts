import { CHAINED, gearFrom, PARTS_OF, PLACES, type Gear, type PartName, type Place } from './sim/gear';
import type { Skulls } from './sim/maps/map';

/** What each part costs, in dollars. The first is about one good race, and the last about five. The chopper is something to save up for, and whoever buys one of the two gets both. */
export const PRICE: Record<PartName, number> = {
  bar: 300, wedge: 750, plough: 1350,
  plates: 450, chains: 600, saws: 1500,
  flag: 300, spikes: 600, claws: 900,
  horns: 750, skull: 1200,
  chopper: 10_000, black: 10_000,
};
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

/** People used to earn points. Each of them became this many dollars, and so did the prices. */
const POINT = 3;
/** Points were under `garage`. A page that is still open from back then goes on writing there, and must not wipe the money. */
const KEY = 'wallet';

interface Kept {
  dollars: number;
  owned: PartName[];
  worn: Gear;
  /** The race that they were paid for last. */
  paid: number;
}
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

/** Reads what was stored. Nobody wears what they do not own, but the chains on the tyres are free. */
export function keptFrom(text: string | null): Kept {
  const x = parsed(text);
  const list = Array.isArray(x?.owned) ? (x.owned as unknown[]) : [];
  const owned = (Object.keys(PRICE) as PartName[]).filter((p) => list.includes(p));
  const worn = Object.fromEntries(Object.entries(gearFrom(x?.worn)).filter(([, p]) => p === CHAINED || owned.includes(p))) as Gear;
  const whole = (n: unknown): number => (Number.isSafeInteger(n) && (n as number) > 0 ? (n as number) : 0);
  const dollars = x?.dollars === undefined ? whole(x?.points) * POINT : whole(x.dollars);
  return { dollars, owned, worn, paid: Number(x?.paid) || 0 };
}

/** The money and the parts that somebody has. They stay on this device, and the parts fit every vehicle, but for the chopper. */
export class Garage {
  /** What they are trying on without owning it. */
  trying: PartName | null = null;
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
    const { worn } = this.kept;
    return this.trying ? { ...worn, [placeOf(this.trying)]: this.trying } : worn;
  }

  /** Pays for a race, but only once, because the end of a race with friends comes back when the page loads again. */
  earn(dollars: number, race: number): void {
    const k = this.kept;
    if (k.paid !== race) this.keep({ ...k, dollars: k.dollars + dollars, paid: race });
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
    const worn = { ...k.worn, [place]: part } as Gear;
    if (off) delete worn[place];
    this.keep({ ...k, worn });
    this.onWear(worn);
  }

  /** Puts chains on the tyres, or takes them off again. */
  chain(): void {
    const k = this.kept;
    const worn = { ...k.worn, tyres: CHAINED } as Gear;
    if (k.worn.tyres) delete worn.tyres;
    this.keep({ ...k, worn });
    this.onWear(worn);
  }

  /** Buys what they are trying on, and keeps it on. */
  buy(): boolean {
    const part = this.trying;
    const k = this.kept;
    if (!part || k.dollars < PRICE[part]) return false;
    this.trying = null;
    const worn = { ...k.worn, [placeOf(part)]: part } as Gear;
    const got: readonly PartName[] = placeOf(part) === 'frame' ? PARTS_OF.frame : [part];
    this.keep({ ...k, dollars: k.dollars - PRICE[part], owned: [...new Set([...k.owned, ...got])], worn });
    this.onWear(worn);
    return true;
  }
}
