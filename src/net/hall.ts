import { isBite, type Bite } from '../sim/cast';
import { isMap, type MapId, type Mode } from '../sim/maps';
import { anything } from './ballot';
import { Room, type Send } from './room';
import { CODE, isKind, LETTERS, MATCH, PEOPLE, type Ask, type Open, type Tell } from './wire';

type Join = Extract<Ask, { t: 'join' }>;

export interface Limits {
  /** How many races may run at once, because each of them costs the server work. */
  races: number;
}
/** What one address may have. A whole family can sit behind it, and so can a school. It never gets more than this part of the races. */
const PER_ADDRESS = { rooms: 60, races: 6, part: 0.6 };
/** People hear about this many open matches at most. */
const SHOWN = 10;
/** Rooms without a race cost nearly nothing, but somebody could still open them without end. */
const ROOMS = 500;
/** How often people hear about the open matches when something has changed, in milliseconds. */
const BOARD = 500;

/** What a new room plays. */
interface What { map: MapId; bots: Bite; /** The room looks whether people can play this there, whatever strangers send. */ mode?: Mode }
const USUAL: What = { map: 'canyon', bots: 'carnage' };

/** Where somebody's connection is. */
interface Seat { room: Room; token: string; /** Their address. */ from: string; /** What they were last told about the open matches. */ board: string }

const letters = (): string => Array.from(crypto.getRandomValues(new Uint32Array(6)), (n) => LETTERS[n % LETTERS.length]).join('');
const secret = (): string => Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) => n.toString(16).padStart(2, '0')).join('');

/**
 * Everybody who is online. People come with a party, which has a code and starts in a room of its own. The party can race
 * there, or go to an open match, where it meets other parties. It always moves as a whole, so a code leads to the people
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
    const what = { map: isMap(ask.map) ? ask.map : 'canyon', bots: isBite(ask.bots) ? ask.bots : 'carnage', mode: ask.mode } as const;
    const party = code || this.fresh();
    // The first one who comes with a code opens the party, and the others find it there. So people can agree on a code
    // of their own, and both the parties and their matches come back after the server has restarted.
    const room = this.where(party) ?? this.back(ask.match, what, from) ?? this.open(party, what, from);
    const token = room?.join(send, ask.kind, ask.token, secret, ask.name, ask.gear, party, ask.face);
    if (!room || !token) return 'full';
    this.seats.set(send, { room, token, from, board: '' });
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
    if (data.t === 'find' || data.t === 'enter' || data.t === 'apart') return this.travel(send, seat, data);
    this.safely(room, () => room.hear(token, data, send));
    if (data.t !== 'leave') return;
    this.seats.delete(send);
    if (!room.size) this.shut(room);
  }

  private travel(send: Send, { room, token, from }: Seat, ask: Extract<Ask, { t: 'find' | 'enter' | 'apart' }>): void {
    const party = room.partyOf(token);
    if (!party || room.open !== (ask.t === 'apart')) return;
    const sorry = (why: 'gone' | 'full' | 'racing'): void => send(JSON.stringify({ t: 'sorry', why } satisfies Tell));
    const people = room.free(party);
    if (!people) return sorry('racing');
    let to: Room | null | undefined;
    if (ask.t === 'apart') to = this.open(party, USUAL, from);
    else if (ask.t === 'enter') {
      to = this.rooms.get(ask.match);
      if (!to?.open) return sorry('gone');
      if (to.size + people.length > PEOPLE) return sorry('full');
    } else to = this.best(room, people.length, ask.any === true) ?? this.open(`*${letters()}`, USUAL, from);
    if (!to) return sorry('full');
    if (!to.size) {
      to.like(room);
      if (ask.t === 'find' && ask.any === true) to.play(anything());
    }
    room.release(people);
    to.take(people);
    for (const p of people) {
      const seat = p.send && this.seats.get(p.send);
      if (seat) Object.assign(seat, { room: to, board: '' });
    }
    // The empty places go to bots, so there is no need to wait until more people come.
    if (ask.t === 'find') to.hear(token, { t: 'go' });
    if (!room.size) this.shut(room);
  }

  /**
   * The open match that suits a party best. It has to play what they picked, unless they take anything, so one that still votes will not do. One that has not
   * started goes first, then the one with the most people, and then the one on the map that they picked.
   * A race that is nearly over does not count, because a new match starts sooner than the next race there.
   */
  private best(from: Room, people: number, any: boolean): Room | undefined {
    const worth = (o: Open): number => (o.racing ? 0 : 50) + o.people + (o.map === from.map ? 0.5 : 0);
    const all = this.matches().filter((o) => (any || (o.mode === from.mode && !o.voting)) && o.people + people <= PEOPLE && (o.late || !o.racing)).sort((a, b) => worth(b) - worth(a));
    return all[0] && this.rooms.get(all[0].match);
  }

  private matches(): Open[] {
    return [...this.rooms.values()].flatMap((r) => r.about() ?? []);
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
  private open(code: string, { map, bots, mode }: What, owner: string): Room | null {
    const own = (r: Room): boolean => this.owners.get(r) === owner;
    const crowded = (): boolean => [...this.rooms.values()].filter(own).length >= PER_ADDRESS.rooms;
    const full = (): boolean => this.rooms.size >= ROOMS;
    if (crowded()) this.evict(own);
    if (full()) this.evict(() => true);
    if (crowded() || full()) return null;
    const room: Room = new Room(code, map, this.now, bots, code.startsWith('*'), () => {
      const on = [...this.rooms.values()].filter((r) => r.racing);
      return on.length < this.limits.races && on.filter(own).length < Math.min(PER_ADDRESS.races, Math.ceil(this.limits.races * PER_ADDRESS.part));
    }, mode);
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
    this.post(now);
  }

  /** Tells everybody who is not in a match which ones there are. */
  private post(now: number): void {
    // Those that have not started come first, and then those that people can still jump into.
    const rank = (o: Open): number => (o.racing ? (o.late ? 1 : 2) : 0);
    const list = this.matches().filter((o) => o.people < PEOPLE).sort((a, b) => rank(a) - rank(b)).slice(0, SHOWN);
    const online = this.seats.size;
    // The time that is left changes all the time, but the moment at which it runs out does not.
    const board = JSON.stringify([online, list.map((o) => ({ ...o, left: o.left === null ? null : Math.round((now + o.left) / 1000) }))]);
    const said = JSON.stringify({ t: 'open', list, online } satisfies Tell);
    for (const [send, seat] of this.seats) {
      if (seat.room.open || seat.board === board) continue;
      seat.board = board;
      send(said);
    }
  }
}
export const isJoin = (ask: Ask): ask is Join => ask.t === 'join' && isKind(ask.kind) && (ask.code == null || typeof ask.code === 'string');
