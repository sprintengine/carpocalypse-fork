/** What a rally shows that no other race has: how far this player is behind the ghost, and what became of it at the finish. */
import { clock } from './arenahud';
import { bestOn, keepTime } from './haunted';
import { CAST } from './sim/cast';
import { HAUNTS } from './sim/ghost';
import type { MapId } from './sim/maps';
import type { Race, Racer } from './sim/race';
import { PACE } from './sim/vehicle';
import { TEXT } from './text';

const { rally: WORDS, vehicles, cars } = TEXT;
/** The gap changes so many times in a second. More would only flicker. */
const RATE = 5;

/** Seconds of the race as people see them, with one digit behind the point. */
const seconds = (t: number): string => (Math.abs(t) / PACE).toFixed(1);

/** What a rally is, who the ghost of a map is, how fast it was, and how fast this player has been there. */
export function rallyLine(map: MapId): string {
  const h = HAUNTS[map];
  const best = bestOn(map);
  return [TEXT.games.rally.line, h && WORDS.ghost(CAST[h.who].name, (h.car ? cars[h.car] : vehicles[CAST[h.who].kind]).name, clock(h.time / PACE)), best !== null && WORDS.best(clock(best / PACE))].filter(Boolean).join(' ');
}

/** What a season says while somebody drives: their gap to the fastest crew, and the place that they would have. */
export interface Splits { gap: (way: number, time: number) => number; place: (way: number, time: number) => string }

/** The place of the player in a rally: the gap to the ghost, or the clock while there is none. */
export class RallyHud {
  private at = -1;
  private gap: number | null = null;

  constructor(private readonly race: Race, private readonly splits: Splits | null = null) {}

  /** What stands where the place is in other races. */
  place(me: Racer): string {
    const { race } = this;
    const way = me.finishedAt === null ? me.progress / race.goal : 1;
    const now = Math.floor((race.time / PACE) * RATE);
    if (now !== this.at || me.finishedAt !== null) {
      this.at = now;
      this.gap = race.time < 0 ? null : this.splits ? this.splits.gap(way, me.finishedAt ?? race.time) : race.phantom?.behind(me) ?? null;
    }
    const { gap } = this;
    const time = clock(Math.max(0, me.finishedAt ?? race.time) / PACE);
    if (gap === null) return `<b>${time}</b>`;
    return `<b class="${gap > 0 ? 'behind' : 'ahead'}">${gap > 0 ? '+' : '\u2212'}${seconds(gap)}</b><small>${this.splits ? `${this.splits.place(way, me.finishedAt ?? race.time)} · ${time}` : time}</small>`;
  }

  /** The big words at the finish. */
  big(me: Racer): string {
    const { phantom } = this.race;
    if (me.finishedAt === null) return '';
    return this.splits ? this.splits.place(1, me.finishedAt) : !phantom ? clock(me.finishedAt / PACE) : me.finishedAt < phantom.time ? WORDS.won : WORDS.lost;
  }

  /** How it went, in a few lines for the results. It keeps the time as well, so it is only for once. */
  says(me: Racer, map: MapId): string[] {
    const { phantom } = this.race;
    const at = me.finishedAt;
    if (at === null) return [];
    const was = bestOn(map);
    const fresh = keepTime(map, at);
    const lines = [fresh && was !== null ? WORDS.record(seconds(was - at)) : fresh ? WORDS.first : WORDS.best(clock(was! / PACE))];
    if (phantom) lines.unshift((at < phantom.time ? WORDS.by : WORDS.short)(this.race.castOf(phantom.racer.id).name, seconds(at - phantom.time)));
    return lines;
  }
}
