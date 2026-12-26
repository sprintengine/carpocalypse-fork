import { FREE, RIDES, type Ride, type RideName } from './sim/ride';
import { PACE } from './sim/vehicle';

/** What the player sees of one number in `Ride`: `per` turns it into the unit that they read. */
interface Knob { name: string; hint: string; unit: string; per: number }
/** The quickness of the dirt bike counts as 100%, because shares a second say nothing to a player. */
const usual = RIDES.dirt;
export const KNOBS: Record<keyof Ride, Knob> = {
  grip: { name: 'Tyre grip', hint: 'How well both tyres hold', unit: '%', per: 100 },
  turn: { name: 'Turning', hint: 'How tightly it turns in slow bends', unit: '%', per: 100 },
  quick: { name: 'Lean speed', hint: 'How quickly it leans into a bend and comes up', unit: '%', per: 100 / usual.quick },
  from: { name: 'Drift starts at', hint: 'From this speed, gas brings the back out', unit: ' km/h', per: 3.6 * PACE },
  slide: { name: 'How far it slides', hint: 'The most that gas alone brings the back out', unit: '°', per: 180 / Math.PI },
  settle: { name: 'Slide recovery', hint: 'How quickly the back comes in without gas', unit: '%', per: 100 / usual.settle },
  weight: { name: 'Weight shift', hint: 'To the front on the brakes, to the back on the gas', unit: '%', per: 100 },
  tip: { name: 'Lean angle', hint: 'How far it leans over at most', unit: '°', per: 180 / Math.PI },
  nose: { name: 'Swing speed', hint: 'How fast the nose may swing in and out of a slide', unit: '°/s', per: 180 / Math.PI },
  stay: { name: 'Slide without gas', hint: 'How much of a slide stays while you steer', unit: '%', per: 100 },
  follow: { name: 'Goes where it points', hint: 'After a slide the bike follows its nose, and not the other way round', unit: '%', per: 100 },
  button: { name: 'Drift button', hint: 'How deep a slide the handbrake holds. At 0 it brakes', unit: '°', per: 180 / Math.PI },
};
export const PARTS = Object.keys(KNOBS) as (keyof Ride)[];
export const RIDE_NAMES = Object.keys(RIDES) as RideName[];

/** Where a slider stands for a number, in whole steps. */
export const shown = (part: keyof Ride, value: number): number => Math.round(value * KNOBS[part].per);
export const said = (part: keyof Ride, value: number): string => `${shown(part, value)}${KNOBS[part].unit}`;
const tidy = (n: number): number => Math.round(n * 1000) / 1000;

/** The ends of a slider: half and double of the usual bike, and further where one of the others lies outside that. */
export function ends(part: keyof Ride): [low: number, high: number] {
  const all = RIDE_NAMES.map((n) => shown(part, RIDES[n][part]));
  const fixed: Partial<Record<keyof Ride, [number, number]>> = { tip: [0, 0.8], nose: [0.4, FREE], stay: [0, 1], follow: [0, 1], button: [0, 1] };
  const own = fixed[part];
  if (own) return [shown(part, own[0]), shown(part, own[1])];
  // More weight than that would tip the bike over, so the physics stops there.
  const most = part === 'weight' ? 1.65 : 2;
  return [Math.min(shown(part, usual[part] / 2), ...all), Math.max(shown(part, usual[part] * most), ...all)];
}

/** Only what the player has changed, so that the rest follows when the game gets better numbers. */
export type Own = Partial<Ride>;
/** What is picked in the test yard, where `now` is the old bike, and the player's own numbers for each way to ride. */
export interface Tuned { pick: 'now' | RideName; own: Record<RideName, Own> }

/** The numbers to ride with. This is always a new object, so `RIDES` stays as it is. */
export const rideOf = (name: RideName, own: Own): Ride => ({ ...RIDES[name], ...own });

/** The player's own numbers after a slider has moved to `at`. Moving it back to where it began takes the change away. */
export function moved(name: RideName, own: Own, part: keyof Ride, at: number): Own {
  const next = { ...own };
  const [low, high] = ends(part);
  if (at === shown(part, RIDES[name][part])) delete next[part];
  else next[part] = tidy(Math.min(high, Math.max(low, at)) / KNOBS[part].per);
  return next;
}

/** What the browser has kept. Whatever in it is broken counts as not changed. */
export function tunedFrom(kept: string | null): Tuned {
  let all: { pick?: unknown; own?: Partial<Record<RideName, Partial<Record<keyof Ride, unknown>> | null>> | null } | null = null;
  try {
    all = JSON.parse(kept ?? 'null');
  } catch {
    // Somebody or something has damaged it.
  }
  const mend = (name: RideName): Own => PARTS.reduce<Own>((own, part) => {
    const value = all?.own?.[name]?.[part];
    return typeof value === 'number' && Number.isFinite(value) ? moved(name, own, part, shown(part, value)) : own;
  }, {});
  const pick = all?.pick;
  return {
    pick: pick === 'now' || RIDE_NAMES.includes(pick as RideName) ? (pick as Tuned['pick']) : 'sharp',
    own: Object.fromEntries(RIDE_NAMES.map((n) => [n, mend(n)])) as Record<RideName, Own>,
  };
}

/** All the numbers as they stand in `ride.ts`, for the player to send to whoever works on the game. */
export function told(name: RideName, own: Own): string {
  const ride = rideOf(name, own);
  return `${name}${Object.keys(own).length ? ' (changed)' : ''}: { ${PARTS.map((p) => `${p}: ${tidy(ride[p])}`).join(', ')} }`;
}
