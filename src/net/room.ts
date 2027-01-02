import { racing } from '../sim/out';
import type { Teach } from '../learned/school';
import { DT, Race, type Racer } from '../sim/race';
import { CAST, isBite, learns, type Bite } from '../sim/cast';
import { crewed, seats } from '../sim/crew';
import { fitFrom } from '../sim/addons';
import { swapped } from '../sim/pit';
import { isHarm, type Harm } from '../sim/harm';
import { gearFrom, looksOf, type Gear } from '../sim/gear';
import { heistOf } from '../sim/heist';
import { OUTBREAK } from '../sim/infected';
import { isMap, mapAfter, modeOn, trackOf, type MapId, type Mode } from '../sim/maps';
import { newSeed } from '../sim/weather';
import { teamed, teamOf } from '../sim/teams';
import { PACE, type VehicleKind } from '../sim/vehicle';
import { BUILDS as BUILD_TIME, choicesAfter, LONGEST_PLAN, PICKS, planFrom, sameGame, winner, type Ballot, type Choice } from './ballot';
import { isFace, type Face } from './faces';
import { Pace } from './pace';
import type { Outcome } from './score';
import { outcomeOf } from './tally';
import { address, BUILD, clean, isKind, MAX_AGE, PEOPLE, readMine, writeNews, type Ask, type Mine, type Tell, type Watching } from './wire';

/** The way back to one browser. The room does not know what kind of connection it is. */
export type Send = (data: string | Uint8Array) => void;

/** The games of a party, which of them is next, and its rules. */
export interface Own { plan: Choice[]; turn: number; bots: Bite; harm: Harm }

export interface Player {
  token: string;
  /** The code of the party that they came with. */
  party: string;
  /** What their party has picked for its own room, while it is in an open match. */
  own: Own | null;
  kind: VehicleKind;
  name: string;
  /** What is on the vehicle that they have picked, and the add-ons of all their vehicles as they sent them. */
  gear: Gear;
  fits: unknown;
  face: Face | '';
  /** They have picked their vehicle for the next race. */
  ready: boolean;
  /** They are changing something, or have just come, so the next race of their party does not start by itself. */
  holds: boolean;
  /** Until when that counts, for whoever may never say that they are done: somebody who has yet to finish the race that the room has ended, or whose connection has just come back. */
  drivesTo: number;
  /** Whether they watch the others after their own race. The room waits for them then. */
  watch: Watching;
  /** Which choice of the ballot they want, or -1. */
  vote: number;
  send: Send | null;
  /** When the connection was lost. */
  lostAt: number;
  /** Their racer in this race, or -1 when they are not in it. */
  id: number;
  spell: number;
  heardAt: number;
  stamp: number;
  stampAt: number;
  /** The newest message about where they are, until the next step. */
  mine: Mine | null;
  /** They may have missed something, such as a bomb or a broken fence, and have to be told how things stand. */
  behind: boolean;
  /** Whether their last message said that they had just dropped a bomb. */
  bombed: boolean;
  /** How far this clock is ahead of theirs, counting the usual delay, in milliseconds. */
  ahead: number | null;
  /** When their last message counted, for keeping up with that clock. */
  movedAt: number;
  /** How often they hear where everybody is. */
  pace: Pace;
  /** How long a message takes to them and back, in milliseconds, as their page measures it. */
  ping: number | null;
  /** Since when their page has measured it. */
  pingFrom: number | null;
}

/** How long the server waits before it steers for somebody who has gone quiet. */
const QUIET = 1000;
/** After this long without a word, their page may not have looked at the messages in between. */
const GAP = 400;
/** Until this long, they carry on from where their own screen shows them. After it, they carry on from where the server got to. */
const GONE = 3000;
/** How often everybody in a race hears how good the connections of the others are. */
const PINGS = 1000;
/** A page starts from a guess, and after this long its ping is right. */
const MEASURES = 2500;
/** How long somebody whose connection was lost keeps their place on the start line. */
const PLACE = 20_000;
/** How long a room waits for people to come back. Whoever sends the code around from a phone leaves the game to do it. */
const EMPTY = 15 * 60_000;
const BEAT = 2000;
/** How long the race waits for somebody whose connection was lost. */
const GRACE = 20_000;
/** How long the race goes on after the last person is through, for those who watch the bots. */
const WATCHED = 120_000;
/** Until then whoever has just got the results can still press Watch. */
const CHOOSE = 10_000;
/** How long a party waits for somebody who was still driving when the room ended the race, or who has just come back. */
const FINISHES = 60_000;
/** A page that nobody sees sends nothing, and after this long the room does not wait for it. */
const AWAY = 8000;
/** How long everybody in an open match has to pick a vehicle. */
const PICK = 20_000;
/** Once everybody in a party is ready, they can still change their mind for this long. */
const SET = BUILD_TIME.own * 1000;
/** How long people in a party should take at most, from the first one who is ready or from the end of a race. Before their first race the room still waits for them after that. */
const HURRY = PICKS * 1000;
/** The vote is over this long before the next race, so that every page has time to build the map. */
const BUILDS = BUILD_TIME.open * 1000;
/** How long the results of an open match stay up before the next race starts by itself. */
const REST = PICKS * 1000 + BUILDS;
/** Once everybody has voted, they can still change their mind for this long. */
const SURE = 3000;
/** Whoever comes into an open match while the time runs has at least this long to pick a vehicle, but the others never wait more than so much longer for that. */
const ARRIVE = 10_000;
const HOLD = 20_000;
/** Nobody can jump into a race of which the leader has done more than this part. */
const LATE = 0.7;
/** Nor into a match with less than this many seconds of the race on the clock. */
const LAST = 45 * PACE;
/** When too many races are on, the next one tries again after this long. */
const RETRY = 3000;
/** After this many races in which nobody touched anything, the room waits for a press, because each race costs the server work. */
const ASLEEP = 2;
/** In steps of the race, of which there are 60 in a second. */
const AWARDS_EVERY = 60;

/** What somebody has on a vehicle, which may be another one than they picked. Each vehicle has add-ons of its own. */
function gearIn(p: Pick<Player, 'kind' | 'gear' | 'fits'>, kind: VehicleKind): Gear {
  if (kind === p.kind) return p.gear;
  return { ...looksOf(p.gear), ...fitFrom((p.fits as Record<string, unknown> | null | undefined)?.[kind]) };
}

