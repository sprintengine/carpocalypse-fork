import { $, row, set, svg } from './arenahud';
import { portraitOf } from './faces';
import { dial } from './screen';
import type { Playing } from './playing';
import type { Convoy } from './sim/convoy';
import { CREWS } from './sim/crew';
import { racing } from './sim/out';
import type { Race, Racer } from './sim/race';
import { KINDS, PACE, type VehicleKind } from './sim/vehicle';

/** Each vehicle from the side, so that people know which teammate a number belongs to. */
const SHAPE: Record<VehicleKind, string> = {
  jeep: '<path d="M3 31V20h12l5-9h16l3 9h6v11z" /><circle cx="13" cy="33" r="6" /><circle cx="36" cy="33" r="6" />',
  bike: '<path d="M10 30l9-11h11l8 11M27 19l5-7h5M17 18h9" /><circle cx="10" cy="31" r="7" /><circle cx="38" cy="31" r="7" />',
  buggy: '<path d="M4 29l5-7 10-1 6-10h9l6 11 5 3v4z" /><circle cx="12" cy="32" r="7" /><circle cx="38" cy="33" r="5" />',
  truck: '<path d="M2 32V8h26v6h10l7 9v9z" /><circle cx="10" cy="35" r="6" /><circle cx="23" cy="35" r="6" /><circle cx="38" cy="35" r="6" />',
  tanker: '<rect x="2" y="9" width="28" height="19" rx="9" /><path d="M3 28h42V22l-5-8h-7v14z" /><circle cx="10" cy="34" r="6" /><circle cx="22" cy="34" r="6" /><circle cx="39" cy="34" r="6" />',
};
/** The flag of whoever is at the bottom. */
const HOME = svg('<path d="M12 45V4M12 6h26v20H12M12 6h9v7h9V6M30 13h8v7h-8v6M21 13v7h-9M21 20h9v6" />');
/** Distances go in steps of so many metres, or the numbers would never stand still. */
const STEP = 5;

const nth = (n: number): string => ['', 'st', 'nd', 'rd', 'th'][n];
const clock = (t: number): string => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

/** What people see of Convoy: how far away each teammate is, who of them is filled up, and how the teams did. */
export class ConvoyHud {
  readonly side: number;
  private readonly mates: { r: Racer; e: HTMLElement; far: HTMLElement }[];
  private readonly place = dial('--team', '#place, #crew');

  constructor(private readonly race: Race, private readonly game: Convoy, private readonly mine: number, private readonly nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {
    document.body.classList.add('convoy');
    const me = race.racers[mine];
    this.side = game.side(me);
    this.place(CREWS[this.side].colour);
    // They stay where they are, the slow ones first, so that people learn where to look.
    this.mates = game.team(this.side).filter((r) => r !== me).sort((a, b) => KINDS.indexOf(b.vehicle.kind) - KINDS.indexOf(a.vehicle.kind)).map((r) => {
      const e = document.createElement('div');
      e.innerHTML = `${svg(SHAPE[r.vehicle.kind])}<b></b>${HOME}`;
      return { r, e, far: e.children[1] as HTMLElement };
    });
    $('#crew').replaceChildren(...this.mates.map((m) => m.e));
  }

  dispose(): void {
    document.body.classList.remove('convoy', 'filling');
    $('#crew').replaceChildren();
  }

  /** The place of the team. */
  get at(): number {
    return this.game.placeOf(this.side);
  }

  /** Call this once per frame. */
  tick({ eye }: Playing): void {
    const { game, race } = this;
    const shown = race.racers[eye];
    const last = game.last(this.side);
    for (const { r, e, far } of this.mates) {
      const home = r.finishedAt !== null;
      const gap = r.progress - race.racers[this.mine].progress;
      set(far, home ? '' : String(Math.abs(Math.round(gap / STEP) * STEP)));
      e.className = [home ? 'home' : gap < 0 ? 'behind' : 'ahead', racing(r) && (!r.vehicle.crewed || r.burn || r.wait) ? 'down' : '', r === last && !home ? 'last' : '', game.fills(r) ? 'fed' : '', r === shown ? 'seen' : ''].filter(Boolean).join(' ');
    }
    document.body.classList.toggle('filling', !!game.fills(race.racers[this.mine]));
  }

  /** What stands in the middle of the screen when the match is over, or null before that. */
  get big(): string | null {
    const me = this.race.racers[this.mine];
    if (this.game.over) return `${this.at}<small>${nth(this.at)}</small>`;
    return me.finishedAt === null ? null : '';
  }

  /** What the list on the results depends on. */
  get says(): unknown {
    return [this.game.over, this.game.table, CREWS.map((_, side) => Math.round(this.game.left(side)))];
  }

  /** The four teams, with the five of the own one below it. */
  results(list: HTMLElement): void {
    const rows: HTMLElement[] = [];
    this.game.table.forEach((side, i) => {
      const done = this.game.done(side);
      const head = row(`team${side === this.side ? ' mine' : ''}`, String(i + 1), CREWS[side].name, done === null ? `${Math.max(1, Math.round(this.game.left(side)))} m left` : clock(done / PACE));
      head.style.setProperty('--team', CREWS[side].colour);
      rows.push(head);
      if (side !== this.side) return;
      for (const r of this.race.standings) {
        if (this.game.side(r) !== side) continue;
        const sign = document.createElement('span');
        const face = portraitOf(this.faceOf(r.id));
        if (face) sign.append(face);
        else sign.innerHTML = svg(SHAPE[r.vehicle.kind]);
        rows.push(row(r.id === this.mine ? 'me' : '', sign, this.nameOf(r.id), r.finishedAt === null ? '' : clock(r.finishedAt / PACE)));
      }
    });
    list.replaceChildren(...rows);
  }
}
