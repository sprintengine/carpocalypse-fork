import type * as THREE from 'three';
import { portraitOf } from './faces';
import { $, ArenaHud, arrow, icon, minutes, row, set, svg, write } from './arenahud';
import { livery } from './render/models';
import { dial } from './screen';
import { TEAMS } from './sim/arena';
import { RULES, teamOf, type Life, type Team } from './sim/flags';
import type { Race, RaceEvent } from './sim/race';
import { PACE } from './sim/vehicle';

const FLAG = '<path d="M13 44V5h25l-7 9 7 9H16" />';
const ICON = {
  flag: svg(FLAG),
  home: svg('<path d="M6 25L24 8l18 17v17H6z" />'),
  /** A flag that goes back. */
  sent: svg('<path d="M18 8L6 20l12 12v-8h12c6 0 8 4 8 14 6-10 4-22-8-22H18z" />'),
  broke: svg('<path d="M24 3l5 12 12-6-6 12 11 5-12 4 4 12-11-7-7 10-2-13-14 2 10-9L4 15l13 1z" />'),
};

/** What people see during a match, on top of the picture: the score, the flags and their own health. */
export class FlagHud extends ArenaHud {
  private readonly team: Team;
  private readonly health = dial('--health', '#health i');

  constructor(race: Race, mine: number, nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {
    super(race, mine, nameOf, 'teams', [ICON.flag, ICON.flag, ICON.home]);
    this.team = teamOf(mine);
    $('#sides').querySelectorAll<HTMLElement>('div').forEach((e, i) => {
      e.style.setProperty('--team', TEAMS[i].colour);
      e.classList.toggle('mine', i === this.team);
    });
    this.points.forEach(({ e }, i) => e.style.setProperty('--team', TEAMS[i < 2 ? i : this.team].colour));
  }

  /** The small map shows the bases, the flags and the own team. Where the others are is for people to find out. */
  map(pen: CanvasRenderingContext2D): void {
    const { race, mine } = this;
    const flags = race.flags!;
    const { x, y } = this.land(pen);
    flags.arena.bases.forEach((b, i) => {
      pen.beginPath();
      pen.arc(x(b), y(b), 14, 0, 7);
      pen.lineWidth = 4;
      pen.strokeStyle = TEAMS[i].colour;
      pen.stroke();
    });
    for (const r of [...race.racers].reverse()) {
      if (teamOf(r.id) !== this.team || flags.out(r)) continue;
      arrow(pen, x(r.vehicle.pos), y(r.vehicle.pos), r.vehicle.fwd, r.id === mine, r.id === mine ? '#fff' : TEAMS[this.team].colour);
    }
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
  draw(camera: THREE.PerspectiveCamera): void {
    const { race, mine } = this;
    const flags = race.flags!;
    const me = race.racers[mine];
    const left = Math.ceil(flags.left / PACE);
    write('#clock', minutes(left));
    $('#clock').classList.toggle('late', flags.late || left <= 30);
    $('#sides').querySelectorAll<HTMLElement>('div').forEach((e, i) => {
      const f = flags.flags[i];
      set(e.children[0], String(flags.score[i]));
      set(e.children[1], f.by !== null ? this.nameOf(f.by) : f.home ? '' : `${Math.ceil(f.loose / PACE)}`);
      e.classList.toggle('away', !f.home);
    });
    const { health } = flags.lives[mine];
    this.health(String(Math.max(0, health) / RULES.health));
    $('#health').classList.toggle('weak', health <= RULES.weak);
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

  get result(): string {
    const { won } = this.race.flags!;
    return won === null ? '' : won === 'draw' ? 'Draw' : won === this.team ? 'You win' : 'You lose';
  }

  /** Fills the list on the screen after a match: the winners, the score, and what everybody did. */
  results(list: HTMLElement): void {
    const { won, score, lives } = this.race.flags!;
    const rows: HTMLElement[] = [];
    const add = (kind: string, ...cells: (string | HTMLElement)[]): void => void rows.push(row(kind, ...cells));
    add('won', won === null ? '' : won === 'draw' ? 'Draw' : `${TEAMS[won].name} wins`);
    add('what', icon(ICON.flag, 'Flags scored'), icon(ICON.sent, 'Flags sent home'), icon(ICON.broke, 'Vehicles broken'));
    for (const team of won === 1 ? [1, 0] : [0, 1]) {
      add('team', TEAMS[team].name, String(score[team]));
      rows.at(-1)!.style.setProperty('--team', TEAMS[team].colour);
      for (const r of this.race.standings) {
        if (teamOf(r.id) !== team) continue;
        const dot = portraitOf(this.faceOf(r.id)) ?? document.createElement('i');
        if (dot instanceof HTMLImageElement) dot.style.setProperty('--paint', TEAMS[team].colour);
        else dot.style.background = livery(r.colour).paint;
        const l: Life = lives[r.id];
        add(r.id === this.mine ? 'me' : '', dot, this.nameOf(r.id), String(l.scored), String(l.sent), String(l.broke));
      }
    }
    list.replaceChildren(...rows);
  }
}
