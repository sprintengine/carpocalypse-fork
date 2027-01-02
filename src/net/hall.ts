import type { Teach } from '../learned/school';
import { isBite, type Bite } from '../sim/cast';
import { isHarm, type Harm } from '../sim/harm';
import { isMap, type MapId, type Mode } from '../sim/maps';
import { anything } from './ballot';
import { Room, type Player, type Send } from './room';
import type { Outcome } from './score';
import { CODE, isKind, LETTERS, MATCH, PEOPLE, type Ask, type Tell } from './wire';

type Join = Extract<Ask, { t: 'join' }>;

export interface Limits {
  /** How many races may run at once, because each of them costs the server work. */
  races: number;
  /** Gives the bots of a race what they have learned. Without it they drive as they always did. */
  teach?: Teach;
  /** Hears how every race has ended. */
  score?: (o: Outcome) => void;
}
/** What one address may have. A whole family can sit behind it, and so can a school. It never gets more than this part of the races. */
const PER_ADDRESS = { rooms: 60, races: 6, part: 0.6 };
/** Rooms without a race cost nearly nothing, but somebody could still open them without end. */
const ROOMS = 500;
/** How often the hall looks at the open matches, in milliseconds. */
const BOARD = 500;

/** What a new room plays. */
interface What { map: MapId; bots: Bite; /** What a party had picked. */ plan?: unknown; turn?: unknown; /** The room looks whether people can play this there, whatever strangers send. */ mode?: Mode; harm?: Harm }
const USUAL: What = { map: 'canyon', bots: 'carnage' };

/** Where somebody's connection is. */
interface Seat { room: Room; token: string; /** Their address. */ from: string; /** How many people were in open matches when they last heard of it. */ playing: number }

const letters = (): string => Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => LETTERS[n % LETTERS.length]).join('');
const secret = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('');

/**
 * Everybody who is online. People come with a party, which has a code and starts in a room of its own. The party can race
 * there, or go to an open match, where it meets other parties and the game changes after each race. It always moves as a whole, so a code leads to the people
 * who have it, wherever they are. Like the rooms, this has no server code.
 */
export class Hall {
  /** The rooms of the parties under their codes, and the open matches under names that no code can have. */
  readonly rooms = new Map<string, Room>();
  /** The address that opened each room. */
  private readonly owners = new Map<Room, string>();
  private readonly seats = new Map<Send, Seat>();
  private boardAt = 0;

  constructor(private readonly now: () => number, private readonly limits: Limits) {}

  /** Lets somebody in, and says why when that is not possible. `from` is their address. */
  join(send: Send, ask: Join, from: string): 'gone' | 'full' | null {
    const code = ask.code?.toUpperCase();
    if (code && !CODE.test(code)) return 'gone';
    const what = { map: isMap(ask.map) ? ask.map : 'canyon', bots: isBite(ask.bots) ? ask.bots : 'carnage', mode: ask.mode, plan: ask.plan, turn: ask.turn, harm: isHarm(ask.harm) ? ask.harm : undefined } as const;
    const party = code || this.fresh();
    // The first one who comes with a code opens the party, and the others find it there. So people can agree on a code
    // of their own, and both the parties and their matches come back after the server has restarted.
    const room = this.where(party) ?? this.back(ask.match, what, from) ?? this.open(party, what, from);
    const token = room?.join(send, ask.kind, ask.token, secret, ask.name, ask.gear, party, ask.face, ask.fits);
    if (!room || !token) return 'full';
    this.seats.set(send, { room, token, from, playing: -1 });
    return null;
  }

  /** Where the people of a party are, or the empty room that waits for them. */
  private where(party: string): Room | undefined {
    for (const room of this.rooms.values()) if (room.has(party)) return room;
    return this.rooms.get(party);
  }

  /** The match that somebody was in before their connection broke. */
  private back(match: unknown, what: What, from: string): Room | null {
    if (typeof match !== 'string' || !MATCH.test(match)) return null;
    const room = this.rooms.get(match) ?? this.open(match, what, from);
    return room && room.size < PEOPLE ? room : null;
  }

  hear(send: Send, data: Exclude<Ask, Join> | Uint8Array): void {
    const seat = this.seats.get(send);
    if (!seat) return;
    const { room, token } = seat;
    if (data instanceof Uint8Array) return this.safely(room, () => room.hear(token, data, send));
    if (data.t === 'find' || data.t === 'apart') return this.travel(send, seat, data);
    this.safely(room, () => room.hear(token, data, send));
    if (data.t !== 'leave') return;
    this.seats.delete(send);
    if (!room.size) this.shut(room);
  }

