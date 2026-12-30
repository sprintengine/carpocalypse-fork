import { clock, set } from './arenahud';
import { portraitOf } from './faces';
import { signalOf } from './net/signal';
import { livery } from './render/models';
import { TEAMS } from './sim/arena';
import { CREWS } from './sim/crew';
import type { Race } from './sim/race';
import { teamOf } from './sim/teams';
import { PACE } from './sim/vehicle';
import { TEXT } from './text';

const { race: WORDS } = TEXT;
/** What this needs to know of the connection. */
interface Net { pingOf(id: number): number | null | undefined }
interface Line { e: HTMLElement; face: string; place: HTMLElement; dot: HTMLElement; name: HTMLElement; done: HTMLElement; bars: HTMLElement; ping: HTMLElement }
/** How often the bars and the list look again, in milliseconds. */
const LOOK = 250;

const cell = (className: string): HTMLElement => {
  const e = document.createElement('span');
  e.className = className;
  return e;
};

/** The list of everybody in their order with the ping of each of them, which people see while they hold a button, and the bars of their own connection. */
export class Leaderboard {
  private readonly list = document.querySelector<HTMLElement>('#board')!;
  private readonly own = document.querySelector<HTMLElement>('#signal')!;
  private race: Race | null = null;
  private lines: Line[] = [];
  private lookedAt = -Infinity;

  constructor(private readonly nameOf: (id: number) => string, private readonly faceOf: (id: number) => string) {}

  /** Call this once per frame of a race. `net` is null when nobody else is in it. */
  tick(race: Race, mine: number, net: Net | null, open: boolean, now: number): void {
    const turned = open === this.list.hidden;
    if (!turned && now - this.lookedAt < LOOK) return;
    this.lookedAt = now;
    const ping = net?.pingOf(mine);
    this.own.hidden = ping === undefined;
    if (ping !== undefined) this.own.dataset.signal = signalOf(ping);
    if (turned) {
      this.list.hidden = !open;
      document.body.classList.toggle('listing', open);
    }
    if (!open) return;
    if (race !== this.race) this.fill(race);
    this.list.classList.toggle('online', !!net);
    race.standings.forEach((r, i) => {
      const line = this.lines[r.id];
      const { e } = line;
      e.className = r.id === mine ? 'me' : r.outAt !== null ? 'out' : '';
      // The lines stay where they are in the page, because new pictures would flicker.
      e.style.order = String(i);
      this.picture(line, r.id);
      set(line.place, String(i + 1));
      set(line.name, this.nameOf(r.id));
      // A match ends for everybody at once, so a time says nothing there.
      set(line.done, r.outAt !== null ? WORDS.out : r.finishedAt !== null && !race.contest ? clock(r.finishedAt / PACE) : '');
      if (!net) return;
      const ms = net.pingOf(r.id);
      const signal = ms === undefined ? '' : signalOf(ms);
      line.bars.dataset.signal = signal;
      line.bars.ariaLabel = signal && WORDS.signal[signal];
      // While the own connection is gone nobody knows anything about the others.
      set(line.ping, ms === undefined ? (r.id === mine || ping === null ? '' : WORDS.bot) : ms === null ? WORDS.signal.none : WORDS.ping(ms));
      line.ping.classList.toggle('bot', ms === undefined);
    });
  }

  private fill(race: Race): void {
    this.race = race;
    this.lines = race.racers.map((r) => {
      const [place, name, done, bars, ping] = ['place', 'name', 'done', 'wifi', 'ping'].map(cell);
      bars.role = 'img';
      bars.append(...[1, 2, 3].map(() => document.createElement('i')));
      const dot = document.createElement('i');
      const e = document.createElement('li');
      const side = race.crew?.side[r.id];
      e.style.setProperty('--paint', race.teams ? TEAMS[teamOf(r.id)].colour : side !== undefined ? CREWS[side].colour : livery(r.colour).paint);
      e.append(place, dot, name, done, bars, ping);
      return { e, face: '', place, dot, name, done, bars, ping };
    });
    this.list.replaceChildren(...this.lines.map((l) => l.e));
  }

  /** Whoever has picked a picture has it in the place of the dot. Somebody may take over a bot at any time. */
  private picture(line: Line, id: number): void {
    const face = this.faceOf(id);
    if (face === line.face) return;
    line.face = face;
    const dot = portraitOf(face) ?? document.createElement('i');
    line.dot.replaceWith(dot);
    line.dot = dot;
  }
}