/**
 * A room holds one party with its code, or it is an open match where several parties play together. It runs the whole race, with the bots, and decides the places.
 * Each person's own device drives their vehicle. The room has no server code, so it can run anywhere.
 */
export class Room {
  private readonly players: Player[] = [];
  private race: Race | null = null;
  private seed = 0;
  /** The last race had bad weather, so the next one stays dry. */
  private stormy = false;
  private acc = 0;
  private last = 0;
  private steps = 0;
  private overAt = Infinity;
  /** The end of a race in which nobody has finished. */
  private latest = Infinity;
  /** Since when no person drives any more. */
  private doneAt: number | null = null;
  /** When the next race starts. In an open match that is a while after somebody has come, or after the end of the last race. In a party it is a moment after everybody is ready. */
  private goAt: number | null = null;
  /** After a race of a party: when the next one starts by itself, unless somebody holds it up. */
  private dueAt: number | null = null;
  /** What the countdown of a party runs for: all are ready, those who are ready start without the others, or their time to pick runs out. */
  private why: 'ready' | 'anyway' | 'due' | null = null;
  /** Somebody has had enough of waiting for those who are not ready. */
  private anyway = false;
  /** When the clock of a party runs out, and whether people have been told that it has. */
  private hurryAt: number | null = null;
  private rung = false;
  /** Whether anybody has done anything since the last race ended, and how many races in a row went by without that. */
  private stirred = false;
  private idle = 0;
  /** Hears how every race has ended. */
  onScore: ((o: Outcome) => void) | null = null;
  /** Who has got to the end of this race by themselves, by the number of their racer. They may have left the room by the time it is over. */
  private readonly drove = new Map<number, string>();
  private emptyAt: number;
  private beatAt = 0;
  private pingsAt = 0;

  /** The latest moment to which arriving people can put off the start. */
  private holdTo = 0;
  /** The server has too many races on to start this one. */
  private busy = false;
  /** Whether people have been told that they can still jump in. */
  private toldLate = false;
  /** What people can play after this race, and what has won. */
  private ballot: Omit<Ballot, 'votes'> | null = null;
  /** When the vote ends because everybody has voted. */
  private sureAt: number | null = null;

  /** What people play on the map. */
  mode: Mode;
  /** The games that a party plays one after the other, over and over, once it has picked more than one. `turn` is the next one, or the one that is on. */
  private list: Choice[] = [];
  private turn = 0;

  /** `open` is for a match that any party can join. `may` says whether the server can take one more race, and `teach` gives the bots what they have learned. */
  constructor(readonly code: string, public map: MapId, private readonly now: () => number, public bots: Bite = 'carnage', readonly open = false, private readonly may: () => boolean = () => true, mode?: Mode, private readonly teach?: Teach, public harm: Harm = 'looks') {
    this.mode = modeOn(map, mode);
    this.emptyAt = now();
  }

  /** Takes over what the people in another room have chosen to play. */
  like(other: Room): void {
    this.map = other.map;
    this.mode = other.mode;
    this.bots = other.bots;
  }

  /** What crashes do here. Strangers have not agreed on anything, so an open match keeps to the usual. */
  private get rule(): Harm {
    return this.open ? 'looks' : this.harm;
  }

  /** Plays this from now on. */
  play({ mode, map }: Choice): void {
    this.map = map;
    this.mode = modeOn(map, mode);
  }

  /** What a party plays. With only one game in it, people vote for what comes after it. */
  private get plan(): Choice[] {
    return this.open ? [] : this.planned ? this.list : [{ mode: this.mode, map: this.map }];
  }

  private get planned(): boolean {
    return this.list.length > 1;
  }

  get own(): Own {
    return { plan: this.plan, turn: this.planned ? this.turn : 0, bots: this.bots, harm: this.harm };
  }

  /** Takes over the games that a party has picked, from the one with the number `turn` on. */
  arrange(plan: unknown, turn: unknown = 0): void {
    const list = planFrom(plan);
    if (this.open || !list.length) return;
    this.list = list;
    this.turn = Number.isInteger(turn) && list[turn as number] ? (turn as number) : 0;
    this.play(list[this.turn]);
    this.ballot = null;
  }

  /** Whoever changes what a party plays is not ready while they do. During a race it stays, and among strangers nobody decides alone. */
  private changes(p: Player): boolean {
    if (this.race || this.open) return false;
    this.wait(p);
    Object.assign(p, { holds: true, drivesTo: Infinity });
    this.gate();
    return true;
  }

  get racing(): boolean {
    return !!this.race;
  }

  get size(): number {
    return this.players.length;
  }

  has(party: string): boolean {
    return this.players.some((p) => p.party === party);
  }

  partyOf(token: string): string | undefined {
    return this.players.find((p) => p.token === token)?.party;
  }

  /** The people of a party, or null while one of them is in a race. A party only ever moves as a whole. Nobody waits for somebody whose connection has been gone for a while. */
  free(party: string): Player[] | null {
    const all = this.players.filter((p) => p.party === party);
    return all.some((p) => p.id >= 0 && (p.send || this.now() - p.lostAt < GRACE)) ? null : all;
  }

  /** Whether somebody is here right now. */
  get alive(): boolean {
    return this.players.some((p) => p.send);
  }

  /** The people here vote for the next game, and it starts by itself. That only happens in an open match. */
  get voting(): boolean {
    return this.open && !this.race && this.ballot?.chosen === null && this.goAt !== null;
  }

  /** Whether all of these people can play here at once, or in the next race if none is on. */
  admits(people: Player[]): boolean {
    if (this.size + people.length > PEOPLE) return false;
    if (!this.race) return true;
    const spare = this.spare.map((r) => r.id);
    return this.joinable && spare.length >= people.length && people.every((p) => this.returns(p, spare));
  }

  /** The parties here, each with its people, or null while one of them cannot go. */
  get parties(): Player[][] | null {
    const all = [...new Set(this.players.map((p) => p.party))].map((party) => this.free(party));
    return all.some((p) => !p) ? null : (all as Player[][]);
  }

  private get left(): number | null {
    return this.goAt === null ? null : Math.max(0, this.goAt - this.now());
  }

