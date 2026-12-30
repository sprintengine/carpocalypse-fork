import { bombsOf, tossedOf } from './addons';
import type { Damage } from './damage';
import { clamp } from './noise';
import { racing } from './out';
import { Pickups } from './pickups';
import type { Race, Racer } from './race';
import type { Style } from './style';
import { add, len, mul, rotate, sub, v3, type V3 } from './vec';
import { GRAVITY } from './vehicle';

export const BOMB = {
  /** How much of a full boost one bomb costs. */
  cost: 1 / 3,
  /** The least time between two bombs from the same vehicle, in seconds of the race. */
  again: 0.8,
  /** Nobody can drop one before this, in seconds after the start. Until then everybody is still so close together that one bomb would get half of them. */
  from: 15,
  /** For so long nothing sets it off, so that it falls clear of whoever dropped it. It goes off by itself at `fuse`. */
  safe: 0.45,
  fuse: 14,
  /** How far the blast reaches, in metres. */
  reach: 8,
};
/** For so long a message says that somebody has just dropped one. One lost message must not lose the bomb. */
export const TOLD = 0.25;
/** How fast the blast throws a jeep away and up when it goes off right below it, in metres per second. */
const PUSH = { away: 9, up: 8 };

export interface Bomb {
  id: number;
  owner: number;
  pos: V3;
  vel: V3;
  age: number;
  lies: boolean;
}

/**
 * Bombs that people drop behind them. In a race only a rack or the road gives them one. In a game without pickups everybody has one for the whole round. Every computer has all of them and lets them go off by itself, but the blast moves and
 * breaks only the vehicles that this computer drives. The others hear about it with the next message, as with a crash.
 */
export class Bombs {
  readonly list: Bomb[] = [];
  private count = 0;

  constructor(private readonly race: Race, private readonly damage: Damage, private readonly style: Style) {}

  /** Whether the start is over. In infected everybody begins in a place of their own, and in the test yard there is no start. */
  private get open(): boolean {
    const { mode, time, rules } = this.race;
    return time - (rules?.kickoff ?? 0) > (mode === 'infected' || mode === 'test' ? 0 : BOMB.from);
  }

  /** Whether somebody could drop one now. */
  ready(r: Racer): boolean {
    return r.armed && r.fuel >= BOMB.cost && r.dropped > BOMB.again && r.vehicle.crewed && !r.burn && !r.wait && racing(r) && this.open;
  }

  /** Gives somebody all the bombs that their vehicle carries. */
  arm(r: Racer): void {
    const n = bombsOf(r.vehicle.fit, Pickups.on(this.race) ? 0 : 1);
    r.armed = n > 0;
    r.spare = n > 1;
  }

  drop(r: Racer): void {
    const v = r.vehicle;
    r.dropped = 0;
    r.armed = r.spare;
    r.spare = false;
    const pos = add(v.pos, rotate(v.rot, v3(0, 0.1, -v.spec.half.z - 0.7)));
    this.list.push({ id: this.count++, owner: r.id, pos, vel: mul(v.body.linvel(), 0.25), age: 0, lies: false });
    this.race.events.push({ type: 'drop', id: r.id, at: pos });
  }

  /** Takes over the bombs that the server has, in place of the ones here. `you` is the racer that this computer drives. */
  take(bombs: Omit<Bomb, 'id'>[], you: number, keep: (b: Bomb) => boolean): void {
    this.list.splice(0, Infinity, ...this.list.filter(keep), ...bombs.map((b) => ({ ...b, id: this.count++ })));
    for (const b of bombs) {
      // The next message may still tell of the same bomb. But the server must not hear of its own one from here.
      const owner = this.race.racers[b.owner];
      if (b.owner !== you) owner.dropped = Math.min(owner.dropped, b.age);
    }
  }

