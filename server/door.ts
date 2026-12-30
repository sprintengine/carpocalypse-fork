import type { IncomingMessage, Server } from 'node:http';
import { WebSocketServer } from 'ws';
import { Hall, isJoin, type Limits } from '../src/net/hall';
import type { Send } from '../src/net/room';
import type { Ask, Tell } from '../src/net/wire';

export interface Doorway extends Limits {
  /** The header in which the proxy in front of this server says who is calling. Leave it out when there is no proxy. */
  proxy?: string;
}

/** A whole family can sit behind one address, and so can a school. */
const PER_ADDRESS = 60;
const SOCKETS = 400;
/** How long a new connection may stay silent. */
const SHY = 15_000;
/** A page that somebody left open in a room would keep the server awake, and that can cost money. */
const IDLE = 30 * 60_000;
/** Messages per second. A browser sends up to 60 while it races. The bucket holds a few seconds of that, for after a hold-up. */
const RATE = 100;
const BUCKET = 600;

/** Lets people in from the internet. */
export class Door {
  readonly hall: Hall;
  private readonly callers = new Map<string, number>();
  private readonly sockets: WebSocketServer;

  constructor(web: Server, private readonly limits: Doorway) {
    this.hall = new Hall(() => performance.now(), limits);
    this.sockets = new WebSocketServer({
      server: web, path: '/ws', maxPayload: 2048,
      verifyClient: ({ req }: { req: IncomingMessage }, answer: (ok: boolean, status?: number) => void) =>
        this.sockets.clients.size < SOCKETS && (this.callers.get(this.caller(req)) ?? 0) < PER_ADDRESS ? answer(true) : answer(false, 429),
    });
    this.sockets.on('connection', (ws, req) => {
      const from = this.caller(req);
      this.callers.set(from, (this.callers.get(from) ?? 0) + 1);
      /** Whether they have joined a party. Before that they can do nothing else, and after they have left it neither. */
      let inside = false;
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
      const shy = setTimeout(() => inside || ws.terminate(), SHY);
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
        this.hall.lost(send);
      });
      ws.on('message', (data, binary) => {
        const now = performance.now();
        bucket = Math.min(BUCKET, bucket + ((now - filledAt) / 1000) * RATE) - 1;
        filledAt = now;
        if (bucket < 0) return ws.terminate();
        if (binary) {
          busyAt = now;
          this.hall.hear(send, data as Buffer);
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
        try {
          if (ask.t !== 'join') return this.hall.hear(send, ask);
          if (inside || ws.readyState !== ws.OPEN || !isJoin(ask)) return;
          const why = this.hall.join(send, ask, from);
          if (why) return no(why);
          inside = true;
        } catch (e) {
          // Nothing that one caller sends may stop the server for the others.
          console.error('A message broke something', e);
          ws.terminate();
        }
      });
    });
  }

  private caller(req: IncomingMessage): string {
    const { proxy } = this.limits;
    return String((proxy && req.headers[proxy]) || req.socket.remoteAddress);
  }

  tick(): void {
    this.hall.tick();
  }

  /** Tells every browser to come back in a moment, for when the server is about to stop. */
  close(): void {
    for (const ws of this.sockets.clients) ws.close(1012);
  }
}