  private get clock(): number | null {
    return this.race || this.hurryAt === null ? null : Math.max(0, this.hurryAt - this.now());
  }

  /** How long nobody has been here, in milliseconds. */
  get empty(): number {
    return Math.max(0, this.now() - this.emptyAt);
  }

  get stale(): boolean {
    return this.empty > EMPTY;
  }

  private tell(p: Player, m: Tell): void {
    p.send?.(JSON.stringify(m));
  }

  private tellRoom(): void {
    const kinds = this.players.map((p) => p.kind);
    const names = this.players.map((p) => p.name);
    // While people vote, nobody knows whether the next game has four teams as well.
    const crew = crewed(this.mode) && (this.race || this.ballot?.chosen !== null) ? seats(this.players) : null;
    const gears = this.players.map((p, i) => gearIn(p, crew?.[i].kind ?? p.kind));
    const faces = this.players.map((p) => p.face);
    // Somebody whose connection is gone keeps their word, but until they are back the party waits for them.
    const ready = this.players.map((p) => p.ready && (this.open || !!p.send));
    const holds = this.players.map((p) => this.dueAt !== null && (p.holds || !p.send));
    const watching = this.players.map((p) => p.watch === 'watch');
    const { left, clock, racing } = this;
    const match = this.open ? this.code : null;
    const ballot = this.ballot && { ...this.ballot, votes: this.players.map((p) => p.vote) };
    const { plan } = this;
    const turn = this.planned ? this.turn : 0;
    const late = (this.toldLate = this.joinable);
    const spare = this.spare.map((r) => r.id);
    this.players.forEach((p, you) => this.tell(p, { t: 'room', code: p.party, match, mates: this.players.map((q) => q.party === p.party), late: late && this.returns(p, spare), busy: this.busy && this.goAt !== null, token: p.token, you, racing, kinds, names, faces, gears, ready, holds, watching, left, clock, map: this.map, mode: this.mode, bots: this.bots, harm: this.rule, ballot, plan, turn, seats: crew, build: BUILD }));
  }

  /** Lets somebody in, or back in when they bring the token that they were given before. Returns null when the room is full. */
  join(send: Send, kind: VehicleKind, token: string | undefined, fresh: () => string, name = '', gear?: Gear, party = this.code, face?: Face, fits?: unknown): string | null {
    let p = this.players.find((q) => q.token === token);
    if (!p) {
      if (this.players.length >= PEOPLE) return null;
      p = { token: fresh(), party, own: null, kind, name: '', gear: {}, fits: {}, face: '', ready: false, holds: true, drivesTo: Infinity, watch: 'no', vote: -1, send, lostAt: 0, id: -1, spell: 255, heardAt: 0, stamp: 0, stampAt: 0, mine: null, behind: false, bombed: false, ahead: null, movedAt: 0, pace: new Pace(), ping: null, pingFrom: null };
      // Whoever has been here before may still be driving, and comes back as somebody new when they were gone for long.
      if (token) p.drivesTo = this.now() + FINISHES;
      this.players.push(p);
      this.stirred = true;
      this.hold();
    }
    // Their page may have loaded again, and then it shows the room. On the results it says at once that nobody has to wait, unless nobody sees it.
    if (!this.race && !p.ready && !p.holds) Object.assign(p, { holds: true, drivesTo: this.now() + FINISHES });
    // They may have picked another vehicle while the connection was down.
    if (p.id < 0) p.kind = kind;
    p.name = clean(name);
    p.gear = gearFrom(gear);
    p.fits = fits;
    p.face = isFace(face) ? face : '';
    // The same page may be open twice. The older one has to let go, or the two would fight over the vehicle.
    if (p.send && p.send !== send) this.tell(p, { t: 'no', why: 'moved' });
    p.send = send;
    p.ahead = null;
    p.pace = new Pace();
    p.ping = p.pingFrom = null;
    this.emptyAt = Infinity;
    this.tellRoom();
    if (this.race && p.id >= 0) {
      this.begin(p);
    } else {
      // A race that they still have on their screen may have ended while they were away.
      this.tell(p, { t: 'end' });
    }
    return p.token;
  }

  /** A whole party comes from another room. */
  take(party: Player[]): void {
    this.players.push(...party);
    for (const p of party) Object.assign(p, { ready: false, holds: true, vote: -1 });
    this.stirred = true;
    if (party.some((p) => p.send)) this.emptyAt = Infinity;
    this.hold();
    this.tellRoom();
  }

  /** Lets a whole party go to another room. */
  release(party: Player[]): void {
    for (const p of party) this.quit(p);
    this.drop((p) => party.includes(p));
    if (this.players.every((p) => !p.send)) this.emptyAt = this.now();
    this.tellRoom();
  }

  /** Somebody has just come, and should have time to pick a vehicle. */
  private hold(): void {
    // While people vote, that needs time as well.
    const ms = this.voting ? BUILDS + ARRIVE : ARRIVE;
    if (this.open && this.goAt !== null) this.goAt = Math.max(this.goAt, Math.min(this.holdTo, this.now() + ms));
  }

  private count(ms: number): void {
    this.goAt = this.now() + ms;
    this.holdTo = this.goAt + HOLD;
  }

  private begin(p: Player): void {
    this.tell(p, { t: 'start', seed: this.seed, kinds: this.kinds, names: this.names, faces: this.faces, gears: this.gears, you: p.id, map: this.map, mode: this.mode, bots: this.bots, harm: this.rule, late: this.late, fits: this.race!.fits, fuel: this.race!.racers[p.id].fuel, sides: this.sides });
    p.behind = true;
    // They want to know at once who is a person.
    this.pingsAt = -Infinity;
  }

  /** The bots that somebody can still take over. */
  private get spare(): Racer[] {
    const taken = this.players.map((p) => p.id);
    return this.race?.racers.filter((r) => racing(r) && !taken.includes(r.id)) ?? [];
  }

  /**
   * Whoever has been in this race gets the same racer again or none, or it would pay to quit and come back as somebody better. `spare` are the bots.
   * Between two teams they can get another one, because that one starts from nothing.
   */
  private returns(p: Player, spare: number[]): boolean {
    const id = this.had.get(p.token);
    if (this.race?.teams) return true;
    return p.id >= 0 || id === undefined || spare.includes(id);
  }

