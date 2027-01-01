import type { Bite } from '../sim/cast';
import type { Fit, Fits, Spare } from '../sim/addons';
import { swapped } from '../sim/pit';
import type { Gear } from '../sim/gear';
import type { Harm } from '../sim/harm';
import type { MapId, Mode } from '../sim/maps';
import type { Choice } from './ballot';
import { racing } from '../sim/out';
import type { Race, Racer } from '../sim/race';
import type { Award } from '../sim/style';
import { PACE, type VehicleKind } from '../sim/vehicle';
import type { Face } from './faces';
import { MAX_AGE, readNews, writeMine, type Ask, type News, type Tell, type Watching } from './wire';

type Lobby = Extract<Tell, { t: 'room' }>;
export type No = Extract<Tell, { t: 'no' }>['why'] | 'offline';

const OPEN = 1;
/** This page answers each news with where it is, so it sends as often as the server does. Without news it still sends this often, in milliseconds. */
const SEND_EVERY = 45;
/** A fast screen draws more often than the server can use. */
const SEND_LEAST = 12;
/** How long the delay and the clock of the race take to follow the news, in milliseconds. */
const SETTLE = { delay: 650, clock: 1300 };
/** After this long without news, the bots drive themselves here until the server is back. */
const SILENCE = 1200;
/** News that is older than this when a frame gets to it was left over from before the page slept. */
const OLD = 500;
/** After this long without news, the special moves that others have used meanwhile are over, so they are not shown any more. */
const PAST = 1000;
/** The display of the connection looks back this far. */
const RECENT = 10_000;
/** How many seconds without a word from the server mean that the connection is dead, even if the browser has not noticed. */
const DEAD = 4;
/** The same while a connection is being made. The first one may have to wait for the server to start. */
const DIALLING = 5;
const FIRST = 40;
/** How often to try again before giving up: a few times to get in, and for about two minutes to get back. */
const TRIES = { first: 4, back: 40 };

/** What a link needs from the browser. A test brings its own. */
export interface Surroundings {
  now: () => number;
  after: (ms: number, run: () => void) => void;
  dial: () => WebSocket;
  kept: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}
