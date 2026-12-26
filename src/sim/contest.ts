import { ventAt, VENT, type Arena } from './arena';
import { navOf, type Nav } from './nav';
import type { Race, Racer } from './race';
import { len, v3 } from './vec';
import { PACE } from './vehicle';

/** Seconds that somebody has to lie on the roof, or to be stuck, before they are put upright. */
const LIES = 1.5 * PACE;
const STUCK = 3 * PACE;

/**
 * What every game on an arena shares: vents that throw people up, and help for whoever lies on the roof. The rules
 * themselves are in `flags.ts` and `infected.ts`. Whoever has `race.judge` decides, and every other computer hears about it.
 */
export abstract class Contest {
  readonly nav: Nav;
  readonly arena: Arena;
  /** The last time that each vent blew each racer up. */
  private readonly blown: Float32Array;
  private readonly trouble: { lies: number; stuck: number }[];

  constructor(protected readonly race: Race) {
    this.arena = race.track.map.arena!;
    this.nav = navOf(race.track);
    this.blown = new Float32Array(race.racers.length).fill(-99);
    this.trouble = race.racers.map(() => ({ lies: 0, stuck: 0 }));
  }

  /** Nothing changes any more. */
  abstract get over(): boolean;
  /** They are broken or in the lava, and come back in a moment. */
  abstract out(r: Racer): boolean;
  /** The two are on the same side. */
  abstract friends(a: Racer, b: Racer): boolean;
  /** Runs after every physics step. */
  abstract step(dt: number): void;
  /** A bomb went off. `near` runs from 0 at the edge of the blast to 1 in its middle, and it is 1 for whoever drove over it. */
  abstract bombed(r: Racer, near: number, owner: Racer): void;

  /** They cannot drive at the moment. */
  held(r: Racer): boolean {
    return this.out(r);
  }

  /** Nothing can harm them at the moment. */
  safe(_: Racer): boolean {
    return false;
  }

  /** A hard knock throws a rider off their bike, as in a race. */
  get rough(): boolean {
    return false;
  }

  /** They carry something that is too heavy for a boost. */
  laden(_: Racer): boolean {
    return false;
  }

  /** Vents, and help for whoever lies on the roof or cannot get away. */
  protected move(r: Racer, dt: number): void {
    const { race } = this;
    const v = r.vehicle;
    const { x, y, z } = v.pos;
    // A crash against a cliff can press somebody through the ground, and they would fall for ever.
    if (y < race.track.heightAt(x, z) - 4) return this.stand(r);
    for (const [i, q] of this.arena.vents.entries()) {
      // Every vent has numbers of its own, or somebody who comes from one would drive over the next one and nothing would happen.
      const blow = Math.floor((race.time - q.at) / VENT.every) * this.arena.vents.length + i;
      if (ventAt(q, race.time) !== 2 || this.blown[r.id] === blow || Math.hypot(q.x - x, q.z - z) > q.radius || y > race.track.heightAt(q.x, q.z) + 3) continue;
      this.blown[r.id] = blow;
      const now = v.body.linvel();
      // What falls faster is thrown harder, so that it gets just as high.
      v.body.setLinvel(v3(now.x, q.up * Math.sqrt(v.weight.fall), now.z), true);
      race.events.push({ type: 'vent', id: r.id, at: v.pos });
    }
    const t = this.trouble[r.id];
    const pace = len(v.body.linvel());
    t.lies = v.up.y < 0.3 && pace < 4 ? t.lies + dt : 0;
    const { throttle, brake } = r.controls;
    // Bots know for themselves when they are stuck.
    t.stuck = !r.bot && pace < 1 && (throttle > 0.3 || brake > 0.3) ? t.stuck + dt : 0;
    if (t.lies > LIES || t.stuck > STUCK) this.upright(r);
  }

  /** Puts somebody on their wheels where they are, or on the nearest free ground. A bot that got stuck goes further from the lava and the walls, and looks at where it wants to go. Whoever lies in a wreck has to wait until it is over. */
  upright(r: Racer, to?: { x: number; z: number }): void {
    if (this.out(r) || this.over || r.ragdoll || r.vehicle.inLava || len(r.vehicle.body.linvel()) > 6) return;
    this.stand(r, to);
  }

  /** The same for whoever has to be put back in any case. */
  protected stand(r: Racer, to?: { x: number; z: number }): void {
    const { pos, fwd } = r.vehicle;
    const [x, z] = this.nav.nearest(pos.x, pos.z, !!to);
    Object.assign(this.trouble[r.id], { lies: 0, stuck: 0 });
    this.race.put(r, v3(x, this.race.track.floorAt(x, pos.y + 1, z) + 1.1, z), to ? Math.atan2(to.x - x, to.z - z) : Math.atan2(fwd.x, fwd.z));
  }
}
