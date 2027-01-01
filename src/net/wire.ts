import type { Leap } from '../sim/plunge';
import { RACERS, type Moving, type Race, type Racer, type Underway } from '../sim/race';
import { TOLD } from '../sim/bombs';
import type { Hunted } from '../sim/bounty';
import type { Life, Match } from '../sim/flags';
import type { Fit, Fits, Spare } from '../sim/addons';
import type { Bite } from '../sim/cast';
import type { Seat } from '../sim/crew';
import type { Gear } from '../sim/gear';
import type { Harm } from '../sim/harm';
import type { Hold, Holder } from '../sim/hill';
import type { Outbreak, Patient } from '../sim/infected';
import type { MapId, Mode } from '../sim/maps';
import type { PickupNews } from '../sim/pickups';
import { ROADS } from '../sim/roads';
import type { Award } from '../sim/style';
import type { Result, Team } from '../sim/teams';
import type { Ballot, Choice } from './ballot';
import type { Face } from './faces';
import { KINDS, type VehicleKind } from '../sim/vehicle';

/** The letters of a game code. No vowels, so that a code never spells anything, and no letters that look alike. */
export const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
/** What the code of a party can look like. People can make up their own, such as SMITH1. */
export const CODE = /^[A-Z0-9]{3,12}$/;
/** What the name of an open match looks like. It has a sign that no code can have, so the two never get mixed up. */
export const MATCH = /^\*[A-Z]{6}$/;
/** How many people can share a race, which is everybody on the grid. Each has a colour of their own. */
export const PEOPLE = RACERS;
export const isKind = (k: unknown): k is VehicleKind => KINDS.includes(k as VehicleKind);