const browser = (): Surroundings => ({
  now: () => performance.now(),
  after: (ms, run) => void setTimeout(run, ms),
  dial: () => new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`),
  kept: sessionStorage,
});

/** This browser's connection to its party, and to the match that the party is in. */
export class Link {
  lobby: Lobby | null = null;
  /** What the party has picked for its own room, for when it comes back there from an open match. */
  private own: { plan: Choice[]; turn: number; bots: Bite; harm: Harm } | null = null;
  onRoom: (l: Lobby) => void = () => {};
  /** `late` are the people who have taken over a bot since the start. */
  onStart: (seed: number, kinds: VehicleKind[], you: number, map: MapId, names: string[], gears: Gear[], bots: Bite, late: number[], faces: string[], fuel: number, mode: Mode, fits: Fit[], sides: number[], harm: Harm) => void = () => {};
  /** These fences are down. */
  onFences: (broken: number[]) => void = () => {};
  onAwards: (awards: Award[]) => void = () => {};
  /** A bot has lost its temper with somebody. */
  onRage: (id: number, at: number) => void = () => {};
  /** Somebody has taken over a bot. */
  onLate: (id: number, name: string, face: string, fit: Fit) => void = () => {};
  /** How many people are in open matches. */
  onPlaying: (people: number) => void = () => {};
  /** The party could not go to the match that it wanted. */
  onSorry: (why: 'full' | 'racing') => void = () => {};
  /** The server has stopped running this race. */
  onEnd: () => void = () => {};
  onNo: (why: No) => void = () => {};
  /** The connection is gone, and this keeps trying to get it back. `onRoom` says that it is back. */
  onLost: () => void = () => {};
  private ws: WebSocket | null = null;
  private wanted = false;
  private code: string | undefined;
  private tries = 0;
  private race: Race | null = null;
  private you = 0;
  /** The race that the server has started last, and the one that this page has gone back from. */
  private seed: number | null = null;
  private left: number | null = null;
  /** The spell of driving that this page has caught up with. A fresh page has to hear from the server first. */
  private spell: number | null = null;
  private delay = 60;
  private sentAt = 0;
  /** News has come since this page last sent anything. */
  private answer = false;
  private newsAt = 0;
  /** How long a message takes to the server and back, in milliseconds, and the longest waits for news of the last seconds. */
  private trip: number | null = null;
  private gaps: { at: number; ms: number }[] = [];
  /** The same for the others in the race, as the server has told it last. */
  private pings = new Map<number, number | null | undefined>();
  /** The newest message about the race, until the next frame. */
  private latest: News | null = null;
  /** Who had just dropped a bomb in the last message, and when a frame last looked at the news. */
  private bombed: boolean[] = [];
  private lookedAt = 0;
  /** When the race here last took in some news. */
  private toldAt = 0;
  /** Seconds since the server last said anything. A page that sleeps does not count them. */
  private quiet = 0;
  private counting = false;

  /** `map`, `bots` and `mode` are what a new room starts with. */
  constructor(private kind: VehicleKind, private readonly map: MapId, private readonly at: Surroundings = browser(), private name = '', private gear: Gear = {}, private readonly bots: Bite = 'carnage', private face?: Face, private readonly mode?: Mode, private fits: Fits = {}, private readonly harm?: Harm) {}

  /** Makes a new party, or joins the one with this code. */
  open(code?: string): void {
    this.code = code;
    this.wanted = true;
    this.tries = 0;
    this.dial();
    if (!this.counting) this.count();
  }

  /** Looks once a second whether the server is still there. Phones often lose it without a word. */
  private count(): void {
    this.counting = this.wanted;
    if (!this.wanted) return;
    this.at.after(1000, () => this.count());
    this.quiet++;
    const open = this.ws?.readyState === OPEN;
    if (this.waiting || this.quiet <= (!this.lobby ? FIRST : open ? DEAD : DIALLING)) return;
    this.again();
  }

  /** The page is on the screen again, or the phone has found a network, so this is the moment to look. */
  wake(): void {
    if (!this.wanted || !this.lobby) return;
    this.tries = 0;
    if (this.ws?.readyState !== OPEN) this.dial();
    else this.quiet = Math.max(this.quiet, DEAD - 1);
  }

  /** The connection is of no use any more, so this makes another. */
  private again(): void {
    const old = this.ws;
    this.ws = null;
    old?.close();
    if (this.lobby) this.onLost();
    if (this.tries++ >= (this.lobby ? TRIES.back : TRIES.first)) return this.stop('offline');
    this.waiting = true;
    const n = ++this.wait;
    this.at.after(Math.min(3000, 300 * this.tries), () => this.wanted && this.waiting && n === this.wait && this.dial());
  }
  private waiting = false;
  private wait = 0;

  private dial(): void {
    this.waiting = false;
    this.quiet = 0;
    const old = this.ws;
    const ws = (this.ws = this.at.dial());
    old?.close();
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      // Whatever this page has said about watching may have got lost.
      this.watched = null;
      const token = (this.code && this.at.kept.getItem(`room-${this.code}`)) || undefined;
      this.ask({ t: 'join', code: this.code, match: this.lobby?.match ?? undefined, token, kind: this.kind, map: this.lobby?.map ?? this.map, mode: this.lobby?.mode ?? this.mode, bots: this.lobby?.bots ?? this.bots, harm: this.lobby?.harm ?? this.harm, ...(this.lobby?.match === null ? { plan: this.own?.plan, turn: this.own?.turn } : {}), name: this.name, gear: this.gear, fits: this.fits, face: this.face });
    };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      this.quiet = 0;
      if (typeof e.data === 'string') return this.told(JSON.parse(e.data) as Tell);
      // After a hold-up many of these arrive at once. Only the last one counts, or everybody would jump back first.
      const news = readNews(e.data as ArrayBuffer);
      const now = this.at.now();
      if (this.race) this.gaps.push({ at: now, ms: now - this.newsAt });
      this.newsAt = now;
      // But a bomb that one of the others told of must not get lost with it, unless the page sleeps and it is long gone.
      const old = this.newsAt - this.lookedAt < OLD ? this.latest : null;
      news.racers.forEach(({ moving }, i) => {
        const fresh = moving.bomb && !this.bombed[i];
        this.bombed[i] = moving.bomb;
        moving.bomb = fresh || !!old?.racers[i]?.moving.bomb;
      });
      this.latest = news;
    };
    ws.onclose = () => {
      if (ws === this.ws && this.wanted) this.again();
    };
  }

  private stop(why: No): void {
    this.shut();
    this.onNo(why);
  }

  private shut(): void {
    this.wanted = false;
    this.lobby = null;
    this.waiting = false;
    const { ws } = this;
    this.ws = null;
    ws?.close();
    this.free();
  }

  private told(m: Tell): void {
    if (m.t === 'room') {
      this.tries = 0;
      this.lobby = m;
      if (m.match === null) this.own = { plan: m.plan, turn: m.turn, bots: m.bots, harm: m.harm };
      this.code = m.code;
      if (!m.racing) this.left = null;
      this.kind = m.kinds[m.you];
      this.at.kept.setItem(`room-${m.code}`, m.token);
      this.onRoom(m);
    } else if (m.t === 'start') {
      if (this.seed !== m.seed) this.pitted = null;
      this.seed = m.seed;
      const own = m.fits[m.you];
      if (this.pitted && own?.pit === this.pitted) {
        // The connection was down when they were in the pit lane, so the server has not heard of it.
        m.fits[m.you] = swapped(own);
        this.ask({ t: 'pit', on: this.pitted });
      }
      // They went back while the connection was down, so the server has not heard of it.
      if (m.seed === this.left) return this.ask({ t: 'back', seed: m.seed });
      this.onStart(m.seed, m.kinds, m.you, m.map, m.names, m.gears, m.bots, m.late, m.faces, m.fuel, m.mode, m.fits, m.sides, m.harm);
    } else if (m.t === 'now') {
      if (!this.race) return;
      // This already counts the bombs of all the messages before it.
      for (const r of this.latest?.racers ?? []) r.moving.bomb = false;
      const here = this.race.bombs.list.map((b) => b.id);
      this.race.resume(this.you, m, (b) => b.owner === this.you && (this.bombs.get(b.id) ?? Infinity) > m.stamp);
      for (const b of this.race.bombs.list) if (!here.includes(b.id)) this.bombs.set(b.id, 0);
      this.onFences(m.broken);
    } else if (m.t === 'late') {
      this.onLate(m.id, m.name, m.face, m.fit);
    } else if (m.t === 'fit') {
      // The server knows about it, so it never has to hear of it again.
      if (m.id === this.you) this.pitted = null;
      this.race?.equip(m.id, m.fit, true);
    } else if (m.t === 'pings') {
      this.pings = new Map(m.pings.map(([id, ms]) => [id, ms === -1 ? undefined : ms]));
    } else if (m.t === 'playing') {
      this.onPlaying(m.people);
    } else if (m.t === 'sorry') {
      this.onSorry(m.why);
    } else if (m.t === 'awards') {
      this.onAwards(m.awards);
    } else if (m.t === 'leaps') {
      for (const [id, leap] of m.leaps) this.race?.leaps.set(id, leap);
    } else if (m.t === 'rage') {
      this.onRage(m.id, m.at);
    } else if (m.t === 'end') {
      const { race } = this;
      // A page that is hidden takes in no news, but the last one says who was where at the end. After this none will come.
      if (this.latest) this.news(this.latest);
      this.latest = null;
      this.free();
      // Whoever only watches has nobody to wait for any more. The others drive on alone if they like, as after a race.
      if (race?.rules && !race.contest && !racing(race.racers[this.you])) race.close();
      this.onEnd();
    } else if (m.t === 'no') {
      this.stop(m.why);
    }
  }

  private ask(m: Ask): void {
    if (this.ws?.readyState === OPEN) this.ws.send(JSON.stringify(m));
  }

  /** What the pit lane has fitted for this player, until the server says that it knows. */
  private pitted: Spare | null = null;
  /** Says that this player has been through the pit lane, and what they have got there. */
  pit(on: Spare): void {
    this.pitted = on;
    this.ask({ t: 'pit', on });
  }

  pick(kind: VehicleKind): void {
    this.kind = kind;
    this.ask({ t: 'kind', kind });
  }

  call(name: string): void {
    this.name = name;
    this.ask({ t: 'name', name });
  }

  show(face: Face): void {
    this.face = face;
    this.ask({ t: 'face', face });
  }

  wear(gear: Gear, fits: Fits = {}): void {
    Object.assign(this, { gear, fits });
    this.ask({ t: 'gear', gear, fits });
  }

  pickBots(bots: Bite): void {
    this.ask({ t: 'bots', bots });
  }

  /** What crashes do, for everybody in the party. */
  pickHarm(harm: Harm): void {
    this.ask({ t: 'harm', harm });
  }

  /** Puts another game behind the ones that the party plays. */
  add({ map, mode }: Choice): void {
    this.ask({ t: 'add', map, mode });
  }

  /** Puts a game in the place of number `n`. */
  swap(n: number, was: Choice, { map, mode }: Choice): void {
    this.ask({ t: 'swap', n, was, map, mode });
  }

  cut(n: number, was: Choice): void {
    this.ask({ t: 'cut', n, was });
  }

  /** Votes for what to play next. */
  vote(n: number): void {
    this.ask({ t: 'vote', n });
  }

  go(): void {
    this.ask({ t: 'go' });
  }

  ready(on = true): void {
    this.ask({ t: 'ready', on });
  }

  /** Keeps the party from starting while this player changes something. */
  hold(on: boolean): void {
    this.ask({ t: 'hold', on });
  }

  /** Whether this player watches the rest of the race. Call it as often as you like, because the server only hears of it when it changes. */
  watch(how: Watching): void {
    if (how === this.watched || !this.race || this.ws?.readyState !== OPEN) return;
    this.watched = how;
    this.ask({ t: 'watch', how });
  }
  private watched: Watching | null = null;

  /** Takes the party to an open match, or opens one. */
  find(): void {
    this.ask({ t: 'find' });
  }

  /** Takes the party out of the match, back to a room of its own. */
  apart(): void {
    this.ask({ t: 'apart', ...this.own });
  }

  /** Takes over a bot in the race that is on. */
  jump(): void {
    this.left = null;
    this.ask({ t: 'jump' });
  }

  /** Back from the race to the room. */
  back(): void {
    this.race = null;
    this.left = this.seed;
    this.pitted = null;
    this.ask({ t: 'back', seed: this.seed ?? undefined });
  }

  leave(): void {
    this.ask({ t: 'leave' });
    if (this.code) this.at.kept.removeItem(`room-${this.code}`);
    this.race = null;
    this.shut();
  }

  /** The stamp of the first message after each bomb was dropped. */
  private readonly bombs = new Map<number, number>();

  /** Whether this page is in the race that the room is running. */
  get following(): boolean {
    return !!this.race;
  }

  /** How good the connection is during a race, in milliseconds: there and back, and the longest wait for news in the last ten seconds. */
  get quality(): { ping: number; gap: number } | null {
    if (!this.race || this.trip === null) return null;
    const now = this.at.now();
    this.gaps = this.gaps.filter((g) => now - g.at < RECENT);
    return { ping: Math.round(this.trip), gap: Math.round(Math.max(now - this.newsAt, ...this.gaps.map((g) => g.ms))) };
  }

  /**
   * How long a message takes to somebody in the race and back, in milliseconds. It is null while their connection is gone or has gone quiet,
   * and undefined for bots and while nobody knows it yet.
   */
  pingOf(id: number): number | null | undefined {
    if (!this.race) return undefined;
    const quiet = this.at.now() - this.newsAt > SILENCE;
    if (id === this.you) return quiet ? null : this.trip === null ? undefined : Math.round(this.trip);
    // Without news nobody knows how the others are.
    return quiet ? undefined : this.pings.get(id);
  }

  /** Whether the server drives this racer for nobody. It is false until the server has said who is there. */
  isBot(id: number): boolean {
    return this.pings.size > 0 && !this.pings.has(id);
  }

  /** Follows the server in this race from now on. */
  follow(race: Race, you: number): void {
    // After a short break this page still has the wheel.
    if (race !== this.race) {
      this.watched = null;
      this.spell = null;
      this.bombs.clear();
      this.pings.clear();
    }
    this.race = race;
    this.you = you;
    this.latest = null;
    this.gaps = [];
    this.bombed = [];
    this.newsAt = this.at.now();
    race.judge = false;
    race.sealed = null;
    for (const r of race.racers) r.remote = r.id !== you;
    race.racers[you].bot = false;
  }

  /** The race goes on here without the server. */
  private free(): void {
    if (!this.race) return;
    this.race.judge = true;
    this.race.sealed = new Set(this.race.leaps.keys());
    this.release(this.race);
    this.race = null;
  }

  private release(race: Race): void {
    for (const r of race.racers) {
      if (!r.remote) continue;
      r.remote = false;
      r.bot = true;
      r.behind = null;
      r.far = -Infinity;
    }
  }

  private news(n: News): void {
    const { race } = this;
    if (!race || n.racers.length !== race.racers.length) return;
    const now = this.newsAt;
    // However often news comes, everything settles equally fast.
    const since = Math.min(66, now - this.toldAt);
    if (n.stamp) {
      const trip = (now >>> 0) - n.stamp - n.held;
      if (trip >= 0 && trip < 3000) {
        const part = since / SETTLE.delay;
        this.delay += (trip / 2 - this.delay) * part;
        this.trip = this.trip === null ? trip : this.trip + (trip - this.trip) * part;
      }
    }
    const off = n.time + (this.delay / 1000) * PACE - race.time;
    race.time += Math.abs(off) > 0.3 * PACE ? off : off * (since / SETTLE.clock);
    // Messages do not arrive evenly, so the age comes from the time that the server wrote on this one. Guessing it from
    // the usual delay makes everybody speed up and slow down with each message.
    const age = Math.min(MAX_AGE * PACE, Math.max(0, race.time - n.time));
    if (n.match) race.flags?.hear(n.match);
    if (n.hold) race.hill?.hear(n.hold);
    if (n.outbreak) race.infected?.hear(n.outbreak);
    if (n.said) race.rules?.heed(n.said);
    if (race.calamity) race.calamity.since = n.calamity;
    // Nobody is on a road on an arena.
    const net = race.contest ? undefined : race.track.net;
    // On a map with ways the road has to be found again as well.
    const jump = (r: Racer, s: News['racers'][number]): void => {
      if (race.contest) return;
      const { x, y, z } = s.moving.pos;
      r.s = race.track.placeOf(s.progress);
      if (net) r.route = race.track.locateOn(x, y, z, r.s, race.track.routes.find((q) => r.s >= q.s0 && r.s <= q.s1) ?? r.route).route;
    };
    // A page that has just come, or was hidden for a while, knows nothing of what they did before.
    const fresh = this.spell === null || now - this.toldAt > PAST;
    this.toldAt = now;
    const [first, same] = [this.spell === null, this.spell === n.spell];
    n.racers.forEach((s, i) => {
      const r = race.racers[i];
      r.holds = s.moving.holds;
      race.pickups?.refill(r, s.moving, i === this.you, n.spell !== this.spell);
      r.place = s.place;
      r.finishedAt = s.finishedAt;
      r.outAt = s.outAt;
      if (i !== this.you) {
        if (fresh) race.moves.hear(r, s.moving.move, true);
        r.remote = true;
        if (Math.abs(race.track.apart(r.s, race.track.placeOf(s.progress))) > 40) jump(r, s);
        r.progress = s.progress;
        race.follow(r, s.moving, age);
      } else if (n.spell !== this.spell) {
        // The server drove for a while, so carry on from where it got to.
        this.spell = n.spell;
        r.progress = s.progress;
        r.falls = s.moving.falls;
        race.rules?.taken(r);
        // The place on the lap has to match, or the way there would be counted as well.
        jump(r, s);
        r.burn = 0;
        r.wait = 0;
        race.follow(r, s.moving, 0, true);
      }
    });
    race.bounty?.hear(n.racers.map((s) => s.hunted), fresh);
    // The race may be closed after this, and then no step puts them in order.
    race.line();
    // After a bot has driven for them, the server knows whether any gold is left. A page that has just come has not taken anything.
    if (n.pickups) race.pickups?.hear(n.pickups, fresh, !first && (same || race.racers[this.you].gold > 0));
  }

  /** Call this once per frame during a race. */
  tick(): void {
    const { race } = this;
    if (!race) return;
    const now = this.at.now();
    const { latest } = this;
    this.latest = null;
    if (latest) this.answer = true;
    this.lookedAt = now;
    if (latest && now - this.newsAt < OLD) this.news(latest);
    if (now - this.newsAt > SILENCE) this.release(race);
    if (this.spell === null || now - this.sentAt < (this.answer ? SEND_LEAST : SEND_EVERY) || this.ws?.readyState !== OPEN) return;
    this.sentAt = now;
    this.answer = false;
    for (const b of race.bombs.list) if (!this.bombs.has(b.id)) this.bombs.set(b.id, now >>> 0);
    this.ws.send(writeMine(race.racers[this.you], this.spell, now, this.delay, race.rules?.still(race.racers[this.you])) as Uint8Array<ArrayBuffer>);
  }
}
