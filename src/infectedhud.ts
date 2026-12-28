import type * as THREE from 'three';
import { $, ArenaHud, arrow, icon, legend, minutes, row, svg, write } from './arenahud';
import { portraitOf } from './faces';
import { livery } from './render/vehicles/livery';
import { OUTBREAK, pointsOf, SICK, WORTH, type Infected } from './sim/infected';
import type { Race, RaceEvent, Racer } from './sim/race';
import { PACE } from './sim/vehicle';
import { TEXT } from './text';

const knobs = Array.from({ length: 8 }, (_, i) => {
  const [x, y] = [Math.cos((i / 8) * Math.PI * 2), Math.sin((i / 8) * Math.PI * 2)].map((v) => 24 + v * 17);
  return `M24 24L${x.toFixed(1)} ${y.toFixed(1)}M${(x + 3).toFixed(1)} ${y.toFixed(1)}a3 3 0 1 0-6 0a3 3 0 1 0 6 0z`;
}).join('');
const { infected: WORDS } = TEXT;
const ICON = {
  /** A germ. */
  sick: svg(`<path d="${knobs}M36 24a12 12 0 1 0-24 0a12 12 0 1 0 24 0z" />`),
  prey: svg('<path d="M24 5l17 10v18L24 43 7 33V15z" />'),
  lasted: svg('<path d="M24 5a19 19 0 1 0 .1 0zM24 13v12l8 5" />'),
  stood: svg('<path d="M24 4l17 6v13c0 11-7 17-17 21C14 40 7 34 7 23V10z" />'),
  points: svg('<path d="M24 4l6 13 14 2-10 10 2 15-12-7-12 7 2-15L4 19l14-2z" />'),
};
/** Somebody infected who is nearer than this, in metres, makes the edge of the screen glow. */
const CLOSE = 25;
/** The arrow to somebody infected appears within this many metres. Whoever is further away is no danger yet. */
const AWARE = 70;
/** How many lines of who infected whom stay on the screen, and for how many milliseconds. */
const FEED = { most: 4, stays: 6000 };

type Happened = Extract<RaceEvent, { type: 'caught' | 'round' }>;
/** What to say in big letters. `loud` is for what happens to this player. */
export interface News { text: string; good: boolean; loud: boolean }

/** What to say to `mine` about something that happened, or null when a line in the list is enough. */
export function newsOf(e: Happened, mine: number, game: Pick<Infected, 'patients' | 'healthy'>, nameOf: (id: number) => string, pit = WORDS.theLava): News | null {
  const { patients, healthy } = game;
  const well = !patients[mine].sick;
  if (e.type === 'round') {
    if (e.what === 'begins') return e.id === mine ? { text: WORDS.youFirst, good: true, loud: true } : { text: WORDS.first(nameOf(e.id)), good: false, loud: false };
    if (!healthy) return { text: WORDS.everybody, good: !well, loud: true };
    return { text: well ? WORDS.youSurvived(WORTH.stood) : WORDS.survived(healthy), good: well, loud: true };
  }
  if (e.id === mine) return { text: WORDS.caught(e.by < 0 ? pit : nameOf(e.by)) + (healthy ? WORDS.huntOthers : ''), good: false, loud: true };
  if (well && healthy === 1) return { text: WORDS.youAreLast, good: true, loud: true };
  if (e.by === mine) return { text: WORDS.youInfected(nameOf(e.id), WORTH.caught), good: true, loud: true };
  return healthy === 1 ? { text: WORDS.oneLeft(nameOf(patients.findIndex((p) => !p.sick))), good: !well, loud: false } : null;
}