  private travel(send: Send, { room, token, from }: Seat, ask: Extract<Ask, { t: 'find' | 'apart' }>): void {
    const party = room.partyOf(token);
    if (!party || room.open !== (ask.t === 'apart')) return;
    const sorry = (why: 'full' | 'racing'): void => send(JSON.stringify({ t: 'sorry', why } satisfies Tell));
    const people = room.free(party);
    if (!people) return sorry('racing');
    const to = ask.t === 'apart' ? this.open(party, USUAL, from) : this.best(people) ?? this.open(`*${letters()}`, USUAL, from);
    if (!to) return sorry('full');
    if (!to.size) {
      to.like(room);
      // Nobody picks what an open match plays. It begins with anything, and after that people vote.
      if (ask.t === 'find') to.play(anything());
      else {
        // A page that has come during the match does not know what the party had picked, and after a restart the server does not.
        const own = people.find((p) => p.own)?.own ?? ask;
        to.arrange(own.plan, own.turn);
        if (isBite(own.bots)) to.bots = own.bots;
        if (isHarm(own.harm)) to.harm = own.harm;
      }
    }
    const { own } = room;
    for (const p of people) p.own = ask.t === 'find' ? own : null;
    this.move(people, room, to);
    if (ask.t === 'apart') return;
    // Everybody can take over a bot at once. Otherwise the empty places go to bots, so there is no need to wait until more people come.
    if (to.racing) for (const p of people.filter((p) => p.send)) this.safely(to, () => to.hear(p.token, { t: 'jump' }));
    else to.hear(token, { t: 'go' });
  }

  private move(people: Player[], from: Room, to: Room): void {
    from.release(people);
    to.take(people);
    for (const p of people) {
      const seat = p.send && this.seats.get(p.send);
      if (seat) Object.assign(seat, { room: to, playing: -1 });
    }
    if (!from.size) this.shut(from);
  }

  /**
   * The open match that suits a party best. One that has not started goes first, and then the one with the most people. A race
   * that they cannot join any more does not count, because a new match starts sooner than the next race there.
   */
  private best(people: Player[]): Room | undefined {
    const worth = (r: Room): number => (r.racing ? 0 : 50) + r.size;
    return this.matches().filter((r) => r.admits(people)).sort((a, b) => worth(b) - worth(a))[0];
  }

  private matches(): Room[] {
    return [...this.rooms.values()].filter((r) => r.open && r.alive);
  }

  /** Brings two small matches together while people vote in both. Otherwise a few people who came at different times might never meet. */
  private gather(): void {
    const near = this.matches().filter((r) => r.voting).sort((a, b) => a.size - b.size);
    for (const from of near) {
      const parties = from.parties;
      const to = near.filter((r) => r !== from && r.size + from.size <= PEOPLE).at(-1);
      if (!parties || !to) continue;
      for (const people of parties) this.move(people, from, to);
      // The others can follow the next time that the hall looks.
      return;
    }
  }

  lost(send: Send): void {
    const seat = this.seats.get(send);
    this.seats.delete(send);
    seat?.room.lost(seat.token, send);
  }

  private fresh(): string {
    let code = letters();
    while (this.where(code)) code = letters();
    return code;
  }

  /** Opens a room, in the place of an empty one if there are too many. */
  private open(code: string, { map, bots, mode, plan, turn, harm }: What, owner: string): Room | null {
    const own = (r: Room): boolean => this.owners.get(r) === owner;
    const crowded = (): boolean => [...this.rooms.values()].filter(own).length >= PER_ADDRESS.rooms;
    const full = (): boolean => this.rooms.size >= ROOMS;
    if (crowded()) this.evict(own);
    if (full()) this.evict(() => true);
    if (crowded() || full()) return null;
    const room: Room = new Room(code, map, this.now, bots, code.startsWith('*'), () => {
      const on = [...this.rooms.values()].filter((r) => r.racing);
      return on.length < this.limits.races && on.filter(own).length < Math.min(PER_ADDRESS.races, Math.ceil(this.limits.races * PER_ADDRESS.part));
    }, mode, this.limits.teach, harm);
    room.onScore = this.limits.score ?? null;
    room.arrange(plan, turn);
    this.rooms.set(code, room);
    this.owners.set(room, owner);
    return room;
  }

  /** Gives up the room that has been empty for longest. */
  private evict(may: (r: Room) => boolean): void {
    const [room] = [...this.rooms.values()].filter((r) => may(r) && r.empty > 0).sort((a, b) => b.empty - a.empty);
    if (room) this.shut(room);
  }

  private shut(room: Room): void {
    room.close();
    if (this.rooms.get(room.code) === room) this.rooms.delete(room.code);
    this.owners.delete(room);
  }

  /** Whatever goes wrong in one room may not stop the races in the others. */
  private safely(room: Room, run: () => void): void {
    try {
      run();
    } catch (e) {
      console.error(`Room ${room.code} broke`, e);
      try {
        room.end();
      } catch {
        this.shut(room);
      }
    }
  }

  /** Call this often. */
  tick(): void {
    for (const room of this.rooms.values()) {
      this.safely(room, () => room.tick());
      // The room of a party waits a while for people to come back. A match that everybody has left is over.
      if (room.stale || (room.open && !room.size)) this.shut(room);
    }
    const now = this.now();
    if (now - this.boardAt < BOARD) return;
    this.boardAt = now;
    this.gather();
    this.post();
  }

  /** Tells everybody who is not in a match how many people are. */
  private post(): void {
    const people = this.matches().reduce((n, r) => n + r.size, 0);
    const said = JSON.stringify({ t: 'playing', people } satisfies Tell);
    for (const [send, seat] of this.seats) {
      if (seat.room.open || seat.playing === people) continue;
      seat.playing = people;
      send(said);
    }
  }
}
export const isJoin = (ask: Ask): ask is Join => ask.t === 'join' && isKind(ask.kind) && (ask.code == null || typeof ask.code === 'string');
