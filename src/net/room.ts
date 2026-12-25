import { DT, Race, type Racer } from '../sim/race';
import { isBite, type Bite } from '../sim/cast';
import { gearFrom, type Gear } from '../sim/gear';
import { isMap, mapAfter, trackOf, type MapId } from '../sim/maps';
import { PACE, type VehicleKind } from '../sim/vehicle';
import { address, BUILD, clean, isKind, MAX_AGE, PEOPLE, readMine, writeNews, type Ask, type Mine, type Tell } from './wire';

/** The way back to one browser. The room does not know what kind of connection it is. */
export type Send = (data: string | Uint8Array) => void;

interface Player {
  token: string;
  kind: VehicleKind;
  name: string;
  gear: Gear;
  /** They have picked their vehicle for the next race. */
  ready: boolean;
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
  /** Whether their last message said that they had just dropped a bomb. */
  bombed: boolean;
  /** How far this clock is ahead of theirs, counting the usual delay, in milliseconds. */
  ahead: number | null;
}

/** How long the server waits before it steers for somebody who has gone quiet. */
const QUIET = 1000;
/** Until this long, they carry on from where their own screen shows them. After it, they carry on from where the server got to. */
const GONE = 3000;
/** How long somebody whose connection was lost keeps their place on the start line. */
const PLACE = 20_000;
/** How long a room waits for people to come back. Whoever sends the code around from a phone leaves the game to do it. */
const EMPTY = 15 * 60_000;
const BEAT = 2000;
/** How long the race waits for somebody whose connection was lost. */
const GRACE = 20_000;
/** How long everybody has to pick a vehicle. */
const PICK = 20_000;
/** How long the results stay up before the next race starts by itself. */
const REST = 30_000;
/** After this many races in which nobody touched anything, the room waits for a press, because each race costs the server work. */
const ASLEEP = 2;
/** In steps of the race, of which there are 84 in a second. */
const NEWS_EVERY = 4;
const AWARDS_EVERY = 84;

/**
 * One group of friends with a game code. The room runs the whole race, with the bots, and decides the places.
 * Each person's own device drives their vehicle. The room has no server code, so it can run anywhere.
 */
export class Room {
  private readonly players: Player[] = [];
  private race: Race | null = null;
  private seed = 0;
  private acc = 0;
  private last = 0;
  private steps = 0;
  private overAt = Infinity;
  /** When the next race starts: a while after somebody has pressed Start, or after the end of the last race. */
  private goAt: number | null = null;
  /** Whether anybody has done anything since the last race ended, and how many races in a row went by without that. */
  private stirred = false;
  private idle = 0;
  private emptyAt: number;
  private beatAt = 0;

  constructor(readonly code: string, private map: MapId, private readonly now: () => number, private bots: Bite = 'carnage') {
    this.emptyAt = now();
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
    const gears = this.players.map((p) => p.gear);
    const ready = this.players.map((p) => p.ready);
    const left = this.goAt === null ? null : Math.max(0, this.goAt - this.now());
    this.players.forEach((p, you) => this.tell(p, { t: 'room', code: this.code, token: p.token, you, racing: !!this.race, kinds, names, gears, ready, left, map: this.map, bots: this.bots, build: BUILD }));
  }