  /** The bots that somebody can choose from. The ones that others may come back to are the last to go. */
  private offers(p: Player): Racer[] {
    const { race } = this;
    const spare = race!.teams ? this.evens(p) : this.spare;
    const own = spare.filter((r) => r.id === this.had.get(p.token));
    if (own.length) return own;
    const here = new Set(this.players.map((q) => this.had.get(q.token)));
    const free = spare.filter((r) => !here.has(r.id));
    if (race!.crew) {
      // Friends are on one team, whatever strangers have left behind on another.
      const { side } = race!.crew;
      const theirs = this.players.filter((q) => q !== p && q.party === p.party && this.had.has(q.token)).map((q) => side[this.had.get(q.token)!]);
      const game = heistOf(race!);
      // Nobody gets a tanker that somebody else has already brought into trouble, as long as there is anything else.
      const easy = (r: Racer): boolean => !game?.isTanker(r);
      const beside = free.filter((r) => theirs.includes(side[r.id]) && easy(r));
      if (beside.length) return beside;
      if (game) return [free, spare].map((all) => all.filter(easy)).find((all) => all.length) ?? spare;
    }
    // Whoever leaves the room and comes in again is a stranger to it. Where people can be out for good, strangers first get the racers that others have left behind.
    const left = race!.rules && !race!.contest ? free.filter((r) => [...this.had.values()].includes(r.id)) : [];
    return [left, free, spare].find((all) => all.length)!;
  }

  /** In a match between two teams: the bots that somebody can have without making the teams uneven. Their own racer is one of them while its team has at most one person more than the other then. */
  private evens(p: Player): Racer[] {
    const { spare } = this;
    const people = [0, 0];
    for (const q of this.players) if (q.id >= 0) people[teamOf(q.id)]++;
    const more = (r: Racer): number => people[teamOf(r.id)] - people[1 - teamOf(r.id)];
    const fair = spare.filter((r) => more(r) <= (r.id === this.had.get(p.token) ? 0 : -1));
    return fair.length ? fair : spare;
  }

  /** Whether it is still worth jumping into the race. A match on an arena has no laps, and can turn until shortly before its end. */
  private get joinable(): boolean {
    const { race } = this;
    if (!race || !this.spare.length || this.overAt !== this.latest) return false;
    if (race.teams) return race.teams.left > LAST && race.teams.open;
    // There is always one more round of infected to come, except in the last one.
    if (race.infected) return race.infected.round < OUTBREAK.rounds || (race.infected.ended === null && race.infected.left > LAST);
    if (race.rules && !race.rules.open) return false;
    return Math.max(...race.racers.filter((r) => r.outAt === null).map((r) => r.progress)) < LATE * race.goal;
  }

  /** Puts somebody into the race that is on, in the vehicle of a bot near the other people. */
  private jump(p: Player): void {
    if (p.id >= 0 || !this.joinable || !this.returns(p, this.spare.map((r) => r.id))) return this.tellRoom();
    const race = this.race!;
    const people = this.players.filter((q) => q.id >= 0).map((q) => race.racers[q.id]).filter((r) => r.outAt === null);
    const on = (r: Racer): number => people.filter((q) => teamOf(q.id) === teamOf(r.id)).length;
    const bots = this.offers(p);
    const at = people.length ? people.reduce((n, r) => n + r.progress, 0) / people.length : bots.map((r) => r.progress).sort((a, b) => a - b)[bots.length >> 1];
    // The team with fewer people gets them. In infected they start out healthy if they can.
    const far = race.teams ? on : race.infected ? (r: Racer): number => Number(race.infected!.sick(r)) : (r: Racer): number => Math.abs(r.progress - at);
    const { id } = race.crew ? this.seatFor(p, bots) : bots.reduce((a, b) => (far(b) < far(a) ? b : a));
    // What a bot has done so far is not theirs, or they would be paid for it.
    if (this.had.get(p.token) !== id) (race.teams ?? race.bounty ?? heistOf(race))?.anew(id);
    this.had.set(p.token, id);
    this.held.add(id);
    Object.assign(p, { id, ready: false, holds: false, spell: (p.spell + 1) % 256, heardAt: this.now(), stamp: 0, stampAt: this.now(), mine: null });
    while (this.names.length <= id) this.names.push('');
    while (this.faces.length <= id) this.faces.push('');
    // Whoever comes back to the same vehicle keeps the name that they had there.
    this.names[id] = '';
    const name = (this.names[id] = this.nameOf(p));
    this.faces[id] = p.face;
    if (id >= this.kinds.length && !this.late.includes(id)) this.late.push(id);
    race.late.add(id);
    // They bring the add-ons that they have for this vehicle.
    race.equip(id, gearIn(p, race.racers[id].vehicle.kind), true);
    this.begin(p);
    for (const q of this.players) if (q !== p && q.id >= 0) this.tell(q, { t: 'late', id, name, face: p.face, fit: race.racers[id].vehicle.fit });
    this.tellRoom();
  }

  /** Their name in the race. In a game of four teams the numbers on the grid say nothing about who that is, so whoever has no name keeps the one that friends have seen in the room, or gets one that nobody has. */
  private nameOf(p: Player): string {
    if (p.name || !crewed(this.mode)) return p.name;
    const { name } = CAST[this.players.indexOf(p) % CAST.length];
    return this.names.includes(name) ? CAST.find((c) => !this.names.includes(c.name))!.name : name;
  }

  /** In a game of four teams: a bot on the team of their friends, or else on the one with the fewest people. If they can, they get the vehicle that they have picked. */
  private seatFor(p: Player, bots: Racer[]): Racer {
    const { side } = this.race!.crew!;
    const here = this.players.filter((q) => q.id >= 0);
    const worth = (r: Racer): number => here.reduce((n, q) => n + (side[q.id] !== side[r.id] ? 0 : q.party === p.party ? 100 : -2), Number(r.vehicle.kind === p.kind));
    return bots.reduce((a, b) => (worth(b) > worth(a) ? b : a));
  }