/** The nearest one who is infected, or who is healthy. It stays with `was` until somebody else is clearly nearer, so that an arrow does not jump about. */
export function nearest(game: Pick<Infected, 'sick' | 'out'>, racers: readonly Racer[], me: Racer, sick: boolean, was: Racer | null): { r: Racer | null; metres: number } {
  let best: Racer | null = null;
  let least = Infinity;
  let metres = Infinity;
  const { x, z } = me.vehicle.pos;
  for (const r of racers) {
    if (r === me || game.sick(r) !== sick || game.out(r)) continue;
    const { pos } = r.vehicle;
    const far = Math.hypot(pos.x - x, pos.z - z);
    const seems = r === was ? far * 0.8 - 2 : far;
    if (seems >= least) continue;
    [best, least, metres] = [r, seems, far];
  }
  return { r: best, metres };
}

/** What people see while they play infected, on top of the picture: the round, the clock, who is still healthy, and whom to chase or to flee from. */
export class InfectedHud extends ArenaHud {
  private readonly game: Infected;
  private near: Racer | null = null;
  /** When this player could last drive off. */
  private leftAt = -Infinity;
  private shown = 0;

  constructor(race: Race, mine: number, nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {
    super(race, mine, nameOf, 'plague', [ICON.sick, ICON.prey]);
    this.game = race.infected!;
    this.points[0].e.style.setProperty('--team', SICK);
    $('#healthy').innerHTML = `${ICON.stood}<b></b>`;
    $('#feed').replaceChildren();
  }

  override dispose(): void {
    super.dispose();
    document.body.classList.remove('sick');
    $('#feed').replaceChildren();
  }

  /** How many seconds this player still has to stand at the start of a round. */
  get count(): number {
    return Math.ceil(Math.max(0, this.game.leaves(this.race.racers[this.mine]) - this.race.time) / PACE);
  }

  /** What stands in the middle of the screen: a count, or nothing. */
  get big(): string {
    const { race, mine, count } = this;
    const { out } = this.game.patients[mine];
    if (out) return String(Math.ceil(out / PACE));
    if (count) {
      this.leftAt = race.time;
      return count <= 3 ? String(count) : '';
    }
    return race.time - this.leftAt < 0.9 * PACE ? TEXT.race.go : '';
  }

  /** The small map shows everybody. */
  map(pen: CanvasRenderingContext2D): void {
    const { race, mine, game } = this;
    const { x, y } = this.land(pen);
    for (const sick of [false, true]) for (const r of race.racers) {
      if (r.id !== mine && game.sick(r) === sick && !game.out(r)) arrow(pen, x(r.vehicle.pos), y(r.vehicle.pos), r.vehicle.fwd, false, sick ? SICK : livery(r.colour).paint, sick ? '#0b3a04' : '#fff');
    }
    const me = race.racers[mine];
    arrow(pen, x(me.vehicle.pos), y(me.vehicle.pos), me.vehicle.fwd, true, game.sick(me) ? SICK : '#fff');
  }

  draw(camera: THREE.PerspectiveCamera): void {
    const { race, mine, game } = this;
    const me = race.racers[mine];
    const sick = game.sick(me);
    const left = Math.ceil(game.left / PACE);
    write('#round', WORDS.round(game.round, OUTBREAK.rounds));
    write('#until', minutes(left));
    $('#until').classList.toggle('late', left <= 15 && game.ended === null);
    write('#healthy b', String(game.healthy));
    document.body.classList.toggle('sick', sick);
    write('#state', sick ? WORDS.infected : WORDS.healthy);
    const points = pointsOf(game.patients[mine]);
    write('#earned b', String(points));
    if (points > this.shown + 1) $('#earned b').animate([{ scale: 1.5, color: '#ffd21f' }, { scale: 1, color: '#fff' }], { duration: 700, easing: 'ease-out' });
    this.shown = points;

    camera.updateMatrixWorld();
    const on = game.ended === null && !game.over && !game.out(me);
    const { r, metres } = on ? nearest(game, race.racers, me, !sick, this.near) : { r: null, metres: Infinity };
    this.near = r;
    // Somebody infected is easy to see, so the arrow is only for one who is out of sight.
    const threat = this.point(0, r?.vehicle.pos ?? me.vehicle.pos, !sick && r && metres < AWARE ? 3 : Infinity, camera);
    if (!threat) this.points[0].e.hidden = true;
    if (sick && r) this.points[1].e.style.setProperty('--team', livery(r.colour).paint);
    this.point(1, r?.vehicle.pos ?? me.vehicle.pos, sick && r ? 4.2 : Infinity, camera);
    this.warn(!sick && r && race.time > 0 ? 1 - metres / CLOSE : 0, r, camera);
  }

  /** Lets the edge of the screen glow on the side where the danger is. */
  private warn(near: number, r: Racer | null, camera: THREE.PerspectiveCamera): void {
    const e = $('#near');
    e.hidden = near <= 0;
    if (e.hidden || !r) return;
    const { x, z } = r.vehicle.pos;
    const { elements: m } = camera.matrixWorld;
    // Sideways and ahead, as the camera sees it.
    const [dx, dz] = [x - m[12], z - m[14]];
    const turn = Math.atan2(dx * m[0] + dz * m[2], -(dx * m[8] + dz * m[10]));
    e.style.setProperty('--x', `${(50 + 50 * Math.sin(turn)).toFixed(1)}%`);
    e.style.setProperty('--y', `${(50 - 50 * Math.cos(turn)).toFixed(1)}%`);
    e.style.setProperty('--strong', (0.35 + 0.65 * near).toFixed(2));
  }

  /** Something happened: says so, and adds it to the list of who infected whom. */
  happened(e: Happened): void {
    const ice = this.game.arena.look === 'ice';
    const news = newsOf(e, this.mine, this.game, this.nameOf, ice ? WORDS.theLake : WORDS.theLava);
    if (news) this.tell(news.text, news.good, news.loud, e.type === 'round' && e.what === 'begins' ? 4500 : undefined);
    if (e.type === 'round') return;
    if (e.id === this.mine) $('#flash').animate([{ opacity: 1 }, { opacity: 0 }], { duration: 900, easing: 'ease-out' });
    const li = row(e.id === this.mine || e.by === this.mine ? 'me' : '', e.by < 0 ? (ice ? WORDS.lake : WORDS.lava) : this.nameOf(e.by), icon(ICON.sick, WORDS.didInfect), this.nameOf(e.id));
    const feed = $('#feed');
    feed.append(li);
    while (feed.children.length > FEED.most) feed.firstElementChild!.remove();
    li.animate([{ opacity: 0 }, { opacity: 1, offset: 0.04 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], { duration: FEED.stays }).onfinish = () => li.remove();
  }

  get result(): string {
    return this.game.over && this.race.racers[this.mine].place === 1 ? TEXT.race.youWin : '';
  }

  /** Fills the list on the screen after a match: everybody with their points, and where those come from. */
  results(list: HTMLElement): void {
    const { race, mine, game } = this;
    const all = race.standings;
    const heads = [icon(ICON.points, WORDS.points), icon(ICON.sick, WORDS.people), icon(ICON.lasted, WORDS.seconds), icon(ICON.stood, WORDS.rounds)];
    const rows = [
      row('won', all[0].id === mine ? TEXT.race.youWin : TEXT.race.wins(this.nameOf(all[0].id))),
      row('what', ...heads),
    ];
    for (const r of all) {
      const p = game.patients[r.id];
      const dot = portraitOf(this.faceOf(r.id)) ?? document.createElement('i');
      if (dot instanceof HTMLImageElement) dot.style.setProperty('--paint', livery(r.colour).paint);
      else dot.style.background = livery(r.colour).paint;
      rows.push(row(r.id === mine ? 'me' : '', String(r.place), dot, this.nameOf(r.id), String(pointsOf(p)), String(p.caught), String(Math.floor(p.lasted / PACE)), String(p.stood)));
    }
    rows.push(legend(heads));
    list.replaceChildren(...rows);
  }
}
