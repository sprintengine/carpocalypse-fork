import { randomBytes, randomInt } from 'node:crypto';
import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer } from 'ws';
import { Room, type Send } from '../src/net/room';
import { isKind, type Ask, type Tell } from '../src/net/wire';
import { isMap, type MapId } from '../src/sim/maps';

export interface Limits {
  /** How many games may run at once. */
  rooms: number;
  /** The header in which the proxy in front of this server says who is calling. Leave it out when there is no proxy. */
  proxy?: string;
}

/** A whole family can sit behind one address, and so can a school. */
const PER_ADDRESS = { sockets: 60, rooms: 6 };
const SOCKETS = 400;
/** How long a new connection may stay silent. */
const SHY = 15_000;
/** A page that somebody left open in a room would keep the server awake, and that can cost money. */
const IDLE = 30 * 60_000;
/** Messages per second. A browser sends 22 while it races. The bucket holds a few seconds of that, for after a hold-up. */
const RATE = 40;
const BUCKET = 300;

// No vowels, so that a code never spells anything, and no letters that look alike.
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
const CODE = new RegExp(`^[${LETTERS}]{6}$`);

/** Lets people in from the internet, and keeps the rooms. */
export class Door {
  readonly rooms = new Map<string, Room>();
  private readonly owners = new Map<Room, string>();
  private readonly callers = new Map<string, number>();
  private readonly sockets: WebSocketServer;

  constructor(web: Server, private readonly limits: Limits) {
    this.sockets = new WebSocketServer({
      server: web, path: '/ws', maxPayload: 1024,
      verifyClient: ({ req }: { req: IncomingMessage }, answer: (ok: boolean, status?: number) => void) =>
        this.sockets.clients.size < SOCKETS && (this.callers.get(this.caller(req)) ?? 0) < PER_ADDRESS.sockets ? answer(true) : answer(false, 429),
    });
    this.sockets.on('connection', (ws, req) => {
      const from = this.caller(req);
      this.callers.set(from, (this.callers.get(from) ?? 0) + 1);
      let room: Room | null = null;
      let token = '';
      let alive = true;
      let busyAt = performance.now();
      let bucket = BUCKET;
      let filledAt = busyAt;
      const send: Send = (data) => {
        // Old positions are worthless, so a slow connection skips some instead of falling behind.
        if (ws.readyState !== ws.OPEN || (typeof data !== 'string' && ws.bufferedAmount > 8000)) return;
        ws.send(data);
      };
      // Each try at a code needs a connection of its own, which makes guessing slow.
      const no = (why: 'gone' | 'full'): void => {
        send(JSON.stringify({ t: 'no', why } satisfies Tell));
        ws.close();
      };
      const shy = setTimeout(() => room || ws.terminate(), SHY);
      ws.on('pong', () => (alive = true));
      const beat = setInterval(() => {
        if (!alive) return ws.terminate();
        if (performance.now() - busyAt > IDLE) return no('gone');
        alive = false;
        ws.ping();
      }, 10_000);
      ws.on('error', () => ws.terminate());
      ws.on('close', () => {
        clearInterval(beat);
        clearTimeout(shy);
        const left = (this.callers.get(from) ?? 1) - 1;
        if (left) this.callers.set(from, left);
        else this.callers.delete(from);
        room?.lost(token, send);
      });
      ws.on('message', (data, binary) => {
        const now = performance.now();
        bucket = Math.min(BUCKET, bucket + ((now - filledAt) / 1000) * RATE) - 1;
        filledAt = now;
        if (bucket < 0) return ws.terminate();
        if (binary) {
          busyAt = now;
          if (room) this.safely(room, (r) => r.hear(token, data as Buffer, send));
          return;
        }
        let ask: Ask;
        try {
          ask = JSON.parse(String(data)) as Ask;
        } catch {
          return;
        }
        if (!ask || typeof ask !== 'object') return;
        busyAt = now;
        if (ask.t === 'join') {
          if (room || ws.readyState !== ws.OPEN || !isKind(ask.kind) || (ask.code && typeof ask.code !== 'string')) return;
          const code = ask.code?.toUpperCase();
          let found = code ? this.rooms.get(code) : undefined;
          // Whoever brings a token was in that room before, so the server has restarted since. The room opens again, and
          // the others find it there.
          if (code && !found && !(typeof ask.token === 'string' && CODE.test(code))) return no('gone');
          found ??= this.open(isMap(ask.map) ? ask.map : 'canyon', from, code) ?? undefined;
          if (!found) return no('full');
          const mine = found.join(send, ask.kind, ask.token, () => randomBytes(12).toString('hex'));
          if (!mine) return no('full');
          [room, token] = [found, mine];
        } else if (room) {
          this.safely(room, (r) => r.hear(token, ask, send));
          if (ask.t === 'leave') room = null;
        }
      });
    });
  }

  private caller(req: IncomingMessage): string {
    const { proxy } = this.limits;
    return String((proxy && req.headers[proxy]) || req.socket.remoteAddress);
  }

  /** Opens a room, in the place of an empty one if there are too many. */
  private open(map: MapId, owner: string, code?: string): Room | null {
    const own = (r: Room): boolean => this.owners.get(r) === owner;
    const crowded = (): boolean => [...this.rooms.values()].filter(own).length >= PER_ADDRESS.rooms;
    const full = (): boolean => this.rooms.size >= this.limits.rooms;
    if (crowded()) this.evict(own);
    if (full()) this.evict(() => true);
    return crowded() || full() ? null : this.make(map, owner, code);
  }

  private make(map: MapId, owner: string, code?: string): Room {
    while (!code || this.rooms.has(code)) code = Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    const room = new Room(code, map, () => performance.now());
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
    this.rooms.delete(room.code);
    this.owners.delete(room);
  }

  /** Whatever goes wrong in one room may not stop the races in the others. */
  private safely(room: Room, run: (r: Room) => void): void {
    try {
      run(room);
    } catch (e) {
      console.error(`Room ${room.code} broke`, e);
      try {
        room.end();
      } catch {
        this.shut(room);
      }
    }
  }

  tick(): void {
    for (const room of this.rooms.values()) {
      this.safely(room, (r) => r.tick());
      if (room.stale) this.shut(room);
    }
  }

  /** Tells every browser to come back in a moment, for when the server is about to stop. */
  close(): void {
    for (const ws of this.sockets.clients) ws.close(1012);
  }
}