/** How many letters a name can have. */
export const LONGEST = 14;
/** Makes a name fit to show to others, whatever somebody sent. It is empty for people who do not want one. */
export function clean(name: unknown): string {
  if (typeof name !== 'string') return '';
  const kept = name.slice(0, 200).normalize('NFC').replace(/[^\p{L}\p{M}\p{N} .'’_-]/gu, '').replace(/ +/g, ' ').trim();
  return [...kept].slice(0, LONGEST).join('').trim();
}

/** Whoever is through may `watch` the others. They `may` still do so while their results have a button for it. */
export type Watching = 'no' | 'may' | 'watch';

/** What a browser asks for. */
export type Ask =
  /** `code` names a party. `match` is the open match that the party was in, for when the server has forgotten it. */
  | { t: 'join'; code?: string; match?: string; token?: string; kind: VehicleKind; map?: MapId; mode?: Mode; bots?: Bite; harm?: Harm; /** The games that the party has put in a row, and which of them is next, for when the server has forgotten them. */ plan?: Choice[]; turn?: number; name?: string; gear?: Gear; fits?: Fits; face?: Face }
  | { t: 'kind'; kind: VehicleKind }
  | { t: 'name'; name: string }
  /** What they wear on the vehicle that they have picked, and what is fitted to their other ones. */
  | { t: 'gear'; gear: Gear; fits?: Fits }
  | { t: 'face'; face: Face }
  /** Puts another game behind the ones that the party plays, puts one in the place of number `n`, or takes that one out. `was` is the game that they saw there, because a friend may have changed the list meanwhile. A game that people cannot play on the map becomes one that they can. In an open match only the vote decides. */
  | { t: 'add'; map: MapId; mode: Mode }
  | { t: 'swap'; n: number; was?: Choice; map: MapId; mode: Mode }
  | { t: 'cut'; n: number; was?: Choice }
  /** How hard the bots play. */
  | { t: 'bots'; bots: Bite }
  /** What crashes do, for everybody in the party. */
  | { t: 'harm'; harm: Harm }
  /** Votes for one of the choices of the ballot. Until the vote is over, people can change their mind. */
  | { t: 'vote'; n: number }
  /** Starts the countdown of an open match, in which everybody picks a vehicle. A party has none, because it waits until everybody is ready. */
  | { t: 'go' }
  /** Ready for the next race, or with `on: false` not any more. */
  | { t: 'ready'; on?: boolean }
  /** They are changing something, and their party must not start without them. With `on: false` they are done, but have not said that they are ready. */
  | { t: 'hold'; on: boolean }
  /** Whether they watch the rest of the race, now that they are through. */
  | { t: 'watch'; how: Watching }
  /** Back from the race with this seed to the room. */
  | { t: 'back'; seed?: number }
  /** Takes the whole party to an open match, and into the race there, or opens one for others to find. */
  | { t: 'find' }
  /** Takes the whole party out of an open match, back to a room of its own, where it plays what it had picked before. */
  | { t: 'apart'; plan?: Choice[]; turn?: number; bots?: Bite; harm?: Harm }
  /** Takes over the vehicle of a bot in the race that is on. */
  | { t: 'jump' }
  /** The pit lane has given them this spare. */
  | { t: 'pit'; on: Spare }
  | { t: 'leave' };

declare const __BUILD__: string;
/** Names this version of the game. The build fills it in. */
export const BUILD = __BUILD__;

/** What the server says. A name is empty for people who have not given one. Positions travel separately, as bytes. `left` is how many milliseconds remain of the countdown. */
export type Tell =
  /** `code` is the one of your own party. `match` is set in an open match, where `mates` says who belongs to your party. `late` says whether you can still jump into the race, and `busy` that the server has too many races on to start this one. */
  | { t: 'room'; code: string; match: string | null; mates: boolean[]; late: boolean; busy: boolean; token: string; you: number; racing: boolean; kinds: VehicleKind[]; names: string[]; /** The pictures that people have picked, or an empty text. */ faces: (Face | '')[]; gears: Gear[]; ready: boolean[]; /** After a race of a party: who keeps the next one from starting by itself. */ holds: boolean[]; /** Who watches the rest of the race. */ watching: boolean[]; left: number | null; /** How long people in a party should take at most, in milliseconds. Nothing starts at 0, because it goes on waiting then. It is null while no such clock runs. */ clock: number | null; map: MapId; mode: Mode; bots: Bite; /** What crashes do in the races of this room. */ harm: Harm; /** What people can vote for next. It is null in a room without a race yet. */ ballot: Ballot | null; /** The games that a party plays one after the other, and which of them is next, or on at the moment. With only one, people vote after it. In an open match there are none. */ plan: Choice[]; turn: number; /** In a convoy: the team of everybody and the vehicle that they get, which is another one when a friend has theirs. */ seats: Seat[] | null; /** The version of the game that the server runs. */ build: string }
  /** The people are the first on the grid. `late` are the others who have taken over a bot since then. */
  | { t: 'start'; seed: number; kinds: VehicleKind[]; names: string[]; /** The pictures that people have picked, or an empty text. */ faces: (Face | '')[]; gears: Gear[]; you: number; map: MapId; mode: Mode; bots: Bite; harm: Harm; late: number[]; /** What is fitted to every vehicle now. */ fits: Fit[]; /** How much boost there is in the vehicle that they get. */ fuel: number; /** In a convoy, the team of each of the people. */ sides: number[] }
  /** How things stand, for whoever has just come into the race or has not listened for a while. */
  | ({ t: 'now'; /** The newest message of theirs that this counts. */ stamp: number } & Underway)
  /** Somebody has taken over this bot. */
  | { t: 'late'; id: number; name: string; face: Face | ''; fit: Fit }
  /** The pit lane has changed what is fitted to a vehicle. */
  | { t: 'fit'; id: number; fit: Fit }
  /** How long a message takes to each of the people in the race and back, in milliseconds, by their number on the grid. It is null while nothing comes from them, and -1 while it is not known yet. */
  | { t: 'pings'; pings: [id: number, ms: number | null][] }
  /** How many people are in open matches, for everybody who is not. */
  | { t: 'playing'; people: number }
  /** The party could not go to a match, and stays where it is. */
  | { t: 'sorry'; why: 'full' | 'racing' }
  /** Who did what best so far, for everybody who has finished. */
  | { t: 'awards'; awards: Award[] }
  /** How everybody who has finished came over the line. */
  | { t: 'leaps'; leaps: [id: number, leap: Leap][] }
  /** The bot `id` has lost its temper, and is after `at`. */
  | { t: 'rage'; id: number; at: number }
  | { t: 'end' }
  /** Nothing has happened, but the server is still there. */
  | { t: 'beat' }
  /** `moved` is for a page whose place has been taken by another tab with the same token. */
  | { t: 'no'; why: 'gone' | 'full' | 'moved' };

/** The most, in seconds, that somebody is moved ahead to make up for the age of their message. */
export const MAX_AGE = 0.5;

const STATE = 40;
/** How far the engine and the front axle can be from whole, in the last byte: four bits for each. */
const HURT = { engine: 15, bent: 7 };
/** The byte before that says whether the tyres are flat, whether they burn, whose fire that is, and whether there is a second bomb. The one before it is about refills. The one before that says whether others go through them, whether they still have their bomb, and how many accidents they have had. The three before that one are about the special move: one bit for everybody whom it was used on, and from this bit on how often it was used. */
const USES = 20;
/** After those come where they are on the road, their place, and what they are worth. The highest bit of the place is for whoever has a price on their head. */
const EACH = STATE + 10;
const WANTED = 128;
const HEAD = 16;
/** In capture the flag, this comes after the vehicles: how the match stands, and where the two flags are. */
const LYING = 8;
const TAIL = 7 + 2 * LYING;
/** In King of the Hill, this comes there instead: who has won and who is in the ring, the two scores, and when it ended. */
const RING = 13;
/** In infected, this comes there instead: the round, and when it began and ended. */
const ROUND = 13;
/** In a race, these come after the vehicles: when each thing on the road was taken and by whom, and the disaster that is on. The last byte says how many things there are. */
const TAKEN = 5;
const CALL = 20;
/**
 * The first byte of the news says what people play. A page's own message starts with 2, and nobody plays in the test yard
 * over the network. From 5 on they are kept for games that may not be in `Mode` yet, so that no two of them ever get the same.
 */
export const PLAY: Record<Mode, number> & Record<string, number> = { race: 1, flags: 3, infected: 4, test: 0, hardcore: 5, last: 6, hill: 7, convoy: 8, heist: 9, rally: 10 };
/** Whether this byte stands for a game on a road with rules of its own. Between the vehicles and the pickups, its news has what the rules say, and one byte for how much that is. */
const ruled = (play: number): boolean => Object.keys(ROADS).some((mode) => PLAY[mode] === play);
/** Who has a flag, when nobody carries it. */
const NOBODY = { home: 255, ground: 254 };
const WON: (Result | null)[] = [null, 0, 1, 'draw'];
const OWNERS: (Team | null)[] = [null, 0, 1];
const clip = (v: number, k: number, max: number): number => Math.max(-max, Math.min(max, Math.round(v * k)));

function putMoving(v: DataView, o: number, r: Racer): void {
  const { body } = r.vehicle;
  const [p, q, l, a, c] = [body.translation(), body.rotation(), body.linvel(), body.angvel(), r.controls];
  // A place takes three bytes: two here, and the highest one at the end. That is enough for 130 km.
  [p.x, p.y, p.z].forEach((n, i) => {
    const far = clip(n, 64, 0x7fffff);
    v.setInt16(o + i * 2, far);
    v.setInt8(o + 30 + i, far >> 16);
  });
  [q.x * 32767, q.y * 32767, q.z * 32767, q.w * 32767, l.x * 200, l.y * 200, l.z * 200, a.x * 1000, a.y * 1000, a.z * 1000]
    .forEach((n, i) => v.setInt16(o + 6 + i * 2, clip(n, 1, 32767)));
  v.setInt8(o + 26, clip(c.steer, 127, 127));
  v.setUint8(o + 27, clip(c.throttle, 255, 255));
  v.setUint8(o + 28, clip(c.brake, 255, 255));
  v.setUint8(o + 29, (c.handbrake ? 1 : 0) | (r.ragdoll ? 2 : 0) | (r.vehicle.lit ? 4 : 0) | (r.vehicle.lost << 3) | (r.dropped < TOLD ? 128 : 0));
  // This is in every message, so a move is never lost with one of them.
  const move = r.whom.reduce((n, id) => n | (1 << id), r.uses << USES);
  v.setUint16(o + 33, move & 0xffff);
  v.setUint8(o + 35, move >> 16);
  v.setUint8(o + 36, (r.vehicle.ghost ? 1 : 0) | (r.armed ? 2 : 0) | (r.holds ? 4 : 0) | (r.calls ? 8 : 0) | (r.gold > 0 ? 16 : 0) | (r.falls << 5));
  v.setUint8(o + 37, r.seen | (r.fills << 4));
  v.setUint8(o + 38, (r.vehicle.flat ? 1 : 0) | (r.vehicle.scorched ? 2 : 0) | (r.vehicle.burntBy << 2) | (r.spare ? 128 : 0));
  const { harm } = r.vehicle;
  v.setUint8(o + 39, clip(harm.engine, HURT.engine, HURT.engine) | ((clip(harm.bent, HURT.bent, HURT.bent) + HURT.bent) << 4));
}

function getMoving(v: DataView, o: number): Moving {
  const n = (i: number, k: number): number => v.getInt16(o + i * 2) / k;
  const far = (i: number): number => ((v.getInt8(o + 30 + i) << 16) | v.getUint16(o + i * 2)) / 64;
  const q = [n(3, 1), n(4, 1), n(5, 1), n(6, 1)];
  const l = Math.hypot(...q);
  const f = v.getUint8(o + 29);
  const move = v.getUint16(o + 33) | (v.getUint8(o + 35) << 16);
  return {
    pos: { x: far(0), y: far(1), z: far(2) },
    rot: l ? { x: q[0] / l, y: q[1] / l, z: q[2] / l, w: q[3] / l } : { x: 0, y: 0, z: 0, w: 1 },
    vel: { x: n(7, 200), y: n(8, 200), z: n(9, 200) },
    ang: { x: n(10, 1000), y: n(11, 1000), z: n(12, 1000) },
    controls: { steer: v.getInt8(o + 26) / 127, throttle: v.getUint8(o + 27) / 255, brake: v.getUint8(o + 28) / 255, handbrake: !!(f & 1), boost: !!(f & 4) },
    thrown: !!(f & 2),
    lost: (f >> 3) & 15,
    flat: !!(v.getUint8(o + 38) & 1),
    burntBy: v.getUint8(o + 38) & 2 ? (v.getUint8(o + 38) >> 2) & 31 : null,
    bomb: !!(f & 128),
    ghost: !!(v.getUint8(o + 36) & 1),
    armed: !!(v.getUint8(o + 36) & 2),
    spare: !!(v.getUint8(o + 38) & 128),
    move: { uses: move >> USES, whom: Array.from({ length: USES }, (_, i) => i).filter((i) => move & (1 << i)), seen: v.getUint8(o + 37) & 15 },
    fills: v.getUint8(o + 37) >> 4,
    holds: !!(v.getUint8(o + 36) & 4),
    calls: !!(v.getUint8(o + 36) & 8),
    gold: !!(v.getUint8(o + 36) & 16),
    falls: v.getUint8(o + 36) >> 5,
    harm: { engine: (v.getUint8(o + 39) & 15) / HURT.engine, bent: ((v.getUint8(o + 39) >> 4) - HURT.bent) / HURT.bent },
  };
}

export interface Mine {
  /** Which spell of driving this belongs to. The server starts a new one whenever it takes the wheel. */
  spell: number;
  /** The browser's clock, which the server sends back so that the delay can be measured. */
  stamp: number;
  /** How long the message takes to arrive, in milliseconds. */
  delay: number;
  /** Nobody touches anything there, although the vehicle drives. */
  still: boolean;
  me: Moving;
}

export function writeMine(r: Racer, spell: number, stamp: number, delay: number, still = false): Uint8Array {
  const v = new DataView(new ArrayBuffer(8 + STATE));
  // The first byte says that this is such a message, and whether anybody is at the page.
  v.setUint8(0, still ? 3 : 2);
  v.setUint8(1, spell);
  v.setUint32(2, stamp >>> 0);
  v.setUint16(6, Math.min(65535, Math.max(0, delay)));
  putMoving(v, 8, r);
  return new Uint8Array(v.buffer);
}

export function readMine(b: Uint8Array): Mine | null {
  if (b.byteLength !== 8 + STATE || (b[0] !== 2 && b[0] !== 3)) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { spell: v.getUint8(1), stamp: v.getUint32(2), delay: v.getUint16(6), still: b[0] === 3, me: getMoving(v, 8) };
}

export interface News {
  spell: number;
  time: number;
  stamp: number;
  /** How long the server held on to that stamp, in milliseconds. */
  held: number;
  /** When the calamity of this race began, or null while it is still to come. */
  calamity: number | null;
  racers: { moving: Moving; progress: number; finishedAt: number | null; outAt: number | null; place: number; hunted: Hunted }[];
  /** What lies on the road in a race, and the disaster that somebody has called down. */
  pickups?: PickupNews;
  /** What the rules of a game on a road have to say. */
  said?: number[];
  /** How a match of capture the flag stands. */
  match?: Match;
  /** How a match of King of the Hill stands. */
  hold?: Hold;
  /** How a match of infected stands. */
  outbreak?: Outbreak;
}

/** Nobody has a progress on an arena, so in capture the flag these take its bytes. The times are in quarters of a second. */
function putLife(v: DataView, o: number, l: Life): void {
  [Math.ceil(l.health), Math.ceil(l.out * 4), Math.ceil(l.safe * 4), l.scored, l.sent, l.broke].forEach((n, i) => v.setUint8(o + i, Math.max(0, Math.min(255, n))));
}
function getLife(v: DataView, o: number): Life {
  const [health, out, safe, scored, sent, broke] = [0, 1, 2, 3, 4, 5].map((i) => v.getUint8(o + i));
  return { health, out: out / 4, safe: safe / 4, scored, sent, broke };
}

function putMatch(v: DataView, o: number, m: Match): void {
  v.setUint8(o, WON.indexOf(m.won));
  m.score.forEach((n, i) => v.setUint8(o + 1 + i, n));
  v.setFloat32(o + 3, m.overAt);
  m.flags.forEach((f, i) => {
    const q = o + 7 + i * LYING;
    v.setUint8(q, f.home ? NOBODY.home : f.by ?? NOBODY.ground);
    v.setUint8(q + 1, Math.ceil(f.loose * 4));
    [f.pos.x, f.pos.y, f.pos.z].forEach((n, k) => v.setInt16(q + 2 + k * 2, clip(n, 32, 32767)));
  });
}
function getMatch(v: DataView, o: number, lives: Life[]): Match {
  const flags = [0, 1].map((i) => {
    const q = o + 7 + i * LYING;
    const who = v.getUint8(q);
    const [x, y, z] = [2, 4, 6].map((k) => v.getInt16(q + k) / 32);
    return { home: who === NOBODY.home, by: who < lives.length ? who : null, loose: v.getUint8(q + 1) / 4, pos: { x, y, z } };
  });
  return { won: WON[v.getUint8(o)] ?? null, score: [v.getUint8(o + 1), v.getUint8(o + 2)], overAt: v.getFloat32(o + 3), flags, lives };
}

/** In King of the Hill these do. */
function putHolder(v: DataView, o: number, l: Holder): void {
  [Math.ceil(l.health), Math.ceil(l.out * 4), Math.ceil(l.safe * 4), l.broke].forEach((n, i) => v.setUint8(o + i, Math.max(0, Math.min(255, n))));
  v.setFloat32(o + 4, l.held);
}
function getHolder(v: DataView, o: number): Holder {
  const [health, out, safe, broke] = [0, 1, 2, 3].map((i) => v.getUint8(o + i));
  return { health, out: out / 4, safe: safe / 4, broke, held: v.getFloat32(o + 4) };
}

function putHold(v: DataView, o: number, m: Hold): void {
  v.setUint8(o, WON.indexOf(m.won) | (m.inside[0] ? 4 : 0) | (m.inside[1] ? 8 : 0) | (OWNERS.indexOf(m.owner) << 4));
  [...m.score, m.overAt].forEach((n, i) => v.setFloat32(o + 1 + i * 4, n));
}
function getHold(v: DataView, o: number, lives: Holder[]): Hold {
  const who = v.getUint8(o);
  const [a, b, overAt] = [1, 5, 9].map((i) => v.getFloat32(o + i));
  return { won: WON[who & 3], inside: [!!(who & 4), !!(who & 8)], owner: OWNERS[who >> 4], score: [a, b], overAt, lives };
}

/** These take the same bytes. Two bits are enough for the rounds that somebody stood, and the times are in fiftieths of a second. */
function putPatient(v: DataView, o: number, p: Patient): void {
  [(p.sick ? 1 : 0) | (p.stood << 1), Math.ceil(p.ripe * 50), Math.ceil(p.out * 50), p.caught].forEach((n, i) => v.setUint8(o + i, Math.min(255, n)));
  v.setFloat32(o + 4, p.lasted);
}
function getPatient(v: DataView, o: number): Patient {
  const [who, ripe, out, caught] = [0, 1, 2, 3].map((i) => v.getUint8(o + i));
  return { sick: !!(who & 1), stood: who >> 1, ripe: ripe / 50, out: out / 50, caught, lasted: v.getFloat32(o + 4) };
}

/** A time that may still be to come. */
const maybe = (t: number): number | null => (t < 0 ? null : t);
/** Nobody has finished and is out as well, so both times share one number: it is below this one for whoever is out, and -1 for whoever is still on the way. */
const OUT = -2;

function putOutbreak(v: DataView, o: number, b: Outbreak): void {
  v.setUint8(o, b.round);
  [b.from, b.ended ?? -1, b.overAt ?? -1].forEach((t, i) => v.setFloat32(o + 1 + i * 4, t));
}
function getOutbreak(v: DataView, o: number, patients: Patient[]): Outbreak {
  return { round: v.getUint8(o), from: v.getFloat32(o + 1), ended: maybe(v.getFloat32(o + 5)), overAt: maybe(v.getFloat32(o + 9)), patients };
}

function putPickups(v: DataView, o: number, { taken, call }: PickupNews): void {
  taken.forEach((q, i) => {
    v.setFloat32(o + i * TAKEN, q.at ?? -1);
    v.setUint8(o + i * TAKEN + 4, q.by & 255);
  });
  const p = o + taken.length * TAKEN;
  v.setFloat32(p, call?.since ?? -1);
  if (call) {
    [call.n, call.by, call.route].forEach((n, i) => v.setUint8(p + 4 + i, n));
    [call.s, call.far, call.pace].forEach((n, i) => v.setFloat32(p + 7 + i * 4, n));
    v.setInt8(p + 19, call.open);
  }
  v.setUint8(p + CALL, taken.length);
}
function getPickups(v: DataView, o: number): PickupNews {
  const n = v.getUint8(v.byteLength - 1);
  const p = o + n * TAKEN;
  const since = maybe(v.getFloat32(p));
  const [k, by, route] = [4, 5, 6].map((i) => v.getUint8(p + i));
  const [s, far, pace] = [7, 11, 15].map((i) => v.getFloat32(p + i));
  return {
    taken: Array.from({ length: n }, (_, i) => ({ at: maybe(v.getFloat32(o + i * TAKEN)), by: v.getUint8(o + i * TAKEN + 4) })),
    call: since === null ? null : { n: k, by, since, route, s, far, pace, open: v.getInt8(p + 19) },
  };
}

/** Everybody's position. Only the first few bytes differ between the people in a room, and `address` fills those in. */
export function writeNews(race: Race): Uint8Array {
  const { flags, hill, infected, pickups } = race;
  const said = race.contest ? undefined : race.rules?.said;
  const things = pickups?.news ?? (said && { taken: [], call: null });
  const end = HEAD + race.racers.length * EACH;
  const v = new DataView(new ArrayBuffer(end + (flags ? TAIL : hill ? RING : infected ? ROUND : things ? (said ? said.length + 1 : 0) + things.taken.length * TAKEN + CALL + 1 : 0)));
  v.setUint8(0, PLAY[race.mode]);
  v.setFloat32(2, race.time);
  v.setFloat32(12, race.calamity?.since ?? -1);
  race.racers.forEach((r, i) => {
    const o = HEAD + i * EACH;
    putMoving(v, o, r);
    if (flags) putLife(v, o + STATE, flags.lives[i]);
    else if (hill) putHolder(v, o + STATE, hill.lives[i]);
    else if (infected) putPatient(v, o + STATE, infected.patients[i]);
    else {
      v.setFloat32(o + STATE, r.progress);
      v.setFloat32(o + STATE + 4, r.finishedAt ?? (r.outAt === null ? -1 : OUT - r.outAt));
    }
    const h = race.bounty?.of(r.id);
    v.setUint8(o + STATE + 8, r.place | (h?.wanted ? WANTED : 0));
    v.setUint8(o + STATE + 9, h ? h.wrecks | (h.purse << 3) : 0);
  });
  if (flags) putMatch(v, end, flags.state);
  if (hill) putHold(v, end, hill.state);
  if (infected) putOutbreak(v, end, infected.state);
  said?.forEach((n, i) => v.setUint8(end + i, n));
  if (said) v.setUint8(end + said.length, said.length);
  if (things) putPickups(v, end + (said ? said.length + 1 : 0), things);
  return new Uint8Array(v.buffer);
}

export function address(news: Uint8Array, spell: number, stamp: number, held: number): Uint8Array {
  const b = news.slice();
  const v = new DataView(b.buffer);
  v.setUint8(1, spell);
  v.setUint32(6, stamp);
  v.setUint16(10, Math.min(65535, held));
  return b;
}

export function readNews(b: ArrayBuffer): News {
  const v = new DataView(b);
  const play = b.byteLength && v.getUint8(0);
  const teams = play === PLAY.flags;
  const king = play === PLAY.hill;
  const ill = play === PLAY.infected;
  const own = ruled(play);
  const things = b.byteLength - (teams ? TAIL : king ? RING : ill ? ROUND : play === PLAY.race || own ? v.getUint8(b.byteLength - 1) * TAKEN + CALL + 1 : 0);
  const much = own && things > HEAD ? v.getUint8(things - 1) : 0;
  const all = things - (own ? much + 1 : 0);
  // Nobody is in a message that was cut off, so it fits no race.
  if (all < HEAD) return { spell: 0, time: 0, stamp: 0, held: 0, calamity: null, racers: [] };
  const racers: News['racers'] = [];
  const lives: Life[] = [];
  const holders: Holder[] = [];
  const patients: Patient[] = [];
  for (let o = HEAD; o + EACH <= all; o += EACH) {
    if (teams) lives.push(getLife(v, o + STATE));
    if (king) holders.push(getHolder(v, o + STATE));
    if (ill) patients.push(getPatient(v, o + STATE));
    const arena = teams || king || ill;
    const end = arena ? -1 : v.getFloat32(o + STATE + 4);
    racers.push({ moving: getMoving(v, o), progress: arena ? 0 : v.getFloat32(o + STATE), finishedAt: maybe(end), outAt: end > OUT ? null : OUT - end, place: v.getUint8(o + STATE + 8) & ~WANTED, hunted: { wanted: !!(v.getUint8(o + STATE + 8) & WANTED), wrecks: v.getUint8(o + STATE + 9) & 7, purse: v.getUint8(o + STATE + 9) >> 3 } });
  }
  const match = teams ? getMatch(v, all, lives) : undefined;
  const hold = king ? getHold(v, all, holders) : undefined;
  const outbreak = ill ? getOutbreak(v, all, patients) : undefined;
  const pickups = play === PLAY.race || own ? getPickups(v, things) : undefined;
  const said = own ? Array.from({ length: much }, (_, i) => v.getUint8(all + i)) : undefined;
  // A match is over for everybody at once.
  const both = match ?? hold;
  const over = both && both.won !== null ? both.overAt : outbreak?.overAt ?? null;
  if (over !== null) for (const r of racers) r.finishedAt = over;
  return { spell: v.getUint8(1), time: v.getFloat32(2), calamity: maybe(v.getFloat32(12)), stamp: v.getUint32(6), held: v.getUint16(10), racers, pickups, said, match, hold, outbreak };
}