  /**
   * The order on the grid. In a match between teams every other racer is on the same team, so the people of a party get
   * places that keep them together, as far as the teams stay equally big.
   */
  private grid(): Player[] {
    const parties = new Map<string, Player[]>();
    for (const p of this.players) parties.set(p.party, [...(parties.get(p.party) ?? []), p]);
    if (parties.size < 2 || !teamed(this.mode)) return [...this.players];
    let [a, b]: Player[][] = [[], []];
    for (const all of [...parties.values()].sort((p, q) => q.length - p.length)) (a.length <= b.length ? a : b).push(...all);
    if (a.length < b.length) [a, b] = [b, a];
    while (a.length > b.length + 1) b.push(a.pop()!);
    return a.flatMap((p, i) => (b[i] ? [p, b[i]] : [p]));
  }

  /** Who is on the grid of this race. */
  private kinds: VehicleKind[] = [];
  /** The team of each of them in a game of four teams. */
  private sides: number[] = [];
  private names: string[] = [];
  private faces: (Face | '')[] = [];
  private gears: Gear[] = [];
  private late: number[] = [];
  /** Which racer each of them has had in this race, by token. */
  private readonly had = new Map<string, number>();
  /** Every racer that was ever with a person. In a game of teams somebody can have had more than one. */
  private readonly held = new Set<number>();

  /** The connection has gone. They keep their place for a while, in case it comes back. */
  lost(token: string, send: Send): void {
    const p = this.players.find((q) => q.token === token);
    // They may be back already, on a new connection.
    if (!p || p.send !== send) return;
    p.send = null;
    p.lostAt = this.now();
    if (this.players.every((q) => !q.send)) this.emptyAt = this.now();
    if (!this.open && !this.race && (this.gate() || p.ready || this.dueAt !== null)) this.tellRoom();
  }

  hear(token: string, data: Ask | Uint8Array, from?: Send): void {
    const p = this.players.find((q) => q.token === token);
    // Something may still arrive from a connection that has been replaced.
    if (!p || (from && p.send !== from)) return;
    if (data instanceof Uint8Array) return this.note(p, data);
    // A page says this by itself when its player is out, so it does not show that anybody is there.
    if (data.t === 'watch') return this.look(p, data.how);
    // Nor when it says by itself that they are busy, or have got to the results.
    if (data.t === 'hold') {
      if (this.open || this.race) return;
      Object.assign(p, { holds: !!data.on, drivesTo: Infinity });
      if (p.holds) this.wait(p);
      this.gate();
      return this.tellRoom();
    }
    this.stirred = true;
    if (data.t === 'kind' && isKind(data.kind)) {
      p.kind = data.kind;
      this.tellRoom();
    } else if (data.t === 'name') {
      p.name = clean(data.name);
      this.tellRoom();
    } else if (data.t === 'gear') {
      p.gear = gearFrom(data.gear);
      p.fits = data.fits;
      this.tellRoom();
    } else if (data.t === 'face' && isFace(data.face)) {
      p.face = data.face;
      this.tellRoom();
    } else if (data.t === 'add') {
      const { plan } = this;
      if (this.changes(p) && plan.length < LONGEST_PLAN) this.arrange([...plan, data], this.turn);
      this.tellRoom();
    } else if (data.t === 'swap') {
      const { plan } = this;
      const at = data.was && !(plan[data.n] && sameGame(plan[data.n], data.was)) ? plan.findIndex((c) => sameGame(c, data.was)) : data.n;
      // When a friend has just put another game there, the newest one counts.
      const n = at < 0 ? data.n : at;
      if (this.changes(p) && isMap(data.map) && plan[n]) this.arrange(plan.map((c, i) => (i === n ? data : c)), this.turn);
      this.tellRoom();
    } else if (data.t === 'cut') {
      const { plan, turn } = this;
      // The party always has something to play. When the next game goes, the one behind it is next.
      if (this.changes(p) && plan.length > 1 && plan[data.n] && (!data.was || sameGame(plan[data.n], data.was))) this.arrange(plan.filter((_, i) => i !== data.n), data.n < turn ? turn - 1 : turn);
      this.tellRoom();
    } else if (data.t === 'bots' && isBite(data.bots)) {
      if (this.changes(p)) this.bots = data.bots;
      this.tellRoom();
    } else if (data.t === 'harm' && isHarm(data.harm)) {
      if (this.changes(p)) this.harm = data.harm;
      this.tellRoom();
    } else if (data.t === 'vote') {
      this.vote(p, data.n);
    } else if (data.t === 'go') {
      if (!this.open || this.race || this.goAt !== null) return;
      this.count(PICK);
      this.tellRoom();
    } else if (data.t === 'ready') {
      // Whoever has finished or is out can be ready before the others are there.
      if (this.race ? !this.through(p) : this.open && this.goAt === null) return;
      if (data.on === false) this.wait(p);
      else p.ready = true;
      Object.assign(p, { holds: !p.ready, drivesTo: Infinity });
      if (p.ready) p.watch = 'no';
      if (p.ready && !this.race) this.hurry();
      this.gate();
      this.tellRoom();
    } else if (data.t === 'anyway') {
      if (this.open || this.race || !p.ready || this.hurryAt === null || !this.rung) return;
      this.anyway = true;
      this.gate();
      this.tellRoom();
    } else if (data.t === 'pit') {
      const fit = this.race?.pits && this.race.racers[p.id]?.vehicle.fit;
      // The server may have been at the wheel for a moment, and then it is on already.
      if (!fit) return;
      if (fit.pit !== data.on) return this.tell(p, { t: 'fit', id: p.id, fit });
      this.race!.equip(p.id, swapped(fit), true);
      this.refit(p.id);
    } else if (data.t === 'jump') {
      this.jump(p);
    } else if (data.t === 'back' || data.t === 'leave') {
      // The next race may have begun while this was on its way, and their page is in that one by now.
      if (data.t === 'back' && data.seed !== undefined && this.race && p.id >= 0 && data.seed !== this.seed) return;
      // They want to change something first.
      p.ready = false;
      Object.assign(p, { holds: true, drivesTo: Infinity });
      this.quit(p);
      if (data.t === 'leave') {
        this.players.splice(this.players.indexOf(p), 1);
        if (this.players.every((q) => !q.send)) this.emptyAt = this.now();
      }
      this.tellRoom();
    }
  }