  /** Runs after every physics step. */
  step(dt: number): void {
    const { racers } = this.race;
    for (const r of racers) {
      r.dropped += dt;
      if (r.controls.bomb && !r.remote && this.ready(r)) {
        r.fuel -= BOMB.cost;
        this.drop(r);
      }
      // One press drops one bomb.
      r.controls.bomb = false;
    }
    for (const b of [...this.list]) {
      b.age += dt;
      if (!b.lies) this.fall(b, dt);
      const by = b.age > BOMB.safe ? racers.find((r) => r.outAt === null && !this.race.mates(racers[b.owner], r) && this.touches(r, b)) : undefined;
      if (by || b.age > BOMB.fuse) this.blow(b, by);
      else if (b.pos.y < this.race.lavaAt(b.pos.x, b.pos.z)) this.list.splice(this.list.indexOf(b), 1);
    }
  }

  private fall(b: Bomb, dt: number): void {
    b.vel.y -= GRAVITY * dt;
    b.pos = add(b.pos, mul(b.vel, dt));
    const floor = this.race.track.floorAt(b.pos.x, b.pos.y, b.pos.z) + 0.35;
    if (b.pos.y > floor) return;
    b.pos.y = floor;
    b.pos = this.race.fair?.shove(b.pos) ?? b.pos;
    b.lies = true;
  }

  private touches(r: Racer, b: Bomb): boolean {
    const v = r.vehicle;
    const way = sub(b.pos, v.pos);
    if (len(way) > 5) return false;
    const { x, y, z, w } = v.rot;
    const at = rotate({ x: -x, y: -y, z: -z, w }, way);
    return Math.abs(at.x) < v.spec.wheelX + 0.7 && Math.abs(at.z) < v.spec.half.z + 0.6 && Math.abs(at.y) < 1.8;
  }

  private blow(b: Bomb, by?: Racer): void {
    this.list.splice(this.list.indexOf(b), 1);
    this.race.events.push({ type: 'blast', id: b.owner, at: b.pos });
    const owner = this.race.racers[b.owner];
    // Nobody earns anything with a friend who drives over it.
    if (by && this.race.foes(by, owner)) this.style.bombed(owner);
    this.push(b.pos, owner, by, 1, BOMB.reach, 1);
  }

  /** A missile blows up that belongs to `owner`, and leaves them alone. `by` is whoever it hit, and `power` how strong it is compared with a bomb. `hurts` is the same for what it costs their health. Without `tears` it takes no wheel. */
  blast(at: V3, owner: Racer, by: Racer | undefined, power: number, reach: number, hurts: number, tears = true): void {
    this.race.events.push({ type: 'blast', id: owner.id, at });
    this.push(at, owner, by, power, reach, hurts, owner, tears);
  }

  private push(at: V3, owner: Racer, by: Racer | undefined, power: number, reach: number, hurts: number, spared?: Racer, tears = true): void {
    for (const r of this.race.racers) {
      if (r === spared || r.outAt !== null || this.race.mates(owner, r)) continue;
      const v = r.vehicle;
      const way = sub(v.pos, at);
      const near = 1 - len(way) / reach;
      if (near <= 0) continue;
      this.race.rules?.bombed(r, (r === by ? 1 : near) * hurts, owner, spared ? 'missile' : 'bomb');
      this.race.bounty?.wrong(r, owner);
      if (r.remote || r.burn || r.wait) continue;
      this.race.feuds.wrong(r, owner, r === by ? 1 : near * 0.6);
      const flat = Math.hypot(way.x, way.z) || 1;
      // A bike flies further than a truck, but a smaller blast throws it less.
      const k = Math.min(1, near * 1.5) * clamp((1400 / v.spec.mass) ** 0.4, 0.75, power < 1 ? 1 : 1.4) * power * tossedOf(v.fit);
      const { body } = v;
      body.setLinvel(add(body.linvel(), v3((way.x / flat) * PUSH.away * k, PUSH.up * k, (way.z / flat) * PUSH.away * k)), true);
      body.setAngvel(add(body.angvel(), mul(v.fwd, (r.id % 2 ? 1 : -1) * 1.6 * k)), true);
      // Whoever it hit loses a wheel. The others near it are only pushed.
      if (r === by && tears) this.damage.bombed(r, at);
    }
  }
}
