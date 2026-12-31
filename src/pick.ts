import { card, choiceCard, mapCard } from './card';
import { anything, type Choice } from './net/ballot';
import { BITES, type Bite } from './sim/cast';
import { ALL_IDS, ALL_MODES, mapsFor, soloOn, type MapId, type Mode } from './sim/maps';
import { ghostLine } from './rallyhud';
import { TEXT } from './text';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;

/** The screen on which people pick a game and a map, before they race alone or in the room of their party. */
export class Pick {
  /** The map and the game that are lit up. The map may not be built yet. */
  marked: MapId = 'canyon';
  mode: Mode = 'race';
  /** They leave the choice to luck. */
  any = false;
  /** What they pick comes behind the other games of their party. */
  adding = false;
  onPick: (id: MapId, mode: Mode) => void = () => {};
  onBots: (bite: Bite) => void = () => {};
  /** Something else is lit up now. */
  onMark: () => void = () => {};
  /** The map that they had last for each game. */
  private readonly last: Partial<Record<Mode, MapId>> = {};

  constructor() {
    const any = card(null, TEXT.pick.any);
    any.dataset.mode = 'any';
    any.addEventListener('click', () => {
      this.any = true;
      this.write();
    });
    $('#modes').append(any);
    // Each game shows a map that no other card has, as long as there are enough of them.
    const seen = new Set<MapId>();
    for (const mode of ALL_MODES) {
      const map = mapsFor(mode).find((id) => !seen.has(id)) ?? mapsFor(mode)[0];
      seen.add(map);
      const b = card(map, TEXT.games[mode].name);
      b.dataset.mode = mode;
      b.addEventListener('click', () => this.pick(this.mode === mode ? this.marked : this.last[mode] ?? map, mode));
      $('#modes').append(b);
    }
    for (const id of ALL_IDS) {
      const b = mapCard(id);
      b.dataset.map = id;
      b.addEventListener('click', () => this.pick(id, this.mode));
      $('#maps').append(b);
    }
    for (const bite of BITES) {
      const b = document.createElement('button');
      b.dataset.bots = bite;
      b.textContent = TEXT.pick.bots[bite];
      b.addEventListener('click', () => this.onBots(bite));
      $('#bots').append(b);
    }
  }

  private pick(id: MapId, mode: Mode): void {
    this.any = false;
    if (id === this.marked && mode === this.mode) return this.write();
    this.onPick(id, mode);
  }

  /** The next map of the same game, or the one before it. */
  turn(way: number): void {
    if (this.any) return;
    const ids = mapsFor(this.mode);
    this.pick(ids[(ids.indexOf(this.marked) + way + ids.length) % ids.length], this.mode);
  }

  /** Draws lots when they left it to luck, and settles on what comes out. */
  settle(): void {
    if (!this.any) return;
    const { map, mode } = anything();
    this.pick(map, mode);
  }

  /** Lights up a map and a game. */
  mark(id: MapId, mode: Mode): void {
    this.marked = id;
    this.mode = soloOn(id, mode);
    this.last[this.mode] = id;
    this.write();
    this.onMark();
  }

  /** Lights up how hard the bots play. */
  tame(bite: Bite): void {
    for (const b of document.querySelectorAll<HTMLElement>('#bots button')) b.ariaPressed = String(b.dataset.bots === bite);
  }

  private write(): void {
    const on = (b: HTMLElement, lit: boolean): void => {
      if (lit && b.ariaPressed !== 'true') b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      b.ariaPressed = String(lit);
    };
    const maps = mapsFor(this.mode);
    for (const b of document.querySelectorAll<HTMLElement>('#maps button')) {
      b.hidden = !maps.includes(b.dataset.map as MapId);
      // Nobody sees them then, so the stick of a gamepad may not stop there either.
      (b as HTMLButtonElement).disabled = this.any;
      on(b, b.dataset.map === this.marked);
    }
    for (const b of document.querySelectorAll<HTMLElement>('#modes button')) on(b, b.dataset.mode === (this.any ? 'any' : this.mode));
    $('#maps').classList.toggle('luck', this.any);
    $('#goal').textContent = this.any ? TEXT.pick.anyLine : [TEXT.games[this.mode].line, this.mode === 'rally' ? ghostLine(this.marked) : ''].join(' ').trim();
    document.body.dataset.game = this.any ? 'any' : this.mode;
    const now: Choice = { mode: this.mode, map: this.marked };
    const game = $('#game');
    const shown = JSON.stringify(now);
    if (game.dataset.shown !== shown) game.replaceChildren(choiceCard(now));
    game.dataset.shown = shown;
  }
}