  /** Lets somebody in, or back in when they bring the token that they were given before. Returns null when the room is full. */
  join(send: Send, kind: VehicleKind, token: string | undefined, fresh: () => string, name = '', gear?: Gear): string | null {
    let p = this.players.find((q) => q.token === token);
    if (!p) {
      if (this.players.length >= PEOPLE) return null;
      p = { token: fresh(), kind, name: '', gear: {}, ready: false, send, lostAt: 0, id: -1, spell: 255, heardAt: 0, stamp: 0, stampAt: 0, mine: null, bombed: false, ahead: null };
      this.players.push(p);
      this.stirred = true;
    }
    // They may have picked another vehicle while the connection was down.
    if (p.id < 0) p.kind = kind;
    p.name = clean(name);
    p.gear = gearFrom(gear);
    // The same page may be open twice. The older one has to let go, or the two would fight over the vehicle.
    if (p.send && p.send !== send) this.tell(p, { t: 'no', why: 'moved' });
    p.send = send;
    p.ahead = null;
    this.emptyAt = Infinity;
    this.tellRoom();
    if (this.race && p.id >= 0) {
      this.tell(p, { t: 'start', seed: this.seed, kinds: this.kinds, names: this.names, gears: this.gears, you: p.id, map: this.map, bots: this.bots });
    } else {
      // A race that they still have on their screen may have ended while they were away.
      this.tell(p, { t: 'end' });
    }
    return p.token;
  }

  /** Who is on the grid of this race. */
  private kinds: VehicleKind[] = [];
  private names: string[] = [];
  private gears: Gear[] = [];

  /** The connection has gone. They keep their place for a while, in case it comes back. */
  lost(token: string, send: Send): void {
    const p = this.players.find((q) => q.token === token);
    // They may be back already, on a new connection.
    if (!p || p.send !== send) return;
    p.send = null;
    p.lostAt = this.now();
    if (this.players.every((q) => !q.send)) this.emptyAt = this.now();
  }

  hear(token: string, data: Ask | Uint8Array, from?: Send): void {
    const p = this.players.find((q) => q.token === token);
    // Something may still arrive from a connection that has been replaced.
    if (!p || (from && p.send !== from)) return;
    if (data instanceof Uint8Array) return this.note(p, data);
    this.stirred = true;
    if (data.t === 'kind' && isKind(data.kind)) {
      p.kind = data.kind;
      this.tellRoom();
    } else if (data.t === 'name') {
      p.name = clean(data.name);
      this.tellRoom();
    } else if (data.t === 'gear') {
      p.gear = gearFrom(data.gear);
      this.tellRoom();
    } else if (data.t === 'map' && isMap(data.map)) {
      // The map of a race that is on cannot change.
      if (!this.race) this.map = data.map;
      this.tellRoom();
    } else if (data.t === 'bots' && isBite(data.bots)) {
      if (!this.race) this.bots = data.bots;
      this.tellRoom();
    } else if (data.t === 'go') {
      if (this.race || this.goAt !== null) return;
      this.goAt = this.now() + PICK;
      this.tellRoom();
    } else if (data.t === 'ready') {
      // Whoever has finished can be ready before the others are there.
      const { race } = this;
      if (race ? race.racers[p.id]?.finishedAt === null : this.goAt === null) return;
      p.ready = true;
      this.tellRoom();
    } else if (data.t === 'back' || data.t === 'leave') {
      // The next race may have begun while this was on its way, and their page is in that one by now.
      if (data.t === 'back' && data.seed !== undefined && this.race && p.id >= 0 && data.seed !== this.seed) return;
      // They want to change something first.
      p.ready = false;
      if (p.id >= 0) {
        this.takeWheel(p);
        p.id = -1;
      }
      if (data.t === 'leave') {
        this.players.splice(this.players.indexOf(p), 1);
        if (this.players.every((q) => !q.send)) this.emptyAt = this.now();
      }
      this.tellRoom();
    }
  }