  /** Somebody is not ready any more. Whoever takes that back wants all the others to wait, too. */
  private wait(p: Player): void {
    if (p.ready) this.anyway = false;
    p.ready = false;
  }

  /** Whom a party starts without. After a race that is only whoever keeps the next one from starting. */
  private absent(p: Player): boolean {
    return this.anyway && (!p.send || (!p.ready && (p.holds || this.dueAt === null)));
  }

  /** Tells everybody what is fitted to somebody now. Whoever said so themselves hears it as well, which changes nothing. */
  private refit(id: number): void {
    for (const q of this.players) if (q.id >= 0) this.tell(q, { t: 'fit', id, fit: this.race!.racers[id].vehicle.fit });
  }

  /** They have nothing to do in this race any more, so they can vote. */
  private through(p: Player): boolean {
    const r = this.race?.racers[p.id];
    return !r || (this.race!.rules?.through(r) ?? !racing(r));
  }

  private look(p: Player, how: Watching): void {
    if (!this.race || p.id < 0) return;
    const was = p.watch;
    p.watch = how === 'watch' || how === 'may' ? how : 'no';
    if ((was === 'watch') !== (p.watch === 'watch')) this.tellRoom();
  }

  /**
   * When the race ends, now that no person drives any more. `here` are those who were in it. It goes on for whoever watches the bots, but not when
   * none of them is left on the road, and not when all the others want the next one. Somebody who waits in the room can want that too, but nobody
   * has to wait until they do.
   */
  private ending(here: Player[], now: number, since: number): number {
    const there = this.players.filter((p) => p.send && (p.id < 0 || now - p.stampAt < AWAY));
    const [stay, others] = [there.filter((p) => p.watch === 'watch'), there.filter((p) => p.watch !== 'watch')];
    if (stay.length && this.race!.going) {
      const enough = others.some((p) => p.ready) && others.every((p) => p.ready || p.id < 0);
      return enough ? now : Math.min(this.latest, since + WATCHED);
    }
    if (this.race!.going && now - since < CHOOSE && others.some((p) => p.watch === 'may')) return since + CHOOSE;
    return Math.min(this.overAt, now + (here.every((p) => p.ready) ? 0 : 5000));
  }

  /** Starts the clock of a party, unless it runs already. Somebody alone has nobody to hurry. */
  private hurry(): void {
    if (this.open || this.size < 2 || this.hurryAt !== null) return;
    this.hurryAt = this.now() + HURRY;
    this.rung = false;
  }

  /** Whether the clock of a party has run out just now, or has nobody left to hurry. */
  private rings(): boolean {
    if (this.hurryAt === null) return false;
    if (this.size < 2) this.hurryAt = null;
    else if (this.rung || this.now() < this.hurryAt) return false;
    this.rung = true;
    return true;
  }

  /**
   * A party waits until everybody in it is ready, also for somebody whose connection was lost just now. After a race it only waits for whoever is changing
   * something, and starts by itself when the time to pick is over. Once their clock has run out, somebody who is ready can start without the others. The answer is whether that has changed anything.
   */
  private gate(): boolean {
    if (this.open || this.race) return false;
    const here = this.size > 0 && this.players.every((p) => p.send);
    const why = here && this.players.every((p) => p.ready) ? 'ready' : this.anyway && this.players.some((p) => p.ready && p.send) ? 'anyway' : here && this.dueAt !== null && !this.players.some((p) => p.holds) ? 'due' : null;
    if (why === this.why) return false;
    const { goAt } = this;
    this.why = why;
    this.busy = false;
    if (why === 'ready' || why === 'anyway') {
      this.closeVote();
      // Nobody can change the mind of somebody who is alone.
      this.count(this.size > 1 ? SET : 0);
      if (goAt !== null) this.goAt = Math.min(goAt, this.goAt!);
      // Whoever has held it up until now may want to vote as well, or has only just got to the results.
    } else if (why === 'due') this.count(Math.max(SET + (this.ballot && this.ballot.chosen !== null ? 0 : ARRIVE), this.dueAt! - this.now()));
    else this.goAt = null;
    return true;
  }

  private vote(p: Player, n: number): void {
    const { ballot } = this;
    if (!ballot || ballot.chosen !== null || !Number.isInteger(n) || !ballot.choices[n] || !this.through(p)) return;
    p.vote = n;
    this.sureAt = null;
    // The room was waiting for somebody to touch something.
    if (this.open && !this.race && this.goAt === null) this.count(PICK);
    this.tellRoom();
  }

  private openVote(): void {
    // A party that has picked its games knows already what comes next.
    if (this.planned) return void (this.ballot = null);
    this.ballot = { choices: choicesAfter({ mode: this.mode, map: this.map }), chosen: null };
    this.sureAt = null;
    for (const p of this.players) p.vote = -1;
  }

  /** Ends the vote, and plays what has won. */
  private closeVote(): void {
    const { ballot } = this;
    if (!ballot || ballot.chosen !== null) return;
    ballot.chosen = winner(ballot.choices, this.players.map((p) => p.vote));
    this.play(ballot.choices[ballot.chosen]);
  }

  /** Looks whether the vote is over: a while before the next race, or a moment after everybody who is here has voted. */
  private countVotes(): void {
    if (!this.ballot || this.ballot.chosen !== null) return;
    const now = this.now();
    const here = this.players.filter((p) => p.send);
    const all = here.length > 0 && here.every((p) => p.vote >= 0);
    this.sureAt = all ? this.sureAt ?? now + SURE : null;
    const sure = this.sureAt !== null && now >= this.sureAt;
    if (!sure && (this.goAt === null || this.goAt - now > (this.open ? BUILDS : SET))) return;
    this.closeVote();
    // There is nothing left to wait for. Friends may still want another vehicle, and say themselves when they are ready.
    if (sure && this.open && this.goAt !== null) this.goAt = Math.min(this.goAt, now + BUILDS);
    this.tellRoom();
  }

