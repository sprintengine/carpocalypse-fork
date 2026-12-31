/** The screen of a rally season: the stages at its start, and after each stage the table and the service. */
import { clock } from './arenahud';
import { card, piece } from './card';
import { cash } from './garage';
import type { Splits } from './rallyhud';
import { BITES, CAST, type Bite } from './sim/cast';
import { MAPS } from './sim/maps';
import { finishStage, LATE, lateBy, LONG, mend, newSeason, nextStage, readSeason, rivals, SERVICE, shareAt, STAGES, table, toMend, type Row, type Season } from './sim/season';
import type { RallyCar } from './sim/rallycars';
import { PACE } from './sim/vehicle';
import { PARTS, SOUND, type Parts } from './sim/wear';
import { TEXT } from './text';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const { season: SAYS, race: { ending } } = TEXT;
const nth = (n: number): string => `${n}${ending(n)}`;
const KEY = 'season';
/** The whole season pays so many times what a race pays for the same place. */
export const PRIZE = 3;
const over = (s: Season): boolean => !nextStage(s);

export class SeasonScreen {
  season: Season;
  /** What the last stage has paid. */
  private won = 0;
  /** They have pressed the button that throws the season away, and the next press does it. */
  private sure = false;
  /** They go on to the garage for their car, or to the next stage. */
  onGo: () => void = () => {};

  constructor(bite: Bite) {
    this.season = readSeason(localStorage.getItem(KEY)) ?? this.another(bite);
    STAGES.forEach((id) => {
      const b = card(id, MAPS[id].name, piece('span', SAYS.long(LONG[id]!.toFixed(1))));
      b.disabled = true;
      $('#stages').append(b);
    });
    for (const to of BITES) {
      const b = document.createElement('button');
      b.dataset.bots = to;
      b.textContent = TEXT.pick.bots[to];
      b.addEventListener('click', () => {
        this.season.bite = to;
        this.write();
      });
      $('#crews').append(b);
    }
    for (const part of PARTS) {
      const b = document.createElement('button');
      b.dataset.part = part;
      const bar = document.createElement('i');
      b.append(piece('b', SAYS.parts[part]), bar, piece('small', SAYS.does[part]), piece('span', ''));
      b.addEventListener('click', () => {
        mend(this.season, part);
        this.write();
      });
      $('#service div').append(b);
    }
    $('#fresh').addEventListener('click', () => {
      const { season } = this;
      if (!this.sure && !over(season)) {
        this.sure = true;
        $('#fresh').textContent = SAYS.sure;
        return;
      }
      this.season = this.another(season.bite);
      this.write();
    });
    $('#stage').addEventListener('click', () => {
      if (!over(this.season)) return this.onGo();
      $('#fresh').click();
    });
  }

  private another(bite: Bite): Season {
    this.won = 0;
    return newSeason((Math.random() * 1e9) | 0, bite);
  }

  private save(): void {
    localStorage.setItem(KEY, JSON.stringify(this.season));
  }

  /** From here on the season is in this car. */
  begin(car: RallyCar): void {
    this.season.car = car;
    this.save();
  }

  /** They left a stage before its end. They can begin it again, but the car stays as it is. */
  leave(parts: Parts): void {
    this.season.parts = { ...parts };
    this.save();
  }

  /** They are at the finish after so many seconds of the race. */
  finish(time: number, parts: Parts): { stage: Row; season: number | null } {
    const stage = finishStage(this.season, time, { ...parts });
    const at = table(this.season).findIndex((r) => r.who === null) + 1;
    this.save();
    return { stage, season: nextStage(this.season) ? null : at };
  }

  /** What they got for the last stage, and for the season when that is over. */
  paid(won: number, prize: number): void {
    this.won = won;
    this.season.prize = prize;
    this.save();
  }

  /** What the corner of the screen says on the next stage. */
  splits(): Splits {
    const { season } = this;
    const id = nextStage(season)!;
    const late = lateBy(season);
    const times = rivals(season).map((r) => r.times[season.times.length]).sort((a, b) => a - b);
    const at = (way: number): number => shareAt(id, way);
    return {
      gap: (way, time) => time + late - times[0] * at(way),
      place: (way, time) => nth(times.filter((t) => t * at(way) < time + late).length + 1),
    };
  }

  write(): void {
    const { season } = this;
    this.save();
    this.sure = false;
    $('#fresh').textContent = TEXT.page.fresh;
    const { times, parts, bite } = season;
    const next = nextStage(season);
    const early = !times.length;
    const screen = $('#season');
    screen.classList.toggle('early', early);
    screen.classList.toggle('over', !next);
    const rows = table(season);
    const me = rows.find((r) => r.who === null)!;
    const place = rows.indexOf(me) + 1;
    $('#season h2').textContent = early ? SAYS.title : next ? SAYS.stage(times.length + 1, MAPS[next].name) : place === 1 ? SAYS.champion : SAYS.over;
    $('#status').textContent = early ? SAYS.rules(STAGES.length, SERVICE) : [
      SAYS.after(MAPS[STAGES[times.length - 1]].name, clock(me.time / PACE), nth(me.place)),
      this.won && SAYS.earned(cash(this.won)), !next && season.prize && SAYS.prize(nth(place), cash(season.prize)),
    ].filter(Boolean).join(' ');
    for (const b of document.querySelectorAll<HTMLElement>('#crews button')) b.ariaPressed = String(b.dataset.bots === bite);
    $('#table').replaceChildren(...rows.map((r) => {
      const li = document.createElement('li');
      li.className = r === me ? 'me' : '';
      li.append(piece('b', r.who === null ? SAYS.you : CAST[r.who].name), piece('span', early ? '' : clock(r.time / PACE)), piece('i', SAYS.points(r.points)));
      return li;
    }));
    const left = SERVICE - season.worked;
    $('#service p').replaceChildren(piece('b', SAYS.service), piece('span', SAYS.left(Math.max(0, left))));
    for (const part of PARTS) {
      const b = $<HTMLButtonElement>(`#service [data-part="${part}"]`);
      const minutes = toMend(season, part);
      const much = Math.round(parts[part] * 100);
      b.disabled = !minutes;
      b.classList.toggle('bad', parts[part] > SOUND);
      b.classList.toggle('dear', minutes > left);
      b.style.setProperty('--much', `${100 - much}%`);
      b.ariaLabel = `${SAYS.broken(SAYS.parts[part], much, SAYS.does[part])}. ${SAYS.minutes(minutes)}`;
      b.lastElementChild!.textContent = minutes ? SAYS.minutes(minutes) : season.mended.includes(part) ? SAYS.done : SAYS.fine;
    }
    const late = lateBy(season);
    $('#late').textContent = late ? SAYS.late(late) : SAYS.lateRule(LATE);
    $('#late').classList.toggle('bad', !!late);
    $('#fresh').hidden = !next || (early && !season.car);
    $('#stage').textContent = !next ? TEXT.page.fresh : season.car ? SAYS.start(times.length + 1) : SAYS.choose;
  }
}
