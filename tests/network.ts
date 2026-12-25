import { Link } from '../src/net/link';
import { Room, type Send } from '../src/net/room';
import type { Ask } from '../src/net/wire';
import type { MapId, Mode } from '../src/sim/maps';
import { trackOf } from '../src/sim/maps';
import { rng } from '../src/sim/noise';
import { DT, Race, type Racer } from '../src/sim/race';
import { PACE, type VehicleKind } from '../src/sim/vehicle';

/** How bad a connection is, in milliseconds. A lost packet holds up everything behind it, because WebSockets keep the order. */
export interface Quality { delay: number; jitter: number; loss: number }
export const HOME: Quality = { delay: 20, jitter: 6, loss: 0 };
export const WIFI: Quality = { delay: 35, jitter: 25, loss: 0.01 };
export const MOBILE: Quality = { delay: 70, jitter: 50, loss: 0.03 };

type Data = string | Uint8Array;
const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 3;

/** A network, a server and a clock that exist only in the test. The real `Link` and `Room` talk to each other over it. */
export class Network {
  now = 10_000;
  readonly rooms = new Map<string, Room>();
  readonly friends: Friend[] = [];
  private readonly todo: { at: number; n: number; run: () => void }[] = [];
  private n = 0;
  readonly rand = rng(7);

  /** Runs something later, in the order of the clock. */
  later(ms: number, run: () => void): void {
    this.todo.push({ at: this.now + ms, n: ++this.n, run });
  }

  /** Lets time pass in steps of 4 ms. Every friend draws a frame each 16 ms. */
  run(seconds: number, each: () => void = () => {}): void {
    for (const end = this.now + seconds * 1000; this.now < end;) {
      this.now += 4;
      for (;;) {
        let next = -1;
        this.todo.forEach((t, i) => {
          if (t.at <= this.now && (next < 0 || t.at < this.todo[next].at || (t.at === this.todo[next].at && t.n < this.todo[next].n))) next = i;
        });
        if (next < 0) break;
        this.todo.splice(next, 1)[0].run();
      }
      if (this.now % 8 === 0) for (const r of this.rooms.values()) r.tick();
      if (this.now % 16 === 0) {
        for (const f of this.friends) f.frame();
        each();
      }
    }
  }

  room(code: string | undefined, token: string | undefined, map: MapId, mode?: Mode): Room | null {
    const old = code && this.rooms.get(code);
    if (old || (code && !token)) return old || null;
    const room = new Room(code ?? `ROOM${this.rooms.size}`, map, () => this.now, mode);
    this.rooms.set(room.code, room);
    return room;
  }
}

/** Friends who have met in one room and are racing. The first one opened it. */
export function racing(qualities: Quality[], map: MapId = 'canyon', mode?: Mode): { net: Network; friends: Friend[] } {
  const net = new Network();
  const kinds: VehicleKind[] = ['jeep', 'bike', 'truck', 'buggy'];
  const friends = qualities.map((q, i) => new Friend(net, q, kinds[i % 4], map, mode));
  friends[0].link.open();
  net.run(1);
  for (const f of friends.slice(1)) f.link.open(friends[0].link.lobby!.code);
  net.run(2);
  friends[0].link.go();
  net.run(1);
  for (const f of friends) f.link.ready();
  net.run(1);
  return { net, friends };
}

/** One browser in that network. */
export class Friend {
  race: Race | null = null;
  you = 0;
  ended = 0;
  starts = 0;
  no = '';
  readonly link: Link;
  /** Nothing gets through, and nobody is told. */
  dead = false;
  /** The page is hidden, so it draws nothing. */
  hidden = false;
  readonly kept = new Map<string, string>();
  readonly sockets: FakeSocket[] = [];
  /** Drives for them before every step, where a test does not want the bot to do it. */
  thumbs: ((r: Racer) => void) | null = null;
  private acc = 0;