  private start(): void {
    this.closeVote();
    this.busy = false;
    const without = this.players.filter((p) => this.absent(p));
    this.anyway = false;
    this.goAt = this.hurryAt = this.dueAt = this.why = null;
    for (const p of this.players) Object.assign(p, { ready: false, holds: false, drivesTo: Infinity, watch: 'no' });
    this.doneAt = null;
    this.seed = newSeed(this.stormy);
    const grid = this.grid();
    const crew = crewed(this.mode) ? seats(grid) : null;
    this.sides = crew?.map((s) => s.side) ?? [];
    this.kinds = crew?.map((s) => s.kind) ?? grid.map((p) => p.kind);
    this.names = [];
    for (const p of grid) this.names.push(this.nameOf(p));
    this.faces = grid.map((p) => p.face);
    this.gears = grid.map((p, i) => gearIn(p, this.kinds[i]));
    this.late = [];
    this.had.clear();
    this.held.clear();
    this.drove.clear();
    this.race = new Race(trackOf(this.map), this.kinds, this.seed, undefined, undefined, this.bots, this.mode, this.sides, this.gears);
    this.race.harm = this.rule === 'full';
    this.race.fells = this.rule !== 'off';
    if (learns(this.bots, this.mode)) this.teach?.(this.race, this.map);
    this.stormy = !!this.race.weather;
    this.openVote();
    this.last = this.now();
    this.acc = this.steps = 0;
    this.overAt = this.latest = this.last + 12 * 60_000;
    this.tellRoom();
    grid.forEach((p, id) => {
      // Something from the race before may still be on its way, and a new spell keeps it from counting in this one.
      Object.assign(p, { id, spell: (p.spell + 1) % 256, heardAt: this.last, stamp: 0, stampAt: this.last, mine: null });
      this.had.set(p.token, id);
      this.held.add(id);
      this.race!.racers[id].remote = true;
      // A bot drives for whoever was not ready, until they jump in.
      if (without.includes(p)) this.quit(p);
      else this.begin(p);
    });
    if (without.length) this.tellRoom();
  }

  private drop(gone: (p: Player) => boolean): boolean {
    const n = this.players.length;
    for (let i = n - 1; i >= 0; i--) if (gone(this.players[i])) this.players.splice(i, 1);
    return this.players.length < n;
  }

  /** The server drives for them, and a new spell begins. What they send counts again once they have caught up with it. */
  private takeWheel(p: Player): void {
    const r = this.race?.racers[p.id];
    if (!r) return;
    p.spell = (p.spell + 1) % 256;
    p.mine = null;
    p.behind = true;
    this.steer(r);
  }

  /** They are out of the race, and a bot drives on. */
  private quit(p: Player): void {
    if (p.id < 0) return;
    this.takeWheel(p);
    p.id = -1;
    p.watch = 'no';
  }

  private steer(r: Racer): void {
    r.remote = false;
    r.bot = true;
    r.behind = null;
    r.trouble = 0;
    r.far = -Infinity;
  }

  private note(p: Player, data: Uint8Array): void {
    const m = readMine(data);
    if (!m || !this.race || p.id < 0) return;
    p.stamp = m.stamp;
    p.stampAt = this.now();
    p.pace.hear(m.delay, p.stampAt);
    p.pingFrom ??= p.stampAt;
    if (p.stampAt - p.pingFrom > MEASURES) p.ping = m.delay * 2;
    if (m.spell !== p.spell) return;
    // A page can stop for a moment, or the connection.
    if (p.stampAt - p.heardAt > GAP) p.behind = true;
    const { steer, throttle, brake, boost } = m.me.controls;
    // The gas of a phone is always down, and a bot may be driving there. Behind the finish the vehicle drives itself, and whoever is out drives nothing.
    if (!m.still && (steer || throttle || brake || boost) && racing(this.race.racers[p.id])) this.stirred = true;
    p.heardAt = p.stampAt;
    // After a hold-up many of these arrive at once. Only the last one counts, or the vehicle would jump back first.
    // But a bomb that one of the others told of must not get lost with it.
    const fresh = m.me.bomb && !p.bombed;
    p.bombed = m.me.bomb;
    m.me.bomb = fresh || !!p.mine?.me.bomb;
    p.mine = m;
  }

  private move(p: Player, m: Mine): void {
    const { race } = this;
    const { halfX, halfZ } = race!.track.world;
    p.mine = null;
    // Nobody can be outside the map, whatever their browser says.
    if (Math.abs(m.me.pos.x) > halfX || Math.abs(m.me.pos.z) > halfZ || Math.abs(m.me.pos.y) > 2000) return;
    const r = race!.racers[p.id];
    // A message that took longer than usual is older by that much.
    const ahead = p.stampAt - m.stamp;
    if (p.ahead === null || Math.abs(ahead - p.ahead) > 1000) p.ahead = ahead;
    const late = ahead - p.ahead;
    // This takes about a second, however often they send. A hold-up counts for little.
    p.ahead += late * Math.min(0.05, (p.stampAt - p.movedAt) / 1000);
    p.movedAt = p.stampAt;
    // The wreck of whoever is out stays with the server, but they still want to know how things stand.
    if (r.outAt === null) {
      r.bot = false;
      race!.follow(r, m.me, Math.min(MAX_AGE, Math.max(0, m.delay + late) / 1000) * PACE);
      r.remote = true;
    }
    // Their page is up and running now, which can take a while after the start of a spell.
    if (p.behind) this.tell(p, { t: 'now', stamp: m.stamp, ...race!.underway });
    p.behind = false;
  }