  private start(): void {
    this.goAt = null;
    for (const p of this.players) p.ready = false;
    this.seed = (Math.random() * 1e9) | 0;
    this.kinds = this.players.map((p) => p.kind);
    this.names = this.players.map((p) => p.name);
    this.gears = this.players.map((p) => p.gear);
    this.race = new Race(trackOf(this.map), this.kinds, this.seed, undefined, undefined, this.bots);
    this.last = this.now();
    this.acc = this.steps = 0;
    this.overAt = this.last + 12 * 60_000;
    this.tellRoom();
    this.players.forEach((p, id) => {
      // Something from the race before may still be on its way, and a new spell keeps it from counting in this one.
      Object.assign(p, { id, spell: (p.spell + 1) % 256, heardAt: this.last, stamp: 0, stampAt: this.last, mine: null });
      this.race!.racers[id].remote = true;
      this.tell(p, { t: 'start', seed: this.seed, kinds: this.kinds, names: this.names, gears: this.gears, you: id, map: this.map, bots: this.bots });
    });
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
    this.steer(r);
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
    if (m.spell !== p.spell) return;
    const { steer, throttle, brake, boost } = m.me.controls;
    // Behind the finish the vehicle drives itself.
    if ((steer || throttle || brake || boost) && this.race.racers[p.id].finishedAt === null) this.stirred = true;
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
    p.ahead += late * 0.05;
    r.remote = true;
    r.bot = false;
    race!.follow(r, m.me, Math.min(MAX_AGE, Math.max(0, m.delay + late) / 1000) * PACE);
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
      if (this.goAt === null) return;
      const here = this.players.filter((p) => p.send);
      if (here.length && (now >= this.goAt || here.every((p) => p.ready))) this.start();
      else if (now >= this.goAt) this.goAt = null;
      return;
    }
    // After a long pause the race carries on from where it was.
    this.acc = Math.min(0.25 * PACE, this.acc + ((now - this.last) / 1000) * PACE);
    const was = this.last;
    this.last = now;
    const { race } = this;
    for (const p of this.players) if (p.mine && p.id >= 0) this.move(p, p.mine);
    while (this.acc >= DT) {
      this.acc -= DT;
      race.step();
      // In capture the flag the server decides when somebody breaks and where they start again, so it takes the wheel for that moment.
      for (const e of race.events) if (e.type === 'broke' || e.type === 'back') for (const p of this.players) if (p.id === e.id) this.takeWheel(p);
      race.events = [];
      if (++this.steps % NEWS_EVERY === 0) this.news();
      if (this.steps % AWARDS_EVERY === 0) this.praise();
    }
    for (const p of this.players) {
      if (p.id < 0) continue;
      const r = race.racers[p.id];
      const quiet = now - p.heardAt;
      if (r.remote && quiet > QUIET) this.steer(r);
      if (quiet > GONE && quiet - (now - was) <= GONE) this.takeWheel(p);
    }

    // The room is free for the next race soon after the last person finishes, or a while after the first one does.
    const here = this.players.filter((p) => p.id >= 0 && (p.send || now - p.lostAt < GRACE));
    const done = here.filter((p) => race.racers[p.id].finishedAt !== null);
    if (!here.length) this.overAt = now;
    else if (done.length) this.overAt = Math.min(this.overAt, now + (done.length < here.length ? 120_000 : done.every((p) => p.ready) ? 0 : 5000));
    if (now >= this.overAt) this.end();
  }

  private news(): void {
    const all = writeNews(this.race!);
    const now = this.now();
    for (const p of this.players) if (p.send && p.id >= 0) p.send(address(all, p.spell, p.stamp, now - p.stampAt));
  }

  /** Every screen shows the same awards, so they come from here. */
  private praise(): void {
    const done = this.players.filter((p) => p.id >= 0 && this.race!.racers[p.id].finishedAt !== null);
    if (!done.length) return;
    const { awards } = this.race!;
    for (const p of done) this.tell(p, { t: 'awards', awards });
  }

  /** Ends the race. The next one, on the next map, starts by itself a while later. */
  end(): void {
    for (const p of this.players) {
      if (p.id >= 0) this.tell(p, { t: 'end' });
      p.id = -1;
    }
    this.close();
    this.map = mapAfter(this.map);
    this.idle = this.stirred ? 0 : this.idle + 1;
    this.stirred = false;
    this.goAt = this.idle < ASLEEP ? this.now() + REST : null;
    this.tellRoom();
  }

  close(): void {
    const { race } = this;
    // After a crash inside the physics engine this can fail as well, and the room must not try it again.
    this.race = null;
    race?.dispose();
  }
}
