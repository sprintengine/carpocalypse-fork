import { choiceCard } from './card';
import { portraitOf } from './faces';
import type { Choice } from './net/ballot';

const $ = <T extends HTMLElement>(q: string): T => document.querySelector<T>(q)!;

/** What the vote shows. */
export interface Vote {
  choices: Choice[];
  /** Which choice each person has voted for, or -1. */
  votes: number[];
  /** The pictures of these people. */
  faces: string[];
  /** Your own vote, or -1. */
  mine: number;
  /** The one that won, once the vote is over. */
  chosen: number | null;
}

/** The cards on which people vote for the next game. Everybody sees who wants what. */
export class VoteCards {
  onVote: (n: number) => void = () => {};
  private shown = '';
  private offered = '';

  /** Whether people can vote at the moment. */
  get on(): boolean {
    return document.body.classList.contains('voting') && !$('#vote').classList.contains('over');
  }

  /** Shows a vote, or nothing. It is cheap to call this in every frame. */
  show(v: Vote | null): void {
    const says = JSON.stringify(v);
    if (says === this.shown) return;
    this.shown = says;
    document.body.classList.toggle('voting', !!v);
    if (!v) return;
    const box = $('#choices');
    // The buttons stay the same ones while people vote, so that they keep the focus.
    const offered = JSON.stringify(v.choices);
    if (offered !== this.offered) {
      this.offered = offered;
      box.replaceChildren(...v.choices.map((c, i) => {
        const b = choiceCard(c);
        const who = document.createElement('div');
        b.append(who);
        b.addEventListener('click', () => this.onVote(i));
        return b;
      }));
    }
    $('#vote').classList.toggle('over', v.chosen !== null);
    [...box.children].forEach((e, i) => {
      const b = e as HTMLButtonElement;
      b.disabled = v.chosen !== null;
      b.ariaPressed = String(v.mine === i);
      b.classList.toggle('won', v.chosen === i);
      const fans = v.votes.flatMap((n, who) => (n === i ? [v.faces[who]] : []));
      const word = document.createElement('u');
      word.textContent = fans.length ? String(fans.length) : '';
      b.lastElementChild!.replaceChildren(word, ...fans.slice(0, 5).map((f) => portraitOf(f)).filter((f) => f !== null));
    });
  }
}