  /** Call this often. It runs as many steps of the race as the clock asks for. */
  tick(): void {
    const now = this.now();
    if (now - this.beatAt > BEAT) {
      this.beatAt = now;
      for (const p of this.players) if (!this.race || p.id < 0) this.tell(p, { t: 'beat' });
    }
    if (!this.race) {
      if (this.drop((p) => !p.send && now - p.lostAt > PLACE)) this.tellRoom();
      // Whoever comes later begins as before the first race.
      if (!this.size) this.dueAt = null;
      this.countVotes();
      const late = this.players.filter((p) => now >= p.drivesTo);
      for (const p of late) Object.assign(p, { holds: false, drivesTo: Infinity });
      const [gate, rings] = [this.gate(), this.rings()];
      if (gate || rings || late.length) this.tellRoom();
      if (this.goAt === null) return;
      const here = this.players.filter((p) => p.send);
      if (here.length && (now >= this.goAt || (this.open && here.every((p) => p.ready)))) {
        if (this.may()) return this.start();
        // The server is busy with other races, so this one waits until one of them is over.
        if (this.open) for (const p of this.players) p.ready = false;
        this.busy = true;
        this.count(RETRY);
        this.tellRoom();
      } else if (now >= this.goAt) {
        this.goAt = null;
        this.busy = false;
      }
      return;
    }
    // After a long pause the race carries on from where it was.
    this.acc = Math.min(0.25 * PACE, this.acc + ((now - this.last) / 1000) * PACE);
    const was = this.last;
    this.last = now;
    const { race } = this;
    for (const p of this.players) if (p.mine && p.id >= 0) this.move(p, p.mine);
    const { steps } = this;
    while (this.acc >= DT) {
      this.acc -= DT;
      race.step();
      // On an arena the server decides when somebody is out and where they start again, and it puts everybody somewhere else for each round of infected, so it takes the wheel for that moment.
      for (const e of race.events) if (e.type === 'broke' || e.type === 'back' || e.type === 'out') for (const p of this.players) if (p.id === e.id) this.takeWheel(p);
      for (const e of race.events) if (e.type === 'rage') for (const p of this.players) if (p.id >= 0) this.tell(p, { t: 'rage', id: e.id, at: e.at });
      for (const e of race.events) if (e.type === 'pit') this.refit(e.id);
      race.events = [];
      this.steps++;
      if (this.steps % AWARDS_EVERY === 0) this.praise();
    }
    this.news(steps);
    if (now - this.pingsAt >= PINGS) this.pings(now);
    for (const p of this.players) {
      if (p.id < 0) continue;
      const r = race.racers[p.id];
      const quiet = now - p.heardAt;
      // When their connection is gone a bot gets there, and that is not their race.
      if (this.through(p) && !this.drove.has(p.id)) this.drove.set(p.id, p.send && quiet < GONE ? p.name : '');
      if (r.remote && quiet > QUIET) this.steer(r);
      if (quiet > GONE && quiet - (now - was) <= GONE) this.takeWheel(p);
    }

    // The room is free for the next race soon after the last person finishes or is out, or a while after the first one finishes. Whoever watches the bots gets some more time.
    const here = this.players.filter((p) => p.id >= 0 && (p.send || now - p.lostAt < GRACE));
    this.doneAt = here.every((p) => this.through(p)) ? this.doneAt ?? now : null;
    if (!here.length) this.overAt = now;
    else if (this.doneAt !== null) this.overAt = this.ending(here, now, this.doneAt);
    else if (here.some((p) => race.racers[p.id].finishedAt !== null && this.through(p))) this.overAt = Math.min(this.overAt, now + 120_000);
    if (now >= this.overAt) this.end();
    else if (this.toldLate && this.steps % AWARDS_EVERY === 0 && !this.joinable) this.tellRoom();
  }

  /** `before` is the number of steps when this last looked. After a pause many of them come at once, and only the last one is news. */
  private news(before: number): void {
    const to = this.players.filter((p) => p.send && p.id >= 0 && Math.floor(this.steps / p.pace.every) > Math.floor(before / p.pace.every));
    if (!to.length) return;
    const all = writeNews(this.race!);
    const now = this.now();
    for (const p of to) p.send!(address(all, p.spell, p.stamp, now - p.stampAt));
  }

  /** Tells everybody in the race how good the connections are. The bots are here, so they have none. */
  private pings(now: number): void {
    this.pingsAt = now;
    const here = this.players.filter((p) => p.id >= 0);
    const pings = here.map((p): [number, number | null] => [p.id, !p.send ? null : p.ping === null ? -1 : now - p.stampAt < QUIET ? p.ping : null]);
    for (const p of here) this.tell(p, { t: 'pings', pings });
  }

  /** Every screen shows the same awards, so they come from here. */
  private praise(): void {
    // At the end of a convoy the losers may still be on the road, and they see the results as well.
    const done = this.players.filter((p) => p.id >= 0 && this.through(p));
    if (!done.length) return;
    const { awards } = this.race!;
    for (const p of done) this.tell(p, { t: 'awards', awards });
  }

  /** Ends the race. The next one starts by itself a while later, but in a party not while somebody is changing something. Until the vote is over, that is the same game on its next map. */
  end(): void {
    this.score();
    for (const p of this.players) {
      // Whoever came back during the race has their minute now.
      if (p.id < 0 && p.drivesTo < Infinity) p.drivesTo = this.now() + FINISHES;
      // Whoever is far behind drives on alone, and says when they are done. A page that nobody sees never would.
      if (p.id >= 0 && !this.through(p) && (!p.send || this.now() - p.heardAt < GONE)) Object.assign(p, { holds: true, drivesTo: this.now() + FINISHES });
      if (p.id >= 0) this.tell(p, { t: 'end' });
      p.id = -1;
      p.watch = 'no';
    }
    this.close();
    // A race that broke right at its start has no vote of its own yet.
    if (this.ballot?.chosen !== null) this.openVote();
    if (this.planned) {
      this.turn = (this.turn + 1) % this.list.length;
      this.play(this.list[this.turn]);
    } else this.map = mapAfter(this.map, this.mode);
    this.idle = this.stirred ? 0 : this.idle + 1;
    this.stirred = false;
    this.goAt = this.why = null;
    this.hurry();
    if (this.idle < ASLEEP) {
      if (this.open) this.count(REST);
      else this.dueAt = this.now() + PICKS * 1000 + (this.ballot ? SET : 0);
    }
    this.gate();
    this.tellRoom();
  }

  /** Writes down how the race has ended, for the leaderboards. */
  private score(): void {
    const { race, onScore } = this;
    // When everybody has left on the way, nobody knows how it would have ended.
    if (!race || !onScore || !this.drove.size) return;
    // Whoever is still on the way has a place as well, but no time.
    for (const p of this.players) if (p.id >= 0 && !this.drove.has(p.id)) this.drove.set(p.id, p.send && this.now() - p.heardAt < GONE ? p.name : '');
    const o = outcomeOf(race, this.map, this.mode, this.drove, this.held);
    if (o.scores.length) onScore(o);
  }

  close(): void {
    const { race } = this;
    // After a crash inside the physics engine this can fail as well, and the room must not try it again.
    this.race = null;
    race?.dispose();
  }
}
