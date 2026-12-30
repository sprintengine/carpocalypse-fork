import { Link } from '../src/net/link';
import { Hall, isJoin, type Limits } from '../src/net/hall';
import type { Room, Send } from '../src/net/room';
import type { Ask } from '../src/net/wire';
import type { Bite } from '../src/sim/cast';
import type { Gear } from '../src/sim/gear';
import type { MapId, Mode } from '../src/sim/maps';
import { seatedOf } from '../src/sim/seated';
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

/** A network, a server and a clock that exist only in the test. The real `Link` and `Hall` talk to each other over it. */
export class Network {
  now = 10_000;
  /** What the bots have learned, where a test wants them to. */
  readonly limits: Limits = { races: 20 };
  readonly hall = new Hall(() => this.now, this.limits);
  readonly rooms: Map<string, Room> = this.hall.rooms;
  readonly friends: Friend[] = [];
  private readonly todo: { at: number; n: number; run: () => void }[] = [];
  private n = 0;
  readonly rand = rng(7);
  /** The pings throw dice of their own. Nothing in a race depends on them, so they must not change how one goes, or a test that needs a certain race finds another. */
  readonly aside = rng(8);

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
      if (this.now % 8 === 0) this.hall.tick();
      if (this.now % 16 === 0) {
        for (const f of this.friends) f.frame();
        each();
      }
    }
  }
}

/** Friends who have met in one room and are racing. The first one opened it. */
export function racing(qualities: Quality[], map: MapId = 'canyon', bots?: Bite, mode?: Mode, riders: [VehicleKind, Gear][] = []): { net: Network; friends: Friend[] } {
  const net = new Network();
  const kinds: VehicleKind[] = ['jeep', 'bike', 'truck', 'buggy'];
  const friends = qualities.map((q, i) => new Friend(net, q, riders[i]?.[0] ?? kinds[i % 4], map, bots, mode, riders[i]?.[1]));
  friends[0].link.open();
  net.run(1);
  for (const f of friends.slice(1)) f.link.open(friends[0].link.lobby!.code);
  net.run(2);
  for (const f of friends) f.link.ready();
  net.run(friends.length > 1 ? 6 : 1);
  // The countdown before a round of a heist is its own. In every other game this skips the first 2.5 of its 6 seconds.
  if (mode !== 'heist') net.run(2.5);
  return { net, friends };
}

/** Where somebody's screen shows a racer, and how far apart two places are on the ground. */
export const place = (f: Friend, id: number): { x: number; y: number; z: number } => ({ ...f.race!.racers[id].vehicle.pos });
export const gap = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.hypot(a.x - b.x, a.z - b.z);

/** One browser in that network. */
export class Friend {
  race: Race | null = null;
  you = 0;
  ended = 0;
  starts = 0;
  no = '';
  /** The names of the people, as this page knows them. */
  called: string[] = [];
  awards = 0;
  readonly link: Link;
  /** Nothing gets through, and nobody is told. */
  dead = false;
  /** The page is hidden, so it draws nothing. */
  hidden = false;
  readonly kept = new Map<string, string>();
  readonly sockets: FakeSocket[] = [];
  /** Drives for them before every step, where a test does not want the bot to do it. */
  thumbs: ((r: Racer) => void) | null = null;
  /** Whether they touch anything at the moment. Without it nobody looks at that, and with it the page puts a bot there when they do not. */
  busy: (() => boolean) | null = null;
  private acc = 0;

  constructor(readonly net: Network, public quality: Quality, kind: VehicleKind = 'jeep', map: MapId = 'canyon', bots?: Bite, mode?: Mode, gear: Gear = {}) {
    net.friends.push(this);
    this.link = new Link(kind, map, {
      now: () => net.now,
      after: (ms, run) => net.later(ms, run),
      dial: () => new FakeSocket(this) as unknown as WebSocket,
      kept: { getItem: (k) => this.kept.get(k) ?? null, setItem: (k, v) => void this.kept.set(k, v), removeItem: (k) => void this.kept.delete(k) },
    }, '', gear, bots, undefined, mode);
    this.link.onStart = (seed, kinds, you, id, names, gears, bots, _late, _faces, _fuel, plays, fits, sides, harm) => {
      this.starts++;
      this.called = names;
      if (!this.race || this.seed !== seed) {
        this.race?.dispose();
        this.race = new Race(trackOf(id), kinds, seed, undefined, undefined, bots, plays, sides, gears);
      }
      this.race.harm = harm === 'full';
      this.race.fells = harm !== 'off';
      fits.forEach((fit, id) => this.race!.equip(id, fit, true));
      this.seed = seed;
      this.you = you;
      this.link.follow(this.race, you);
      // Their thumbs drive as well as a bot.
      this.race.racers[you].bot = true;
    };
    this.link.onLate = (id, name) => (this.called[id] = name);
    this.link.onAwards = () => this.awards++;
    this.link.onEnd = () => this.ended++;
    this.link.onNo = (why) => (this.no = why);
  }
  private seed = 0;

  frame(): void {
    if (!this.race || this.hidden) return;
    const me = this.race.racers[this.you];
    me.bot = !this.thumbs;
    const nap = this.busy && seatedOf(this.race)?.nap;
    if (nap) nap.tick(this.busy!());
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
  private carry(way: 'up' | 'down', run: () => void, trips = 1, rand = this.friend.net.rand): void {
    const { net, quality: q, dead } = this.friend;
    if (dead) return;
    const lost = rand() < q.loss ? 200 + 2 * q.delay : 0;
    this.due[way] = Math.max(this.due[way], net.now + q.delay * trips + rand() * q.jitter + lost);
    net.later(this.due[way] - net.now, () => this.friend.dead || run());
  }

  private readonly answer: Send = (data) => {
    if (!this.server) return;
    const copy = typeof data === 'string' ? data : data.slice().buffer;
    this.carry('down', () => this.readyState === OPEN && this.onmessage({ data: copy }), 1, typeof data === 'string' && data.startsWith('{"t":"pings"') ? this.friend.net.aside : undefined);
  };

  send(data: Data): void {
    if (this.readyState !== OPEN) return;
    const copy = typeof data === 'string' ? data : data.slice();
    this.carry('up', () => {
      const { hall } = this.friend.net;
      if (typeof copy !== 'string') return hall.hear(this.answer, copy);
      const ask = JSON.parse(copy) as Ask;
      if (ask.t !== 'join') return hall.hear(this.answer, ask);
      const why = isJoin(ask) && hall.join(this.answer, ask, 'here');
      if (why) this.answer(JSON.stringify({ t: 'no', why }));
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
    this.friend.net.hall.lost(this.answer);
  }
}
