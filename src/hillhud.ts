import type * as THREE from 'three';
import { icon, svg } from './arenahud';
import { dial } from './screen';
import { TEAMS } from './sim/arena';
import { HILL, points, type Hill } from './sim/hill';
import type { Race, Racer } from './sim/race';
import type { V3 } from './sim/vec';
import { TeamHud } from './teamhud';
import { TEXT } from './text';

const CROWN = 'M6 39V13l10 10 8-15 8 15 10-10v26z';
const ICON = {
  crown: svg(`<path d="${CROWN}" />`),
  broke: svg('<path d="M24 3l5 12 12-6-6 12 11 5-12 4 4 12-11-7-7 10-2-13-14 2 10-9L4 15l13 1z" />'),
};
/** The colour of the ring while nobody is in it. */
const FREE = '#ffd21f';

/** What people see in King of the Hill, on top of the picture: how far both teams are, where the ring is, and where it goes next. */
export class HillHud extends TeamHud {
  private readonly hill: Hill;
  /** How far each team is from the goal, as a bar behind its score. */
  private readonly bars = [dial('--part', '#sides div:first-child'), dial('--part', '#sides div:last-child')];
  /** The colour of the arrows is set only when it changes. */
  private shown = '';

  constructor(race: Race, mine: number, nameOf: (id: number) => string, faceOf: (id: number) => string) {
    super(race, mine, nameOf, faceOf, [ICON.crown, ICON.crown], ICON.crown);
    this.hill = race.hill!;
    document.body.classList.add('king');
    this.points[1].e.className = 'soon';
    this.points[1].e.style.setProperty('--team', FREE);
  }

  override dispose(): void {
    super.dispose();
    document.body.classList.remove('king');
    this.bars.forEach((b) => b('0'));
  }

  /** Where to go is the most important thing here, so on a phone the arrows stay clear of the thumbs. */
  protected override get edge(): number {
    return document.body.classList.contains('touch') ? 0.6 : super.edge;
  }

  protected scoreOf(team: number): number {
    return points(this.hill.score[team]);
  }

  /** The ring in the colours of whoever is in it, and an empty one where it goes next. */
  map(pen: CanvasRenderingContext2D): void {
    const { hill } = this;
    this.plan(pen, ({ x, y }) => {
      const ring = (at: V3, wide: number, colour: string, from = 0, to = Math.PI * 2): void => {
        pen.beginPath();
        pen.arc(x(at), y(at), 13, from, to);
        pen.lineWidth = wide;
        pen.strokeStyle = colour;
        pen.stroke();
      };
      const { spot, next, holder, fought } = hill;
      ring(spot, 10, '#1c1c20');
      if (fought) for (let i = 0; i < 4; i++) ring(spot, 6, TEAMS[i % 2].colour, (i * Math.PI) / 2, ((i + 1) * Math.PI) / 2);
      else ring(spot, 6, holder === null ? FREE : TEAMS[holder].colour);
      if (!next) return;
      ring(next, 6, '#1c1c20');
      ring(next, 3, FREE, 0, (1 - hill.stays / HILL.shows) * Math.PI * 2);
    });
  }

  /** Call this once per frame, after the camera has moved. */
  override draw(camera: THREE.PerspectiveCamera): void {
    super.draw(camera);
    const { race, mine, hill } = this;
    const { holder, fought, spot, next } = hill;
    this.sides.forEach((e, i) => {
      this.bars[i]((Math.min(HILL.goal, hill.score[i]) / HILL.goal).toFixed(3));
      e.classList.toggle('holds', holder === i);
    });
    const colour = fought ? '#fff' : holder === null ? FREE : TEAMS[holder].colour;
    if (colour !== this.shown) this.points[0].e.style.setProperty('--team', (this.shown = colour));
    camera.updateMatrixWorld();
    // Whoever is in the ring sees it around them.
    this.point(0, spot, hill.holds(race.racers[mine]) ? Infinity : 6.5, camera);
    this.point(1, next ?? spot, next ? 6.5 : Infinity, camera);
  }

  protected heads(): HTMLElement[] {
    return [icon(ICON.crown, TEXT.hill.held), icon(ICON.broke, TEXT.broken)];
  }

  protected cells(r: Racer): string[] {
    const l = this.hill.lives[r.id];
    return [String(Math.floor(l.held)), String(l.broke)];
  }
}