  constructor(readonly net: Network, public quality: Quality, kind: VehicleKind = 'jeep', map: MapId = 'canyon', mode?: Mode) {
    net.friends.push(this);
    this.link = new Link(kind, map, {
      now: () => net.now,
      after: (ms, run) => net.later(ms, run),
      dial: () => new FakeSocket(this) as unknown as WebSocket,
      kept: { getItem: (k) => this.kept.get(k) ?? null, setItem: (k, v) => void this.kept.set(k, v), removeItem: (k) => void this.kept.delete(k) },
    }, undefined, undefined, mode);
    this.link.onStart = (seed, kinds, you, id, _names, _gears, plays) => {
      this.starts++;
      if (!this.race || this.seed !== seed) {
        this.race?.dispose();
        this.race = new Race(trackOf(id), kinds, seed, undefined, undefined, plays);
      }
      this.seed = seed;
      this.you = you;
      this.link.follow(this.race, you);
      // Their thumbs drive as well as a bot.
      this.race.racers[you].bot = true;
    };
    this.link.onEnd = () => this.ended++;
    this.link.onNo = (why) => (this.no = why);
  }
  private seed = 0;

  frame(): void {
    if (!this.race || this.hidden) return;
    const me = this.race.racers[this.you];
    me.bot = !this.thumbs;
    for (this.acc += 0.016 * PACE; this.acc >= DT; this.acc -= DT) {
      this.thumbs?.(me);
      this.race.step();
    }
    this.race.events = [];
    this.link.tick();
  }

  /** The connection breaks, and the browser notices. */
  cut(): void {
    this.sockets.at(-1)?.drop();
  }
}

class FakeSocket {
  readyState = CONNECTING;
  binaryType = '';
  onopen: () => void = () => {};
  onmessage: (e: { data: unknown }) => void = () => {};
  onclose: () => void = () => {};
  private readonly due = { up: 0, down: 0 };
  private room: Room | null = null;
  private token = '';
  private server = true;

  constructor(private readonly friend: Friend) {
    friend.sockets.push(this);
    this.carry('down', () => {
      if (this.readyState !== CONNECTING) return;
      this.readyState = OPEN;
      this.onopen();
    }, 3);
  }

  /** Takes something across, in order. */
  private carry(way: 'up' | 'down', run: () => void, trips = 1): void {
    const { net, quality: q, dead } = this.friend;
    if (dead) return;
    const lost = net.rand() < q.loss ? 200 + 2 * q.delay : 0;
    this.due[way] = Math.max(this.due[way], net.now + q.delay * trips + net.rand() * q.jitter + lost);
    net.later(this.due[way] - net.now, () => this.friend.dead || run());
  }

  private readonly answer: Send = (data) => {
    if (!this.server) return;
    const copy = typeof data === 'string' ? data : data.slice().buffer;
    this.carry('down', () => this.readyState === OPEN && this.onmessage({ data: copy }));
  };

  send(data: Data): void {
    if (this.readyState !== OPEN) return;
    const copy = typeof data === 'string' ? data : data.slice();
    this.carry('up', () => {
      if (typeof copy !== 'string') return this.room?.hear(this.token, copy, this.answer);
      const ask = JSON.parse(copy) as Ask;
      if (ask.t !== 'join') return this.room?.hear(this.token, ask, this.answer);
      const { net } = this.friend;
      const room = net.room(ask.code, ask.token, ask.map ?? 'canyon', ask.mode);
      const token = room?.join(this.answer, ask.kind, ask.token, () => `token${net.rand()}`, ask.name, ask.gear);
      if (!room || !token) return this.answer(JSON.stringify({ t: 'no', why: room ? 'full' : 'gone' }));
      [this.room, this.token] = [room, token];
    });
  }

  close(): void {
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    this.carry('up', () => this.gone());
    this.friend.net.later(1, () => this.onclose());
  }

  /** Both ends find out. */
  drop(): void {
    this.gone();
    if (this.readyState === CLOSED) return;
    this.readyState = CLOSED;
    this.friend.net.later(1, () => this.onclose());
  }

  private gone(): void {
    this.server = false;
    this.room?.lost(this.token, this.answer);
    this.room = null;
  }
}
