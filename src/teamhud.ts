import type * as THREE from 'three';
import { $, ArenaHud, arrow, legend, minutes, row, set, write } from './arenahud';
import { portraitOf } from './faces';
import { livery } from './render/models';
import { dial } from './screen';
import { TEAMS } from './sim/arena';
import type { Race, Racer } from './sim/race';
import { FIGHT, teamOf, type Team, type Teams } from './sim/teams';
import { PACE } from './sim/vehicle';
import { TEXT } from './text';

const { race: WORDS } = TEXT;

/** What people see in every game between two teams: both scores, the clock, their own health, and their team on the small map. */
export abstract class TeamHud extends ArenaHud {
  protected readonly team: Team;
  protected readonly game: Teams;
  /** The boxes with the two scores. */
  protected readonly sides = [...$('#sides').querySelectorAll<HTMLElement>('div')];
  private readonly health = dial('--health', '#health i');

  /** There is an arrow for each of the `icons`, and `sign` is the picture beside each score. */
  constructor(race: Race, mine: number, nameOf: (id: number) => string, private readonly faceOf: (id: number) => string, icons: string[], sign: string) {
    super(race, mine, nameOf, 'teams', icons);
    this.game = race.teams!;
    this.team = teamOf(mine);
    this.sides.forEach((e, i) => {
      e.style.setProperty('--team', TEAMS[i].colour);
      e.className = i === this.team ? 'mine' : '';
      e.children[1].textContent = '';
      e.children[2].outerHTML = sign;
    });
  }

  override dispose(): void {
    super.dispose();
    $('#results ol').style.removeProperty('--cells');
  }

  /** What stands beside somebody in the list of the results, and the picture above each of these numbers. */
  protected abstract cells(r: Racer): string[];
  protected abstract heads(): HTMLElement[];
  /** The score of a team, as people see it. */
  protected abstract scoreOf(team: number): number;

  /** Draws both bases and the own team on the small map. Where the others are is for people to find out. `under` draws what lies below them. */
  protected plan(pen: CanvasRenderingContext2D, under?: (at: ReturnType<ArenaHud['land']>) => void): ReturnType<ArenaHud['land']> {
    const { race, mine, game } = this;
    const at = this.land(pen);
    const { x, y } = at;
    game.arena.bases.forEach((b, i) => {
      pen.beginPath();
      pen.arc(x(b), y(b), 14, 0, 7);
      pen.lineWidth = 4;
      pen.strokeStyle = TEAMS[i].colour;
      pen.stroke();
    });
    under?.(at);
    for (const r of [...race.racers].reverse()) {
      if (teamOf(r.id) !== this.team || game.out(r)) continue;
      arrow(pen, x(r.vehicle.pos), y(r.vehicle.pos), r.vehicle.fwd, r.id === mine, r.id === mine ? '#fff' : TEAMS[this.team].colour);
    }
    return at;
  }

  draw(_camera: THREE.PerspectiveCamera): void {
    const { game } = this;
    const left = Math.ceil(game.left / PACE);
    write('#clock', minutes(left));
    $('#clock').classList.toggle('late', game.late || left <= 30);
    this.sides.forEach((e, i) => set(e.children[0], String(this.scoreOf(i))));
    const { health } = game.lives[this.mine];
    this.health(String(Math.max(0, health) / FIGHT.health));
    $('#health').classList.toggle('weak', health <= FIGHT.weak);
  }

  get result(): string {
    const { won } = this.game;
    return won === null ? '' : won === 'draw' ? WORDS.draw : won === this.team ? WORDS.youWin : WORDS.youLose;
  }

  /** Fills the list on the screen after a match: the winners, the score, and what everybody did. */
  results(list: HTMLElement): void {
    const { won } = this.game;
    const heads = this.heads();
    list.style.setProperty('--cells', String(heads.length));
    const rows: HTMLElement[] = [];
    const add = (kind: string, ...cells: (string | HTMLElement)[]): void => void rows.push(row(kind, ...cells));
    add('won', won === null ? '' : won === 'draw' ? WORDS.draw : WORDS.wins(TEXT.teams[won]));
    add('what', ...heads);
    for (const team of won === 1 ? [1, 0] : [0, 1]) {
      add('team', TEXT.teams[team], String(this.scoreOf(team)));
      rows.at(-1)!.style.setProperty('--team', TEAMS[team].colour);
      for (const r of this.race.standings) {
        if (teamOf(r.id) !== team) continue;
        const dot = portraitOf(this.faceOf(r.id)) ?? document.createElement('i');
        if (dot instanceof HTMLImageElement) dot.style.setProperty('--paint', TEAMS[team].colour);
        else dot.style.background = livery(r.colour).paint;
        add(r.id === this.mine ? 'me' : '', dot, this.nameOf(r.id), ...this.cells(r));
      }
    }
    rows.push(legend(heads));
    list.replaceChildren(...rows);
  }
}
