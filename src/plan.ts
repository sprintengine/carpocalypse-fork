import { choiceCard } from './card';
import type { Lobby } from './menu';
import { LONGEST_PLAN, type Choice } from './net/ballot';
import { BITES, type Bite } from './sim/cast';
import { HARMS, type Harm } from './sim/harm';
import { TEXT } from './text';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;
const { plan: SAYS, settings: { harm: HARM } } = TEXT;

/** One rule that a party can set for its races: its name, what people can pick, what counts now, and what happens when somebody picks something. */
interface Rule<T extends string> { name: string; choices: readonly T[]; names: Record<T, string>; now: (l: Lobby) => T; pick: (to: T) => void }

/** The screen on which a party puts its games in a row and sets the rules. Everybody in it sees the same, because the server keeps it. */
export class Plan {
  /** Somebody wants another game in the place of this one, or one more behind them all when it is null. */
  onEdit: (n: number | null) => void = () => {};
  onCut: (n: number, was: Choice) => void = () => {};
  onBots: (bite: Bite) => void = () => {};
  onHarm: (harm: Harm) => void = () => {};
  private readonly rules: Rule<string>[] = [
    { name: TEXT.page.bots, choices: BITES, names: TEXT.pick.bots, now: (l) => l.bots, pick: (to) => this.onBots(to as Bite) },
    { name: TEXT.page.damage, choices: HARMS, names: { off: HARM.off.name, looks: HARM.looks.name, full: HARM.full.name }, now: (l) => l.harm, pick: (to) => this.onHarm(to as Harm) },
  ];
  private shown = '';

  constructor() {
    for (const [i, rule] of this.rules.entries()) {
      const row = document.createElement('div');
      row.role = 'group';
      row.ariaLabel = rule.name;
      row.append(Object.assign(document.createElement('span'), { textContent: rule.name }));
      for (const to of rule.choices) {
        const b = document.createElement('button');
        b.dataset.rule = String(i);
        b.dataset.to = to;
        b.textContent = rule.names[to];
        b.addEventListener('click', () => rule.pick(to));
        row.append(b);
      }
      $('#rules').append(row);
    }
    $('#more').addEventListener('click', () => this.onEdit(null));
  }

  /** What people should know before they say that they are ready: how far they are in their games, and the rules. */
  brief(l: Lobby): string {
    const rules = this.rules.map((r) => SAYS.rule(r.name, r.names[r.now(l)]));
    return [...(l.plan.length > 1 ? [SAYS.turn(l.turn + 1, l.plan.length)] : []), ...rules].join(' · ');
  }

  write(l: Lobby): void {
    for (const b of document.querySelectorAll<HTMLElement>('#rules button')) b.ariaPressed = String(this.rules[Number(b.dataset.rule)].now(l) === b.dataset.to);
    const many = l.plan.length > 1;
    $('#order').textContent = many ? SAYS.inOrder : SAYS.single;
    $('#more').hidden = l.plan.length >= LONGEST_PLAN;
    // The cards stay as they are while nothing about them changes, or a press on one of them could get lost.
    const now = JSON.stringify([l.plan, l.turn]);
    if (now === this.shown) return;
    this.shown = now;
    for (const old of document.querySelectorAll('#fights li:not(:last-child)')) old.remove();
    $('#fights li').before(...l.plan.map((choice, n) => {
      const li = document.createElement('li');
      li.classList.toggle('next', many && n === l.turn);
      const game = choiceCard(choice);
      game.dataset.n = many && n === l.turn ? SAYS.next : String(n + 1);
      game.addEventListener('click', () => this.onEdit(n));
      li.append(game);
      if (many) {
        const cut = document.createElement('button');
        cut.className = 'cut';
        cut.textContent = '✕';
        cut.ariaLabel = SAYS.cut(TEXT.games[choice.mode].name);
        cut.addEventListener('click', () => this.onCut(n, choice));
        li.append(cut);
      }
      return li;
    }));
  }
}
