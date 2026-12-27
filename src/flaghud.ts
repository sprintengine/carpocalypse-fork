import type * as THREE from 'three';
import { icon, set, svg } from './arenahud';
import { TEAMS } from './sim/arena';
import type { Race, Racer, RaceEvent } from './sim/race';
import { PACE } from './sim/vehicle';
import { TeamHud } from './teamhud';

const FLAG = '<path d="M13 44V5h25l-7 9 7 9H16" />';
const ICON = {
  flag: svg(FLAG),
  home: svg('<path d="M6 25L24 8l18 17v17H6z" />'),
  /** A flag that goes back. */
  sent: svg('<path d="M18 8L6 20l12 12v-8h12c6 0 8 4 8 14 6-10 4-22-8-22H18z" />'),
  broke: svg('<path d="M24 3l5 12 12-6-6 12 11 5-12 4 4 12-11-7-7 10-2-13-14 2 10-9L4 15l13 1z" />'),
};

/** What people see in capture the flag, on top of the picture: the score, the flags and their own health. */
export class FlagHud extends TeamHud {
  constructor(race: Race, mine: number, nameOf: (id: number) => string, faceOf: (id: number) => string) {
    super(race, mine, nameOf, faceOf, [ICON.flag, ICON.flag, ICON.home], ICON.flag);
    this.points.forEach(({ e }, i) => e.style.setProperty('--team', TEAMS[i < 2 ? i : this.team].colour));
    this.points[2].e.className = 'home';
  }

  protected scoreOf(team: number): number {
    return this.race.flags!.score[team];
  }

  /** The small map shows the bases, the flags and the own team. */
  map(pen: CanvasRenderingContext2D): void {
    const flags = this.race.flags!;
    const { x, y } = this.plan(pen);
    for (const f of flags.flags) {
      pen.save();
      pen.translate(x(f.pos) - 6, y(f.pos) - 21);
      pen.scale(0.5, 0.5);
      const shape = new Path2D('M13 44V5h25l-7 9 7 9H16');
      pen.lineJoin = 'round';
      pen.lineWidth = 9;
      pen.strokeStyle = '#1c1c20';
      pen.stroke(shape);
      pen.lineWidth = 4;
      pen.strokeStyle = '#fff';
      pen.fillStyle = TEAMS[f.team].colour;
      pen.fill(shape);
      pen.stroke(shape);
      pen.restore();
    }
  }

  /** Call this once per frame, after the camera has moved. */
  override draw(camera: THREE.PerspectiveCamera): void {
    super.draw(camera);
    const { race, mine } = this;
    const flags = race.flags!;
    const me = race.racers[mine];
    this.sides.forEach((e, i) => {
      const f = flags.flags[i];
      set(e.children[1], f.by !== null ? this.nameOf(f.by) : f.home ? '' : `${Math.ceil(f.loose / PACE)}`);
      e.classList.toggle('away', !f.home);
    });
    camera.updateMatrixWorld();
    flags.flags.forEach((f, i) => this.point(i, f.pos, f.by === mine ? Infinity : 5.6, camera));
    // Whoever has the flag of the others wants to know the way home, also when their own flag is somewhere else.
    this.point(2, flags.arena.bases[this.team], flags.carried(me) && !flags.flags[this.team].home ? 8 : Infinity, camera, me.vehicle.pos.y);
  }

  /** What to say about something that happened, and whether it is good for this player's team. */
  news(e: Extract<RaceEvent, { type: 'flag' }>): { text: string; good: boolean } {
    const own = e.team === this.team;
    const me = e.id === this.mine;
    const who = me ? 'You' : e.id < 0 ? '' : this.nameOf(e.id);
    const flag = own ? 'your flag' : `the ${TEAMS[e.team].name.toLowerCase()} flag`;
    const say = {
      taken: me ? 'You have the flag. Bring it home' : `${who} took ${flag}`,
      dropped: `${who} dropped ${flag}`,
      home: who ? `${who} sent ${flag} home` : `${flag[0].toUpperCase()}${flag.slice(1)} is home again`,
      scored: me ? 'You scored' : `${who} scored for ${TEAMS[1 - e.team].name}`,
    };
    return { text: say[e.what], good: own === (e.what === 'dropped' || e.what === 'home') };
  }

  protected heads(): HTMLElement[] {
    return [icon(ICON.flag, 'Flags scored'), icon(ICON.sent, 'Flags sent home'), icon(ICON.broke, 'Vehicles broken')];
  }

  protected cells(r: Racer): string[] {
    const l = this.race.flags!.lives[r.id];
    return [String(l.scored), String(l.sent), String(l.broke)];
  }
}
